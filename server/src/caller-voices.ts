// Ticket 05 companion lane: distinct neutral caller voices for the four
// authored registration encounters (call-a..call-d).
//
// Contract (docs/scam-gym-distinct-voices.md, scam-gym.md AC7 / user story 6):
//  - SERVER-SIDE ONLY. Never imported by browser code; nothing here is sent
//    to the browser. The voice name travels only server → provider.
//  - No import from mission.ts or any module that holds hiddenTruth: this
//    file cannot see or leak caller truth labels. Encounter ids are opaque.
//  - Every profile is neutral: pace/tone guidance only, no accent, class,
//    gender-stereotype, or "sounds trustworthy/scammy" framing. Voice must
//    never be a recurring truth cue (scam-gym.md "avoid recurring label
//    cues"; voice styles are reused across both call classes across seeds).
//  - getCallerVoice(encounterId, seed?) returns { voice, styleInstruction }.
//    With no seed (the default) the four encounters get four DISTINCT
//    provider voices. With a seed, the assignment rotates so the same
//    encounter does not always wear the same voice across replays.
//  - Voice names are verified against the official Gemini Live API voice
//    list (30 prebuilt voices, case-sensitive) AND smoke-tested live against
//    models/gemini-4-live on 5 Dec 2026 — not guessed. See the doc.

/** The four authored encounter ids this lane maps (opaque, no truth here). */
export type EncounterVoiceId = 'call-a' | 'call-b' | 'call-c' | 'call-d';

/** What the 05 voice adapter consumes; appended to the authored claims. */
export interface CallerVoice {
  /** Prebuilt Gemini Live voice name (case-sensitive), provider-bound. */
  voice: string;
  /** Neutral delivery hint for the caller role, never a truth cue. */
  styleInstruction: string;
}

/**
 * The neutral voice pool. All four names were verified two ways on
 * 5 Dec 2026:
 *  1. Official documentation lists them among the 30 prebuilt Live voices
 *     (voiceConfig.prebuiltVoiceConfig.voiceName, case-sensitive).
 *  2. A short live session per voice against models/gemini-4-live accepted
 *     the name in speechConfig and returned AUDIO (setupComplete + audio).
 * Charon was additionally verified in the ticket04 live smoke
 * (docs/scam-gym-voice-adapter.md).
 */
const VOICE_POOL: readonly string[] = Object.freeze([
  'Charon', // Informative, male — steady, unhurried delivery
  'Kore', // Firm, female — measured, businesslike delivery
  'Puck', // Upbeat, male — light, brisk delivery
  'Aoede', // Breezy, female — relaxed, easygoing delivery
]);

/**
 * Neutral speech-style hints, indexed by pool position. Pace/tone only:
 * no accent, no sociolect, no "polite vs pushy" class stereotype, and
 * nothing that correlates with legitimacy. All four callers are ordinary
 * office-phone voices; only tempo and energy differ slightly.
 */
const STYLE_HINTS: readonly string[] = Object.freeze([
  'Delivery: calm, even pace, neutral informative tone, like a routine office call.',
  'Delivery: measured, businesslike pace, neutral matter-of-fact tone.',
  'Delivery: slightly brisk, friendly pace, neutral light tone.',
  'Delivery: relaxed, unhurried pace, neutral easygoing tone.',
]);

const ENCOUNTER_IDS: readonly EncounterVoiceId[] = Object.freeze([
  'call-a',
  'call-b',
  'call-c',
  'call-d',
]);

/** Deterministic 32-bit FNV-1a over `${seed}\u0000${text}`. */
function hashSeed(text: string, seed: number): number {
  let h = 0x811c9dc5;
  const input = `${seed}\u0000${text}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Seed-rotation helper: returns the rotation offset into the voice pool for
 * a replay seed. offset 0 (no seed / seed 0) is the default assignment where
 * the four encounters get four distinct voices. Any integer seed yields a
 * deterministic offset; a different offset shifts WHICH voice each encounter
 * wears, so a voice is never a stable truth cue across replays.
 */
export function callerVoiceOffset(seed?: number): number {
  if (seed === undefined) return 0;
  if (!Number.isInteger(seed)) {
    throw new TypeError('callerVoiceOffset: seed must be an integer');
  }
  // Hash the encounter-id set (not any label) with the seed; every encounter
  // shares one offset per seed, so the pool stays a permutation of all four.
  return hashSeed(ENCOUNTER_IDS.join('\u0000'), seed) % VOICE_POOL.length;
}

/**
 * Resolve the caller voice for one encounter.
 *
 * @param encounterId - 'call-a'..'call-d' (opaque; no truth is read)
 * @param seed - optional replay seed; rotates the assignment across replays
 * @returns { voice, styleInstruction } for the 05 adapter to forward as
 *   config.voice and append to the authored claims
 * @throws when encounterId is not one of the four authored ids
 */
export function getCallerVoice(encounterId: string, seed?: number): CallerVoice {
  const index = ENCOUNTER_IDS.indexOf(encounterId as EncounterVoiceId);
  if (index === -1) {
    throw new Error(
      `getCallerVoice: unknown encounterId '${encounterId}' (expected call-a..call-d)`,
    );
  }
  const offset = callerVoiceOffset(seed);
  const voice = VOICE_POOL[(index + offset) % VOICE_POOL.length]!;
  const styleInstruction = STYLE_HINTS[(index + offset) % STYLE_HINTS.length]!;
  return { voice, styleInstruction };
}
