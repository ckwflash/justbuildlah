/* ==========================================================================
 * JioSync — frontend API client
 * ---------------------------------------------------------------------------
 * Typed wrapper over the Express REST API. Every function returns parsed
 * JSON and throws an `ApiError` with the server's message on failure.
 *
 * Auth: an optional BYOK Gemini key lives in localStorage under
 * 'jiosync.geminiKey' and is forwarded as the X-Gemini-Api-Key header so a
 * demo operator can bring their own quota without redeploying the server.
 * ========================================================================== */

import type {
  CompromiseProposal,
  EvalSummary,
  TripSession,
} from '@shared/types';

/* -------------------------------------------------------------------------- */
/* Types local to the API surface                                             */
/* -------------------------------------------------------------------------- */

export interface SessionSummary {
  id: string;
  name: string;
  description: string;
  messageCount: number;
  readinessScore: number;
  conflictCount: number;
  telegramChatId?: string;
  updatedAt: string;
}

export interface HealthInfo {
  ok: boolean;
  geminiConfigured: boolean;
  telegramConfigured: boolean;
  defaultModel: string;
}

export interface TelegramConfigInfo {
  configured: boolean;
  webhookPath: string;
  supportedCommands: string[];
  setupInstructions: string[];
}

export interface ImportTelegramPayload {
  name: string;
  rawText: string;
  telegramChatId?: string;
}

export interface SendChatPayload {
  sender: string;
  text: string;
  file?: File;
  mediaKind?: 'audio' | 'image';
}

export interface SendPollPayload {
  question: string;
  options: string[];
  chatId?: string;
  injectIntoChat?: boolean;
}

export interface SendPollResult {
  ok: boolean;
  simulated: boolean;
  message: string;
  session: TripSession;
}

export interface GenerateCompromisesResult {
  compromises: CompromiseProposal[];
  session: TripSession;
}

export interface VoiceBriefingResult {
  /** Audio payload when the server produced speech; absent on fallback. */
  blob?: Blob;
  /** True when TTS was unavailable and the caller should show text. */
  fallback: boolean;
}

/** localStorage key for the BYOK Gemini API key. */
export const GEMINI_KEY_STORAGE_KEY = 'jiosync.geminiKey';

/** Error thrown for any non-2xx API response. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/* -------------------------------------------------------------------------- */
/* Plumbing                                                                   */
/* -------------------------------------------------------------------------- */

const BASE = '';

/** Read the operator's BYOK Gemini key, if one was saved. */
export function getStoredGeminiKey(): string | null {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Save or clear the BYOK Gemini key. */
export function setStoredGeminiKey(key: string | null): void {
  try {
    if (key && key.trim()) {
      localStorage.setItem(GEMINI_KEY_STORAGE_KEY, key.trim());
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
    }
  } catch {
    /* private browsing / storage disabled — key simply won't persist */
  }
}

function authHeaders(): Record<string, string> {
  const key = getStoredGeminiKey();
  return key ? { 'X-Gemini-Api-Key': key } : {};
}

/** Fetch JSON and surface server error messages as ApiError. */
async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        ...(init?.body && !(init.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...authHeaders(),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'Network error — is the server running?');
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      if (body?.error) message = body.error;
      else if (body?.message) message = body.message;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

/* -------------------------------------------------------------------------- */
/* Endpoints                                                                  */
/* -------------------------------------------------------------------------- */

/** Liveness + configuration probe. */
export async function getHealth(): Promise<HealthInfo> {
  return requestJson<HealthInfo>('/api/health');
}

/** All saved trip sessions, newest-first. */
export async function listSessions(): Promise<SessionSummary[]> {
  return requestJson<SessionSummary[]>('/api/sessions');
}

/** Full session: raw messages + extracted state + solved consensus. */
export async function getSession(id: string): Promise<TripSession> {
  return requestJson<TripSession>(`/api/sessions/${encodeURIComponent(id)}`);
}

/** Parse & solve a pasted / uploaded Telegram chat export. */
export async function importTelegramChat(
  payload: ImportTelegramPayload,
): Promise<TripSession> {
  return requestJson<TripSession>('/api/sessions/import', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * Post a new message into a live session. When a file is attached the body
 * is multipart (Gemini audio / vision pipeline); otherwise plain JSON.
 */
export async function sendChatMessage(
  sessionId: string,
  payload: SendChatPayload,
): Promise<TripSession> {
  const url = `/api/sessions/${encodeURIComponent(sessionId)}/messages`;
  if (payload.file) {
    const form = new FormData();
    form.set('sender', payload.sender);
    form.set('text', payload.text);
    form.set('file', payload.file);
    if (payload.mediaKind) form.set('mediaKind', payload.mediaKind);
    return requestJson<TripSession>(url, { method: 'POST', body: form });
  }
  return requestJson<TripSession>(url, {
    method: 'POST',
    body: JSON.stringify({
      sender: payload.sender,
      text: payload.text,
      mediaKind: payload.mediaKind,
    }),
  });
}

/** Re-run extraction + solving over the current message list. */
export async function reanalyzeSession(sessionId: string): Promise<TripSession> {
  return requestJson<TripSession>(
    `/api/sessions/${encodeURIComponent(sessionId)}/reanalyze`,
    { method: 'POST' },
  );
}

/** Ask Gemini to draft grounded compromise proposals for open conflicts. */
export async function generateCompromises(
  sessionId: string,
): Promise<GenerateCompromisesResult> {
  return requestJson<GenerateCompromisesResult>(
    `/api/sessions/${encodeURIComponent(sessionId)}/compromises`,
    { method: 'POST' },
  );
}

/** Fire (or simulate) a native Telegram poll for one proposal. */
export async function sendTelegramPoll(
  sessionId: string,
  payload: SendPollPayload,
): Promise<SendPollResult> {
  return requestJson<SendPollResult>(
    `/api/sessions/${encodeURIComponent(sessionId)}/telegram/poll`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

/**
 * Request a spoken briefing. Returns an audio Blob when the server has TTS
 * wired up, or `{ fallback: true }` so the UI can show the text instead.
 */
export async function fetchVoiceBriefing(
  text: string,
  style: 'english' | 'singlish',
): Promise<VoiceBriefingResult> {
  try {
    const res = await fetch(`${BASE}/api/voice/briefing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ text, style }),
    });
    if (!res.ok) return { fallback: true };
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.startsWith('audio/')) {
      return { blob: await res.blob(), fallback: false };
    }
    return { fallback: true };
  } catch {
    return { fallback: true };
  }
}

/** Aggregate result of the deterministic solver eval suite. */
export async function getEvalSummary(): Promise<EvalSummary> {
  return requestJson<EvalSummary>('/api/eval/summary');
}

/** Live Telegram Bot webhook configuration + BotFather setup guide. */
export async function getTelegramConfig(): Promise<TelegramConfigInfo> {
  return requestJson<TelegramConfigInfo>('/api/telegram/config');
}

/** URL of the bundled sample Telegram Desktop result.json export. */
export function downloadSampleTelegramJson(): string {
  return '/api/telegram/sample-export';
}