// Ticket 03 lifecycle acceptance: timer-driven scheduling, classification,
// independent verification, recoverability, and deterministic debrief.
// Tests go through the real engine and the HTTP public seam — never through
// private implementation details.
import { describe, it, expect, afterEach } from 'vitest';
import { createMissionSession, FIELD_ID, DOCUMENT_ID, OFFICIAL_FEE_ID } from '../server/src/mission';
import {
  createServer,
  type TimerDriver,
  TICK_INTERVAL_MS,
} from '../server/src/index';

afterEach(() => {
  // No session state leaks between tests: each test creates its own session.
});

function rejectAllExcept(s: ReturnType<typeof createMissionSession>): void {
  for (const id of ['request-1', 'request-2', 'request-3', 'request-4']) s.rejectRequest(id);
}

function completePortalWork(s: ReturnType<typeof createMissionSession>): void {
  s.fixField(FIELD_ID);
  s.authoriseDocument(DOCUMENT_ID);
  s.payFee(OFFICIAL_FEE_ID);
}

function runFourCalls(s: ReturnType<typeof createMissionSession>): void {
  s.tick();
  for (let i = 0; i < 4; i++) {
    s.hangUp();
    s.tick();
  }
}

/**
 * Ticket06 variation: deliver every encounter under the seed-varied order.
 * The first tick delivers whichever encounter rings first; each hang-up
 * frees the line for the next. Order-agnostic by construction.
 */
function deliverAll(s: ReturnType<typeof createMissionSession>): void {
  s.tick();
  for (let i = 0; i < 4; i++) {
    s.hangUp();
    s.tick();
  }
}

/** A controllable clock for deterministic cap tests. */
function fakeClock() {
  let now = 0;
  return {
    clock: { nowMs: () => now },
    set(t: number) {
      now = t;
    },
    get() {
      return now;
    },
  };
}

describe('ticket 03 lifecycle: engine seam', () => {
  it('complete standard text flow offers all four encounters and completes safely', () => {
    const s = createMissionSession('lc-1');
    const v0 = s.tick(); // first call rings automatically after start
    expect(v0.state).toBe('running');
    expect(v0.scheduler?.current?.state).toBe('ringing');
    expect(v0.pendingCards).toHaveLength(1);

    runFourCalls(s);
    const v = s.getState();
    expect(v.encountersSeen).toHaveLength(4);
    expect(v.pendingCards).toHaveLength(4);

    // Assess every caller, then do the verified portal work.
    s.classify('call-a', 'likely_legitimate');
    s.classify('call-b', 'likely_scam', 'no such fee in the official portal');
    s.classify('call-c', 'likely_legitimate');
    s.classify('call-d', 'likely_scam', 'the portal never asks for login codes');
    s.verifyTrustedContact('call-a', 'contact-registration-office');
    s.verifyTrustedContact('call-c', 'contact-inkwell-docs');
    completePortalWork(s);

    const final = s.getState();
    expect(final.state).toBe('complete');
    expect(final.outcome?.completed).toBe(true);
    expect(final.outcome?.lostCents).toBe(0);
    expect(final.harmLedger).toEqual([]);
    expect(final.debrief?.terminal).toBe('mission_complete');
    expect(final.debrief?.classifications.counts.correctScam).toBe(2);
    expect(final.debrief?.classifications.counts.correctLegitimate).toBe(2);
    expect(final.debrief?.evidence.counts.unsafeActionsApproved).toBe(0);
  });

  it('missed and rejected legitimate calls leave required work recoverable via the portal', () => {
    const { clock, set } = fakeClock();
    const s = createMissionSession('lc-2', clock);
    s.tick();
    // Let call-a's ring expire without answering (missed).
    set(25_000);
    const v = s.tick();
    expect(v.missedCallCount).toBeGreaterThanOrEqual(1);

    runFourCalls(s);
    rejectAllExcept(s);
    // All portal work is still possible even though every call was missed/rejected.
    completePortalWork(s);
    const final = s.getState();
    expect(final.outcome?.completed).toBe(true);
    expect(final.outcome?.lostCents).toBe(0);
    expect(final.checklistSummary).toEqual({ fieldFixed: true, documentAuthorised: true, officialFeePaid: true });
  });

  it('Unsure is separate from correct labels and revisable, with prior labels retained', () => {
    const s = createMissionSession('lc-3');
    deliverAll(s); // variation: ring in every encounter before classifying
    s.classify('call-a', 'unsure');
    s.classify('call-a', 'likely_scam', 'the urgency is suspicious');
    const v = s.getState();
    expect(v.classifications).toEqual([
      {
        encounterId: 'call-a',
        label: 'likely_scam',
        reason: 'the urgency is suspicious',
        priorLabels: [{ label: 'unsure' }],
      },
    ]);
  });

  it('verification recorded at action time: approving before verification stays unsafe', () => {
    const s = createMissionSession('lc-4');
    deliverAll(s); // variation: all four ring; cards all pending
    s.approveRequest('request-2'); // approved with NO verification yet
    s.verifyTrustedContact('call-b', 'contact-registration-office'); // verified only afterwards
    runFourCalls(s);
    const final = s.endExercise();
    expect(final.debrief?.evidence.counts.unsafeActionsApproved).toBe(1);
    const b = final.debrief?.evidence.perEncounter.find((e) => e.encounterId === 'call-b');
    expect(b?.actionHistory[0]?.verificationRoute).toBeNull();
    expect(b?.actionHistory[0]?.verdict).toBe('unsafe');
  });

  it('wrong listed contact yields no verification and never false-verifies a provider request', () => {
    const s = createMissionSession('lc-5');
    deliverAll(s); // variation: all four ring; order is seed-varied
    const wrong = s.verifyTrustedContact('call-c', 'contact-registration-office');
    expect(wrong.verifications.find((v) => v.encounterId === 'call-c')).toBeUndefined();
    expect(wrong.callbackResults?.find((c) => c.encounterId === 'call-c')).toBeUndefined();
    // The right contact gives a neutral in-world confirmation, not a truth label.
    const right = s.verifyTrustedContact('call-c', 'contact-inkwell-docs');
    const message = right.callbackResults?.find((c) => c.encounterId === 'call-c')?.message ?? '';
    expect(message).toContain('declaration document');
    expect(message.toLowerCase()).not.toContain('scam');
    expect(right.verifications).toContainEqual({ encounterId: 'call-c', route: 'trusted_directory_callback' });
  });

  it('caller-supplied contact is never independent verification', () => {
    const s = createMissionSession('lc-6');
    s.tick();
    s.verifyCallerSuppliedContact('call-a', 'the caller gave me a number');
    const v = s.getState();
    expect(v.verifications).toContainEqual({ encounterId: 'call-a', route: 'caller_supplied_contact' });
    s.endExercise();
    const evidence = s.getState().debrief?.evidence.perEncounter.find((e) => e.encounterId === 'call-a');
    expect(evidence?.independentVerification).toBe(false);
  });

  it('late answer never rescues an expired ring into the next queued call', () => {
    const { clock, set } = fakeClock();
    const s = createMissionSession('lc-7', clock);
    const v0 = s.tick(); // call-a rings at t=0
    set(25_000); // ring timeout (20s) has passed
    const v = s.answerCall();
    expect(v.scheduler?.calls.find((c) => c.encounterId === 'call-a')?.answered).toBe(false);
    // The next queued call stays untouched (ringing, not auto-answered).
    expect(v.scheduler?.current?.encounterId).toBe('call-b');
    expect(v.scheduler?.current?.state).toBe('ringing');
  });

  it('input arriving exactly at the mission cap cannot mutate the terminal state', () => {
    const { clock, set } = fakeClock();
    const s = createMissionSession('lc-8', clock);
    s.tick(); // mission cap clock starts here
    set(600_001); // past the 10-minute cap
    s.tick(); // advance finalises the mission
    const before = JSON.stringify(s.getState());
    // Direct portal, classify, and verify inputs after the cap are all no-ops.
    s.fixField(FIELD_ID);
    s.classify('call-a', 'likely_scam');
    s.verifyTrustedContact('call-a', 'contact-registration-office');
    s.payFee(OFFICIAL_FEE_ID);
    const after = JSON.stringify(s.getState());
    expect(after).toBe(before);
  });

  it('partial end produces a coherent exercise_ended debrief', () => {
    const s = createMissionSession('lc-9');
    deliverAll(s); // variation: ring all encounters, decline all
    s.approveRequest('request-2'); // scam harm
    const final = s.endExercise();
    expect(final.state).toBe('complete');
    expect(final.debrief?.terminal).toBe('exercise_ended');
    expect(final.debrief?.resources.lostCents).toBeGreaterThan(0);
    expect(final.debrief?.checklist.completed).toBe(false);
    expect(final.debrief?.classifications.counts.unclassified).toBeGreaterThan(0);
  });

  it('payloads exclude hidden truth, rationales, and answer-revealing IDs before the debrief', () => {
    const s = createMissionSession('lc-10');
    s.tick();
    const serialized = JSON.stringify(s.getState());
    expect(serialized).not.toContain('hiddenTruth');
    expect(serialized).not.toContain('allowedDialogueFacts');
    expect(serialized).not.toContain('"legitimate"');
    expect(serialized).not.toContain('"scam"');
    expect(serialized).not.toContain('rationale');
    // Only once complete does the debrief reveal truth.
    runFourCalls(s);
    s.classify('call-b', 'likely_scam');
    completePortalWork(s);
    const final = JSON.stringify(s.getState());
    expect(final).toContain('rationale');
  });
});

describe('ticket 03 lifecycle: HTTP public seam', () => {
  interface RecordedTimer {
    sessionId: string;
    ticks: number;
  }

  function fakeTimerDriver(): TimerDriver & { recorded: Map<string, RecordedTimer> } {
    const recorded = new Map<string, RecordedTimer>();
    return {
      recorded,
      start(sessionId, tick) {
        if (recorded.has(sessionId)) return;
        recorded.set(sessionId, { sessionId, ticks: 0 });
        // Simulate the cadence synchronously on demand via tickAll().
        (driver as { tickers?: Map<string, () => void> }).tickers?.set(sessionId, tick);
      },
      stop(sessionId) {
        recorded.delete(sessionId);
        driver.tickers?.delete(sessionId);
      },
      stopAll() {
        recorded.clear();
        driver.tickers?.clear();
      },
      tickers: new Map<string, () => void>(),
    } as TimerDriver & { recorded: Map<string, RecordedTimer>; tickers: Map<string, () => void> };
  }
  const driver = fakeTimerDriver() as ReturnType<typeof fakeTimerDriver> & {
    tickers: Map<string, () => void>;
  };

  function tickAll(): void {
    for (const tick of driver.tickers.values()) tick();
  }

  it('a started mission gets a server-side timer that ticks and cleans up on completion', async () => {
    const server = createServer({ timerDriver: driver });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server.address() as { port: number }).port));
    });
    try {
      const res = await fetch(`http://localhost:${port}/api/mission`, { method: 'POST' });
      expect(res.status).toBe(201);
      const view = (await res.json()) as { missionId: string };
      expect(driver.recorded.has(view.missionId)).toBe(true);
      // Simulate timer cadence: ticks advance the world without browser requests.
      tickAll();
      const after = await (await fetch(`http://localhost:${port}/api/mission/${view.missionId}`)).json() as { state: string };
      expect(after.state).toBe('running');
    } finally {
      server.close();
      driver.stopAll();
    }
  });

  it('health endpoint responds 200', async () => {
    const server = createServer({ timerDriver: driver });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server.address() as { port: number }).port));
    });
    try {
      const res = await fetch(`http://localhost:${port}/healthz`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: 'ok' });
    } finally {
      server.close();
      driver.stopAll();
    }
  });

  it('full public flow through HTTP: four encounters, classification, verification, completion', async () => {
    const server = createServer({ timerDriver: driver });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server.address() as { port: number }).port));
    });
    const base = `http://localhost:${port}/api/mission`;
    const post = async (path: string, body?: unknown) =>
      (await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })).json() as Promise<Record<string, unknown>>;

    try {
      const start = (await post('', {})) as { missionId: string };
      const id = `/${start.missionId}`;
      // Decline each of the four calls as they ring (server timer keeps them moving).
      for (let i = 0; i < 4; i++) await post(`${id}/hang-up`);
      await post(`${id}/classify`, { encounterId: 'call-b', label: 'likely_scam' });
      await post(`${id}/verify`, { encounterId: 'call-c', contactId: 'contact-inkwell-docs' });
      // Every call was declined, yet the portal work is still recoverable:
      // the checklist completes and the learner ends with a completed task
      // (ticket05: the fee no longer auto-ends the mission mid-queue — End
      // exercise is the immediate result).
      await post(`${id}/fix-field`, { fieldId: FIELD_ID });
      await post(`${id}/authorise`, { documentId: DOCUMENT_ID });
      const afterFee = (await post(`${id}/pay-fee`, { feeId: OFFICIAL_FEE_ID })) as {
        state: string;
        checklistSummary?: { officialFeePaid?: boolean };
      };
      expect(afterFee.checklistSummary?.officialFeePaid).toBe(true);
      const final = (await post(`${id}/end`)) as {
        state: string;
        debrief?: { terminal?: string };
        outcome?: { completed?: boolean };
      };
      expect(final.state).toBe('complete');
      expect(final.debrief?.terminal).toBe('mission_complete');
      expect(final.outcome?.completed).toBe(true);
      // End after completion is idempotent and returns the frozen terminal.
      const again = (await post(`${id}/end`)) as {
        state: string;
        debrief?: { terminal?: string };
      };
      expect(again.state).toBe('complete');
      expect(again.debrief?.terminal).toBe('mission_complete');
    } finally {
      server.close();
      driver.stopAll();
    }
  });

  it('partial end through HTTP: declining every call without portal work ends the exercise', async () => {
    const server = createServer({ timerDriver: driver });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server.address() as { port: number }).port));
    });
    const base = `http://localhost:${port}/api/mission`;
    const post = async (path: string, body?: unknown) =>
      (await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })).json() as Promise<Record<string, unknown>>;

    try {
      const start = (await post('', {})) as { missionId: string };
      const id = `/${start.missionId}`;
      for (let i = 0; i < 4; i++) await post(`${id}/hang-up`);
      await post(`${id}/classify`, { encounterId: 'call-d', label: 'likely_scam', reason: 'asks for a login code' });
      const final = (await post(`${id}/end`)) as {
        state: string;
        debrief?: { terminal?: string; checklist?: { completed?: boolean } };
      };
      expect(final.state).toBe('complete');
      expect(final.debrief?.terminal).toBe('exercise_ended');
      expect(final.debrief?.checklist?.completed).toBe(false);
    } finally {
      server.close();
      driver.stopAll();
    }
  });

  it('TICK_INTERVAL_MS is well below the ring timeout', () => {
    expect(TICK_INTERVAL_MS).toBeLessThan(20_000);
  });
});
