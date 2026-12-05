/* ==========================================================================
 * JioSync — stage 1: chat -> structured constraints
 * ---------------------------------------------------------------------------
 * Two engines behind one function signature:
 *
 *  1. Gemini (`extractTripState` with an API key) — Gemini 4 reads the whole
 *     chat and returns strict JSON: participants, date constraints (with
 *     supersession), SGD budgets (hard vs soft, flight-inclusive), dietary
 *     rules, pace, destination economics, overrides and open questions. Every
 *     claim is grounded with a citation to an exact message id + verbatim
 *     quote. The response is validated and sanitised before it is returned so
 *     a hallucinated messageId can never reach the UI.
 *
 *  2. Local Extraction Engine (no API key, or any Gemini failure) — a
 *     deterministic parser that understands Singlish planning chat:
 *     "Apr 17-20", "17-20 Apr", "can't do", "actually I can do", "$650 max",
 *     "budget 1800 sgd", "halal", "vegan", "no shellfish", "chill vs packed".
 *     It produces the same ExtractedTripState shape with real verbatim
 *     citations, so demos and live message injection always work.
 * ========================================================================== */

import { GoogleGenAI, type ThinkingConfig } from '@google/genai';

import type {
  BudgetConstraint,
  ChatMessage,
  Citation,
  DateAvailabilityStatus,
  DateConstraint,
  DietaryConstraint,
  DestinationOption,
  ExtractedTripState,
  ISODate,
  OverrideRecord,
  PacePreference,
  ParticipantProfile,
} from '../../shared/types.js';

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Model preference order.
 *
 * Gemini 4 Hydrogen first, then Neon, then Flash Lite. The retired
 * `gemini-2.5-flash` tier is deliberately gone: Google shut it down on
 * 1 Dec 2026 and any leftover reference now only buys a routing hop, so the
 * last-resort entry is the Flash Lite successor it forwards to.
 */
export const GEMINI_MODEL_CHAIN: string[] = [
  process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-3.5-flash-lite',
];

/** Options accepted by `extractTripState`. */
export interface ExtractOptions {
  /** Group title, used to name the trip when the chat never says it. */
  tripTitleHint?: string;
  /** BYOK key from the UI. Falls back to env vars. */
  apiKey?: string;
}

/** Resolve the Gemini key from options -> GEMINI_API_KEY -> GOOGLE_API_KEY. */
export function resolveApiKey(apiKey?: string): string | null {
  const candidate =
    apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  return candidate.trim() ? candidate.trim() : null;
}

function createClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({ apiKey });
}

/**
 * Thinking depth for the extraction pass.
 *
 * Gemini 3.5+ retired the deprecated `thinkingBudget` knob (those models error
 * out when it is set) in favour of `thinkingLevel`. Reading a chat into
 * constraints is a comprehension task, not a reasoning task, so we pin the
 * lowest useful tier. The Developer API takes the lowercase tier name on the
 * wire while the SDK types the camelCase mirror with its proto enum — this is
 * the single place those two spellings meet.
 */
const EXTRACTION_THINKING_CONFIG: ThinkingConfig = {
  thinkingLevel: 'low' as unknown as ThinkingConfig['thinkingLevel'],
};

/* -------------------------------------------------------------------------- */
/* Destination economics (rough SIN market prices, SGD)                       */
/* -------------------------------------------------------------------------- */

interface DestinationTemplate {
  key: string;
  name: string;
  country: string;
  estFlightSgd: number;
  estNightlyStaySgd: number;
  estDailySpendSgd: number;
  halalFriendly: boolean;
  veganFriendly: boolean;
  tags: string[];
  /** Aliases that should resolve to this destination. */
  aliases: string[];
}

const DESTINATIONS: DestinationTemplate[] = [
  {
    key: 'penang',
    name: 'Penang',
    country: 'Malaysia',
    estFlightSgd: 0,
    estNightlyStaySgd: 110,
    estDailySpendSgd: 70,
    halalFriendly: true,
    veganFriendly: true,
    tags: ['bus', 'food paradise', 'heritage', 'cafe hopping', 'halal friendly'],
    aliases: ['penang', 'george town', 'pinang'],
  },
  {
    key: 'bali',
    name: 'Bali',
    country: 'Indonesia',
    estFlightSgd: 300,
    estNightlyStaySgd: 160,
    estDailySpendSgd: 100,
    halalFriendly: true,
    veganFriendly: false,
    tags: ['flight', 'beach', 'villa', 'traffic', 'surf'],
    aliases: ['bali', 'denpasar', 'ubud', 'canggu', 'dps', 'lombok?no'],
  },
  {
    key: 'jb',
    name: 'Johor Bahru',
    country: 'Malaysia',
    estFlightSgd: 0,
    estNightlyStaySgd: 90,
    estDailySpendSgd: 60,
    halalFriendly: true,
    veganFriendly: true,
    tags: ['causeway', 'cheap', 'spa', 'massage', 'food'],
    aliases: ['jb', 'johor', 'johor bahru', 'iskandar'],
  },
  {
    key: 'tokyo',
    name: 'Tokyo',
    country: 'Japan',
    estFlightSgd: 760,
    estNightlyStaySgd: 155,
    estDailySpendSgd: 120,
    halalFriendly: false,
    veganFriendly: true,
    tags: ['flight', 'autumn', 'city', 'shinkansen', 'teamlab'],
    aliases: ['tokyo', 'shibuya', 'shinjuku', 'narita', 'nrt', 'asakusa'],
  },
  {
    key: 'osaka',
    name: 'Osaka',
    country: 'Japan',
    estFlightSgd: 780,
    estNightlyStaySgd: 150,
    estDailySpendSgd: 115,
    halalFriendly: false,
    veganFriendly: true,
    tags: ['flight', 'food', 'dotonbori', 'usj', 'nightlife'],
    aliases: ['osaka', 'dotonbori', 'kix', 'kansai', 'namba'],
  },
  {
    key: 'kyoto',
    name: 'Kyoto',
    country: 'Japan',
    estFlightSgd: 770,
    estNightlyStaySgd: 150,
    estDailySpendSgd: 110,
    halalFriendly: false,
    veganFriendly: true,
    tags: ['flight', 'temples', 'autumn leaves', 'walkable'],
    aliases: ['kyoto', 'gion', 'arashiyama', 'fushimi'],
  },
  {
    key: 'bintan',
    name: 'Bintan',
    country: 'Indonesia',
    estFlightSgd: 80,
    estNightlyStaySgd: 140,
    estDailySpendSgd: 80,
    halalFriendly: true,
    veganFriendly: false,
    tags: ['ferry', 'resort', 'beach club', 'no flight needed'],
    aliases: ['bintan', 'belair', 'lalang', 'rwc bintan'],
  },
  {
    key: 'batam',
    name: 'Batam',
    country: 'Indonesia',
    estFlightSgd: 70,
    estNightlyStaySgd: 120,
    estDailySpendSgd: 70,
    halalFriendly: true,
    veganFriendly: false,
    tags: ['ferry', 'cheap', 'seafood', 'massage'],
    aliases: ['batam', 'batam centre', 'nongsa'],
  },
  {
    key: 'bangkok',
    name: 'Bangkok',
    country: 'Thailand',
    estFlightSgd: 400,
    estNightlyStaySgd: 150,
    estDailySpendSgd: 90,
    halalFriendly: true,
    veganFriendly: true,
    tags: ['flight', 'street food', 'shopping', 'masjid darussalam'],
    aliases: ['bangkok', 'bkk', 'suvarnabhumi', 'chatuchak'],
  },
  {
    key: 'taipei',
    name: 'Taipei',
    country: 'Taiwan',
    estFlightSgd: 500,
    estNightlyStaySgd: 180,
    estDailySpendSgd: 110,
    halalFriendly: true,
    veganFriendly: true,
    tags: ['flight', 'night market', 'hotsprings', 'tram'],
    aliases: ['taipei', 'taoyuan', 'jiufen', 'tpe'],
  },
  {
    key: 'seoul',
    name: 'Seoul',
    country: 'South Korea',
    estFlightSgd: 620,
    estNightlyStaySgd: 180,
    estDailySpendSgd: 120,
    halalFriendly: false,
    veganFriendly: true,
    tags: ['flight', 'kkdoll', 'k-pop', 'hanok'],
    aliases: ['seoul', 'incheon', 'icn', 'gangnam'],
  },
];

/** Chip colours cycled across participants. */
const PALETTE = [
  '#f2705f',
  '#3fb8a4',
  '#5b8def',
  '#e0a63c',
  '#b57bd8',
  '#57b364',
  '#e2688f',
  '#4aa8c9',
  '#c98a52',
  '#8f9bd6',
];

/* -------------------------------------------------------------------------- */
/* Shared helpers                                                             */
/* -------------------------------------------------------------------------- */

function nowIso(): string {
  return new Date().toISOString();
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Build a citation that is guaranteed to point at a real message. */
function citationOf(
  message: ChatMessage | undefined,
  quote: string,
): Citation {
  if (!message) {
    return { messageId: 'unknown', sender: 'unknown', timestamp: nowIso(), quote };
  }
  return {
    messageId: message.id,
    sender: message.sender,
    timestamp: message.timestamp,
    quote,
  };
}

/* --- citation slicing ----------------------------------------------------- */

/** Digits and letters — the characters that must never be chopped in half. */
function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

/** Sentence/clause openers we can rewind to when a quote starts too deep. */
function isSentenceBreak(ch: string | undefined): boolean {
  return ch === '.' || ch === '!' || ch === '?' || ch === '\n';
}

/** How far back we are willing to open a quote to find a sentence start. */
const SENTENCE_SNAP_WINDOW = 28;

/**
 * Move `from` left to the start of the word it lands in, then — when that
 * leaves the quote opening a few characters into a sentence — back to the
 * sentence start. Guarantees `from === 0 || !/[A-Za-z0-9]/.test(text[from-1])`.
 */
function snapFrom(text: string, from: number): number {
  let i = Math.max(0, Math.min(from, text.length));
  while (i > 0 && isWordChar(text[i]) && isWordChar(text[i - 1])) i -= 1;
  const ceiling = Math.max(0, i - SENTENCE_SNAP_WINDOW);
  for (let j = i - 1; j >= ceiling; j -= 1) {
    if (isSentenceBreak(text[j])) {
      i = Math.min(i, j + 1);
      break;
    }
  }
  return i;
}

/**
 * Move `to` right to the end of the word it lands in, so quotes never end on
 * a half-word fragment. Guarantees `to >= text.length || !/[A-Za-z0-9]/.test(text[to])`.
 */
function snapTo(text: string, to: number): number {
  let i = Math.max(0, Math.min(to, text.length));
  while (i > 0 && i < text.length && isWordChar(text[i]) && isWordChar(text[i - 1])) i += 1;
  return i;
}

/**
 * Word-boundary-aligned slice of `text`. The result is *always* an exact
 * substring of `text` (no ellipsis is ever prepended or appended — the UI does
 * `message.text.includes(quote)`), and its edges never fall inside a word.
 */
export function snippetFrom(text: string, from = 0, to = text.length): string {
  if (!text) return '';
  const start = snapFrom(text, from);
  const end = Math.max(start, snapTo(text, Math.max(from, Math.min(to, text.length))));
  const body = text.slice(start, end);
  // Trim only whitespace: whitespace is not a word character, so the boundary
  // guarantees above survive trimming. Never trim into a word.
  const trimmed = body.trim();
  if (!trimmed) return text.trim();
  return trimmed;
}

/**
 * Slice a verbatim, human-sized window out of a message for a quote, snapped
 * to whole words at both ends (see `snippetFrom`).
 */
function verbatimWindow(
  text: string,
  index: number,
  length: number,
  span = 80,
): string {
  const len = text.length;
  const anchor = Math.max(0, Math.min(index, len));
  return snippetFrom(text, Math.max(0, anchor - 24), Math.min(len, anchor + length + span));
}

/** First `maxChars` of a message, ending on a word boundary. */
function headOf(text: string, maxChars = 90): string {
  return snippetFrom(text, 0, maxChars);
}

/* ========================================================================== */
/* Local Extraction Engine                                                    */
/* ========================================================================== */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const MONTH_ALT = '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|mei|jun|jul|aug|sep|sept|oct|nov|dec)';
const RANGE_SEP = '(?:\\s*(?:-|–|—|~|to|til|till|until|thru|through)\\s*)';

interface ParsedRange {
  startDate: ISODate;
  endDate: ISODate;
  matched: string;
  index: number;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): ISODate | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function yearOf(message: ChatMessage): number {
  const match = /^(\d{4})-/.exec(message.timestamp);
  return match ? Number(match[1]) : 2026;
}

/** The first month named in a chunk of text, as a 1-12 number. */
export function monthMentionedIn(text: string): number | null {
  const re = new RegExp(`\\b(${MONTH_ALT})`, 'i');
  const m = re.exec(text);
  if (!m) return null;
  return MONTHS[m[1].slice(0, 3).toLowerCase()] ?? MONTHS[m[1].slice(0, 4).toLowerCase()] ?? null;
}

/**
 * Find every "Apr 17-20" / "20-23 Oct" style date range in one message.
 * `contextMonth` lets month-less replies ("24-26 ok for me") inherit the month
 * the group is already talking about.
 */
export function parseDateRanges(message: ChatMessage, contextMonth?: number): ParsedRange[] {
  const text = message.text;
  const year = yearOf(message);
  const found: ParsedRange[] = [];

  // "Apr 17-20", "April 17 to 20", "24-26 Apr". The (?![nd]) guard keeps
  // "3 nights" / "4N" style trip-length tokens from reading as calendar days.
  const monthFirst = new RegExp(
    `\\b(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![nd])${RANGE_SEP}(?:(${MONTH_ALT})\\.?\\s*)?(\\d{1,2})(?:st|nd|rd|th)?(?![nd])`,
    'gi',
  );
  const monthSingle = new RegExp(`\\b(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![nd])`, 'gi');
  const dayFirst = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?${RANGE_SEP}(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s*)?(${MONTH_ALT})\\b`,
    'gi',
  );

  const push = (
    matched: string,
    index: number,
    start: ISODate | null,
    end: ISODate | null,
  ) => {
    if (!start) return;
    let startAt = start;
    let endAt = end ?? start;
    // Malformed input defence: "20 Apr to 17 Apr" / "Apr 20-17" is an inverted
    // range. Normalise it instead of emitting a constraint the solver would
    // read as an empty day set.
    if (endAt < startAt) {
      const swap = startAt;
      startAt = endAt;
      endAt = swap;
    }
    if (found.some((f) => Math.abs(f.index - index) < 3)) return;
    found.push({
      matched,
      index,
      startDate: startAt,
      endDate: endAt,
    });
  };

  for (const m of text.matchAll(monthFirst)) {
    const month = MONTHS[m[1].slice(0, 3).toLowerCase()] ?? MONTHS[m[1].slice(0, 4).toLowerCase()];
    const day = Number(m[2]);
    const start = isoDate(year, month, day);
    const endMonth = m[3]
      ? MONTHS[m[3].slice(0, 3).toLowerCase()] ?? MONTHS[m[3].slice(0, 4).toLowerCase()]
      : month;
    const end = isoDate(year, endMonth ?? month, Number(m[4]));
    push(m[0], m.index ?? 0, start, end);
  }

  for (const m of text.matchAll(dayFirst)) {
    const month = MONTHS[m[3].slice(0, 3).toLowerCase()] ?? MONTHS[m[3].slice(0, 4).toLowerCase()];
    const start = isoDate(year, month, Number(m[1]));
    const end = isoDate(year, month, Number(m[2]));
    push(m[0], m.index ?? 0, start, end);
  }

  // Single dates only when no range already covered that month/day.
  for (const m of text.matchAll(monthSingle)) {
    const month = MONTHS[m[1].slice(0, 3).toLowerCase()] ?? MONTHS[m[1].slice(0, 4).toLowerCase()];
    const date = isoDate(year, month, Number(m[2]));
    if (!date) continue;
    const index = m.index ?? 0;
    if (found.some((f) => f.index <= index && f.index + f.matched.length >= index + m[0].length)) continue;
    if (found.some((f) => Math.abs(f.index - index) < 4)) continue;
    push(m[0], index, date, date);
  }

  // Month-less ranges ("24-26 ok for me") inherit the conversation's month.
  if (contextMonth) {
    const bare = new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?${RANGE_SEP}(\\d{1,2})(?:st|nd|rd|th)?(?![nd])`,
      'g',
    );
    for (const m of text.matchAll(bare)) {
      const startDay = Number(m[1]);
      const endDay = Number(m[2]);
      if (startDay < 1 || startDay > 31 || endDay < startDay || endDay > 31) continue;
      const index = m.index ?? 0;
      if (found.some((f) => Math.abs(f.index - index) < 4)) continue;
      const start = isoDate(year, contextMonth, startDay);
      const end = isoDate(year, contextMonth, endDay);
      push(m[0], index, start, end);
    }
  }

  return found.sort((a, b) => a.index - b.index);
}

/*
 * Availability cues. Deliberately restricted to *explicit* verbs: nouns like
 * "workshop" or "wedding" explain a block but do not by themselves negate a
 * date ("16-20 Oct then ... avoids my workshop" must stay AVAILABLE).
 */
const NEGATIVE_CUES = [
  "can't do", 'cant do', 'cannot do', 'can\u2019t do',
  "can't make", 'cannot make', 'cannot make it',
  'cannot join', "can't join", 'cannot commit', 'cannot confirm',
  'not free', 'unavailable', 'blocked', 'off the table',
  'cannot', "can't", 'no can', 'not possible', 'cannot travel',
];

const AVOID_CUES = [
  'rather not', 'would rather not', 'prefer to avoid', 'try to avoid',
  'not keen', 'too expensive for me', 'cannot afford', "can't afford",
  'prefer another week', 'rather wait', 'would delay', 'would prefer not',
];

const POSITIVE_CUES = [
  'can do', 'i can', 'im free', "i'm free", 'free for me', 'free whole',
  'all free', 'available', 'ok for me', 'okay for me', 'works for me',
  'confirm can', 'can lah', 'sure can', 'i am free', 'i\u2019m free',
  'fine', 'ok', 'okay', 'sure', 'works', 'agree', 'confirm', '+1', 'book it',
];

type CueStatus = 'unavailable' | 'prefer_avoid' | 'available';

/** Character spans of each sentence-ish clause in a message. */
function sentenceSpans(text: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if ('.!?\n'.includes(text[i])) {
      spans.push({ start, end: i + 1 });
      start = i + 1;
    }
  }
  if (start < text.length) spans.push({ start, end: text.length });
  return spans;
}

/**
 * Decide the availability status for one date range.
 *
 * Cues are searched inside the *sentence* that contains the range first, so
 * "Oct 16-20 I can do. Oct 21-23 I cannot do" gives two different answers
 * instead of the previous sentence's "can do" leaking across the full stop.
 */
function statusForRange(text: string, range: ParsedRange): CueStatus {
  const start = range.index;
  const end = range.index + range.matched.length;
  const cues: { word: string; status: CueStatus }[] = [
    ...NEGATIVE_CUES.map((word) => ({ word, status: 'unavailable' as CueStatus })),
    ...AVOID_CUES.map((word) => ({ word, status: 'prefer_avoid' as CueStatus })),
    ...POSITIVE_CUES.map((word) => ({ word, status: 'available' as CueStatus })),
  ];
  const lower = text.toLowerCase();

  /** Cue occurrences that respect word boundaries ("i can" must not match "I cannot"). */
  const occurrences = (cue: string): number[] => {
    const escaped = cue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z])`, 'g');
    const found: number[] = [];
    for (const m of lower.matchAll(re)) found.push(m.index ?? 0);
    return found;
  };

  const search = (boundStart: number, boundEnd: number): CueStatus | null => {
    let best: { distance: number; status: CueStatus; rank: number } | null = null;
    for (const cue of cues) {
      for (const at of occurrences(cue.word)) {
        const cueEnd = at + cue.word.length;
        // Ignore cues that overlap the date range itself...
        if (cueEnd > start && at < end) continue;
        // ...and cues outside the bound we are searching (the sentence).
        if (at < boundStart || cueEnd > boundEnd) continue;
        const distance = at >= end ? at - end : start - cueEnd;
        const rank =
          cue.status === 'unavailable' ? 0 : cue.status === 'prefer_avoid' ? 1 : 2;
        if (
          distance <= 45 &&
          (!best || distance < best.distance || (distance === best.distance && rank < best.rank))
        ) {
          best = { distance, status: cue.status, rank };
        }
      }
    }
    return best?.status ?? null;
  };

  const span = sentenceSpans(text).find((candidate) => start >= candidate.start && end <= candidate.end);
  if (span) {
    const inSentence = search(span.start, span.end);
    if (inSentence) return inSentence;
  }
  // No explicit cue in the sentence: widen to the whole message, then default
  // to "available" (stating dates in a planning chat is usually a yes).
  return search(0, text.length) ?? 'available';
}

/* ---- budgets ------------------------------------------------------------- */

const BUDGET_MARK_UNUSED = true;
void BUDGET_MARK_UNUSED;
const CAP_CUE = /\b(budget|max|maximum|cap|ceiling|spend|spending|all[- ]?in|afford|stretch|keep|around|comfortable|good with|more than|under|less than|total|pay|price|cost|save)\b/i;
const HARD_CUE = /\b(hard|cannot exceed|can'?t exceed|strict|max|cap|or nothing|or i out|non[- ]?negotiable|must|do not|cannot go above|no more than)\b/i;
const SOFT_CUE = /\b(soft|ideally|around|about|approximately|preferably|comfortable|more comfortable|would rather|try to keep|prefer)\b/i;
const PRICE_WORD_BEFORE = /\b(flight|flights|ticket|tickets|fare|hotel|hostel|yen|jpy|myr|rm|thb|usd|total|plus|equals?)\b[^.]{0,14}$/i;

interface BudgetHit {
  amount: number;
  strictness: 'hard' | 'soft';
  includesFlights: boolean;
  index: number;
  score: number;
  note: string;
}

/** Plausible spend-ceiling bounds, in SGD. Anything outside is malformed input. */
const MIN_PLAUSIBLE_BUDGET_SGD = 100;
const MAX_PLAUSIBLE_BUDGET_SGD = 20_000;

/**
 * Pull the single best spend ceiling out of one message.
 *
 * Guard rails that matter on real chats:
 *  · the cue window is tight (±30 chars) so the *next* sentence's "hard cap"
 *    cannot be attributed to this number;
 *  · numbers inside arithmetic ("flight 762 + hotel 620 = 1830") are ignored;
 *  · a ceiling quoted in the third person ("Priya ... 650 hard cap") is not
 *    attributed to whoever typed it;
 *  · NaN, zero, negative ("-$300", "minus 400") and implausible amounts never
 *    become a constraint.
 */
function extractBudgetHit(
  message: ChatMessage,
  otherParticipants: string[],
): BudgetHit | null {
  const text = message.text;
  const hits: BudgetHit[] = [];
  const selfName = message.sender.toLowerCase();

  for (const m of text.matchAll(/\$?\s?(\d{3,5})(?:[.,]\d{1,2})?\s*(sgd|bucks?|dollars?)?/gi)) {
    const raw = m[0];
    const amount = Number(m[1]);
    if (!Number.isFinite(amount)) continue;
    if (amount < MIN_PLAUSIBLE_BUDGET_SGD || amount > MAX_PLAUSIBLE_BUDGET_SGD) continue;
    const index = m.index ?? 0;
    const before = text.slice(Math.max(0, index - 30), index);
    const after = text.slice(index + raw.length, index + raw.length + 30);
    // "budget -$300" / "budget minus 400" is not a spend ceiling — a signed or
    // spelled-out negative is a typo or a debt, never a cap.
    if (/[-\u2013\u2014]\s*$/.test(before) || /\b(?:minus|negative|neg)\s+$/i.test(before)) continue;
    const hasCurrencyMark = /\$\s?$/.test(before) || Boolean(m[2]);
    const cueWindow = `${before} ${after}`;

    // A ceiling needs budget language somewhere nearby; a bare "$298 return"
    // off a flight screenshot is a price, not a wallet limit.
    const hasCapCue = CAP_CUE.test(cueWindow);
    if (!hasCapCue && !hasCurrencyMark) continue;
    // An explicit exclusion is not a ceiling ("do not plan for 2000"), but
    // "not more than 650" absolutely is one.
    if (/\b(more|less|no)\s+than\s*$/i.test(before)) {
      // cap phrasing — keep
    } else if (/\b(do not|don't|dont|never|not planning)\b[^.]{0,12}$/i.test(before)) {
      continue;
    }
    // A reported price ("found flights! ... $298 return") is not a wallet limit.
    if (
      !hasCapCue &&
      /\b(flight|flights|ticket|tickets|fare|airfare|hotel|hostel|bus|ferry|package)\b/i.test(text) &&
      !/\b(my budget|i can|i'm good|afford)\b/i.test(text)
    ) {
      continue;
    }
    // A cap cue right after the number ("... 1800 is my hard cap") outweighs a
    // passing unit-price word earlier in the sentence.
    const strongAfter = /\b(hard cap|cap|max|budget|ceiling|limit)\b|\$/i.test(after.slice(0, 22));
    if (PRICE_WORD_BEFORE.test(before) && !strongAfter) continue;
    if (/^[+\-=]/.test(after) || /\+\s*$/.test(before)) continue;
    if (/=\s*$/.test(before) || /=/.test(before.slice(-12))) continue;
    if (/\b(yen|jpy|myr|rm|thb|usd|idr)\b/i.test(after.slice(0, 12))) continue;
    // Someone else's ceiling is not this person's ceiling — unless the speaker
    // frames the number as their own ("Eh Marcus, *my* budget is $700").
    const wideBefore = text.slice(Math.max(0, index - 100), index);
    const mentionsOther = otherParticipants.some(
      (name) =>
        name.length > 2 &&
        wideBefore.toLowerCase().includes(name.toLowerCase()) &&
        !wideBefore.toLowerCase().includes(selfName),
    );
    const firstPersonCap =
      /\bmy\b[^.]{0,14}\b(budget|max|cap|ceiling|can|stretch|comfortable|afford)\b/i.test(cueWindow) ||
      /\b(my budget|i can|i'm good|afford)\b/i.test(cueWindow);
    if (mentionsOther && !firstPersonCap) continue;
    // "the cap for others stays 650" is not this speaker's own ceiling.
    if (/\b(for others|for the others|everyone else|other pax|for the rest)\b/i.test(cueWindow)) continue;

    const hardish = HARD_CUE.test(cueWindow);
    const softish = SOFT_CUE.test(cueWindow);
    const strictness: 'hard' | 'soft' =
      /\bsoft\b/i.test(cueWindow) && !/\bhard\b/i.test(cueWindow)
        ? 'soft'
        : hardish && !softish
          ? 'hard'
          : hardish
            ? 'hard'
            : 'soft';

    let score = 0;
    if (hasCurrencyMark) score += 3;
    if (m[2]) score += 1;
    if (/\bhard\b|\bstrict\b|\bor nothing\b|\bor i out\b/i.test(cueWindow)) score += 3;
    if (/\bmax\b|\bcap\b|\bbudget\b|\bceiling\b/i.test(cueWindow)) score += 2;
    if (/\bstretch\b|\baround\b|\bideally\b|\bsoft\b/i.test(cueWindow)) score += 1;

    const includesFlights =
      /\b(including|incl|with)\s+(the\s+)?flights?\b/i.test(cueWindow) ||
      /\bflights?\s+(included|inclusive)\b/i.test(cueWindow)
        ? true
        : /\b(not|no|excl|excluding|without)\b[^.]{0,12}\bflights?\b/i.test(cueWindow)
          ? false
          : false;

    hits.push({
      amount,
      strictness,
      includesFlights,
      index,
      score,
      note: verbatimWindow(text, index, raw.length, 60),
    });
  }

  if (hits.length === 0) return null;
  hits.sort((a, b) => b.score - a.score || a.index - b.index);
  return hits[0];
}

/* ---- dietary ------------------------------------------------------------- */

interface DietaryHit {
  requirement: string;
  strictness: 'hard' | 'soft';
  index: number;
  length: number;
}

const DIETARY_RULES: { pattern: RegExp; requirement: string; strictness: 'hard' | 'soft' }[] = [
  { pattern: /\bhalal\b/i, requirement: 'Halal only (no pork, no alcohol, halal-certified food)', strictness: 'hard' },
  { pattern: /\bvegan\b/i, requirement: 'Vegan (no meat, dairy, egg or honey)', strictness: 'hard' },
  { pattern: /\bshellfish\b[^.]{0,20}\ballerg/i, requirement: 'No shellfish (allergy)', strictness: 'hard' },
  { pattern: /\ballerg(?:y|ic)\b[^.]{0,24}\bshellfish/i, requirement: 'No shellfish (allergy)', strictness: 'hard' },
  { pattern: /\bno shellfish\b|\bno prawn\b|\bno crab\b/i, requirement: 'No shellfish (allergy)', strictness: 'hard' },
  { pattern: /\bnut allergy\b|\ballerg(?:y|ic)\b[^.]{0,16}\bnut/i, requirement: 'No nuts (allergy)', strictness: 'hard' },
  { pattern: /\bno pork\b/i, requirement: 'No pork', strictness: 'hard' },
  { pattern: /\bvegetarian\b/i, requirement: 'Vegetarian', strictness: 'soft' },
  { pattern: /\bno seafood\b|\bnot keen on seafood\b|\bskip the seafood\b/i, requirement: 'Avoid seafood', strictness: 'soft' },
  { pattern: /\blacto[- ]?ovo\b/i, requirement: 'Lacto-ovo vegetarian', strictness: 'soft' },
];

function extractDietary(message: ChatMessage): DietaryHit[] {
  const text = message.text;
  const window = `${text}`;
  const firstPerson = /\b(i|i'm|im|me|my|mine|myself|for me)\b/i;
  if (!firstPerson.test(window)) return [];
  const out: DietaryHit[] = [];
  const seen = new Set<string>();
  for (const rule of DIETARY_RULES) {
    const m = rule.pattern.exec(text);
    if (!m) continue;
    if (seen.has(rule.requirement)) continue;
    seen.add(rule.requirement);
    out.push({
      requirement: rule.requirement,
      strictness: rule.strictness,
      index: m.index ?? 0,
      length: m[0].length,
    });
  }
  return out;
}

/* ---- pace ---------------------------------------------------------------- */

const PACE_PACKED = /\b(packed|non[- ]?stop|every waking hour|6 places|five places|5 places|4 places|full itinerary|maximisi|maximum|no free time|busy schedule|a lot of places)\b/i;
const PACE_CHILL = /\b(chill|relax(?:ed|ing)?|laid back|lay back|hargauh|慢慢|slow(?:ly)? pace|not too tiring|one cafe|no rush|take it easy)\b/i;

function extractPace(message: ChatMessage): PacePreference | null {
  const text = message.text;
  const firstPerson = /\b(i|i'm|im|me|my|for me|from my side)\b/i;
  if (!firstPerson.test(text)) return null;
  if (PACE_PACKED.test(text) && !/\bnot packed\b|\bno way packed\b/i.test(text)) return 'packed';
  if (PACE_CHILL.test(text)) return 'chill';
  if (/\bbalanced\b|\bhalf day packed\b|\bsplit the group\b/i.test(text)) return 'balanced';
  return null;
}

/* ---- mid-chat withdrawal -------------------------------------------------- */

/**
 * Explicit "I'm leaving this trip" phrasing. Deliberately narrow: it must name
 * the speaker's own exit, never a date they merely cannot make and never a bare
 * "out" ("I will map out the restaurants" is not a resignation).
 */
const WITHDRAWAL_CUE =
  /\b(dropping out|drop out|count me out|drop me|take me out|remove me from (?:the|this)|leaving the (?:group|trip|plan)|left the (?:group|trip)|quit(?:ting)? the (?:trip|group)|exit the trip|no longer (?:joining|in|coming)|not joining anymore|can(?:no)t join anymore|i am out|i'?m out|out of this trip|out of the trip)\b/i;

/** "if it goes over 650 I'm out" is a price veto, not a resignation. */
const CONDITIONAL_EXIT_CUE = /\b(if|unless|what if|in case|only if|otherwise)\b/i;

/** True when a message is an explicit, unconditional withdrawal from the trip. */
export function isWithdrawalMessage(message: ChatMessage): boolean {
  if (message.isAgent) return false;
  const text = message.text;
  if (!WITHDRAWAL_CUE.test(text)) return false;
  if (CONDITIONAL_EXIT_CUE.test(text)) return false;
  // A bare "out" is too loose on its own ("out of budget", "check out this").
  // Require first-person exit language somewhere in the message.
  return /\b(i'?m|i am|i'?ll|i will|count me|drop me|take me|remove me|me)\b/i.test(text);
}

/* ---- destinations -------------------------------------------------------- */

const SUPPORT_CUE = /\b(\+1|support|down|yes|agree|ok from me|okay from me|prefer|leaning|want|best|better|go for|can go|i'm in|im in)\b/i;
const OBJECT_CUE = /\b(not for me|no way|too far|too expensive|boring|cannot|don't want|don't mind not|against|risk|too short|rushed|problem|scold)\b/i;

interface DestinationHit {
  template: DestinationTemplate;
  supporter: boolean | null;
  index: number;
  length: number;
}

function extractDestinations(message: ChatMessage): DestinationHit[] {
  const text = message.text;
  const hits: DestinationHit[] = [];
  for (const template of DESTINATIONS) {
    for (const alias of template.aliases) {
      if (alias.endsWith('?no')) continue;
      const re = new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      const m = re.exec(text);
      if (!m) continue;
      const index = m.index ?? 0;
      const before = text.slice(Math.max(0, index - 55), index);
      const after = text.slice(index + m[0].length, index + m[0].length + 55);
      // "no problem", "not a problem" are endorsements, not objections.
      const calmBefore = before.replace(/no\s+(big\s+)?problem/gi, '');
      const calmAfter = after.replace(/no\s+(big\s+)?problem/gi, '');
      let supporter: boolean | null = null;
      if (OBJECT_CUE.test(calmBefore) || OBJECT_CUE.test(calmAfter)) supporter = false;
      if (SUPPORT_CUE.test(calmBefore) || SUPPORT_CUE.test(calmAfter)) supporter = true;
      hits.push({ template, supporter, index, length: m[0].length });
      break;
    }
  }
  return hits;
}

/* ---- duration ------------------------------------------------------------ */

function extractDurationNights(messages: ChatMessage[]): number | null {
  const tally = new Map<number, number>();
  for (const message of messages) {
    for (const m of message.text.matchAll(/\b(\d)\s*(?:nights?|n)\b(?![a-z])/gi)) {
      const nights = Number(m[1]);
      if (nights >= 1 && nights <= 14) tally.set(nights, (tally.get(nights) ?? 0) + 1);
    }
    for (const m of message.text.matchAll(/\b\d\s*d\s*(\d)\s*n?\b/gi)) {
      const nights = Number(m[1]);
      if (nights >= 1 && nights <= 14) tally.set(nights, (tally.get(nights) ?? 0) + 2);
    }
  }
  if (tally.size === 0) return null;
  return [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/* ---- main local extraction ----------------------------------------------- */

function nightsBetween(start: ISODate, end: ISODate): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function overlaps(a: DateConstraint, b: DateConstraint): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/**
 * Deterministic chat -> ExtractedTripState. No network, no keys, no guessing:
 * every field is traceable to a message.
 */
export function extractTripStateLocal(
  messages: ChatMessage[],
  options: ExtractOptions = {},
): ExtractedTripState {
  const ordered = [...messages];
  const participants = new Map<string, ParticipantProfile>();
  const constraints: DateConstraint[] = [];
  const budgets: (BudgetHit & { participant: string; message: ChatMessage })[] = [];
  const dietaries: { participant: string; hit: DietaryHit; message: ChatMessage }[] = [];
  const paces: { participant: string; value: PacePreference; message: ChatMessage }[] = [];
  const destinationHits: { participant: string; hit: DestinationHit; message: ChatMessage }[] = [];
  const overrides: OverrideRecord[] = [];

  const ensureParticipant = (name: string): ParticipantProfile => {
    const key = name.trim();
    const existing = participants.get(key.toLowerCase());
    if (existing) return existing;
    const profile: ParticipantProfile = {
      name: key,
      color: PALETTE[participants.size % PALETTE.length],
      initials: initialsOf(key),
      dietary: [],
      dateConstraints: [],
      destinationVotes: [],
      notes: [],
    };
    participants.set(key.toLowerCase(), profile);
    return profile;
  };

  const speakerNames = [...new Set(ordered.filter((m) => !m.isAgent).map((m) => m.sender))];
  /** Month the group is currently talking about, for month-less replies. */
  let contextMonth: number | undefined;
  /** Explicit "I'm out" messages, applied once the window is known. */
  const withdrawals: { participant: string; message: ChatMessage }[] = [];

  for (const message of ordered) {
    if (message.isAgent) continue;
    const profile = ensureParticipant(message.sender);

    /* mid-chat withdrawal — handled after the candidate window is known */
    if (isWithdrawalMessage(message)) {
      withdrawals.push({ participant: profile.name, message });
      continue;
    }

    /* dates */
    for (const range of parseDateRanges(message, contextMonth)) {
      const status = statusForRange(message.text, range);
      const constraint: DateConstraint = {
        id: `${profile.name.toLowerCase().replace(/\s+/g, '-')}-${range.index}-${status}`,
        participant: profile.name,
        startDate: range.startDate,
        endDate: range.endDate,
        status,
        citation: citationOf(message, verbatimWindow(message.text, range.index, range.matched.length)),
      };
      if (status === 'unavailable') constraint.reason = 'Said they cannot make these dates';
      if (status === 'prefer_avoid') constraint.reason = 'Would rather avoid these dates';
      const duplicate = profile.dateConstraints.some(
        (existing) =>
          existing.startDate === constraint.startDate &&
          existing.endDate === constraint.endDate &&
          existing.status === constraint.status,
      );
      if (duplicate) continue;
      constraints.push(constraint);
      profile.dateConstraints.push(constraint);
    }

    /* budget */
    const budgetHit = extractBudgetHit(
      message,
      speakerNames.filter((name) => name !== message.sender),
    );
    if (budgetHit) budgets.push({ ...budgetHit, participant: profile.name, message });

    /* dietary */
    for (const hit of extractDietary(message)) {
      dietaries.push({ participant: profile.name, hit, message });
    }

    /* pace */
    const pace = extractPace(message);
    if (pace) paces.push({ participant: profile.name, value: pace, message });

    /* destinations */
    for (const hit of extractDestinations(message)) {
      destinationHits.push({ participant: profile.name, hit, message });
    }

    const mentioned = monthMentionedIn(message.text);
    if (mentioned) contextMonth = mentioned;
  }

  /* ---- supersession: later message wins on overlapping dates ------------- */
  for (const later of constraints) {
    for (const earlier of constraints) {
      if (earlier === later) continue;
      if (earlier.participant !== later.participant) continue;
      if (earlier.supersededBy) continue;
      const laterIndex = ordered.findIndex((m) => m.id === later.citation.messageId);
      const earlierIndex = ordered.findIndex((m) => m.id === earlier.citation.messageId);
      if (earlierIndex >= laterIndex) continue;
      if (!overlaps(earlier, later)) continue;
      if (earlier.status === later.status) continue;
      earlier.supersededBy = later.id;
      overrides.push({
        participant: later.participant,
        field: 'dates',
        previousValue: `${earlier.status} · ${earlier.startDate} → ${earlier.endDate}`,
        newValue: `${later.status} · ${later.startDate} → ${later.endDate}`,
        oldCitation: earlier.citation,
        newCitation: later.citation,
      });
    }
  }

  /* ---- participant profiles --------------------------------------------- */
  for (const [name, profile] of participants) {
    void name;
    const profileHits = budgets.filter((b) => b.participant === profile.name);
    if (profileHits.length > 0) {
      const latest = profileHits[profileHits.length - 1];
      const earlier = profileHits[profileHits.length - 2];
      const budget: BudgetConstraint = {
        participant: profile.name,
        maxSgd: latest.amount,
        strictness: latest.strictness,
        includesFlights: latest.includesFlights,
        note: latest.note,
        citation: citationOf(latest.message, latest.note),
      };
      if (earlier && earlier.amount !== latest.amount) {
        budget.previousMaxSgd = earlier.amount;
        overrides.push({
          participant: profile.name,
          field: 'budget',
          previousValue: `$${earlier.amount} ${earlier.strictness}`,
          newValue: `$${latest.amount} ${latest.strictness}`,
          oldCitation: citationOf(earlier.message, earlier.note),
          newCitation: citationOf(latest.message, latest.note),
        });
      }
      profile.budget = budget;
    }

    for (const entry of dietaries.filter((d) => d.participant === profile.name)) {
      const exists = profile.dietary.some(
        (d) => d.requirement === entry.hit.requirement,
      );
      if (exists) continue;
      const citation = citationOf(
        entry.message,
        verbatimWindow(entry.message.text, entry.hit.index, entry.hit.length),
      );
      profile.dietary.push({
        participant: profile.name,
        requirement: entry.hit.requirement,
        strictness: entry.hit.strictness,
        citation,
      });
    }

    const paceEntries = paces.filter((p) => p.participant === profile.name);
    if (paceEntries.length > 0) {
      const latest = paceEntries[paceEntries.length - 1];
      const earlier = paceEntries[paceEntries.length - 2];
      profile.pace = {
        value: latest.value,
        citation: citationOf(latest.message, verbatimWindow(latest.message.text, 0, latest.message.text.length, 70)),
      };
      if (earlier && earlier.value !== latest.value) {
        overrides.push({
          participant: profile.name,
          field: 'pace',
          previousValue: earlier.value,
          newValue: latest.value,
          oldCitation: citationOf(earlier.message, headOf(earlier.message.text, 70)),
          newCitation: citationOf(latest.message, headOf(latest.message.text, 70)),
        });
      }
    }
  }

  /* ---- destinations ------------------------------------------------------ */
  const destinationMap = new Map<string, DestinationOption>();
  for (const entry of destinationHits) {
    const { hit, message } = entry;
    const { template, supporter } = hit;
    let option = destinationMap.get(template.name);
    if (!option) {
      option = {
        name: template.name,
        country: template.country,
        estFlightSgd: template.estFlightSgd,
        estNightlyStaySgd: template.estNightlyStaySgd,
        estDailySpendSgd: template.estDailySpendSgd,
        halalFriendly: template.halalFriendly,
        veganFriendly: template.veganFriendly,
        tags: template.tags,
        supporters: [],
        objectors: [],
        citations: [],
      };
      destinationMap.set(template.name, option);
    }
    const citation = citationOf(
      message,
      verbatimWindow(message.text, hit.index, hit.length),
    );
    if (!option.citations.some((c) => c.messageId === citation.messageId)) {
      option.citations.push(citation);
    }
    if (supporter === true && !option.supporters.includes(entry.participant)) {
      option.supporters.push(entry.participant);
    }
    if (supporter === false && !option.objectors.includes(entry.participant)) {
      option.objectors.push(entry.participant);
    }
  }

  // Anyone who mentioned a destination without an explicit stance is a soft supporter.
  for (const entry of destinationHits) {
    const option = destinationMap.get(entry.hit.template.name);
    if (!option) continue;
    if (option.supporters.length === 0 && !option.objectors.includes(entry.participant)) {
      option.supporters.push(entry.participant);
    }
  }

  const destinations = [...destinationMap.values()].sort(
    (a, b) => b.citations.length - a.citations.length,
  );
  for (const [name, profile] of participants) {
    void name;
    const votes = new Set<string>();
    for (const entry of destinationHits) {
      if (entry.participant !== profile.name) continue;
      if (entry.hit.supporter === false) continue;
      votes.add(entry.hit.template.name);
    }
    profile.destinationVotes = [...votes];
  }

  /* ---- candidate window + duration --------------------------------------- */
  const usable = constraints.filter(
    (c) => c.status !== 'unavailable' && !c.supersededBy,
  );
  const pool = usable.length > 0 ? usable : constraints;
  const startDates = pool.map((c) => c.startDate).sort();
  const endDates = pool.map((c) => c.endDate).sort();
  const rawWindowStart: ISODate = startDates[0] ?? '2026-04-16';
  const rawWindowEnd: ISODate = endDates[endDates.length - 1] ?? rawWindowStart;

  /**
   * Clamp the candidate window to the same 45-day ceiling the solver's grid
   * uses. A chat that wandered across three months must not produce a 90-day
   * "candidate window" — the trip is still a long weekend.
   */
  const MAX_CANDIDATE_WINDOW_DAYS = 45;
  const windowStartDay = Date.parse(`${rawWindowStart}T00:00:00Z`);
  const windowSpanDays = Math.round(
    (Date.parse(`${rawWindowEnd}T00:00:00Z`) - windowStartDay) / 86_400_000,
  );
  const candidateWindowStart: ISODate = rawWindowStart;
  const candidateWindowEnd: ISODate =
    Number.isFinite(windowSpanDays) && windowSpanDays > MAX_CANDIDATE_WINDOW_DAYS
      ? new Date(windowStartDay + MAX_CANDIDATE_WINDOW_DAYS * 86_400_000)
          .toISOString()
          .slice(0, 10)
      : rawWindowEnd;

  /* ---- mid-chat withdrawals ------------------------------------------------ */
  for (const withdrawal of withdrawals) {
    const profile = participants.get(withdrawal.participant.toLowerCase());
    if (!profile) continue;
    const blocker: DateConstraint = {
      id: `${profile.name.toLowerCase().replace(/\s+/g, '-')}-withdrawn`,
      participant: profile.name,
      startDate: candidateWindowStart,
      endDate: candidateWindowEnd,
      status: 'unavailable',
      reason: 'Left the trip mid-chat',
      citation: citationOf(
        withdrawal.message,
        verbatimWindow(withdrawal.message.text, 0, withdrawal.message.text.length, 60),
      ),
    };
    // Every earlier availability claim is superseded by the exit, and the
    // supersession is written into the audit trail like any other mind change.
    for (const existing of profile.dateConstraints) {
      if (existing.supersededBy) continue;
      existing.supersededBy = blocker.id;
      overrides.push({
        participant: profile.name,
        field: 'dates',
        previousValue: `${existing.status} · ${existing.startDate} → ${existing.endDate}`,
        newValue: `unavailable · ${blocker.startDate} → ${blocker.endDate} (dropped out)`,
        oldCitation: existing.citation,
        newCitation: blocker.citation,
      });
    }
    profile.dateConstraints.push(blocker);
    constraints.push(blocker);
    if (!profile.notes.includes('Dropped out mid-chat')) {
      profile.notes.push('Dropped out mid-chat');
    }
  }

  const explicitNights = extractDurationNights(ordered);
  const windowNights = nightsBetween(candidateWindowStart, candidateWindowEnd);
  const durationNights = explicitNights ?? Math.max(1, Math.min(windowNights, 7));

  /* ---- open questions ---------------------------------------------------- */
  const unresolvedQuestions: string[] = [];
  for (const withdrawal of withdrawals) {
    unresolvedQuestions.push(
      `${withdrawal.participant} dropped out mid-chat — confirm the plan without them (or refund their share).`,
    );
  }
  if (destinations.filter((d) => d.supporters.length > 0).length > 1) {
    unresolvedQuestions.push(
      `Destination still split: ${destinations
        .filter((d) => d.supporters.length > 0)
        .slice(0, 3)
        .map((d) => d.name)
        .join(' vs ')} — needs one vote.`,
    );
  }
  for (const message of ordered) {
    if (unresolvedQuestions.length >= 5) break;
    if (!message.isAgent && /\?\s*$/.test(message.text.trim()) && unresolvedQuestions.length < 5) {
      const trimmed = message.text.trim();
      if (/\b(who|how much|which|where|when|what|confirm|decide|book|pay|ok|can)\b/i.test(trimmed)) {
        unresolvedQuestions.push(`${trimmed} (${message.sender})`);
      }
    }
  }
  const hardCaps = [...participants.values()]
    .map((p) => p.budget)
    .filter((b): b is BudgetConstraint => Boolean(b && b.strictness === 'hard'));
  if (hardCaps.length > 0 && destinations.length > 0) {
    const cheapest = Math.min(...hardCaps.map((b) => b.maxSgd));
    unresolvedQuestions.push(
      `Confirm the all-in cost per person stays under the tightest hard cap (SGD ${cheapest} from ${hardCaps.find((b) => b.maxSgd === cheapest)?.participant}).`,
    );
  }
  const halalPeople = [...participants.values()].filter((p) =>
    p.dietary.some((d) => /halal/i.test(d.requirement)),
  ).length;
  const veganPeople = [...participants.values()].filter((p) =>
    p.dietary.some((d) => /vegan/i.test(d.requirement)),
  ).length;
  if (halalPeople > 0) {
    unresolvedQuestions.push('Lock halal-certified restaurants / prayer-time gaps into the itinerary.');
  }
  if (veganPeople > 0) {
    unresolvedQuestions.push('Confirm vegan-friendly options near every stay (not just the city centre).');
  }

  /* ---- title ------------------------------------------------------------- */
  const topDestination = destinations[0]?.name;
  const tripTitle =
    options.tripTitleHint ||
    (topDestination
      ? `${topDestination} · ${durationNights}N${durationNights + 1}D group trip`
      : 'Group trip');

  return {
    tripTitle,
    durationNights,
    candidateWindowStart,
    candidateWindowEnd,
    participants: [...participants.values()],
    destinations,
    overrides,
    unresolvedQuestions: [...new Set(unresolvedQuestions)].slice(0, 6),
    engine: 'local-fallback',
    modelUsed: 'jiosync-local-extraction-v1',
    extractedAt: nowIso(),
  };
}

/* ========================================================================== */
/* Gemini engine                                                             */
/* ========================================================================== */

function transcriptOf(messages: ChatMessage[]): string {
  return messages
    .map((m) => {
      const stamp = m.timestamp.replace('T', ' ').slice(0, 16);
      const media = m.media?.transcript
        ? ` [voice note transcript: ${m.media.transcript}]`
        : m.media?.caption
          ? ` [image: ${m.media.caption}]`
          : '';
      return `[${m.id}] ${stamp} ${m.sender}:${media} ${m.text}`;
    })
    .join('\n');
}

const EXTRACTION_SYSTEM_PROMPT = `You are JioSync's trip-constraint extractor for Singaporean group chats.
Read a messy Telegram export and return ONE JSON object describing every constraint in it.

Rules:
1. Extract ALL participants. Every constraint must cite the message it came from.
2. A Citation is exactly { "messageId": "<id from the transcript>", "sender": "...", "timestamp": "...", "quote": "<VERBATIM substring of that message>" }.
   NEVER invent a messageId. Quote must be copied character-for-character from the message —
   no added ellipsis, no paraphrase, no re-punctuation. It must also start at the beginning of
   a word (ideally the start of a sentence) and end at the end of a word: never quote a
   half-word fragment at either end.
3. DATES: one DateConstraint per stated availability. Use ISO dates (YYYY-MM-DD).
   If someone changes their mind ("actually I can do...", "ignore my earlier message"),
   keep BOTH rows and set the earlier row's "supersededBy" to the id of the later, winning row.
   status is one of "available" | "unavailable" | "prefer_avoid".
4. BUDGETS: SGD ceilings. "hard" = will not join if exceeded, "soft" = strong preference.
   Set includesFlights true only when the ceiling covers return airfare.
   When a ceiling is raised/lowered, put the old number in "previousMaxSgd".
5. DIETARY: halal, vegan, vegetarian, allergies, "no shellfish", "nut allergy".
   strictness "hard" for religious obligation or allergy, "soft" for preference.
6. PACE: "chill" | "balanced" | "packed" per participant.
7. DESTINATIONS: every destination floated, with rough SIN economics in SGD
   (estFlightSgd — 0 when reached by bus/ferry/car, estNightlyStaySgd, estDailySpendSgd),
   halalFriendly, veganFriendly, tags, supporters, objectors.
8. OVERRIDES: one record per mind change (field: dates|budget|destination|dietary|pace)
   with previousValue, newValue and both citations.
9. UNRESOLVED QUESTIONS: things the chat left open that a human must still answer.
10. durationNights and the candidate window: infer the shortest trip that satisfies most people.

Return JSON ONLY, no markdown, matching exactly:
{
  "tripTitle": string,
  "durationNights": number,
  "candidateWindowStart": "YYYY-MM-DD",
  "candidateWindowEnd": "YYYY-MM-DD",
  "participants": [{
    "name": string, "color": "#rrggbb", "initials": "AB",
    "budget": { "participant": string, "maxSgd": number, "strictness": "hard"|"soft", "includesFlights": boolean, "note": string, "previousMaxSgd": number, "citation": Citation },
    "dietary": [{ "participant": string, "requirement": string, "strictness": "hard"|"soft", "citation": Citation }],
    "pace": { "value": "chill"|"balanced"|"packed", "citation": Citation },
    "dateConstraints": [{ "id": string, "participant": string, "startDate": string, "endDate": string, "status": string, "reason": string, "supersededBy": string, "citation": Citation }],
    "destinationVotes": [string],
    "notes": [string]
  }],
  "destinations": [{ "name": string, "country": string, "estFlightSgd": number, "estNightlyStaySgd": number, "estDailySpendSgd": number, "halalFriendly": boolean, "veganFriendly": boolean, "tags": [string], "supporters": [string], "objectors": [string], "citations": [Citation] }],
  "overrides": [{ "participant": string, "field": "dates"|"budget"|"destination"|"dietary"|"pace", "previousValue": string, "newValue": string, "oldCitation": Citation, "newCitation": Citation }],
  "unresolvedQuestions": [string]
}`;

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Coerce a model-supplied citation into one that points at a real message. */
function sanitizeCitation(
  raw: unknown,
  byId: Map<string, ChatMessage>,
  bySender: Map<string, ChatMessage>,
  index: number,
): Citation {
  const obj = asObject(raw) ?? {};
  const claimedId = asString(obj.messageId);
  const claimedSender = asString(obj.sender);
  let message = byId.get(claimedId);
  if (!message && claimedSender) {
    const pool = bySender.get(claimedSender.toLowerCase());
    if (pool) message = pool;
  }
  if (!message) message = [...byId.values()][Math.min(index, byId.size - 1)];
  const quoteRaw = asString(obj.quote);
  let quote = quoteRaw;
  if (message) {
    const at = quoteRaw ? message.text.indexOf(quoteRaw) : -1;
    if (at >= 0) {
      // Exact substring — keep it, but never let the model's own half-word
      // edges through: re-snap both ends to whole words inside the source text.
      quote = snippetFrom(message.text, at, at + quoteRaw.length);
    } else {
      // Hallucinated / paraphrased quote: fall back to a real, word-aligned
      // head of the message so `text.includes(quote)` still holds.
      quote = headOf(message.text, 90);
    }
  }
  return {
    messageId: message?.id ?? 'unknown',
    sender: message?.sender ?? claimedSender ?? 'unknown',
    timestamp: message?.timestamp ?? nowIso(),
    quote,
  };
}

function sanitizeStatus(value: unknown): DateAvailabilityStatus {
  const v = asString(value).toLowerCase();
  if (v.includes('unavail') || v.includes('cannot') || v.includes('block')) return 'unavailable';
  if (v.includes('avoid') || v.includes('prefer')) return 'prefer_avoid';
  return 'available';
}

/** Validate + repair a Gemini extraction payload into a legal ExtractedTripState. */
export function sanitizeExtractedState(
  raw: unknown,
  messages: ChatMessage[],
  modelUsed: string,
  tripTitleHint?: string,
): ExtractedTripState {
  const root = asObject(raw) ?? {};
  const byId = new Map(messages.map((m) => [m.id, m]));
  const bySender = new Map<string, ChatMessage>();
  for (const m of messages) {
    if (!bySender.has(m.sender.toLowerCase())) bySender.set(m.sender.toLowerCase(), m);
  }
  const fallbackMessage = messages[0];

  const seenParticipants = new Set<string>();
  const participants: ParticipantProfile[] = [];
  let colorIndex = 0;

  for (const rawProfile of asArray(root.participants)) {
    const profileObj = asObject(rawProfile);
    if (!profileObj) continue;
    const name = asString(profileObj.name).trim();
    if (!name || seenParticipants.has(name.toLowerCase())) continue;
    seenParticipants.add(name.toLowerCase());

    const profile: ParticipantProfile = {
      name,
      color: /^#[0-9a-f]{6}$/i.test(asString(profileObj.color))
        ? asString(profileObj.color)
        : PALETTE[colorIndex % PALETTE.length],
      initials: asString(profileObj.initials) || initialsOf(name),
      dietary: [],
      dateConstraints: [],
      destinationVotes: asArray(profileObj.destinationVotes).map((v) => asString(v)).filter(Boolean),
      notes: asArray(profileObj.notes).map((v) => asString(v)).filter(Boolean),
    };
    colorIndex += 1;

    const budgetObj = asObject(profileObj.budget);
    if (budgetObj) {
      const maxSgd = asNumber(budgetObj.maxSgd, 0);
      // Malformed-model defence: NaN, zero, negatives and absurd ceilings are
      // dropped rather than fed to the solver.
      if (
        Number.isFinite(maxSgd) &&
        maxSgd >= MIN_PLAUSIBLE_BUDGET_SGD &&
        maxSgd <= MAX_PLAUSIBLE_BUDGET_SGD
      ) {
        const budget: BudgetConstraint = {
          participant: asString(budgetObj.participant) || name,
          maxSgd,
          strictness: asString(budgetObj.strictness).toLowerCase() === 'soft' ? 'soft' : 'hard',
          includesFlights: Boolean(budgetObj.includesFlights),
          citation: sanitizeCitation(budgetObj.citation, byId, bySender, 0),
        };
        const note = asString(budgetObj.note);
        if (note) budget.note = note;
        const previous = asNumber(budgetObj.previousMaxSgd, 0);
        if (
          Number.isFinite(previous) &&
          previous > 0 &&
          previous <= MAX_PLAUSIBLE_BUDGET_SGD &&
          previous !== maxSgd
        ) {
          budget.previousMaxSgd = previous;
        }
        profile.budget = budget;
      }
    }

    for (const rawDiet of asArray(profileObj.dietary)) {
      const dietObj = asObject(rawDiet);
      if (!dietObj) continue;
      const requirement = asString(dietObj.requirement).trim();
      if (!requirement) continue;
      const entry: DietaryConstraint = {
        participant: asString(dietObj.participant) || name,
        requirement,
        strictness: asString(dietObj.strictness).toLowerCase() === 'soft' ? 'soft' : 'hard',
        citation: sanitizeCitation(dietObj.citation, byId, bySender, 0),
      };
      profile.dietary.push(entry);
    }

    const paceObj = asObject(profileObj.pace);
    if (paceObj) {
      const value = asString(paceObj.value).toLowerCase();
      if (value === 'chill' || value === 'packed' || value === 'balanced') {
        profile.pace = {
          value,
          citation: sanitizeCitation(paceObj.citation, byId, bySender, 0),
        };
      }
    }

    for (const rawDate of asArray(profileObj.dateConstraints)) {
      const dateObj = asObject(rawDate);
      if (!dateObj) continue;
      const startDate = asString(dateObj.startDate);
      const endDate = asString(dateObj.endDate) || startDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) continue;
      const citation = sanitizeCitation(dateObj.citation, byId, bySender, 0);
      const constraint: DateConstraint = {
        id: asString(dateObj.id) || `${name}-${startDate}-${endDate}`,
        participant: asString(dateObj.participant) || name,
        startDate,
        endDate: endDate < startDate ? startDate : endDate,
        status: sanitizeStatus(dateObj.status),
        citation,
      };
      const reason = asString(dateObj.reason);
      if (reason) constraint.reason = reason;
      const supersededBy = asString(dateObj.supersededBy);
      if (supersededBy && supersededBy !== constraint.id) constraint.supersededBy = supersededBy;
      profile.dateConstraints.push(constraint);
    }

    participants.push(profile);
  }

  // Guarantee we always have at least the speakers of the chat.
  if (participants.length === 0) {
    for (const message of messages) {
      if (message.isAgent || seenParticipants.has(message.sender.toLowerCase())) continue;
      seenParticipants.add(message.sender.toLowerCase());
      participants.push({
        name: message.sender,
        color: PALETTE[colorIndex % PALETTE.length],
        initials: initialsOf(message.sender),
        dietary: [],
        dateConstraints: [],
        destinationVotes: [],
        notes: [],
      });
      colorIndex += 1;
    }
  }

  const destinations: DestinationOption[] = [];
  for (const rawDest of asArray(root.destinations)) {
    const destObj = asObject(rawDest);
    if (!destObj) continue;
    const name = asString(destObj.name).trim();
    if (!name) continue;
    const option: DestinationOption = {
      name,
      country: asString(destObj.country, 'Unknown'),
      estFlightSgd: asNumber(destObj.estFlightSgd, 0),
      estNightlyStaySgd: asNumber(destObj.estNightlyStaySgd, 0),
      estDailySpendSgd: asNumber(destObj.estDailySpendSgd, 0),
      halalFriendly: Boolean(destObj.halalFriendly),
      veganFriendly: Boolean(destObj.veganFriendly),
      tags: asArray(destObj.tags).map((t) => asString(t)).filter(Boolean),
      supporters: asArray(destObj.supporters).map((s) => asString(s)).filter(Boolean),
      objectors: asArray(destObj.objectors).map((s) => asString(s)).filter(Boolean),
      citations: asArray(destObj.citations).map((c, i) =>
        sanitizeCitation(c, byId, bySender, i),
      ),
    };
    destinations.push(option);
  }

  const overrides: OverrideRecord[] = [];
  for (const rawOverride of asArray(root.overrides)) {
    const obj = asObject(rawOverride);
    if (!obj) continue;
    const field = asString(obj.field);
    if (!['dates', 'budget', 'destination', 'dietary', 'pace'].includes(field)) continue;
    overrides.push({
      participant: asString(obj.participant, 'Group'),
      field: field as OverrideRecord['field'],
      previousValue: asString(obj.previousValue),
      newValue: asString(obj.newValue),
      oldCitation: sanitizeCitation(obj.oldCitation, byId, bySender, 0),
      newCitation: sanitizeCitation(obj.newCitation, byId, bySender, 1),
    });
  }

  const unresolvedQuestions = asArray(root.unresolvedQuestions)
    .map((q) => asString(q))
    .filter(Boolean)
    .slice(0, 8);

  const startDates = participants
    .flatMap((p) => p.dateConstraints)
    .map((c) => c.startDate)
    .sort();
  const endDates = participants
    .flatMap((p) => p.dateConstraints)
    .map((c) => c.endDate)
    .sort();

  return {
    tripTitle: asString(root.tripTitle) || tripTitleHint || 'Group trip',
    durationNights: Math.max(1, asNumber(root.durationNights, 3)),
    candidateWindowStart: /^\d{4}-\d{2}-\d{2}$/.test(asString(root.candidateWindowStart))
      ? asString(root.candidateWindowStart)
      : (startDates[0] ?? fallbackMessage?.timestamp.slice(0, 10) ?? '2026-04-16'),
    candidateWindowEnd: /^\d{4}-\d{2}-\d{2}$/.test(asString(root.candidateWindowEnd))
      ? asString(root.candidateWindowEnd)
      : (endDates[endDates.length - 1] ?? asString(root.candidateWindowStart, '2026-04-16')),
    participants,
    destinations,
    overrides,
    unresolvedQuestions,
    engine: 'gemini',
    modelUsed,
    extractedAt: nowIso(),
  };
}

async function extractWithGemini(
  messages: ChatMessage[],
  apiKey: string,
  options: ExtractOptions,
): Promise<ExtractedTripState> {
  const client = createClient(apiKey);
  const userPrompt = [
    options.tripTitleHint ? `Group title: ${options.tripTitleHint}` : null,
    'Extract every constraint from this Telegram export. Today is 2026; treat the year in each timestamp as the planning year.',
    '',
    'TRANSCRIPT (each line starts with the exact messageId you must cite):',
    transcriptOf(messages),
  ]
    .filter(Boolean)
    .join('\n');

  let lastError: unknown = null;
  for (const model of GEMINI_MODEL_CHAIN) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        config: {
          responseMimeType: 'application/json',
          // Extraction is a reading task, not a reasoning task: pin the
          // thinking depth so a 200-message chat stays inside Cloud Run's
          // request budget. `thinkingLevel` only — `thinkingBudget` is
          // deprecated and rejected by Gemini 3.5+ models.
          thinkingConfig: EXTRACTION_THINKING_CONFIG,
          // Low temperature only nudges wording. It does NOT make extraction
          // deterministic — every number the plan rests on is decided by
          // shared/solver.ts, which has no model calls at all.
          temperature: 0.15,
          systemInstruction: EXTRACTION_SYSTEM_PROMPT,
        },
      });
      const text = response.text ?? '';
      if (!text.trim()) throw new Error(`${model} returned an empty response`);
      const parsed = JSON.parse(text) as unknown;
      return sanitizeExtractedState(parsed, messages, model, options.tripTitleHint);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini extraction failed');
}

/* ========================================================================== */
/* Public API                                                                */
/* ========================================================================== */

/**
 * Stage 1. Gemini when a key is available, deterministic local engine otherwise.
 * Never throws: a Gemini failure degrades to `engine: 'local-fallback'`.
 */
export async function extractTripState(
  messages: ChatMessage[],
  options: ExtractOptions = {},
): Promise<ExtractedTripState> {
  const apiKey = resolveApiKey(options.apiKey);
  if (apiKey && messages.length > 0) {
    try {
      return await extractWithGemini(messages, apiKey, options);
    } catch (error) {
      console.warn(
        '[jiosync] Gemini extraction failed, using local engine:',
        error instanceof Error ? error.message : error,
      );
    }
  }
  return extractTripStateLocal(messages, options);
}

/* -------------------------------------------------------------------------- */
/* Media understanding (voice notes + screenshots)                            */
/* -------------------------------------------------------------------------- */

/** Result of `analyzeMediaAttachment`. */
export interface MediaAnalysis {
  transcript?: string;
  caption?: string;
  engine: 'gemini' | 'local-fallback';
}

const MEDIA_SYSTEM_PROMPT = `You transcribe and read attachments from Singaporean group chats.
- For AUDIO: return the transcript. Preserve Singlish exactly ("lah", "lei", "one", "sia", "can or not").
  Do not translate, do not clean up, do not add words that were not spoken.
- For IMAGE (flight search screenshots, hotel prices, itineraries): return a caption listing
  airline, route (SIN and destination codes), dates, times, price in the currency shown, and
  baggage. Include exact numbers you can read.
Answer in ONE short paragraph. No preamble, no markdown.`;

/**
 * Transcribe a Telegram voice note or read a screenshot. Falls back to a clean,
 * honest message when no Gemini key is configured.
 */
export async function analyzeMediaAttachment(
  buffer: Buffer,
  mimeType: string,
  kind: 'audio' | 'image',
  apiKey?: string,
): Promise<MediaAnalysis> {
  const key = resolveApiKey(apiKey);
  if (!key) {
    return {
      caption:
        kind === 'audio'
          ? 'Voice note received. Add a GEMINI_API_KEY (or paste your key in the UI) and JioSync will transcribe this with Gemini Audio, Singlish included.'
          : 'Image received. Add a GEMINI_API_KEY (or paste your key in the UI) and Gemini Vision will read flight prices and dates off this screenshot.',
      engine: 'local-fallback',
    };
  }

  const client = createClient(key);
  let lastError: unknown = null;
  for (const model of GEMINI_MODEL_CHAIN) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: buffer.toString('base64'),
                },
              },
              {
                text:
                  kind === 'audio'
                    ? 'Transcribe this Telegram voice note verbatim.'
                    : 'Read this screenshot and report the route, dates and prices.',
              },
            ],
          },
        ],
        config: { systemInstruction: MEDIA_SYSTEM_PROMPT, temperature: 0.1 },
      });
      const text = (response.text ?? '').trim();
      if (!text) continue;
      return kind === 'audio'
        ? { transcript: text, engine: 'gemini' }
        : { caption: text, engine: 'gemini' };
    } catch (error) {
      lastError = error;
    }
  }
  console.warn(
    '[jiosync] Gemini media analysis failed, using local fallback:',
    lastError instanceof Error ? lastError.message : lastError,
  );
  return {
    caption:
      kind === 'audio'
        ? 'Voice note could not be transcribed by Gemini right now — tap to play it in Telegram.'
        : 'Screenshot could not be read by Gemini right now — open the original in Telegram.',
    engine: 'local-fallback',
  };
}