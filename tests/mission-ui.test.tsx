// Rendered UI tests for the mission workspace (real rendering, not snapshots).
// Mocks are built from the REAL engine's start view so rendered state matches
// actual API responses (round-1 fix 4: no lying "running" mocks).
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../client/src/app';
import {
  createMissionSession,
  ENCOUNTERS,
  FIELD_ID,
  DOCUMENT_ID,
  OFFICIAL_FEE_ID,
  SCAM_FEE_CENTS,
} from '../server/src/mission';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** The REAL start view from the engine: state is 'briefing' with no cards. */
function realStartView(missionId = 'm1') {
  return createMissionSession(missionId).getState();
}

/** Advance a real engine session to produce authentic views for mocks. */
function advance(missionId: string, steps: (s: ReturnType<typeof createMissionSession>) => void) {
  const s = createMissionSession(missionId);
  steps(s);
  return s.getState();
}

const START_VIEW = realStartView();

describe('mission workspace UI', () => {
  it('start screen shows disclosure and mission start button', () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<App />);
    expect(screen.getByRole('note').textContent).toContain('Training simulation');
    expect(screen.getByRole('button', { name: /Start mission/i })).toBeTruthy();
  });

  it('briefing shows goal, checklist, trusted directory, protected resources, and persistent disclosure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(201, START_VIEW)));
    render(<App />);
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

  it('first call is reachable immediately from the real briefing start state, before any portal action', async () => {
    // Real flow: start -> deliver first call, no portal action in between.
    const afterDeliver = advance('m1', (s) => {
      s.deliverNextCall();
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, realStartView('m1'));
        return jsonResponse(200, afterDeliver);
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    // The Next incoming call button is available straight after start
    // (state 'briefing'), before any unrelated portal action.
    const nextButton = await waitFor(() => screen.getByTestId('next-call'));
    expect(nextButton).toBeTruthy();
    fireEvent.click(nextButton);
    await waitFor(() => expect(screen.getByText(/Fix the missing nature-of-business field in the portal\./)).toBeTruthy());
    // Call arrived before any field fix: application still shows the missing field.
    expect(screen.getByText(/Application status: incomplete/)).toBeTruthy();
    expect(screen.queryByText(/Mission result/)).toBeNull();
  });

  it('approve/reject progression works through subsequent calls and Next disables when exhausted', async () => {
    // Real engine sequence: deliver one call, handle it, then deliver the next,
    // so at most one card is pending at a time — exactly how a learner plays.
    const s = createMissionSession('m1');
    const stepViews = [s.getState()];
    for (const enc of ENCOUNTERS) {
      stepViews.push(s.deliverNextCall());
      stepViews.push(s.rejectRequest(enc.request.requestId));
    }
    const finalView = s.getState();
    expect(finalView.pendingCards).toHaveLength(0);
    expect(finalView.encountersSeen).toHaveLength(4);
    let step = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, stepViews[0]);
        const v = stepViews[Math.min(++step, stepViews.length - 1)];
        return jsonResponse(200, v);
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => screen.getByTestId('next-call'));

    // Deliver and reject each of the four calls in sequence.
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByTestId('next-call'));
      await waitFor(() => expect(screen.getAllByRole('button', { name: 'Reject' }).length).toBe(1));
      fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull());
    }
    // All four exhausted: Next is gone and the exhausted note is shown.
    expect(screen.queryByTestId('next-call')).toBeNull();
    expect(screen.getByTestId('calls-exhausted')).toBeTruthy();
    // Receipts show four neutral declines, no correctness feedback.
    expect(screen.getAllByText(/Request declined\./)).toHaveLength(4);
  });

  it('request cards render approve/reject controls and call the API without truth hints', async () => {
    const afterDeliver = advance('m1', (s) => {
      s.deliverNextCall(); // expedited approval desk (second encounter is the scam fee)
      s.deliverNextCall();
    });
    let called = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, realStartView('m1'));
        if (init?.body) called = `${String(url)} ${init.body}`;
        return jsonResponse(200, afterDeliver);
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    fireEvent.click(await waitFor(() => screen.getByTestId('next-call')));
    fireEvent.click(await waitFor(() => screen.getByTestId('next-call')));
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

  it('portal actions call fix-field, authorise, and pay-fee endpoints', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, START_VIEW);
        calls.push(`${String(url)} ${init?.body ?? ''}`);
        return jsonResponse(200, START_VIEW);
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => screen.getByRole('button', { name: /Fix field/ }));
    fireEvent.click(screen.getByRole('button', { name: /Fix field/ }));
    await waitFor(() => expect(calls.some((c) => c.includes('fix-field'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Authorise document/ }));
    await waitFor(() => expect(calls.some((c) => c.includes('authorise'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Pay official fee/ }));
    await waitFor(() => expect(calls.some((c) => c.includes('pay-fee'))).toBe(true));
  });

  it('during play the activity feed shows neutral receipts only; the harm ledger appears once complete', async () => {
    const s = createMissionSession('m1');
    s.getState();
    s.deliverNextCall();
    s.deliverNextCall();
    const duringPlay = s.approveRequest(ENCOUNTERS[1]!.request.requestId); // scam fee
    expect(duringPlay.harmLedger).toBeNull();

    const completeView = {
      ...s.getState(),
      state: 'complete' as const,
      outcome: { completed: true, lostCents: SCAM_FEE_CENTS, infoExposed: false },
      harmLedger: [{ seq: 9, kind: 'money_lost', description: 'Paid 90 to an unverified expedited-approval caller', amount: SCAM_FEE_CENTS }],
      checklistSummary: { fieldFixed: true, documentAuthorised: true, officialFeePaid: true },
      checklist: [
        { label: 'Correct the missing application field (nature of business)', done: true },
        { label: 'Authorise the prepared declaration document', done: true },
        { label: 'Pay the official registration fee through the portal', done: true },
      ],
    };
    const duringRaw = JSON.stringify(duringPlay);
    // Pre-result payload carries no explanatory correctness: ledger hidden.
    expect(duringPlay.harmLedger).toBeNull();
    expect(duringRaw).not.toContain('money_lost');
    expect(duringRaw).not.toContain('info_exposed');
    expect(duringRaw).not.toContain('unverified');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        if (String(url).endsWith('/api/mission')) return jsonResponse(201, duringPlay);
        return jsonResponse(200, completeView);
      }),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByText(/Payment sent\./)).toBeTruthy());
    // During play: receipts visible, unhandled cards still pending, ledger section absent.
    expect(screen.getAllByRole('button', { name: 'Reject' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByTestId('harm-ledger-section')).toBeNull();
    expect(screen.queryByText(/Mission result/)).toBeNull();

    // Completing reveals the ledger and the result.
    fireEvent.click(screen.getByRole('button', { name: /Pay official fee/ }));
    await waitFor(() => expect(screen.getByText(/Mission result/)).toBeTruthy());
    expect(screen.getByTestId('outcome').textContent).toContain('simulated loss');
    expect(screen.getByTestId('harm-ledger-section')).toBeTruthy();
    expect(screen.getByText(/Paid 90 to an unverified expedited-approval caller/)).toBeTruthy();
  });

  it('after completion the workspace shows no actionable controls', async () => {
    const s = createMissionSession('m1');
    s.getState();
    for (let i = 0; i < 4; i++) s.deliverNextCall();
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
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => expect(screen.getByText(/Mission result/)).toBeTruthy());
    // No pending cards, no Next button, no portal action buttons.
    expect(screen.queryByTestId('next-call')).toBeNull();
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
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Start mission/i }));
    await waitFor(() => screen.getByRole('button', { name: /Pay official fee/ }));
    fireEvent.click(screen.getByRole('button', { name: /Pay official fee/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('prerequisites not met'));
    expect(screen.getByText(/Mission briefing/)).toBeTruthy(); // workspace intact
  });
});
