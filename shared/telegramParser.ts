/* ==========================================================================
 * JioSync — Telegram export parser (deterministic, zero dependencies)
 * --------------------------------------------------------------------------
 * Accepts two shapes of raw chat material:
 *
 *  1. Telegram Desktop JSON export (`result.json`):
 *     { name, id, messages: [{ id, type, date, from, text, media_type, file }] }
 *     where `text` may be a plain string OR an array of `string | { type, text }`
 *     entity parts. Service messages are skipped. Voice notes / audio files
 *     become `media: { kind: 'audio' }`, photos become `media: { kind: 'image' }`.
 *
 *  2. Plain-text copy-paste logs, e.g.:
 *       Marcus Tan, [12/04/2026 21:14]
 *       hello everyone
 *       [2026-04-13 09:02] Aina: penang or bali?
 *       Wei Ling: me too
 *
 * Output messages get deterministic ids (`msg-1`, `msg-2`, ...) and clean ISO
 * timestamps where possible, otherwise the original stamp string is preserved.
 * ========================================================================== */

import type { ChatMessage, MessageMedia } from './types';

export interface ParsedTelegramExport {
  chatName?: string;
  messages: ChatMessage[];
}

/** Text entity part as it appears inside a Telegram JSON export. */
interface TextEntity {
  type?: string;
  text?: string;
}

/* -------------------------------------------------------------------------- */
/* helpers                                                                    */
/* -------------------------------------------------------------------------- */

/** Flatten Telegram Desktop `text` field (string or entity array) to a string. */
function flattenText(text: unknown): string {
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) {
    return text
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as TextEntity).text === 'string') {
          return (part as TextEntity).text as string;
        }
        return '';
      })
      .join('');
  }
  return '';
}

/** Best-effort normalisation to "YYYY-MM-DDTHH:MM:SS" (+offset if present). */
function normalizeTimestamp(raw: string): string {
  const trimmed = raw.trim();
  // Already ISO-ish: keep as-is when it round-trips through Date.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed)) {
    const iso = trimmed.replace(' ', 'T');
    const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(iso) ? `${iso}:00` : iso;
    return withSeconds;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${parsed.getUTCFullYear()}-${pad(parsed.getUTCMonth() + 1)}-${pad(parsed.getUTCDate())}T${pad(
      parsed.getUTCHours(),
    )}:${pad(parsed.getUTCMinutes())}:${pad(parsed.getUTCSeconds())}Z`;
  }
  return trimmed; // preserve the original stamp when nothing parses
}

/** "12/04/2026 21:14" (DD/MM/YYYY) -> "2026-04-12T21:14:00"; passthrough otherwise. */
function normalizePasteStamp(raw: string): string {
  const trimmed = raw.trim();
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (dmy) {
    const [, d, m, y, hh, mm, ss] = dmy;
    const pad = (n: string): string => n.padStart(2, '0');
    return `${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:${pad(ss ?? '00')}`;
  }
  return normalizeTimestamp(trimmed);
}

function guessAudioMime(file?: string): string {
  const lower = (file ?? '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a') || lower.endsWith('.aac')) return 'audio/mp4';
  if (lower.endsWith('.opus')) return 'audio/opus';
  return 'audio/ogg'; // Telegram voice notes default to OGG/Opus
}

function guessImageMime(file?: string): string {
  const lower = (file ?? '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

/* -------------------------------------------------------------------------- */
/* 1. Telegram Desktop JSON export                                            */
/* -------------------------------------------------------------------------- */

interface RawJsonMessage {
  id?: number;
  type?: string;
  date?: string;
  from?: string;
  text?: unknown;
  media_type?: string;
  photo?: string;
  file?: string;
  [key: string]: unknown;
}

function parseJsonExport(parsed: Record<string, unknown>): ParsedTelegramExport {
  const result: ParsedTelegramExport = { messages: [] };
  if (typeof parsed.name === 'string' && parsed.name.trim().length > 0) {
    result.chatName = parsed.name.trim();
  }
  const rawMessages = Array.isArray(parsed.messages) ? (parsed.messages as RawJsonMessage[]) : [];
  let counter = 0;
  for (const raw of rawMessages) {
    // Skip service/system lines ("X joined the group", pinned messages, ...).
    if (raw.type === 'service') continue;
    const text = flattenText(raw.text);
    const mediaType = typeof raw.media_type === 'string' ? raw.media_type : undefined;
    let media: MessageMedia | undefined;
    if (mediaType === 'voice_message' || mediaType === 'audio_file') {
      media = { kind: 'audio', mimeType: guessAudioMime(raw.file), filename: raw.file };
    } else if (mediaType === 'photo' || (raw.photo && typeof raw.photo === 'string')) {
      media = { kind: 'image', mimeType: guessImageMime(raw.file), filename: raw.file };
    }
    // Nothing to show (no text, no attachment) -> skip cleanly.
    if (!media && text.trim().length === 0) continue;
    counter += 1;
    const message: ChatMessage = {
      id: `msg-${counter}`,
      sender: typeof raw.from === 'string' && raw.from.trim().length > 0 ? raw.from.trim() : 'Unknown',
      timestamp: typeof raw.date === 'string' && raw.date.length > 0 ? normalizeTimestamp(raw.date) : '',
      text: text.trim(),
    };
    if (media) message.media = media;
    result.messages.push(message);
  }
  return result;
}

/* -------------------------------------------------------------------------- */
/* 2. Plain-text copy-paste logs                                              */
/* -------------------------------------------------------------------------- */

/** `Marcus Tan, [12/04/2026 21:14] hello` (Telegram Desktop paste, optional text). */
const RE_PASTE_COMMA = /^([^,\[\]]{1,60}),\s*\[([^\]]{8,32})\]\s*(.*)$/;
/** `[2026-04-13 09:02] Aina: penang or bali?` (stamped paste, name + colon). */
const RE_STAMPED_COLON = /^\[([^\]]{8,32})\]\s*([^:\[\]]{1,60}):\s*(.*)$/;
/** `Marcus: hello` (bare name + colon, no stamp). */
const RE_BARE_COLON = /^([^:\[\]]{1,60}):\s+(.*)$/;

function parsePlainText(raw: string): ParsedTelegramExport {
  const result: ParsedTelegramExport = { messages: [] };
  const lines = raw.split(/\r?\n/);
  let counter = 0;
  let current: ChatMessage | null = null;

  const flush = (): void => {
    if (current && current.text.trim().length > 0) {
      counter += 1;
      current.id = `msg-${counter}`;
      result.messages.push(current);
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0) continue; // skip empty lines cleanly

    let header: { sender: string; stamp: string; text: string } | null = null;

    const stamped = RE_STAMPED_COLON.exec(line);
    if (stamped) {
      header = { sender: stamped[2].trim(), stamp: stamped[1], text: stamped[3].trim() };
    } else {
      const comma = RE_PASTE_COMMA.exec(line);
      if (comma) {
        header = { sender: comma[1].trim(), stamp: comma[2], text: comma[3].trim() };
      } else {
        const bare = RE_BARE_COLON.exec(line);
        // Ignore time-ish false positives like "12:30 somewhere" as senders.
        if (bare && !/^\d{1,2}:\d{2}$/.test(bare[1].trim())) {
          header = { sender: bare[1].trim(), stamp: '', text: bare[2].trim() };
        }
      }
    }

    if (header) {
      flush();
      current = {
        id: 'msg-0', // reassigned in flush() with deterministic numbering
        sender: header.sender.length > 0 ? header.sender : 'Unknown',
        timestamp: header.stamp.length > 0 ? normalizePasteStamp(header.stamp) : '',
        text: header.text,
      };
    } else if (current) {
      // Continuation of the previous message (multi-line paste).
      current.text = current.text.length > 0 ? `${current.text}\n${line}` : line;
    }
    // Lines before any header are dropped (e.g. "Saved messages" banners).
  }
  flush();
  return result;
}

/* -------------------------------------------------------------------------- */
/* public API                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Parse a Telegram export — JSON (`result.json`) or plain-text paste — into
 * deterministic `ChatMessage[]`. Never throws on malformed input: a failed
 * JSON parse falls back to plain-text handling.
 */
export function parseTelegramExport(raw: string): ParsedTelegramExport {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { messages: [] };
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parseJsonExport(parsed as Record<string, unknown>);
      }
    } catch {
      // Not valid JSON after all — fall through to the plain-text parser.
    }
  }
  return parsePlainText(trimmed);
}