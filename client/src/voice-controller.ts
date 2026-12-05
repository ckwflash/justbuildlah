// Browser voice controller foundation for Scam Gym ticket 04 (first live
// voice encounter) and ticket 05 (lifecycle hardening).
//
// This module is a hooks-independent controller class that the future React
// UI (App/CallView) will drive through explicit user actions. It owns the
// full client voice lifecycle:
//
//   idle → requesting_permission → connecting → active → ended | error
//
// Bridge protocol (server-side voice WS; the backend turns these messages
// into VoiceProvider adapter calls, see server/src/voice-provider.ts):
//   browser → server : { type: 'audio', data: <base64 16-bit LE mono PCM
//                       captured at 16 kHz> }          (bounded chunks)
//                      { type: 'mute', muted: boolean }
//                      { type: 'interrupt' }
//                      { type: 'hangup' }               (client-initiated close)
//   server → browser : { type: 'ready' }            (gates all upstream sends)
//                      { type: 'audio', data: <base64 24 kHz PCM downlink> }
//                      { type: 'caption', text, final, speaker?, spanId? }
//                      { type: 'interrupted' }
//                      { type: 'error', message }
//                      { type: 'ended', reason }
//
// Security/privacy contract (scam-gym.md AC7):
//  - The WS route is same-origin and configurable; the client sends only
//    neutral ids (missionId/callId strings) — never truth flags, never
//    credentials. Any provider key stays server-side.
//  - Captions carry only speaker/final/spanId metadata and exact text; the
//    controller never attaches or infers caller truth.
//
// Everything environment-touching is injectable so tests run offline with
// zero network and zero real audio hardware:
//   getUserMedia, WebSocket constructor, AudioContext factory, clock.
// A controllable Clock (as in server/src/voice-provider.ts) drives timeouts.

import type { Clock } from '../../server/src/voice-provider';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type VoiceControllerState =
  | 'idle'
  | 'requesting_permission'
  | 'connecting'
  | 'active'
  | 'ended'
  | 'error';

/** Caption as shown to the learner: exact text plus neutral metadata only. */
export interface VoiceCaption {
  /** Neutral speaker label supplied by the bridge (e.g. 'caller'/'learner'). */
  speaker: string | null;
  final: boolean;
  /** Bridge-supplied span id for transcript grounding, when available. */
  spanId: string | null;
  /** Exact caption text; never modified or re-labelled by the controller. */
  text: string;
}

export type VoiceFailureReason =
  | 'permission_denied'
  | 'connection_failed'
  | 'provider_error'
  | 'ended';

/** User-safe view: no internals, no truth, no provider details. */
export interface VoiceControllerView {
  state: VoiceControllerState;
  muted: boolean;
  captions: VoiceCaption[];
  /** User-safe error message when state is 'error'; otherwise null. */
  error: string | null;
  failureReason: VoiceFailureReason | null;
}

/** Start options; ids are neutral strings chosen by the UI/mission engine. */
export interface VoiceStartOptions {
  missionId: string;
  callId: string;
}

export interface VoiceControllerOptions {
  /** Same-origin backend voice WS route. Default '/ws/voice'. */
  wsUrl?: string;
  clock?: Clock;
  /** Overrides, used by tests; production defaults resolve in start(). */
  getUserMedia?: (constraints: { audio: boolean; video: boolean }) => Promise<unknown>;
  WebSocketImpl?: unknown;
  AudioContextImpl?: unknown;
  /** Downsampled capture worklet URL. Default '/pcm-capture-worklet.js'. */
  workletUrl?: string;
  /** Max caption entries retained in the view. Default 200. */
  maxCaptions?: number;
  /** Max bytes of outgoing audio queued before ready (bounded, no unbounded queue). Default 32768. */
  maxPendingAudioBytes?: number;
  /** Max bytes allowed in socket bufferedAmount before dropping frames. Default 262144. */
  maxBufferedAmountBytes?: number;
  /** Max downlink chunks held in the playback queue before dropping oldest. Default 64. */
  maxPlaybackQueueChunks?: number;
  /** Max seconds of downlink audio held in the playback queue. Default 30. */
  maxPlaybackQueueSeconds?: number;
  /** Max bytes of a single incoming audio frame (base64 or binary). Default 1 MiB. */
  maxIncomingAudioBytes?: number;
  /** Max characters of one bridge JSON message; larger frames are ignored. Default 262144. */
  maxBridgeMessageChars?: number;
  /** Max characters of one caption; longer captions are dropped (never truncated). Default 4000. */
  maxCaptionChars?: number;
  /** Max samples in one worklet capture chunk; larger chunks are dropped. Default 65536. */
  maxCaptureChunkSamples?: number;
  /** Permission request timeout in ms. Default 10000. */
  permissionTimeoutMs?: number;
  /** WS open timeout in ms. Default 10000. */
  connectTimeoutMs?: number;
}

export class VoiceControllerError extends Error {}

// ---------------------------------------------------------------------------
// Minimal structural types (avoid DOM lib dependence in tests)
// ---------------------------------------------------------------------------

export interface InjectedMediaStreamTrack {
  stop(): void;
  readonly kind: string;
  readonly enabled: boolean;
}

export interface InjectedMediaStream {
  getTracks(): InjectedMediaStreamTrack[];
}

export interface InjectedAudioNode {
  connect(destination: unknown): void;
  disconnect(): void;
}

/** Faithful subset of AudioBuffer used for downlink playback. */
export interface InjectedAudioBuffer {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
  copyToChannel(source: Float32Array, channelNumber: number, bufferOffset?: number): void;
}

/** Faithful subset of AudioBufferSourceNode used for downlink playback. */
export interface InjectedAudioBufferSourceNode extends InjectedAudioNode {
  buffer: InjectedAudioBuffer | null;
  onended: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

/** Faithful subset of GainNode used to keep the capture worklet pulled. */
export interface InjectedGainNode extends InjectedAudioNode {
  readonly gain: { value: number };
}

export interface InjectedAudioWorkletNode extends InjectedAudioNode {
  port: { postMessage(message: unknown): void; onmessage: ((event: { data: unknown }) => void) | null };
}

export interface InjectedAudioContext {
  sampleRate: number;
  state: string;
  /** Render clock in seconds; drives playback scheduling. */
  readonly currentTime: number;
  /** Final sink of the audio graph. */
  readonly destination: unknown;
  audioWorklet?: {
    addModule(url: string): Promise<void>;
  };
  createMediaStreamSource(stream: InjectedMediaStream): InjectedAudioNode;
  createWorkletNode?(): InjectedAudioWorkletNode;
  createBuffer(channels: number, length: number, sampleRate: number): InjectedAudioBuffer;
  createBufferSource(): InjectedAudioBufferSourceNode;
  /** Optional; when present the capture worklet is muted through it. */
  createGain?(): InjectedGainNode;
  resume(): Promise<void>;
  close(): Promise<void>;
}

export type InjectedWebSocketLike = {
  binaryType: string;
  bufferedAmount: number;
  readyState: number;
  send(data: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
};

export const WS_CONNECTING = 0;
export const WS_OPEN = 1;
export const WS_CLOSING = 2;
export const WS_CLOSED = 3;

/** Base64 helpers (no Buffer in browser code). */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Convert a Float32 buffer to 16-bit LE PCM bytes. */
export function float32ToPcm16Bytes(input: Float32Array): Uint8Array {
  const pcm = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const s = Math.max(-1, Math.min(1, input[i]!));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return new Uint8Array(pcm.buffer);
}

/** Naive linear resampler used by the capture path (in → 16 kHz). */
export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const frac = src - i0;
    out[i] = input[i0]! * (1 - frac) + input[i1]! * frac;
  }
  return out;
}

/**
 * Parse raw 24 kHz 16-bit LE mono PCM into a Float32Array for playback.
 * Downlink audio arrives as binary WS frames.
 */
export function pcm16BytesToFloat32(bytes: Uint8Array, _contextSampleRate: number): Float32Array {
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const out = new Float32Array(pcm.length);
  // 0x8000 maps to exactly 1.0 (symmetric full-scale decode).
  for (let i = 0; i < pcm.length; i += 1) {
    out[i] = pcm[i]! < 0 ? pcm[i]! / 0x8000 : pcm[i]! / 0x7fff;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Playback queue: ordered 24 kHz chunks, immediate stop, bounded
// ---------------------------------------------------------------------------

interface QueuedAudio {
  source: InjectedAudioBufferSourceNode;
  seconds: number;
}

/**
 * Bounded FIFO of scheduled downlink sources. Interrupt clears the queue but
 * does NOT latch: the next provider turn schedules fresh. A source that fires
 * onended is removed so the queue tracks what is actually playing.
 */
class PlaybackQueue {
  private items: QueuedAudio[] = [];

  constructor(
    private readonly maxChunks: number,
    private readonly maxSeconds: number,
  ) {}

  /**
   * Queue a source; returns false when the chunk cannot fit the bounds
   * (oldest sources are stopped+disconnected to make room, exactly like a
   * bounded lossy buffer).
   */
  enqueue(source: InjectedAudioBufferSourceNode, seconds: number): boolean {
    // Make room first: drop+halt oldest chunks beyond BOTH bounds.
    while (this.items.length >= this.maxChunks || this.queuedSeconds + seconds > this.maxSeconds) {
      const dropped = this.items.shift();
      if (!dropped) return seconds > this.maxSeconds; // oversized single chunk
      this.halt(dropped.source);
    }
    this.items.push({ source, seconds });
    return true;
  }

  /** Drop a finished source from the tracking list (its onended handler). */
  remove(source: InjectedAudioBufferSourceNode): void {
    this.items = this.items.filter((item) => item.source !== source);
  }

  get pending(): number {
    return this.items.length;
  }

  get queuedSeconds(): number {
    return this.items.reduce((sum, item) => sum + item.seconds, 0);
  }

  /** Immediately stop and disconnect every queued/playing source. */
  stopAll(): void {
    for (const item of this.items) this.halt(item.source);
    this.items = [];
  }

  private halt(source: InjectedAudioBufferSourceNode): void {
    try {
      source.stop();
    } catch {
      /* already stopped */
    }
    try {
      source.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}

/** Simple generation token: callbacks from an older generation are ignored. */
class Generation {
  private current = 0;

  begin(): number {
    this.current += 1;
    return this.current;
  }

  /** Invalidate the current generation without starting a new one (end()). */
  invalidate(): void {
    this.current += 1;
  }

  isCurrent(token: number): boolean {
    return token === this.current;
  }
}

// ---------------------------------------------------------------------------
// VoiceController
// ---------------------------------------------------------------------------

export class VoiceController {
  private readonly clock: Clock;
  private readonly wsUrl: string;
  private readonly getUserMediaOverride?: VoiceControllerOptions['getUserMedia'];
  private readonly WebSocketImpl: unknown;
  private readonly AudioContextImpl: unknown;
  private readonly workletUrl: string;
  private readonly maxCaptions: number;
  private readonly maxPendingAudioBytes: number;
  private readonly maxBufferedAmountBytes: number;
  private readonly maxPlaybackQueueChunks: number;
  private readonly maxPlaybackQueueSeconds: number;
  private readonly maxIncomingAudioBytes: number;
  private readonly maxBridgeMessageChars: number;
  private readonly maxCaptionChars: number;
  private readonly maxCaptureChunkSamples: number;
  private readonly permissionTimeoutMs: number;
  private readonly connectTimeoutMs: number;

  private state: VoiceControllerState = 'idle';
  private muted = false;
  private captions: VoiceCaption[] = [];
  private error: string | null = null;
  private failureReason: VoiceFailureReason | null = null;

  private readonly generation = new Generation();
  private viewListeners = new Set<() => void>();

  // Per-generation resources (all created inside start()).
  private stream: InjectedMediaStream | null = null;
  private audioContext: InjectedAudioContext | null = null;
  private workletNode: InjectedAudioWorkletNode | null = null;
  private sourceNode: InjectedAudioNode | null = null;
  private socket: InjectedWebSocketLike | null = null;
  private playback: PlaybackQueue;
  /** Seconds (in ctx.currentTime units) already scheduled for playback. */
  private nextScheduledAt = 0;
  /** Muted gain node keeping the capture worklet pulled (if ctx supports it). */
  private silentGain: InjectedGainNode | null = null;
  private ready = false;
  private pendingAudioBytes = 0;
  private pendingAudio: string[] = [];
  /** Guards double cleanup and lets tests assert "exactly once". */
  private cleanupCounts = { tracks: 0, nodes: 0, context: 0, socket: 0 };
  private endedEmitted = false;

  // Injected timers awaiting cancellation.
  private timers: unknown[] = [];

  constructor(options: VoiceControllerOptions = {}) {
    this.wsUrl = options.wsUrl ?? '/ws/voice';
    this.clock = options.clock ?? {
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    };
    this.getUserMediaOverride = options.getUserMedia;
    this.WebSocketImpl = options.WebSocketImpl ?? null;
    this.AudioContextImpl = options.AudioContextImpl ?? null;
    this.workletUrl = options.workletUrl ?? '/pcm-capture-worklet.js';
    this.maxCaptions = options.maxCaptions ?? 200;
    this.maxPendingAudioBytes = options.maxPendingAudioBytes ?? 32_768;
    this.maxBufferedAmountBytes = options.maxBufferedAmountBytes ?? 262_144;
    this.maxPlaybackQueueChunks = options.maxPlaybackQueueChunks ?? 64;
    this.maxPlaybackQueueSeconds = options.maxPlaybackQueueSeconds ?? 30;
    this.maxIncomingAudioBytes = options.maxIncomingAudioBytes ?? 1_048_576;
    this.maxBridgeMessageChars = options.maxBridgeMessageChars ?? 262_144;
    this.maxCaptionChars = options.maxCaptionChars ?? 4_000;
    this.maxCaptureChunkSamples = options.maxCaptureChunkSamples ?? 65_536;
    this.permissionTimeoutMs = options.permissionTimeoutMs ?? 10_000;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10_000;
    this.playback = new PlaybackQueue(this.maxPlaybackQueueChunks, this.maxPlaybackQueueSeconds);
  }

  // -- observable state ------------------------------------------------------

  getView(): VoiceControllerView {
    return {
      state: this.state,
      muted: this.muted,
      captions: this.captions.slice(),
      error: this.error,
      failureReason: this.failureReason,
    };
  }

  /** Subscribe to view changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.viewListeners.add(listener);
    return () => this.viewListeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.viewListeners) listener();
  }

  private setState(next: VoiceControllerState): void {
    if (this.state === next) return;
    this.state = next;
    this.notify();
  }

  private fail(userSafeMessage: string, reason: VoiceFailureReason): void {
    // Provider/socket internals never reach the user; only this fixed copy.
    this.error = userSafeMessage;
    this.failureReason = reason;
    this.setState('error');
    // A failure is terminal for this generation: a later socket 'close' event
    // (e.g. from teardown closing the socket) must not overwrite the reason.
    this.endedEmitted = true;
  }

  // -- lifecycle --------------------------------------------------------------

  /**
   * Explicit start (UI action only — no automatic mic start). Requests mic
   * permission BEFORE any backend connection; a denial offers a clean retry
   * (state back to idle, no WS opened, no provider start server-side).
   */
  async start(options: VoiceStartOptions): Promise<void> {
    if (this.state !== 'idle' && this.state !== 'ended' && this.state !== 'error') {
      return; // already running; start is a no-op outside idle/ended/error
    }
    const token = this.generation.begin();
    this.error = null;
    this.failureReason = null;
    this.captions = [];
    this.playback = new PlaybackQueue(this.maxPlaybackQueueChunks, this.maxPlaybackQueueSeconds);
    this.nextScheduledAt = 0;
    this.ready = false;
    this.pendingAudio = [];
    this.pendingAudioBytes = 0;
    this.cleanupCounts = { tracks: 0, nodes: 0, context: 0, socket: 0 };
    this.endedEmitted = false;

    // 1. Permission first. Never touches the network before this resolves.
    this.setState('requesting_permission');
    const gUM = this.getUserMediaOverride ?? ((c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c));
    const gumPromise = Promise.resolve().then(() =>
      gUM.call(undefined, { audio: true, video: false }),
    ) as Promise<InjectedMediaStream>;
    let permissionTimer: unknown = null;
    const permissionTimeout = new Promise<never>((_, reject) => {
      permissionTimer = this.clock.setTimeout(
        () => reject(new Error('permission timeout')),
        this.permissionTimeoutMs,
      );
    });
    let stream: InjectedMediaStream | null = null;
    try {
      stream = await Promise.race([gumPromise, permissionTimeout]);
    } catch {
      this.clock.clearTimeout(permissionTimer);
      // Attach cleanup to the gUM promise REGARDLESS of generation state:
      // a timed-out permission that resolves later must still have its
      // tracks stopped immediately (no orphaned live mic).
      gumPromise.then(
        (late) => {
          for (const track of late.getTracks()) track.stop();
          this.cleanupCounts.tracks += 1;
        },
        () => {},
      );
      if (!this.generation.isCurrent(token)) return;
      // Clean retry: no WS was opened, no server-side provider was started.
      this.setState('idle');
      this.fail('Microphone access was denied. You can try again.', 'permission_denied');
      return;
    }
    this.clock.clearTimeout(permissionTimer);
    if (!this.generation.isCurrent(token)) {
      // Permission resolved after end()/a newer start(): stop tracks at once,
      // never open the socket, never start playback.
      for (const track of stream.getTracks()) track.stop();
      this.cleanupCounts.tracks += 1;
      return;
    }
    this.stream = stream;

    // 2. Only now open the backend voice WS.
    this.setState('connecting');
    const WS = this.WebSocketImpl ?? globalThis.WebSocket;
    let socket: InjectedWebSocketLike;
    try {
      socket = new (WS as new (url: string) => InjectedWebSocketLike)(this.wsUrl) as InjectedWebSocketLike;
    } catch {
      this.cleanupTracksOnly();
      this.setState('idle');
      this.fail('Could not reach the voice service. Please try again.', 'connection_failed');
      return;
    }
    if (!this.generation.isCurrent(token)) {
      try {
        socket.close();
        this.cleanupCounts.socket += 1;
      } catch {
        /* ignore */
      }
      this.cleanupTracksOnly();
      return;
    }
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    // Connect timeout is armed NOW (before open) so a socket that never
    // completes its handshake is covered; cleared on open.
    const connectTimer = this.armTimer(this.connectTimeoutMs, () => {
      if (!this.generation.isCurrent(token) || this.ready) return;
      this.fail('Voice connection timed out. Please try again.', 'connection_failed');
      this.teardown(token);
    });

    socket.addEventListener('open', () => {
      if (!this.generation.isCurrent(token)) return; // late open of old socket
      this.clearTimer(connectTimer);
      // Announce the call (neutral ids only; no credentials, no truth).
      this.safeSend(JSON.stringify({ type: 'start', missionId: options.missionId, callId: options.callId }));
      // Flush any bounded audio captured before 'ready'. Bounded by design:
      // we never queue unboundedly while connecting.
      this.flushPendingAudio();
    });

    socket.addEventListener('message', (raw: unknown) => {
      if (!this.generation.isCurrent(token)) return; // late message from old socket
      this.handleBridgeMessage(raw, token);
    });

    socket.addEventListener('error', () => {
      if (!this.generation.isCurrent(token)) return;
      this.fail('Voice connection problem. The call has ended; the mission is unchanged.', 'connection_failed');
      this.teardown(token);
    });

    socket.addEventListener('close', () => {
      if (!this.generation.isCurrent(token)) return;
      if (!this.endedEmitted) {
        this.endedEmitted = true;
        this.fail('The voice connection closed unexpectedly. The mission is unchanged.', 'connection_failed');
      }
      this.teardown(token);
    });

    // 3. Audio graph: capture via AudioWorklet (preferred); ScriptProcessor
    // fallback is NOT implemented — if addModule is unavailable we surface a
    // clean error instead of using the deprecated API (documented decision).
    try {
      const Ctor = this.AudioContextImpl ?? globalThis.AudioContext;
      const ctx = new (Ctor as new () => InjectedAudioContext)() as InjectedAudioContext;
      if (!this.generation.isCurrent(token)) {
        void ctx.close();
        this.cleanupCounts.context += 1;
        return;
      }
      this.audioContext = ctx;
      if (!ctx.audioWorklet) throw new Error('AudioWorklet unavailable');
      await ctx.audioWorklet.addModule(this.workletUrl);
      if (!this.generation.isCurrent(token)) {
        this.teardown(token);
        return;
      }
      const node = this.createCaptureNode(ctx);
      if (!node) throw new Error('capture worklet node unavailable');
      this.workletNode = node;
      this.sourceNode = ctx.createMediaStreamSource(stream);
      // Real AudioWorklet nodes only execute inside a pulled graph: route the
      // mic through the worklet into a MUTED gain node on ctx.destination so
      // the worklet's process() runs while contributing no audible output.
      const silent = ctx.createGain ? ctx.createGain() : null;
      if (silent) silent.gain.value = 0;
      this.sourceNode.connect(node);
      if (silent) {
        node.connect(silent);
        silent.connect(ctx.destination);
        this.silentGain = silent;
      } else {
        node.connect(ctx.destination);
      }
      // The worklet posts {samples: Float32Array} chunks; we resample to
      // 16 kHz, convert to 16-bit LE PCM and bound the outgoing queue.
      node.port.onmessage = (event: { data: unknown }) => {
        if (!this.generation.isCurrent(token) || this.muted) return;
        const input = (event.data as { samples?: Float32Array })?.samples;
        if (!(input instanceof Float32Array) || input.length === 0) return;
        if (input.length > this.maxCaptureChunkSamples) return; // hostile chunk
        this.enqueueOutgoingAudio(input, ctx.sampleRate);
      };
    } catch {
      if (!this.generation.isCurrent(token)) return;
      this.fail('Audio capture is not available in this browser session.', 'connection_failed');
      this.teardown(token);
      return;
    }

    void ctx_resume_safe(this.audioContext);
    // Still 'connecting': the bridge's 'ready' message promotes to 'active'
    // and gates all upstream sends.
  }

  /** Mute/unmute. Muting disables mic tracks AND drops outgoing audio. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    for (const track of this.stream?.getTracks() ?? []) {
      if (track.kind === 'audio' && 'enabled' in track) {
        (track as InjectedMediaStreamTrack & { enabled: boolean }).enabled = !muted;
      }
    }
    this.safeSend(JSON.stringify({ type: 'mute', muted }));
    this.notify();
  }

  /** Request immediate playback stop (interrupt). */
  interrupt(): void {
    this.playback.stopAll();
    // Reset the schedule so the NEXT provider turn starts immediately at
    // ctx.currentTime instead of after the discarded queue.
    this.nextScheduledAt = 0;
    this.safeSend(JSON.stringify({ type: 'interrupt' }));
    this.notify();
  }

  /**
   * Hang up / End exercise. Synchronous teardown of everything captured so
   * far (tracks, nodes, playback, socket, AudioContext), idempotent; the
   * generation is invalidated so late socket/audio/permission callbacks are
   * ignored, and an async getUserMedia that resolves later stops its tracks
   * immediately and never opens a socket.
   */
  end(reason: VoiceFailureReason = 'ended'): void {
    this.endedEmitted = true;
    this.failureReason = reason === 'ended' ? (this.failureReason ?? 'ended') : reason;
    this.setState('ended');
    this.teardownNow();
    this.generation.invalidate();
  }

  /** Test/ops introspection: how many times each teardown step ran. */
  getCleanupCounts(): Readonly<VoiceController['cleanupCounts']> {
    return this.cleanupCounts;
  }

  // -- internals ----------------------------------------------------------------

  private armTimer(ms: number, fn: () => void): unknown {
    const handle = this.clock.setTimeout(fn, ms);
    this.timers.push(handle);
    return handle;
  }

  private clearTimer(handle: unknown): void {
    this.clock.clearTimeout(handle);
    this.timers = this.timers.filter((h) => h !== handle);
  }

  private clearTimers(): void {
    for (const handle of this.timers) this.clock.clearTimeout(handle);
    this.timers = [];
  }

  private createCaptureNode(ctx: InjectedAudioContext): InjectedAudioWorkletNode | null {
    // The AudioContext implementation may provide a worklet node factory
    // (tests inject one); the real browser path uses new AudioWorkletNode.
    if (ctx.createWorkletNode) return ctx.createWorkletNode();
    const AC = globalThis as unknown as {
      AudioWorkletNode?: new (ctx: InjectedAudioContext, name: string) => InjectedAudioWorkletNode;
    };
    if (AC.AudioWorkletNode) return new AC.AudioWorkletNode(ctx, 'pcm-capture');
    return null;
  }

  private enqueueOutgoingAudio(samples: Float32Array, contextRate: number): void {
    const resampled = resampleLinear(samples, contextRate, 16_000);
    const pcm = float32ToPcm16Bytes(resampled);
    const encoded = bytesToBase64(pcm);
    if (!this.ready) {
      // Bounded pre-ready buffer: drop oldest beyond the cap. No unbounded
      // queue while connecting.
      this.pendingAudio.push(encoded);
      this.pendingAudioBytes += encoded.length;
      while (this.pendingAudioBytes > this.maxPendingAudioBytes && this.pendingAudio.length > 0) {
        const dropped = this.pendingAudio.shift()!;
        this.pendingAudioBytes -= dropped.length;
      }
      return;
    }
    this.sendAudioChunk(encoded);
  }

  private sendAudioChunk(encoded: string): void {
    if (!this.socket || !this.ready) return;
    // Backpressure: if the socket is saturated, drop this frame rather than
    // buffer without bound.
    if (this.socket.bufferedAmount > this.maxBufferedAmountBytes) return;
    this.safeSend(JSON.stringify({ type: 'audio', data: encoded }));
  }

  private flushPendingAudio(): void {
    const queued = this.pendingAudio;
    this.pendingAudio = [];
    this.pendingAudioBytes = 0;
    for (const encoded of queued) this.sendAudioChunk(encoded);
  }

  private safeSend(data: string): void {
    try {
      this.socket?.send(data);
    } catch {
      /* socket gone; teardown handles the rest */
    }
  }

  private handleBridgeMessage(raw: unknown, token: number): void {
    const event = raw as { data?: unknown };
    const data = event.data;
    if (typeof data === 'string') {
      if (data.length > this.maxBridgeMessageChars) return; // oversized frame
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data) as Record<string, unknown>;
      } catch {
        return; // unparseable bridge message: ignore, connection stays up
      }
      switch (msg['type']) {
        case 'ready':
          this.ready = true;
          // The bridge gates all upstream sends on 'ready'; the call is only
          // fully live (active) once the provider confirms it is ready.
          this.setState('active');
          this.flushPendingAudio();
          break;
        case 'caption': {
          const text = typeof msg['text'] === 'string' ? msg['text'] : '';
          if (!text || text.length > this.maxCaptionChars) break; // never truncate
          const caption: VoiceCaption = {
            speaker: typeof msg['speaker'] === 'string' ? (msg['speaker'] as string) : null,
            final: msg['final'] === true,
            spanId: typeof msg['spanId'] === 'string' ? (msg['spanId'] as string) : null,
            text, // exact text; never re-labelled or enriched with truth
          };
          this.captions.push(caption);
          if (this.captions.length > this.maxCaptions) {
            this.captions = this.captions.slice(-this.maxCaptions);
          }
          this.notify();
          break;
        }
        case 'interrupted':
          this.playback.stopAll();
          this.notify();
          break;
        case 'audio': {
          const encoded = msg['data'];
          if (typeof encoded !== 'string') break;
          this.playDownlink(encoded, token);
          break;
        }
        case 'error':
          // Bridge reported a provider error: clean up THIS call only, emit
          // user-safe failure; mission state lives outside this controller.
          this.playback.stopAll();
          this.fail('Voice problem with this call. The mission is unchanged; you can retry.', 'provider_error');
          this.teardown(token);
          break;
        case 'ended':
          if (!this.endedEmitted) {
            this.endedEmitted = true;
            this.failureReason = 'ended';
            this.setState('ended');
          }
          this.teardown(token);
          break;
        default:
          break; // unknown bridge message types are ignored (forward compatible)
      }
      return;
    }
    // Binary frame: raw 24 kHz 16-bit LE mono downlink PCM. binaryType is
    // forced to 'arraybuffer' at socket creation; a Blob (if a browser
    // ignores that) is read back to an ArrayBuffer before parsing.
    if (data instanceof ArrayBuffer) {
      if (data.byteLength > this.maxIncomingAudioBytes) return; // oversized frame
      this.playDownlinkBytes(new Uint8Array(data), token);
    } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
      void data.arrayBuffer().then((buf) => {
        if (!this.generation.isCurrent(token)) return;
        if (buf.byteLength > this.maxIncomingAudioBytes) return;
        this.playDownlinkBytes(new Uint8Array(buf), token);
      });
    }
  }

  private playDownlink(encodedBase64: string, token: number): void {
    if (!this.generation.isCurrent(token)) return;
    try {
      this.playDownlinkBytes(base64ToBytes(encodedBase64), token);
    } catch {
      /* malformed audio frame: ignore */
    }
  }

  private playDownlinkBytes(bytes: Uint8Array, token: number): void {
    if (!this.generation.isCurrent(token) || !this.audioContext) return;
    if (bytes.byteLength > this.maxIncomingAudioBytes) return; // oversized frame
    const ctx = this.audioContext;
    const decoded = pcm16BytesToFloat32(bytes, ctx.sampleRate);
    if (decoded.length === 0) return;
    const source = this.createPlaybackSource(ctx, decoded, bytes.byteLength / 2);
    if (!source) return;
    // Ordered contiguous scheduling: each chunk starts where the previous
    // one ends (never in the past); interrupt clears the schedule so the
    // next turn starts immediately at ctx.currentTime.
    const maxStart = Math.max(ctx.currentTime, this.nextScheduledAt);
    if (!this.playback.enqueue(source, source.durationSeconds)) return; // bounded
    source.onended = () => this.playback.remove(source);
    source.connect(ctx.destination);
    source.start(maxStart);
    this.nextScheduledAt = maxStart + source.durationSeconds;
  }

  /**
   * Real playback path: ctx.createBuffer + createBufferSource, samples
   * copied via copyToChannel, played at the DOWNLINK sample rate (24 kHz
   * contract) through ctx.destination. Returns null when the context lacks
   * the real API — we never ship fake fallback nodes as production playback.
   */
  private createPlaybackSource(
    ctx: InjectedAudioContext,
    samples: Float32Array,
    pcmSampleCount: number,
  ): (InjectedAudioBufferSourceNode & { readonly durationSeconds: number }) | null {
    if (typeof ctx.createBuffer !== 'function' || typeof ctx.createBufferSource !== 'function') {
      return null;
    }
    // Downlink contract is 24 kHz mono; length in frames = PCM sample count.
    const buffer = ctx.createBuffer(1, Math.max(1, pcmSampleCount), 24_000);
    buffer.copyToChannel(samples.subarray(0, Math.min(samples.length, buffer.length)), 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    return Object.assign(source, {
      durationSeconds: buffer.duration,
    });
  }

  private cleanupTracksOnly(): void {
    for (const track of this.stream?.getTracks() ?? []) {
      try {
        track.stop();
      } catch {
        /* already stopped */
      }
    }
    this.stream = null;
    this.cleanupCounts.tracks += 1;
  }

  /**
   * Full teardown, idempotent per step and safe to call repeatedly:
   * stops tracks, disconnects nodes, stops playback, closes socket and
   * AudioContext, cancels timers. Each step increments its counter exactly
   * once per generation so tests can assert "exactly once".
   */
  private teardown(token: number): void {
    if (!this.generation.isCurrent(token)) return; // old generation cleanup is a no-op
    this.teardownNow();
  }

  /**
   * Full teardown, idempotent per step and safe to call repeatedly:
   * stops tracks, disconnects nodes, stops playback, closes socket and
   * AudioContext, cancels timers. Each step increments its counter exactly
   * once per generation so tests can assert "exactly once". Called via
   * teardown(token) from live generations and directly from end().
   */
  private teardownNow(): void {
    this.clearTimers();
    this.ready = false;
    this.nextScheduledAt = 0;
    // Stop capture sources and worklet first (immediate silence).
    const worklet = this.workletNode;
    const gain = this.silentGain;
    if (this.sourceNode || worklet || gain) {
      try {
        this.sourceNode?.disconnect();
        worklet?.disconnect();
        gain?.disconnect();
      } catch {
        /* nodes already gone */
      }
      this.sourceNode = null;
      this.workletNode = null;
      this.silentGain = null;
      this.cleanupCounts.nodes += 1;
    }
    if (worklet) worklet.port.onmessage = null;
    // Immediate playback silence.
    this.playback.stopAll();
    // Mute mic tracks at the hardware level, then stop them.
    if (this.stream) this.cleanupTracksOnly();
    // Close the socket (also suppresses late bridge events via the token).
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        /* socket already closed */
      }
      this.socket = null;
      this.cleanupCounts.socket += 1;
    }
    // Close the AudioContext last.
    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      void ctx.close().catch(() => {});
      this.cleanupCounts.context += 1;
    }
  }
}

async function ctx_resume_safe(ctx: InjectedAudioContext | null): Promise<void> {
  try {
    await ctx?.resume();
  } catch {
    /* autoplay policy: resume on next gesture */
  }
}
