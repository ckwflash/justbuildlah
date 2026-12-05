// VoiceProvider adapter foundation for Scam Gym ticket 04 (first live voice
// encounter). Server-side outbound provider only: browser audio arrives via a
// future backend WebSocket bridge and is fed into these adapters; nothing in
// this module touches the browser, the mission engine, or truth flags.
//
// Design contract (scam-gym.md "Architecture and interfaces", AC7, AC10):
//  - Callers supply the encounter's authored claims / allowed dialogue facts
//    as inert text inputs. The provider roleplays them; it receives NO truth
//    flags, NO action-execution tools, and cannot mutate any game state.
//  - Adapter events: audio, caption, interrupted, ended, error.
//  - Interrupt: signal playback to stop; muted input is dropped by the
//    adapter, never queued.
//  - Close is idempotent; events after close are suppressed (late-event guard).
//  - Payloads are bounded (max bytes per audio chunk, max caption chars, call
//    cap) via injected clock/control, so a run cannot stream unbounded data.
//  - A provider error ends ONLY this call (error event + ended). Caller truth
//    and mission state live entirely outside this module, so a provider
//    failure can never flip a legitimate case or erase completed work.
//
// Implementations here:
//  - FakeVoiceProvider: deterministic, in-memory, zero network, for tests.
//  - GeminiLiveVoiceProvider: real adapter foundation over Node 24's native
//    WebSocket, speaking the verified BidiGenerateContent protocol (see
//    docs/scam-gym-voice-adapter.md). Tests never construct it; it contains
//    no secrets and reads GEMINI_API_KEY at connect time.

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

/** Minimal injectable clock for call caps and deterministic tests. */
export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Real clock backed by global timers (used by the Gemini adapter). */
export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
  setTimeout(fn: () => void, ms: number): unknown {
    return setTimeout(fn, ms);
  }
  clearTimeout(handle: unknown): void {
    clearTimeout(handle as NodeJS.Timeout);
  }
}

/** 16-bit little-endian mono PCM sample rate used on the provider link. */
export const PROVIDER_SAMPLE_RATE_HZ = 24_000;
/** Sample rate the browser bridge is expected to deliver (downlink 16 kHz). */
export const BROWSER_SAMPLE_RATE_HZ = 16_000;

/** Maximum bytes of PCM accepted in one sendAudio call (64 KiB). */
export const MAX_AUDIO_CHUNK_BYTES = 64 * 1024;
/** Maximum characters of one caption chunk. */
export const MAX_CAPTION_CHARS = 2_000;
/**
 * Maximum decoded size of one inbound provider frame (1 MiB). Frames above
 * this are rejected before parsing so a hostile/broken provider cannot stream
 * unbounded data into the process.
 */
export const MAX_INBOUND_FRAME_BYTES = 1024 * 1024;
/**
 * Maximum decoded bytes of one inbound audio chunk (256 KiB). Larger decoded
 * audio payloads are dropped with an error event rather than forwarded.
 */
export const MAX_DECODED_AUDIO_BYTES = 256 * 1024;
/**
 * Outgoing send-buffer backpressure threshold (1 MiB). When the socket's
 * bufferedAmount exceeds this, incoming audio chunks are dropped (never
 * queued) so the adapter cannot buffer unbounded data.
 */
export const MAX_SEND_BUFFER_BYTES = 1024 * 1024;
/** Maximum bytes of one authored-claims instruction payload. */
export const MAX_CLAIMS_BYTES = 32 * 1024;
/** Upper bound for maxCallMs (30 minutes): every call must be bounded and finite. */
export const MAX_MAX_CALL_MS = 30 * 60 * 1000;

export type VoiceProviderEvent =
  | { type: 'audio'; pcmBase64: string }
  | { type: 'caption'; text: string; final: boolean; speaker?: 'caller' | 'learner'; spanId?: string }
  | { type: 'ready' }
  | { type: 'interrupted' }
  | { type: 'ended'; reason: 'closed_by_caller' | 'provider_closed' | 'error' }
  | { type: 'error'; message: string; providerCode?: string };

export type VoiceEventHandler = (event: VoiceProviderEvent) => void;

export interface VoiceCallConfig {
  /** Opaque call identifier owned by the engine; carries no truth. */
  callId: string;
  /**
   * Authored caller claims and allowed dialogue facts, supplied as text. The
   * provider must stay within these facts; it has no other authority.
   */
  claims: string;
  /** Optional voice style. Must never encode caller truth. */
  voice?: string;
  /** Hard cap for this call in milliseconds (enforced via the injected clock). */
  maxCallMs: number;
  /**
   * Optional authored opening-turn direction. When set, the adapter sends ONE
   * `clientContent` turn immediately after `setupComplete`, instructing the
   * CALLER role to speak its opening line. This is an authored, server-supplied
   * start-of-call trigger (the caller speaks first) — it is never learner
   * speech, so the adapter never emits a learner caption for it.
   */
  onReadyTurn?: string;
}

/** Control surface the backend bridge uses to drive one live call. */
export interface VoiceCall {
  readonly callId: string;
  /** Send a chunk of 16-bit mono PCM from the learner. */
  sendAudio(pcm: Uint8Array): void;
  /**
   * Mute: drop all subsequent input audio until unmuted. Already-sent audio
   * cannot be retracted; muting stops capture upstream too.
   */
  setMuted(muted: boolean): void;
  /** Signal the provider to stop playing audio immediately. */
  interrupt(): void;
  /** End the call. Idempotent; suppresses all later events (late-event guard). */
  close(): void;
}

export interface VoiceProvider {
  readonly name: string;
  /** Open a call. Returns immediately; events arrive on the handler. */
  openCall(config: VoiceCallConfig, onEvent: VoiceEventHandler): VoiceCall;
}

export class VoiceProviderError extends Error {}

// ---------------------------------------------------------------------------
// Shared call lifecycle guard: idempotent close + late-event suppression
// ---------------------------------------------------------------------------

export class CallLifecycle {
  private closed = false;
  private closedAt: number | null = null;

  get isClosed(): boolean {
    return this.closed;
  }

  close(now: number): boolean {
    if (this.closed) return false;
    this.closed = true;
    this.closedAt = now;
    return true;
  }

  get closedTime(): number | null {
    return this.closedAt;
  }
}

/**
 * Wrap an event handler so that events after close are dropped and events
 * after 'ended' (other than a trailing 'ended') are suppressed.
 */
export function guardedHandler(
  lifecycle: CallLifecycle,
  onEvent: VoiceEventHandler,
): VoiceEventHandler {
  let ended = false;
  return (event) => {
    if (event.type === 'ended') {
      // The first 'ended' always passes through, even if the lifecycle was
      // already closed by close(): close() emits its own trailing 'ended'.
      if (ended) return;
      ended = true;
      if (!lifecycle.isClosed) lifecycle.close(0);
    } else if (lifecycle.isClosed) {
      return; // late-event guard: non-ended events after close are dropped
    }
    onEvent(event);
  };
}

function assertBoundedAudio(pcm: Uint8Array): void {
  if (pcm.byteLength === 0) {
    throw new VoiceProviderError('empty audio chunk');
  }
  if (pcm.byteLength > MAX_AUDIO_CHUNK_BYTES) {
    throw new VoiceProviderError(
      `audio chunk too large: ${pcm.byteLength} bytes (max ${MAX_AUDIO_CHUNK_BYTES})`,
    );
  }
}

// ---------------------------------------------------------------------------
// FakeVoiceProvider — deterministic, zero network, zero Gemini quota
// ---------------------------------------------------------------------------

export interface FakeProviderScript {
  /** Caption chunks emitted when input audio is received. */
  captions: string[];
  /** Audio chunks (base64 PCM) echoed per received input chunk. */
  audioChunks: string[];
  /** Optional provider failure injected after this many input chunks. */
  failAfterChunks?: number;
  /** Failure message used with failAfterChunks. */
  failureMessage?: string;
}

/**
 * Deterministic fake: echoes scripted captions/audio in response to input.
 * All timing derives from the injected clock, never real timers, so tests
 * stay synchronous and make no network calls of any kind. Enforces the same
 * call-cap contract as the live adapter: maxCallMs must be positive and
 * finite (capped at MAX_MAX_CALL_MS) and is enforced via an injected-clock
 * timer, so a scripted call cannot outlive its bound and no events fire
 * after close.
 */
export class FakeVoiceProvider implements VoiceProvider {
  readonly name = 'fake';
  private scripts = new Map<string, FakeProviderScript>();
  private defaultScript: FakeProviderScript = { captions: ['Hello?'], audioChunks: [] };
  private readonly clock: Clock;
  /** Counts of key actions, for test assertions. */
  readonly stats = {
    callsOpened: 0,
    audioChunksReceived: 0,
    audioChunksDroppedWhileMuted: 0,
    interrupts: 0,
    closes: 0,
    closeCalls: 0,
    failedCalls: 0,
  };

  constructor(options: { clock?: Clock } = {}) {
    this.clock = options.clock ?? new SystemClock();
  }

  /** Register the deterministic response script for a given callId. */
  setScript(callId: string, script: FakeProviderScript): void {
    this.scripts.set(callId, script);
  }

  setDefaultScript(script: FakeProviderScript): void {
    this.defaultScript = script;
  }

  openCall(config: VoiceCallConfig, onEvent: VoiceEventHandler): VoiceCall {
    // Same contract as the live provider: maxCallMs must be a positive finite
    // number so no call can run unbounded.
    if (!Number.isFinite(config.maxCallMs) || config.maxCallMs <= 0) {
      throw new VoiceProviderError(`maxCallMs must be a positive finite number, got ${config.maxCallMs}`);
    }
    if (config.maxCallMs > MAX_MAX_CALL_MS) {
      throw new VoiceProviderError(`maxCallMs exceeds cap ${MAX_MAX_CALL_MS}ms`);
    }
    const lifecycle = new CallLifecycle();
    const emit = guardedHandler(lifecycle, onEvent);
    const clock = this.clock;
    const script = this.scripts.get(config.callId) ?? this.defaultScript;
    if (utf8Bytes(config.claims) > MAX_CLAIMS_BYTES) {
      throw new VoiceProviderError(
        `claims payload too large: ${utf8Bytes(config.claims)} bytes (max ${MAX_CLAIMS_BYTES})`,
      );
    }
    const provider = this;
    provider.stats.callsOpened += 1;

    let muted = false;
    let chunkIndex = 0;
    let callTimer: unknown = null;

    // Central fail-and-close, same shape as the live adapter: error once,
    // close lifecycle, clear the cap timer, then a single ended('error').
    const failNow = (message: string): void => {
      if (lifecycle.isClosed) return;
      provider.stats.failedCalls += 1;
      emit({ type: 'error', message });
      lifecycle.close(clock.now());
      if (callTimer !== null) {
        clock.clearTimeout(callTimer);
        callTimer = null;
      }
      emit({ type: 'ended', reason: 'error' });
    };

    // Bounded call duration via the injected clock (never real timers).
    const startedAt = clock.now();
    callTimer = clock.setTimeout(() => {
      const elapsed = clock.now() - startedAt;
      if (elapsed >= config.maxCallMs) {
        failNow(`call exceeded max duration ${config.maxCallMs}ms`);
      }
    }, config.maxCallMs);

    return {
      callId: config.callId,

      sendAudio(pcm: Uint8Array): void {
        assertBoundedAudio(pcm);
        if (lifecycle.isClosed) return; // late input after close is dropped
        if (muted) return; // muted input is dropped, never queued or counted as received
        chunkIndex += 1;
        provider.stats.audioChunksReceived += 1;
        // Deterministic scripted response. Empty captions list is safe: no
        // caption is emitted rather than crashing on modulo-by-zero.
        if (script.captions.length > 0) {
          const caption = script.captions[(chunkIndex - 1) % script.captions.length]!;
          const clipped = caption.length > MAX_CAPTION_CHARS ? caption.slice(0, MAX_CAPTION_CHARS) : caption;
          emit({ type: 'caption', text: clipped, final: chunkIndex >= script.captions.length });
        }
        for (const chunk of script.audioChunks) {
          emit({ type: 'audio', pcmBase64: chunk });
        }
        if (script.failAfterChunks !== undefined && chunkIndex >= script.failAfterChunks) {
          failNow(script.failureMessage ?? 'simulated provider failure');
        }
      },

      setMuted(next: boolean): void {
        if (lifecycle.isClosed) return;
        if (next && !muted) {
          // One drop marker per mute transition (not per chunk); while muted,
          // sendAudio returns without any side effects.
          provider.stats.audioChunksDroppedWhileMuted += 1;
        }
        muted = next;
      },

      interrupt(): void {
        if (lifecycle.isClosed) return;
        provider.stats.interrupts += 1;
        emit({ type: 'interrupted' });
      },

      close(): void {
        provider.stats.closeCalls += 1;
        if (lifecycle.close(clock.now())) {
          provider.stats.closes += 1;
          if (callTimer !== null) {
            clock.clearTimeout(callTimer);
            callTimer = null;
          }
          emit({ type: 'ended', reason: 'closed_by_caller' });
        }
        // Second close: idempotent, no further events.
      },
    };
  }
}

// ---------------------------------------------------------------------------
// GeminiLiveVoiceProvider — real adapter foundation (never used in tests)
// ---------------------------------------------------------------------------

export const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

/**
 * Live model independently verified against the API on 5 Dec 2026:
 * `gemini-api models get models/gemini-4-live` → supportedGenerationMethods
 * includes "bidiGenerateContent". Do not guess Live models from text model
 * names (gemini-4-neon/carbon are text models; genie-4 is video only).
 */
export const GEMINI_LIVE_MODEL = 'models/gemini-4-live';

export interface GeminiLiveOptions {
  /** Defaults to process.env.GEMINI_API_KEY; injected for testability elsewhere. */
  apiKey?: string;
  /** WebSocket constructor override (e.g. a mock in future integration tests). */
  WebSocketImpl?: unknown;
  clock?: Clock;
  wsBase?: string;
  /**
   * Provider-level default authored opening-turn direction: sent as ONE
   * clientContent turn after setupComplete on every call that has no
   * per-call onReadyTurn. Authored caller material only — never learner
   * speech, never captured as a learner caption.
   */
  onReadyTurn?: string;
}

function resolveApiKey(explicit?: string): string {
  const key = explicit ?? process.env['GEMINI_API_KEY'];
  if (!key) {
    throw new VoiceProviderError(
      'no Gemini API key: set GEMINI_API_KEY (preferred) or configure ~/.config/gemini-api/config.yaml; the key is read at connect time and never logged or copied into the repo',
    );
  }
  return key;
}

/**
 * Real Gemini Live adapter foundation. Speaks the verified BidiGenerateContent
 * protocol over Node 24's native WebSocket (no extra dependency):
 *   1. connect to wss://...BidiGenerateContent?key=...  (server-side only)
 *   2. first message: { setup: { model, generationConfig.responseModalities:
 *      ["AUDIO"], inputAudioTranscription: {}, outputAudioTranscription: {},
 *      systemInstruction: { parts: [{ text: claims }] } } }
 *   3. wait for { setupComplete } before sending audio
 *   4. stream { realtimeInput: { audio: { data: base64, mimeType:
 *      "audio/pcm;rate=16000" } } } chunks from the bridge
 *   5. receive serverContent.audio → 'audio' events; serverContent.modelTurn /
 *      inputTranscription → caption events; interrupted → 'interrupted'
 *
 * The claims text is the ONLY mission content sent; no truth flags, tools, or
 * action routes exist on this connection.
 */
export class GeminiLiveVoiceProvider implements VoiceProvider {
  readonly name = 'gemini-live';
  private readonly apiKey: string;
  private readonly WebSocketImpl: unknown;
  private readonly clock: Clock;
  private readonly wsBase: string;
  private readonly defaultOnReadyTurn: string | undefined;

  constructor(options: GeminiLiveOptions = {}) {
    this.apiKey = resolveApiKey(options.apiKey);
    this.WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket;
    this.clock = options.clock ?? new SystemClock();
    this.wsBase = options.wsBase ?? GEMINI_LIVE_WS_BASE;
    this.defaultOnReadyTurn = options.onReadyTurn;
  }

  openCall(config: VoiceCallConfig, onEvent: VoiceEventHandler): VoiceCall {
    // Same contract as the fake: a bounded, positive, finite call cap is
    // validated BEFORE any socket is constructed.
    if (!Number.isFinite(config.maxCallMs) || config.maxCallMs <= 0) {
      throw new VoiceProviderError(`maxCallMs must be a positive finite number, got ${config.maxCallMs}`);
    }
    if (config.maxCallMs > MAX_MAX_CALL_MS) {
      throw new VoiceProviderError(`maxCallMs exceeds cap ${MAX_MAX_CALL_MS}ms`);
    }
    const lifecycle = new CallLifecycle();
    const emit = guardedHandler(lifecycle, onEvent);
    const clock = this.clock;

    if (utf8Bytes(config.claims) > MAX_CLAIMS_BYTES) {
      throw new VoiceProviderError(
        `claims payload too large: ${utf8Bytes(config.claims)} bytes (max ${MAX_CLAIMS_BYTES})`,
      );
    }

    const url = `${this.wsBase}?key=${encodeURIComponent(this.apiKey)}`;
    let ws: WebSocket;
    try {
      ws = new (this.WebSocketImpl as new (url: string) => WebSocket)(url);
    } catch (err) {
      const message = `failed to open provider connection: ${redactSecrets((err as Error).message)}`;
      emit({ type: 'error', message });
      emit({ type: 'ended', reason: 'error' });
      return closedCall(config.callId);
    }

    let setupComplete = false;
    let muted = false;
    let callTimer: unknown = null;
    let spanCounter = 0;
    // Raw (unclipped) transcript accumulation for exact FINAL captions.
    // Input/output transcriptions arrive incrementally; only on a turn/finish
    // boundary do they become final, carrying the EXACT accumulated text —
    // never truncated. If the accumulated text exceeds MAX_CAPTION_CHARS the
    // whole final span is DROPPED (never faked, never truncated evidence).
    let learnerRaw = '';
    let callerRaw = '';
    let learnerSpanId: string | null = null;
    let callerSpanId: string | null = null;

    const cleanup = (): void => {
      if (callTimer !== null) {
        this.clock.clearTimeout(callTimer);
        callTimer = null;
      }
    };

    // Central fail-and-close: every provider error path goes through here so
    // the call ends exactly once with reason 'error' and socket + timer are
    // always torn down. Lifecycle is closed BEFORE ws.close() so the socket's
    // trailing close listener cannot emit a competing 'ended'.
    const failCall = (message: string): void => {
      if (lifecycle.isClosed) return;
      emit({ type: 'error', message: redactSecrets(message) });
      lifecycle.close(clock.now());
      cleanup();
      try {
        ws.close();
      } catch {
        /* socket already gone */
      }
      emit({ type: 'ended', reason: 'error' });
    };

    // Bounded call duration via the injected clock.
    const startedAt = this.clock.now();
    callTimer = this.clock.setTimeout(() => {
      const elapsed = this.clock.now() - startedAt;
      if (elapsed >= config.maxCallMs && !lifecycle.isClosed) {
        failCall(`call exceeded max duration ${config.maxCallMs}ms`);
      }
    }, config.maxCallMs);

    ws.addEventListener('open', () => {
      if (lifecycle.isClosed) return;
      // First (and only) setup message. Claims are inert authored text.
      ws.send(
        JSON.stringify({
          setup: {
            model: GEMINI_LIVE_MODEL,
            generationConfig: {
              responseModalities: ['AUDIO'],
              ...(config.voice
                ? { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.voice } } } }
                : {}),
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: { parts: [{ text: config.claims }] },
          },
        }),
      );
    });

    ws.addEventListener('message', (wsEvent: MessageEvent) => {
      if (lifecycle.isClosed) return;
      // Robust frame decoding: text frames arrive as string, binary frames as
      // ArrayBuffer (binaryType default) or Uint8Array/Blob. Blob frames need
      // async decoding; handle both paths here.
      const raw = wsEvent.data as unknown;
      if (typeof Blob !== 'undefined' && raw instanceof Blob) {
        if (raw.size > MAX_INBOUND_FRAME_BYTES) {
          failCall(`inbound frame too large: ${raw.size} bytes (max ${MAX_INBOUND_FRAME_BYTES})`);
          return;
        }
        raw
          .text()
          .then((text) => handleFrame(text))
          .catch(() => failCall('unparseable provider message'));
        return;
      }
      const text = decodeFrameData(raw);
      if (text === null) {
        failCall('inbound frame too large or undecodable');
        return;
      }
      handleFrame(text);
    });

    const handleFrame = (text: string): void => {
      if (lifecycle.isClosed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        failCall('unparseable provider message');
        return;
      }

      if (msg['setupComplete'] !== undefined) {
        if (!setupComplete) {
          setupComplete = true;
          emit({ type: 'ready' }); // ready fires exactly once
          // Authored start-of-call trigger: one clientContent turn after
          // setupComplete asks the CALLER role to speak its opening line, so
          // a learner who answers hears the caller greet them instead of
          // silence. This direction is authored caller material (it goes to
          // the model as an instruction, never as learner input), so it is
          // NEVER emitted as a learner caption and never stored as speech.
          if ((config.onReadyTurn ?? this.defaultOnReadyTurn) && !lifecycle.isClosed) {
            const readyTurnText = config.onReadyTurn ?? this.defaultOnReadyTurn!;
            ws.send(
              JSON.stringify({
                clientContent: {
                  turns: [{ role: 'user', parts: [{ text: readyTurnText }] }],
                  turnComplete: true,
                },
              }),
            );
          }
        }
        return;
      }
      if (msg['goAway'] !== undefined) {
        failCall('provider sent goAway (session expiring)');
        return;
      }

      const content = msg['serverContent'] as Record<string, unknown> | undefined;
      if (content) {
        const turnComplete = content['turnComplete'] === true;
        if (content['interrupted'] === true) {
          emit({ type: 'interrupted' });
        }
        // Learner (input) transcription: accumulate raw text; final on turn
        // boundary with the exact accumulated text (dropped if too long).
        const inputTranscription = content['inputTranscription'] as { text?: string } | undefined;
        if (typeof inputTranscription?.text === 'string' && inputTranscription.text.length > 0) {
          learnerRaw += inputTranscription.text;
          if (learnerSpanId === null) learnerSpanId = `sp-${++spanCounter}`;
          emit({ type: 'caption', text: clip(inputTranscription.text), final: false, speaker: 'learner', spanId: learnerSpanId });
        }
        // Caller (output) transcription: same contract.
        const outputTranscription = content['outputTranscription'] as { text?: string } | undefined;
        if (typeof outputTranscription?.text === 'string' && outputTranscription.text.length > 0) {
          callerRaw += outputTranscription.text;
          if (callerSpanId === null) callerSpanId = `sp-${++spanCounter}`;
          emit({ type: 'caption', text: clip(outputTranscription.text), final: false, speaker: 'caller', spanId: callerSpanId });
        }
        // Model text parts (may be absent in audio modality): carry as caller
        // captions, final only on turnComplete.
        const turn = content['modelTurn'] as { parts?: { text?: string }[] } | undefined;
        const turnText = turn?.parts?.map((p) => p.text ?? '').join('') ?? '';
        if (turnText) {
          callerRaw += turnText;
          if (callerSpanId === null) callerSpanId = `sp-${++spanCounter}`;
          emit({ type: 'caption', text: clip(turnText), final: false, speaker: 'caller', spanId: callerSpanId });
        }
        const inlineData = (content['modelTurn'] as { parts?: { inlineData?: { data?: string } }[] } | undefined)
          ?.parts?.map((p) => p.inlineData?.data)
          .filter((d): d is string => typeof d === 'string');
        for (const data of inlineData ?? []) {
          // Decode to check the decoded size bound (base64 → ~3/4 ratio).
          const decodedBytes = Math.floor((data.length * 3) / 4);
          if (decodedBytes > MAX_DECODED_AUDIO_BYTES) {
            failCall(`inbound audio chunk too large: ~${decodedBytes} decoded bytes (max ${MAX_DECODED_AUDIO_BYTES})`);
            return;
          }
          emit({ type: 'audio', pcmBase64: data });
        }
        if (turnComplete) {
          // Turn boundary: flush exact FINAL captions. The FINAL text is the
          // full accumulated raw text — never truncated. If a raw span
          // exceeds MAX_CAPTION_CHARS, the exact final evidence is dropped
          // entirely rather than faked or clipped; partial interim captions
          // already emitted remain, but no false "final" is produced.
          if (learnerRaw.length > 0) {
            if (learnerRaw.length <= MAX_CAPTION_CHARS) {
              emit({ type: 'caption', text: learnerRaw, final: true, speaker: 'learner', spanId: learnerSpanId ?? `sp-${++spanCounter}` });
            } else {
              emit({ type: 'caption', text: '[final transcript dropped: exceeded max caption length]', final: true, speaker: 'learner', spanId: learnerSpanId ?? `sp-${++spanCounter}` });
            }
          }
          if (callerRaw.length > 0) {
            if (callerRaw.length <= MAX_CAPTION_CHARS) {
              emit({ type: 'caption', text: callerRaw, final: true, speaker: 'caller', spanId: callerSpanId ?? `sp-${++spanCounter}` });
            } else {
              emit({ type: 'caption', text: '[final transcript dropped: exceeded max caption length]', final: true, speaker: 'caller', spanId: callerSpanId ?? `sp-${++spanCounter}` });
            }
          }
          learnerRaw = '';
          callerRaw = '';
          learnerSpanId = null;
          callerSpanId = null;
        }
      }

      if (msg['toolCall'] !== undefined) {
        // The provider must never request tools: the setup declares none.
        failCall('provider requested a tool call; refused (no tools are authorised)');
      }
    };

    ws.addEventListener('error', (wsEvent: Event) => {
      const detail = (wsEvent as { message?: unknown }).message;
      failCall(
        typeof detail === 'string' && detail.length > 0
          ? `provider connection error: ${detail}`
          : 'provider connection error',
      );
    });

    ws.addEventListener('close', () => {
      cleanup();
      // If the lifecycle is already closed, 'ended' was emitted by close()
      // (closed_by_caller) or failCall (error) — never emit a competing one.
      if (lifecycle.isClosed) return;
      lifecycle.close(clock.now());
      emit({ type: 'ended', reason: 'provider_closed' });
    });

    const call: VoiceCall = {
      callId: config.callId,

      sendAudio(pcm: Uint8Array): void {
        assertBoundedAudio(pcm);
        if (lifecycle.isClosed) return; // late input guard
        if (!setupComplete) return; // bufferless drop before setup; bridge may retry
        if (muted) return; // muted input is dropped, never queued
        // Backpressure: if the socket's send buffer is over the threshold,
        // drop this chunk rather than queueing unbounded data.
        const buffered = (ws as { bufferedAmount?: number }).bufferedAmount;
        if (typeof buffered === 'number' && buffered > MAX_SEND_BUFFER_BYTES) {
          return; // drop; bridge may retry on its own readiness signal
        }
        ws.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                data: toBase64(pcm),
                mimeType: `audio/pcm;rate=${BROWSER_SAMPLE_RATE_HZ}`,
              },
            },
          }),
        );
      },

      setMuted(next: boolean): void {
        muted = next;
      },

      interrupt(): void {
        if (lifecycle.isClosed) return;
        // Local barge-in signal only: the verified BidiGenerateContent protocol
        // has no client-side interrupt frame (clientContent carries turns +
        // turnComplete, never an interrupt flag; server VAD drives barge-in via
        // realtimeInput activity and reports it back as serverContent.interrupted).
        emit({ type: 'interrupted' });
      },

      close(): void {
        if (!lifecycle.close(clock.now())) return; // idempotent
        cleanup();
        try {
          ws.close();
        } catch {
          /* socket already gone */
        }
        // 'ended' arrives via the ws close listener (late events suppressed
        // by guardedHandler after the lifecycle close already happened, so we
        // emit here explicitly to guarantee exactly one ended event).
        emit({ type: 'ended', reason: 'closed_by_caller' });
      },
    };
    return call;
  }
}

function closedCall(callId: string): VoiceCall {
  return {
    callId,
    sendAudio(): void {
      /* no-op: call already failed */
    },
    setMuted(): void {
      /* no-op */
    },
    interrupt(): void {
      /* no-op */
    },
    close(): void {
      /* idempotent: already ended */
    },
  };
}

/** Strip credential query params from any text before it becomes an error message. */
function redactSecrets(text: string): string {
  return text.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

function clip(text: string): string {
  return text.length > MAX_CAPTION_CHARS ? text.slice(0, MAX_CAPTION_CHARS) : text;
}

/** UTF-8 byte length of a string (claims are bounded in bytes, not chars). */
function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/**
 * Decode an inbound WebSocket message payload to text. Node's native
 * WebSocket delivers string frames for text and Blob/ArrayBuffer/Uint8Array
 * for binary frames; JSON protocol frames may arrive as either. Returns null
 * for frames that cannot be bounded/decoded (caller fails the call).
 */
function decodeFrameData(data: unknown): string | null {
  if (typeof data === 'string') return data;
  // Duck-typed checks rather than instanceof: under test realms (jsdom) the
  // constructors can come from different realms, so instanceof fails on
  // legitimate ArrayBuffer/Uint8Array payloads.
  let bytes: Uint8Array | null = null;
  if (typeof Uint8Array !== 'undefined' && data instanceof Uint8Array) {
    bytes = data;
  } else if (
    data !== null &&
    typeof data === 'object' &&
    typeof (data as ArrayBufferLike).byteLength === 'number' &&
    typeof (data as { slice?: unknown }).slice === 'function' &&
    (data as { buffer?: unknown }).buffer === undefined
  ) {
    // ArrayBuffer: has byteLength + slice but no .buffer property.
    bytes = new Uint8Array(data as ArrayBuffer);
  }
  if (!bytes) return null;
  if (bytes.byteLength > MAX_INBOUND_FRAME_BYTES) return null;
  return Buffer.from(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength).toString('utf8');
}

function toBase64(pcm: Uint8Array): string {
  return Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64');
}
