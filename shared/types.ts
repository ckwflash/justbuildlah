/* ==========================================================================
 * JioSync — shared domain contract
 * ---------------------------------------------------------------------------
 * Single source of truth for every shape that crosses the client/server
 * boundary. The server produces these (via Gemini extraction, then the local
 * constraint solver); the client only renders them. Nothing here imports
 * anything — it must stay dependency-free so both runtimes can use it.
 *
 * Pipeline:
 *   ChatMessage[]            raw Telegram JSON/text export or live Bot webhook
 *     -> ExtractedTripState  structured constraints + provenance citations
 *       -> SolvedConsensus   deterministic solver output (dates, budget,
 *                            conflicts, readiness score)
 *         -> CompromiseProposal[]  Gemini-drafted resolutions + Telegram polls
 *
 * Provenance rule: every extracted constraint carries a `citation` back to the
 * exact source message, and every supersession is recorded in
 * `ExtractedTripState.overrides` so "later message wins" is auditable.
 * ========================================================================== */

/** ISO-8601 calendar date, e.g. "2026-12-18". Always local-to-trip, no time. */
export type ISODate = string;

/** ISO-8601 timestamp with offset, e.g. "2026-12-05T21:14:00+08:00". */
export type ISOTimestamp = string;

/* -------------------------------------------------------------------------- */
/* 1. Source material                                                         */
/* -------------------------------------------------------------------------- */

/**
 * An attachment inside a chat message. Voice notes arrive pre-transcribed
 * (`transcript` is filled by Gemini audio understanding when the engine ran);
 * images may carry an OCR'd or described `caption`.
 */
export interface MessageMedia {
  kind: 'audio' | 'image';
  /** MIME type of the original upload, e.g. "audio/ogg" or "image/jpeg". */
  mimeType: string;
  /** Original filename when known. */
  filename?: string;
  /** Transcript of a voice note. Absent if not yet transcribed. */
  transcript?: string;
  /** Caption / description for an image. */
  caption?: string;
}

/** One chat line. `text` holds voice transcripts folded inline for display. */
export interface ChatMessage {
  id: string;
  /** Display name of the speaker as it appears in the paste. */
  sender: string;
  /** Parsed message time, or the original stamp string if unparseable. */
  timestamp: ISOTimestamp;
  text: string;
  media?: MessageMedia;
  /** True for agent/system lines (e.g. "JioSync: 3 conflicts found"). */
  isAgent?: boolean;
}

/* -------------------------------------------------------------------------- */
/* 2. Provenance                                                              */
/* -------------------------------------------------------------------------- */

/**
 * A pointer back to the message a claim came from. `quote` is a verbatim
 * substring of the source message so the UI can show the evidence inline.
 */
export interface Citation {
  messageId: string;
  sender: string;
  timestamp: ISOTimestamp;
  quote: string;
}

/* -------------------------------------------------------------------------- */
/* 3. Extracted constraints                                                   */
/* -------------------------------------------------------------------------- */

export type DateAvailabilityStatus =
  /** Free to travel for the whole window. */
  | 'available'
  /** Explicitly cannot make it (exam, overseas, work camp...). */
  | 'unavailable'
  /** Could travel but would rather not (tight on savings, prefers other week). */
  | 'prefer_avoid';

/**
 * A participant's availability for one date range. Multiple constraints per
 * person are normal (split windows, then a change of plan). When a later
 * message contradicts an earlier one, the earlier row stays with
 * `supersededBy` set to the id of the winning row.
 */
export interface DateConstraint {
  id: string;
  participant: string;
  startDate: ISODate;
  endDate: ISODate;
  status: DateAvailabilityStatus;
  /** Human-readable why, e.g. "KCAMP final exam 20 Dec". */
  reason?: string;
  citation: Citation;
  /** id of the DateConstraint that overrode this one, if any. */
  supersededBy?: string;
}

/**
 * A spend ceiling. `hard` means the participant will not join if exceeded;
 * `soft` means it is a strong preference the solver should treat as a
 * tradeoff. `includesFlights` controls whether the ceiling covers airfare.
 */
export interface BudgetConstraint {
  participant: string;
  /** All-in ceiling in Singapore dollars. */
  maxSgd: number;
  strictness: 'hard' | 'soft';
  /** Whether the ceiling already accounts for return flights. */
  includesFlights: boolean;
  note?: string;
  citation: Citation;
  /** Earlier ceiling this one replaced, for the override audit trail. */
  previousMaxSgd?: number;
}

export interface DietaryConstraint {
  participant: string;
  /** Free-form requirement: "halal only", "vegan", "no shellfish", "nut allergy". */
  requirement: string;
  /** `hard` = non-negotiable (allergy, religious obligation), `soft` = preference. */
  strictness: 'hard' | 'soft';
  citation: Citation;
}

/** How dense the participant wants the itinerary to be. */
export type PacePreference = 'chill' | 'balanced' | 'packed';

/** A destination the group has floated, with rough per-person economics. */
export interface DestinationOption {
  name: string;
  country: string;
  /** Estimated return airfare from SIN in SGD. */
  estFlightSgd: number;
  /** Estimated hostel/mid hotel rate per night in SGD. */
  estNightlyStaySgd: number;
  /** Estimated food + transport + activities per day in SGD. */
  estDailySpendSgd: number;
  /** Whether halal-certified/muslim-friendly food is easy to find. */
  halalFriendly: boolean;
  /** Whether vegan food is easy to find. */
  veganFriendly: boolean;
  tags: string[];
  /** Participants who endorsed it. */
  supporters: string[];
  /** Participants who pushed back on it. */
  objectors: string[];
  citations: Citation[];
}

/**
 * Audit record for a change of mind between messages. The solver applies the
 * latest value; this list exists so the UI (and the eval suite) can show that
 * "we didn't lose the old preference, we saw it get replaced".
 */
export interface OverrideRecord {
  participant: string;
  field: 'dates' | 'budget' | 'destination' | 'dietary' | 'pace';
  previousValue: string;
  newValue: string;
  oldCitation: Citation;
  newCitation: Citation;
}

/** Everything the extraction stage knows about one person. */
export interface ParticipantProfile {
  name: string;
  /** Stable identity colour (hex) used for chips, grid columns and plots. */
  color: string;
  /** Up to two characters for avatar fallbacks, e.g. "WE". */
  initials: string;
  budget?: BudgetConstraint;
  dietary: DietaryConstraint[];
  pace?: { value: PacePreference; citation: Citation };
  dateConstraints: DateConstraint[];
  /** Destination names this participant has endorsed. */
  destinationVotes: string[];
  /** Loose remarks that didn't fit a structured field ("will drive", "bring drone"). */
  notes: string[];
}

/**
 * Stage-one output: the whole chat folded into structured state. `engine`
 * records whether Gemini produced it or the deterministic local fallback
 * (used when no API key is set, so the demo never dead-ends).
 */
export interface ExtractedTripState {
  tripTitle: string;
  durationNights: number;
  candidateWindowStart: ISODate;
  candidateWindowEnd: ISODate;
  participants: ParticipantProfile[];
  destinations: DestinationOption[];
  overrides: OverrideRecord[];
  /** Questions the chat left open that a human still has to answer. */
  unresolvedQuestions: string[];
  engine: 'gemini' | 'local-fallback';
  modelUsed: string;
  extractedAt: ISOTimestamp;
}

/* -------------------------------------------------------------------------- */
/* 4. Solver output                                                           */
/* -------------------------------------------------------------------------- */

/**
 * One candidate date window scored against the group's availability.
 * `score` is a 0–1 number: blocked participants hurt it hardest, then
 * prefer_avoid participants, with a small bonus for wider attendance.
 */
export interface DateWindowScore {
  startDate: ISODate;
  endDate: ISODate;
  nights: number;
  availableParticipants: string[];
  preferAvoidParticipants: string[];
  /** Participants who are hard-blocked, each with the evidence. */
  blockedParticipants: { name: string; reason: string; citation: Citation }[];
  attendanceCount: number;
  totalParticipants: number;
  /** Normalised 0–1 fitness score. */
  score: number;
  /** Short human label, e.g. "18–20 Dec · everyone in". */
  label: string;
}

/** Group budget feasibility, computed per destination. */
export interface BudgetAnalysis {
  /** Lowest hard cap across the group, or null if nobody declared a hard cap. */
  groupHardCapSgd: number | null;
  /** Lowest soft cap across the group, or null if nobody declared a soft cap. */
  groupSoftCapSgd: number | null;
  /** Participant whose cap binds the group (the cheapest wallet sets the trip). */
  bindingParticipant: string | null;
  perDestination: {
    destination: string;
    totalEstPerPersonSgd: number;
    fitsAllHardCaps: boolean;
    /** Who can't afford it, and by how much. */
    pricedOutParticipants: { name: string; maxSgd: number; shortfallSgd: number }[];
  }[];
}

export type ConflictKind =
  | 'DATE_CLASH'
  | 'BUDGET_EXCEEDED'
  | 'DIETARY_GAP'
  | 'PACE_MISMATCH'
  | 'SPLIT_DESTINATION';

export type ConflictSeverity = 'blocker' | 'warning';

/** A named disagreement the solver found, with the messages that prove it. */
export interface ConflictItem {
  id: string;
  kind: ConflictKind;
  severity: ConflictSeverity;
  title: string;
  summary: string;
  affectedParticipants: string[];
  citations: Citation[];
}

/** The date-grid payload: dates down one axis, participants down the other. */
export interface DateGrid {
  dates: ISODate[];
  /** byParticipant[name][date] -> status (defaults to 'unknown' when unspoken). */
  byParticipant: Record<string, Record<string, { status: DateAvailabilityStatus | 'unknown'; citation?: Citation }>>;
}

/**
 * Stage-two output: the deterministic consensus. `readinessScore` is a
 * weighted 0–100 roll-up of the breakdown, shown as the headline gauge.
 */
export interface SolvedConsensus {
  /** 0–100 composite readiness for a decision. */
  readinessScore: number;
  /** Sub-scores, each 0–100. */
  breakdown: {
    dates: number;
    budget: number;
    destination: number;
    dietary: number;
    /** How settled the group is overall (few overrides, few open questions). */
    alignment: number;
  };
  dateGrid: DateGrid;
  topWindows: DateWindowScore[];
  bestWindow: DateWindowScore | null;
  budgetAnalysis: BudgetAnalysis;
  /** Destination with the best support/feasibility tradeoff, or null if split. */
  topDestination: string | null;
  conflicts: ConflictItem[];
  /** Ready-to-present conclusions, one sentence each. */
  summaryBullets: string[];
}

/* -------------------------------------------------------------------------- */
/* 5. Compromise drafting                                                     */
/* -------------------------------------------------------------------------- */

/** A Google Search grounding result backing a proposal. */
export interface GroundedSource {
  title: string;
  url: string;
}

/**
 * A concrete "here's how we make it work" plan. Cost figures are estimates
 * from the destination economics; drafts are copy-pasteable into the group.
 */
export interface CompromiseProposal {
  id: string;
  title: string;
  destination: string;
  /** Rendered date range label, e.g. "18–20 Dec (3N2D)". */
  dates: string;
  estCostSgd: number;
  /** Conflict ids this proposal resolves. */
  solvesConflicts: string[];
  rationale: string;
  /** What each participant has to give up. */
  tradeoffs: string;
  itineraryPreview: {
    day: string;
    title: string;
    highlights: string[];
    /** How dietary needs are covered on this day. */
    dietaryNote: string;
  }[];
  /** Ready-to-send Telegram poll question for the group. */
  telegramPollDraft: string;
  /** Structured Telegram native poll options (2-10 items for sendPoll). */
  telegramPollOptions: string[];
  /** Ready-to-paste colloquial Singlish nudge to break the deadlock. */
  singlishNudgeDraft: string;
  sources: GroundedSource[];
}

/* -------------------------------------------------------------------------- */
/* 6. Session envelope                                                        */
/* -------------------------------------------------------------------------- */

/**
 * A saved trip: the raw Telegram chat plus every derived stage. Sessions are
 * the unit of persistence and of the REST API (GET/POST /api/sessions/:id).
 */
export interface TripSession {
  id: string;
  name: string;
  description: string;
  /** Optional linked Telegram supergroup/group chat ID for live bot sync. */
  telegramChatId?: string;
  messages: ChatMessage[];
  extracted: ExtractedTripState;
  solved: SolvedConsensus;
  compromises: CompromiseProposal[];
  updatedAt: ISOTimestamp;
}

/* -------------------------------------------------------------------------- */
/* 7. Verification suite (scripts/eval-solver.ts)                             */
/* -------------------------------------------------------------------------- */

/**
 * Result of one assertion against the solver. `expected`/`actual` are kept
 * loose on purpose so the suite can assert on strings, numbers, booleans and
 * nested structures without generics.
 */
export interface EvalCaseResult {
  /** Stable identifier, e.g. "dates/window-ranks-everyone-in-first". */
  id: string;
  /** Fixture chat id this case exercises. */
  fixture: string;
  /** Which stage is under test. */
  stage: 'extract' | 'solve' | 'compromise';
  /** Human-readable assertion. */
  description: string;
  passed: boolean;
  expected: unknown;
  actual: unknown;
  /** Milliseconds the case took. */
  durationMs: number;
  /** Non-fatal notes (warnings, near-misses). */
  message?: string;
}

/** Aggregate outcome of a full `npm run eval`. */
export interface EvalSummary {
  totalCases: number;
  passed: number;
  failed: number;
  /** passed / totalCases in [0, 1]. */
  passRate: number;
  /** Mean per-case duration in ms. */
  meanDurationMs: number;
  /** Slowest case, for spotting flaky or expensive checks. */
  slowestCase: { id: string; durationMs: number } | null;
  /** Every failing case, in run order. */
  failures: EvalCaseResult[];
  /** True when `failed === 0` — the gate used in CI. */
  ok: boolean;
  ranAt: ISOTimestamp;
}