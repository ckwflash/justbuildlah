/* ==========================================================================
 * JioSync — session storage
 * ---------------------------------------------------------------------------
 * In-memory store with a JSON file mirror under `data/sessions/<id>.json`.
 * Memory keeps the API snappy; the files survive a restart locally and give
 * the demo a visible artefact (`ls data/sessions`). On Cloud Run the disk is
 * ephemeral, which is fine because the three sample chats are re-seeded on
 * every boot.
 * ========================================================================== */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type {
  ChatMessage,
  CompromiseProposal,
  ExtractedTripState,
  TripSession,
} from '../../shared/types.js';
import { solveTripConsensus } from '../../shared/solver.js';
import { parseTelegramExport } from '../../shared/telegramParser.js';

import { SAMPLE_TRIPS, type SampleTrip } from '../data/sampleChats.js';
import { extractTripState } from './geminiExtractor.js';

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

/** Lightweight row returned by `GET /api/sessions`. */
export interface SessionSummary {
  id: string;
  name: string;
  description: string;
  messageCount: number;
  participantCount: number;
  readinessScore: number;
  conflictCount: number;
  overrideCount: number;
  engine: ExtractedTripState['engine'];
  bestWindow: string | null;
  topDestination: string | null;
  telegramChatId?: string;
  updatedAt: string;
}

/** Input for creating a session from a raw chat. */
export interface ImportInput {
  name?: string;
  description?: string;
  rawText?: string;
  messages?: ChatMessage[];
  telegramChatId?: string;
  tripTitleHint?: string;
  apiKey?: string;
}

/* -------------------------------------------------------------------------- */
/* Paths                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Where the JSON session mirror lives. `JIOSYNC_DATA_DIR` (set by the Docker
 * image) wins, `DATA_DIR` is kept as a fallback so an older Cloud Run revision
 * or a shell export still points at the same directory, and a bare local run
 * uses ./data/sessions.
 */
const DATA_DIR = path.resolve(
  process.env.JIOSYNC_DATA_DIR?.trim() ||
    process.env.DATA_DIR?.trim() ||
    path.resolve(process.cwd(), 'data', 'sessions'),
);

async function ensureDir(): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
  } catch (error) {
    console.warn('[jiosync] could not create data dir:', error);
  }
}

function fileFor(id: string): string {
  return path.join(DATA_DIR, `${id.replace(/[^a-z0-9-_]/gi, '_')}.json`);
}

function newId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'trip';
  const hash = createHash('sha1').update(`${name}-${Date.now()}-${Math.random()}`).digest('hex').slice(0, 6);
  return `${slug}-${hash}`;
}

/* -------------------------------------------------------------------------- */
/* Store                                                                      */
/* -------------------------------------------------------------------------- */

class TripStore {
  private sessions = new Map<string, TripSession>();
  private seeding: Promise<void> | null = null;

  /** Directory the JSON mirror writes to (exposed for /api/health). */
  get dataDir(): string {
    return DATA_DIR;
  }

  /* ---- persistence ------------------------------------------------------ */

  private async persist(session: TripSession): Promise<void> {
    try {
      await ensureDir();
      await writeFile(fileFor(session.id), JSON.stringify(session, null, 2), 'utf8');
    } catch (error) {
      // Read-only filesystem (Cloud Run) — memory copy still serves the API.
      console.warn('[jiosync] persist failed for', session.id, error);
    }
  }

  /* ---- reads ------------------------------------------------------------ */

  list(): TripSession[] {
    return [...this.sessions.values()].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
  }

  summaries(): SessionSummary[] {
    return this.list().map((session) => ({
      id: session.id,
      name: session.name,
      description: session.description,
      messageCount: session.messages.length,
      participantCount: session.extracted.participants.length,
      readinessScore: session.solved.readinessScore,
      conflictCount: session.solved.conflicts.length,
      overrideCount: session.extracted.overrides.length,
      engine: session.extracted.engine,
      bestWindow: session.solved.bestWindow?.label ?? null,
      topDestination: session.solved.topDestination,
      telegramChatId: session.telegramChatId,
      updatedAt: session.updatedAt,
    }));
  }

  get(id: string): TripSession | undefined {
    return this.sessions.get(id);
  }

  require(id: string): TripSession {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session with id "${id}"`);
    return session;
  }

  findByTelegramChatId(chatId: string): TripSession[] {
    if (!chatId) return [];
    return this.list().filter((session) => session.telegramChatId === chatId);
  }

  delete(id: string): boolean {
    return this.sessions.delete(id);
  }

  /* ---- writes ----------------------------------------------------------- */

  private buildSession(
    input: {
      id: string;
      name: string;
      description: string;
      telegramChatId?: string;
      messages: ChatMessage[];
    },
    extracted: ExtractedTripState,
  ): TripSession {
    return {
      id: input.id,
      name: input.name,
      description: input.description,
      telegramChatId: input.telegramChatId,
      messages: input.messages,
      extracted,
      solved: solveTripConsensus(extracted),
      compromises: [],
      updatedAt: new Date().toISOString(),
    };
  }

  /** Re-run extraction + solving over the messages already in a session. */
  async reanalyze(
    id: string,
    options: { apiKey?: string; tripTitleHint?: string } = {},
  ): Promise<TripSession> {
    const session = this.require(id);
    const extracted = await extractTripState(session.messages, {
      tripTitleHint: options.tripTitleHint ?? session.name,
      apiKey: options.apiKey,
    });
    session.extracted = extracted;
    session.solved = solveTripConsensus(extracted);
    session.compromises = [];
    session.updatedAt = new Date().toISOString();
    await this.persist(session);
    return session;
  }

  async setCompromises(id: string, compromises: CompromiseProposal[]): Promise<TripSession> {
    const session = this.require(id);
    session.compromises = compromises;
    session.updatedAt = new Date().toISOString();
    await this.persist(session);
    return session;
  }

  /** Append an agent line (poll injected into the chat stream, etc.). */
  async appendAgentMessage(id: string, message: ChatMessage): Promise<TripSession> {
    const session = this.require(id);
    session.messages.push(message);
    session.updatedAt = new Date().toISOString();
    await this.persist(session);
    return session;
  }

  /* ---- creation --------------------------------------------------------- */

  async create(input: ImportInput): Promise<TripSession> {
    let messages = input.messages;
    if (!messages && input.rawText) {
      const parsed = parseTelegramExport(input.rawText);
      messages = parsed.messages;
      if (!input.name && parsed.chatName) input.name = parsed.chatName;
    }
    if (!messages || messages.length === 0) {
      throw new Error('Nothing to import — the export contained no messages.');
    }
    const name = input.name?.trim() || 'Imported Telegram chat';
    const description =
      input.description?.trim() ||
      `Imported ${messages.length} messages from ${name}.`;
    const extracted = await extractTripState(messages, {
      tripTitleHint: input.tripTitleHint ?? name,
      apiKey: input.apiKey,
    });
    const session = this.buildSession(
      {
        id: newId(name),
        name,
        description,
        telegramChatId: input.telegramChatId,
        messages,
      },
      extracted,
    );
    this.sessions.set(session.id, session);
    await this.persist(session);
    return session;
  }

  /** Add a message to a session, then re-extract and re-solve. */
  async addMessage(
    id: string,
    message: ChatMessage,
    options: { apiKey?: string } = {},
  ): Promise<TripSession> {
    const session = this.require(id);
    session.messages.push(message);
    const extracted = await extractTripState(session.messages, {
      tripTitleHint: session.name,
      apiKey: options.apiKey,
    });
    session.extracted = extracted;
    session.solved = solveTripConsensus(extracted);
    session.compromises = [];
    session.updatedAt = new Date().toISOString();
    await this.persist(session);
    return session;
  }

  /* ---- seeding ---------------------------------------------------------- */

  /**
   * Load the three bundled demo chats. Deterministic by design: the local
   * engine is used unless SEED_WITH_GEMINI=1, so a cold start never waits on
   * network calls and never depends on quota.
   */
  async seed(options: { force?: boolean; apiKey?: string } = {}): Promise<void> {
    await ensureDir();

    const missing = SAMPLE_TRIPS.filter(
      (trip: SampleTrip) => !this.sessions.has(trip.id),
    );
    if (missing.length === 0 && !options.force) return;

    const useGemini =
      Boolean(options.apiKey) || process.env.SEED_WITH_GEMINI === '1';

    for (const trip of SAMPLE_TRIPS) {
      const existing = this.sessions.get(trip.id);
      if (existing && !options.force && existing.messages.length === trip.messages.length) {
        continue;
      }
      const extracted = await extractTripState(trip.messages, {
        tripTitleHint: trip.name,
        apiKey: useGemini ? (options.apiKey ?? process.env.GEMINI_API_KEY) : undefined,
      });
      const session = this.buildSession(
        {
          id: trip.id,
          name: trip.name,
          description: trip.description,
          telegramChatId: trip.telegramChatId,
          messages: trip.messages,
        },
        extracted,
      );
      this.sessions.set(session.id, session);
      if (!existing) await this.persist(session);
    }

    console.log(
      `[jiosync] seeded ${this.sessions.size} demo session(s) from bundled sample chats (${this.sessions.get(SAMPLE_TRIPS[0].id)?.extracted.engine ?? 'local'})`,
    );
  }

  /**
   * Idempotent boot sequence: seed the samples, then rehydrate anything left
   * on disk from a previous local run.
   */
  async init(): Promise<void> {
    if (this.seeding) return this.seeding;
    this.seeding = (async () => {
      await ensureDir();
      try {
        if (existsSync(DATA_DIR)) {
          const files = readdirSync(DATA_DIR).filter((f) => f.endsWith('.json'));
          for (const file of files) {
            try {
              const raw = await readFile(path.join(DATA_DIR, file), 'utf8');
              const parsed = JSON.parse(raw) as TripSession;
              if (parsed?.id && parsed.messages?.length) this.sessions.set(parsed.id, parsed);
            } catch {
              /* skip corrupt file */
            }
          }
        }
      } catch (error) {
        console.warn('[jiosync] could not read persisted sessions:', error);
      }
      await this.seed();
    })();
    return this.seeding;
  }
}

/** Singleton store used by the HTTP layer. */
export const store = new TripStore();