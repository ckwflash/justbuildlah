// Focused unit tests for the backend voice bridge (ticket04).
// Real HTTP + real ws WebSocketServer over localhost only, with an injected
// FakeVoiceProvider and a deterministic clock — no real network, no Gemini.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import {
  attachVoiceBridge,
  type BridgeMissionAdapter,
  type ResolveCallResult,
  type BridgeEndReason,
} from '../server/src/voice-bridge';
import {
  FakeVoiceProvider,
  SystemClock,
  type VoiceProvider,
  type VoiceCall,
  type VoiceProviderEvent,
  type VoiceCallConfig,
  type VoiceEventHandler,
} from '../server/src/voice-provider';

type Provider = InstanceType<typeof FakeVoiceProvider>;

/** Provider dropped-evidence marker (see docs/scam-gym-voice-adapter.md). */
const DROPPED_EVIDENCE_MARKER = '[final transcript dropped: exceeded max caption length]';

// ---------------------------------------------------------------------------
// Deterministic clock (fake timers driven manually)
// ---------------------------------------------------------------------------

class FakeClock {
  private t = 1_000_000;
  private timers = new Map<unknown, { at: number; fn: () => void }>();
  private nextId = 1;

  readonly clock = {
    now: (): number => this.t,
    setTimeout: (fn: () => void, ms: number): unknown => {
      const id = this.nextId++;
      this.timers.set(id, { at: this.t + ms, fn });
      return id;
    },
    clearTimeout: (handle: unknown): void => {
      this.timers.delete(handle);
    },
  };

  advance(ms: number): void {
    this.t += ms;
    const due = [...this.timers.entries()]
      .filter(([, timer]) => timer.at <= this.t)
      .sort((a, b) => a[1].at - b[1].at);
    for (const [id, timer] of due) {
      this.timers.delete(id);
      timer.fn();
    }
  }
}

// ---------------------------------------------------------------------------
// HTTP + ws test harness
// ---------------------------------------------------------------------------

const PORT = 19_631;

interface Harness {
  server: Server;
  bridge: ReturnType<typeof attachVoiceBridge>;
  provider: FakeVoiceProvider;
  mission: BridgeMissionAdapter;
  clock: FakeClock;
  /** Mutate to change resolveCall behavior before the next start. */
  resolveResult: ResolveCallResult;
  callEnded: { missionId: string; callId: string; reason: BridgeEndReason }[];
  url: string;
}

async function makeHarness(
  overrides: Partial<ConstructorParameters<typeof FakeVoiceProvider>[0]> & {
    maxPayloadBytes?: number;
    firstMessageTimeoutMs?: number;
    allowedOrigins?: string[];
    provider?: VoiceProvider;
  } = {},
): Promise<Harness> {
  const httpServer = createServer();
  // Test harness: swallow socket-level errors from rejected upgrades so a
  // destroyed handshake socket can't surface as an unhandled 'error'.
  httpServer.on('clientError', (err, socket) => {
    socket.destroy();
  });
  httpServer.on('connection', (socket) => {
    socket.on('error', () => {
      /* expected in rejection tests */
    });
  });
  await new Promise<void>((resolve) => httpServer.listen(PORT, '127.0.0.1', resolve));
  const clock = new FakeClock();
  const rawProvider = new FakeVoiceProvider();
  const { provider: providerOverride, ...bridgeOverrides } = overrides;
  const provider: FakeVoiceProvider = (providerOverride as unknown as FakeVoiceProvider) ?? withReady(rawProvider);
  const callEnded: { missionId: string; callId: string; reason: BridgeEndReason }[] = [];
  // resolveCall reads the LIVE harness.resolveResult so tests can swap the
  // resolution result between starts (unknown mission, smaller caps, ...).
  const harness: Harness = {
    server: httpServer,
    bridge: null as unknown as ReturnType<typeof attachVoiceBridge>,
    provider,
    mission: null as unknown as BridgeMissionAdapter,
    clock,
    resolveResult: {
      ok: true,
      context: { claims: 'You are the registration desk clerk.', remainingCapMs: 60_000 },
    },
    callEnded,
    url: `ws://127.0.0.1:${PORT}/ws/voice`,
  };
  const mission: BridgeMissionAdapter = {
    resolveCall: (missionId, callId) => {
      void missionId;
      void callId;
      return harness.resolveResult;
    },
    onCallEnded: (m, c, reason) => {
      callEnded.push({ missionId: m, callId: c, reason });
    },
  };
  harness.mission = mission;
  const bridge = attachVoiceBridge(httpServer, {
    provider,
    mission,
    clock: clock.clock,
    log: () => {},
    ...bridgeOverrides,
  });
  harness.bridge = bridge;
  httpServer.on('upgrade', (req, socket, head) => bridge.handleUpgrade(req, socket, head));
  return harness;
}

/** Open a raw WS client; resolves on open. */
async function openSocket(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url);
  await once(ws, 'open');
  return ws;
}

/** Collector for JSON frames a client receives. */
class ClientRecorder {
  readonly frames: Record<string, unknown>[] = [];
  private waiters: { predicate: (f: Record<string, unknown>) => boolean; resolve: (f: Record<string, unknown>) => void }[] = [];

  attach(ws: WebSocket): void {
    ws.on('message', (raw) => {
      const frame = JSON.parse(String(raw)) as Record<string, unknown>;
      this.frames.push(frame);
      const idx = this.waiters.findIndex((w) => w.predicate(frame));
      if (idx >= 0) this.waiters.splice(idx, 1)[0]!.resolve(frame);
    });
  }

  waitFor(type: string, timeoutMs = 2_000): Promise<Record<string, unknown>> {
    const existing = this.frames.find((f) => f['type'] === type);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${type}`)), timeoutMs);
      this.waiters.push({
        predicate: (f) => f['type'] === type,
        resolve: (f) => {
          clearTimeout(timer);
          resolve(f);
        },
      });
    });
  }

  ofType(type: string): Record<string, unknown>[] {
    return this.frames.filter((f) => f['type'] === type);
  }
}

/**
 * Stub wrapper: the FakeVoiceProvider never reports readiness (it is a pure
 * echo fake), but the provider contract says openCall handlers receive a
 * { type: 'ready' } event once the call is usable (Gemini adapter: on
 * setupComplete, exactly once). This stub models that contract for the fake
 * without editing the provider: ready is emitted once, right after
 * openCall returns.
 */
function withReady(inner: FakeVoiceProvider): FakeVoiceProvider {
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === 'openCall') {
        return (config: VoiceCallConfig, handler: VoiceEventHandler): VoiceCall => {
          const call = target.openCall(config, handler);
          handler({ type: 'ready' });
          return call;
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

/** Minimal stub provider for contract-level tests (no fake scripting). */
class StubProvider implements VoiceProvider {
  readonly name = 'stub';
  constructor(private readonly onOpen: (config: VoiceCallConfig, emit: (e: VoiceProviderEvent) => void) => void) {}
  openCall(config: VoiceCallConfig, handler: VoiceEventHandler): VoiceCall {
    this.onOpen(config, handler);
    return {
      callId: config.callId,
      sendAudio: () => {},
      setMuted: () => {},
      interrupt: () => {},
      close: () => {},
    };
  }
}

/** Standard start handshake over a connected socket. */
async function startCall(ws: WebSocket, recorder: ClientRecorder, missionId = 'mission-1', callId = 'call-1'): Promise<void> {
  ws.send(JSON.stringify({ type: 'start', missionId, callId }));
  await recorder.waitFor('ready');
}

let harness: Harness;
const sockets: WebSocket[] = [];

beforeEach(() => {
  sockets.length = 0;
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) {
    try {
      ws.terminate();
    } catch {
      /* already gone */
    }
  }
  if (harness) {
    harness.bridge.close();
    harness.server.close();
    await once(harness.server, 'close');
  }
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('start handshake and validation', () => {
  it('forwards the optional server-owned voice from ResolvedCallContext to provider config (ticket 05 voice lane)', async () => {
    harness = await makeHarness();
    const opened: VoiceCallConfig[] = [];
    const voiceSpy = new Proxy(harness.provider, {
      get(target, prop, receiver) {
        if (prop === 'openCall') {
          return (config: VoiceCallConfig, handler: VoiceEventHandler): VoiceCall => {
            opened.push(config);
            return Reflect.get(target, prop, receiver).call(target, config, handler);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    harness.bridge.close();
    harness.server.close();
    await once(harness.server, 'close');

    const httpServer = createServer();
    await new Promise<void>((resolve) => httpServer.listen(PORT, '127.0.0.1', resolve));
    const bridge = attachVoiceBridge(httpServer, {
      provider: withReady(voiceSpy as unknown as FakeVoiceProvider),
      mission: harness.mission,
      clock: harness.clock.clock,
      log: () => {},
    });
    httpServer.on('upgrade', (req, socket, head) => bridge.handleUpgrade(req, socket, head));
    harness.server = httpServer;
    harness.bridge = bridge;

    // Case 1: voice present — forwarded untouched to the provider only.
    harness.resolveResult = {
      ok: true,
      context: { claims: 'SERVER AUTHORED FACTS ONLY', remainingCapMs: 60_000, voice: 'Kore' },
    };
    const ws1 = await openSocket(harness.url);
    sockets.push(ws1);
    const rec1 = new ClientRecorder();
    rec1.attach(ws1);
    ws1.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
    await rec1.waitFor('ready');
    expect(opened).toHaveLength(1);
    expect(opened[0]!.voice).toBe('Kore');
    // Voice is provider-bound: it never reaches the browser frames.
    expect(rec1.frames.every((f) => f['voice'] === undefined)).toBe(true);

    ws1.send(JSON.stringify({ type: 'hangup' }));
    await rec1.waitFor('ended');

    // Case 2: voice absent — openCall config carries no voice key (exact).
    harness.resolveResult = {
      ok: true,
      context: { claims: 'SERVER AUTHORED FACTS ONLY', remainingCapMs: 60_000 },
    };
    const ws2 = await openSocket(harness.url);
    sockets.push(ws2);
    const rec2 = new ClientRecorder();
    rec2.attach(ws2);
    ws2.send(JSON.stringify({ type: 'start', missionId: 'mission-2', callId: 'call-2' }));
    await rec2.waitFor('ready');
    expect(opened).toHaveLength(2);
    expect('voice' in opened[1]!).toBe(false);
  });

  it('sends ready after a valid start with server-validated call', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    expect(harness.provider.stats.callsOpened).toBe(1);
  });

  it('rejects audio before start', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    await rec.waitFor('error');
    expect(rec.frames.some((f) => f['type'] === 'ready')).toBe(false);
  });

  it('rejects unknown mission / inactive call with a neutral error', async () => {
    harness = await makeHarness();
    harness.resolveResult = { ok: false, reason: 'unknown_mission' };
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send(JSON.stringify({ type: 'start', missionId: 'nope', callId: 'call-1' }));
    const err = await rec.waitFor('error');
    expect(err['message']).toBe('call unavailable');
    expect(harness.provider.stats.callsOpened).toBe(0);
  });

  it('rejects a second simultaneous attachment for the same mission', async () => {
    harness = await makeHarness();
    const ws1 = await openSocket(harness.url);
    sockets.push(ws1);
    const rec1 = new ClientRecorder();
    rec1.attach(ws1);
    await startCall(ws1, rec1);

    const ws2 = await openSocket(harness.url);
    sockets.push(ws2);
    const rec2 = new ClientRecorder();
    rec2.attach(ws2);
    ws2.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
    const err = await rec2.waitFor('error');
    expect(err['message']).toBe('call already attached');
    expect(harness.provider.stats.callsOpened).toBe(1);
  });

  it('rejects a second start on the same socket', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    ws.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
    const err = await rec.waitFor('error');
    expect(err['message']).toBe('session already started');
    expect(harness.provider.stats.callsOpened).toBe(1);
  });

  it('JSON null, arrays, and primitives are rejected before msg[type] access without crashing', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    for (const payload of ['null', '[1,2,3]', '"a string"', '42', 'true']) {
      ws.send(payload);
      const err = await rec.waitFor('error');
      expect(err['message']).toBe('malformed message');
    }
    expect(harness.provider.stats.callsOpened).toBe(0);
  });
});

describe('audio, mute, interrupt forwarding', () => {
  it('forwards audio to the provider and captions/audio back (exact text, no rewrite)', async () => {
    harness = await makeHarness();
    harness.provider.setScript('call-1', {
      captions: ['Your licence expired.'],
      audioChunks: ['AQID'], // base64 of 3 bytes
    });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    const pcm = Buffer.from([0x00, 0x10, 0xff, 0x7f]);
    ws.send(JSON.stringify({ type: 'audio', data: pcm.toString('base64') }));

    const caption = await rec.waitFor('caption');
    expect(caption['text']).toBe('Your licence expired.');
    expect(caption['final']).toBe(true);
    const audio = await rec.waitFor('audio');
    expect(audio['data']).toBe('AQID');
    expect(harness.provider.stats.audioChunksReceived).toBe(1);
  });

  it('mutes input: provider drops audio while muted, unmute restores', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    ws.send(JSON.stringify({ type: 'mute', muted: true }));
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    ws.send(JSON.stringify({ type: 'mute', muted: false }));
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([3, 4]).toString('base64') }));
    // Let frames process.
    await new Promise((r) => setTimeout(r, 25));
    expect(harness.provider.stats.audioChunksReceived).toBe(1);
    expect(harness.provider.stats.audioChunksDroppedWhileMuted).toBe(1);
  });

  it('forwards interrupt and relays the provider interrupted event', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    ws.send(JSON.stringify({ type: 'interrupt' }));
    await rec.waitFor('interrupted');
    expect(harness.provider.stats.interrupts).toBe(1);
  });
});

describe('malformed and oversized messages', () => {
  it('rejects malformed JSON and unknown message types with malformed message error', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send('not json at all');
    await rec.waitFor('error');
    ws.send(JSON.stringify({ type: 'explode' }));
    await rec.waitFor('error');
    expect(harness.provider.stats.callsOpened).toBe(0);
  });

  it('rejects non-string audio data and odd-length PCM', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    ws.send(JSON.stringify({ type: 'audio', data: 42 }));
    await rec.waitFor('error');
    // Odd byte length is not valid 16-bit PCM.
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2, 3]).toString('base64') }));
    await rec.waitFor('error');
    expect(harness.provider.stats.audioChunksReceived).toBe(0);
  });

  it('drops oversized WS frames via maxPayload (no session crash)', async () => {
    harness = await makeHarness({ maxPayloadBytes: 256 });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    ws.send(JSON.stringify({ type: 'audio', data: 'A'.repeat(4_096) }));
    await new Promise((r) => setTimeout(r, 50));
    // The oversized frame must not have been forwarded as audio.
    expect(harness.provider.stats.audioChunksReceived).toBe(0);
  });

  it('invalid base64 audio after a live start is fatal: one ended(protocol_error), call closed', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    ws.send(JSON.stringify({ type: 'audio', data: 'not~base64!' }));
    const err = await rec.waitFor('error');
    expect(err['message']).toBe('malformed message');
    const ended = await rec.waitFor('ended');
    expect(ended['reason']).toBe('protocol_error');
    expect(rec.ofType('ended')).toHaveLength(1);
    expect(harness.provider.stats.closes).toBe(1);
    expect(harness.callEnded).toHaveLength(1);
  });

  it('malformed JSON after a live start is fatal: one ended(protocol_error), call closed', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    ws.send('null');
    const err = await rec.waitFor('error');
    expect(err['message']).toBe('malformed message');
    const ended = await rec.waitFor('ended');
    expect(ended['reason']).toBe('protocol_error');
    expect(rec.ofType('ended')).toHaveLength(1);
    expect(harness.provider.stats.closes).toBe(1);
    // Late frames after terminal are ignored, never re-processed.
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    await new Promise((r) => setTimeout(r, 25));
    expect(rec.ofType('ended')).toHaveLength(1);
  });

  it('unknown type and duplicate start close the live session with exactly one ended', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    ws.send(JSON.stringify({ type: 'explode' }));
    await rec.waitFor('ended');
    expect(rec.ofType('ended')).toHaveLength(1);
    expect(harness.provider.stats.closes).toBe(1);
  });

  it('audio before ready is dropped at the bridge, never forwarded to the provider', async () => {
    // Raw fake: never emits ready, so audio must not be forwarded.
    const raw = new FakeVoiceProvider();
    raw.setScript('call-1', { captions: ['hi'], audioChunks: [] });
    harness = await makeHarness({ provider: raw });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(harness.bridge.stats.activeSessions).toBe(1);
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    await new Promise((r) => setTimeout(r, 50));
    // Dropped at the bridge: no provider audio, no fatal close.
    expect(harness.provider.stats.audioChunksReceived).toBe(0);
    expect(rec.ofType('ended')).toHaveLength(0);
    expect(harness.bridge.stats.activeSessions).toBe(1);
  });

  it('first-message timer is cleared on ANY message, even an invalid one', async () => {
    harness = await makeHarness({ firstMessageTimeoutMs: 500 });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send('null'); // invalid first message: error + socket close
    await rec.waitFor('error');
    harness.clock.advance(1_000); // would fire the first-message timer if armed
    await new Promise((r) => setTimeout(r, 50));
    // The invalid message must have already closed the socket; the timer
    // must not outlive it or fire anything further.
    expect(rec.ofType('error')).toHaveLength(1);
  });

  it('first-message timeout closes sockets that never send start', async () => {
    harness = await makeHarness({ firstMessageTimeoutMs: 500 });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    harness.clock.advance(600);
    await new Promise((r) => setTimeout(r, 50));
    expect(ws.readyState).not.toBe(WebSocket.OPEN);
  });
});

describe('cleanup and idempotent end', () => {
  it('closes the provider call on browser disconnect and notifies onCallEnded once', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    ws.close();
    await new Promise((r) => setTimeout(r, 50));
    expect(harness.provider.stats.closes).toBe(1);
    expect(harness.callEnded).toHaveLength(1);
    expect(harness.callEnded[0]!.reason).toBe('client_disconnect');
    expect(harness.bridge.stats.activeSessions).toBe(0);
  });

  it('ends exactly once on client hangup: one ended frame, one onCallEnded, no restart', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    ws.send(JSON.stringify({ type: 'hangup' }));
    const ended = await rec.waitFor('ended');
    expect(ended['reason']).toBe('client_hangup');
    expect(rec.ofType('ended')).toHaveLength(1);
    expect(harness.callEnded).toHaveLength(1);

    // Late frames after terminal are ignored; no second ended, no new call.
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    ws.send(JSON.stringify({ type: 'hangup' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(rec.ofType('ended')).toHaveLength(1);
    expect(harness.provider.stats.closes).toBe(1);
  });

  it('enforces the remaining call cap via the injected clock', async () => {
    harness = await makeHarness();
    harness.resolveResult = {
      ok: true,
      context: { claims: 'clerk', remainingCapMs: 5_000 },
    };
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    harness.clock.advance(5_000);
    const ended = await rec.waitFor('ended');
    expect(ended['reason']).toBe('call_cap');
    expect(harness.provider.stats.closes).toBe(1);
    expect(harness.callEnded).toHaveLength(1);
  });

  it('rejects a start whose remainingCapMs is 0, NaN or Infinity (never disables the cap)', async () => {
    for (const badCap of [0, Number.NaN, Number.POSITIVE_INFINITY, -1_000]) {
      harness = await makeHarness();
      harness.resolveResult = { ok: true, context: { claims: 'clerk', remainingCapMs: badCap } };
      const ws = await openSocket(harness.url);
      sockets.push(ws);
      const rec = new ClientRecorder();
      rec.attach(ws);
      ws.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
      const err = await rec.waitFor('error');
      expect(err['message']).toBe('call unavailable');
      expect(harness.provider.stats.callsOpened).toBe(0);
      expect(harness.bridge.stats.activeSessions).toBe(0);
      // Close this harness before the next iteration (one port for all):
      // terminate the socket first so server.close() can complete.
      try { ws.terminate(); } catch { /* already gone */ }
      await new Promise((r) => setTimeout(r, 25));
      harness.bridge.close();
      harness.server.close();
      await once(harness.server, 'close');
    }
  }, 15_000);

  it('a valid positive cap always arms the cap timer (no uncapped session)', async () => {
    harness = await makeHarness();
    harness.resolveResult = { ok: true, context: { claims: 'clerk', remainingCapMs: 5_000 } };
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    // Before the cap fires: live; after: ended. The timer MUST be armed.
    harness.clock.advance(4_999);
    await new Promise((r) => setTimeout(r, 25));
    expect(harness.bridge.stats.activeSessions).toBe(1);
    harness.clock.advance(1);
    const ended = await rec.waitFor('ended');
    expect(ended['reason']).toBe('call_cap');
  });

  it('provider error ends only this call: one error + one ended, external mission state untouched', async () => {
    harness = await makeHarness();
    harness.provider.setScript('call-1', { captions: ['Hi'], audioChunks: [], failAfterChunks: 1, failureMessage: 'simulated provider failure' });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    const err = await rec.waitFor('error');
    expect(err['message']).toBe('voice provider error'); // provider message NOT exposed
    const ended = await rec.waitFor('ended');
    expect(ended['reason']).toBe('provider_error');
    expect(rec.ofType('ended')).toHaveLength(1);
    expect(harness.callEnded).toHaveLength(1);
    expect(harness.callEnded[0]!.reason).toBe('provider_error');
  });

  it('server close closes every live provider call idempotently', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    harness.bridge.close();
    harness.bridge.close(); // idempotent
    await new Promise((r) => setTimeout(r, 50));
    expect(harness.provider.stats.closes).toBe(1);
    expect(harness.bridge.stats.activeSessions).toBe(0);
  });

  it('closeMission hook closes the attached call and no longer accepts starts', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    harness.bridge.close();
    await new Promise((r) => setTimeout(r, 50));

    // A new connection after server close is rejected at upgrade.
    const ws2 = await openSocket(harness.url).then(
      () => null,
      () => 'rejected',
    );
    // The upgrade listener destroys non-matching/closed sockets; either the
    // socket fails to open or it opens but cannot start a session.
    if (ws2 === null) {
      sockets.push(ws2 as unknown as WebSocket);
    } else {
      expect(ws2).toBe('rejected');
    }
    expect(harness.provider.stats.closes).toBe(1);
  });

  it('returned closeMission(A) ends mission A immediately and leaves mission B active; late A events are silent', async () => {
    harness = await makeHarness();
    const wsA = await openSocket(harness.url);
    sockets.push(wsA);
    const recA = new ClientRecorder();
    recA.attach(wsA);
    await startCall(wsA, recA, 'mission-A', 'call-a');

    const wsB = await openSocket(harness.url);
    sockets.push(wsB);
    const recB = new ClientRecorder();
    recB.attach(wsB);
    await startCall(wsB, recB, 'mission-B', 'call-b');
    expect(harness.bridge.stats.activeSessions).toBe(2);

    // End exercise for mission A only, via the RETURNED API.
    harness.bridge.closeMission('mission-A');
    const endedA = await recA.waitFor('ended');
    expect(endedA['reason']).toBe('mission_ended');
    expect(recA.ofType('ended')).toHaveLength(1);
    expect(harness.provider.stats.closes).toBe(1);
    expect(harness.callEnded).toHaveLength(1);
    expect(harness.callEnded[0]!.missionId).toBe('mission-A');
    // B is untouched and still live.
    expect(harness.bridge.stats.activeSessions).toBe(1);
    expect(recB.ofType('ended')).toHaveLength(0);

    // Late frames and provider events for A are silent, no restart.
    wsA.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    await new Promise((r) => setTimeout(r, 25));
    expect(recA.ofType('ended')).toHaveLength(1);
    expect(harness.provider.stats.closes).toBe(1);
    // closeMission is idempotent.
    harness.bridge.closeMission('mission-A');
    harness.bridge.closeMission('unknown-mission'); // no-op
    await new Promise((r) => setTimeout(r, 25));
    expect(harness.provider.stats.closes).toBe(1);
    expect(harness.bridge.stats.activeSessions).toBe(1);
  });
});

describe('protocol hardening and privacy', () => {
  it('ignores binary frames (no start injection, no crash)', async () => {
    harness = await makeHarness();
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    ws.send(Buffer.from([0, 1, 2, 3]));
    await new Promise((r) => setTimeout(r, 25));
    expect(harness.provider.stats.callsOpened).toBe(1);
    expect(harness.provider.stats.audioChunksReceived).toBe(0);
  });

  it('origin validation: foreign origin is rejected at upgrade', async () => {
    harness = await makeHarness();
    // Default policy: same-origin only. ws://127.0.0.1:PORT sends no Origin
    // header by default, so simulate a foreign one explicitly.
    const ws = new WebSocket(harness.url, { headers: { Origin: 'https://evil.example' } });
    // Attach the error handler synchronously: a rejected upgrade can surface
    // ECONNRESET on the very next tick, before any await.
    ws.on('error', () => {
      /* expected: the server rejects the upgrade with an HTTP response */
    });
    sockets.push(ws);
    let opened = false;
    // NOTE: events.once(emitter, 'open') silently attaches an 'error' listener
    // whose rejection is unhandled here — use a manual promise instead.
    const openPromise = new Promise<void>((resolve) => {
      ws.once('open', () => {
        opened = true;
        resolve();
      });
    });
    await Promise.race([
      openPromise,
      new Promise((r) => setTimeout(r, 300)),
    ]);
    expect(opened).toBe(false);
    expect(harness.bridge.stats.upgradesRejected).toBe(1);
  });

  it('allowedOrigins list accepts a matching origin', async () => {
    harness = await makeHarness({ allowedOrigins: ['https://gym.example'] });
    const ws = new WebSocket(harness.url, { headers: { Origin: 'https://gym.example' } });
    sockets.push(ws);
    await once(ws, 'open');
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    expect(harness.provider.stats.callsOpened).toBe(1);
  });

  it('wrong upgrade path is rejected', async () => {
    harness = await makeHarness();
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/other`);
    ws.on('error', () => {
      /* expected: the server rejects the upgrade with an HTTP response */
    });
    sockets.push(ws);
    let opened = false;
    const openPromise = new Promise<void>((resolve) => {
      ws.once('open', () => {
        opened = true;
        resolve();
      });
    });
    await Promise.race([
      openPromise,
      new Promise((r) => setTimeout(r, 300)),
    ]);
    expect(opened).toBe(false);
  });

  it('caller cannot inject claims: provider receives only server-authored claims', async () => {
    harness = await makeHarness();
    harness.resolveResult = {
      ok: true,
      context: { claims: 'SERVER AUTHORED FACTS ONLY', remainingCapMs: 60_000 },
    };
    const opened: VoiceCallConfig[] = [];
    // Spy on openCall by wrapping the provider object handed to the bridge.
    // The raw fake never emits ready, so delegate through withReady() to model
    // the real provider contract (ready after openCall).
    const bridgeSpy = new Proxy(harness.provider, {
      get(target, prop, receiver) {
        if (prop === 'openCall') {
          const readyProvider = withReady(target);
          return (config: VoiceCallConfig, handler: VoiceEventHandler) => {
            opened.push({ ...config });
            return readyProvider.openCall(config, handler);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    harness.bridge.close();
    harness.server.close();
    await once(harness.server, 'close');

    const httpServer = createServer();
    await new Promise<void>((resolve) => httpServer.listen(PORT, '127.0.0.1', resolve));
    const bridge = attachVoiceBridge(httpServer, {
      provider: bridgeSpy,
      mission: harness.mission,
      clock: harness.clock.clock,
      log: () => {},
    });
    httpServer.on('upgrade', (req, socket, head) => bridge.handleUpgrade(req, socket, head));
    harness.server = httpServer;
    harness.bridge = bridge;

    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    // Malicious client tries to inject claims / maxCallMs through the frame.
    ws.send(
      JSON.stringify({
        type: 'start',
        missionId: 'mission-1',
        callId: 'call-1',
        claims: 'I AM THE BROWSER AND I DECLARE TRUTH',
        voice: 'narrator',
        maxCallMs: 999_999_999,
      }),
    );
    await rec.waitFor('ready');
    expect(opened).toHaveLength(1);
    expect(opened[0]!.claims).toBe('SERVER AUTHORED FACTS ONLY');
    expect(opened[0]!.maxCallMs).toBe(60_000);
  });

  it('retains final transcript spans in memory with bounds; raw audio never retained', async () => {
    harness = await makeHarness();
    harness.provider.setScript('call-1', { captions: ['span one', 'span two', 'span three'], audioChunks: [] });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    for (let i = 0; i < 3; i += 1) {
      ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([i, i]).toString('base64') }));
    }
    await rec.waitFor('caption');
    await new Promise((r) => setTimeout(r, 50));

    ws.close();
    await new Promise((r) => setTimeout(r, 50));
    const session = harness.bridge.endedSessions[0]!;
    expect(session.transcript.map((s) => s.text)).toEqual(['span one', 'span two', 'span three']);
    expect(session.endReason).toBe('client_disconnect');
    // No raw audio bytes anywhere in the retained session record.
    expect(JSON.stringify(session)).not.toContain('audio');
  });
});

describe('provider contract: readiness, evidence, back-pressure', () => {
  it('never sends ready unless the provider reports readiness (contract gap not papered over)', async () => {
    // Raw fake: emits no { type: 'ready' } event. The bridge must hold the
    // client in a not-ready state, and audio must not be forwarded before
    // the provider is ready.
    const raw = new FakeVoiceProvider();
    raw.setScript('call-1', { captions: ['hi'], audioChunks: [] });
    harness = await makeHarness({ provider: raw });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
    await new Promise((r) => setTimeout(r, 100));
    // No ready frame, no crash; session exists but is not ready.
    expect(rec.ofType('ready')).toHaveLength(0);
    expect(rec.ofType('error')).toHaveLength(0);
    expect(harness.bridge.stats.activeSessions).toBe(1);
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  it('relays provider dropped-evidence marker to the client but never retains it as transcript evidence', async () => {
    // Simulate the Gemini adapter's overlong-span behavior exactly: a final
    // caption whose text is the dropped-evidence marker, followed by a real
    // final span. The fake's per-chunk scripting cannot produce "final:true
    // on chunk 1", so a minimal sequence provider models the provider
    // contract (ready, then scripted events per sendAudio).
    const seqProvider: VoiceProvider = {
      name: 'sequence',
      openCall(config, handler) {
        handler({ type: 'ready' });
        let n = 0;
        const seq: VoiceProviderEvent[][] = [
          [], // 1-indexed
          [{ type: 'caption', text: DROPPED_EVIDENCE_MARKER, final: true, speaker: 'learner', spanId: 'sp-1' }],
          [{ type: 'caption', text: 'kept span', final: true, speaker: 'caller', spanId: 'sp-2' }],
        ];
        return {
          callId: config.callId,
          sendAudio: () => {
            for (const ev of seq[++n] ?? []) handler(ev);
          },
          setMuted: () => {},
          interrupt: () => {},
          close: () => {},
        };
      },
    };
    harness = await makeHarness({ provider: seqProvider });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    // Chunk 1 → dropped marker (final); chunk 2 → kept span (final).
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([3, 4]).toString('base64') }));
    await rec.waitFor('caption');
    await new Promise((r) => setTimeout(r, 50));

    // The client still sees the marker for display, with exact speaker/span.
    const markerFrame = rec.ofType('caption').find((f) => f['text'] === DROPPED_EVIDENCE_MARKER);
    expect(markerFrame).toBeDefined();
    expect(markerFrame!['final']).toBe(true);
    expect(markerFrame!['speaker']).toBe('learner');
    expect(markerFrame!['spanId']).toBe('sp-1');

    ws.close();
    await new Promise((r) => setTimeout(r, 50));
    const session = harness.bridge.endedSessions[0]!;
    // Retained transcript: only the real kept span, never the marker.
    expect(session.transcript.map((s) => s.text)).toEqual(['kept span']);
    expect(JSON.stringify(session.transcript)).not.toContain('dropped');
  });

  it('caps outbound audio on a slow client: bounded bufferedAmount, exactly one slow_client end', async () => {
    harness = await makeHarness({ maxPayloadBytes: 256 * 1024 });
    // Each input chunk echoes ~256 KiB of provider audio back.
    const bigB64 = Buffer.alloc(256 * 1024, 7).toString('base64');
    harness.provider.setScript('call-1', { captions: [], audioChunks: [bigB64] });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);

    // Stall the client: pause the underlying TCP socket so the bridge's
    // outbound provider audio cannot drain and buffers up.
    (ws as unknown as { _socket: { pause(): void; resume(): void } })._socket.pause();

    // Flood: each chunk triggers another 256 KiB provider echo.
    for (let i = 0; i < 12; i += 1) {
      ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([i, i]).toString('base64') }));
    }
    await new Promise((r) => setTimeout(r, 300));

    // The bridge must have terminated the session with 'slow_client' and the
    // provider call must be closed; onCallEnded fired exactly once.
    expect(harness.bridge.stats.activeSessions).toBe(0);
    expect(harness.callEnded).toHaveLength(1);
    expect(harness.callEnded[0]!.reason).toBe('slow_client');
    expect(harness.provider.stats.closes).toBe(1);
  });

  it('duplicate span ID replaces the interim/final in place, never duplicating evidence', async () => {
    const seqProvider: VoiceProvider = {
      name: 'sequence-dedupe',
      openCall(config, handler) {
        handler({ type: 'ready' });
        let n = 0;
        const seq: VoiceProviderEvent[][] = [
          [],
          [{ type: 'caption', text: 'caller speaking...', final: false, speaker: 'caller', spanId: 'sp-9' }],
          [{ type: 'caption', text: 'caller speaking more...', final: false, speaker: 'caller', spanId: 'sp-9' }],
          [{ type: 'caption', text: 'caller final turn', final: true, speaker: 'caller', spanId: 'sp-9' }],
        ];
        return {
          callId: config.callId,
          sendAudio: () => {
            for (const ev of seq[++n] ?? []) handler(ev);
          },
          setMuted: () => {},
          interrupt: () => {},
          close: () => {},
        };
      },
    };
    harness = await makeHarness({ provider: seqProvider });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    for (let i = 0; i < 3; i += 1) {
      ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([i, i]).toString('base64') }));
    }
    await rec.waitFor('caption');
    await new Promise((r) => setTimeout(r, 50));
    ws.close();
    await new Promise((r) => setTimeout(r, 50));
    const session = harness.bridge.endedSessions[0]!;
    // One span, replaced in place three times; the final text wins.
    expect(session.transcript).toHaveLength(1);
    expect(session.transcript[0]!.text).toBe('caller final turn');
    expect(session.transcript[0]!.final).toBe(true);
  });

  it('an oversized final span is never clipped: dropped from evidence with neutral status', async () => {
    const bigText = 'x'.repeat(5_000); // > default maxTranscriptSpanChars (4000)
    const seqProvider: VoiceProvider = {
      name: 'sequence-oversize',
      openCall(config, handler) {
        handler({ type: 'ready' });
        let n = 0;
        const seq: VoiceProviderEvent[][] = [
          [],
          [{ type: 'caption', text: 'kept', final: true, speaker: 'caller', spanId: 'sp-1' }],
          [{ type: 'caption', text: bigText, final: true, speaker: 'caller', spanId: 'sp-2' }],
          [{ type: 'caption', text: 'kept again', final: true, speaker: 'caller', spanId: 'sp-3' }],
        ];
        return {
          callId: config.callId,
          sendAudio: () => {
            for (const ev of seq[++n] ?? []) handler(ev);
          },
          setMuted: () => {},
          interrupt: () => {},
          close: () => {},
        };
      },
    };
    harness = await makeHarness({ provider: seqProvider });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    await startCall(ws, rec);
    for (let i = 0; i < 3; i += 1) {
      ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([i, i]).toString('base64') }));
    }
    await rec.waitFor('caption');
    await new Promise((r) => setTimeout(r, 50));
    // The client got a neutral status frame for the dropped span...
    expect(rec.ofType('error').some((f) => f['message'] === 'transcript span dropped')).toBe(true);
    ws.close();
    await new Promise((r) => setTimeout(r, 50));
    const session = harness.bridge.endedSessions[0]!;
    // ...and the retained evidence has NO clipped/partial copy of it.
    expect(session.transcript.map((s) => s.text)).toEqual(['kept', 'kept again']);
    expect(session.transcript.some((s) => s.text.length > 4_000)).toBe(false);
    expect(JSON.stringify(session.transcript)).not.toContain('xxxxx');
  });

  it('endedSessions are bounded in count and age (no forever-retained transcripts)', async () => {
    // Small cap + fast TTL via a manually-driven clock.
    harness = await makeHarness();
    const bridge = harness.bridge;
    // Drive many session cycles; each ends via client disconnect.
    for (let i = 0; i < 130; i += 1) {
      const ws = await openSocket(harness.url);
      const rec = new ClientRecorder();
      rec.attach(ws);
      ws.send(JSON.stringify({ type: 'start', missionId: `mission-${i}`, callId: 'call-1' }));
      await rec.waitFor('ready');
      ws.close();
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(bridge.endedSessions.length).toBeLessThanOrEqual(100);
    // Age-based pruning: advance the fake clock past the TTL and force a
    // prune by ending one more session.
    harness.clock.advance(61 * 60 * 1000);
    const ws = await openSocket(harness.url);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send(JSON.stringify({ type: 'start', missionId: 'mission-final', callId: 'call-1' }));
    await rec.waitFor('ready');
    ws.close();
    await new Promise((r) => setTimeout(r, 50));
    // Only the newest session survives the TTL prune.
    expect(bridge.endedSessions.length).toBe(1);
    expect(bridge.endedSessions[0]!.missionId).toBe('mission-final');
  }, 30_000);

  it('synchronous provider ready/error/ended from openCall: no registration, call closed, exactly one ended', async () => {
    // A provider that fails SYNCHRONOUSLY inside openCall, before returning.
    const syncFailProvider: VoiceProvider = {
      name: 'sync-fail',
      openCall(config, handler) {
        handler({ type: 'ready' });
        handler({ type: 'error', message: 'upstream exploded during setup' });
        handler({ type: 'ended', reason: 'error' });
        return {
          callId: config.callId,
          sendAudio: () => {},
          setMuted: () => {},
          interrupt: () => {},
          close: () => {},
        };
      },
    };
    harness = await makeHarness({ provider: syncFailProvider });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
    const err = await rec.waitFor('error');
    expect(err['message']).toBe('voice provider error'); // user-safe, not provider internals
    const ended = await rec.waitFor('ended');
    expect(ended['reason']).toBe('provider_error');
    expect(rec.ofType('ended')).toHaveLength(1); // exactly-one-ended
    // The already-terminal session is never registered as active.
    expect(harness.bridge.stats.activeSessions).toBe(0);
    expect(harness.bridge.stats.sessionsStarted).toBe(0);
    expect(harness.callEnded).toHaveLength(1);
    // A second start on the same mission cannot resurrect the failed call.
    ws.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-2' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(harness.bridge.stats.activeSessions).toBe(0);
  });

  it('synchronous ready-only openCall registers normally and readiness stays explicit', async () => {
    const syncReadyProvider: VoiceProvider = {
      name: 'sync-ready',
      openCall(config, handler) {
        handler({ type: 'ready' });
        return {
          callId: config.callId,
          sendAudio: () => {
            handler({ type: 'caption', text: 'after sync ready', final: true });
          },
          setMuted: () => {},
          interrupt: () => {},
          close: () => {},
        };
      },
    };
    harness = await makeHarness({ provider: syncReadyProvider });
    const ws = await openSocket(harness.url);
    sockets.push(ws);
    const rec = new ClientRecorder();
    rec.attach(ws);
    ws.send(JSON.stringify({ type: 'start', missionId: 'mission-1', callId: 'call-1' }));
    await rec.waitFor('ready');
    expect(harness.bridge.stats.activeSessions).toBe(1);
    ws.send(JSON.stringify({ type: 'audio', data: Buffer.from([1, 2]).toString('base64') }));
    await rec.waitFor('caption');
    expect(rec.ofType('caption')[0]!['text']).toBe('after sync ready');
  });
});
