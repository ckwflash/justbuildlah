// Ticket06 coaching service: terminal-only integration between the bridge's
// retained voice transcripts and the existing optional coaching module.
//
// Contract (ticket06 brief):
//  - createCoachingService({ resolveMission, getEndedVoiceSessions,
//    generator?, timeoutMs?, clock? }) returns { get, dispose }.
//  - get(missionId) resolves the TRUSTED server MissionView via the injected
//    resolveMission callback and rejects unknown / non-terminal missions
//    BEFORE any model call or any generator invocation. Correctness is never
//    model-judged: the model only paraphrases the authored debrief.
//  - The four-view debrief (mission-results.ts) supplies the authored truth,
//    rationales, classifications, and per-encounter action history, mapped
//    into the existing coaching.CoachingRequest shape.
//  - Transcript spans come ONLY from bridge endedSessions whose missionId
//    matches. Interim spans, dropped-evidence markers, transcript-status
//    texts, non-final spans, and any speaker other than caller|learner are
//    dropped. Only EXACT retained final span text is quotable. Span ids are
//    namespaced by callId so the provider's per-call `sp1` ids can never
//    collide across four calls (ambiguous_transcript is impossible here).
//  - No raw transcripts and no audio are ever logged. The existing coaching
//    bounds (maxTranscriptChars etc.) still apply — this service only maps
//    data, it does not relax the contract.
//  - Terminal results are cached immutably (the returned object is frozen);
//    concurrent get() calls for the same mission share one in-flight promise.
//    The cache is bounded by count and TTL; dispose() clears everything.
//  - Generator defaults to createGeminiCoachingGenerator(); null (no key)
//    or any provider failure degrades to the deterministic authored fallback
//    inside buildCoaching. This service never fabricates quotes and never
//    injects a generator failure into the result — buildCoaching owns all
//    validation and fallback semantics.

import { buildCoaching, CoachingError, type CoachingGenerator, type CoachingRequest, type CoachingResult } from './coaching';
import { createGeminiCoachingGenerator } from './coaching-provider';
import type { MissionView, EncounterId, VerificationRoute } from './mission';
import type { SpeakerKind, ObservedAction, ObservedClassification, EncounterRationale, CoachingTranscriptSpan } from './coaching';
import type { BridgeSessionInfo, BridgeEndReason } from './voice-bridge';
import type { Clock } from './voice-provider';
import { SystemClock } from './voice-provider';

/** Dropped-evidence marker emitted by the voice provider (display status only). */
const DROPPED_EVIDENCE_MARKER = '[final transcript dropped: exceeded max caption length]';

/** Other status-only texts that are transcript status, never quotable speech. */
const STATUS_TEXTS = new Set([
  DROPPED_EVIDENCE_MARKER,
  'transcript unavailable',
  'final transcript dropped',
]);

// ---------------------------------------------------------------------------
// Configuration surface
// ---------------------------------------------------------------------------

export interface CoachingServiceOptions {
  /**
   * Trusted server seam: resolve a mission by id. Returns the full MissionView
   * (including complete + debrief) or null when unknown. This callback owns
   * the terminal guard: the service re-checks the returned view anyway, so a
   * non-terminal mission is rejected before any model call.
   */
  resolveMission(missionId: string): MissionView | null | undefined;
  /**
   * Retended bridge sessions (voice-bridge `endedSessions`), newest last.
   * The service filters to matching missionIds itself.
   */
  getEndedVoiceSessions(): BridgeSessionInfo[];
  /** Injectable coaching generator. Default: the Gemini adapter (null without a key -> fallback). */
  generator?: CoachingGenerator | null;
  /** Coaching deadline in ms, forwarded to buildCoaching. Default: buildCoaching's own 5000. */
  timeoutMs?: number;
  /** Injectable clock for the bounded cache. Default: SystemClock. */
  clock?: Clock;
  /** Max cached terminal results. Default 50 (bounded retention). */
  maxCacheEntries?: number;
  /** Cache TTL in ms. Default 10 minutes. */
  cacheTtlMs?: number;
}

export interface CoachingService {
  /**
   * Terminal-only coaching for one mission. Rejects with CoachingError for
   * unknown missions and non-terminal states (before any model call).
   * Never rejects for generator problems: those degrade to the fallback.
   */
  get(missionId: string): Promise<CoachingResult>;
  /** Clear the cache and in-flight promises. Idempotent. */
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Internal cache entry
// ---------------------------------------------------------------------------

interface CacheEntry {
  result: CoachingResult;
  cachedAtMs: number;
}

const DEFAULT_MAX_CACHE_ENTRIES = 50;
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;

// ---------------------------------------------------------------------------
// Mapping helpers
// ---------------------------------------------------------------------------

/** Map the four-view debrief to the authored coaching inputs. */
function mapDebriefToEncounters(view: MissionView): EncounterRationale[] {
  const debrief = view.debrief;
  if (!debrief) return [];
  return debrief.classifications.perEncounter.map((c) => ({
    encounterId: c.encounterId as string,
    truth: c.truth,
    rationale: c.rationale,
  }));
}

function mapDebriefToClassifications(view: MissionView): ObservedClassification[] {
  const debrief = view.debrief;
  if (!debrief) return [];
  // Unclassified is the ABSENCE of a learner judgment, not an 'unsure'
  // judgment — inventing an unsure label would fabricate coachable behavior.
  // Omit those rows entirely; the coach reads what was actually said.
  return debrief.classifications.perEncounter
    .filter((c) => c.finalLabel !== 'unclassified')
    .map((c) => ({
      encounterId: c.encounterId as string,
      label: c.finalLabel as 'likely_legitimate' | 'likely_scam' | 'unsure',
    }));
}

function mapDebriefToActions(view: MissionView): ObservedAction[] {
  const debrief = view.debrief;
  if (!debrief) return [];
  const actions: ObservedAction[] = [];
  for (const evidence of debrief.evidence.perEncounter) {
    for (const outcome of evidence.actionHistory) {
      actions.push({
        encounterId: evidence.encounterId as string,
        action: outcome.action,
        verificationRoute: outcome.verificationRoute,
      });
    }
  }
  return actions;
}

/**
 * Filter + flatten the bridge's retained ended sessions into quotable final
 * spans, namespaced by callId. Display markers, transcript-status texts,
 * interim spans, and unknown speakers never survive.
 */
function collectTranscriptSpans(
  sessions: BridgeSessionInfo[],
): CoachingTranscriptSpan[] {
  const spans: CoachingTranscriptSpan[] = [];
  for (const session of sessions) {
    // session.callId is the bridge's per-mission call id (call-1, call-2, …);
    // it is NOT an encounterId, so it must not be filtered against encounter
    // ids. The service owner's missionId filter above is the trusted match —
    // any session retained for this mission belongs in the transcript.
    for (const span of session.transcript) {
      if (!span.final) continue; // interim: never quotable, never mapped
      if (typeof span.text !== 'string' || span.text.length === 0) continue;
      if (STATUS_TEXTS.has(span.text)) continue; // dropped-evidence / status marker
      const speaker = span.speaker;
      if (speaker !== 'caller' && speaker !== 'learner') continue; // unknown/absent speaker
      // Namespace the span id by callId: the provider re-uses `sp1` per call,
      // so an un-namespaced id could point at four different texts and the
      // quote validator would then (correctly) reject the whole transcript.
      const namespacedId = `${session.callId}:${span.spanId ?? 'unnamed'}`;
      spans.push({
        callId: session.callId,
        speaker,
        spanId: namespacedId,
        text: span.text,
        final: true,
      });
    }
  }
  return spans;
}

// ---------------------------------------------------------------------------
// createCoachingService
// ---------------------------------------------------------------------------

export function createCoachingService(options: CoachingServiceOptions): CoachingService {
  const clock = options.clock ?? new SystemClock();
  const maxCacheEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;

  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<CoachingResult>>();
  const timers: unknown[] = [];
  let disposed = false;

  function pruneExpired(nowMs: number): void {
    for (const [id, entry] of cache) {
      if (nowMs - entry.cachedAtMs > cacheTtlMs) cache.delete(id);
    }
    while (cache.size > maxCacheEntries) {
      // Evict the oldest entry (insertion order) — bounded retention.
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  async function compute(missionId: string): Promise<CoachingResult> {
    // Terminal guard BEFORE any model call: unknown or non-terminal missions
    // are rejected here, never sent to a generator.
    const view = options.resolveMission(missionId);
    if (!view || view.missionId !== missionId) {
      throw new CoachingError(`unknown mission: ${missionId}`);
    }
    if (view.state !== 'complete' || !view.debrief) {
      // Non-terminal (briefing/running) or a defensive MissionView that
      // claims complete without a debrief result.
      throw new CoachingError(`coaching is only available on a terminal mission: ${missionId}`);
    }
    const debrief = view.debrief;;

    const encounterRationales = mapDebriefToEncounters(view);
    const classifications = mapDebriefToClassifications(view);
    const actions = mapDebriefToActions(view);

    // Retained final spans only, from ended sessions whose missionId matches.
    const endedSessions = options
      .getEndedVoiceSessions()
      .filter((s) => s.missionId === missionId);
    const transcript = collectTranscriptSpans(endedSessions);

    const request: CoachingRequest = {
      missionId,
      terminal: debrief.terminal,
      encounters: encounterRationales,
      classifications,
      actions,
      transcript,
    };

    // Optional injected generator. When absent, default to the Gemini
    // adapter, which is null without a runtime key — buildCoaching then
    // degrades to the authored fallback with no quotes.
    const injected = options.generator;
    const generator = injected !== undefined ? injected : createGeminiCoachingGenerator();
    const generatorOption = generator ?? undefined;

    const result = await buildCoaching(request, {
      ...(generatorOption !== undefined ? { generator: generatorOption } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
    // Immutable terminal result: callers cannot mutate the cached object.
    return Object.freeze(result);
  }

  async function get(missionId: string): Promise<CoachingResult> {
    if (disposed) {
      throw new CoachingError('coaching service disposed');
    }
    if (typeof missionId !== 'string' || missionId.length === 0) {
      throw new CoachingError('missionId is required');
    }
    const nowMs = clock.now();
    pruneExpired(nowMs);
    const cached = cache.get(missionId);
    if (cached) return cached.result;
    const pending = inFlight.get(missionId);
    if (pending) return pending; // concurrent requests share one promise
    const promise = compute(missionId)
      .then((result) => {
        if (disposed) return result;
        cache.set(missionId, { result, cachedAtMs: clock.now() });
        inFlight.delete(missionId);
        // Bound AFTER insert: a fresh result can push the cache past its cap
        // before the next get() call, so prune here too, not only on read.
        pruneExpired(clock.now());
        return result;
      })
      .catch((error: unknown) => {
        inFlight.delete(missionId);
        throw error;
      });
    inFlight.set(missionId, promise);
    return promise;
  }

  function dispose(): void {
    disposed = true;
    cache.clear();
    inFlight.clear();
    for (const t of timers) {
      clock.clearTimeout(t);
    }
    timers.length = 0;
  }

  return { get, dispose };
}

// Re-exported for the HTTP layer owner (ticket05 integration): the neutral
// route can surface these without importing the module's internals.
export type { CoachingResult };
export { CoachingError };
