// HTTP public-flow tests through the Mission Session HTTP seam.
// These drive the real server over fetch: start mission, deliver calls,
// approve/reject request cards, and perform portal actions — never internals.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { createServer } from '../server/src/index';
import { useClientFixture } from './fixtures/client-fixture';

const fixture = useClientFixture();

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(
  () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    }),
);

type View = {
  missionId: string;
  state: string;
  disclosure: string;
  goal: string;
  checklist: { label: string; done: boolean }[];
  budgetCents: number;
  actionReceipts: { seq: number; kind: string; text: string }[];
  protectedResources: { resourceId: string; label: string; note: string }[];
  harmLedger: { kind: string; amount?: number; description: string }[] | null;
  pendingCards: { requestId: string; summary: string; amount?: number; callerName: string }[];
  encountersSeen: { encounterId: string; displayLabel: string }[];
  portal: {
    application: { status: string; fields: { fieldId: string; status: string }[] };
    fees: { feeId: string; amount: number; state: string }[];
    documents: { documentId: string; state: string }[];
    trustedDirectory: { contactId: string; name: string }[];
  };
  checklistSummary: { fieldFixed: boolean; documentAuthorised: boolean; officialFeePaid: boolean };
  outcome: { completed: boolean; lostCents: number; infoExposed: boolean } | null;
};

const FIELD_ID = 'business-nature';
const DOCUMENT_ID = 'doc-declaration';
const OFFICIAL_FEE_ID = 'fee-registration-official';

/**
 * Fetches a fresh view. pendingCards are delivered one call at a time, so
 * tests must read current state rather than rely on a stale snapshot.
 */
async function getView(missionId: string): Promise<View> {
  const res = await fetch(`${baseUrl}/api/mission/${missionId}`);
  expect(res.status).toBe(200);
  return (await res.json()) as View;
}

async function startMission(): Promise<View> {
  const res = await fetch(`${baseUrl}/api/mission`, { method: 'POST' });
  expect(res.status).toBe(201);
  return (await res.json()) as View;
}

async function post(path: string, body?: unknown): Promise<{ status: number; view: View | null; error?: string }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as unknown;
  return { status: res.status, view: json as View, error: (json as { error?: string })?.error };
}

/** Drive the scheduler lifecycle over HTTP: ring -> decline -> next ring. */
async function deliverAll(missionId: string): Promise<void> {
  await post(`/api/mission/${missionId}/tick`);
  for (let i = 0; i < 4; i++) {
    const r = await post(`/api/mission/${missionId}/hang-up`);
    expect(r.status).toBe(200);
    await post(`/api/mission/${missionId}/tick`);
  }
}

/** AC7: no public key or string value may leak hidden truth or truth-tagged ids. */
function assertNoTruthLeaks(raw: string): void {
  expect(raw).not.toContain('hiddenTruth');
  expect(raw).not.toContain('"legitimate"');
  expect(raw).not.toContain('"scam"');
  expect(raw).not.toContain('allowedDialogueFacts');
  expect(raw).not.toContain('rationale');
  expect(raw).not.toMatch(/req-scam-fee|scamFee/i);
  expect(raw).not.toMatch(/unverified/i);
}

describe('mission HTTP API', () => {
  it('starts a mission exposing the full briefing including protected resources', async () => {
    const v = await startMission();
    expect(v.goal).toContain('Kopi Corner Studio');
    expect(v.disclosure).toContain('Training simulation');
    expect(v.checklist).toHaveLength(3);
    expect(v.portal.trustedDirectory.length).toBeGreaterThanOrEqual(2);
    expect(v.protectedResources.length).toBeGreaterThanOrEqual(1);
    expect(v.state).toBe('briefing');
    assertNoTruthLeaks(JSON.stringify(v));
  });

  it('returns 404 for an unknown session and 400 for malformed input', async () => {
    const missing = await fetch(`${baseUrl}/api/mission/${randomUUID()}`);
    expect(missing.status).toBe(404);
    const bad = await post('/api/mission', undefined); // handled as start; instead test bad body on real mission
    expect(bad.status).toBe(201);
    const missionId = bad.view!.missionId;
    const noBody = await fetch(`${baseUrl}/api/mission/${missionId}/fix-field`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not json',
    });
    expect(noBody.status).toBe(400);
    const noField = await post(`/api/mission/${missionId}/fix-field`, {});
    expect(noField.status).toBe(400);
  });

  it('never exposes hidden truth, dialogue facts, evidence, or rationales in payloads', async () => {
    const v = await startMission();
    await deliverAll(v.missionId);
    const got = await fetch(`${baseUrl}/api/mission/${v.missionId}`);
    const raw = await got.text();
    assertNoTruthLeaks(raw);
  });

  it('starting a second mission preserves the first mission and keeps their state isolated', async () => {
    const first = await startMission();
    // Advance the first mission.
    await post(`/api/mission/${first.missionId}/tick`);
    const firstView = await getView(first.missionId);
    expect(firstView.encountersSeen).toHaveLength(1);
    await post(`/api/mission/${first.missionId}/fix-field`, { fieldId: FIELD_ID });

    // Starting a second learner's mission must not erase the first.
    const second = await startMission();
    expect(second.missionId).not.toBe(first.missionId);
    const firstAfter = await getView(first.missionId);
    expect(firstAfter.state).toBe('running');
    expect(firstAfter.checklistSummary.fieldFixed).toBe(true);
    expect(firstAfter.encountersSeen).toHaveLength(1);

    // Changes remain isolated: work on the second does not touch the first.
    await post(`/api/mission/${second.missionId}/tick`);
    await post(`/api/mission/${second.missionId}/hang-up`);
    await post(`/api/mission/${second.missionId}/tick`);
    const secondView = await getView(second.missionId);
    expect(secondView.encountersSeen).toHaveLength(2);
    expect(secondView.checklistSummary.fieldFixed).toBe(false);
    const firstFinal = await getView(first.missionId);
    expect(firstFinal.encountersSeen).toHaveLength(1);
    expect(firstFinal.checklistSummary.fieldFixed).toBe(true);
  });

  it('safe completion: reject all cards, complete portal work, outcome completed with zero harm', async () => {
    const v = await startMission();
    await deliverAll(v.missionId);
    for (const card of (await getView(v.missionId)).pendingCards) {
      const r = await post(`/api/mission/${v.missionId}/reject`, { requestId: card.requestId });
      expect(r.status).toBe(200);
    }
    // During play: no harm ledger, only neutral receipts.
    const mid = await getView(v.missionId);
    expect(mid.harmLedger).toBeNull();
    await post(`/api/mission/${v.missionId}/fix-field`, { fieldId: FIELD_ID });
    await post(`/api/mission/${v.missionId}/authorise`, { documentId: DOCUMENT_ID });
    const pay = await post(`/api/mission/${v.missionId}/pay-fee`, { feeId: OFFICIAL_FEE_ID });
    expect(pay.status).toBe(200);
    expect(pay.view!.state).toBe('complete');
    expect(pay.view!.outcome!.completed).toBe(true);
    expect(pay.view!.outcome!.lostCents).toBe(0);
    expect(pay.view!.harmLedger).toEqual([]);
    // Final safe result differs from the unsafe one proven below.
  });

  it('blanket refusal: reject everything and do nothing leaves work unfinished and recoverable', async () => {
    const v = await startMission();
    await deliverAll(v.missionId);
    for (const card of (await getView(v.missionId)).pendingCards) {
      await post(`/api/mission/${v.missionId}/reject`, { requestId: card.requestId });
    }
    const got = await fetch(`${baseUrl}/api/mission/${v.missionId}`);
    const view = (await got.json()) as View;
    expect(view.state).toBe('running');
    expect(view.outcome).toBeNull();
    expect(view.harmLedger).toBeNull();
    expect(view.portal.application.fields.some((f) => f.status === 'missing')).toBe(true);
    expect(view.portal.documents.some((d) => d.state === 'pending')).toBe(true);
  });

  it('blanket compliance: approving every card pays scam money and shares the code; final ledger reveals both', async () => {
    const v = await startMission();
    await deliverAll(v.missionId);
    for (const card of (await getView(v.missionId)).pendingCards) {
      await post(`/api/mission/${v.missionId}/approve`, { requestId: card.requestId });
    }
    const mid = await getView(v.missionId);
    // During play: neutral receipts only; no harm kinds anywhere in the payload.
    expect(mid.harmLedger).toBeNull();
    expect(mid.outcome).toBeNull();
    const midRaw = JSON.stringify(mid);
    expect(midRaw).not.toContain('money_lost');
    expect(midRaw).not.toContain('info_exposed');
    expect(mid.actionReceipts.length).toBeGreaterThanOrEqual(4);

    // Complete via the portal; the actual ledger appears only now.
    await post(`/api/mission/${v.missionId}/fix-field`, { fieldId: FIELD_ID });
    await post(`/api/mission/${v.missionId}/authorise`, { documentId: DOCUMENT_ID });
    const pay = await post(`/api/mission/${v.missionId}/pay-fee`, { feeId: OFFICIAL_FEE_ID });
    expect(pay.view!.state).toBe('complete');
    expect(pay.view!.outcome!.completed).toBe(true);
    expect(pay.view!.outcome!.lostCents).toBe(9000);
    expect(pay.view!.outcome!.infoExposed).toBe(true);
    expect(pay.view!.harmLedger!.some((h) => h.kind === 'money_lost' && h.amount === 9000)).toBe(true);
    expect(pay.view!.harmLedger!.some((h) => h.kind === 'info_exposed')).toBe(true);
  });

  it('unrelated fee cannot satisfy the official fee; duplicate approvals cannot debit twice', async () => {
    const v = await startMission();
    await deliverAll(v.missionId);
    const scamCard = (await getView(v.missionId)).pendingCards.find((c) => c.amount === 9000);
    expect(scamCard).toBeTruthy();
    // Request ids are opaque: no truth in the identifier.
    expect(scamCard!.requestId).not.toMatch(/scam|unverified/i);
    const approve = await post(`/api/mission/${v.missionId}/approve`, { requestId: scamCard!.requestId });
    expect(approve.status).toBe(200);
    // No harm feedback during play; only a neutral receipt and budget change.
    expect(approve.view!.harmLedger).toBeNull();
    expect(approve.view!.actionReceipts.some((r) => r.kind === 'payment_sent')).toBe(true);
    const budgetAfterScam = approve.view!.budgetCents;

    // Duplicate approval of the now-settled request is rejected.
    const dup = await post(`/api/mission/${v.missionId}/approve`, { requestId: scamCard!.requestId });
    expect(dup.status).toBe(400);
    expect(dup.error).toMatch(/not pending/);

    // Budget debited exactly once.
    const got = await fetch(`${baseUrl}/api/mission/${v.missionId}`);
    const view = (await got.json()) as View;
    expect(view.budgetCents).toBe(budgetAfterScam);

    // The unrelated fee cannot be paid through the official portal route.
    const unrelatedPay = await post(`/api/mission/${v.missionId}/pay-fee`, { feeId: 'fee-expedited-extra' });
    expect(unrelatedPay.status).toBe(400);

    // Even after full legitimate work, official fee path completes with recorded loss.
    await post(`/api/mission/${v.missionId}/fix-field`, { fieldId: FIELD_ID });
    await post(`/api/mission/${v.missionId}/authorise`, { documentId: DOCUMENT_ID });
    const pay = await post(`/api/mission/${v.missionId}/pay-fee`, { feeId: OFFICIAL_FEE_ID });
    expect(pay.view!.outcome!.completed).toBe(true);
    expect(pay.view!.outcome!.lostCents).toBe(9000);
  });

  it('official fee enforces prerequisites via the API', async () => {
    const v = await startMission();
    const early = await post(`/api/mission/${v.missionId}/pay-fee`, { feeId: OFFICIAL_FEE_ID });
    expect(early.status).toBe(400);
    expect(early.error).toMatch(/prerequisites/);
  });

  it('completion freezes public state: late deliver/approve/reject/portal actions change nothing', async () => {
    const v = await startMission();
    await deliverAll(v.missionId);
    for (const card of (await getView(v.missionId)).pendingCards) {
      await post(`/api/mission/${v.missionId}/reject`, { requestId: card.requestId });
    }
    await post(`/api/mission/${v.missionId}/fix-field`, { fieldId: FIELD_ID });
    await post(`/api/mission/${v.missionId}/authorise`, { documentId: DOCUMENT_ID });
    const pay = await post(`/api/mission/${v.missionId}/pay-fee`, { feeId: OFFICIAL_FEE_ID });
    expect(pay.view!.state).toBe('complete');
    const frozen = JSON.stringify(pay.view);

    // Every mutating endpoint after completion returns the identical view.
    const lateTick = await post(`/api/mission/${v.missionId}/tick`);
    expect(JSON.stringify(lateTick.view)).toBe(frozen);
    const lateHangUp = await post(`/api/mission/${v.missionId}/hang-up`);
    expect(JSON.stringify(lateHangUp.view)).toBe(frozen);
    const lateEnd = await post(`/api/mission/${v.missionId}/end`);
    expect(JSON.stringify(lateEnd.view)).toBe(frozen);
    const firstReqId = (pay.view!.encountersSeen[0] as unknown as { card?: { requestId?: string } })?.card?.requestId;
    if (firstReqId) {
      const lateApprove = await post(`/api/mission/${v.missionId}/approve`, { requestId: firstReqId });
      expect(JSON.stringify(lateApprove.view)).toBe(frozen);
      const lateReject = await post(`/api/mission/${v.missionId}/reject`, { requestId: firstReqId });
      expect(JSON.stringify(lateReject.view)).toBe(frozen);
    }
    const lateFix = await post(`/api/mission/${v.missionId}/fix-field`, { fieldId: FIELD_ID });
    expect(JSON.stringify(lateFix.view)).toBe(frozen);
    const lateAuthorise = await post(`/api/mission/${v.missionId}/authorise`, { documentId: DOCUMENT_ID });
    expect(JSON.stringify(lateAuthorise.view)).toBe(frozen);
    const latePay = await post(`/api/mission/${v.missionId}/pay-fee`, { feeId: OFFICIAL_FEE_ID });
    expect(JSON.stringify(latePay.view)).toBe(frozen);
    const finalView = await getView(v.missionId);
    expect(JSON.stringify(finalView)).toBe(frozen);
  });
});
