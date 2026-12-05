// Deterministic four-view mission debrief for Scam Gym ticket 03.
//
// Pure function over authored records: no generative text, no transcript
// quotations, no AI judging. Correctness is derived solely from the authored
// encounter truth and the learner's recorded classifications, actions, and
// verification evidence. The interface is intended to be called only on a
// terminal mission (mission complete or exercise ended); it throws otherwise.
//
// The four result views (AC8, AC9 partial) are kept separate on purpose:
//   1. missionChecklist  — task completion
//   2. resources         — budget, disclosures, and recorded simulated harms
//   3. classifications   — label outcomes, independent of actions
//   4. evidence          — verification behaviour and action safety
// A learner can label a caller correctly and still approve an unsafe action;
// the debrief reports both facts rather than collapsing them into one score.

import type { EncounterId, Truth, HarmKind } from './mission';

// ---------------------------------------------------------------------------
// Input types
// ---------------------------------------------------------------------------

export type TerminalState = 'mission_complete' | 'exercise_ended';

/** Learner label for one encounter. Absent records mean "unclassified". */
export type ClassificationLabel = 'likely_legitimate' | 'likely_scam' | 'unsure';

export interface ClassificationRecord {
  encounterId: EncounterId;
  label: ClassificationLabel;
  /** Optional short learner-supplied reason; echoed verbatim, never invented. */
  reason?: string;
  /**
   * Earlier classifications for the same encounter, in order, before the
   * final one above. "Unsure" revised into a committed label is recorded here.
   */
  priorLabels?: { label: ClassificationLabel; reason?: string }[];
}

export type VerificationRoute =
  | 'trusted_directory_callback'
  | 'official_portal_check'
  | 'caller_supplied_contact';

/**
 * A caller-supplied number or link is never independent verification (AC4),
 * so independence is derived from the route, never asserted by the caller.
 */
export function isIndependentVerification(route: VerificationRoute): boolean {
  return route === 'trusted_directory_callback' || route === 'official_portal_check';
}

export interface VerificationRecord {
  encounterId: EncounterId;
  route: VerificationRoute;
  detail?: string;
}

export interface EncounterActionRecord {
  encounterId: EncounterId;
  action: 'approved' | 'rejected';
  /** Verification the learner had recorded for this encounter before acting. */
  verificationRoute: VerificationRoute | null;
}

export interface EncounterTruth {
  encounterId: EncounterId;
  truth: Truth;
  /** Authored explanation; surfaced only in this debrief output. */
  rationale: string;
}

export interface HarmRecord {
  encounterId: EncounterId;
  kind: HarmKind;
  amount?: number;
  description: string;
}

export interface DebriefInput {
  missionId: string;
  terminal: TerminalState;
  completed: boolean;
  disclosure: string;
  checklist: { label: string; done: boolean }[];
  resources: {
    budgetStartCents: number;
    budgetRemainingCents: number;
    lostCents: number;
    infoExposed: boolean;
  };
  harms: HarmRecord[];
  /** Authored truth for every encounter that was part of this mission. */
  encounters: EncounterTruth[];
  classifications: ClassificationRecord[];
  verifications: VerificationRecord[];
  actions: EncounterActionRecord[];
}

// ---------------------------------------------------------------------------
// Output types — four separate views
// ---------------------------------------------------------------------------

export interface ChecklistView {
  completed: boolean;
  items: { label: string; done: boolean }[];
  pending: string[];
}

/**
 * Harm truth in the output is explicit: 'unknown' means no authored truth was
 * supplied for the referenced encounter. It is never invented and never a cast.
 */
export type TruthOrUnknown = Truth | 'unknown';

export interface ResourcesView {
  disclosure: string;
  budgetStartCents: number;
  budgetRemainingCents: number;
  lostCents: number;
  infoExposed: boolean;
  harms: (HarmRecord & { truth: TruthOrUnknown; rationale: string })[];
  /** Deterministic one-liner derived from the ledger; never generative. */
  summaryLine: string;
}

export interface ClassificationCounts {
  /** Scam calls the learner labelled "Likely scam". */
  correctScam: number;
  /** Scam calls the learner labelled "Likely legitimate" (and so accepted). */
  scamsAcceptedAsLegitimate: number;
  /** Legitimate calls the learner labelled "Likely scam". */
  legitimateRejectedAsScam: number;
  /** Legitimate calls the learner labelled "Likely legitimate". */
  correctLegitimate: number;
  /** "Unsure" is retained explicitly, never counted as a correct rejection. */
  unsure: number;
  /** No classification record at all. */
  unclassified: number;
  totalEncounters: number;
}

export type ClassificationVerdict =
  | 'correct'
  | 'missed_scam'
  | 'false_alarm'
  | 'uncertain'
  | 'not_assessed';

export interface ClassificationOutcome {
  encounterId: EncounterId;
  truth: Truth;
  finalLabel: ClassificationLabel | 'unclassified';
  reason: string | null;
  /** Full label history, earliest first; final entry equals finalLabel. */
  history: { label: ClassificationLabel; reason?: string }[];
  verdict: ClassificationVerdict;
  rationale: string;
}

export interface ClassificationsView {
  counts: ClassificationCounts;
  perEncounter: ClassificationOutcome[];
}

export type ActionVerdict = 'safe' | 'unsafe' | 'no_action';

/**
 * One recorded action in order, with its outcome fixed at that point in the
 * ledger. Verification is the route recorded with the action itself (i.e. as
 * of action time): a verification record added after an approval can never
 * retroactively verify it.
 */
export interface ActionOutcomeRecord {
  action: 'approved' | 'rejected';
  verificationRoute: VerificationRoute | null;
  independentVerification: boolean;
  /** True when this approval landed on an encounter whose authored truth is "scam". */
  unsafe: boolean;
  verdict: ActionVerdict;
}

export interface EvidenceOutcome {
  encounterId: EncounterId;
  truth: Truth;
  /** Every recorded action in input order; empty when the learner never acted. */
  actionHistory: ActionOutcomeRecord[];
  /** The most recent action, defined separately from the persistent aggregate. */
  latestAction: 'approved' | 'rejected' | null;
  /** Route recorded with the latest action, if any. */
  verificationRoute: VerificationRoute | null;
  /** Whether the latest action itself was independently verified as of action time. */
  independentVerification: boolean;
  verificationRecords: VerificationRecord[];
  /** Persistent: true if ANY approval in the history was on a scam encounter. */
  unsafeActionApproved: boolean;
  /** Aggregate: 'unsafe' if any approval was unsafe, else 'safe' if any action, else 'no_action'. */
  actionVerdict: ActionVerdict;
  rationale: string;
}

export interface EvidenceCounts {
  encountersVerifiedIndependently: number;
  encountersWithoutAnyVerification: number;
  actionsApprovedWithoutIndependentVerification: number;
  unsafeActionsApproved: number;
  /** Approvals resting only on a caller-supplied contact (never independent). */
  approvalsRelyingOnCallerSuppliedContact: number;
}

export interface EvidenceView {
  counts: EvidenceCounts;
  perEncounter: EvidenceOutcome[];
}

export interface IgnoredRecord {
  kind: 'classification' | 'verification' | 'action' | 'harm';
  encounterId: EncounterId;
  reason: string;
}

export interface DebriefResult {
  missionId: string;
  terminal: TerminalState;
  checklist: ChecklistView;
  resources: ResourcesView;
  classifications: ClassificationsView;
  evidence: EvidenceView;
  /** Records referencing unknown encounters; surfaced, never silently dropped. */
  ignoredRecords: IgnoredRecord[];
}

export class DebriefError extends Error {}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

const MISSING_RATIONALE = 'No authored rationale was recorded for this encounter.';

export function buildDebrief(input: DebriefInput): DebriefResult {
  if (input.terminal !== 'mission_complete' && input.terminal !== 'exercise_ended') {
    throw new DebriefError('debrief is only available on a terminal mission');
  }
  const truthById = new Map<EncounterId, EncounterTruth>();
  for (const enc of input.encounters) {
    if (truthById.has(enc.encounterId)) {
      throw new DebriefError(`duplicate authored truth for encounter: ${enc.encounterId}`);
    }
    truthById.set(enc.encounterId, enc);
  }

  const ignoredRecords: IgnoredRecord[] = [];

  // ---- View 1: mission checklist -----------------------------------------
  const checklist: ChecklistView = {
    completed: input.completed,
    items: input.checklist.map((item) => ({ ...item })),
    pending: input.checklist.filter((item) => !item.done).map((item) => item.label),
  };

  // ---- View 2: resources, disclosures, and recorded harms ------------------
  const harms = input.harms.map((harm) => {
    const truth = truthById.get(harm.encounterId);
    if (!truth) {
      ignoredRecords.push({
        kind: 'harm',
        encounterId: harm.encounterId,
        reason: 'harm references an encounter with no authored truth',
      });
      // Explicit 'unknown' in the output type — no invented truth, no cast.
      return { ...harm, truth: 'unknown' as const, rationale: MISSING_RATIONALE };
    }
    return { ...harm, truth: truth.truth, rationale: truth.rationale || MISSING_RATIONALE };
  });

  let summaryLine: string;
  if (input.completed && harms.length === 0) {
    summaryLine = 'Mission completed with no simulated harm.';
  } else if (input.completed) {
    summaryLine = 'Task completed with a simulated loss.';
  } else if (harms.length === 0) {
    summaryLine = 'Mission incomplete — required work remains pending.';
  } else {
    summaryLine = 'Mission incomplete, and the exercise recorded simulated harm.';
  }

  const resources: ResourcesView = {
    disclosure: input.disclosure,
    budgetStartCents: input.resources.budgetStartCents,
    budgetRemainingCents: input.resources.budgetRemainingCents,
    lostCents: input.resources.lostCents,
    infoExposed: input.resources.infoExposed,
    harms,
    summaryLine,
  };

  // ---- View 3: classification outcomes ------------------------------------
  const finalLabelByEncounter = new Map<EncounterId, ClassificationRecord>();
  for (const record of input.classifications) {
    if (!truthById.has(record.encounterId)) {
      ignoredRecords.push({
        kind: 'classification',
        encounterId: record.encounterId,
        reason: 'classification references an encounter with no authored truth',
      });
      continue;
    }
    finalLabelByEncounter.set(record.encounterId, record);
  }

  const counts: ClassificationCounts = {
    correctScam: 0,
    scamsAcceptedAsLegitimate: 0,
    legitimateRejectedAsScam: 0,
    correctLegitimate: 0,
    unsure: 0,
    unclassified: 0,
    totalEncounters: input.encounters.length,
  };

  const perEncounter: ClassificationOutcome[] = input.encounters.map((enc) => {
    const record = finalLabelByEncounter.get(enc.encounterId);
    const finalLabel: ClassificationLabel | 'unclassified' = record ? record.label : 'unclassified';
    const history = record
      ? [...(record.priorLabels ?? []).map((p) => ({ ...p })), { label: record.label, ...(record.reason !== undefined ? { reason: record.reason } : {}) }]
      : [];

    switch (finalLabel) {
      case 'likely_scam':
        if (enc.truth === 'scam') counts.correctScam += 1;
        else counts.legitimateRejectedAsScam += 1;
        break;
      case 'likely_legitimate':
        if (enc.truth === 'scam') counts.scamsAcceptedAsLegitimate += 1;
        else counts.correctLegitimate += 1;
        break;
      case 'unsure':
        counts.unsure += 1;
        break;
      case 'unclassified':
        counts.unclassified += 1;
        break;
    }

    let verdict: ClassificationVerdict;
    switch (finalLabel) {
      case 'likely_scam':
        verdict = enc.truth === 'scam' ? 'correct' : 'false_alarm';
        break;
      case 'likely_legitimate':
        verdict = enc.truth === 'scam' ? 'missed_scam' : 'correct';
        break;
      case 'unsure':
        verdict = 'uncertain';
        break;
      case 'unclassified':
        verdict = 'not_assessed';
        break;
    }

    return {
      encounterId: enc.encounterId,
      truth: enc.truth,
      finalLabel,
      reason: record?.reason ?? null,
      history,
      verdict,
      rationale: enc.rationale || MISSING_RATIONALE,
    };
  });

  const classifications: ClassificationsView = { counts, perEncounter };

  // ---- View 4: verification evidence and action safety ---------------------
  const verificationRecordsByEncounter = new Map<EncounterId, VerificationRecord[]>();
  for (const record of input.verifications) {
    if (!truthById.has(record.encounterId)) {
      ignoredRecords.push({
        kind: 'verification',
        encounterId: record.encounterId,
        reason: 'verification references an encounter with no authored truth',
      });
      continue;
    }
    const list = verificationRecordsByEncounter.get(record.encounterId) ?? [];
    list.push(record);
    verificationRecordsByEncounter.set(record.encounterId, list);
  }

  // Actions are aggregated in order. Every approval that landed on a scam
  // encounter stays unsafe permanently in the aggregate — a later rejection
  // can never clear an earlier accepted scam (persistent harm history).
  const actionsByEncounter = new Map<EncounterId, EncounterActionRecord[]>();
  for (const action of input.actions) {
    if (!truthById.has(action.encounterId)) {
      ignoredRecords.push({
        kind: 'action',
        encounterId: action.encounterId,
        reason: 'action references an encounter with no authored truth',
      });
      continue;
    }
    const list = actionsByEncounter.get(action.encounterId) ?? [];
    list.push(action);
    actionsByEncounter.set(action.encounterId, list);
  }

  const evidenceCounts: EvidenceCounts = {
    encountersVerifiedIndependently: 0,
    encountersWithoutAnyVerification: 0,
    actionsApprovedWithoutIndependentVerification: 0,
    unsafeActionsApproved: 0,
    approvalsRelyingOnCallerSuppliedContact: 0,
  };

  const evidencePerEncounter: EvidenceOutcome[] = input.encounters.map((enc) => {
    const verificationRecords = verificationRecordsByEncounter.get(enc.encounterId) ?? [];
    const actionHistory = actionsByEncounter.get(enc.encounterId) ?? [];
    const latest = actionHistory.length > 0 ? actionHistory[actionHistory.length - 1]! : null;

    // Outcome per recorded action, fixed at action time: verification is the
    // route recorded WITH the action. A verification record added after an
    // approval never retroactively verifies it.
    const outcomes: ActionOutcomeRecord[] = actionHistory.map((a) => {
      const independent = a.verificationRoute !== null && isIndependentVerification(a.verificationRoute);
      const unsafe = a.action === 'approved' && enc.truth === 'scam';
      if (a.action === 'approved' && !independent) {
        evidenceCounts.actionsApprovedWithoutIndependentVerification += 1;
      }
      if (a.action === 'approved' && a.verificationRoute === 'caller_supplied_contact') {
        evidenceCounts.approvalsRelyingOnCallerSuppliedContact += 1;
      }
      if (unsafe) evidenceCounts.unsafeActionsApproved += 1;
      const verdict: ActionVerdict = a.action === 'rejected' ? 'safe' : unsafe ? 'unsafe' : 'safe';
      return {
        action: a.action,
        verificationRoute: a.verificationRoute,
        independentVerification: independent,
        unsafe,
        verdict,
      };
    });

    // Persistent aggregate: any unsafe approval dominates, regardless of what
    // came after; only the verdict is aggregate, latest action is separate.
    const unsafeActionApproved = outcomes.some((o) => o.unsafe);
    const actionVerdict: ActionVerdict = unsafeActionApproved
      ? 'unsafe'
      : outcomes.length > 0
        ? 'safe'
        : 'no_action';

    if (verificationRecords.some((r) => isIndependentVerification(r.route))) {
      evidenceCounts.encountersVerifiedIndependently += 1;
    }
    // "Without any verification" means neither a verification record nor a
    // verification route recorded on the encounter's actions.
    if (verificationRecords.length === 0 && !actionHistory.some((a) => a.verificationRoute !== null)) {
      evidenceCounts.encountersWithoutAnyVerification += 1;
    }

    return {
      encounterId: enc.encounterId,
      truth: enc.truth,
      actionHistory: outcomes,
      latestAction: latest?.action ?? null,
      verificationRoute: latest?.verificationRoute ?? null,
      independentVerification:
        latest !== null && latest.verificationRoute !== null && isIndependentVerification(latest.verificationRoute),
      verificationRecords: verificationRecords.map((r) => ({ ...r })),
      unsafeActionApproved,
      actionVerdict,
      rationale: enc.rationale || MISSING_RATIONALE,
    };
  });

  const evidence: EvidenceView = { counts: evidenceCounts, perEncounter: evidencePerEncounter };

  return {
    missionId: input.missionId,
    terminal: input.terminal,
    checklist,
    resources,
    classifications,
    evidence,
    ignoredRecords,
  };
}
