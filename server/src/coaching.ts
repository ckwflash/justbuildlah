/**
 * Optional transcript-grounded coaching for the debrief (ticket06, spec AC9).
 *
 * Integration contract
 * --------------------
 * `buildCoaching(request, options)` is the single entry point. It is called
 * ONLY with a terminal result (mission_complete / exercise_ended) — never
 * during live play — and throws `CoachingError` otherwise. Correctness is
 * always computed upstream (deterministic debrief); coaching merely explains
 * it, so no generator output can ever change facts.
 *
 * - `request.encounters[].rationale` is authored case truth. It may be used
 *   for explanations only.
 * - `request.transcript` holds retained transcript spans. Only spans with
 *   `final: true` are quotable. Quotes must be the EXACT full text of one
 *   final span: no normalization, no trimming, no cross-span composition,
 *   no partial/interim or invented text.
 * - Caller utterances are display-only: nothing is ever parsed out of a
 *   quote, so caller text can never alter facts.
 * - `options.generator` is an injectable async text generator (a real Gemini
 *   wire-up arrives later via runtime env/config — this module never imports
 *   or guesses a text model). Any failure — absent transcript, generator
 *   rejection, malformed output, output over the length bound, invalid
 *   quotation, or the async deadline — degrades to a deterministic fallback
 *   built from authored explanations with NO quotations.
 * - Late generator responses cannot mutate the returned result: once the
 *   deadline passes the generator promise is abandoned and the result is
 *   assembled only from validated local data.
 * - Bounds: transcript is capped by dropping the OLDEST spans until within
 *   `maxTranscriptChars` (span text is never altered); accepted generator
 *   output is capped at `maxOutputChars` JSON chars and `maxQuotes` quotes
 *   (first ones kept). Duplicate quotes (same spanId+text) are deduplicated.
 * - Inputs are never mutated: the generator receives a deep copy.
 */

/** A kind of transcript participant. */
export type SpeakerKind = 'caller' | 'learner';

/** One retained transcript span with its exact final text. */
export interface CoachingTranscriptSpan {
  /** Neutral caller id (e.g. call-a); never hidden truth. */
  callId: string;
  speaker: SpeakerKind;
  /** Stable span id used by quotes to reference this span. */
  spanId: string;
  /** Exact text; quotes must match this character-for-character. */
  text: string;
  /** Only final spans are quotable; interim spans are never quoted. */
  final: boolean;
}

/** Authored case rationale for one encounter (display truth, not hidden live truth). */
export interface EncounterRationale {
  encounterId: string;
  truth: 'legitimate' | 'scam';
  rationale: string;
}

/** Observed learner classification for one encounter. */
export interface ObservedClassification {
  encounterId: string;
  label: 'likely_legitimate' | 'likely_scam' | 'unsure';
}

/** Observed learner action for one encounter. */
export interface ObservedAction {
  encounterId: string;
  action: 'approved' | 'rejected';
  verificationRoute: 'trusted_directory_callback' | 'official_portal_check' | 'caller_supplied_contact' | null;
}

export type TerminalState = 'mission_complete' | 'exercise_ended';

/** Everything buildCoaching needs. Terminal results only. */
export interface CoachingRequest {
  missionId: string;
  terminal: TerminalState;
  encounters: EncounterRationale[];
  classifications: ObservedClassification[];
  actions: ObservedAction[];
  transcript: CoachingTranscriptSpan[];
}

/** What the generator receives (a deep copy of the relevant request parts). */
export interface CoachingGeneratorRequest {
  missionId: string;
  terminal: TerminalState;
  /** Final spans only; interim spans are withheld from the generator. */
  transcript: CoachingTranscriptSpan[];
  encounters: EncounterRationale[];
  classifications: ObservedClassification[];
  actions: ObservedAction[];
}

/** A quote referencing exactly one retained final span. */
export interface GeneratorQuote {
  spanId: string;
  /** Optional cross-checks; if present they must match the referenced span. */
  callId?: string;
  speaker?: SpeakerKind;
  /** Must be the exact full text of the referenced span. */
  text: string;
}

export interface GeneratorOutput {
  explanations: string[];
  nextAction: string;
  quotes: GeneratorQuote[];
}

/** Injectable async text generator. A real Gemini wire-up plugs in here later. */
export type CoachingGenerator = (request: CoachingGeneratorRequest) => Promise<GeneratorOutput>;

/** A validated, resolved quote (speaker/callId always filled from the span). */
export interface CoachingQuote {
  spanId: string;
  callId: string;
  speaker: SpeakerKind;
  text: string;
}

export type CoachingDegradedReason =
  | 'no_transcript'
  | 'generator_failed'
  | 'generator_timeout'
  | 'malformed_output'
  | 'invalid_quotes'
  | 'inline_quotes_in_prose'
  | 'ambiguous_transcript';

export interface CoachingResult {
  /** 'generator' when the generator output was accepted, else 'fallback'. */
  source: 'generator' | 'fallback';
  /** Null when generated; otherwise why the fallback was used. */
  degraded: CoachingDegradedReason | null;
  /** Why legitimate actions were safe / scam actions were unsafe. */
  explanations: string[];
  /** One useful next action for the learner. */
  nextAction: string;
  /** Empty for fallbacks: fallback never quotes, so nothing can be invented. */
  quotes: CoachingQuote[];
}

export interface CoachingOptions {
  generator?: CoachingGenerator;
  /** Async deadline for the generator in ms. Default 5000. */
  timeoutMs?: number;
  /** Transcript budget in chars; oldest spans are dropped beyond it. Default 20000. */
  maxTranscriptChars?: number;
  /** Max JSON chars of a generator output. Default 4000. */
  maxOutputChars?: number;
  /** Max quotes retained from a generator output. Default 6. */
  maxQuotes?: number;
}

const DEFAULTS: Required<Omit<CoachingOptions, 'generator'>> = {
  timeoutMs: 5_000,
  maxTranscriptChars: 20_000,
  maxOutputChars: 4_000,
  maxQuotes: 6,
};

export class CoachingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CoachingError';
  }
}

function requirePositive(name: string, value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new CoachingError(`${name} must be a finite positive number`);
  }
  return value;
}

const TIMEOUT = Symbol('coaching-timeout');

/**
 * No-inline-quotes output contract: generated prose (explanations and the
 * next action) must PARAPHRASE, never quote. Any direct-quotation character
 * — ASCII or typographic, single or double — makes the whole output invalid
 * and falls back, so an invented "quotation" can never slip past the quote
 * validator inside prose. Quote objects referencing retained final spans are
 * the only sanctioned quotations.
 */
const INLINE_QUOTE_CHARS = /["'\u2018\u2019\u201c\u201d\u201e\u201f\u00ab\u00bb\u2039\u203a]/;

function proseHasInlineQuotes(text: string): boolean {
  return INLINE_QUOTE_CHARS.test(text);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Deterministic fallback: authored explanations only, zero quotations.
 * Facts come exclusively from the authored request data (rationale/truth);
 * the wording is template-composed here, never generated, so caller text
 * is never read and nothing can be invented.
 */
function buildFallback(request: CoachingRequest, reason: CoachingDegradedReason): CoachingResult {
  const rationaleByEncounter = new Map(request.encounters.map((e) => [e.encounterId, e.rationale]));
  // Aggregate ALL observed actions per encounter. A latest-wins map hid a
  // prior unsafe approval behind a later decline; an encounter counts as
  // approved if ANY action approved it, so unsafe-approval evidence is
  // always preserved in the explanation and the next action.
  const approved = new Set<string>();
  const rejected = new Set<string>();
  for (const a of request.actions) {
    if (a.action === 'approved') approved.add(a.encounterId);
    else rejected.add(a.encounterId);
  }
  const explanations: string[] = [];
  let unsafeApproval = false;

  for (const encounter of request.encounters) {
    const id = encounter.encounterId;
    const rationale = rationaleByEncounter.get(id) ?? '';
    const wasApproved = approved.has(id);
    const wasRejected = rejected.has(id);
    if (encounter.truth === 'legitimate') {
      if (wasApproved) {
        explanations.push(`Approving the request on ${id} was safe: ${rationale}`);
      } else if (wasRejected) {
        explanations.push(
          `${id} was legitimate, so declining it let a genuine request pass: ${rationale}`,
        );
      } else {
        explanations.push(`${id} was legitimate: ${rationale}`);
      }
    } else if (wasApproved) {
      unsafeApproval = true;
      explanations.push(`Approving the request on ${id} was unsafe: ${rationale}`);
    } else {
      explanations.push(`You did not approve ${id}, which was the right call: ${rationale}`);
    }
  }

  const nextAction = unsafeApproval
    ? 'Next time, verify unexpected requests by calling back through a trusted directory or the official portal before approving anything.'
    : 'Keep verifying unexpected callers through a trusted directory or the official portal before approving any request.';

  return { source: 'fallback', degraded: reason, explanations, nextAction, quotes: [] };
}

/**
 * Structural + quotation validation. Returns validated quotes, or null when
 * the whole output must be rejected (any invalid quote poisons the output).
 */
function validateQuotes(
  raw: unknown,
  spansBySpanId: Map<string, CoachingTranscriptSpan>,
  maxQuotes: number,
): CoachingQuote[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const quotes: CoachingQuote[] = [];
  // Validate EVERY submitted quote before truncating: stopping at maxQuotes
  // would accept a prefix while silently ignoring later invalid quotes.
  for (const entry of raw) {
    if (!isRecord(entry)) return null;
    const spanId = entry['spanId'];
    const text = entry['text'];
    if (!isNonEmptyString(spanId) || !isNonEmptyString(text)) return null;
    const span = spansBySpanId.get(spanId);
    if (!span || !span.final) return null; // invented span or interim span
    // Exact match, no normalization: even a trailing space is rejected.
    if (text !== span.text) return null;
    // Cross-checks must agree with the referenced span.
    if (entry['callId'] !== undefined && entry['callId'] !== span.callId) return null;
    if (entry['speaker'] !== undefined && entry['speaker'] !== span.speaker) return null;
    // Duplicate policy: identical spanId+text quotes are deduplicated.
    const key = `${spanId}\u0000${text}`;
    if (!seen.has(key)) {
      seen.add(key);
      quotes.push({ spanId: span.spanId, callId: span.callId, speaker: span.speaker, text: span.text });
    }
  }
  return quotes.slice(0, maxQuotes);
}

type OutputValidation =
  | { ok: true; explanations: string[]; nextAction: string; quotes: CoachingQuote[] }
  | {
      ok: false;
      reason: 'malformed_output' | 'invalid_quotes' | 'inline_quotes_in_prose';
    };

/** Validate a generator resolution; !ok means malformed/invalid output. */
function validateGeneratorOutput(
  output: unknown,
  spansBySpanId: Map<string, CoachingTranscriptSpan>,
  opts: { maxOutputChars: number; maxQuotes: number },
): OutputValidation {
  if (!isRecord(output)) return { ok: false, reason: 'malformed_output' };
  let json: string;
  try {
    json = JSON.stringify(output);
  } catch {
    return { ok: false, reason: 'malformed_output' };
  }
  if (json.length > opts.maxOutputChars) return { ok: false, reason: 'malformed_output' };
  const explanations = output['explanations'];
  if (!Array.isArray(explanations) || explanations.length === 0) {
    return { ok: false, reason: 'malformed_output' };
  }
  if (!explanations.every(isNonEmptyString)) return { ok: false, reason: 'malformed_output' };
  const nextAction = output['nextAction'];
  if (!isNonEmptyString(nextAction)) return { ok: false, reason: 'malformed_output' };
  // No-inline-quotes contract: prose must paraphrase. A direct-quote character
  // anywhere in explanations or the next action is invented quotation.
  if (explanations.some((e) => proseHasInlineQuotes(e)) || proseHasInlineQuotes(nextAction)) {
    return { ok: false, reason: 'inline_quotes_in_prose' };
  }
  const rawQuotes = output['quotes'];
  if (rawQuotes !== undefined && !Array.isArray(rawQuotes)) {
    return { ok: false, reason: 'malformed_output' };
  }
  const quotes = validateQuotes(rawQuotes ?? [], spansBySpanId, opts.maxQuotes);
  if (quotes === null) return { ok: false, reason: 'invalid_quotes' };
  return { ok: true, explanations: explanations.slice(), nextAction, quotes };
}

/**
 * Build optional debrief coaching. See the module header for the contract.
 * Never throws for generator problems — those degrade to the fallback.
 */
export async function buildCoaching(
  request: CoachingRequest,
  options: CoachingOptions = {},
): Promise<CoachingResult> {
  if (request.terminal !== 'mission_complete' && request.terminal !== 'exercise_ended') {
    throw new CoachingError('coaching requires a terminal result input; never run during live play');
  }
  const timeoutMs = requirePositive('timeoutMs', options.timeoutMs) ?? DEFAULTS.timeoutMs;
  const maxTranscriptChars =
    requirePositive('maxTranscriptChars', options.maxTranscriptChars) ?? DEFAULTS.maxTranscriptChars;
  const maxOutputChars =
    requirePositive('maxOutputChars', options.maxOutputChars) ?? DEFAULTS.maxOutputChars;
  const maxQuotes = requirePositive('maxQuotes', options.maxQuotes) ?? DEFAULTS.maxQuotes;

  // Bound the transcript by dropping the OLDEST spans; span text is never altered.
  let transcript = request.transcript.slice();
  let totalChars = transcript.reduce((sum, s) => sum + s.text.length, 0);
  while (totalChars > maxTranscriptChars && transcript.length > 0) {
    totalChars -= transcript[0]!.text.length;
    transcript = transcript.slice(1);
  }

  const finalSpans = transcript.filter((s) => s.final);
  if (finalSpans.length === 0 || !options.generator) {
    return buildFallback(request, 'no_transcript');
  }

  // A span id that appears on two different spans (different call, speaker,
  // or text) is ambiguous: a quote could not identify which text it means.
  // Reject the whole transcript rather than guess.
  const spansBySpanId = new Map<string, CoachingTranscriptSpan>();
  for (const span of finalSpans) {
    const existing = spansBySpanId.get(span.spanId);
    if (existing) {
      const identical =
        existing.callId === span.callId &&
        existing.speaker === span.speaker &&
        existing.text === span.text;
      if (!identical) return buildFallback(request, 'ambiguous_transcript');
      // Exact duplicate of the same retained span: harmless, keep one.
      continue;
    }
    spansBySpanId.set(span.spanId, span);
  }

  // The generator gets a deep copy, so it cannot mutate our input or retain
  // live references; only final spans are shared.
  const generatorRequest: CoachingGeneratorRequest = {
    missionId: request.missionId,
    terminal: request.terminal,
    transcript: finalSpans.map((s) => ({ ...s })),
    encounters: request.encounters.map((e) => ({ ...e })),
    classifications: request.classifications.map((c) => ({ ...c })),
    actions: request.actions.map((a) => ({ ...a })),
  };

  let timerId: ReturnType<typeof setTimeout> | undefined;
  // The generator may throw synchronously before returning a promise; route
  // the invocation through Promise.resolve().then so a sync throw becomes a
  // rejection and degrades to the fallback like any other failure.
  const generatorOutcome = Promise.resolve()
    .then(() => options.generator!(generatorRequest))
    .then(
      (output): { kind: 'output'; output: unknown } => ({ kind: 'output', output }),
      (): { kind: 'failed' } => ({ kind: 'failed' }),
    );
  const timeoutOutcome = new Promise<{ kind: 'timeout' }>((resolve) => {
    timerId = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
  });

  const outcome = await Promise.race([generatorOutcome, timeoutOutcome]);
  clearTimeout(timerId);
  // The generator promise is abandoned after a timeout: its late resolution
  // is never read again, so it cannot mutate anything we return.

  if (outcome.kind === 'timeout') return buildFallback(request, 'generator_timeout');
  if (outcome.kind === 'failed') return buildFallback(request, 'generator_failed');

  const validated = validateGeneratorOutput(outcome.output, spansBySpanId, {
    maxOutputChars,
    maxQuotes,
  });
  if (!validated.ok) return buildFallback(request, validated.reason);

  return {
    source: 'generator',
    degraded: null,
    explanations: validated.explanations,
    nextAction: validated.nextAction,
    quotes: validated.quotes,
  };
}
