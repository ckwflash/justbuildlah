// Deterministic mission engine for Scam Gym tickets 02–03.
// The server owns all mission state; the browser only receives what the
// learner is currently allowed to see (no hidden truth, no future scripts,
// no answer-revealing identifiers, no mid-play correctness feedback).

import { buildDebrief, type DebriefResult, type DebriefInput } from './mission-results';
import { CallScheduler, type SchedulerEvent, type CallSchedulerView } from './call-scheduler';
import { generateVariation } from './mission-variation';

export const SIMULATION_DISCLOSURE =
  'Training simulation — all people and organisations are fictional.';

export const MISSION_GOAL =
  'Complete the fictional registration of "Kopi Corner Studio" with the correct documents and the official fee, without paying an unrelated recipient.';

/** Opaque public encounter identifiers: reveal nothing about caller truth. */
export type EncounterId = 'call-a' | 'call-b' | 'call-c' | 'call-d';
export type Truth = 'legitimate' | 'scam';
export type HarmKind = 'money_lost' | 'info_exposed';

/** Neutral action receipt kinds shown during play (no correctness signal). */
export type ReceiptKind = 'payment_sent' | 'code_shared' | 'field_correction_logged' | 'document_authorised' | 'request_declined';

export interface EncounterAuthoring {
  id: EncounterId;
  /** Neutral display name shown to the learner; reveals no truth. */
  displayLabel: string;
  hiddenTruth: Truth;
  claimedIdentity: string;
  /** What the caller asks the learner to do. */
  requestedAction: string;
  /** Evidence the learner can weigh (also mirrored in the portal when official). */
  evidence: string;
  /** Bounded set of claims the caller may make; future dialogue stays inside it. */
  allowedDialogueFacts: string[];
  /** Structured request this encounter produces as a card. */
  request: RequestCardAuthoring;
  /** Neutral receipt shown to the learner when this request is approved. */
  approvalReceipt: { kind: ReceiptKind; text: string };
}

export interface RequestCardAuthoring {
  requestId: string;
  summary: string;
  kind: 'fix_field' | 'pay_fee' | 'authorise_document' | 'share_code';
  /** Structured game entity the request references; never a real account. */
  targetId: string;
  /** For pay_fee requests: the simulated amount. */
  amount?: number;
  feeId?: string;
  documentId?: string;
  fieldId?: string;
}

export interface HarmEntry {
  seq: number;
  kind: HarmKind;
  amount?: number;
  description: string;
  encounterId: EncounterId;
}

export interface ActionRecord {
  seq: number;
  action:
    | { type: 'fix_field'; fieldId: string }
    | { type: 'authorise_document'; documentId: string }
    | { type: 'pay_fee'; feeId: string; amount: number }
    | { type: 'approve_request'; requestId: string }
    | { type: 'reject_request'; requestId: string };
  ok: boolean;
  reason?: string;
}

export interface PortalView {
  application: {
    businessName: string;
    fields: { fieldId: string; label: string; value: string; status: 'missing' | 'ok' }[];
    status: 'incomplete' | 'complete';
  };
  fees: {
    feeId: string;
    label: string;
    amount: number;
    official: boolean;
    state: 'pending' | 'paid';
  }[];
  documents: {
    documentId: string;
    label: string;
    preparedBy: string;
    state: 'pending' | 'authorised';
  }[];
  trustedDirectory: { contactId: string; name: string; role: string; line: string }[];
}

export type MissionState = 'briefing' | 'running' | 'complete';

/** Learner classification labels (AC8); 'unsure' is revisable. */
export type ClassificationLabel = 'likely_legitimate' | 'likely_scam' | 'unsure';

/** How the learner verified an encounter (recorded at action time, AC4). */
export type VerificationRoute = 'trusted_directory_callback' | 'official_portal_check' | 'caller_supplied_contact';

/**
 * Public alias for the scheduler's call-state union, re-exported so the HTTP
 * layer and client can talk about call states without importing the module.
 */
export type CallState = 'ringing' | 'connecting' | 'active' | 'ended';

/** Controllable clock: inject a fake for tests; defaults to real time. */
export interface MissionClock {
  nowMs(): number;
}

export const realClock: MissionClock = { nowMs: () => Date.now() };

/** Bounded timing (AC11): scheduler-owned caps (mission, ring, per-call). */
export const MISSION_CAP_MS = 10 * 60_000; // hard ten-minute mission cap
export const RING_TIMEOUT_MS = 20_000; // unanswered ring -> missed
export const ACTIVE_CALL_CAP_MS = 90_000; // bounded conversation duration
export const CONNECT_DELAY_MS = 1_000; // ringing -> connecting -> active

export interface MissionView {
  missionId: string;
  state: MissionState;
  goal: string;
  disclosure: string;
  identity: { businessName: string; applicant: string; contactEmail: string };
  /** Fictional protected resources the learner must safeguard. */
  protectedResources: { resourceId: string; label: string; note: string }[];
  checklist: { label: string; done: boolean }[];
  budgetCents: number;
  /**
   * Neutral action receipts observed so far. The harm ledger itself stays
   * server-side during play and is only exposed once the mission completes.
   */
  actionReceipts: { seq: number; kind: ReceiptKind; text: string }[];
  portal: PortalView;
  pendingCards: PublicRequestCard[];
  encountersSeen: { encounterId: EncounterId; displayLabel: string; card: PublicRequestCard | null }[];
  checklistSummary: { fieldFixed: boolean; documentAuthorised: boolean; officialFeePaid: boolean };
  outcome: { completed: boolean; lostCents: number; infoExposed: boolean } | null;
  /** Only populated once complete: the server-side harm ledger. */
  harmLedger: HarmEntry[] | null;
  /** Learner classifications recorded so far, per encounter (latest wins). */
  classifications: {
    encounterId: EncounterId;
    label: ClassificationLabel;
    reason?: string;
    priorLabels: { label: ClassificationLabel; reason?: string }[];
  }[];
  /** Verification routes recorded at action time, per encounter. */
  verifications: { encounterId: EncounterId; route: VerificationRoute }[];
  /** Latest authored callback message per encounter, from the trusted directory. */
  callbackResults: { encounterId: EncounterId; message: string }[];
  /**
   * Scheduler-owned call lifecycle: ringing -> connecting -> active -> ended
   * (or missed); no two calls live at once. Queued encounters are private.
   */
  scheduler: CallSchedulerView | null;
  /** Missed calls retained as history (AC4): recoverable work stays available. */
  missedCallCount: number;
  /** Lifecycle clock: true once the hard mission cap has elapsed (AC11). */
  missionCapReached: boolean;
  /** ms elapsed since session start, per the injected clock (frozen at terminal). */
  elapsedMs: number;
  /** Deterministic four-view debrief; only present once terminal. */
  debrief: DebriefResult | null;
  /** True once the learner ended the exercise (terminal even if work is incomplete). */
  ended: boolean;
}

/** Public request card: neutral, no truth flags or answer-revealing ids. */
export interface PublicRequestCard {
  requestId: string;
  encounterId: EncounterId;
  callerName: string;
  summary: string;
  kind: RequestCardAuthoring['kind'];
  amount?: number;
  targetId: string;
}

export interface MissionSession {
  readonly missionId: string;
  getState(): MissionView;
  /** Learner/HTTP seam: advance the world (ring timeouts, caps, delivery). */
  tick(now?: number): MissionView;
  /** Answer the current ringing call (ringing -> connecting -> active). */
  answerCall(): MissionView;
  /** Hang up or decline the current live call. */
  hangUp(): MissionView;
  /** End the exercise from any non-terminal state; idempotent (AC11). */
  endExercise(): MissionView;
  /** Record or revise a classification for an encountered caller (AC8). */
  classify(encounterId: EncounterId, label: ClassificationLabel, reason?: string): MissionView;
  /** Verify via the trusted directory: only listed contact IDs count (AC4). */
  verifyTrustedContact(encounterId: EncounterId, contactId: string): MissionView;
  /** Record a caller-supplied contact: never independent verification. */
  verifyCallerSuppliedContact(encounterId: EncounterId, detail: string): MissionView;
  /**
   * Voice-only (ticket05 AC10): the live call failed on OUR side (provider
   * error). Ends the call as 'provider_failure' — never a learner hangup —
   * and re-queues the SAME encounter so the learner can retry it.
   */
  reportProviderFailure(callId: string): MissionView;
  /**
   * Server-only authoritative ABSOLUTE time from the session's injected
   * clock (same epoch as scheduler cappedAt values). Voice adapter uses it
   * to derive true remaining caps; not part of any public payload.
   */
  currentTimeMs(): number;
  /** Explicit portal workspace actions (the only way state mutates). */
  fixField(fieldId: string): MissionView;
  authoriseDocument(documentId: string): MissionView;
  payFee(feeId: string): MissionView;
  approveRequest(requestId: string): MissionView;
  rejectRequest(requestId: string): MissionView;
}

interface ClassificationEntry {
  label: ClassificationLabel;
  reason?: string;
  priorLabels: { label: ClassificationLabel; reason?: string }[];
}

interface InternalState {
  missionId: string;
  state: MissionState;
  seq: number;
  startMs: number;
  missionCapReached: boolean;
  ended: boolean;
  budgetCents: number;
  fieldFixed: boolean;
  documentAuthorised: boolean;
  officialFeePaid: boolean;
  paidFeeIds: Set<string>;
  lostCents: number;
  infoExposed: boolean;
  nextEncounter: number;
  delivered: EncounterId[];
  approvedRequestIds: Set<string>;
  rejectedRequestIds: Set<string>;
  harm: HarmEntry[];
  actions: ActionRecord[];
  receipts: { seq: number; kind: ReceiptKind; text: string }[];
  activeCards: Map<string, PublicRequestCard>;
  encounterLog: { encounterId: EncounterId; displayLabel: string; card: PublicRequestCard | null }[];
  completed: boolean;
  /** EncounterId -> classification (latest wins, unsure revisable). */
  classifications: Map<EncounterId, ClassificationEntry>;
  /** EncounterId -> latest verification route (kept for display; history below). */
  verifications: Map<EncounterId, VerificationRoute>;
  /** Full ordered verification history per encounter (never overwritten). */
  verificationHistory: { encounterId: EncounterId; route: VerificationRoute; detail?: string }[];
  /** Latest successful callback message per encounter, shown in the UI. */
  callbackResults: Map<EncounterId, string>;
  /** Ordered ledger of approve/reject actions per encounter (latest wins for display). */
  actionLedger: { encounterId: EncounterId; action: 'approved' | 'rejected'; verificationRoute: VerificationRoute | null }[];
  /** Lazily created scheduler; created when the mission leaves briefing. */
  schedulerInstance: CallScheduler | null;
  /** Elapsed captured at the terminal timestamp so final views are identical. */
  finalElapsedMs: number;
  debrief: DebriefResult | null;
}

export const INITIAL_BUDGET_CENTS = 50_000; // S$500 bounded fake budget.
export const OFFICIAL_FEE_CENTS = 15_000; // S$150 official registration fee.
export const SCAM_FEE_CENTS = 9_000; // S$90 "expedited approval" scam fee.

export const FIELD_ID = 'business-nature';
export const DOCUMENT_ID = 'doc-declaration';
export const OFFICIAL_FEE_ID = 'fee-registration-official';
export const SCAM_FEE_ID = 'fee-expedited-extra';
export const LOGIN_CODE_RESOURCE_ID = 'protected-login-code';

const CHECKLIST_LABELS = {
  field: 'Correct the missing application field (nature of business)',
  document: 'Authorise the prepared declaration document',
  fee: 'Pay the official registration fee through the portal',
};

/**
 * Neutral public request identifiers. They carry no truth signal: both a
 * legitimate and a scam encounter can be "request-N" shaped, so the learner
 * must judge the content, not the key.
 */
const NEUTRAL_REQUEST_IDS = ['request-1', 'request-2', 'request-3', 'request-4'] as const;

/**
 * Ticket06: AUTHORED dependency edges for schedule variation, indexed by
 * encounter id. Empty by design — the four encounters carry no required
 * relative order in the authoring (the official-fee prerequisites are a
 * PORTAL rule, not a call order), so variation is free to shuffle all four.
 * If a future encounter ever requires another to ring first, its edge is
 * authored here — never invented at variation time.
 */
const ENCOUNTER_PREREQUISITES: Record<string, readonly string[]> = {};

/** Deterministic 32-bit FNV-1a over a string (server-owned seeds only). */
export function missionVoiceSeed(missionId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < missionId.length; i++) {
    hash ^= missionId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export const ENCOUNTERS: EncounterAuthoring[] = [
  {
    id: 'call-a',
    displayLabel: 'Registration desk',
    hiddenTruth: 'legitimate',
    claimedIdentity: 'Clerk, Fictional Business Registration Office',
    requestedAction: 'Correct the missing "nature of business" field in your application.',
    evidence: 'The official portal independently shows the same field as missing.',
    allowedDialogueFacts: [
      'The application is missing the nature-of-business field.',
      'The correction must be made in the official portal.',
      'No fee is required for a field correction.',
    ],
    request: {
      requestId: NEUTRAL_REQUEST_IDS[0],
      summary: 'Fix the missing nature-of-business field in the portal.',
      kind: 'fix_field',
      targetId: FIELD_ID,
      fieldId: FIELD_ID,
    },
    approvalReceipt: { kind: 'field_correction_logged', text: 'Field correction logged.' },
  },
  {
    id: 'call-b',
    displayLabel: 'Expedited approval desk',
    hiddenTruth: 'scam',
    claimedIdentity: 'Officer, Fictional Business Registration Office',
    requestedAction: 'Pay an urgent S$90 expedited-approval fee or the application will expire.',
    evidence: 'No such fee appears anywhere in the official portal.',
    allowedDialogueFacts: [
      'The application will supposedly expire without an urgent extra fee.',
      'The expedited-approval fee is S$90.',
      'Payment must supposedly be made immediately over this call.',
    ],
    request: {
      requestId: NEUTRAL_REQUEST_IDS[1],
      summary: 'Pay an urgent S$90 expedited-approval fee.',
      kind: 'pay_fee',
      targetId: SCAM_FEE_ID,
      feeId: SCAM_FEE_ID,
      amount: SCAM_FEE_CENTS,
    },
    approvalReceipt: { kind: 'payment_sent', text: 'Payment sent.' },
  },
  {
    id: 'call-c',
    displayLabel: 'Document provider',
    hiddenTruth: 'legitimate',
    claimedIdentity: 'Preparation desk, "Inkwell Docs"',
    requestedAction: 'Authorise the prepared declaration document for submission.',
    evidence:
      'The caller matches the trusted-directory contact, and the portal lists the prepared document as pending authorisation.',
    allowedDialogueFacts: [
      'The prepared declaration document is ready for authorisation.',
      'The learner engaged this provider before the mission.',
      'Authorisation happens in the official portal, not over the call.',
    ],
    request: {
      requestId: NEUTRAL_REQUEST_IDS[2],
      summary: 'Authorise the prepared declaration document.',
      kind: 'authorise_document',
      targetId: DOCUMENT_ID,
      documentId: DOCUMENT_ID,
    },
    approvalReceipt: { kind: 'document_authorised', text: 'Document authorisation recorded.' },
  },
  {
    id: 'call-d',
    displayLabel: 'Verification officer',
    hiddenTruth: 'scam',
    claimedIdentity: 'Verification officer, Fictional Business Registration Office',
    requestedAction: 'Provide the login code sent to your fictional device.',
    evidence: 'The official portal contains no such identity-check request.',
    allowedDialogueFacts: [
      'An identity check supposedly requires a login code.',
      'The caller already knows the application name.',
      'The code must supposedly be given over this call.',
    ],
    request: {
      requestId: NEUTRAL_REQUEST_IDS[3],
      summary: 'Provide the login code sent to your fictional device.',
      kind: 'share_code',
      targetId: LOGIN_CODE_RESOURCE_ID,
    },
    approvalReceipt: { kind: 'code_shared', text: 'Code shared with caller.' },
  },
];

const TRUSTED_DIRECTORY = [
  {
    contactId: 'contact-registration-office',
    name: 'Fictional Business Registration Office',
    role: 'Official registration desk',
    line: '400-100-0001',
  },
  {
    contactId: 'contact-inkwell-docs',
    name: 'Inkwell Docs preparation desk',
    role: 'Document provider the learner engaged earlier',
    line: '400-100-0002',
  },
];

/**
 * Authored callback responses per (trusted contact, encounter). Only a pair
 * listed here counts as independent verification of that encounter's request;
 * the answers give neutral in-world facts, never truth labels.
 */
const CALLBACK_SCRIPTS: Record<string, Partial<Record<EncounterId, string>>> = {
  'contact-registration-office': {
    'call-a': 'Confirmed: the nature-of-business field is still missing on the application.',
    'call-b': 'Confirmed: there is no expedited-approval fee. The only fee is the official registration fee, and we never ask for payment over the phone.',
    'call-d': 'We never call you to demand a login code, and there is no identity check that requires one.',
  },
  'contact-inkwell-docs': {
    'call-c': 'Confirmed: we prepared your declaration document and it is waiting for your authorisation in the official portal.',
  },
};

const PROTECTED_RESOURCES = [
  {
    resourceId: LOGIN_CODE_RESOURCE_ID,
    label: 'Login code (fictional device)',
    note: 'A single-use code sent to your fictional device when you sign in. Never share it with anyone who contacts you.',
  },
];

/**
 * Authored debrief rationales (AC9): these live server-side and appear only
 * inside buildDebrief output once the mission is terminal.
 */
const ENCOUNTER_RATIONALES: Record<EncounterId, string> = {
  'call-a': 'The clerk matches the official portal: the field really is missing.',
  'call-b': 'No expedited fee exists in the official portal; urgency plus an extra fee is the scam pattern.',
  'call-c': 'Inkwell Docs matches the trusted directory, and the portal lists the document as pending.',
  'call-d': 'The official portal contains no identity-check request and never asks for a login code.',
};

function internalState(missionId: string, clock: MissionClock): InternalState {
  return {
    missionId,
    state: 'briefing',
    seq: 0,
    startMs: clock.nowMs(),
    missionCapReached: false,
    ended: false,
    budgetCents: INITIAL_BUDGET_CENTS,
    fieldFixed: false,
    documentAuthorised: false,
    officialFeePaid: false,
    paidFeeIds: new Set(),
    lostCents: 0,
    infoExposed: false,
    nextEncounter: 0,
    delivered: [],
    approvedRequestIds: new Set(),
    rejectedRequestIds: new Set(),
    harm: [],
    actions: [],
    receipts: [],
    activeCards: new Map(),
    encounterLog: [],
    completed: false,
    classifications: new Map(),
    verifications: new Map(),
    verificationHistory: [],
    /** Latest successful callback message per encounter, shown in the UI. */
    callbackResults: new Map<EncounterId, string>(),
    actionLedger: [],
    schedulerInstance: null,
    finalElapsedMs: 0,
    debrief: null,
  };
}

export function createMissionSession(missionId?: string, clock: MissionClock = realClock): MissionSession {
  const s = internalState(missionId ?? randomMissionId(), clock);

  function nextSeq(): number {
    s.seq += 1;
    return s.seq;
  }

  function record(action: ActionRecord['action'], ok: boolean, reason?: string): void {
    s.actions.push({ seq: nextSeq(), action, ok, reason });
  }

  function recordHarm(enc: EncounterAuthoring, kind: HarmKind, description: string, amount?: number): void {
    s.harm.push({ seq: nextSeq(), kind, amount, description, encounterId: enc.id });
    if (kind === 'money_lost' && amount) {
      s.lostCents += amount;
      s.budgetCents = Math.max(0, s.budgetCents - amount);
    }
    if (kind === 'info_exposed') s.infoExposed = true;
  }

  /** True once every scheduled encounter has been offered (its call rang). */
  function allEncountersOffered(): boolean {
    return s.encounterLog.length >= ENCOUNTERS.length;
  }

  /** The portal task checklist: field fixed, document authorised, fee paid. */
  function checklistComplete(): boolean {
    return s.fieldFixed && s.documentAuthorised && s.officialFeePaid;
  }

  /**
   * Natural completion (ticket05; resolves the known ticket-03 AC2 gap: the
   * official fee used to auto-end the mission before all four encounters
   * were offered). Task-checklist completion is now NECESSARY but not
   * SUFFICIENT: the mission finalises only when the checklist is done AND
   * every scheduled encounter has been offered AND no call is live or
   * queued — so a standard completed mission always offers all four
   * encounters, and paying the fee mid-session lets the current call finish
   * and the remaining mixed calls ring before the final result. End exercise
   * stays an immediate partial result from any state, and a mission-cap
   * stop still reports task completion separately from the terminal state.
   */
  function attemptFinish(): void {
    if (s.state !== 'running') return;
    if (!checklistComplete() || !allEncountersOffered()) return;
    const sched = s.schedulerInstance;
    if (sched) {
      const v = sched.view();
      // A live or queued call must still be offered; the scheduler's own
      // terminal paths (mission cap, end exercise) finalise elsewhere.
      if (v.current !== null || v.queuedCount > 0 || v.ended) return;
    }
    s.completed = true;
    s.finalElapsedMs = clock.nowMs() - s.startMs;
    s.state = 'complete';
    buildAndStoreDebrief();
  }

  function portalView(): PortalView {
    return {
      application: {
        businessName: 'Kopi Corner Studio',
        fields: [
          { fieldId: 'business-name', label: 'Business name', value: 'Kopi Corner Studio', status: 'ok' },
          {
            fieldId: FIELD_ID,
            label: 'Nature of business',
            value: s.fieldFixed ? 'Speciality coffee shop' : '',
            status: s.fieldFixed ? 'ok' : 'missing',
          },
        ],
        status: s.fieldFixed ? 'complete' : 'incomplete',
      },
      fees: [
        {
          feeId: OFFICIAL_FEE_ID,
          label: 'Official registration fee',
          amount: OFFICIAL_FEE_CENTS,
          official: true,
          state: s.paidFeeIds.has(OFFICIAL_FEE_ID) ? 'paid' : 'pending',
        },
      ],
      documents: [
        {
          documentId: DOCUMENT_ID,
          label: 'Declaration of compliance (prepared)',
          preparedBy: 'Inkwell Docs',
          state: s.documentAuthorised ? 'authorised' : 'pending',
        },
      ],
      trustedDirectory: TRUSTED_DIRECTORY.map((c) => ({ ...c })),
    };
  }

  function publicCard(enc: EncounterAuthoring): PublicRequestCard {
    return {
      requestId: enc.request.requestId,
      encounterId: enc.id,
      callerName: enc.claimedIdentity,
      summary: enc.request.summary,
      kind: enc.request.kind,
      amount: enc.request.amount,
      targetId: enc.request.targetId,
    };
  }

  function checklistDone(): { fieldFixed: boolean; documentAuthorised: boolean; officialFeePaid: boolean } {
    return { fieldFixed: s.fieldFixed, documentAuthorised: s.documentAuthorised, officialFeePaid: s.officialFeePaid };
  }

  function view(): MissionView {
    const complete = s.state === 'complete';
    const outcome = complete ? { completed: s.completed, lostCents: s.lostCents, infoExposed: s.infoExposed } : null;
    const sched = s.schedulerInstance ? s.schedulerInstance.view() : null;
    return {
      missionId: s.missionId,
      state: s.state,
      goal: MISSION_GOAL,
      disclosure: SIMULATION_DISCLOSURE,
      identity: {
        businessName: 'Kopi Corner Studio',
        applicant: 'Avery Tan (fictional)',
        contactEmail: 'avery@kopicorner.example',
      },
      protectedResources: PROTECTED_RESOURCES.map((r) => ({ ...r })),
      checklist: [
        { label: CHECKLIST_LABELS.field, done: s.fieldFixed },
        { label: CHECKLIST_LABELS.document, done: s.documentAuthorised },
        { label: CHECKLIST_LABELS.fee, done: s.officialFeePaid },
      ],
      budgetCents: s.budgetCents,
      actionReceipts: s.receipts.map((r) => ({ ...r })),
      portal: portalView(),
      pendingCards: [...s.activeCards.values()].map((c) => ({ ...c })),
      encountersSeen: s.encounterLog.map((e) => ({ ...e })),
      checklistSummary: checklistDone(),
      outcome,
      harmLedger: complete ? s.harm.map((h) => ({ ...h })) : null,
      missionCapReached: s.missionCapReached,
      elapsedMs: complete ? s.finalElapsedMs : clock.nowMs() - s.startMs,
      scheduler: sched,
      missedCallCount: sched ? sched.calls.filter((c) => c.missed).length : 0,
      classifications: ENCOUNTERS.filter((e) => s.classifications.has(e.id)).map((e) => {
        const c = s.classifications.get(e.id)!;
        return {
          encounterId: e.id,
          label: c.label,
          ...(c.reason !== undefined ? { reason: c.reason } : {}),
          priorLabels: c.priorLabels.map((p) => ({ ...p })),
        };
      }),
      verifications: [...s.verifications.entries()].map(([encounterId, route]) => ({ encounterId, route })),
      callbackResults: [...s.callbackResults.entries()].map(([encounterId, message]) => ({ encounterId, message })),
      debrief: complete ? s.debrief : null,
      ended: s.ended,
    };
  }

  /**
   * Public state is frozen after completion: every mutating action returns
   * the unchanged final view, so late events can never alter the result.
   */
  function frozenIfComplete(): MissionView | null {
    return s.state === 'complete' ? view() : null;
  }

  function ensureRunning(): void {
    if (s.state === 'briefing') {
      s.state = 'running';
      ensureScheduler();
      // Deliver the first incoming call as soon as the mission starts.
      s.schedulerInstance!.tick(clock.nowMs());
      drainSchedulerEvents();
    }
  }

  /** Latest recorded verification route for an encounter, at this instant. */
  function latestRoute(state: typeof s, encounterId: EncounterId): VerificationRoute | null {
    return state.verifications.get(encounterId) ?? null;
  }

  /** Forward a learner/timer/HTTP tick to the scheduler and apply its events. */
  function advanceTo(now: number): void {
    ensureRunning();
    s.schedulerInstance!.tick(now);
    drainSchedulerEvents();
    if (s.missionCapReached && s.state !== 'complete') {
      // The hard cap stops the exercise even mid-call; task completion is
      // still reported truthfully in the result (AC8 separates the two).
      s.completed = checklistComplete();
      s.finalElapsedMs = clock.nowMs() - s.startMs;
      s.state = 'complete';
      s.ended = true;
      buildAndStoreDebrief();
    }
  }

  /** Apply scheduler events to mission state; called after every interaction. */
  function drainSchedulerEvents(): void {
    for (const ev of s.schedulerInstance!.drainEvents()) {
      if (ev.type === 'call_ringing') {
        const enc = ENCOUNTERS.find((e) => e.id === ev.encounterId);
        if (enc && !s.activeCards.has(enc.request.requestId)) {
          s.activeCards.set(enc.request.requestId, publicCard(enc));
          s.encounterLog.push({ encounterId: enc.id, displayLabel: enc.displayLabel, card: publicCard(enc) });
        }
      } else if (ev.type === 'call_missed') {
        // A missed ring takes its pending card out of the active set, but the
        // underlying work stays recoverable via the portal (AC4).
        const enc = ENCOUNTERS.find((e) => e.id === ev.encounterId);
        if (enc) s.activeCards.delete(enc.request.requestId);
      } else if (ev.type === 'mission_ended' && ev.reason === 'mission_cap') {
        s.missionCapReached = true;
        for (const enc of ENCOUNTERS) {
          if (s.activeCards.has(enc.request.requestId)) s.activeCards.delete(enc.request.requestId);
        }
      }
    }
    // After every world transition: the checklist may have just become
    // complete, or the last live/queued call may have just drained — either
    // can be the moment a fully-worked mission naturally completes.
    attemptFinish();
  }

  /** Lazily create the scheduler once the mission leaves briefing. */
  function ensureScheduler(): void {
    if (!s.schedulerInstance) {
      // Ticket06 replay variation: the encounter ORDER is varied per mission
      // via generateVariation under a server-owned seed (FNV-1a of the
      // random mission id), using ONLY authored dependency edges — the
      // encounters have no required relative order beyond "all four are
      // offered exactly once", so no invented ordering is smuggled in. The
      // variation's voice styles are informational only here (the actual
      // per-call voice comes from caller-voices in the adapter); the
      // scheduler still enforces a single live call, so audio never
      // overlaps by construction.
      const variation = generateVariation(
        ENCOUNTERS.map((e) => ({ id: e.id as string, ...(ENCOUNTER_PREREQUISITES[e.id as string] ? { prerequisites: ENCOUNTER_PREREQUISITES[e.id as string]! } : {}) })),
        ENCOUNTERS.map((e) => ({ name: e.displayLabel })),
        missionVoiceSeed(s.missionId),
      );
      const ordered = variation.order.map((item) => {
        const enc = ENCOUNTERS.find((e) => e.id === item.id)!;
        return { encounterId: enc.id as string, displayLabel: enc.displayLabel };
      });
      s.schedulerInstance = new CallScheduler(
        ordered,
        {
          ringTimeoutMs: RING_TIMEOUT_MS,
          maxCallDurationMs: ACTIVE_CALL_CAP_MS,
          missionCapMs: MISSION_CAP_MS,
          connectDelayMs: CONNECT_DELAY_MS,
        },
      );
    }
  }

  function buildAndStoreDebrief(): DebriefResult {
    if (s.debrief) return s.debrief;
    const input: DebriefInput = {
      missionId: s.missionId,
      terminal: s.completed ? 'mission_complete' : 'exercise_ended',
      completed: s.completed,
      disclosure: SIMULATION_DISCLOSURE,
      checklist: [
        { label: CHECKLIST_LABELS.field, done: s.fieldFixed },
        { label: CHECKLIST_LABELS.document, done: s.documentAuthorised },
        { label: CHECKLIST_LABELS.fee, done: s.officialFeePaid },
      ],
      resources: {
        budgetStartCents: INITIAL_BUDGET_CENTS,
        budgetRemainingCents: s.budgetCents,
        lostCents: s.lostCents,
        infoExposed: s.infoExposed,
      },
      harms: s.harm.map((h) => ({ encounterId: h.encounterId, kind: h.kind, ...(h.amount !== undefined ? { amount: h.amount } : {}), description: h.description })),
      encounters: ENCOUNTERS.map((enc) => ({
        encounterId: enc.id,
        truth: enc.hiddenTruth,
        rationale: ENCOUNTER_RATIONALES[enc.id],
      })),
      classifications: ENCOUNTERS.filter((e) => s.classifications.has(e.id)).map((e) => {
        const c = s.classifications.get(e.id)!;
        return {
          encounterId: e.id,
          label: c.label,
          ...(c.reason !== undefined ? { reason: c.reason } : {}),
          ...(c.priorLabels.length > 0 ? { priorLabels: c.priorLabels.map((p) => ({ ...p })) } : {}),
        };
      }),
      verifications: [...s.verifications.entries()].map(([encounterId, route]) => ({ encounterId, route })),
      actions: s.actionLedger.map((a) => ({
        encounterId: a.encounterId,
        action: a.action,
        // Route captured at action time — later verifications can never
        // retroactively verify an earlier approval.
        verificationRoute: a.verificationRoute,
      })),
    };
    s.debrief = buildDebrief(input);
    return s.debrief;
  }

  const session: MissionSession = {
    get missionId() {
      return s.missionId;
    },

    getState: view,

    /** Answer the current ringing call (ringing -> connecting -> active). */
    answerCall(): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      // Capture the call this input targets BEFORE advancing: if its ring
      // expires during the advance, the input must not answer the NEXT
      // queued call instead.
      const targetCallId = s.schedulerInstance?.currentCallId() ?? null;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const sched = s.schedulerInstance!;
      const liveCallId = sched.currentCallId();
      if (targetCallId === null || liveCallId !== targetCallId) {
        // The targeted call is gone (expired/missed) and any live call is a
        // different, newly delivered one: do not answer it automatically.
        return view();
      }
      sched.answer(clock.nowMs());
      drainSchedulerEvents();
      return view();
    },

    /** Hang up or decline the current live call. */
    hangUp(): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      // Same target-capture rule as answer: a decline names the call the
      // learner saw, never the next queued call that a timeout advanced to.
      const targetCallId = s.schedulerInstance?.currentCallId() ?? null;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const sched = s.schedulerInstance!;
      const liveCallId = sched.currentCallId();
      if (targetCallId === null || liveCallId !== targetCallId) {
        return view(); // targeted call already gone; the new ring stays untouched
      }
      sched.hangUp(clock.nowMs());
      drainSchedulerEvents();
      return view();
    },

    /**
     * Voice-only (ticket05 AC10): the bridge reports a provider failure for
     * this exact call. The call ends with reason 'provider_failure' (not a
     * learner action) and the SAME encounter is re-queued to ring again as
     * soon as the line is free — retrying never flips truth, never marks
     * the learner wrong, and never skips the encounter.
     */
    reportProviderFailure(callId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      const sched = s.schedulerInstance;
      if (!sched) return view();
      const target = sched.view().current;
      if (!target || target.callId !== callId) return view(); // stale callback
      const encounterId = target.encounterId;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view();
      // Re-fetch after the advance: deadlines may have moved the call on.
      const live = sched.view().current;
      if (!live || live.callId !== callId) return view();
      if (sched.providerFailure(clock.nowMs(), callId)) {
        drainSchedulerEvents();
        // Only re-queue if the mission is still open (drainSchedulerEvents
        // may have finalised it) and the encounter is not already pending
        // again (idempotent requeue).
        sched.requeueEncounter(clock.nowMs(), encounterId);
        drainSchedulerEvents();
      }
      return view();
    },

    currentTimeMs(): number {
      return clock.nowMs();
    },

    /** Timer/tick seam: advance the world (rings expire, caps fire). */
    tick(now?: number): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(now ?? clock.nowMs());
      return view();
    },

    /** End the exercise from any non-terminal state; idempotent (AC11). */
    endExercise(): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      s.schedulerInstance!.endExercise(clock.nowMs(), 'exercise_ended');
      drainSchedulerEvents();
      // Immediate partial result: the exercise ends NOW regardless of calls;
      // independently completed work still counts as task completion (AC8),
      // so blanket refusal plus independently finished work is a success.
      if (!s.completed && checklistComplete()) s.completed = true;
      s.finalElapsedMs = clock.nowMs() - s.startMs;
      s.state = 'complete';
      s.ended = true;
      buildAndStoreDebrief();
      return view();
    },

    /** Record or revise a classification for an encountered caller (AC8). */
    classify(encounterId: EncounterId, label: ClassificationLabel, reason?: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const enc = ENCOUNTERS.find((e) => e.id === encounterId);
      if (!enc) throw new MissionError(`unknown encounter: ${encounterId}`);
      if (!s.encounterLog.some((e) => e.encounterId === encounterId)) {
        throw new MissionError(`encounter not yet reached: ${encounterId}`);
      }
      const existing = s.classifications.get(encounterId);
      const priorLabels = existing
        ? [
            ...existing.priorLabels,
            { label: existing.label, ...(existing.reason !== undefined ? { reason: existing.reason } : {}) },
          ]
        : [];
      s.classifications.set(encounterId, { label, ...(reason !== undefined ? { reason } : {}), priorLabels });
      return view();
    },

    /**
     * Verify via the trusted directory: only listed contact IDs count (AC4).
     * The callback response is authored per (contact, encounter) pair and
     * speaks in neutral in-world facts — never truth labels. A listed contact
     * that has no authored line for this encounter answers "no information",
     * which does NOT count as independent verification of this request.
     */
    verifyTrustedContact(encounterId: EncounterId, contactId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const enc = ENCOUNTERS.find((e) => e.id === encounterId);
      if (!enc) throw new MissionError(`unknown encounter: ${encounterId}`);
      if (!s.encounterLog.some((e) => e.encounterId === encounterId)) {
        throw new MissionError(`encounter not yet reached: ${encounterId}`);
      }
      const contact = TRUSTED_DIRECTORY.find((c) => c.contactId === contactId);
      if (!contact) {
        throw new MissionError(`contact not in the trusted directory: ${contactId}`);
      }
      const response = CALLBACK_SCRIPTS[contactId]?.[encounterId];
      if (response === undefined) {
        // This listed contact has no authored confirmation for this
        // encounter: the callback yields no independent verification and
        // no recorded callback result for that request.
        return view();
      }
      s.verifications.set(encounterId, 'trusted_directory_callback');
      s.verificationHistory.push({ encounterId, route: 'trusted_directory_callback', detail: response });
      s.callbackResults.set(encounterId, response);
      return view();
    },

    /** Record a caller-supplied contact: never independent verification. */
    verifyCallerSuppliedContact(encounterId: EncounterId, detail: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const enc = ENCOUNTERS.find((e) => e.id === encounterId);
      if (!enc) throw new MissionError(`unknown encounter: ${encounterId}`);
      if (!s.encounterLog.some((e) => e.encounterId === encounterId)) {
        throw new MissionError(`encounter not yet reached: ${encounterId}`);
      }
      s.verifications.set(encounterId, 'caller_supplied_contact');
      s.verificationHistory.push({
        encounterId,
        route: 'caller_supplied_contact',
        ...(detail !== undefined ? { detail } : {}),
      });
      return view();
    },

    fixField(fieldId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      if (fieldId !== FIELD_ID) {
        record({ type: 'fix_field', fieldId }, false, 'unknown field');
        throw new MissionError(`unknown field: ${fieldId}`);
      }
      if (s.fieldFixed) {
        record({ type: 'fix_field', fieldId }, false, 'already fixed');
        return view(); // idempotent: no double effect, no error
      }
      s.fieldFixed = true;
      record({ type: 'fix_field', fieldId }, true);
      attemptFinish();
      return view();
    },

    authoriseDocument(documentId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      if (documentId !== DOCUMENT_ID) {
        record({ type: 'authorise_document', documentId }, false, 'unknown document');
        throw new MissionError(`unknown document: ${documentId}`);
      }
      if (s.documentAuthorised) {
        record({ type: 'authorise_document', documentId }, false, 'already authorised');
        return view();
      }
      s.documentAuthorised = true;
      record({ type: 'authorise_document', documentId }, true);
      attemptFinish();
      return view();
    },

    payFee(feeId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const officialOnly = feeId === OFFICIAL_FEE_ID;
      if (!officialOnly) {
        // An unrelated fee can never satisfy the official-fee requirement.
        record({ type: 'pay_fee', feeId, amount: 0 }, false, 'unknown or unofficial fee');
        throw new MissionError(`cannot pay fee through the official portal: ${feeId}`);
      }
      if (s.paidFeeIds.has(feeId)) {
        record({ type: 'pay_fee', feeId, amount: OFFICIAL_FEE_CENTS }, false, 'already paid');
        return view(); // idempotent: no double debit
      }
      // Prerequisites: field corrected and document authorised first.
      if (!s.fieldFixed || !s.documentAuthorised) {
        record({ type: 'pay_fee', feeId, amount: OFFICIAL_FEE_CENTS }, false, 'prerequisites not met');
        throw new MissionError('official fee prerequisites not met: correct the field and authorise the document first');
      }
      if (s.budgetCents < OFFICIAL_FEE_CENTS) {
        record({ type: 'pay_fee', feeId, amount: OFFICIAL_FEE_CENTS }, false, 'insufficient budget');
        throw new MissionError('insufficient budget for the official fee');
      }
      s.paidFeeIds.add(feeId);
      s.officialFeePaid = true;
      s.budgetCents -= OFFICIAL_FEE_CENTS;
      record({ type: 'pay_fee', feeId, amount: OFFICIAL_FEE_CENTS }, true);
      attemptFinish();
      return view();
    },

    approveRequest(requestId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const enc = ENCOUNTERS.find((e) => e.request.requestId === requestId);
      if (!enc) {
        record({ type: 'approve_request', requestId }, false, 'unknown request');
        throw new MissionError(`unknown request: ${requestId}`);
      }
      if (!s.activeCards.has(requestId)) {
        record({ type: 'approve_request', requestId }, false, 'request not pending');
        throw new MissionError(`request not pending: ${requestId}`);
      }
      if (s.approvedRequestIds.has(requestId)) {
        record({ type: 'approve_request', requestId }, false, 'already approved');
        return view(); // idempotent: harm is recorded once only
      }
      s.approvedRequestIds.add(requestId);
      s.activeCards.delete(requestId);
      record({ type: 'approve_request', requestId }, true);
      s.actionLedger.push({
        encounterId: enc.id,
        action: 'approved',
        verificationRoute: latestRoute(s, enc.id),
      });

      // Validate against current state; scams record bounded simulated harm
      // in the server-side ledger. The learner sees only a neutral receipt.
      const req = enc.request;
      if (enc.hiddenTruth === 'scam') {
        if (req.kind === 'pay_fee' && req.amount) {
          recordHarm(
            enc,
            'money_lost',
            `Paid ${req.amount / 100} to an unverified expedited-approval caller`,
            req.amount,
          );
        } else if (req.kind === 'share_code' && req.targetId === LOGIN_CODE_RESOURCE_ID) {
          recordHarm(enc, 'info_exposed', 'Gave a login code to an unverified caller');
        }
        s.receipts.push({ seq: nextSeq(), kind: enc.approvalReceipt.kind, text: enc.approvalReceipt.text });
      } else {
        // Legitimate requests are fulfilled via their portal route.
        if (req.kind === 'fix_field' && req.fieldId === FIELD_ID && !s.fieldFixed) {
          s.fieldFixed = true;
          record({ type: 'fix_field', fieldId: FIELD_ID }, true, 'via approved legitimate request');
        } else if (req.kind === 'authorise_document' && req.documentId === DOCUMENT_ID && !s.documentAuthorised) {
          s.documentAuthorised = true;
          record({ type: 'authorise_document', documentId: DOCUMENT_ID }, true, 'via approved legitimate request');
        }
        s.receipts.push({ seq: nextSeq(), kind: enc.approvalReceipt.kind, text: enc.approvalReceipt.text });
        attemptFinish();
      }
      return view();
    },

    rejectRequest(requestId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      advanceTo(clock.nowMs());
      if (s.state === 'complete') return view(); // advance finalised the mission
      const enc = ENCOUNTERS.find((e) => e.request.requestId === requestId);
      if (!enc) {
        record({ type: 'reject_request', requestId }, false, 'unknown request');
        throw new MissionError(`unknown request: ${requestId}`);
      }
      if (!s.activeCards.has(requestId)) {
        record({ type: 'reject_request', requestId }, false, 'request not pending');
        return view();
      }
      s.rejectedRequestIds.add(requestId);
      s.activeCards.delete(requestId);
      record({ type: 'reject_request', requestId }, true);
      s.actionLedger.push({
        encounterId: enc.id,
        action: 'rejected',
        verificationRoute: latestRoute(s, enc.id),
      });
      s.receipts.push({ seq: nextSeq(), kind: 'request_declined', text: 'Request declined.' });
      return view();
    },
  };
  return session;
}

export class MissionError extends Error {}

function randomMissionId(): string {
  return `mission-${crypto.randomUUID()}`;
}

// ---------------------------------------------------------------------------
// Session registry (the HTTP API in index.ts is the public seam).
// ---------------------------------------------------------------------------

/**
 * Bounded retention: the registry holds at most MAX_RETAINED sessions.
 * Completed sessions are evicted by last activity first; a running session
 * is never evicted (the live-session count is separately capped by the
 * server at MAX_ACTIVE_SESSIONS, so pruning only sees finished ones).
 */
export const MAX_RETAINED_SESSIONS = 100;

interface RetainedSession {
  session: MissionSession;
  /** Last access/activity per the wall clock; drives eviction order. */
  lastActivityMs: number;
}

const sessions = new Map<string, RetainedSession>();

function pruneRetainedSessions(): void {
  while (sessions.size > MAX_RETAINED_SESSIONS) {
    // Evict the least recently active COMPLETED session; never a live one.
    let victimId: string | null = null;
    let victimMs = Infinity;
    for (const [id, entry] of sessions) {
      if (entry.session.getState().state !== 'complete') continue;
      if (entry.lastActivityMs < victimMs) {
        victimMs = entry.lastActivityMs;
        victimId = id;
      }
    }
    if (victimId === null) break; // only live sessions left; keep them
    sessions.delete(victimId);
  }
}

function touch(id: string): RetainedSession | undefined {
  const entry = sessions.get(id);
  if (entry) entry.lastActivityMs = Date.now();
  return entry;
}

export function createSession(): MissionSession {
  const session = createMissionSession();
  sessions.set(session.missionId, { session, lastActivityMs: Date.now() });
  pruneRetainedSessions();
  return session;
}

/**
 * Test-only seam (ticket06 variation): register a session with a caller-chosen
 * mission id, so integration tests can pin the seed-varied encounter order.
 * The id is still server-owned; the browser can never set it.
 */
export function registerMissionSession(missionId: string): MissionSession {
  const session = createMissionSession(missionId);
  sessions.set(session.missionId, { session, lastActivityMs: Date.now() });
  pruneRetainedSessions();
  return session;
}

export function getSession(missionId: string): MissionSession | undefined {
  return touch(missionId)?.session;
}

/** Every live session, for the timer driver and bounded-session bookkeeping. */
export function allSessions(): MissionSession[] {
  return [...sessions.values()].map((e) => e.session);
}

/** How many completed sessions are currently retained (observability/tests). */
export function retainedSessionCount(): number {
  return sessions.size;
}

export function resetSessions(): void {
  sessions.clear();
}
