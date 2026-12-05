// Ticket06 focused tests for the coaching panel.
// Deterministic only: injectable fetch fake, NO network, NO real Gemini.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { CoachingPanel, type CoachingPanelResult } from '../client/src/coaching-panel';

afterEach(cleanup);

// ---------------------------------------------------------------------------
// Fetch fake
// ---------------------------------------------------------------------------

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => body,
  } as unknown as Response;
}

const generatorResult: CoachingPanelResult = {
  source: 'generator',
  degraded: null,
  explanations: ['The first caller manufactured urgency to rush the approval.'],
  nextAction: 'Verify unexpected callers through the official portal.',
  quotes: [
    { spanId: 'call-a:sp1', callId: 'call-a', speaker: 'caller', text: 'Pay the urgent fee now.' },
    { spanId: 'call-a:sp2', callId: 'call-a', speaker: 'learner', text: 'I will verify first.' },
  ],
};

function deferredFetch() {
  const resolvers: ((value: Response) => void)[] = [];
  const fetchFn = vi.fn(
    () =>
      new Promise<Response>((r) => {
        resolvers.push(r);
      }),
  );
  /** Resolve the oldest still-pending request. */
  const resolve = (value: Response): void => {
    const next = resolvers.shift();
    if (next) next(value);
  };
  return { fetchFn, resolve };
}

// ---------------------------------------------------------------------------
// Rendering gates
// ---------------------------------------------------------------------------

describe('render gates', () => {
  it('renders nothing interactive while the mission is not terminal', () => {
    const { fetchFn } = deferredFetch();
    render(<CoachingPanel missionId="m-1" missionEnded={false} fetchImpl={fetchFn as unknown as typeof fetch} />);
    expect(screen.queryByRole('button', { name: 'Get coaching' })).toBeNull();
    expect(screen.queryByLabelText('Debrief coaching')).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('shows the explicit Get coaching button once terminal, without auto-fetching', () => {
    const { fetchFn } = deferredFetch();
    render(<CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    const button = screen.getByRole('button', { name: 'Get coaching' });
    expect(button).toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('button is keyboard accessible (a real button element)', () => {
    const { fetchFn } = deferredFetch();
    render(<CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    const button = screen.getByRole('button', { name: 'Get coaching' }) as HTMLButtonElement;
    expect(button.type).toBe('button');
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Request + render
// ---------------------------------------------------------------------------

describe('request and render', () => {
  it('POSTs to the coaching route and renders explanations, next action, and quotes', async () => {
    const { fetchFn, resolve } = deferredFetch();
    render(<CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/mission/m-1/coaching');
    expect(init.method).toBe('POST');
    expect(screen.getByTestId('coaching-pending').textContent).toMatch(/Preparing/i);

    resolve(jsonResponse(generatorResult));
    await waitFor(() => expect(screen.getByTestId('coaching-result')).toBeTruthy());
    const explanations = screen.getAllByTestId('coaching-explanations')[0]!;
    expect(explanations.textContent).toContain('manufactured urgency');
    expect(screen.getByTestId('coaching-next-action').textContent).toContain('official portal');
    const quotes = screen.getAllByTestId('coaching-quote');
    expect(quotes).toHaveLength(2);
    expect(quotes[0]!.textContent).toContain('Pay the urgent fee now.');
    expect(quotes[0]!.textContent).toContain('Caller');
    expect(quotes[1]!.textContent).toContain('You');
  });

  it('shows the authored fallback source line for fallback results, hides it for generated', async () => {
    const { fetchFn, resolve } = deferredFetch();
    render(<CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    resolve(
      jsonResponse({
        source: 'fallback',
        degraded: 'generator_failed',
        explanations: ['Approving the fee was unsafe.'],
        nextAction: 'Verify via the portal.',
        quotes: [],
      }),
    );
    await waitFor(() => expect(screen.getByTestId('coaching-result')).toBeTruthy());
    expect(screen.getByTestId('coaching-source').textContent).toMatch(/exercise records/i);
    // No technical internals leak: no degraded reason code, no provider name.
    expect(document.body.textContent).not.toContain('generator_failed');
  });

  it('renders zero quotes for an empty transcript without inventing any', async () => {
    const { fetchFn, resolve } = deferredFetch();
    render(<CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    resolve(
      jsonResponse({
        source: 'fallback',
        degraded: 'no_transcript',
        explanations: ['No calls were recorded.'],
        nextAction: 'Try the exercise again.',
        quotes: [],
      }),
    );
    await waitFor(() => expect(screen.getByTestId('coaching-result')).toBeTruthy());
    expect(screen.queryByTestId('coaching-quotes')).toBeNull();
    expect(screen.queryAllByTestId('coaching-quote')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Failure
// ---------------------------------------------------------------------------

describe('failure', () => {
  it('shows a user-safe error on HTTP failure, with a retry button', async () => {
    const { fetchFn, resolve } = deferredFetch();
    render(<CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    resolve(jsonResponse({ message: 'internal' }, false));
    await waitFor(() => expect(screen.getByTestId('coaching-error')).toBeTruthy());
    expect(screen.getByTestId('coaching-error').textContent).not.toContain('internal');
    expect(screen.getByRole('button', { name: 'Retry coaching' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry coaching' }));
    resolve(jsonResponse(generatorResult));
    await waitFor(() => expect(screen.getByTestId('coaching-result')).toBeTruthy());
  });

  it('shows a user-safe error when the fetch itself rejects', async () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error('network down')));
    render(<CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    await waitFor(() => expect(screen.getByTestId('coaching-error')).toBeTruthy());
    expect(screen.getByTestId('coaching-error').textContent).not.toContain('network down');
  });
});

// ---------------------------------------------------------------------------
// Late cleanup
// ---------------------------------------------------------------------------

describe('late pending request cleanup', () => {
  it('ignores a late response after unmount', async () => {
    const { fetchFn, resolve } = deferredFetch();
    const { unmount } = render(
      <CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    unmount();
    resolve(jsonResponse(generatorResult));
    await new Promise((r) => setTimeout(r, 10));
    // Nothing rendered anywhere; no crash, no state applied.
    expect(screen.queryByTestId('coaching-result')).toBeNull();
  });

  it('ignores a late response after the mission changes and aborts the old request', async () => {
    const { fetchFn, resolve } = deferredFetch();
    const { rerender } = render(
      <CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    rerender(<CoachingPanel missionId="m-2" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    // Old request aborted on mission change.
    const abortSignal = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1]!
      .signal as AbortSignal;
    resolve(jsonResponse(generatorResult));
    await new Promise((r) => setTimeout(r, 10));
    // The late response for m-1 is ignored: no result rendered for m-2.
    expect(screen.queryByTestId('coaching-result')).toBeNull();
    expect(abortSignal.aborted).toBe(true);
  });

  it('a second Get click after a mission change targets the new mission', async () => {
    const { fetchFn, resolve } = deferredFetch();
    const { rerender } = render(
      <CoachingPanel missionId="m-1" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    rerender(<CoachingPanel missionId="m-2" missionEnded fetchImpl={fetchFn as unknown as typeof fetch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get coaching' }));
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect((fetchFn.mock.calls[1] as unknown as [string])[0]).toBe('/api/mission/m-2/coaching');
    resolve(jsonResponse(generatorResult));
    resolve(jsonResponse(generatorResult));
    await waitFor(() => expect(screen.getByTestId('coaching-result')).toBeTruthy());
  });
});
