/* ==========================================================================
 * JioSync — Telegram Bot layer
 * ---------------------------------------------------------------------------
 * Real Bot API integration over `https://api.telegram.org/bot<token>/...`,
 * with a simulation mode so the whole loop (sendMessage, sendPoll, webhook
 * commands) can be demoed and inspected without a BotFather token.
 *
 * With TELEGRAM_BOT_TOKEN set:
 *   · createWebhook() registers the live webhook on boot
 *   · /jiosync /status /conflicts /poll /compromise reply inside the group
 *   · group messages are ingested into the linked TripSession
 * Without it: every call returns the exact payload it *would* have sent.
 * ========================================================================== */

import type {
  ChatMessage,
  CompromiseProposal,
  MessageMedia,
  SolvedConsensus,
  TripSession,
} from '../../shared/types.js';

import { generateCompromises, readinessLine } from './mediator.js';

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

/** Telegram Bot API root for the configured token. */
export function telegramApiRoot(): string {
  return `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN ?? ''}`;
}

/** Whether a real bot token is present. */
export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
}

/** The shared secret Telegram echoes back in `X-Telegram-Bot-Api-Secret-Token`. */
export function telegramWebhookSecret(): string {
  return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? '';
}

/* -------------------------------------------------------------------------- */
/* Request authorisation                                                       */
/* -------------------------------------------------------------------------- */

/** Length-independent compare, so a wrong secret is not timed byte by byte. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function headerOf(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const raw = headers[name.toLowerCase()];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Outcome of an auth check, ready to become an HTTP status. */
export interface AuthResult {
  ok: boolean;
  status: number;
  message: string;
}

const OK_AUTH: AuthResult = { ok: true, status: 200, message: 'authorised' };

/**
 * Authorise an inbound Telegram webhook update.
 *
 * Rules, in order:
 *  · `TELEGRAM_WEBHOOK_SECRET` set  -> the `X-Telegram-Bot-Api-Secret-Token`
 *    header MUST be present (401 when missing) and MUST match (403 when wrong).
 *    Enforced in simulation mode too: a configured secret is never optional.
 *  · no secret but a live `TELEGRAM_BOT_TOKEN` -> refuse (503-class config
 *    error reported as 403). A production bot must never accept unauthenticated
 *    updates that mutate sessions.
 *  · no secret and no token -> keyless demo mode, open.
 */
export function authorizeWebhookRequest(
  headers: Record<string, string | string[] | undefined> = {},
): AuthResult {
  const expected = telegramWebhookSecret();
  const provided = headerOf(headers, 'x-telegram-bot-api-secret-token');
  if (expected) {
    if (!provided) {
      return {
        ok: false,
        status: 401,
        message: 'Missing X-Telegram-Bot-Api-Secret-Token header.',
      };
    }
    if (!safeEqual(provided, expected)) {
      return { ok: false, status: 403, message: 'Webhook secret token missing or wrong.' };
    }
    return OK_AUTH;
  }
  if (telegramConfigured()) {
    return {
      ok: false,
      status: 403,
      message:
        'TELEGRAM_WEBHOOK_SECRET is not configured. Set it before registering a live bot webhook — unauthenticated updates would let anyone rewrite your sessions.',
    };
  }
  return OK_AUTH;
}

/** `confirm: true` in the JSON body — the human-approval fair-play guard. */
export function hasExplicitConfirm(body: unknown): boolean {
  return Boolean(
    body && typeof body === 'object' && (body as Record<string, unknown>).confirm === true,
  );
}

/**
 * Authorise an operator-triggered *outbound* bot action (broadcast, poll push).
 *
 * A live bot token means this endpoint can make the bot speak into real
 * Telegram groups, so it needs BOTH:
 *  · the `X-Telegram-Bot-Api-Secret-Token` / `X-Admin-Secret` header matching
 *    `TELEGRAM_WEBHOOK_SECRET` (401 missing, 403 wrong, 403 unconfigured), and
 *  · an explicit `confirm: true` in the JSON body (enforced by the caller via
 *    {@link hasExplicitConfirm}).
 * Keyless simulation mode cannot send anything real, so only the secret check
 * applies when a secret happens to be configured.
 */
export function authorizeOutboundRequest(
  headers: Record<string, string | string[] | undefined> = {},
): AuthResult {
  const expected = telegramWebhookSecret();
  const provided =
    headerOf(headers, 'x-telegram-bot-api-secret-token') ??
    headerOf(headers, 'x-admin-secret');
  if (!telegramConfigured() && !expected) return OK_AUTH;
  if (!expected) {
    return {
      ok: false,
      status: 403,
      message:
        'TELEGRAM_WEBHOOK_SECRET must be set before an outbound bot send can be authorised.',
    };
  }
  if (!provided) {
    return {
      ok: false,
      status: 401,
      message:
        'Send X-Telegram-Bot-Api-Secret-Token (or X-Admin-Secret) matching TELEGRAM_WEBHOOK_SECRET.',
    };
  }
  if (!safeEqual(provided, expected)) {
    return { ok: false, status: 403, message: 'Admin secret token missing or wrong.' };
  }
  return OK_AUTH;
}

/** Did a request carry a matching secret? Used by the config/debug endpoints. */
export function webhookSecretConfigured(): boolean {
  return telegramWebhookSecret().length > 0;
}

/** Shape returned by `GET /api/telegram/config`. */
export interface TelegramConfig {
  configured: boolean;
  /** Whether the shared webhook/admin secret is configured. */
  secretConfigured: boolean;
  webhookPath: string;
  supportedCommands: string[];
  setupInstructions: string[];
}

/** Public bot configuration + BotFather checklist. */
export function getTelegramConfig(): TelegramConfig {
  return {
    configured: telegramConfigured(),
    secretConfigured: webhookSecretConfigured(),
    webhookPath: '/api/telegram/webhook',
    supportedCommands: [
      '/jiosync',
      '/status',
      '/conflicts',
      '/poll',
      '/compromise',
    ],
    setupInstructions: [
      '1. Message @BotFather in Telegram and send /newbot (or /mybots → your bot → Bot Settings).',
      '2. Copy the HTTP API token into TELEGRAM_BOT_TOKEN in your environment (Cloud Run: add it to the service, never to git).',
      '3. Set TELEGRAM_WEBHOOK_SECRET to a long random string — REQUIRED once a bot token exists. Webhook updates without a matching X-Telegram-Bot-Api-Secret-Token header get 401/403, and outbound sends (broadcast / poll push) are refused too.',
      `4. Register the endpoint (Telegram echoes the secret back as a header):`,
      `     curl "https://api.telegram.org/bot\$TOKEN/setWebhook?url=https://<your-cloud-run-url>/api/telegram/webhook&secret_token=\$TELEGRAM_WEBHOOK_SECRET"`,
      '5. Add the bot to your trip supergroup (make it admin if group privacy is ON, otherwise it only sees commands).',
      '6. Link the group to a session: POST /api/sessions/import-telegram with { "telegramChatId": "-100xxxxxxxx" }, or send /jiosync <session-id> in the group.',
      '7. Talk to the group as normal — JioSync ingests every message, re-solves consensus, and answers /status, /conflicts, /poll and /compromise.',
      '8. Operator pushes (POST /api/telegram/broadcast) need BOTH the secret header and { "confirm": true } in the body.',
      '9. No token yet? Everything above runs in simulation mode: the UI shows the exact sendPoll payload Telegram would receive.',
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* Outbound calls                                                             */
/* -------------------------------------------------------------------------- */

/** Result of an outbound Bot API call (real or simulated). */
export interface TelegramSendResult {
  ok: boolean;
  /** True when no bot token is configured and the payload was only previewed. */
  simulated: boolean;
  /** The exact JSON payload (or Telegram's response) for the demo. */
  payload?: unknown;
  /** Human-readable one-liner shown in the UI. */
  message: string;
  resultId?: string;
}

async function callTelegramApi(
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; payload: unknown; error?: string }> {
  const url = `${telegramApiRoot()}/${method}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: unknown;
    description?: string;
  };
  return {
    ok: Boolean(payload.ok) && response.ok,
    payload: payload.result ?? payload,
    error: payload.description,
  };
}

/** Send a plain message to a Telegram chat (real call, or preview). */
export async function sendTelegramMessage(
  chatId: string,
  text: string,
): Promise<TelegramSendResult> {
  const payload = { chat_id: chatId, text, disable_web_page_preview: true };
  if (!telegramConfigured()) {
    return {
      ok: true,
      simulated: true,
      payload,
      message: `Simulated sendMessage → ${chatId}`,
    };
  }
  try {
    const result = await callTelegramApi('sendMessage', payload);
    return {
      ok: result.ok,
      simulated: false,
      payload: result.payload,
      message: result.ok
        ? `Telegram sendMessage → ${chatId}`
        : `Telegram rejected sendMessage: ${result.error ?? 'unknown error'}`,
      resultId:
        typeof (result.payload as { message_id?: number })?.message_id === 'number'
          ? String((result.payload as { message_id: number }).message_id)
          : undefined,
    };
  } catch (error) {
    return {
      ok: false,
      simulated: false,
      payload,
      message: `Telegram sendMessage failed: ${error instanceof Error ? error.message : error}`,
    };
  }
}

/** Send a native Telegram poll (2–10 options) to a chat. */
export async function sendTelegramPoll(
  chatId: string,
  question: string,
  options: string[],
): Promise<TelegramSendResult> {
  const cleaned = options
    .map((option) => option.trim())
    .filter(Boolean)
    .slice(0, 10)
    .map((option) => option.slice(0, 100));
  // Regular poll (not a quiz): one vote per person, results visible.
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    question: question.slice(0, 300),
    options: cleaned,
    is_anonymous: false,
    allows_revoting: false,
  };

  if (!telegramConfigured()) {
    return {
      ok: true,
      simulated: true,
      payload,
      message: `Simulated sendPoll → ${chatId} with ${cleaned.length} options`,
    };
  }
  try {
    const result = await callTelegramApi('sendPoll', payload);
    return {
      ok: result.ok,
      simulated: false,
      payload: result.payload,
      message: result.ok
        ? `Telegram sendPoll → ${chatId}`
        : `Telegram rejected sendPoll: ${result.error ?? 'unknown error'}`,
    };
  } catch (error) {
    return {
      ok: false,
      simulated: false,
      payload,
      message: `Telegram sendPoll failed: ${error instanceof Error ? error.message : error}`,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Webhook                                                                    */
/* -------------------------------------------------------------------------- */

/** A group message extracted from a Telegram update and ready to ingest. */
export interface IngestedTelegramMessage {
  chatId: string;
  sender: string;
  text: string;
  timestamp: string;
  messageId?: string;
  media?: MessageMedia;
}

/** Callbacks the server provides so this module stays free of storage. */
export interface TelegramWebhookHandlers {
  /** Sessions linked to a Telegram chat id. */
  findSessions(chatId: string): TripSession[];
  /** Fold a new group message into the linked sessions. */
  ingest(message: IngestedTelegramMessage): Promise<TripSession[]>;
  /** Optional override for command handling; return null to use the default. */
  onCommand?: (
    session: TripSession,
    command: string,
    args: string[],
  ) => Promise<string | null> | string | null;
}

/** Result of handling one webhook update. */
export interface TelegramWebhookResult {
  ok: boolean;
  status: number;
  /** Commands and ingests that were actioned. */
  handled: boolean;
  command?: string;
  sessionId?: string;
  replies: TelegramSendResult[];
  /** Replies that were only previewed because no bot token is set. */
  simulated: boolean;
  message?: string;
}

function pickText(message: Record<string, unknown>): string {
  const text = message.text ?? message.caption ?? message.voice_transcript;
  return typeof text === 'string' ? text : '';
}

function senderOf(update: Record<string, unknown>): { chatId: string; sender: string } | null {
  for (const key of ['message', 'edited_message', 'channel_post']) {
    const raw = update[key];
    if (!raw || typeof raw !== 'object') continue;
    const message = raw as Record<string, unknown>;
    const chat = message.chat as Record<string, unknown> | undefined;
    const chatId = chat?.id;
    if (chatId === undefined) continue;
    const from = message.from as Record<string, unknown> | undefined;
    const sender =
      (typeof from?.first_name === 'string' ? (from.first_name as string) : '') ||
      (typeof from?.username === 'string' ? (from.username as string) : '') ||
      (typeof chat?.title === 'string' ? (chat.title as string) : '') ||
      'Teammate';
    return { chatId: String(chatId), sender };
  }
  return null;
}

function timestampOf(update: Record<string, unknown>): string {
  for (const key of ['message', 'edited_message', 'channel_post']) {
    const raw = update[key];
    if (raw && typeof raw === 'object') {
      const date = (raw as Record<string, unknown>).date;
      if (typeof date === 'number') {
        return new Date(date * 1000).toISOString();
      }
    }
  }
  return new Date().toISOString();
}

function mediaOf(update: Record<string, unknown>): MessageMedia | undefined {
  for (const key of ['message', 'edited_message']) {
    const raw = update[key];
    if (!raw || typeof raw !== 'object') continue;
    const message = raw as Record<string, unknown>;
    if (message.voice && typeof message.voice === 'object') {
      return {
        kind: 'audio',
        mimeType:
          typeof (message.voice as Record<string, unknown>).mime_type === 'string'
            ? ((message.voice as Record<string, unknown>).mime_type as string)
            : 'audio/ogg',
        filename: 'telegram-voice-note.ogg',
      };
    }
    const photos = message.photo;
    if (Array.isArray(photos) && photos.length > 0) {
      const largest = photos[photos.length - 1] as Record<string, unknown>;
      return {
        kind: 'image',
        mimeType: 'image/jpeg',
        filename: typeof largest.file_name === 'string' ? (largest.file_name as string) : 'telegram-photo.jpg',
        caption: pickText(message) || undefined,
      };
    }
  }
  return undefined;
}

/** Default /command behaviour, shared by the webhook and the REST layer. */
export async function defaultCommandReply(
  session: TripSession,
  command: string,
  args: string[],
): Promise<string> {
  const solved: SolvedConsensus = session.solved;
  switch (command) {
    case '/jiosync': {
      const target = args[0];
      return [
        `\ud83e\udd1d JioSync is watching *${session.name}*`,
        `${session.messages.length} messages indexed · ${session.extracted.participants.length} people · engine ${session.extracted.engine}`,
        target ? `Linked to session ${target}.` : 'Send /status, /conflicts, /poll or /compromise.',
      ].join('\n');
    }
    case '/status': {
      const best = solved.bestWindow;
      return [
        `\ud83d\udcca ${session.name}`,
        readinessLine(solved),
        best
          ? `Best window: ${best.label} — ${best.attendanceCount}/${best.totalParticipants} people in.`
          : 'No date window works for everybody yet.',
        `Top destination: ${solved.topDestination ?? 'still split'}.`,
        ...(solved.summaryBullets ?? []).slice(0, 3).map((line) => `\u2022 ${line}`),
      ].join('\n');
    }
    case '/conflicts': {
      if (solved.conflicts.length === 0) {
        return `\u2705 No conflicts left in ${session.name}. Go book something.`;
      }
      return [
        `\u26a0\ufe0f ${solved.conflicts.length} open conflict(s) in ${session.name}:`,
        ...solved.conflicts.slice(0, 6).map(
          (conflict) =>
            `\u2022 [${conflict.severity}] ${conflict.title} — ${conflict.summary} (${conflict.affectedParticipants.join(', ') || 'group'})`,
        ),
        'Send /compromise for proposed fixes, /poll to vote.',
      ].join('\n');
    }
    case '/poll': {
      const proposals: CompromiseProposal[] =
        session.compromises.length > 0
          ? session.compromises
          : await generateCompromises(session.extracted, solved, session.messages);
      const first = proposals[0];
      if (!first) return 'Nothing to poll yet — the chat is too short for me to read constraints.';
      return [
        `\ud83d\uddf3 Poll ready:`,
        first.telegramPollDraft,
        ...first.telegramPollOptions.map((option, index) => `${index + 1}. ${option}`),
      ].join('\n');
    }
    case '/compromise': {
      const proposals: CompromiseProposal[] =
        session.compromises.length > 0
          ? session.compromises
          : await generateCompromises(session.extracted, solved, session.messages);
      return [
        `\ud83e\udde9 ${proposals.length} compromise option(s) for ${session.name}:`,
        ...proposals.map(
          (proposal, index) =>
            `${index + 1}. ${proposal.title} — about $${Math.round(proposal.estCostSgd)} pax. ${proposal.rationale}`,
        ),
        ...proposals[0]?.sources.slice(0, 2).map((source) => `\ud83d\udd17 ${source.title}: ${source.url}`) ?? [],
        'Send /poll to put the first option to a vote.',
      ].join('\n');
    }
    default:
      return `Unknown command. Try: /jiosync, /status, /conflicts, /poll, /compromise`;
  }
}

/**
 * Handle one Telegram webhook update: verify the secret, ingest group chatter
 * into the linked session, and answer commands inside the group.
 *
 * `headers` is passed in (not read from the update) because Telegram puts the
 * secret in `X-Telegram-Bot-Api-Secret-Token`.
 */
export async function handleTelegramWebhook(
  update: unknown,
  handlers: TelegramWebhookHandlers,
  headers: Record<string, string | string[] | undefined> = {},
): Promise<TelegramWebhookResult> {
  const auth = authorizeWebhookRequest(headers);
  if (!auth.ok) {
    return {
      ok: false,
      status: auth.status,
      handled: false,
      replies: [],
      simulated: false,
      message: auth.message,
    };
  }

  const payload = (update ?? {}) as Record<string, unknown>;
  const target = senderOf(payload);
  if (!target) {
    return {
      ok: true,
      status: 200,
      handled: false,
      replies: [],
      simulated: !telegramConfigured(),
      message: 'Update contained no message — ignored.',
    };
  }

  const { chatId } = target;
  const rawMessage = (
    (payload.message as Record<string, unknown>) ??
    (payload.edited_message as Record<string, unknown>) ??
    (payload.channel_post as Record<string, unknown>) ??
    {}
  );
  const text = pickText(rawMessage).trim();
  const timestamp = timestampOf(payload);
  const replies: TelegramSendResult[] = [];

  const sessions = handlers.findSessions(chatId);

  /* ---- commands ---------------------------------------------------------- */
  if (text.startsWith('/')) {
    const [head, ...argList] = text.split(/\s+/);
    const command = head.split('@')[0].toLowerCase();
    const supported = getTelegramConfig().supportedCommands;
    if (!supported.includes(command)) {
      replies.push(
        await sendTelegramMessage(
          chatId,
          `Unknown command. I understand: ${supported.join(', ')}`,
        ),
      );
      return {
        ok: true,
        status: 200,
        handled: true,
        command,
        replies,
        simulated: replies.some((r) => r.simulated),
      };
    }

    // /jiosync <session-id> links this group to a session.
    if (command === '/jiosync' && argList[0]) {
      const linked = handlers.findSessions(argList[0]);
      if (linked.length === 0) {
        replies.push(
          await sendTelegramMessage(
            chatId,
            `No session called "${argList[0]}". Check GET /api/sessions for the ids.`,
          ),
        );
      }
    }

    const active = sessions.length > 0 ? sessions[0] : handlers.findSessions('')[0];
    if (!active) {
      replies.push(
        await sendTelegramMessage(
          chatId,
          [
            'This group is not linked to a JioSync session yet.',
            '1. Import the chat export in the JioSync UI.',
            '2. Then send: /jiosync <session-id>',
          ].join('\n'),
        ),
      );
      return {
        ok: true,
        status: 200,
        handled: true,
        command,
        replies,
        simulated: replies.some((r) => r.simulated),
      };
    }

    let reply: string | null = null;
    if (handlers.onCommand) reply = await handlers.onCommand(active, command, argList);
    if (reply === null || reply === undefined) reply = await defaultCommandReply(active, command, argList);

    if (command === '/poll') {
      const proposals: CompromiseProposal[] =
        active.compromises.length > 0
          ? active.compromises
          : await generateCompromises(active.extracted, active.solved, active.messages);
      const first = proposals[0];
      if (first) {
        replies.push(
          await sendTelegramPoll(
            chatId,
            first.telegramPollDraft,
            first.telegramPollOptions,
          ),
        );
      }
    }

    replies.push(await sendTelegramMessage(chatId, reply));
    return {
      ok: true,
      status: 200,
      handled: true,
      command,
      sessionId: active.id,
      replies,
      simulated: replies.some((r) => r.simulated),
    };
  }

  /* ---- ordinary group chatter ------------------------------------------- */
  if (!text && !mediaOf(payload)) {
    return {
      ok: true,
      status: 200,
      handled: false,
      replies: [],
      simulated: false,
      message: 'Sticker/reaction update — nothing to extract.',
    };
  }

  const ingested = await handlers.ingest({
    chatId,
    sender: target.sender,
    text:
      text ||
      (mediaOf(payload)?.kind === 'audio' ? '\ud83c\udf99 Voice message' : '\ud83d\udcf7 Photo'),
    timestamp,
    messageId:
      typeof rawMessage.message_id === 'number' ? `tg-${rawMessage.message_id}` : undefined,
    media: mediaOf(payload),
  });

  return {
    ok: true,
    status: 200,
    handled: true,
    sessionId: ingested[0]?.id,
    replies,
    simulated: false,
    message: ingested.length
      ? `Ingested into ${ingested.length} session(s); readiness now ${Math.round(ingested[0].solved.readinessScore)}.`
      : 'No session linked to this chat yet.',
  };
}

/** Helper used by the REST layer to render a chat message for the UI stream. */
export function toChatMessage(
  input: IngestedTelegramMessage,
  isAgent = false,
): ChatMessage {
  const message: ChatMessage = {
    id: input.messageId ?? `tg-${Math.random().toString(36).slice(2, 10)}`,
    sender: input.sender,
    timestamp: input.timestamp,
    text: input.text,
  };
  if (input.media) message.media = input.media;
  if (isAgent) message.isAgent = true;
  return message;
}