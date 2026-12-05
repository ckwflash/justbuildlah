// Backend WebSocket voice bridge for Scam Gym ticket 04.
//
// Sits between the browser voice controller (client/src/voice-controller.ts)
// and the server-side VoiceProvider adapters (server/src/voice-provider.ts).
// The mission engine integration is owned by ticket03; this module is a pure
// standalone attachable so it can be wired there without edits here.
//
// Design contract (scam-gym.md AC7/AC10/AC11, ticket04 brief):
//  - The SERVER validates the mission and the active call: resolveCall()
//    must check the mission is authorized/running and that callId is its
//    current live call, then return the AUTHORED claims (from server-side
//    authoring, never from the browser) plus the remaining call cap.
//  - The browser never supplies claims, truth flags, voice scripts, or any
//    other mission content; its messages carry only neutral ids and audio.
//  - One live provider call per bridge session; a second simultaneous
//    attachment for the same mission/call is rejected.
//  - ready is sent to the browser only after the provider reports readiness
//    (defensively: an adapter that never emits an explicit ready event is
//    treated as ready on its first event, since openCall() returned a call).
//  - Synchronous provider openCall() throw is mapped to one error+ended pair.
//  - Cleanup is idempotent and fires exactly one ended notification, on: the
//    browser disconnecting, client hangup, the call cap, endExercise/close
//    hook, server close, malformed/oversized messages, provider error.
//  - After a session is terminal, late WS frames and provider events are
//    ignored and no restart is possible.
//  - Final transcript spans are retained in memory with bounds; raw audio is
//    never retained or logged; log lines never contain audio or authored text.
//
// Bridge protocol (client → server JSON):
//   {type:'start',   missionId, callId}
//   {type:'audio',   data: base64(16 kHz 16-bit LE mono PCM)}
//   {type:'mute',    muted: boolean}
//   {type:'interrupt'}
//   {type:'hangup'}
// (server → client JSON):
//   {type:'ready'}
//   {type:'audio',   data: base64(24 kHz 16-bit LE mono PCM)}
//   {type:'caption', text, final, speaker?, spanId?}
//   {type:'interrupted'}
//   {type:'error',   message}   (user-safe; never provider/authored facts)
//   {type:'ended',   reason}     (exactly one per session)

import { WebSocketServer, type WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type {
  VoiceProvider,
  VoiceCall,
  VoiceProviderEvent,
  Clock,
} from './voice-provider';
import { SystemClock, MAX_AUDIO_CHUNK_BYTES } from './voice-provider';

// ---------------------------------------------------------------------------
// Public configuration types
// ---------------------------------------------------------------------------

/** Authored facts the bridge may hand the provider — server-side only. */
export interface ResolvedCallContext {
  /**
   * Authored caller claims / allowed dialogue facts as inert text. Sourced
   * from server-side authoring; the browser can never influence this.
   */
  claims: string;
  /** Remaining conversation cap in ms (server-side derived). */
  remainingCapMs: number;
  /**
   * Optional prebuilt provider voice name for this call (ticket 05 voice
   * lane, server/src/caller-voices.ts). Server-owned presentation choice:
   * forwarded to the provider's speechConfig only — never sent to the
   * browser, never derived from browser input, and never a truth cue.
   */
  voice?: string;
}

export type ResolveCallResult =
  | { ok: true; context: ResolvedCallContext }
  | { ok: false; reason: 'unknown_mission' | 'not_running' | 'unknown_call' | 'not_active' | 'already_attached' };

/** Injected server-side mission seam (implemented by ticket03 integration). */
export interface BridgeMissionAdapter {
  /**
   * Validate that missionId is an active authorized mission and callId is its
   * current live (ringing/connecting/active) call. Returns the authored
   * claims plus remaining cap, or a neutral rejection reason.
   */
  resolveCall(missionId: string, callId: string): ResolveCallResult;
  /**
   * Called exactly once when a bridge session ends for any reason, so the
   * mission engine can release the call slot / record the outcome.
   */
  onCallEnded?(missionId: string, callId: string, reason: BridgeEndReason): void;
  /**
   * Called when the mission engine ends the exercise or the server shuts
   * down: the bridge closes every attached provider call immediately.
   */
  closeMission?(missionId: string): void;
}

export type BridgeEndReason =
  | 'client_disconnect'
  | 'client_hangup'
  | 'call_cap'
  | 'mission_ended'
  | 'server_close'
  | 'protocol_error'
  | 'provider_error'
  | 'slow_client';

export interface VoiceBridgeOptions {
  provider: VoiceProvider;
  mission: BridgeMissionAdapter;
  clock?: Clock;
  /** Upgrade path handled by this bridge (default '/ws/voice'). */
  path?: string;
  /** Max bytes for any single WS message (default 512 KiB). */
  maxPayloadBytes?: number;
  /** Timeout for the first message after the socket opens (default 10s). */
  firstMessageTimeoutMs?: number;
  /** Idle timeout with no messages at all (default 0 = disabled). */
  idleTimeoutMs?: number;
  /** Maximum base64-decoded inbound PCM per audio chunk (default 64 KiB). */
  maxAudioChunkBytes?: number;
  /** Maximum retained final transcript spans per session (default 500). */
  maxTranscriptSpans?: number;
  /** Maximum retained characters per transcript span (default 4000). */
  maxTranscriptSpanChars?: number;
  /**
   * Origin validation: an exact allow-list of Origin headers. When unset,
   * only same-origin (no Origin header, or matching the request Host) is
   * accepted.
   */
  allowedOrigins?: string[];
  /** Server-issued logger; receives NO audio and NO authored text. */
  log?: (message: string) => void;
}

export interface TranscriptSpan {
  text: string;
  final: boolean;
  speaker?: string;
  spanId?: string;
}

export interface BridgeSessionInfo {
  missionId: string;
  callId: string;
  /** Which mission engine / mission state owns the session. */
  transcript: TranscriptSpan[];
  startMs: number;
  endMs: number | null;
  endReason: BridgeEndReason | null;
}

/** Test/introspection surface: which sessions ended and why. */
export interface VoiceBridgeStats {
  upgradesAccepted: number;
  upgradesRejected: number;
  sessionsStarted: number;
  sessionsEnded: number;
  activeSessions: number;
}

/**
 * Integration surface returned by attachVoiceBridge: what the mission engine
 * (ticket03) consumes. closeMission(missionId) closes exactly that mission's
 * live provider call/socket immediately (End exercise); close() closes all
 * sessions for server cleanup.
 */
export interface VoiceBridge {
  wss: WebSocketServer;
  /** Forward an http 'upgrade' event to the bridge. */
  handleUpgrade: (request: IncomingMessage, socket: Duplex, head: Buffer) => void;
  /** Close all live provider calls and the WebSocketServer. Idempotent. */
  close: () => void;
  /**
   * Close one mission's live provider call/socket immediately (End exercise).
   * No-op when the mission has no live session. Idempotent.
   */
  closeMission: (missionId: string) => void;
  readonly stats: VoiceBridgeStats;
  /** Ended sessions (bounded introspection for tests/integration). */
  endedSessions: BridgeSessionInfo[];
}

interface ActiveSession {
  missionId: string;
  callId: string;
  call: VoiceCall;
  providerEvents: VoiceProviderEvent[];
  readySent: boolean;
  sawProviderEvent: boolean;
  terminal: boolean;
  endReason: BridgeEndReason | null;
  endedNotified: boolean;
  startedAtMs: number;
  endMs: number | null;
  capTimer: unknown | null;
  firstMessageTimer: unknown | null;
  idleTimer: unknown | null;
  muted: boolean;
  transcript: TranscriptSpan[];
}

const DEFAULTS = {
  path: '/ws/voice',
  maxPayloadBytes: 512 * 1024,
  firstMessageTimeoutMs: 10_000,
  idleTimeoutMs: 0,
  maxAudioChunkBytes: MAX_AUDIO_CHUNK_BYTES,
  maxTranscriptSpans: 500,
  maxTranscriptSpanChars: 4_000,
} as const;

const CLIENT_MESSAGE_TYPES = new Set(['start', 'audio', 'mute', 'interrupt', 'hangup']);

// ---------------------------------------------------------------------------
// attachVoiceBridge
// ---------------------------------------------------------------------------

/**
 * Attach the voice bridge to an HTTP server via the ws noServer upgrade
 * path. Returns the underlying WebSocketServer plus lifecycle helpers so the
 * ticket03 integration can forward upgrade events and shut the bridge down.
 */
export function attachVoiceBridge(httpServer: unknown, options: VoiceBridgeOptions): VoiceBridge {
  const clock = options.clock ?? new SystemClock();
  const path = options.path ?? DEFAULTS.path;
  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULTS.maxPayloadBytes;
  const firstMessageTimeoutMs = options.firstMessageTimeoutMs ?? DEFAULTS.firstMessageTimeoutMs;
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULTS.idleTimeoutMs;
  const maxAudioChunkBytes = options.maxAudioChunkBytes ?? DEFAULTS.maxAudioChunkBytes;
  const maxTranscriptSpans = options.maxTranscriptSpans ?? DEFAULTS.maxTranscriptSpans;
  const maxTranscriptSpanChars = options.maxTranscriptSpanChars ?? DEFAULTS.maxTranscriptSpanChars;
  const log = options.log ?? (() => {});

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: maxPayloadBytes,
  });
  /**
   * Fallback sink for ended frames when a session's socket record is missing
   * (should not happen; keeps closeBridge total). Swallows sends.
   */
  const closedWs = { send: (): void => {}, close: (): void => {} } as unknown as WebSocket;

  const stats: VoiceBridgeStats = {
    upgradesAccepted: 0,
    upgradesRejected: 0,
    sessionsStarted: 0,
    sessionsEnded: 0,
    activeSessions: 0,
  };
  const endedSessions: BridgeSessionInfo[] = [];
  /** missionId -> live session (one live session per mission). */
  const activeByMission = new Map<string, ActiveSession>();
  /** session -> its WebSocket, so server close can deliver the ended frame. */
  const sessionSockets = new Map<ActiveSession, WebSocket>();
  /** Bounded retention of ended-session transcripts (count + age). */
  const ENDED_SESSIONS_MAX = 100;
  const ENDED_SESSIONS_TTL_MS = 60 * 60 * 1000;
  let serverClosed = false;
  let closedSeen = false;

  function originAllowed(request: IncomingMessage): boolean {
    const origin = request.headers['origin'];
    if (options.allowedOrigins && options.allowedOrigins.length > 0) {
      return typeof origin === 'string' && options.allowedOrigins.includes(origin);
    }
    if (origin === undefined) return true; // non-browser client / same-origin fetch
    const host = request.headers['host'];
    try {
      const parsed = new URL(origin);
      return parsed.host === host;
    } catch {
      return false;
    }
  }

  function terminateSession(session: ActiveSession, reason: BridgeEndReason): void {
    if (session.terminal) return; // idempotent end + late-event guard
    session.terminal = true;
    session.endReason = reason;
    session.endMs = clock.now();

    if (session.capTimer !== null) {
      clock.clearTimeout(session.capTimer);
      session.capTimer = null;
    }
    if (session.firstMessageTimer !== null) {
      clock.clearTimeout(session.firstMessageTimer);
      session.firstMessageTimer = null;
    }
    if (session.idleTimer !== null) {
      clock.clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }

    // Provider events after this point are dropped by the session's guard.
    activeByMission.delete(session.missionId);
    stats.sessionsEnded += 1;
    stats.activeSessions = activeByMission.size;

    endedSessions.push({
      missionId: session.missionId,
      callId: session.callId,
      transcript: session.transcript,
      startMs: session.startedAtMs,
      endMs: session.endMs,
      endReason: reason,
    });
    pruneEndedSessions();

    options.mission.onCallEnded?.(session.missionId, session.callId, reason);
  }

  /** Drop ended sessions beyond the count bound or the retention TTL. */
  function pruneEndedSessions(): void {
    const now = clock.now();
    while (
      endedSessions.length > 0 &&
      (endedSessions.length > ENDED_SESSIONS_MAX ||
        (endedSessions[0]!.endMs !== null && now - endedSessions[0]!.endMs > ENDED_SESSIONS_TTL_MS))
    ) {
      endedSessions.shift();
    }
  }

  /** Exactly one ended frame per session, then the socket closes. */
  function sendEnded(ws: WebSocket, session: ActiveSession, reason: BridgeEndReason): void {
    if (session.endedNotified) return;
    session.endedNotified = true;
    sendJson(ws, { type: 'ended', reason });
    try {
      ws.close();
    } catch {
      /* socket already closed */
    }
  }

  function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* socket died mid-send; the close handler finishes cleanup */
    }
  }

  function handleProviderEvent(ws: WebSocket, session: ActiveSession, event: VoiceProviderEvent): void {
    // Late-event guard: once terminal, provider events are ignored entirely.
    if (session.terminal) return;
    session.sawProviderEvent = true;

    // The browser's 'ready' frame is sent ONLY after the provider reports
    // readiness (a { type: 'ready' } event). Adapters that never report it
    // leave the client waiting — that is a provider contract gap, reported
    // to the provider owner, not papered over here.
    if (event.type === 'ready' && !session.readySent) {
      session.readySent = true;
      sendJson(ws, { type: 'ready' });
    }

    switch (event.type) {
      case 'audio':
        // Back-pressure bound (outbound side): a slow client must never
        // accumulate unbounded provider audio in the socket buffer.
        if (ws.readyState === ws.OPEN && ws.bufferedAmount > maxPayloadBytes) {
          slowClientClose(ws, session);
          return;
        }
        sendJson(ws, { type: 'audio', data: event.pcmBase64 });
        break;
      case 'caption': {
        // The provider contract now carries exact speaker + spanId on every
        // caption; forward them untouched (no rewrite, no normalization).
        const caption = event as Extract<VoiceProviderEvent, { type: 'caption' }>; // eslint-disable-line @typescript-eslint/no-unused-vars
        const span: TranscriptSpan = {
          text: clip(caption.text, maxTranscriptSpanChars),
          final: caption.final,
          ...(caption.speaker !== undefined ? { speaker: caption.speaker } : {}),
          ...(caption.spanId !== undefined ? { spanId: caption.spanId } : {}),
        };
        // A final span over the char cap is NEVER clipped: clipping would
        // corrupt evidence. The provider replaces it with its dropped-
        // evidence marker; if a provider ever sends an oversized final here,
        // it is dropped from evidence with a neutral status (no retained
        // partial text), not truncated.
        const isDroppedEvidence = caption.final && caption.text === DROPPED_EVIDENCE_MARKER;
        if (isDroppedEvidence) {
          // Display-only status: relayed below, never retained as evidence.
        } else if (caption.final && caption.text.length > maxTranscriptSpanChars) {
          // Oversized final from a misbehaving provider: drop the span from
          // retained evidence entirely (neutral status), relay nothing new
          // beyond the neutral error frame so the client knows.
          sendJson(ws, { type: 'error', message: 'transcript span dropped' });
          break;
        } else {
          // Duplicate span ID replaces the existing interim/final in place
          // (final wins as replacement, never duplicated evidence).
          let replaced = false;
          if (caption.spanId !== undefined) {
            for (let i = session.transcript.length - 1; i >= 0; i--) {
              if (session.transcript[i]!.spanId === caption.spanId) {
                // A span already final is never un-finalized by a late
                // interim with the same ID.
                if (session.transcript[i]!.final && !caption.final) {
                  replaced = true; // ignore stale interim, nothing to store
                } else {
                  session.transcript[i] = span;
                }
                replaced = true;
                break;
              }
            }
          }
          if (!replaced) {
            session.transcript.push(span);
            if (session.transcript.length > maxTranscriptSpans) session.transcript.shift();
          }
        }
        sendJson(ws, {
          type: 'caption',
          text: span.text,
          final: span.final,
          ...(span.speaker !== undefined ? { speaker: span.speaker } : {}),
          ...(span.spanId !== undefined ? { spanId: span.spanId } : {}),
        });
        break;
      }
      case 'interrupted':
        sendJson(ws, { type: 'interrupted' });
        break;
      case 'error':
        // User-safe message only: never forward provider internals, URLs,
        // credential hints, or authored facts.
        sendJson(ws, { type: 'error', message: 'voice provider error' });
        log(`voice bridge: provider error on call ${session.callId} (mission hidden)`);
        endAndClose(session, ws, 'provider_error');
        break;
      case 'ended':
        // Provider-side close (cap, upstream server close, error teardown).
        // The call object's close() path already terminated the session, so
        // normally the guard above returns; this covers a provider that ends
        // without a close(): exactly one ended notification wins.
        if (!session.terminal) {
          endAndClose(session, ws, 'provider_error');
        }
        break;
    }
  }

  /**
   * A final span carrying the provider's dropped-evidence marker is display
   * status only: it is relayed to the client for display but NEVER stored in
   * the retained transcript (missing evidence is safer than invented speech).
   */
  const DROPPED_EVIDENCE_MARKER = '[final transcript dropped: exceeded max caption length]';

  /**
   * Terminate a session because the client socket cannot keep up. Mirrors
   * the disconnect path: terminate first (idempotent), close with 1013,
   * no ended frame (the socket is going away).
   */
  function slowClientClose(ws: WebSocket, session: ActiveSession): void {
    if (!session.terminal) {
      terminateSession(session, 'slow_client');
      try {
        session.call?.close();
      } catch {
        /* provider already gone */
      }
    }
    try {
      ws.close(1013, 'slow client');
    } catch {
      /* already closing */
    }
  }

  /**
   * Terminate the session, close the provider call, and send the one ended
   * frame. Order matters: the session is marked terminal BEFORE call.close()
   * is invoked, because provider adapters may emit a synchronous 'ended'
   * event from close() — the late-event guard then drops it, and the
   * bridge's own reason is preserved (a 'provider_error' from the adapter's
   * trailing event must never clobber 'client_hangup' etc.).
   */
  function endAndClose(session: ActiveSession, ws: WebSocket, reason: BridgeEndReason): void {
    if (session.terminal) return;
    terminateSession(session, reason);
    // During synchronous openCall events the call object is not yet assigned;
    // a provider that errors before returning must not crash the close path.
    try {
      session.call?.close();
    } catch {
      /* provider already gone */
    }
    sendEnded(ws, session, reason);
  }

  function armFirstMessageTimer(ws: WebSocket): unknown {
    if (firstMessageTimeoutMs <= 0) return null;
    return clock.setTimeout(() => {
      if (ws.readyState === ws.OPEN) {
        try {
          ws.close(1008, 'first message timeout');
        } catch {
          /* already closing */
        }
      }
    }, firstMessageTimeoutMs);
  }

  /**
   * Fatal protocol violation with no live session yet (malformed JSON,
   * schema violation, non-start first message): error frame then close.
   * With a live session it must not be used directly — endAndClose wins so
   * the reason is recorded; this helper is the session-less path only.
   */
  function protocolError(ws: WebSocket, session: ActiveSession | null): void {
    if (session === null || session.terminal) {
      try {
        ws.close(1002, 'protocol error');
      } catch {
        /* already closing */
      }
      return;
    }
    endAndClose(session, ws, 'protocol_error');
  }

  function handleConnection(ws: WebSocket, request: IncomingMessage): void {
    stats.upgradesAccepted += 1;
    stats.activeSessions = activeByMission.size;

    let session: ActiveSession | null = null;
    const firstTimer = armFirstMessageTimer(ws);

    const resetIdle = (): void => {
      if (idleTimeoutMs <= 0 || session === null || session.terminal) return;
      if (session.idleTimer !== null) clock.clearTimeout(session.idleTimer);
      session.idleTimer = clock.setTimeout(() => {
        try {
          ws.close(1001, 'idle timeout');
        } catch {
          /* already closing */
        }
      }, idleTimeoutMs);
    };

    ws.on('close', () => {
      if (firstTimer !== null) clock.clearTimeout(firstTimer);
      const live = session;
      session = null;
      if (live) {
        sessionSockets.delete(live);
        if (!live.terminal) {
          // Browser disconnect: terminate the session and close the provider
          // call. Order: terminal first, so a synchronous 'ended' emitted by
          // the provider's close() is dropped by the late-event guard.
          terminateSession(live, 'client_disconnect');
          try {
            live.call?.close();
          } catch {
            /* provider already gone */
          }
          // No ended frame: the socket is already closed.
        }
      }
    });

    ws.on('error', () => {
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    });

    ws.on('message', (raw: unknown) => {
      if (firstTimer !== null) {
        clock.clearTimeout(firstTimer);
      }
      resetIdle();

      let msg: Record<string, unknown>;
      try {
        const text = typeof raw === 'string' ? raw : Buffer.from(raw as ArrayBuffer).toString('utf8');
        const parsed: unknown = JSON.parse(text);
        // Only non-null plain objects carry message types: JSON null, arrays,
        // strings, numbers and booleans are protocol errors before any
        // msg['type'] access (a null would crash on property access).
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          sendJson(ws, { type: 'error', message: 'malformed message' });
          protocolError(ws, session);
          return;
        }
        msg = parsed as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'malformed message' });
        protocolError(ws, session);
        return;
      }
      const type = msg['type'];
      if (typeof type !== 'string' || !CLIENT_MESSAGE_TYPES.has(type)) {
        sendJson(ws, { type: 'error', message: 'malformed message' });
        protocolError(ws, session);
        return;
      }

      if (session === null) {
        if (type !== 'start') {
          // A non-start first message is a schema violation: refuse the socket.
          sendJson(ws, { type: 'error', message: 'start required before other messages' });
          protocolError(ws, session);
          return;
        }
        session = handleStart(ws, msg);
        return;
      }
      if (session.terminal) return; // late frames after terminal are ignored

      switch (type) {
        case 'start':
          // A second start on the same socket is a protocol error: end the
          // session exactly once and close, do not keep streaming.
          sendJson(ws, { type: 'error', message: 'session already started' });
          endAndClose(session, ws, 'protocol_error');
          break;
        case 'audio': {
          // Pre-ready audio is refused/dropped at the bridge: the provider
          // contract says no media flows before its 'ready' event, so the
          // bridge must never forward queued client audio early.
          if (!session.readySent) break;
          // Back-pressure bound (inbound side): never queue more inbound work
          // while a slow client's outbound buffer is already over the bound.
          if (ws.readyState === ws.OPEN && ws.bufferedAmount > maxPayloadBytes) {
            slowClientClose(ws, session);
            return;
          }
          const data = msg['data'];
          if (typeof data !== 'string') {
            sendJson(ws, { type: 'error', message: 'malformed message' });
            endAndClose(session, ws, 'protocol_error');
            break;
          }
          const pcm = decodeBase64Pcm(data, maxAudioChunkBytes);
          if (!pcm) {
            sendJson(ws, { type: 'error', message: 'malformed message' });
            endAndClose(session, ws, 'protocol_error');
            break;
          }
          try {
            session.call.sendAudio(pcm);
          } catch {
            sendJson(ws, { type: 'error', message: 'voice provider error' });
            endAndClose(session, ws, 'provider_error');
          }
          break;
        }
        case 'mute': {
          const muted = msg['muted'];
          if (typeof muted !== 'boolean') {
            sendJson(ws, { type: 'error', message: 'malformed message' });
            break;
          }
          session.muted = muted;
          try {
            session.call.setMuted(muted);
          } catch {
            /* provider handles its own muted state */
          }
          break;
        }
        case 'interrupt':
          try {
            session.call.interrupt();
          } catch {
            /* ignore provider interrupt failures */
          }
          break;
        case 'hangup':
          endAndClose(session, ws, 'client_hangup');
          break;
      }
    });
  }

  function handleStart(ws: WebSocket, msg: Record<string, unknown>): ActiveSession | null {
    const missionId = msg['missionId'];
    const callId = msg['callId'];
    if (typeof missionId !== 'string' || typeof callId !== 'string' || missionId.length === 0 || callId.length === 0) {
      sendJson(ws, { type: 'error', message: 'malformed message' });
      return null;
    }
    if (serverClosed) {
      sendJson(ws, { type: 'error', message: 'server closing' });
      return null;
    }
    if (activeByMission.has(missionId)) {
      // One live provider call per active mission/call.
      sendJson(ws, { type: 'error', message: 'call already attached' });
      try {
        ws.close(1008, 'duplicate attachment');
      } catch {
        /* already closing */
      }
      return null;
    }
    const resolved = options.mission.resolveCall(missionId, callId);
    if (!resolved.ok) {
      // Neutral rejection: no information about mission internals.
      sendJson(ws, { type: 'error', message: 'call unavailable' });
      return null;
    }
    // The cap must be a positive finite number: 0, NaN or Infinity would
    // disable the cap timer entirely (an unbounded call), so the context is
    // rejected as stale/invalid rather than clamped.
    const capMs = resolved.context.remainingCapMs;
    if (typeof capMs !== 'number' || !Number.isFinite(capMs) || capMs <= 0) {
      sendJson(ws, { type: 'error', message: 'call unavailable' });
      return null;
    }

    const providerEvents: VoiceProviderEvent[] = [];
    const session: ActiveSession = {
      missionId,
      callId,
      call: null as unknown as VoiceCall, // assigned right after openCall below; ?-guarded until then
      providerEvents,
      readySent: false,
      sawProviderEvent: false,
      terminal: false,
      endReason: null,
      endedNotified: false,
      startedAtMs: clock.now(),
      endMs: null,
      capTimer: null,
      firstMessageTimer: null,
      idleTimer: null,
      muted: false,
      transcript: [],
    };

    // Synchronous provider openCall() throw must be safely handled: one
    // error+ended pair, session never registered.
    let call: VoiceCall;
    try {
      call = options.provider.openCall(
        {
          callId,
          claims: resolved.context.claims,
          // Optional server-owned voice presentation (ticket 05 voice lane).
          // Forwarded untouched; the browser cannot influence it (it can
          // only send 'start' ids — see the injection test below).
          ...(resolved.context.voice !== undefined ? { voice: resolved.context.voice } : {}),
          maxCallMs: capMs,
        },
        (event) => handleProviderEvent(ws, session, event),
      );
    } catch {
      sendJson(ws, { type: 'error', message: 'voice provider error' });
      sendEnded(ws, session, 'provider_error');
      return null;
    }
    // A provider may emit ready/error/ended SYNCHRONOUSLY from openCall,
    // before this line: a synchronous error/ended already marked the session
    // terminal, so it must never be registered as an active mission session
    // (no stale activeByMission entry, no orphan socket record).
    if (session.terminal) {
      try {
        call.close();
      } catch {
        /* provider call already gone */
      }
      return null;
    }
    session.call = call;
    activeByMission.set(missionId, session);
    sessionSockets.set(session, ws);
    stats.sessionsStarted += 1;
    stats.activeSessions = activeByMission.size;

    // Remaining-call-cap enforcement via the injected clock. The timer is
    // ALWAYS armed: a positive finite cap was validated above, so no session
    // can exist without one.
    session.capTimer = clock.setTimeout(() => {
      if (session.terminal) return;
      endAndClose(session, ws, 'call_cap');
    }, capMs);

    return session;
  }

  const handleUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (pathname !== path || serverClosed || !originAllowed(request)) {
      stats.upgradesRejected += 1;
      // Reject with a proper HTTP response (never an abrupt destroy: that
      // surfaces as an unhandled ECONNRESET/'socket hang up' on the client
      // and some runtimes, and leaks the raw socket to other listeners).
      try {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        socket.end();
      } catch {
        try {
          socket.destroy();
        } catch {
          /* socket already gone */
        }
      }
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      handleConnection(ws, request);
    });
  };

  /**
   * Close one mission's live provider call/socket immediately (End exercise
   * path from the mission engine). Idempotent: no-op without a live session.
   */
  const closeMission = (missionId: string): void => {
    const session = activeByMission.get(missionId);
    if (!session || session.terminal) return;
    const ws = sessionSockets.get(session);
    endAndClose(session, ws ?? closedWs, 'mission_ended');
  };

  const closeBridge = (): void => {
    if (closedSeen) return;
    closedSeen = true;
    serverClosed = true;
    const live = [...activeByMission.values()];
    // The first (and only) pass ends every live session for real: session
    // terminated, provider call closed, onCallEnded fired, exactly one ended
    // frame. The socket close handlers then see terminal sessions and cannot
    // double-fire; onCallEnded therefore lands exactly once per session.
    for (const session of live) {
      const ws = sessionSockets.get(session);
      endAndClose(session, ws ?? closedWs, 'server_close');
    }
    try {
      wss.close();
    } catch {
      /* already closed */
    }
  };

  return { wss, handleUpgrade, close: closeBridge, closeMission, stats, endedSessions };
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

/** Decode a base64 16-bit LE PCM chunk; null when malformed or oversized. */
function decodeBase64Pcm(data: string, maxBytes: number): Uint8Array | null {
  if (data.length === 0) return null;
  // Cheap structural check before decoding.
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return null;
  let buf: Buffer;
  try {
    buf = Buffer.from(data, 'base64');
  } catch {
    return null;
  }
  if (buf.byteLength === 0 || buf.byteLength > maxBytes || buf.byteLength % 2 !== 0) return null;
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}
