// Ticket06 React coaching panel: the explicit "Get coaching" debrief surface.
//
// This component owns NO coaching logic of its own — it only calls the
// backend route POST /api/mission/:id/coaching (wired by the integrator
// after ticket05's commit) and renders the returned CoachingResult.
//
// Contract (ticket06 brief):
//  - Renders meaningfully only under a terminal parent (the parent decides
//    when to mount it — never during live play). When missionEnded is false
//    the panel shows nothing interactive; the parent service guard is the
//    authority, this is a display-level belt.
//  - An explicit, keyboard-accessible "Get coaching" button starts the
//    request. No auto-fetch on mount, no fetch during play.
//  - Pending state, fallback source, and errors are shown as meaningful
//    user feedback — never technical internals (no stack traces, no HTTP
//    codes, no provider names).
//  - explanations, nextAction render as text; quotes render as blockquotes
//    with the speaker label. An empty quotes list renders nothing — no
//    invented quotes.
//  - A late pending request after unmount or a missionId change is ignored
//    (fetch is aborted/state updates gated), so a stale result can never
//    render for the wrong mission.
//  - fetch is injectable for tests; tests never touch the network.

import { useCallback, useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Types (structural mirrors of the server CoachingResult — no server import)
// ---------------------------------------------------------------------------

export interface CoachingPanelQuote {
  spanId: string;
  callId: string;
  speaker: 'caller' | 'learner';
  text: string;
}

export interface CoachingPanelResult {
  source: 'generator' | 'fallback';
  degraded: string | null;
  explanations: string[];
  nextAction: string;
  quotes: CoachingPanelQuote[];
}

/** Injectable fetch shape: the same surface as globalThis.fetch. */
export type CoachingPanelFetch = typeof fetch;

export interface CoachingPanelProps {
  missionId: string;
  /** True only when the parent mission is terminal; gates the button. */
  missionEnded: boolean;
  /** Injectable fetch (defaults to global fetch). */
  fetchImpl?: CoachingPanelFetch;
}

type PanelState =
  | { phase: 'idle' }
  | { phase: 'pending' }
  | { phase: 'done'; result: CoachingPanelResult }
  | { phase: 'error'; message: string };

const USER_SAFE_ERROR = 'Coaching is unavailable right now. You can try again.';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CoachingPanel({ missionId, missionEnded, fetchImpl }: CoachingPanelProps) {
  const doFetch = fetchImpl ?? globalThis.fetch;
  const [state, setState] = useState<PanelState>({ phase: 'idle' });

  // Session token: bumped on unmount and on mission change. A late pending
  // response carrying a stale token can never set state.
  const sessionRef = useRef(0);
  // Abort controller for the in-flight request, cancelled on unmount/change.
  const abortRef = useRef<AbortController | null>(null);

  const cancelPending = useCallback(() => {
    sessionRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  // Cleanup on unmount AND on mission change: the pending request is
  // aborted, its late response ignored, and the panel returns to idle so
  // the button is available for the new mission.
  useEffect(() => {
    setState({ phase: 'idle' });
    return cancelPending;
  }, [cancelPending, missionId]);

  const handleGet = useCallback(() => {
    if (!missionEnded) return;
    cancelPending();
    const session = sessionRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ phase: 'pending' });
    void (async () => {
      try {
        const response = await doFetch(`/api/mission/${encodeURIComponent(missionId)}/coaching`, {
          method: 'POST',
          signal: controller.signal,
        });
        if (sessionRef.current !== session) return; // stale after unmount/change
        if (!response.ok) {
          setState({ phase: 'error', message: USER_SAFE_ERROR });
          return;
        }
        const parsed: unknown = await response.json();
        if (sessionRef.current !== session) return; // stale
        if (
          typeof parsed !== 'object' ||
          parsed === null ||
          !Array.isArray((parsed as Record<string, unknown>)['explanations']) ||
          typeof (parsed as Record<string, unknown>)['nextAction'] !== 'string'
        ) {
          setState({ phase: 'error', message: USER_SAFE_ERROR });
          return;
        }
        const record = parsed as Record<string, unknown>;
        const result: CoachingPanelResult = {
          source: record['source'] === 'generator' ? 'generator' : 'fallback',
          degraded: typeof record['degraded'] === 'string' ? record['degraded'] : null,
          explanations: (record['explanations'] as unknown[]).filter(
            (e): e is string => typeof e === 'string',
          ),
          nextAction: record['nextAction'] as string,
          quotes: Array.isArray(record['quotes'])
            ? (record['quotes'] as unknown[]).filter(
                (q): q is CoachingPanelQuote =>
                  typeof q === 'object' &&
                  q !== null &&
                  typeof (q as Record<string, unknown>)['spanId'] === 'string' &&
                  typeof (q as Record<string, unknown>)['text'] === 'string' &&
                  ((q as Record<string, unknown>)['speaker'] === 'caller' ||
                    (q as Record<string, unknown>)['speaker'] === 'learner'),
              )
            : [],
        };
        setState({ phase: 'done', result });
      } catch (error) {
        // An aborted fetch belongs to a cancelled session: never surface it.
        if (error instanceof Error && error.name === 'AbortError') return;
        if (sessionRef.current !== session) return;
        setState({ phase: 'error', message: USER_SAFE_ERROR });
      }
    })();
  }, [cancelPending, doFetch, missionEnded, missionId]);

  if (!missionEnded) {
    // Parent service guard owns when coaching becomes available; during play
    // this panel renders nothing interactive and never fetches.
    return null;
  }

  return (
    <section aria-label="Debrief coaching">
      <h3>Coaching</h3>
      {state.phase === 'idle' ? (
        <button type="button" onClick={handleGet} aria-label="Get coaching">
          Get coaching
        </button>
      ) : null}
      {state.phase === 'pending' ? (
        <p role="status" aria-live="polite" data-testid="coaching-pending">
          Preparing your coaching…
        </p>
      ) : null}
      {state.phase === 'error' ? (
        <>
          <p role="alert" data-testid="coaching-error">
            {state.message}
          </p>
          <button type="button" onClick={handleGet} aria-label="Retry coaching">
            Try again
          </button>
        </>
      ) : null}
      {state.phase === 'done' ? (
        <div data-testid="coaching-result">
          {state.result.source === 'fallback' ? (
            <p data-testid="coaching-source" role="note">
              Coaching summary based on the exercise records.
            </p>
          ) : null}
          <ul aria-label="Coaching explanations" data-testid="coaching-explanations">
            {state.result.explanations.map((explanation, index) => (
              <li key={index}>{explanation}</li>
            ))}
          </ul>
          <p data-testid="coaching-next-action">
            <strong>Next step: </strong>
            {state.result.nextAction}
          </p>
          {state.result.quotes.length > 0 ? (
            <div aria-label="Quoted transcript moments" data-testid="coaching-quotes">
              {state.result.quotes.map((quote) => (
                <blockquote key={quote.spanId} data-testid="coaching-quote">
                  <p>{quote.text}</p>
                  <cite>— {quote.speaker === 'learner' ? 'You' : 'Caller'}</cite>
                </blockquote>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default CoachingPanel;
