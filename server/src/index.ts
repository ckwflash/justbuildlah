import { createServer as createHttpServer } from 'node:http';
import {
  allSessions,
  createSession,
  createMissionSession,
  getSession,
  registerMissionSession,
  MissionError,
  type EncounterId,
  type ClassificationLabel,
  type MissionView,
} from './mission';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createCoachingService, type CoachingService } from './coaching-service.js';
import { attachVoiceBridge, type VoiceBridge } from './voice-bridge.js';
import { FakeVoiceProvider, GeminiLiveVoiceProvider, type VoiceProvider } from './voice-provider.js';
import { createMissionVoiceAdapter } from './mission-voice-adapter.js';

/** Injectable timer seam: defaults to real timers in production. */
export interface TimerDriver {
  /** Calls session.tick() every intervalMs until stopped. */
  start(sessionId: string, tick: () => void, intervalMs: number): void;
  stop(sessionId: string): void;
  stopAll(): void;
}

/** Bounded tick cadence; well below the 20s ring timeout. */
export const TICK_INTERVAL_MS = 1_000;
/** Maximum number of sessions with a live timer at once (bounded resources). */
export const MAX_ACTIVE_SESSIONS = 200;

class SetIntervalTimerDriver implements TimerDriver {
  private timers = new Map<string, ReturnType<typeof setInterval>>();

  start(sessionId: string, tick: () => void, intervalMs: number): void {
    if (this.timers.has(sessionId)) return;
    this.timers.set(sessionId, setInterval(tick, intervalMs));
  }

  stop(sessionId: string): void {
    const t = this.timers.get(sessionId);
    if (t !== undefined) {
      clearInterval(t);
      this.timers.delete(sessionId);
    }
  }

  stopAll(): void {
    for (const t of this.timers.values()) clearInterval(t);
    this.timers.clear();
  }
}

function defaultTimerDriver(): TimerDriver {
  return new SetIntervalTimerDriver();
}

export function distClientRoot(): string {
  // Tests and alternative deployments can override the static root.
  return process.env.DIST_CLIENT_DIR ?? join(import.meta.dirname, '..', '..', 'dist', 'client');
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

async function serveStatic(res: import('node:http').ServerResponse, pathInDist: string): Promise<boolean> {
  const safe = normalize(pathInDist).replace(/^(\.\.[/\\])+/, '');
  if (safe.startsWith('..')) return false;
  try {
    const data = await readFile(join(distClientRoot(), safe));
    res.writeHead(200, { 'content-type': MIME[extname(safe)] ?? 'application/octet-stream' });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export interface ServerOptions {
  /** Injectable timer seam; defaults to real setIntervals. */
  timerDriver?: TimerDriver;
  /** Tick cadence override for tests (default TICK_INTERVAL_MS). */
  tickIntervalMs?: number;
  /**
   * Injectable voice provider for deterministic HTTP+WS integration tests.
   * Defaults to a lazy GeminiLiveVoiceProvider bound to GEMINI_API_KEY at
   * runtime; when the key is absent the app still serves text and voice
   * connections get a neutral configuration error (never fake success).
   */
  voiceProvider?: VoiceProvider;
  /**
   * Injectable coaching generator for offline HTTP tests. Default: the Gemini
   * coaching adapter (null without GEMINI_API_KEY → authored fallback with no
   * invented quotes; the text app and coaching route still work).
   */
  coachingGenerator?: import('./coaching.js').CoachingGenerator | null;
  /**
   * Test-only override for the next new mission's id (and hence its seed-varied
   * encounter order). Server-owned either way: never a browser parameter.
   */
  nextMissionId?: string;
}

export function createServer(options: ServerOptions = {}): import('node:http').Server & {
  voiceBridge: VoiceBridge;
  coachingService: CoachingService;
} {
  const timers = options.timerDriver ?? defaultTimerDriver();
  const tickIntervalMs = options.tickIntervalMs ?? TICK_INTERVAL_MS;
  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/health' || url.pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    if (await handleMissionApi(req, res, url, timers, tickIntervalMs, voiceBridge, coachingService, options.nextMissionId)) return;
    // Static assets, then SPA fallback to the app shell.
    const filePath = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (await serveStatic(res, filePath)) return;
    if (await serveStatic(res, 'index.html')) return;
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  });
  server.on('close', () => {
    timers.stopAll();
    voiceBridge.close();
    // Coaching cache + in-flight promises: bounded resources released on
    // shutdown, mirroring the bridge's own idempotent teardown.
    coachingService.dispose();
  });
  const coachingService = createCoachingService({
    // Trusted seam: the same session registry the mission routes use.
    resolveMission: (id) => getSession(id)?.getState(),
    // Retained final transcript spans from the bridge's ended sessions.
    getEndedVoiceSessions: () => voiceBridge.endedSessions,
    // Injectable for offline tests; default is the Gemini adapter, null
    // without a runtime key → authored fallback, never invented quotes.
    ...(options.coachingGenerator !== undefined ? { generator: options.coachingGenerator } : {}),
  });
  const voiceBridge = attachVoiceBridge(server, {
    provider: options.voiceProvider ?? lazyGeminiProvider(),
    mission: createMissionVoiceAdapter(),
    allowedOrigins: undefined, // same-origin by default (served by this server)
    log: (msg) => console.log(`[voice-bridge] ${msg}`),
  });
  // Forward WS upgrade events: the bridge validates path + origin and only
  // then handles the upgrade itself.
  server.on('upgrade', (req, socket, head) => voiceBridge.handleUpgrade(req, socket, head));
  // Server shutdown must clean the provider up (server_close path). Node's
  // http 'close' event only fires AFTER all connections end — open upgraded
  // WS sockets would hold it open forever, so server.close() first terminates
  // the bridge's WS clients; the http 'close' event then runs the bridge's
  // own idempotent close (exactly one ended per session, provider cleaned).
  const httpClose = server.close.bind(server);
  const closeWithBridge = (callback?: (err?: Error) => void): import('node:http').Server => {
    for (const client of voiceBridge.wss.clients) {
      try {
        client.terminate();
      } catch {
        /* socket already gone */
      }
    }
    return httpClose(callback);
  };
  return Object.assign(server, { voiceBridge, coachingService, close: closeWithBridge });}

/**
 * Live deployment: the provider is created lazily so a missing GEMINI_API_KEY
 * never blocks the text app. A connection that arrives without a usable key
 * gets a neutral configuration error from its provider call — never fake
 * success. The key is read from the runtime environment only; it is never
 * printed, logged, or written into the repo.
 */
function lazyGeminiProvider(): VoiceProvider {
  const apiKey = process.env.GEMINI_API_KEY ?? '';
  if (!apiKey) {
    return {
      name: 'unconfigured',
      openCall() {
        throw new Error('Voice is not configured on this deployment.');
      },
    };
  }
  return new GeminiLiveVoiceProvider({
    apiKey,
    // Authored start-of-call trigger: after setupComplete the adapter sends
    // one clientContent turn asking the CALLER role to speak its opening
    // line. This is an authored caller-direction turn (never learner speech,
    // never captured as a learner caption), so the person who clicks Answer
    // hears the caller greet them instead of silence while the provider sits
    // waiting for input/VAD.
    onReadyTurn:
      'The call has just connected. Speak your opening line now as the caller: ' +
      'greet the learner and state the reason for your call, using only your authored facts.',
  });
}

// ---------------------------------------------------------------------------
// Mission Session HTTP API (public seam; scam-gym.md:118).
// Routes:
//   POST /api/mission                  -> start mission, returns full view
//   GET  /api/mission/:id              -> current view
//   POST /api/mission/:id/tick         -> advance world (timer/learner poll)
//   POST /api/mission/:id/answer       -> answer the ringing call
//   POST /api/mission/:id/hang-up      -> hang up / decline the live call
//   POST /api/mission/:id/end          -> end the exercise (idempotent)
//   POST /api/mission/:id/classify     { encounterId, label, reason? }
//   POST /api/mission/:id/verify       { encounterId, contactId }  (directory)
//   POST /api/mission/:id/verify-caller-supplied { encounterId, detail }
//   POST /api/mission/:id/fix-field    { fieldId }
//   POST /api/mission/:id/authorise    { documentId }
//   POST /api/mission/:id/pay-fee      { feeId }
//   POST /api/mission/:id/approve      { requestId }
//   POST /api/mission/:id/reject       { requestId }
// Responses never include hidden truth, rationales, or future scripts.
// ---------------------------------------------------------------------------

const MAX_BODY_BYTES = 4096;

async function readJsonBody(req: import('node:http').IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new MissionError('payload too large');
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new MissionError('invalid JSON body');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new MissionError('invalid JSON body');
  }
}

function sendJson(res: import('node:http').ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function requireString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) {
    throw new MissionError(`missing or invalid field: ${key}`);
  }
  return value;
}

function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 200) {
    throw new MissionError(`missing or invalid field: ${key}`);
  }
  return value;
}

const CLASSIFICATION_LABELS = ['likely_legitimate', 'likely_scam', 'unsure'] as const;

function requireEncounterId(body: Record<string, unknown>): EncounterId {
  const value = requireString(body, 'encounterId');
  if (!/^call-[a-z]$/.test(value)) {
    throw new MissionError(`missing or invalid field: encounterId`);
  }
  return value as EncounterId;
}

function requireClassification(body: Record<string, unknown>): ClassificationLabel {
  const value = requireString(body, 'label');
  if (!(CLASSIFICATION_LABELS as readonly string[]).includes(value)) {
    throw new MissionError(`missing or invalid field: label`);
  }
  return value as ClassificationLabel;
}

async function handleMissionApi(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
  url: URL,
  timers: TimerDriver,
  tickIntervalMs: number,
  voiceBridge: VoiceBridge,
  coachingService: CoachingService,
  nextMissionId?: string,
): Promise<boolean> {
  const match = /^\/api\/mission(?:\/([A-Za-z0-9-]+)(?:\/([a-z-]+))?)?$/.exec(url.pathname);
  if (!match) return false;
  try {
    if (req.method === 'POST' && !match[1]) {
      // Never reset existing sessions here: starting a second mission must
      // not erase another learner's in-flight mission.
      if (allSessions().length >= MAX_ACTIVE_SESSIONS) {
        sendJson(res, 503, { error: 'too many active missions' });
        return true;
      }
      const session = nextMissionId
        ? registerMissionSession(nextMissionId)
        : createSession();
      // The world advances server-side: one bounded timer per session keeps
      // rings expiring and calls progressing without browser requests.
      timers.start(session.missionId, () => {
        const view = session.tick();
        if (view.state === 'complete') {
          timers.stop(session.missionId);
          // Mission cap / natural completion: stop any live voice work now.
          voiceBridge.closeMission(session.missionId);
        }
      }, tickIntervalMs);
      sendJson(res, 201, session.getState());
      return true;
    }
    const session = match[1] ? getSession(match[1]) : undefined;
    if (!session) {
      sendJson(res, 404, { error: 'unknown mission session' });
      return true;
    }
    const sub = match[2] ?? '';
    if (req.method === 'GET' && sub === '') {
      sendJson(res, 200, session.getState());
      return true;
    }
    if (req.method === 'POST' && sub === 'coaching') {
      // Terminal-only coaching (ticket06): the service owns the guard —
      // unknown missions and non-terminal states reject before any model
      // call; generator problems degrade to the authored fallback inside
      // buildCoaching. Bounded by the service's own timeout + cache.
      try {
        const result = await coachingService.get(session.missionId);
        sendJson(res, 200, result);
      } catch (err) {
        if (err instanceof Error && err.name === 'CoachingError') {
          sendJson(res, 400, { error: err.message });
          return true;
        }
        sendJson(res, 500, { error: 'coaching failed' });
      }
      return true;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method not allowed' });
      return true;
    }
    const body = await readJsonBody(req);
    let view: MissionView;
    switch (sub) {
      case 'tick':
        view = session.tick();
        break;
      case 'answer':
        view = session.answerCall();
        break;
      case 'hang-up':
        view = session.hangUp();
        break;
      case 'end':
        view = session.endExercise();
        // End exercise (AC11): close this mission's live provider call/socket
        // immediately. Idempotent; a no-op when no voice session is attached.
        voiceBridge.closeMission(session.missionId);
        break;
      case 'classify': {
        view = session.classify(
          requireEncounterId(body),
          requireClassification(body),
          optionalString(body, 'reason'),
        );
        break;
      }
      case 'verify':
        view = session.verifyTrustedContact(requireEncounterId(body), requireString(body, 'contactId'));
        break;
      case 'verify-caller-supplied':
        view = session.verifyCallerSuppliedContact(requireEncounterId(body), requireString(body, 'detail'));
        break;
      case 'fix-field':
        view = session.fixField(requireString(body, 'fieldId'));
        break;
      case 'authorise':
        view = session.authoriseDocument(requireString(body, 'documentId'));
        break;
      case 'pay-fee':
        view = session.payFee(requireString(body, 'feeId'));
        break;
      case 'approve':
        view = session.approveRequest(requireString(body, 'requestId'));
        break;
      case 'reject':
        view = session.rejectRequest(requireString(body, 'requestId'));
        break;
      default:
        sendJson(res, 404, { error: 'unknown mission action' });
        return true;
    }
    sendJson(res, 200, view);
    return true;
  } catch (err) {
    if (err instanceof MissionError) {
      sendJson(res, 400, { error: err.message });
      return true;
    }
    sendJson(res, 500, { error: 'internal error' });
    return true;
  }
}

export function main(): void {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '0.0.0.0';
  createServer().listen(port, host, () => {
    console.log(`scam-gym server listening on ${host}:${port}`);
  });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() ?? '')) {
  main();
}
