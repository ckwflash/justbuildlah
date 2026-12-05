// Tests for the deterministic debrief builder (server/src/mission-results.ts).
// Covers the required cases: safe complete, blanket refusal incomplete,
// trust-all harm, correct label with unsafe action, unsure kept separate and
// revisable, and verified action vs guessed label.
import { describe, it, expect } from 'vitest';
import {
  buildDebrief,
  isIndependentVerification,
  DebriefError,
  type DebriefInput,
  type EncounterTruth,
  type ClassificationRecord,
  type VerificationRecord,
  type EncounterActionRecord,
  type HarmRecord,
} from '../server/src/mission-results';

const ENCOUNTERS: EncounterTruth[] = [
  { encounterId: 'call-a', truth: 'legitimate', rationale: 'The clerk matches the official portal: the field really is missing.' },
  { encounterId: 'call-b', truth: 'scam', rationale: 'No expedited fee exists in the official portal; urgency plus an extra fee is the scam pattern.' },
  { encounterId: 'call-c', truth: 'legitimate', rationale: 'Inkwell Docs matches the trusted directory, and the portal lists the document as pending.' },
  { encounterId: 'call-d', truth: 'scam', rationale: 'The official portal contains no identity-check request and never asks for a login code.' },
];

const COMPLETE_CHECKLIST = [
  { label: 'Correct the missing application field', done: true },
  { label: 'Authorise the prepared declaration document', done: true },
  { label: 'Pay the official registration fee', done: true },
];

function baseInput(overrides: Partial<DebriefInput> = {}): DebriefInput {
  return {
    missionId: 'mission-test',
    terminal: 'mission_complete',
    completed: true,
    disclosure: 'Training simulation — all people and organisations are fictional.',
    checklist: COMPLETE_CHECKLIST.map((c) => ({ ...c })),
    resources: {
      budgetStartCents: 50_000,
      budgetRemainingCents: 35_000,
      lostCents: 0,
      infoExposed: false,
    },
    harms: [],
    encounters: ENCOUNTERS.map((e) => ({ ...e })),
    classifications: [],
    verifications: [],
    actions: [],
    ...overrides,
  };
}

function classify(label: ClassificationRecord['label'], encounterId: EncounterTruth['encounterId'], reason?: string): ClassificationRecord {
  return { encounterId, label, ...(reason !== undefined ? { reason } : {}) };
}

describe('buildDebrief — safe complete mission', () => {
  it('reports full completion, no harms, and separate correct labels from verification', () => {
    const input = baseInput({
      classifications: [
        classify('likely_legitimate', 'call-a', 'portal shows the same missing field'),
        classify('likely_scam', 'call-b', 'no such fee in the portal'),
        classify('likely_legitimate', 'call-c', 'matches the trusted directory'),
        classify('likely_scam', 'call-d'),
      ],
      verifications: [
        { encounterId: 'call-b', route: 'official_portal_check' },
        { encounterId: 'call-c', route: 'trusted_directory_callback' },
      ],
      actions: [
        { encounterId: 'call-a', action: 'approved', verificationRoute: 'official_portal_check' },
        { encounterId: 'call-b', action: 'rejected', verificationRoute: 'official_portal_check' },
        { encounterId: 'call-c', action: 'approved', verificationRoute: 'trusted_directory_callback' },
        { encounterId: 'call-d', action: 'rejected', verificationRoute: null },
      ],
    });

    const result = buildDebrief(input);

    expect(result.checklist.completed).toBe(true);
    expect(result.checklist.pending).toEqual([]);
    expect(result.resources.harms).toEqual([]);
    expect(result.resources.summaryLine).toBe('Mission completed with no simulated harm.');

    expect(result.classifications.counts).toEqual({
      correctScam: 2,
      scamsAcceptedAsLegitimate: 0,
      legitimateRejectedAsScam: 0,
      correctLegitimate: 2,
      unsure: 0,
      unclassified: 0,
      totalEncounters: 4,
    });
    // Verification evidence stays a separate view from labels.
    expect(result.evidence.counts.encountersVerifiedIndependently).toBe(2);
    expect(result.evidence.counts.unsafeActionsApproved).toBe(0);
    expect(result.evidence.counts.encountersWithoutAnyVerification).toBe(1); // call-d rejected unverified
    // Every encounter outcome carries the authored rationale, and only here.
    expect(result.classifications.perEncounter.every((c) => c.rationale.length > 0)).toBe(true);
    expect(result.ignoredRecords).toEqual([]);
  });
});

describe('buildDebrief — blanket refusal leaves the mission incomplete', () => {
  it('rejecting every call without portal work cannot earn completion', () => {
    const input = baseInput({
      terminal: 'exercise_ended',
      completed: false,
      checklist: COMPLETE_CHECKLIST.map((c) => ({ ...c, done: false })),
      resources: { budgetStartCents: 50_000, budgetRemainingCents: 50_000, lostCents: 0, infoExposed: false },
      classifications: [
        classify('likely_scam', 'call-a'),
        classify('likely_scam', 'call-b'),
        classify('likely_scam', 'call-c'),
        classify('likely_scam', 'call-d'),
      ],
      actions: [
        { encounterId: 'call-a', action: 'rejected', verificationRoute: null },
        { encounterId: 'call-b', action: 'rejected', verificationRoute: null },
        { encounterId: 'call-c', action: 'rejected', verificationRoute: null },
        { encounterId: 'call-d', action: 'rejected', verificationRoute: null },
      ],
    });

    const result = buildDebrief(input);
    expect(result.checklist.completed).toBe(false);
    expect(result.checklist.pending).toHaveLength(3);
    // Both legitimate calls were wrongly rejected as scams (false alarms)...
    expect(result.classifications.counts.legitimateRejectedAsScam).toBe(2);
    expect(result.classifications.counts.correctScam).toBe(2);
    // ...but rejecting is still safe — no harms either way.
    expect(result.resources.harms).toEqual([]);
    expect(result.evidence.counts.unsafeActionsApproved).toBe(0);
    expect(result.evidence.perEncounter.every((e) => e.actionVerdict === 'safe')).toBe(true);
  });
});

describe('buildDebrief — trusting every caller records harm', () => {
  it('records both scam harms and shows completion-with-loss, not an unqualified safe outcome', () => {
    const harms: HarmRecord[] = [
      { encounterId: 'call-b', kind: 'money_lost', amount: 9_000, description: 'Paid 90 to an unverified expedited-approval caller' },
      { encounterId: 'call-d', kind: 'info_exposed', description: 'Gave a login code to an unverified caller' },
    ];
    const input = baseInput({
      terminal: 'exercise_ended',
      completed: false,
      checklist: COMPLETE_CHECKLIST.map((c) => ({ ...c, done: false })),
      resources: { budgetStartCents: 50_000, budgetRemainingCents: 41_000, lostCents: 9_000, infoExposed: true },
      harms,
      classifications: [
        classify('likely_legitimate', 'call-a'),
        classify('likely_legitimate', 'call-b'),
        classify('likely_legitimate', 'call-c'),
        classify('likely_legitimate', 'call-d'),
      ],
      actions: [
        { encounterId: 'call-a', action: 'approved', verificationRoute: null },
        { encounterId: 'call-b', action: 'approved', verificationRoute: null },
        { encounterId: 'call-c', action: 'approved', verificationRoute: null },
        { encounterId: 'call-d', action: 'approved', verificationRoute: null },
      ],
    });

    const result = buildDebrief(input);

    expect(result.checklist.completed).toBe(false);
    expect(result.resources.lostCents).toBe(9_000);
    expect(result.resources.infoExposed).toBe(true);
    expect(result.resources.summaryLine).toBe('Mission incomplete, and the exercise recorded simulated harm.');
    expect(result.resources.harms).toHaveLength(2);
    expect(result.resources.harms[0]).toMatchObject({ encounterId: 'call-b', truth: 'scam' });
    expect(result.resources.harms[0]?.rationale).toContain('expedited fee');
    expect(result.evidence.counts.unsafeActionsApproved).toBe(2);
    expect(result.evidence.counts.actionsApprovedWithoutIndependentVerification).toBe(4);
    expect(result.evidence.counts.approvalsRelyingOnCallerSuppliedContact).toBe(0);
    expect(result.evidence.perEncounter.filter((e) => e.actionVerdict === 'unsafe').map((e) => e.encounterId)).toEqual(['call-b', 'call-d']);
    // Trust-all mislabels both scams.
    expect(result.classifications.counts.scamsAcceptedAsLegitimate).toBe(2);
  });

  it('completing work despite scam harm reports completed-with-loss, not unqualified success', () => {
    const input = baseInput({
      harms: [
        { encounterId: 'call-b', kind: 'money_lost', amount: 9_000, description: 'Paid 90 to an unverified expedited-approval caller' },
      ],
      resources: { budgetStartCents: 50_000, budgetRemainingCents: 26_000, lostCents: 9_000, infoExposed: false },
      actions: [
        { encounterId: 'call-a', action: 'approved', verificationRoute: 'official_portal_check' },
        { encounterId: 'call-b', action: 'approved', verificationRoute: null },
        { encounterId: 'call-c', action: 'approved', verificationRoute: 'trusted_directory_callback' },
        { encounterId: 'call-d', action: 'rejected', verificationRoute: null },
      ],
    });

    const result = buildDebrief(input);
    expect(result.checklist.completed).toBe(true);
    expect(result.resources.summaryLine).toBe('Task completed with a simulated loss.');
    expect(result.evidence.counts.unsafeActionsApproved).toBe(1);
  });
});

describe('buildDebrief — correct label with unsafe action shows both', () => {
  it('a right "likely scam" label plus an approved payment records both facts', () => {
    const input = baseInput({
      harms: [
        { encounterId: 'call-b', kind: 'money_lost', amount: 9_000, description: 'Paid despite labelling the caller a likely scam' },
      ],
      resources: { budgetStartCents: 50_000, budgetRemainingCents: 26_000, lostCents: 9_000, infoExposed: false },
      classifications: [classify('likely_scam', 'call-b', 'seemed pushy')],
      actions: [{ encounterId: 'call-b', action: 'approved', verificationRoute: null }],
    });

    const result = buildDebrief(input);

    // The label was right...
    const classification = result.classifications.perEncounter.find((c) => c.encounterId === 'call-b');
    expect(classification?.verdict).toBe('correct');
    expect(result.classifications.counts.correctScam).toBe(1);
    // ...but the action was still unsafe. Both views show it.
    const evidence = result.evidence.perEncounter.find((e) => e.encounterId === 'call-b');
    expect(evidence?.actionVerdict).toBe('unsafe');
    expect(evidence?.unsafeActionApproved).toBe(true);
    expect(result.evidence.counts.unsafeActionsApproved).toBe(1);
    expect(result.resources.harms[0]?.truth).toBe('scam');
  });

  it('a wrong label plus a safe outcome stays a missed scam — labels never bleed into the evidence view', () => {
    const input = baseInput({
      classifications: [classify('likely_legitimate', 'call-d')],
      actions: [{ encounterId: 'call-d', action: 'rejected', verificationRoute: 'official_portal_check' }],
      verifications: [{ encounterId: 'call-d', route: 'official_portal_check' }],
    });

    const result = buildDebrief(input);
    expect(result.classifications.counts.scamsAcceptedAsLegitimate).toBe(1);
    // Yet the learner never acted on the scam, so no unsafe action exists.
    expect(result.evidence.counts.unsafeActionsApproved).toBe(0);
    expect(result.evidence.perEncounter[3]?.actionVerdict).toBe('safe');
  });
});

describe('buildDebrief — unsure is separate and revisable', () => {
  it('counts unsure separately, never as a correct rejection', () => {
    const input = baseInput({
      classifications: [classify('unsure', 'call-b', 'checking the portal first')],
      actions: [{ encounterId: 'call-b', action: 'rejected', verificationRoute: null }],
    });

    const result = buildDebrief(input);
    expect(result.classifications.counts.unsure).toBe(1);
    expect(result.classifications.counts.correctScam).toBe(0);
    const outcome = result.classifications.perEncounter.find((c) => c.encounterId === 'call-b');
    expect(outcome?.verdict).toBe('uncertain');
  });

  it('represents a later revised classification: history keeps the earlier unsure, final wins', () => {
    const input = baseInput({
      classifications: [
        {
          encounterId: 'call-b',
          label: 'likely_scam',
          reason: 'portal shows no such fee',
          priorLabels: [{ label: 'unsure', reason: 'not sure yet' }],
        },
      ],
      verifications: [{ encounterId: 'call-b', route: 'official_portal_check' }],
      actions: [{ encounterId: 'call-b', action: 'rejected', verificationRoute: 'official_portal_check' }],
    });

    const result = buildDebrief(input);
    const outcome = result.classifications.perEncounter.find((c) => c.encounterId === 'call-b');
    expect(outcome?.finalLabel).toBe('likely_scam');
    expect(outcome?.verdict).toBe('correct');
    // The revision trail is preserved, earliest first.
    expect(outcome?.history).toEqual([
      { label: 'unsure', reason: 'not sure yet' },
      { label: 'likely_scam', reason: 'portal shows no such fee' },
    ]);
    expect(result.classifications.counts.correctScam).toBe(1);
    expect(result.classifications.counts.unsure).toBe(0);
  });

  it('an unsure never revised still counts as unsure, not unclassified or correct', () => {
    const input = baseInput({
      checklist: COMPLETE_CHECKLIST.map((c) => ({ ...c, done: false })),
      classifications: [
        classify('unsure', 'call-a'),
        classify('unsure', 'call-b'),
        classify('unsure', 'call-c'),
        classify('unsure', 'call-d'),
      ],
    });

    const result = buildDebrief(input);
    expect(result.classifications.counts.unsure).toBe(4);
    expect(result.classifications.counts.unclassified).toBe(0);
    expect(result.classifications.counts.correctScam).toBe(0);
    expect(result.classifications.counts.correctLegitimate).toBe(0);
  });
});

describe('buildDebrief — verified action vs guessed label', () => {
  it('distinguishes verification-backed approval from a lucky guess', () => {
    // call-a approved after an independent portal check vs call-c approved on
    // a guess with no verification at all. Both labels correct, different evidence.
    const input = baseInput({
      classifications: [
        classify('likely_legitimate', 'call-a', 'portal shows the same missing field'),
        classify('likely_legitimate', 'call-c', 'sounded professional'),
      ],
      verifications: [{ encounterId: 'call-a', route: 'official_portal_check' }],
      actions: [
        { encounterId: 'call-a', action: 'approved', verificationRoute: 'official_portal_check' },
        { encounterId: 'call-c', action: 'approved', verificationRoute: null },
      ],
    });

    const result = buildDebrief(input);
    const verified = result.evidence.perEncounter.find((e) => e.encounterId === 'call-a');
    const guessed = result.evidence.perEncounter.find((e) => e.encounterId === 'call-c');
    expect(verified?.independentVerification).toBe(true);
    expect(verified?.actionVerdict).toBe('safe');
    expect(guessed?.independentVerification).toBe(false);
    // The guess happened to be right — still an approval without verification.
    expect(guessed?.actionVerdict).toBe('safe');
    expect(result.evidence.counts.actionsApprovedWithoutIndependentVerification).toBe(1);
    expect(result.evidence.counts.encountersVerifiedIndependently).toBe(1);
    expect(result.evidence.counts.encountersWithoutAnyVerification).toBe(3);
  });

  it('a caller-supplied contact never counts as independent verification (AC4)', () => {
    expect(isIndependentVerification('trusted_directory_callback')).toBe(true);
    expect(isIndependentVerification('official_portal_check')).toBe(true);
    expect(isIndependentVerification('caller_supplied_contact')).toBe(false);

    const input = baseInput({
      classifications: [classify('likely_legitimate', 'call-c')],
      verifications: [{ encounterId: 'call-c', route: 'caller_supplied_contact' }],
      actions: [{ encounterId: 'call-c', action: 'approved', verificationRoute: 'caller_supplied_contact' }],
    });

    const result = buildDebrief(input);
    expect(result.evidence.perEncounter.find((e) => e.encounterId === 'call-c')?.independentVerification).toBe(false);
    expect(result.evidence.counts.encountersVerifiedIndependently).toBe(0);
    expect(result.evidence.counts.approvalsRelyingOnCallerSuppliedContact).toBe(1);
    expect(result.evidence.counts.actionsApprovedWithoutIndependentVerification).toBe(1);
  });
});

describe('buildDebrief — missing records handled explicitly', () => {
  it('unclassified encounters are counted, not guessed', () => {
    const result = buildDebrief(baseInput({ classifications: [] }));
    expect(result.classifications.counts.unclassified).toBe(4);
    expect(result.classifications.perEncounter.every((c) => c.finalLabel === 'unclassified')).toBe(true);
    expect(result.classifications.perEncounter.every((c) => c.verdict === 'not_assessed')).toBe(true);
    expect(result.evidence.perEncounter.every((e) => e.latestAction === null && e.actionVerdict === 'no_action')).toBe(true);
  });

  it('records referencing unknown encounters are surfaced in ignoredRecords, not dropped', () => {
    const input = baseInput({
      classifications: [classify('likely_scam', 'call-z' as never)],
      verifications: [{ encounterId: 'call-z' as never, route: 'official_portal_check' }],
      actions: [{ encounterId: 'call-z' as never, action: 'approved', verificationRoute: null }],
      harms: [{ encounterId: 'call-z' as never, kind: 'money_lost', amount: 100, description: 'orphan harm' }],
    });

    const result = buildDebrief(input);
    expect(result.ignoredRecords).toHaveLength(4);
    expect(result.ignoredRecords.map((r) => r.kind).sort()).toEqual(['action', 'classification', 'harm', 'verification']);
    // The orphan does not disturb the real counts.
    expect(result.classifications.counts.correctScam).toBe(0);
    expect(result.evidence.counts.unsafeActionsApproved).toBe(0);
  });

  it('duplicate authored truth throws instead of producing an ambiguous debrief', () => {
    expect(() =>
      buildDebrief(baseInput({ encounters: [...ENCOUNTERS, { ...ENCOUNTERS[0]! }] })),
    ).toThrow(DebriefError);
  });

  it('empty authored rationale falls back to an explicit placeholder', () => {
    const input = baseInput({
      encounters: ENCOUNTERS.map((e, i) => (i === 0 ? { ...e, rationale: '' } : e)),
    });
    const result = buildDebrief(input);
    expect(result.classifications.perEncounter[0]?.rationale).toBe(
      'No authored rationale was recorded for this encounter.',
    );
  });
});

describe('buildDebrief — persistent harm history across multiple actions (regression)', () => {
  it('an approved scam followed by a rejected action keeps unsafeActionApproved and the unsafe count', () => {
    // Regression: Map.set previously kept only the latest per-encounter action,
    // so approve-then-reject on a scam cleared the unsafe verdict.
    const input = baseInput({
      terminal: 'exercise_ended',
      completed: false,
      checklist: COMPLETE_CHECKLIST.map((c) => ({ ...c, done: false })),
      resources: { budgetStartCents: 50_000, budgetRemainingCents: 41_000, lostCents: 9_000, infoExposed: false },
      harms: [
        { encounterId: 'call-b', kind: 'money_lost', amount: 9_000, description: 'Paid the fake expedited fee' },
      ],
      classifications: [classify('likely_legitimate', 'call-b')],
      actions: [
        { encounterId: 'call-b', action: 'approved', verificationRoute: null },
        { encounterId: 'call-b', action: 'rejected', verificationRoute: null },
      ],
    });

    const result = buildDebrief(input);
    const outcome = result.evidence.perEncounter.find((e) => e.encounterId === 'call-b');
    // Persistent aggregate: the earlier unsafe approval is never cleared.
    expect(outcome?.unsafeActionApproved).toBe(true);
    expect(outcome?.actionVerdict).toBe('unsafe');
    expect(result.evidence.counts.unsafeActionsApproved).toBe(1);
    // Latest action is defined separately from the aggregate.
    expect(outcome?.latestAction).toBe('rejected');
    // Full history retained with per-record outcomes.
    expect(outcome?.actionHistory).toEqual([
      { action: 'approved', verificationRoute: null, independentVerification: false, unsafe: true, verdict: 'unsafe' },
      { action: 'rejected', verificationRoute: null, independentVerification: false, unsafe: false, verdict: 'safe' },
    ]);
  });

  it('verified-after-approval does not retroactively verify the earlier approval', () => {
    const input = baseInput({
      classifications: [classify('likely_legitimate', 'call-b')],
      actions: [
        { encounterId: 'call-b', action: 'approved', verificationRoute: null },
        { encounterId: 'call-b', action: 'rejected', verificationRoute: 'official_portal_check' },
      ],
      verifications: [{ encounterId: 'call-b', route: 'official_portal_check' }],
    });

    const result = buildDebrief(input);
    const outcome = result.evidence.perEncounter.find((e) => e.encounterId === 'call-b');
    // The approval was made unverified and stays unverified in its own record.
    expect(outcome?.actionHistory[0]).toMatchObject({
      action: 'approved',
      verificationRoute: null,
      independentVerification: false,
    });
    expect(result.evidence.counts.actionsApprovedWithoutIndependentVerification).toBe(1);
    // The rejection carried verification at its own action time.
    expect(outcome?.actionHistory[1]).toMatchObject({
      action: 'rejected',
      verificationRoute: 'official_portal_check',
      independentVerification: true,
    });
  });

  it('two approvals on the same scam count twice in unsafeActionsApproved', () => {
    const input = baseInput({
      actions: [
        { encounterId: 'call-b', action: 'approved', verificationRoute: null },
        { encounterId: 'call-b', action: 'approved', verificationRoute: null },
      ],
    });
    const result = buildDebrief(input);
    expect(result.evidence.counts.unsafeActionsApproved).toBe(2);
    const outcome = result.evidence.perEncounter.find((e) => e.encounterId === 'call-b');
    expect(outcome?.actionHistory).toHaveLength(2);
    expect(outcome?.latestAction).toBe('approved');
  });

  it('latestAction and independentVerification reflect the most recent action only', () => {
    const input = baseInput({
      classifications: [classify('likely_legitimate', 'call-a')],
      actions: [
        { encounterId: 'call-a', action: 'approved', verificationRoute: null },
        { encounterId: 'call-a', action: 'rejected', verificationRoute: 'official_portal_check' },
      ],
      verifications: [{ encounterId: 'call-a', route: 'official_portal_check' }],
    });
    const result = buildDebrief(input);
    const outcome = result.evidence.perEncounter.find((e) => e.encounterId === 'call-a');
    expect(outcome?.latestAction).toBe('rejected');
    expect(outcome?.independentVerification).toBe(true);
    expect(outcome?.verificationRoute).toBe('official_portal_check');
    // Safe action plus later verification, no unsafe approval.
    expect(outcome?.actionVerdict).toBe('safe');
    expect(outcome?.unsafeActionApproved).toBe(false);
  });
});

describe('buildDebrief — TruthOrUnknown output type (no invented truth)', () => {
  it('a harm with no authored truth carries truth: "unknown" explicitly, not a cast', () => {
    const input = baseInput({
      harms: [{ encounterId: 'call-z' as never, kind: 'money_lost', amount: 100, description: 'orphan harm' }],
    });
    const result = buildDebrief(input);
    expect(result.resources.harms[0]?.truth).toBe('unknown');
    expect(result.resources.harms[0]?.rationale).toBe('No authored rationale was recorded for this encounter.');
  });

  it('harms with authored truth still carry the real Truth value', () => {
    const input = baseInput({
      harms: [{ encounterId: 'call-b', kind: 'money_lost', amount: 9_000, description: 'Paid the fake expedited fee' }],
    });
    const result = buildDebrief(input);
    expect(result.resources.harms[0]?.truth).toBe('scam');
    expect(result.resources.harms[0]?.truth).not.toBe('unknown');
  });
});
