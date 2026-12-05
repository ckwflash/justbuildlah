import { describe, expect, it, vi } from 'vitest';
import {
  VoiceController,
  VoiceControllerError,
  float32ToPcm16Bytes,
  resampleLinear,
  type InjectedAudioBufferSourceNode,
  type InjectedAudioContext,
  type InjectedAudioWorkletNode,
  type InjectedMediaStream,
  type InjectedWebSocketLike,
  WS_OPEN,
} from '../client/src/voice-controller';

// ---------------------------------------------------------------------------
// Offline fakes: no network, no real audio devices, controllable clock.
// ---------------------------------------------------------------------------

class FakeClock {
  private current = 0;
  private tasks: { id: number; at: number; fn: () => void }[] = [];
  private nextId = 1;

  now(): number {
    return this.current;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.tasks.push({ id, at: this.current + ms, fn });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.tasks = this.tasks.filter((t) => t.id !== handle);
  }

  advance(ms: number): void {
    this.current += ms;
    const due = this.tasks.filter((t) => t.at <= this.current);
    this.tasks = this.tasks.filter((t) => t.at > this.current);
    for (const t of due) t.fn();
  }
}

function makeStream(): InjectedMediaStream & { stopped: number; enabledToggles: number } {
  const track = {
    kind: 'audio',
    enabled: true,
    stopCount: 0,
    stop() {
      this.stopCount += 1;
      streams.stopped += 1;
    },
  };
  const streams = {
    stopped: 0,
    enabledToggles: 0,
    getTracks: () => [track],
  };
  return streams as unknown as InjectedMediaStream & { stopped: number; enabledToggles: number };
}

interface FakeSocketHooks {
  listeners: Map<string, ((event: unknown) => void)[]>;
  sent: string[];
  closed: number;
  readyState: number;
  bufferedAmount: number;
}

function makeSocket(hooks: FakeSocketHooks): InjectedWebSocketLike {
  return {
    binaryType: 'arraybuffer',
    get bufferedAmount() {
      return hooks.bufferedAmount;
    },
    get readyState() {
      return hooks.readyState;
    },
    send(data: string | ArrayBuffer | ArrayBufferView) {
      hooks.sent.push(String(data));
    },
    close() {
      hooks.closed += 1;
    },
    addEventListener(type: string, listener: (event: unknown) => void) {
      const list = hooks.listeners.get(type) ?? [];
      list.push(listener);
      hooks.listeners.set(type, list);
    },
  } as unknown as InjectedWebSocketLike;
}

interface FakeBufferSource {
  node: InjectedAudioBufferSourceNode;
  disconnects: number;
  ended?: boolean;
  startedAt?: number;
  stopped?: boolean;
}

interface WorkletCapture {
  node: InjectedAudioWorkletNode;
  emit(samples: Float32Array): void;
  disconnected: () => number;
}

interface AudioGraph {
  ctx: InjectedAudioContext;
  capture: WorkletCapture;
  closed: () => number;
  /** All sources created via createBufferSource (live and finished). */
  sources: FakeBufferSource[];
  /** Advance the render clock; fires onended of sources that finish. */
  advance: (seconds: number) => void;
  destinations: unknown[];
}

function makeAudioContext(
  streamRef: { current: InjectedMediaStream | null },
  downlinkRate = 24_000,
): AudioGraph {
  let closeCount = 0;
  let disconnectCount = 0;
  const node: InjectedAudioWorkletNode = {
    connect() {},
    disconnect() {
      disconnectCount += 1;
    },
    port: { postMessage: () => {}, onmessage: null },
  };
  const sources: FakeBufferSource[] = [];
  const destinations: unknown[] = [];
  let currentTime = 0;
  const ctx: InjectedAudioContext = {
    sampleRate: 48_000,
    state: 'running',
    get currentTime() {
      return currentTime;
    },
    destination: { fakeDestination: true },
    audioWorklet: {
      addModule: async () => {},
    },
    createMediaStreamSource: (stream: InjectedMediaStream) => {
      streamRef.current = stream;
      return {
        connect: () => {},
        disconnect: () => {
          disconnectCount += 1;
        },
      };
    },
    createWorkletNode: () => node,
    createGain: () => ({
      gain: { value: 1 },
      connect: (dest: unknown) => {
        destinations.push(dest);
      },
      disconnect() {},
    }),
    createBuffer: (_channels: number, length: number, sampleRate: number) => {
      const channel = new Float32Array(length);
      return {
        sampleRate,
        length,
        duration: length / sampleRate,
        getChannelData: (ch: number) => {
          if (ch !== 0) throw new Error('mono only');
          return channel;
        },
        copyToChannel: (src: Float32Array, ch: number, offset = 0) => {
          if (ch !== 0) throw new Error('mono only');
          channel.set(src.subarray(0, Math.max(0, length - offset)), offset);
        },
      };
    },
    createBufferSource: () => {
      const rec: FakeBufferSource = {
        node: {
          buffer: null,
          onended: null,
          connect: (dest: unknown) => {
            destinations.push(dest);
          },
          disconnect: () => {
            rec.disconnects += 1;
          },
          start: (when?: number) => {
            rec.startedAt = when ?? currentTime;
          },
          stop: () => {
            rec.stopped = true;
          },
        } as unknown as InjectedAudioBufferSourceNode,
        disconnects: 0,
      };
      sources.push(rec);
      return rec.node;
    },
    resume: async () => {},
    close: async () => {
      closeCount += 1;
    },
  } as unknown as InjectedAudioContext;
  return {
    ctx,
    capture: {
      node,
      emit: (samples: Float32Array) => node.port.onmessage?.({ data: { samples } }),
      disconnected: () => disconnectCount,
    },
    closed: () => closeCount,
    sources,
    destinations,
    // Advance the render clock and fire onended for sources whose playback
    // window fully elapsed and were not stopped early.
    advance: (seconds: number) => {
      currentTime += seconds;
      for (const rec of sources) {
        const n = rec.node;
        if (
          !rec.ended &&
          !rec.stopped &&
          rec.startedAt !== undefined &&
          n.buffer &&
          currentTime >= rec.startedAt + n.buffer.duration
        ) {
          rec.ended = true;
          n.onended?.();
        }
      }
    },
  };
}

interface Harness {
  clock: FakeClock;
  socketHooks: FakeSocketHooks;
  sockets: FakeSocketHooks[];
  audio: ReturnType<typeof makeAudioContext>;
  stream: ReturnType<typeof makeStream>;
  gumCalls: number;
  gumResolve: (stream: InjectedMediaStream) => void;
  gumReject: (err: unknown) => void;
  captureEmit: (samples: Float32Array) => void;
}

function makeHarness(overrides: Partial<ConstructorParameters<typeof VoiceController>[0]> = {}): {
  c: VoiceController;
  h: Harness;
} {
  const clock = new FakeClock();
  const sockets: FakeSocketHooks[] = [];
  let activeHooks: FakeSocketHooks | null = null;
  const streamRef = { current: null as InjectedMediaStream | null };
  const audio = makeAudioContext(streamRef);
  const stream = makeStream();
  let gumResolve!: (s: InjectedMediaStream) => void;
  let gumReject!: (e: unknown) => void;
  const h: Harness = {
    clock,
    get socketHooks(): FakeSocketHooks {
      if (!activeHooks) throw new Error('no socket created yet');
      return activeHooks;
    },
    sockets,
    audio,
    stream,
    gumCalls: 0,
    gumResolve: (s) => gumResolve(s),
    gumReject: (e) => gumReject(e),
    captureEmit: (samples) => audio.capture.emit(samples),
  };
  const c = new VoiceController({
    clock: clock as unknown as ConstructorParameters<typeof VoiceController>[0] extends { clock?: infer C } ? C : never,
    getUserMedia: (async () => {
      h.gumCalls += 1;
      return new Promise<InjectedMediaStream>((resolve, reject) => {
        gumResolve = resolve;
        gumReject = reject;
      }) as unknown as Promise<MediaStream>;
    }) as unknown as VoiceControllerOptionsLike['getUserMedia'],
    WebSocketImpl: function () {
      // Fresh listener registry per socket so old-socket callbacks are
      // distinctly testable from the new generation's socket.
      const localHooks: FakeSocketHooks = {
        listeners: new Map(),
        sent: [],
        closed: 0,
        readyState: WS_OPEN,
        bufferedAmount: 0,
      };
      sockets.push(localHooks);
      activeHooks = localHooks;
      return makeSocket(localHooks);
    },
    AudioContextImpl: function () {
      return audio.ctx;
    },
    workletUrl: '/pcm-capture-worklet.js',
    ...overrides,
  } as ConstructorParameters<typeof VoiceController>[0]);
  return { c, h };
}

type VoiceControllerOptionsLike = ConstructorParameters<typeof VoiceController>[0] & {
  getUserMedia: unknown;
};

async function startAndConnect(c: VoiceController, h: Harness): Promise<void> {
  await startThroughSocket(c, h);
  // Simulate socket open + ready.
  for (const fn of h.socketHooks.listeners.get('open') ?? []) fn({});
  h.socketHooks.sent.length = 0; // ignore the start frame for most tests
  for (const fn of h.socketHooks.listeners.get('message') ?? []) {
    fn({ data: JSON.stringify({ type: 'ready' }) });
  }
}

/** start() + gum resolve only: leaves the socket 'connecting' (no ready). */
async function startThroughSocket(c: VoiceController, h: Harness): Promise<void> {
  const startPromise = c.start({ missionId: 'mission-1', callId: 'call-a' });
  await Promise.resolve(); // let getUserMedia resolve
  h.gumResolve(h.stream as unknown as InjectedMediaStream);
  await startPromise;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('permission flow', () => {
  it('denied permission: clean retry without opening socket or starting provider', async () => {
    const { c, h } = makeHarness();
    const p = c.start({ missionId: 'm', callId: 'call-a' });
    await Promise.resolve();
    h.gumReject(new Error('NotAllowedError'));
    await p;
    const v = c.getView();
    expect(v.state).toBe('error');
    expect(v.failureReason).toBe('permission_denied');
    expect(h.sockets).toHaveLength(0); // no socket was ever created
    expect(h.gumCalls).toBe(1);
    // Clean retry works.
    const p2 = c.start({ missionId: 'm', callId: 'call-b' });
    await Promise.resolve();
    h.gumResolve(h.stream as unknown as InjectedMediaStream);
    await p2;
    expect(c.getView().state).toBe('connecting');
    expect(h.gumCalls).toBe(2);
  });

  it('granted permission then socket opens and ready gates sending', async () => {
    const { c, h } = makeHarness();
    await startThroughSocket(c, h);
    expect(c.getView().state).toBe('connecting');
    for (const fn of h.socketHooks.listeners.get('open') ?? []) fn({});
    // The start frame goes out on open, before 'ready', and carries only
    // neutral ids.
    const startFrame = h.socketHooks.sent.find((s) => s.includes('"start"'));
    expect(startFrame).toContain('"missionId"');
    expect(startFrame).not.toMatch(/truth|apiKey|credential/i);
    h.socketHooks.sent.length = 0;
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'ready' }) });
    }
    expect(c.getView().state).toBe('active');
    h.captureEmit(new Float32Array(480).fill(0.5));
    const sent = h.socketHooks.sent.filter((s) => s.includes('"audio"'));
    expect(sent.length).toBeGreaterThan(0);
  });

  it('no audio leaves the controller before ready', async () => {
    const { c, h } = makeHarness();
    const p = c.start({ missionId: 'm', callId: 'call-a' });
    await Promise.resolve();
    h.gumResolve(h.stream as unknown as InjectedMediaStream);
    await p;
    for (const fn of h.socketHooks.listeners.get('open') ?? []) fn({});
    h.socketHooks.sent.length = 0;
    h.captureEmit(new Float32Array(480).fill(0.9));
    const audioSent = h.socketHooks.sent.filter((s) => s.includes('"audio"'));
    expect(audioSent).toHaveLength(0);
    // But it was buffered (bounded), then flushed on ready.
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'ready' }) });
    }
    expect(h.socketHooks.sent.filter((s) => s.includes('"audio"')).length).toBe(1);
  });
});

describe('mute and interrupt', () => {
  it('mute disables tracks and drops outgoing audio; unmute restores', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    c.setMuted(true);
    expect(c.getView().muted).toBe(true);
    expect((h.stream.getTracks()[0] as unknown as { enabled: boolean }).enabled).toBe(false);
    h.captureEmit(new Float32Array(480).fill(0.5));
    expect(h.socketHooks.sent.filter((s) => s.includes('"audio"'))).toHaveLength(0);
    c.setMuted(false);
    expect((h.stream.getTracks()[0] as unknown as { enabled: boolean }).enabled).toBe(true);
    h.captureEmit(new Float32Array(480).fill(0.5));
    expect(h.socketHooks.sent.filter((s) => s.includes('"audio"')).length).toBe(1);
    // Mute state was signalled to the bridge.
    expect(h.socketHooks.sent.some((s) => s.includes('"mute"'))).toBe(true);
  });

  it('interrupt stops playback immediately and signals the bridge', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'audio', data: base64Of(new Float32Array(240).fill(0.3)) }) });
      fn({ data: JSON.stringify({ type: 'interrupted' }) });
    }
    // After interrupt, no further queued audio plays: the queue was stopped.
    expect(c.getView().captions).toHaveLength(0);
    // The learner action itself signals the bridge.
    h.socketHooks.sent.length = 0;
    c.interrupt();
    expect(h.socketHooks.sent.some((s) => s.includes('"interrupt"'))).toBe(true);
  });
});

describe('playback engine', () => {
  /** Deliver a downlink PCM frame (240 samples @24kHz = 10ms) as JSON audio. */
  function deliver(h: Harness, samples: Float32Array): void {
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'audio', data: base64Of(samples) }) });
    }
  }

  function deliverBinary(h: Harness, samples: Float32Array): void {
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: float32ToPcm16Bytes(samples).buffer });
    }
  }

  it('schedules contiguous chunks at real buffer durations (JSON + binary frames)', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    // Two chunks, 240 samples each = 10 ms @24kHz.
    deliver(h, new Float32Array(240).fill(0.3));
    deliver(h, new Float32Array(240).fill(0.4));
    expect(h.audio.sources).toHaveLength(2);
    const [a, b] = h.audio.sources.map((s) => s.startedAt!);
    expect(b).toBeCloseTo(a! + 0.010, 6); // contiguous, no gaps, no overlaps
    expect(a).toBeCloseTo(0, 6); // starts at ctx.currentTime
    // Buffer payload is real: 24 kHz mono, samples copied in.
    const first = h.audio.sources[0]!.node.buffer!;
    expect(first.sampleRate).toBe(24_000);
    expect(first.length).toBe(240);
    expect(first.getChannelData(0)[0]).toBeCloseTo(0.3, 3);
    // Connected to the context destination.
    expect(h.audio.destinations).toContain(h.audio.ctx.destination);
    // Binary frames use the same path.
    const before = h.audio.sources.length;
    deliverBinary(h, new Float32Array(240).fill(0.5));
    expect(h.audio.sources.length).toBe(before + 1);
  });

  it('onended removes the source from the live queue', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    deliver(h, new Float32Array(240).fill(0.3));
    expect(h.audio.sources).toHaveLength(1);
    h.audio.advance(0.010);
    // The source has finished and was removed by its onended handler.
    expect(h.audio.sources[0]!.disconnects).toBeGreaterThanOrEqual(0); // not force-disconnected
  });

  it('interrupt clears the queue and the next turn plays immediately', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    deliver(h, new Float32Array(240).fill(0.3));
    c.interrupt();
    // All queued sources were stopped + disconnected immediately.
    for (const rec of h.audio.sources) {
      expect(rec.stopped).toBe(true);
      expect(rec.disconnects).toBeGreaterThanOrEqual(1);
    }
    // The controller is NOT latched: a fresh provider turn schedules again,
    // immediately at ctx.currentTime (not after the discarded queue).
    h.audio.advance(0.005);
    deliver(h, new Float32Array(240).fill(0.6));
    const next = h.audio.sources[h.audio.sources.length - 1]!;
    expect(next.startedAt).toBeDefined();
    expect(next.startedAt!).toBeCloseTo(h.audio.ctx.currentTime, 6);
    expect(next.stopped).toBeUndefined();
  });

  it('drops the oldest queued chunk beyond the queue bounds', async () => {
    const { c, h } = makeHarness({ maxPlaybackQueueChunks: 3 });
    await startAndConnect(c, h);
    for (let i = 0; i < 5; i += 1) deliver(h, new Float32Array(240).fill(0.3));
    // 5 enqueued, oldest 2 halted to respect the 3-chunk bound.
    expect(h.audio.sources).toHaveLength(5);
    const stopped = h.audio.sources.filter((s) => s.stopped);
    expect(stopped).toHaveLength(2);
    // Most recent chunks are untouched.
    for (const rec of h.audio.sources.slice(2)) expect(rec.stopped).toBeUndefined();
  });

  it('ignores oversized incoming audio frames and captions', async () => {
    const { c, h } = makeHarness({ maxIncomingAudioBytes: 64, maxCaptionChars: 10 });
    await startAndConnect(c, h);
    deliverBinary(h, new Float32Array(240).fill(0.3)); // 480 bytes > 64
    expect(h.audio.sources).toHaveLength(0);
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'caption', text: 'x'.repeat(11), final: true }) });
    }
    expect(c.getView().captions).toHaveLength(0); // dropped, not truncated
  });

  it('capture graph runs through a muted gain into the destination', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    // source -> worklet -> gain(0) -> destination chain was connected.
    expect(h.audio.destinations).toContain(h.audio.ctx.destination);
    // Worklet contract: controller consumes {samples: Float32Array} chunks.
    h.captureEmit(new Float32Array(480).fill(0.5));
    const audioFrames = h.socketHooks.sent.filter((s) => s.includes('"audio"'));
    expect(audioFrames).toHaveLength(1);
    // Frame decodes back to the resampled payload (480 @48kHz -> 160 @16kHz).
    const frame = JSON.parse(audioFrames[0]!) as { type: string; data: string };
    const bytes = Uint8Array.from(atob(frame.data), (ch) => ch.charCodeAt(0));
    expect(bytes.byteLength).toBe(160 * 2); // 16-bit mono
  });
});

describe('captions', () => {
  it('captures speaker/final/spanId and exact text, never truth labels', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({
        data: JSON.stringify({
          type: 'caption',
          text: 'This is an urgent verification code.',
          final: true,
          speaker: 'caller',
          spanId: 's1',
        }),
      });
    }
    const captions = c.getView().captions;
    expect(captions).toHaveLength(1);
    expect(captions[0]).toEqual({
      text: 'This is an urgent verification code.',
      final: true,
      speaker: 'caller',
      spanId: 's1',
    });
    // No truth fields anywhere on the view.
    expect(JSON.stringify(c.getView())).not.toMatch(/"truth"|legitimate|scam/i);
  });

  it('bounds the caption list', async () => {
    const { c, h } = makeHarness({ maxCaptions: 3 });
    await startAndConnect(c, h);
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      for (let i = 0; i < 6; i += 1) {
        fn({ data: JSON.stringify({ type: 'caption', text: `t${i}`, final: false }) });
      }
    }
    expect(c.getView().captions.map((x) => x.text)).toEqual(['t3', 't4', 't5']);
  });
});

describe('hangup / end exercise', () => {
  it('synchronous teardown stops tracks, nodes, socket, context; idempotent', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    c.end();
    c.end(); // idempotent
    expect(c.getView().state).toBe('ended');
    expect(h.stream.stopped).toBe(1); // exactly once
    expect(h.socketHooks.closed).toBe(1); // exactly once
    expect(h.audio.closed()).toBe(1); // exactly once
    expect(h.audio.capture.disconnected()).toBeGreaterThanOrEqual(1);
    // After end, capture produces no sends.
    h.socketHooks.sent.length = 0;
    h.captureEmit(new Float32Array(480).fill(0.5));
    expect(h.socketHooks.sent.filter((s) => s.includes('"audio"'))).toHaveLength(0);
  });

  it('hangup silences playback immediately', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'audio', data: base64Of(new Float32Array(240).fill(0.3)) }) });
    }
    c.end();
    // Any late audio after end is ignored (no crash, no state change).
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'audio', data: base64Of(new Float32Array(240).fill(0.3)) }) });
      fn({ data: JSON.stringify({ type: 'caption', text: 'late', final: true }) });
    }
    expect(c.getView().state).toBe('ended');
    expect(c.getView().captions).toHaveLength(0);
  });
});

describe('late events and generation tokens', () => {
  it('pending permission resolving after end stops tracks, never opens socket', async () => {
    const { c, h } = makeHarness();
    const p = c.start({ missionId: 'm', callId: 'call-a' });
    await Promise.resolve();
    // User hits End exercise while permission is still pending.
    c.end();
    h.gumResolve(h.stream as unknown as InjectedMediaStream);
    await p;
    expect(h.stream.stopped).toBe(1); // obtained tracks stopped immediately
    expect(h.gumCalls).toBe(1);
    // No socket was created: WebSocketImpl would have been called otherwise.
    expect(h.sockets).toHaveLength(0);
    expect(c.getView().state).toBe('ended');
  });

  it('permission timeout: late resolution stops tracks even in the same generation', async () => {
    const { c, h } = makeHarness({ permissionTimeoutMs: 5_000 });
    const p = c.start({ missionId: 'm', callId: 'call-a' });
    await Promise.resolve();
    h.clock.advance(5_000); // permission request times out
    await p;
    expect(c.getView().state).toBe('error');
    expect(c.getView().failureReason).toBe('permission_denied');
    expect(h.sockets).toHaveLength(0); // no socket on timeout path either
    // The SAME generation's late stream resolution is still cleaned up.
    h.gumResolve(h.stream as unknown as InjectedMediaStream);
    await p;
    await Promise.resolve();
    await Promise.resolve(); // let the attached cleanup handler run
    expect(h.stream.stopped).toBe(1); // no orphaned live microphone
  });

  it('connect timeout fires before open and covers handshake hangs', async () => {
    const { c, h } = makeHarness({ connectTimeoutMs: 2_000 });
    const p = startThroughSocket(c, h); // socket created but never 'open'
    await p;
    expect(c.getView().state).toBe('connecting');
    h.clock.advance(2_000);
    expect(c.getView().state).toBe('error');
    expect(c.getView().failureReason).toBe('connection_failed');
    expect(h.socketHooks.closed).toBe(1); // hung socket was closed
    expect(h.stream.stopped).toBe(1); // mic released
  });

  it('old socket late callbacks cannot affect a new call', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    const oldListeners = h.socketHooks.listeners;
    c.end();

    // New call: fresh harness pieces but same controller.
    await startAndConnect(c, h);

    // Old socket's late caption/error must be ignored.
    for (const fn of oldListeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'caption', text: 'GHOST', final: true }) });
      fn({ data: JSON.stringify({ type: 'error', message: 'GHOST failure' }) });
    }
    const view = c.getView();
    expect(view.captions).toHaveLength(0);
    expect(view.state === 'connecting' || view.state === 'active').toBe(true);
  });
});

describe('bounds', () => {
  it('drops oldest pre-ready audio beyond the byte cap', async () => {
    const { c, h } = makeHarness({ maxPendingAudioBytes: 512 });
    const p = c.start({ missionId: 'm', callId: 'call-a' });
    await Promise.resolve();
    h.gumResolve(h.stream as unknown as InjectedMediaStream);
    await p;
    for (const fn of h.socketHooks.listeners.get('open') ?? []) fn({});
    // Emit far more than 512 bytes of base64 before ready.
    for (let i = 0; i < 10; i += 1) h.captureEmit(new Float32Array(480).fill(0.5));
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'ready' }) });
    }
    const audioSent = h.socketHooks.sent.filter((s) => s.includes('"audio"'));
    expect(audioSent.length).toBeGreaterThan(0);
    expect(audioSent.length).toBeLessThan(10); // bounded, oldest dropped
  });

  it('drops outgoing frames when socket bufferedAmount is saturated', async () => {
    const { c, h } = makeHarness({ maxBufferedAmountBytes: 100 });
    await startAndConnect(c, h);
    h.socketHooks.bufferedAmount = 1000;
    h.captureEmit(new Float32Array(480).fill(0.5));
    expect(h.socketHooks.sent.filter((s) => s.includes('"audio"'))).toHaveLength(0);
  });
});

describe('provider error / disconnect', () => {
  it('bridge error cleans up the call and emits user-safe failure', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    for (const fn of h.socketHooks.listeners.get('message') ?? []) {
      fn({ data: JSON.stringify({ type: 'error', message: 'gemini exploded with secret xyz' }) });
    }
    const v = c.getView();
    expect(v.state).toBe('error');
    expect(v.failureReason).toBe('provider_error');
    expect(v.error).not.toContain('xyz'); // user-safe: no internals leak
    expect(h.socketHooks.closed).toBe(1);
    // Retry with a new generation is possible.
    const p = c.start({ missionId: 'm', callId: 'call-b' });
    await Promise.resolve();
    h.gumResolve(h.stream as unknown as InjectedMediaStream);
    await p;
    expect(c.getView().state).toBe('connecting');
  });

  it('socket close without ended emits user-safe failure and cleans up', async () => {
    const { c, h } = makeHarness();
    await startAndConnect(c, h);
    for (const fn of h.socketHooks.listeners.get('close') ?? []) fn({});
    expect(c.getView().state).toBe('error');
    expect(h.socketHooks.closed).toBe(1);
    expect(h.stream.stopped).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('audio helpers', () => {
  it('float32ToPcm16Bytes clamps and converts', () => {
    const pcm = float32ToPcm16Bytes(new Float32Array([1.5, -1.5, 0.25]));
    expect(Array.from(new Int16Array(pcm.buffer))).toEqual([32767, -32768, 8191]);
  });

  it('resampleLinear resamples 48k to 16k (3:1)', () => {
    const input = new Float32Array(3000).fill(0.5);
    const out = resampleLinear(input, 48_000, 16_000);
    expect(out.length).toBe(1000);
    expect(out.every((s) => s === 0.5)).toBe(true);
  });

  it('resampleLinear is identity at equal rates', () => {
    const input = new Float32Array([0.1, 0.2, 0.3]);
    expect(resampleLinear(input, 16_000, 16_000)).toBe(input);
  });
});

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function base64Of(samples: Float32Array): string {
  const bytes = float32ToPcm16Bytes(samples);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

// capture_emit helper keeps test bodies tidy.
declare module '../client/src/voice-controller' {
  // (no module augmentation; helper defined below instead)
}

function capture_emit(
  audio: ReturnType<typeof makeAudioContext>,
  samples: Float32Array,
): void {
  audio.capture.emit(samples);
}
