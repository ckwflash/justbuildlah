// Rendered UI tests for the mission workspace (real rendering, not snapshots).
// The call queue is driven exactly like production: the UI polls GET
// /api/mission (fast interval via the pollIntervalMs seam) and the mock
// server reflects the CURRENT state of a real engine session. There is no
// manual "next call" button in the app.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { App } from '../client/src/app';
import {
  createMissionSession,
  ENCOUNTERS,
  FIELD_ID,
  DOCUMENT_ID,
  OFFICIAL_FEE_ID,
  SCAM_FEE_CENTS,
  missionVoiceSeed,
  type MissionView,
} from '../server/src/mission';
import { generateVariation } from '../server/src/mission-variation';

const POLL_MS = 25; // fast enough for waitFor's default 1s window

/**
 * Ticket06 variation: encounter order is seed-varied per mission id. A test
 * that pins a specific encounter first picks the mission id whose authored
 * seed produces that order — server-owned seed, no browser parameter.
 */
function missionIdForFirstEncounter(encounterId: string): string {
  const candidates = ENCOUNTERS.map((e) => e.id as string);
  for (let n = 0; n < 500; n++) {
    const candidate = `ui-${encounterId}-${n}`;
    const order = generateVariation(
      candidates.map((id) => ({ id })),
      candidates.map((id) => ({ name: id })),
      missionVoiceSeed(candidate),
    ).order.map((o) => o.id);
    if (order[0] === encounterId) return candidate;
  }
  throw new Error(`no mission id found that rings ${encounterId} first`);
}

/**
 * Like missionIdForFirstEncounter but also requires the second-ringing
 * encounter, for tests that need a specific pair in play.
 */
function missionIdForFirstTwoEncounters(first: string, second: string): string {
  const candidates = ENCOUNTERS.map((e) => e.id as string);
  for (let n = 0; n < 500; n++) {
    const candidate = `ui-${first}-${second}-${n}`;
    const order = generateVariation(
      candidates.map((id) => ({ id })),
      candidates.map((id) => ({ name: id })),
      missionVoiceSeed(candidate),
    ).order.map((o) => o.id);
    if (order[0] === first && order[1] === second) return candidate;
  }
  throw new Error(`no mission id found that rings ${first} then ${second}`);
}

function app(): ReactElement {
  return <App pollIntervalMs={POLL_MS} />;
}

/** A controllable clock so tests advance connect delays (1s) and ring timeouts (20s) deterministically. */
function fakeClock() {
  let now = 1_000_000;
  return {
    clock: { nowMs: () => now },
    advance: (ms: number) => {
      now += ms;
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

type Engine = ReturnType<typeof createMissionSession>;

/**
 * A mock fetch bound to ONE real engine: the 201 start response is the
 * engine's current view, and every subsequent request returns the engine's
 * CURRENT view — exactly how the production poll loop observes the server.
 * Tests advance the engine by calling real engine methods directly.
 */
function liveFetch(s: Engine): ReturnType<typeof vi.fn> {
  return vi.fn(async (url: string | URL) => {
    if (String(url).endsWith('/api/mission')) return jsonResponse(201, s.getState());
    return jsonResponse(200, s.getState());
  });
}

/** The real start view from the engine: state 'briefing' with no cards. */
function realStartView(missionId = 'm1') {
  return createMissionSession(missionId).getState();
}

/**
 * A staged mock server: returns the current stage for any GET (poll) until a
 * POST switches the stage — deterministic, engine-backed views only.
 */
function stagedFetch(startView: MissionView, stages: MissionView[]): ReturnType<typeof vi.fn> {
  let stage = 0;
  return vi.fn(async (url: string | URL, init?: RequestInit) => {
    const path = String(url);
    if (path.endsWith('/api/mission')) return jsonResponse(201, startView);
    if (init?.method === 'POST' && stages.length > 0) {
      stage = Math.min(stage + 1, stages.length - 1);
      return jsonResponse(200, stages[stage]!);
    }
    return jsonResponse(200, stages[stage] ?? startView);
  });
}

const START_VIEW = realStartView();

describe('mission workspace UI', () => {
  it('start screen shows disclosure and mission start button', () => {
    vi.stubGlobal('fetch', vi.fn());
    render(app());
    expect(screen.getByRole('note').textContent).toContain('Training simulation');
    expect(screen.getByRole('button', { name: /Start mission/i })).toBeTruthy();
  });

  it('briefing shows goal, checklist, trusted directory, protected resources, and persistent disclosure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(201, START_VIEW)));
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByText(/Mission briefing/)).toBeTruthy());
    expect(screen.getAllByText(/Kopi Corner Studio/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Avery Tan/)).toBeTruthy();
    expect(screen.getAllByText(/Training simulation/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Trusted contact directory/)).toBeTruthy();
    expect(screen.getByText(/Fictional Business Registration Office/)).toBeTruthy();
    expect(screen.getByText(/Correct the missing application field/)).toBeTruthy();
    expect(screen.getByText(/S\$500\.00/)).toBeTruthy();
    // Protected fictional resource is visible in the briefing.
    expect(screen.getByText(/Things to protect/)).toBeTruthy();
    expect(screen.getByText(/Login code \(fictional device\)/)).toBeTruthy();
  });

  it('the first call rings automatically via polling — no Next button, no portal action', async () => {
    // Pin call-a (registration desk, with its missing-field card) first via
    // the authored seed seam; the server alone owns the order either way.
    const s = createMissionSession(missionIdForFirstEncounter('call-a'));
    vi.stubGlobal('fetch', liveFetch(s));
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    // No manual next-call control exists; the poll loop alone must surface
    // the first ring once the server has delivered it.
    expect(screen.queryByTestId('next-call')).toBeNull();
    s.tick(); // server delivers the first call
    await waitFor(() => expect(screen.getByTestId('live-call')).toBeTruthy());
    expect(screen.getByText(/Fix the missing nature-of-business field in the portal\./)).toBeTruthy();
    expect(screen.getByTestId('answer-call')).toBeTruthy();
    expect(screen.getByTestId('hang-up-call')).toBeTruthy();
    // Call arrived before any field fix: application still shows the missing field.
    expect(screen.getByText(/Application status: incomplete/)).toBeTruthy();
    expect(screen.queryByText(/Mission result/)).toBeNull();
  });

  it('decline-only progression: polling advances each call, queue exhausts on its own', async () => {
    const fc = fakeClock();
    const s = createMissionSession('m1', fc.clock);
    const fetchSpy = vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith('/api/mission')) return jsonResponse(201, s.getState());
      return jsonResponse(200, s.getState());
    });
    vi.stubGlobal('fetch', fetchSpy);
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    s.tick(); // server tick delivers call-a (mirrors live engine timing)
    let currentLabel = '';

    for (let i = 0; i < 4; i++) {
      // The learner sees the live call through polling, not a Next button.
      await waitFor(() => expect(screen.getByTestId('live-call')).toBeTruthy(), { timeout: 5000 });
      // The ringing call can be declined with the live-call Decline control.
      expect(screen.getByTestId('hang-up-call').textContent).toContain('Decline call');
      const callsBefore = fetchSpy.mock.calls.length;
      fireEvent.click(screen.getByTestId('hang-up-call')); // UI calls /hang-up
      await waitFor(() => expect(fetchSpy.mock.calls.length).toBeGreaterThan(callsBefore));
      s.hangUp(); // the real engine applies the same input the server would
      s.tick(fc.clock.nowMs() + 10); // server delivers the next queued call
      // The poll may observe the next ring before this check; what matters
      // is that a NEW caller eventually appears for the next iteration.
      await waitFor(
        () => {
          const text = screen.queryByTestId('live-call')?.textContent ?? '';
          if (currentLabel) expect(text).not.toContain(currentLabel);
        },
        { timeout: 5000 },
      );
      const fresh = screen.queryByTestId('live-call')?.textContent ?? '';
      currentLabel = /Expedited|Document provider|Verification officer/.exec(fresh)?.[0] ?? '';
    }

    // All four calls exhausted; no classification API calls were made —
    // declining is a legitimate route and needs no assessment from the learner.
    const classificationPosts = fetchSpy.mock.calls.filter(
      ([url]) => String(url).includes('/classify'),
    );
    expect(classificationPosts).toHaveLength(0);
    expect(screen.queryByTestId('next-call')).toBeNull();
  });

  it('a ringing call left alone is missed by the server after the ring timeout, and its work stays portal-recoverable', async () => {
    const fc = fakeClock();
    // Pin call-a first (call-b next is irrelevant — the next queued call is
    // whatever variation schedules second, asserted below via its label).
    const s = createMissionSession(missionIdForFirstEncounter('call-a'), fc.clock);
    vi.stubGlobal('fetch', liveFetch(s));
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    s.tick(); // server tick delivers call-a (mirrors live engine timing)
    fc.advance(10); // call-a rings
    await waitFor(() => expect(screen.getByTestId('live-call')).toBeTruthy());
    // No learner input: the server's 20s ring timeout eventually misses the call.
    fc.advance(21_000);
    s.tick(); // the server tick observes the timeout
    expect(s.getState().missedCallCount).toBe(1);
    await waitFor(() => expect(screen.getByTestId('missed-note')).toBeTruthy());
    // Missed call history: the missed note names the count. The next queued
    // call rings automatically on the same timeout tick, so the live-call
    // panel shows the NEW caller, not the missed one.
    expect(screen.getByTestId('missed-note').textContent).toMatch(/1 call\(s\) were missed/);
    // The next queued call rings automatically on the same timeout tick —
    // under variation its label is whichever encounter schedules second, so
    // assert any NEW caller (not the missed registration desk) shows up.
    await waitFor(() => {
      const text = screen.getByTestId('live-call').textContent ?? '';
      expect(text).not.toContain('Registration desk');
      expect(text).toContain('—');
    });
  });

  it('live call shows ringing/connecting/active status with distinct answer, decline, and hang-up controls', async () => {
    const fc = fakeClock();
    const s = createMissionSession(missionIdForFirstEncounter('call-a'), fc.clock);
    vi.stubGlobal('fetch', liveFetch(s));
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    s.tick(); // server tick delivers call-a (mirrors live engine timing)
    fc.advance(10); // call-a rings
    await waitFor(() => expect(screen.getByTestId('live-call')).toBeTruthy());

    // Ringing: status text plus distinct Answer and Decline controls.
    expect(screen.getByTestId('live-call').textContent).toContain('ringing');
    expect(screen.getByTestId('answer-call').textContent).toContain('Answer call');
    expect(screen.getByTestId('hang-up-call').textContent).toContain('Decline call');

    // Answering moves the same call to connecting: no Answer control anymore.
    fireEvent.click(screen.getByTestId('answer-call'));
    s.answerCall();
    await waitFor(() => expect(screen.getByTestId('live-call').textContent).toContain('connecting'));
    expect(screen.queryByTestId('answer-call')).toBeNull();
    expect(screen.getByTestId('hang-up-call').textContent).toContain('Hang up');

    // The 1s connect delay completes on the next server tick: conversation active.
    fc.advance(1_500);
    s.tick();
    await waitFor(() => expect(screen.getByTestId('live-call').textContent).toContain('in conversation'));
    expect(screen.queryByTestId('answer-call')).toBeNull();
    expect(screen.getByTestId('hang-up-call').textContent).toContain('Hang up');
    // Hanging up ends the call and the next queued call rings on its own.
    fireEvent.click(screen.getByTestId('hang-up-call'));
    s.hangUp();
    fc.advance(10);
    s.tick();
    await waitFor(() => {
      const text = screen.getByTestId('live-call').textContent ?? '';
      expect(text).not.toContain('Registration desk');
      expect(text).toContain('—');
    });
  });

  it('stale pre-terminal polls never overwrite a newer completed state', async () => {
    const s = createMissionSession('m1');
    s.tick();
    for (let i = 0; i < 4; i++) {
      s.hangUp();
      s.tick();
    }
    s.fixField(FIELD_ID);
    s.authoriseDocument(DOCUMENT_ID);
    const runningView = s.getState();
    expect(runningView.state).toBe('running');
    s.payFee(OFFICIAL_FEE_ID);
    const completeView = s.endExercise();
    expect(completeView.state).toBe('complete');

    // The start response is already the terminal view; a slow, stale poll
    // that still carries the pre-terminal state must not push the UI back.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, completeView);
        return jsonResponse(200, runningView); // stale poll, always
      }),
    );
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByText(/Mission result/)).toBeTruthy());
    // Let several stale polls land; the terminal view must hold.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByText(/Mission result/)).toBeTruthy();
    expect(screen.getByTestId('outcome').textContent).toContain('completed');
    expect(screen.queryByTestId('live-call')).toBeNull();
    expect(screen.queryByRole('button', { name: /Fix field/ })).toBeNull();
  });

  it('request cards render approve/reject controls and call the API without truth hints', async () => {
    // Pin call-a then call-b: after the decline, both the registration card
    // and the pay-fee card are pending regardless of the rest of the order.
    const s = createMissionSession(missionIdForFirstTwoEncounters('call-a', 'call-b'));
    s.tick(); // call-a rings
    s.hangUp();
    s.tick(); // call-b rings; both cards pending
    let called = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, s.getState());
        if (init?.body) called = `${String(url)} ${init.body}`;
        return jsonResponse(200, s.getState());
      }),
    );
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    // Pick the pay-fee card by its authored summary, not its position: under
    // variation it may ring first or second. Its requestId is neutral, so the
    // request body assertion below stays order-independent too.
    await waitFor(() => expect(screen.getByText(/Pay an urgent S\$90 expedited-approval fee\./)).toBeTruthy());
    // Card shows no scam label or hint (scope to the request card article).
    const cardArticle = screen.getByText(/Pay an urgent S\$90 expedited-approval fee\./).closest('article');
    expect(cardArticle?.textContent).not.toMatch(/scam/i);
    // Reject the scam-fee card via its own controls (a field-fix card is also pending).
    const rejectButton = [...(cardArticle?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === 'Reject',
    );
    expect(rejectButton).toBeTruthy();
    fireEvent.click(rejectButton!);
    await waitFor(() => expect(called).toContain('/reject'));
    expect(called).toContain('request-2');
  });

  it('classification controls use visible labels, submit the optional reason, and record the revision', async () => {
    // Pin call-a first so the assessment panel is the registration desk's.
    const s = createMissionSession(missionIdForFirstEncounter('call-a'));
    s.tick(); // call-a rings and is encountered
    const before = s.getState();
    expect(before.encountersSeen).toHaveLength(1);
    let classifyBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      // Start response is the engine's current view (post-tick), so the
      // assessment section renders the encountered call exactly as live does.
      if (String(url).endsWith('/api/mission')) return jsonResponse(201, s.getState());
      if (init?.body) classifyBody = JSON.parse(String(init.body)) as Record<string, unknown>;
      return jsonResponse(200, s.getState());
    });
    vi.stubGlobal('fetch', fetchMock);
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));

    // Human-readable labels, not underscored values.
    const section = await waitFor(() => screen.getByTestId('assessment-section'));
    expect(screen.getByRole('button', { name: /Likely legitimate/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Likely scam/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Unsure/ })).toBeTruthy();
    expect(section.textContent).not.toMatch(/likely_scam|likely_legitimate/);

    // Optional bounded reason input is reachable and submitted with the label.
    fireEvent.change(screen.getByTestId('reason-input-call-a'), {
      target: { value: 'the urgency is suspicious' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Likely scam/ }));
    await waitFor(() =>
      expect(classifyBody).toEqual({
        encounterId: 'call-a',
        label: 'likely_scam',
        reason: 'the urgency is suspicious',
      }),
    );

    // The real engine applied the same label: the recorded line shows it.
    s.classify('call-a', 'likely_scam', 'the urgency is suspicious');
    await waitFor(() =>
      expect(screen.getByText(/Recorded: Likely scam/).textContent).toContain('the urgency is suspicious'),
    );

    // A revision keeps the prior label in the record (engine + UI both).
    s.classify('call-a', 'unsure');
    const afterRevision = s.getState().classifications.find((c) => c.encounterId === 'call-a');
    expect(afterRevision?.label).toBe('unsure');
    expect(afterRevision?.priorLabels).toEqual([{ label: 'likely_scam', reason: 'the urgency is suspicious' }]);
    await waitFor(() => expect(screen.getByText(/previously Likely scam/)).toBeTruthy());
  });

  it('end exercise is always usable while running', async () => {
    const s = createMissionSession('m1');
    s.tick();
    vi.stubGlobal('fetch', liveFetch(s));
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByTestId('live-call')).toBeTruthy());
    const endButton = screen.getByTestId('end-exercise');
    expect(endButton).toBeTruthy();
    fireEvent.click(endButton);
    s.endExercise(); // the real engine applies the same input the server would
    await waitFor(() => expect(screen.getByText(/Mission result/)).toBeTruthy());
    // Partial end: a coherent terminal with a debrief, no live call.
    expect(screen.getByTestId('debrief-section')).toBeTruthy();
    expect(screen.queryByTestId('live-call')).toBeNull();
  });

  it('portal actions call fix-field, authorise, and pay-fee endpoints', async () => {
    const s = createMissionSession('m1');
    s.tick();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, realStartView('m1'));
        calls.push(`${String(url)} ${init?.body ?? ''}`);
        return jsonResponse(200, s.getState());
      }),
    );
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Fix field/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Fix field/ }));
    await waitFor(() => expect(calls.some((c) => c.includes('fix-field'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Authorise document/ }));
    await waitFor(() => expect(calls.some((c) => c.includes('authorise'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Pay official fee/ }));
    await waitFor(() => expect(calls.some((c) => c.includes('pay-fee'))).toBe(true));
  });

  it('during play the activity feed shows neutral receipts only; the harm ledger appears once complete', async () => {
    // Pin call-a then call-b so the pay-fee card (request-2) is pending in
    // the start view after the first decline.
    const s = createMissionSession(missionIdForFirstTwoEncounters('call-a', 'call-b'));
    s.tick();
    s.hangUp();
    s.tick(); // second call rings; both first cards pending (order is seed-varied)
    const pending = s.getState().pendingCards;
    const payCard = pending.find((c) => c.amount === SCAM_FEE_CENTS);
    expect(payCard).toBeTruthy();
    const scamRequestId = payCard!.requestId;
    const beforeApprove = s.getState();
    expect(beforeApprove.pendingCards.some((c) => c.requestId === scamRequestId)).toBe(true);

    // Approve the scam card, then complete the portal work: the mission
    // completes on the fee payment with bounded simulated harm.
    s.approveRequest(scamRequestId);
    s.fixField(FIELD_ID);
    s.authoriseDocument(DOCUMENT_ID);
    const runningView = s.getState();
    expect(runningView.state).toBe('running');
    expect(runningView.harmLedger).toBeNull();
    const duringRaw = JSON.stringify(runningView);
    // Pre-result payload carries no explanatory correctness: ledger hidden.
    expect(duringRaw).not.toContain('money_lost');
    expect(duringRaw).not.toContain('info_exposed');
    expect(duringRaw).not.toContain('unverified');
    s.payFee(OFFICIAL_FEE_ID);
    // Ticket05: the fee completes the checklist but does not auto-end while
    // encounters remain unoffered; End exercise is the immediate result.
    const completeView = s.endExercise();
    expect(completeView.state).toBe('complete');
    expect(completeView.outcome?.completed).toBe(true);
    expect(completeView.outcome?.lostCents).toBe(SCAM_FEE_CENTS);

    // Start the UI already mid-play: the poll shows the running view; the
    // pay-fee POST flips the server (and mock) to the terminal view.
    let phase: 'running' | 'complete' = 'running';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, runningView);
        if (init?.method === 'POST' && String(url).endsWith('/pay-fee')) phase = 'complete';
        return jsonResponse(200, phase === 'running' ? runningView : completeView);
      }),
    );
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    // During play: neutral receipts visible, ledger section absent.
    await waitFor(() => expect(screen.getByText(/Payment sent\./)).toBeTruthy());
    expect(screen.queryByTestId('harm-ledger-section')).toBeNull();
    expect(screen.queryByText(/Mission result/)).toBeNull();

    // Completing reveals the ledger and the result.
    fireEvent.click(screen.getByRole('button', { name: /Pay official fee/ }));
    await waitFor(() => expect(screen.getByText(/Mission result/)).toBeTruthy());
    expect(screen.getByTestId('outcome').textContent).toContain('simulated loss');
    expect(screen.getByTestId('harm-ledger-section')).toBeTruthy();
    // The ledger entry describes the harm of the card actually approved
    // (variation: whichever scam encounter rang second).
    const ledgerText = screen.getByTestId('harm-ledger-section').textContent;
    expect(
      ledgerText?.includes('unverified expedited-approval caller') ||
        ledgerText?.includes('unverified caller'),
    ).toBe(true);
  });

  it('after completion the workspace shows no actionable controls', async () => {
    const s = createMissionSession('m1');
    s.tick();
    for (let i = 0; i < 4; i++) {
      s.hangUp();
      s.tick();
    }
    s.rejectRequest(ENCOUNTERS[0]!.request.requestId);
    s.rejectRequest(ENCOUNTERS[1]!.request.requestId);
    s.rejectRequest(ENCOUNTERS[2]!.request.requestId);
    s.rejectRequest(ENCOUNTERS[3]!.request.requestId);
    s.fixField(FIELD_ID);
    s.authoriseDocument(DOCUMENT_ID);
    const done = s.payFee(OFFICIAL_FEE_ID);
    expect(done.state).toBe('complete');
    expect(done.pendingCards).toHaveLength(0);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(201, done)));
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByText(/Mission result/)).toBeTruthy());
    // No pending cards, no manual call button, no portal action buttons.
    expect(screen.queryByTestId('next-call')).toBeNull();
    expect(screen.queryByTestId('live-call')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Fix field/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Authorise document/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Pay official fee/ })).toBeNull();
    expect(screen.getByTestId('calls-exhausted')).toBeTruthy();
    // Ledger with zero entries is still revealed, showing no harms.
    expect(screen.getByTestId('harm-ledger-section')).toBeTruthy();
  });

  it('API errors surface as visible alerts without crashing the workspace', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, START_VIEW);
        return jsonResponse(400, { error: 'official fee prerequisites not met' });
      }),
    );
    render(app());
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Pay official fee/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Pay official fee/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('prerequisites not met'));
    expect(screen.getByText(/Mission briefing/)).toBeTruthy(); // workspace intact
  });
});
