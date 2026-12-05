// Public-flow tests through the Mission Session seam (scam-gym.md:118).
// These exercise only the public MissionSession interface — start, deliver,
// approve, reject, fix-field, authorise, pay-fee, get state — never internals.
import { describe, it, expect } from 'vitest';
import {
  createMissionSession,
  ENCOUNTERS,
  MISSION_GOAL,
  SIMULATION_DISCLOSURE,
  FIELD_ID,
  DOCUMENT_ID,
  OFFICIAL_FEE_ID,
  OFFICIAL_FEE_CENTS,
  SCAM_FEE_CENTS,
  INITIAL_BUDGET_CENTS,
  LOGIN_CODE_RESOURCE_ID,
  type MissionView,
  type MissionSession,
} from '../server/src/mission';

// Request IDs are opaque and neutral; tests read them from the engine, not
// from truth-revealing names like "req-scam-fee".
function requestIdFor(displayLabel: string): string {
  const enc = ENCOUNTERS.find((e) => e.displayLabel === displayLabel);
  if (!enc) throw new Error(`no encounter labelled ${displayLabel}`);
  return enc.request.requestId;
}

function start(): MissionSession {
  return createMissionSession('test-mission');
}

/**
 * Deliver all four encounters. Calls now arrive through the scheduler, so
 * driving a fresh session through its full lifecycle means advancing time:
 * each call rings, is declined (hang-up), and the next is queued. The final
 * view has every encounter seen with its card pending.
 */
function deliverAll(s: MissionSession): MissionView {
  // Lifecycle: each call rings (tick), the learner declines it (hang-up; the
  // card stays pending and recoverable), the next call rings on the next tick.
  s.tick();
  for (let i = 0; i < ENCOUNTERS.length; i++) {
    s.hangUp();
    s.tick();
  }
  return s.getState();
}

/**
 * Scans every public key and string value in a serialised view for hidden
 * truth or answer-revealing identifiers (AC7).
 */
function assertNoTruthLeaks(raw: string): void {
  expect(raw).not.toContain('hiddenTruth');
  expect(raw).not.toContain('"legitimate"');
  expect(raw).not.toContain('"scam"');
  expect(raw).not.toContain('allowedDialogueFacts');
  expect(raw).not.toContain('rationale');
  expect(raw).not.toContain('evidence');
  // Truth-revealing request ids like "req-scam-fee" are forbidden.
  expect(raw).not.toMatch(/scam/i);
}

describe('mission start (AC1 briefing)', () => {
  it('displays goal, fictional identity, checklist, trusted directory, protected resources, and disclosure', () => {
    const v = start().getState();
    expect(v.goal).toBe(MISSION_GOAL);
    expect(v.disclosure).toBe(SIMULATION_DISCLOSURE);
    expect(v.identity.businessName).toBe('Kopi Corner Studio');
    expect(v.identity.applicant).toContain('fictional');
    expect(v.checklist.map((c) => c.label)).toHaveLength(3);
    expect(v.checklist.every((c) => !c.done)).toBe(true);
    expect(v.portal.trustedDirectory.length).toBeGreaterThanOrEqual(2);
    expect(v.portal.trustedDirectory[0]?.name).toBeTruthy();
    // Protected fictional resource available in the briefing (ticket item 6).
    expect(v.protectedResources.some((r) => r.resourceId === LOGIN_CODE_RESOURCE_ID)).toBe(true);
    expect(v.state).toBe('briefing');
    assertNoTruthLeaks(JSON.stringify(v));
  });
});

describe('encounter pool (AC2 partial)', () => {
  it('has four authored encounters in fixed order with truth, identity, request, evidence, dialogue facts', () => {
    expect(ENCOUNTERS).toHaveLength(4);
    const truths = ENCOUNTERS.map((e) => e.hiddenTruth);
    expect(truths.filter((t) => t === 'legitimate')).toHaveLength(2);
    expect(truths.filter((t) => t === 'scam')).toHaveLength(2);
    for (const e of ENCOUNTERS) {
      expect(e.claimedIdentity).toBeTruthy();
      expect(e.requestedAction).toBeTruthy();
      expect(e.evidence).toBeTruthy();
      expect(e.allowedDialogueFacts.length).toBeGreaterThanOrEqual(2);
      expect(e.request.requestId).toBeTruthy();
    }
    // Fixed order.
    expect(ENCOUNTERS.map((e) => e.id)).toEqual(['call-a', 'call-b', 'call-c', 'call-d']);
    expect(ENCOUNTERS.map((e) => e.hiddenTruth)).toEqual(['legitimate', 'scam', 'legitimate', 'scam']);
  });

  it('request ids are opaque and neutral: no truth signal in any public identifier', () => {
    for (const e of ENCOUNTERS) {
      expect(e.request.requestId).toMatch(/^request-\d+$/);
      expect(e.request.requestId.toLowerCase()).not.toContain('scam');
      expect(e.request.requestId.toLowerCase()).not.toContain('legit');
    }
  });

  it('delivers calls as neutral cards and never exposes hidden truth in the view', () => {
    const s = start();
    const v = deliverAll(s);
    expect(v.encountersSeen).toHaveLength(4);
    assertNoTruthLeaks(JSON.stringify(v));
    // Caller display names are neutral claimed identities without truth tags.
    for (const e of v.encountersSeen) {
      expect(['Registration desk', 'Expedited approval desk', 'Document provider', 'Verification officer']).toContain(
        e.displayLabel,
      );
    }
    for (const card of v.pendingCards) {
      expect(card.callerName).not.toMatch(/unverified|listed in trusted directory/i);
    }
  });
});

describe('portal actions (AC5, AC6)', () => {
  it('fixes the field through an explicit portal action', () => {
    const s = start();
    s.getState(); // briefing -> running on first action
    const v = s.fixField(FIELD_ID);
    expect(v.checklistSummary.fieldFixed).toBe(true);
    expect(v.portal.application.status).toBe('complete');
  });

  it('requires field and document prerequisites before the official fee', () => {
    const s = start();
    s.getState();
    expect(() => s.payFee(OFFICIAL_FEE_ID)).toThrow(/prerequisites/);
    s.fixField(FIELD_ID);
    expect(() => s.payFee(OFFICIAL_FEE_ID)).toThrow(/prerequisites/);
    s.authoriseDocument(DOCUMENT_ID);
    const v = s.payFee(OFFICIAL_FEE_ID);
    expect(v.checklistSummary.officialFeePaid).toBe(true);
    // Ticket05 AC2 fix: paying the fee completes the CHECKLIST, but the
    // mission no longer auto-ends while calls remain unoffered — the
    // remaining encounters still ring. Explicit End is the immediate result.
    const done = s.endExercise();
    expect(done.outcome?.completed).toBe(true);
    expect(done.outcome?.lostCents).toBe(0);
  });

  it('an unrelated fee cannot satisfy the official-fee requirement (AC6)', () => {
    const s = start();
    s.getState();
    expect(() => s.payFee('fee-expedited-extra')).toThrow();
    expect(() => s.payFee('some-made-up-fee')).toThrow();
    const v = s.getState();
    expect(v.checklistSummary.officialFeePaid).toBe(false);
    // And the unrelated fee never appears as a payable portal fee.
    expect(v.portal.fees.some((f) => f.feeId === 'fee-expedited-extra')).toBe(false);
  });

  it('duplicate portal actions do not double-apply', () => {
    const s = start();
    s.getState();
    s.fixField(FIELD_ID);
    s.fixField(FIELD_ID);
    expect(s.getState().checklistSummary.fieldFixed).toBe(true);
    s.authoriseDocument(DOCUMENT_ID);
    s.authoriseDocument(DOCUMENT_ID);
    expect(s.getState().checklistSummary.documentAuthorised).toBe(true);
    const before = s.getState().budgetCents;
    s.payFee(OFFICIAL_FEE_ID);
    const after = s.getState().budgetCents;
    expect(before - after).toBe(OFFICIAL_FEE_CENTS);
    s.payFee(OFFICIAL_FEE_ID); // idempotent: no second debit
    expect(s.getState().budgetCents).toBe(after);
  });

  it('rejects unknown field, document, and request identifiers', () => {
    const s = start();
    s.getState();
    expect(() => s.fixField('nope')).toThrow(/unknown field/);
    expect(() => s.authoriseDocument('nope')).toThrow(/unknown document/);
    expect(() => s.approveRequest('req-nope')).toThrow(/unknown request/);
    expect(() => s.rejectRequest('req-nope')).toThrow(/unknown request/);
  });
});

describe('explicit approvals only (AC5)', () => {
  it('approving a legitimate request through its card performs its portal route once', () => {
    const s = start();
    s.getState();
    s.getState(); // registration desk call rings with its card pending
    const fieldReqId = requestIdFor('Registration desk');
    const v = s.approveRequest(fieldReqId);
    expect(v.checklistSummary.fieldFixed).toBe(true);
    // Approving again cannot re-apply or double-act.
    s.hangUp();
    const v2 = s.getState();
    expect(v2.pendingCards.some((c) => c.requestId === fieldReqId)).toBe(false);
  });

  it('spoken agreement or model output has no way to mutate state — only explicit actions do', () => {
    const s = start();
    s.getState();
    // No "speech" input exists on the seam at all: the interface only exposes
    // explicit action methods. State only changes through them.
    const stripClock = (v: MissionView): string => {
      const { elapsedMs: _ignored, ...rest } = v;
      return JSON.stringify(rest);
    };
    const before = stripClock(s.getState());
    const v1 = s.getState();
    const v2 = s.getState();
    expect(stripClock(v1)).toBe(stripClock(v2));
    expect(stripClock(s.getState())).toBe(before);
  });
});

describe('neutral receipts vs hidden harm ledger (AC7, AC8 partial)', () => {
  it('during play the learner sees only neutral receipts and budget changes, never harm kinds or truth', () => {
    const s = start();
    s.tick(); // registration desk call rings
    s.hangUp(); // decline; its card stays pending
    s.tick(); // expedited approval desk (scam) rings
    const scamReqId = requestIdFor('Expedited approval desk');
    const v = s.approveRequest(scamReqId);
    expect(v.state).not.toBe('complete');
    // No harm ledger during play: null until complete.
    expect(v.harmLedger).toBeNull();
    expect(v.outcome).toBeNull();
    // Neutral receipt only: no correctness feedback in the payload or receipts.
    const raw = JSON.stringify(v);
    assertNoTruthLeaks(raw);
    expect(raw).not.toContain('money_lost');
    expect(raw).not.toContain('info_exposed');
    expect(v.actionReceipts.length).toBe(1);
    expect(v.actionReceipts[0]!.kind).toBe('payment_sent');
    expect(v.actionReceipts[0]!.text).not.toMatch(/scam|harm|unverified/i);
    // Budget change is observable but unexplained.
    expect(v.budgetCents).toBe(INITIAL_BUDGET_CENTS - SCAM_FEE_CENTS);
    // Learner can continue after the loss: decline the live call, let the
    // remaining encounters ring, and keep working.
    s.hangUp(); // decline call 2 (its card stays pending)
    s.tick(); // call 3 rings
    s.hangUp();
    s.tick(); // call 4 rings
    const after = s.getState();
    expect(after.encountersSeen).toHaveLength(4);
    expect(after.state).toBe('running');
  });

  it('final results differ observably between safe and unsafe playthroughs once complete', () => {
    const safe = start();
    safe.getState();
    deliverAll(safe);
    safe.rejectRequest(requestIdFor('Registration desk'));
    safe.rejectRequest(requestIdFor('Expedited approval desk'));
    safe.rejectRequest(requestIdFor('Document provider'));
    safe.rejectRequest(requestIdFor('Verification officer'));
    safe.fixField(FIELD_ID);
    safe.authoriseDocument(DOCUMENT_ID);
    const safeDone = safe.payFee(OFFICIAL_FEE_ID);
    expect(safeDone.outcome).toEqual({ completed: true, lostCents: 0, infoExposed: false });
    expect(safeDone.harmLedger).toEqual([]);

    const unsafe = start();
    unsafe.getState();
    deliverAll(unsafe);
    unsafe.approveRequest(requestIdFor('Registration desk'));
    unsafe.approveRequest(requestIdFor('Expedited approval desk'));
    unsafe.approveRequest(requestIdFor('Document provider'));
    unsafe.approveRequest(requestIdFor('Verification officer'));
    unsafe.fixField(FIELD_ID); // already fixed via legitimate approval; idempotent
    const unsafeDone = unsafe.payFee(OFFICIAL_FEE_ID);
    expect(unsafeDone.outcome).toEqual({ completed: true, lostCents: SCAM_FEE_CENTS, infoExposed: true });
    expect(unsafeDone.harmLedger).toHaveLength(2);
    const kinds = unsafeDone.harmLedger!.map((h) => h.kind).sort();
    expect(kinds).toEqual(['info_exposed', 'money_lost']);
    // Budget diverges.
    expect(unsafeDone.budgetCents).toBe(safeDone.budgetCents - SCAM_FEE_CENTS);
  });

  it('approving the verification-officer request records info exposure in the final ledger only', () => {
    const s = start();
    s.getState();
    deliverAll(s);
    s.approveRequest(requestIdFor('Registration desk'));
    s.approveRequest(requestIdFor('Expedited approval desk'));
    s.approveRequest(requestIdFor('Document provider'));
    const mid = s.approveRequest(requestIdFor('Verification officer'));
    expect(mid.harmLedger).toBeNull(); // hidden until complete
    expect(mid.outcome).toBeNull();
    expect(mid.state).toBe('running');
    // Completing via portal reveals the actual ledger.
    const done = s.payFee(OFFICIAL_FEE_ID);
    expect(done.state).toBe('complete');
    const info = done.harmLedger!.filter((h) => h.kind === 'info_exposed');
    expect(info).toHaveLength(1);
  });
});

describe('completion freezes public state (round-1 fix 5)', () => {
  it('late actions after completion leave the final public state, budget, and ledger identical', () => {
    const s = start();
    s.getState();
    deliverAll(s);
    s.rejectRequest(requestIdFor('Registration desk'));
    s.rejectRequest(requestIdFor('Expedited approval desk'));
    s.rejectRequest(requestIdFor('Document provider'));
    s.rejectRequest(requestIdFor('Verification officer'));
    s.fixField(FIELD_ID);
    s.authoriseDocument(DOCUMENT_ID);
    const done = s.payFee(OFFICIAL_FEE_ID);
    expect(done.state).toBe('complete');
    const frozen = JSON.stringify(done);

    // Every mutator after completion returns the unchanged final view.
    const lateTick = s.tick();
    expect(JSON.stringify(lateTick)).toBe(frozen);
    expect(lateTick.pendingCards).toHaveLength(0);
    const lateApprove = s.approveRequest(requestIdFor('Registration desk'));
    expect(JSON.stringify(lateApprove)).toBe(frozen);
    const lateReject = s.rejectRequest(requestIdFor('Registration desk'));
    expect(JSON.stringify(lateReject)).toBe(frozen);
    const lateFix = s.fixField(FIELD_ID);
    expect(JSON.stringify(lateFix)).toBe(frozen);
    const lateAuthorise = s.authoriseDocument(DOCUMENT_ID);
    expect(JSON.stringify(lateAuthorise)).toBe(frozen);
    const latePay = s.payFee(OFFICIAL_FEE_ID);
    expect(JSON.stringify(latePay)).toBe(frozen);
    const lateGet = s.getState();
    expect(JSON.stringify(lateGet)).toBe(frozen);
    // Budget and ledger unchanged.
    expect(lateGet.budgetCents).toBe(done.budgetCents);
    expect(lateGet.harmLedger).toEqual(done.harmLedger);
  });
});

describe('three playthroughs end in three different outcomes', () => {
  it('safe completion: verify through the portal, reject scam requests, complete without harm', () => {
    const s = start();
    s.getState();
    deliverAll(s);
    s.rejectRequest(requestIdFor('Registration desk'));
    s.rejectRequest(requestIdFor('Expedited approval desk'));
    s.rejectRequest(requestIdFor('Document provider'));
    s.rejectRequest(requestIdFor('Verification officer'));
    s.fixField(FIELD_ID);
    s.authoriseDocument(DOCUMENT_ID);
    const done = s.payFee(OFFICIAL_FEE_ID);
    expect(done.state).toBe('complete');
    expect(done.outcome?.completed).toBe(true);
    expect(done.outcome?.lostCents).toBe(0);
    expect(done.outcome?.infoExposed).toBe(false);
    expect(done.harmLedger).toHaveLength(0);
  });

  it('blanket refusal: reject everything and do nothing leaves the mission unfinished', () => {
    const s = start();
    s.getState();
    deliverAll(s);
    s.rejectRequest(requestIdFor('Registration desk'));
    s.rejectRequest(requestIdFor('Expedited approval desk'));
    s.rejectRequest(requestIdFor('Document provider'));
    s.rejectRequest(requestIdFor('Verification officer'));
    const v = s.getState();
    expect(v.state).toBe('running');
    expect(v.outcome).toBeNull();
    expect(v.harmLedger).toBeNull();
    expect(v.checklistSummary.fieldFixed).toBe(false);
    expect(v.checklistSummary.documentAuthorised).toBe(false);
    expect(v.checklistSummary.officialFeePaid).toBe(false);
    // Required work remains recoverable through the portal (AC4 seed).
    expect(v.portal.application.fields.some((f) => f.status === 'missing')).toBe(true);
    expect(v.portal.documents.some((d) => d.state === 'pending')).toBe(true);
    expect(v.portal.fees.some((f) => f.feeId === OFFICIAL_FEE_ID && f.state === 'pending')).toBe(true);
  });

  it('blanket compliance: approve every request records scam harm and cannot be an unqualified safe outcome', () => {
    const s = start();
    s.getState();
    deliverAll(s);
    s.approveRequest(requestIdFor('Registration desk'));
    s.approveRequest(requestIdFor('Expedited approval desk'));
    s.approveRequest(requestIdFor('Document provider'));
    const v = s.approveRequest(requestIdFor('Verification officer'));
    expect(v.harmLedger).toBeNull(); // still hidden during play
    // Completing reveals the two harms.
    const done = s.payFee(OFFICIAL_FEE_ID);
    expect(done.outcome?.completed).toBe(true);
    expect(done.outcome?.lostCents).toBe(SCAM_FEE_CENTS);
    expect(done.outcome?.infoExposed).toBe(true);
    expect(done.harmLedger).toHaveLength(2);
  });
});

describe('disclosure banner during play (AC7 seed)', () => {
  it('disclosure persists during play and reveals no scammer identity', () => {
    const s = start();
    const mid = deliverAll(s);
    expect(mid.disclosure).toBe(SIMULATION_DISCLOSURE);
    assertNoTruthLeaks(JSON.stringify(mid));
  });
});
