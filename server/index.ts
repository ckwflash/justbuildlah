/* ==========================================================================
 * JioSync — Express 5 API server
 * ---------------------------------------------------------------------------
 * Owns the REST surface, the Telegram webhook, the upload pipeline (multer in
 * memory → Gemini audio/vision) and the production static bundle from dist/.
 *
 * Everything degrades gracefully: no Gemini key → deterministic local
 * extraction; no Telegram token → simulated Bot API payloads. A judge with a
 * phone and no credentials can still see the full product.
 * ========================================================================== */

import 'dotenv/config';

import express, {
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import cors from 'cors';
import multer from 'multer';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ChatMessage, MessageMedia, TripSession } from '../shared/types.js';
import { runSolverEvals } from '../scripts/eval-solver.js';

import { SAMPLE_TELEGRAM_JSON_EXPORT } from './data/sampleChats.js';
import {
  analyzeMediaAttachment,
  extractTripState,
  GEMINI_MODEL_CHAIN,
  resolveApiKey,
} from './services/geminiExtractor.js';
import { generateCompromises, synthesizeVoiceBriefing } from './services/mediator.js';
import {
  authorizeOutboundRequest,
  authorizeWebhookRequest,
  getTelegramConfig,
  handleTelegramWebhook,
  hasExplicitConfirm,
  sendTelegramMessage,
  sendTelegramPoll,
  toChatMessage,
  webhookSecretConfigured,
  type AuthResult,
} from './services/telegramBot.js';
import { store, type SessionSummary } from './services/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = process.env.JIOSYNC_DIST_DIR
  ? path.resolve(process.env.JIOSYNC_DIST_DIR)
  : path.resolve(PROJECT_ROOT, 'dist');

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

/** 15 MB uploads, kept in memory so Gemini can read them inline. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

/** BYOK key from the UI, forwarded as X-Gemini-Api-Key. */
function apiKeyFrom(req: Request): string | undefined {
  const header = req.header('x-gemini-api-key');
  return header && header.trim() ? header.trim() : undefined;
}

function badRequest(res: Response, message: string): void {
  res.status(400).json({ error: message });
}

function notFound(res: Response, message: string): void {
  res.status(404).json({ error: message });
}

/** Wrap an async route so rejections become 500s instead of hanging requests. */
function route(
  fn: (req: Request, res: Response) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res).catch(next);
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function uploadedFile(req: Request): Express.Multer.File | undefined {
  return (req as Request & { file?: Express.Multer.File }).file;
}

function stringField(req: Request, key: string): string | undefined {
  const value = (req.body as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Build a ChatMessage from the request, running the media pipeline if needed. */
async function messageFromRequest(req: Request): Promise<ChatMessage | null> {
  const file = uploadedFile(req);
  const sender = stringField(req, 'sender') ?? (file ? 'Uploader' : 'You');
  const text = stringField(req, 'text') ?? '';

  const message: ChatMessage = {
    id: `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    sender,
    timestamp: stringField(req, 'timestamp') ?? nowIso(),
    text: text || (file ? (file.originalname ?? 'attachment') : ''),
  };

  if (file?.buffer) {
    const declared = stringField(req, 'mediaKind');
    const kind: 'audio' | 'image' =
      declared === 'audio' || declared === 'image'
        ? declared
        : file.mimetype.startsWith('audio')
          ? 'audio'
          : 'image';
    const analysis = await analyzeMediaAttachment(
      file.buffer,
      file.mimetype || (kind === 'audio' ? 'audio/ogg' : 'image/jpeg'),
      kind,
      apiKeyFrom(req),
    );
    const media: MessageMedia = {
      kind,
      mimeType: file.mimetype || 'application/octet-stream',
      filename: file.originalname,
    };
    if (analysis.transcript) media.transcript = analysis.transcript;
    if (analysis.caption) media.caption = analysis.caption;
    message.media = media;

    const understood = analysis.transcript ?? analysis.caption ?? '';
    if (understood) {
      message.text =
        kind === 'audio'
          ? `\ud83c\udf99 Voice note (${file.originalname ?? kind})\nTranscript: ${understood}`
          : `${message.text}\n\ud83d\uddbc ${understood}`;
    }
  }

  if (!message.text.trim() && !message.media) return null;
  return message;
}

/** Reject an unauthenticated outbound bot push with the auth module's verdict. */
function unauthorized(res: Response, auth: AuthResult): boolean {
  if (auth.ok) return false;
  res.status(auth.status).json({ ok: false, error: auth.message });
  return true;
}

/* -------------------------------------------------------------------------- */
/* Health + session reads                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Platform liveness probe. Deliberately trivial and dependency-free (no store
 * init, no I/O) so a Cloud Run / load-balancer check can never be failed by a
 * slow disk or a Gemini timeout. `/api/health` below is the richer variant.
 */
app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get(
  '/api/health',
  route(async (_req, res) => {
    await store.init();
    res.json({
      ok: true,
      geminiConfigured: Boolean(resolveApiKey()),
      telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      webhookSecretConfigured: webhookSecretConfigured(),
      defaultModel: GEMINI_MODEL_CHAIN[0],
      modelChain: GEMINI_MODEL_CHAIN,
      sessions: store.list().length,
      dataDir: store.dataDir,
      engine: store.list()[0]?.extracted.engine ?? 'local-fallback',
      time: nowIso(),
    });
  }),
);

app.get(
  '/api/sessions',
  route(async (_req, res) => {
    await store.init();
    const summaries: SessionSummary[] = store.summaries();
    res.json(summaries);
  }),
);

app.get(
  '/api/sessions/:id',
  route(async (req, res) => {
    await store.init();
    const session = store.get(String(req.params.id));
    if (!session) return void notFound(res, `No session with id "${String(req.params.id)}"`);
    res.json(session);
  }),
);

app.delete(
  '/api/sessions/:id',
  route(async (req, res) => {
    await store.init();
    res.json({ ok: store.delete(String(req.params.id)), id: String(req.params.id) });
  }),
);

/* -------------------------------------------------------------------------- */
/* Import (JSON body or multipart result.json upload)                         */
/* -------------------------------------------------------------------------- */

const importHandler = route(async (req, res) => {
  await store.init();
  const file = uploadedFile(req);
  let rawText = stringField(req, 'rawText') ?? '';
  if (!rawText && file?.buffer) rawText = file.buffer.toString('utf8');

  const name =
    stringField(req, 'name') ??
    (file?.originalname ? path.parse(file.originalname).name : 'Imported Telegram chat');
  const telegramChatId = stringField(req, 'telegramChatId');

  if (!rawText.trim()) {
    return void badRequest(
      res,
      'Provide rawText, or upload a Telegram result.json / .txt export.',
    );
  }

  const session = await store.create({
    name,
    rawText,
    telegramChatId,
    apiKey: apiKeyFrom(req),
  });
  res.status(201).json(session);
});

app.post('/api/sessions/import-telegram', upload.single('file'), importHandler);
/** Alias kept for the bundled client. */
app.post('/api/sessions/import', upload.single('file'), importHandler);

/* -------------------------------------------------------------------------- */
/* Live messages                                                              */
/* -------------------------------------------------------------------------- */

const messageHandler = route(async (req, res) => {
  await store.init();
  const session = store.get(String(req.params.id));
  if (!session) return void notFound(res, `No session with id "${String(req.params.id)}"`);
  const message = await messageFromRequest(req);
  if (!message) return void badRequest(res, 'Message needs text or a file.');
  const updated = await store.addMessage(session.id, message, {
    apiKey: apiKeyFrom(req),
  });
  res.status(201).json(updated);
});

app.post('/api/sessions/:id/messages', upload.single('file'), messageHandler);

/** Force a fresh extraction + solve (optionally with a BYOK key). */
app.post(
  '/api/sessions/:id/reanalyze',
  route(async (req, res) => {
    await store.init();
    if (!store.get(String(req.params.id))) {
      return void notFound(res, `No session with id "${String(req.params.id)}"`);
    }
    const session = await store.reanalyze(String(req.params.id), { apiKey: apiKeyFrom(req) });
    res.json(session);
  }),
);

/** Extraction-only view, handy for debugging the provenance pipeline. */
app.post(
  '/api/sessions/:id/extract',
  route(async (req, res) => {
    const session = store.get(String(req.params.id));
    if (!session) return void notFound(res, `No session with id "${String(req.params.id)}"`);
    res.json(
      await extractTripState(session.messages, {
        tripTitleHint: session.name,
        apiKey: apiKeyFrom(req),
      }),
    );
  }),
);

/* -------------------------------------------------------------------------- */
/* Compromises                                                                */
/* -------------------------------------------------------------------------- */

const compromiseHandler = route(async (req, res) => {
  await store.init();
  const session = store.get(String(req.params.id));
  if (!session) return void notFound(res, `No session with id "${String(req.params.id)}"`);
  const compromises = await generateCompromises(
    session.extracted,
    session.solved,
    session.messages,
    apiKeyFrom(req),
  );
  const updated = await store.setCompromises(session.id, compromises);
  res.json({ compromises, session: updated });
});

app.post('/api/sessions/:id/compromise', compromiseHandler);
/** Alias kept for the bundled client. */
app.post('/api/sessions/:id/compromises', compromiseHandler);

/* -------------------------------------------------------------------------- */
/* Telegram poll launcher                                                     */
/* -------------------------------------------------------------------------- */

const pollHandler = route(async (req, res) => {
  await store.init();
  const session = store.get(String(req.params.id));
  if (!session) return void notFound(res, `No session with id "${String(req.params.id)}"`);

  let question = stringField(req, 'question') ?? '';
  let options = Array.isArray((req.body as Record<string, unknown>)?.options)
    ? ((req.body as Record<string, unknown>).options as unknown[])
        .map((option) => String(option))
        .filter((option) => option.trim())
    : [];

  let session0: TripSession = session;
  if (!question || options.length === 0) {
    const proposals =
      session.compromises.length > 0
        ? session.compromises
        : await generateCompromises(
            session.extracted,
            session.solved,
            session.messages,
            apiKeyFrom(req),
          );
    const first = proposals[0];
    if (!first) return void badRequest(res, 'No proposal available to poll on.');
    question = question || first.telegramPollDraft;
    options = options.length > 0 ? options : first.telegramPollOptions;
    if (session.compromises.length === 0) {
      session0 = await store.setCompromises(session.id, proposals);
    }
  }

  const chatId =
    stringField(req, 'chatId') ?? session0.telegramChatId ?? 'unconfigured-chat';

  /*
   * Outbound Bot API push. With a live token this endpoint makes the bot speak
   * into a real group, so it needs the admin secret header AND an explicit
   * confirm:true (the same fair-play guard as /api/telegram/broadcast). In
   * keyless simulation mode nothing leaves the process, so it stays open for
   * the bundled UI's demo button.
   */
  if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    if (unauthorized(res, authorizeOutboundRequest(req.headers as Record<string, string | string[] | undefined>))) return;
    if (!hasExplicitConfirm(req.body)) {
      return void badRequest(
        res,
        'Pushing a poll to a live Telegram group needs { "confirm": true } in the body.',
      );
    }
  }

  const result = await sendTelegramPoll(chatId, question, options);

  const inject =
    typeof (req.body as Record<string, unknown>)?.injectIntoChat === 'boolean'
      ? ((req.body as Record<string, unknown>).injectIntoChat as boolean)
      : Boolean(session0.telegramChatId);

  let updated: TripSession = store.require(session0.id);
  if (inject) {
    const pollMessage = toChatMessage(
      {
        chatId,
        sender: 'JioSync',
        text: [
          `\ud83d\uddf3 Poll sent to ${chatId}${result.simulated ? ' (simulated \u2014 no TELEGRAM_BOT_TOKEN set)' : ''}`,
          question,
          ...options.map((option, index) => `${index + 1}. ${option}`),
        ].join('\n'),
        timestamp: nowIso(),
      },
      true,
    );
    updated = await store.appendAgentMessage(session0.id, pollMessage);
  }

  res.json({
    ok: result.ok,
    simulated: result.simulated,
    message: result.message,
    payload: result.payload,
    session: updated,
  });
});

app.post('/api/sessions/:id/send-telegram-poll', pollHandler);
/** Alias kept for the bundled client. */
app.post('/api/sessions/:id/telegram/poll', pollHandler);

/* -------------------------------------------------------------------------- */
/* Voice briefing                                                             */
/* -------------------------------------------------------------------------- */

const ttsHandler = route(async (req, res) => {
  const text = stringField(req, 'text') ?? '';
  const style = stringField(req, 'style') === 'singlish' ? 'singlish' : 'english';
  if (!text) return void badRequest(res, 'Body needs { text }.');
  const briefing = await synthesizeVoiceBriefing(text, style, apiKeyFrom(req));
  if (!briefing.audioBase64) {
    return res.json({
      ok: true,
      engine: briefing.engine,
      fallback: true,
      mimeType: briefing.mimeType,
      message:
        'Gemini Audio TTS unavailable — read this aloud with the Web Speech API instead.',
      text,
      style,
    });
  }
  res.type(briefing.mimeType || 'audio/wav').send(Buffer.from(briefing.audioBase64, 'base64'));
});

app.post('/api/tts', ttsHandler);
/** Alias kept for the bundled client. */
app.post('/api/voice/briefing', ttsHandler);

/* -------------------------------------------------------------------------- */
/* Evals + Telegram                                                           */
/* -------------------------------------------------------------------------- */

const evalHandler = route(async (_req, res) => {
  await store.init();
  res.json(await runSolverEvals());
});

app.get('/api/eval-summary', evalHandler);
/** Alias kept for the bundled client. */
app.get('/api/eval/summary', evalHandler);

app.get('/api/telegram/config', (_req, res) => {
  res.json(getTelegramConfig());
});

app.get('/api/telegram/sample-export', (_req, res) => {
  res
    .type('application/json')
    .setHeader(
      'Content-Disposition',
      'attachment; filename="jiosync-sample-telegram-export.json"',
    )
    .send(SAMPLE_TELEGRAM_JSON_EXPORT);
});

app.post(
  '/api/telegram/broadcast',
  route(async (req, res) => {
    /*
     * Broadcasting speaks as the bot into an arbitrary chat id, so it is the
     * most dangerous route in the app. Two independent gates, both required:
     *   1. an explicit { "confirm": true } in the JSON body — the human
     *      fair-play guard, so no stray click or crawler can fire it;
     *   2. a matching X-Telegram-Bot-Api-Secret-Token / X-Admin-Secret header
     *      whenever a bot token is configured (or a secret is configured).
     */
    if (!hasExplicitConfirm(req.body)) {
      return void badRequest(
        res,
        'Broadcast refused: send { "confirm": true } in the body to approve an outbound Telegram broadcast.',
      );
    }
    if (
      unauthorized(
        res,
        authorizeOutboundRequest(req.headers as Record<string, string | string[] | undefined>),
      )
    ) {
      return;
    }
    const text = stringField(req, 'text') ?? '';
    if (!text) return void badRequest(res, 'Body needs { text }.');
    const chatId =
      stringField(req, 'chatId') ??
      store.list().find((s) => s.telegramChatId)?.telegramChatId ??
      '';
    res.json(await sendTelegramMessage(chatId, text));
  }),
);

/** Live Telegram Bot webhook (secret enforced — see authorizeWebhookRequest). */
app.post(
  '/api/telegram/webhook',
  route(async (req, res) => {
    const preflight = authorizeWebhookRequest(
      req.headers as Record<string, string | string[] | undefined>,
    );
    if (!preflight.ok) {
      res.status(preflight.status).json({
        ok: false,
        status: preflight.status,
        handled: false,
        replies: [],
        simulated: false,
        message: preflight.message,
      });
      return;
    }
    const result = await handleTelegramWebhook(
      req.body,
      {
        findSessions(chatId: string) {
          return store.findByTelegramChatId(chatId);
        },
        async ingest(input) {
          const linked = store.findByTelegramChatId(input.chatId);
          if (linked.length === 0) return [];
          const message = toChatMessage(input);
          const updated: TripSession[] = [];
          for (const session of linked) {
            updated.push(
              await store.addMessage(session.id, message, {
                apiKey: resolveApiKey() ?? undefined,
              }),
            );
          }
          return updated;
        },
      },
      req.headers as Record<string, string | string[] | undefined>,
    );
    res.status(result.status).json(result);
  }),
);

/* -------------------------------------------------------------------------- */
/* Static bundle + error handling                                             */
/* -------------------------------------------------------------------------- */

if (existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { index: false, maxAge: '1h', dotfiles: 'ignore' }));
  // Express 5 uses path-to-regexp v8: named splat, never a bare '*'.
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return void next();
    res.sendFile('index.html', { root: DIST_DIR });
  });
} else {
  app.get('/{*splat}', (_req, res) => {
    res
      .status(200)
      .type('text/html')
      .send(
        `<!doctype html><meta charset="utf-8"><title>JioSync API</title>
<body style="font-family:ui-sans-serif,system-ui;padding:40px;line-height:1.6;max-width:720px">
<h1>JioSync API is running</h1>
<p>No client bundle found. Run <code>npm run build:client</code>, or use <code>npm run dev</code> for Vite on :5174.</p>
<ul>
  <li><a href="/healthz">/healthz</a></li>
  <li><a href="/api/health">/api/health</a></li>
  <li><a href="/api/sessions">/api/sessions</a></li>
  <li><a href="/api/eval-summary">/api/eval-summary</a></li>
  <li><a href="/api/telegram/config">/api/telegram/config</a></li>
  <li><a href="/api/telegram/sample-export">/api/telegram/sample-export</a></li>
</ul></body>`,
      );
  });
}

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Unknown API endpoint' });
});

app.use(
  (
    err: unknown,
    _req: Request,
    res: Response,
    _next: (value?: unknown) => void,
  ) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    const tooLarge = (err as { code?: string })?.code === 'LIMIT_FILE_SIZE';
    console.error('[jiosync] request failed:', message);
    res.status(tooLarge ? 413 : 500).json({
      error: tooLarge ? 'File too large (15 MB limit).' : message,
    });
  },
);

/* -------------------------------------------------------------------------- */
/* Boot                                                                       */
/* -------------------------------------------------------------------------- */

const PORT = Number(
  process.env.PORT || (process.env.NODE_ENV === 'production' ? 8080 : 8081),
);

async function main(): Promise<void> {
  await store.init();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[jiosync] API listening on http://0.0.0.0:${PORT}`);
    console.log(
      `[jiosync] gemini=${resolveApiKey() ? `configured (${GEMINI_MODEL_CHAIN[0]})` : 'local-fallback engine'} telegram=${process.env.TELEGRAM_BOT_TOKEN ? 'configured' : 'simulated'} sessions=${store.list().length}`,
    );
  });
}

void main().catch((error) => {
  console.error('[jiosync] failed to start:', error);
  process.exit(1);
});

export { app };