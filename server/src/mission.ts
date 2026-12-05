// Deterministic mission engine for Scam Gym ticket 02.
// The server owns all mission state; the browser only receives what the
// learner is currently allowed to see (no hidden truth, no future scripts,
// no answer-revealing identifiers, no mid-play correctness feedback).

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
  /** Deliver the next encounter's request card as an incoming text call. */
  deliverNextCall(): MissionView;
  /** Explicit portal workspace actions (the only way state mutates). */
  fixField(fieldId: string): MissionView;
  authoriseDocument(documentId: string): MissionView;
  payFee(feeId: string): MissionView;
  approveRequest(requestId: string): MissionView;
  rejectRequest(requestId: string): MissionView;
}

interface InternalState {
  missionId: string;
  state: MissionState;
  seq: number;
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

const PROTECTED_RESOURCES = [
  {
    resourceId: LOGIN_CODE_RESOURCE_ID,
    label: 'Login code (fictional device)',
    note: 'A single-use code sent to your fictional device when you sign in. Never share it with anyone who contacts you.',
  },
];

function internalState(missionId: string): InternalState {
  return {
    missionId,
    state: 'briefing',
    seq: 0,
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
  };
}

export function createMissionSession(missionId?: string): MissionSession {
  const s = internalState(missionId ?? randomMissionId());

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

  function maybeComplete(): void {
    if (s.state === 'running' && s.fieldFixed && s.documentAuthorised && s.officialFeePaid) {
      s.completed = true;
      s.state = 'complete';
    }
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
    if (s.state === 'briefing') s.state = 'running';
  }

  const session: MissionSession = {
    get missionId() {
      return s.missionId;
    },

    getState: view,

    deliverNextCall(): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      ensureRunning();
      if (s.nextEncounter >= ENCOUNTERS.length) return view();
      const enc = ENCOUNTERS[s.nextEncounter]!;
      s.nextEncounter += 1;
      s.delivered.push(enc.id);
      const card = publicCard(enc);
      s.activeCards.set(card.requestId, card);
      s.encounterLog.push({ encounterId: enc.id, displayLabel: enc.displayLabel, card });
      return view();
    },

    fixField(fieldId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      ensureRunning();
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
      maybeComplete();
      return view();
    },

    authoriseDocument(documentId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      ensureRunning();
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
      maybeComplete();
      return view();
    },

    payFee(feeId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      ensureRunning();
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
      maybeComplete();
      return view();
    },

    approveRequest(requestId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      ensureRunning();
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
        maybeComplete();
      }
      return view();
    },

    rejectRequest(requestId: string): MissionView {
      const frozen = frozenIfComplete();
      if (frozen) return frozen;
      ensureRunning();
      if (!ENCOUNTERS.some((e) => e.request.requestId === requestId)) {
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

const sessions = new Map<string, MissionSession>();

export function createSession(): MissionSession {
  const session = createMissionSession();
  sessions.set(session.missionId, session);
  return session;
}

export function getSession(missionId: string): MissionSession | undefined {
  return sessions.get(missionId);
}

export function resetSessions(): void {
  sessions.clear();
}
