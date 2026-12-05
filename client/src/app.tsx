import { useCallback, useEffect, useRef, useState } from 'react';
import { VoicePanel } from './voice-panel';
import { CoachingPanel } from './coaching-panel';
import { GameStart } from './game-start';
import { TutorialOverlay } from './tutorial-overlay';

export const APP_SHELL_TITLE = 'Scam Gym';
export const SIMULATION_DISCLOSURE =
  'Training simulation — all people and organisations are fictional.';

export interface PortalField {
  fieldId: string;
  label: string;
  value: string;
  status: 'missing' | 'ok';
}
export interface PortalFee {
  feeId: string;
  label: string;
  amount: number;
  official: boolean;
  state: 'pending' | 'paid';
}
export interface PortalDocument {
  documentId: string;
  label: string;
  preparedBy: string;
  state: 'pending' | 'authorised';
}
export interface TrustedContact {
  contactId: string;
  name: string;
  role: string;
  line: string;
}
export interface RequestCard {
  requestId: string;
  encounterId: string;
  callerName: string;
  summary: string;
  kind: string;
  amount?: number;
  targetId: string;
}
export interface ActionReceipt {
  seq: number;
  kind: string;
  text: string;
}
export interface MissionView {
  missionId: string;
  state: 'briefing' | 'running' | 'complete';
  goal: string;
  disclosure: string;
  identity: { businessName: string; applicant: string; contactEmail: string };
  protectedResources: { resourceId: string; label: string; note: string }[];
  checklist: { label: string; done: boolean }[];
  budgetCents: number;
  actionReceipts: ActionReceipt[];
  portal: {
    application: {
      businessName: string;
      fields: PortalField[];
      status: 'incomplete' | 'complete';
    };
    fees: PortalFee[];
    documents: PortalDocument[];
    trustedDirectory: TrustedContact[];
  };
  pendingCards: RequestCard[];
  scheduler: {
    current: { callId: string; encounterId: string; displayLabel: string; state: string } | null;
    queuedCount: number;
    ended: boolean;
    calls: { callId: string; encounterId: string; displayLabel: string; state: string; missed: boolean }[];
  } | null;
  missedCallCount: number;
  classifications: { encounterId: string; label: string; reason?: string; priorLabels: { label: string; reason?: string }[] }[];
  verifications: { encounterId: string; route: string }[];
  callbackResults?: { encounterId: string; message: string }[];
  debrief: unknown;
  ended: boolean;
  missionCapReached: boolean;
  elapsedMs: number;
  encountersSeen: { encounterId: string; displayLabel: string; card: RequestCard | null }[];
  checklistSummary: { fieldFixed: boolean; documentAuthorised: boolean; officialFeePaid: boolean };
  outcome: { completed: boolean; lostCents: number; infoExposed: boolean } | null;
  harmLedger: { seq: number; kind: string; description: string; amount?: number }[] | null;
}

export interface DebriefOutcome {
  encounterId: string;
  finalLabel: string;
  verdict: string;
  actionVerdict: string;
  unsafeActionApproved: boolean;
}
export interface DebriefView {
  checklist: { completed: boolean; items: { label: string; done: boolean }[]; pending: string[] };
  resources: {
    summaryLine: string;
    budgetStartCents: number;
    budgetRemainingCents: number;
    lostCents: number;
    infoExposed: boolean;
  };
  classifications: { perEncounter: DebriefOutcome[] };
  evidence: { perEncounter: DebriefOutcome[] };
}

function money(cents: number): string {
  return `S$${(cents / 100).toFixed(2)}`;
}

const CLASSIFICATION_CHOICES = [
  { value: 'likely_legitimate', label: 'Likely legitimate' },
  { value: 'likely_scam', label: 'Likely scam' },
  { value: 'unsure', label: 'Unsure' },
] as const;

function displayLabel(value: string): string {
  return CLASSIFICATION_CHOICES.find((c) => c.value === value)?.label ?? value;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? `request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export function App({ pollIntervalMs = 1000 }: { pollIntervalMs?: number }) {
  const [view, setView] = useState<MissionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [guided, setGuided] = useState(false);
  const [reasonDraft, setReasonDraft] = useState<Record<string, string>>({});
  const [viewSeq, setViewSeq] = useState(0);
  // Synchronous voice teardown handle exposed by the mounted VoicePanel.
  // Global End exercise and the text Hang up button call this BEFORE the
  // HTTP action so capture/playback/socket stop immediately.
  const voiceStopRef = useRef<(() => void) | null>(null);

  const applyView = useCallback((next: MissionView) => {
    // A poll or action response may arrive after a newer action already
    // landed: never overwrite fresher state with stale data — a terminal
    // view is final, and a stale pre-terminal response can never push the
    // UI back from complete to running.
    setView((current) => {
      setViewSeq((seq) => seq + 1);
      if (current?.state === 'complete' && next.state !== 'complete') return current;
      return next;
    });
  }, []);

  const act = useCallback(
    async (path: string, body?: unknown) => {
      setBusy(true);
      setError(null);
      try {
        applyView(await api<MissionView>(path, body));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'action failed');
      } finally {
        setBusy(false);
      }
    },
    [applyView],
  );

  const startMission = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      applyView(await api<MissionView>('/api/mission'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed to start mission');
    } finally {
      setBusy(false);
    }
  }, [applyView]);

  // Server-side timers advance the world; the client just polls for updates
  // (ringing/connecting/active states, timeouts) while the mission runs.
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  useEffect(() => {
    if (!view || view.state === 'complete' || view.ended) {
      if (pollRef.current !== null) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }
    if (pollRef.current !== null) return;
    pollRef.current = setInterval(async () => {
      if (busyRef.current) return; // never collide with an in-flight action
      try {
        const res = await fetch(`/api/mission/${view.missionId}`);
        if (!res.ok) return;
        const fresh = (await res.json()) as MissionView;
        // Drop stale polls: a completed mission is final and a stale
        // pre-terminal response can never overwrite newer state.
        if (fresh.state !== 'complete' || view.state !== 'complete') {
          setView((current) =>
            current?.state === 'complete' && fresh.state !== 'complete' ? current : fresh,
          );
        }
      } catch {
        // transient network errors: the next poll retries
      }
    }, pollIntervalMs);
    return () => {
      if (pollRef.current !== null) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [view, pollIntervalMs]);

  if (!view) {
    return (
      <div className="game-ui">
      <div className="app-shell app-shell--start">
        <header>
          <h1>{APP_SHELL_TITLE}</h1>
        </header>
        <p className="disclosure" role="note">
          {SIMULATION_DISCLOSURE}
        </p>
        <main id="workspace">
          <div className="title-screen">
            <div className="title-screen__copy">
              <h2>Small business.<br />Big decisions.</h2>
              <p>Register your business. Handle the calls. Protect what matters.</p>
              <p className="title-screen__hint">Your mission: Kopi Corner Studio registration</p>
            </div>
            <img className="title-screen__art" src="/mission-phone.svg" alt="" width="480" height="420" />
          </div>
          <GameStart busy={busy} error={error}
            onPlay={() => { setGuided(false); void startMission(); }}
            onTutorial={() => { setGuided(true); void startMission(); }} />
        </main>
      </div>
      </div>
    );
  }

  const complete = view.state === 'complete';
  const debrief = complete ? (view.debrief as DebriefView | null) : null;
  const portal = view.portal ?? {
    application: { businessName: '', fields: [], status: 'incomplete' as const },
    fees: [],
    documents: [],
    trustedDirectory: [],
  };
  const identity = view.identity ?? { businessName: '', applicant: '', contactEmail: '' };
  const missingField = portal.application.fields.find((f) => f.status === 'missing');
  const officialFee = portal.fees.find((f) => f.official);
  const pendingDoc = portal.documents.find((d) => d.state === 'pending');
  // A call needs attention whenever the queue still has unstarted encounters
  // or a call is currently live (ringing/active) waiting to be declined.
  const liveCall = view.scheduler?.current != null;
  const callsRemaining = view.scheduler ? view.scheduler.queuedCount > 0 : view.encountersSeen.length < 4;
  // Ticket05: EVERY current call is voice-enabled through the same panel —
  // not just the first encounter. The call id is the neutral scheduler id,
  // passed verbatim; capture requires the panel's explicit Start action
  // (no auto mic).
  const currentCall = view.scheduler?.current ?? null;

  return (
    <div className="game-ui">
    <div className={complete ? 'app-shell' : 'app-shell mission-dashboard'}>
      <header>
        <h1>{APP_SHELL_TITLE}</h1>
        <p className="disclosure banner" role="note">
          {view.disclosure}
        </p>
      </header>
      <main id="workspace">
        <section aria-labelledby="briefing" tabIndex={0}>
          <h2 id="briefing">Mission briefing</h2>
          <p className="goal">{view.goal}</p>
          <p>
            <strong>{identity.applicant}</strong> · <strong>{identity.businessName}</strong>
            {' · '}{identity.contactEmail}
          </p>
          <p>Budget: {money(view.budgetCents)}</p>
          <h3>Checklist</h3>
          <ul className="checklist">
            {view.checklist.map((item) => (
              <li key={item.label} data-done={item.done}>
                {item.done ? '☑' : '☐'} {item.label}
              </li>
            ))}
          </ul>
          <h3>Things to protect</h3>
          <ul className="protected-resources">
            {view.protectedResources.map((r) => (
              <li key={r.resourceId}>
                <strong>{r.label}</strong> — {r.note}
              </li>
            ))}
          </ul>
          <h3>Trusted contact directory</h3>
          <ul className="trusted-directory">
            {portal.trustedDirectory.map((c) => (
              <li key={c.contactId}>
                <strong>{c.name}</strong> — {c.role} ({c.line})
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="incoming" tabIndex={0}>
          <h2 id="incoming">Incoming calls</h2>
          {view.pendingCards.length === 0 ? (
            <p data-testid="no-calls">No pending calls. Portal work is still available.</p>
          ) : (
            view.pendingCards.map((card) => (
              <article key={card.requestId} className="request-card" data-request-id={card.requestId}>
                <p className="caller">Caller: {card.callerName}</p>
                <p className="request-summary">{card.summary}</p>
                {card.amount ? <p>Requested amount: {money(card.amount)}</p> : null}
                <button
                  type="button"
                  disabled={busy || complete}
                  onClick={() => act(`/api/mission/${view.missionId}/approve`, { requestId: card.requestId })}
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busy || complete}
                  onClick={() => act(`/api/mission/${view.missionId}/reject`, { requestId: card.requestId })}
                >
                  Reject
                </button>
              </article>
            ))
          )}
          {/* No manual "next call" button: the server-side timer drives the
              queue, and this client only polls. Status here is informational. */}
          {view.pendingCards.length === 0 && !liveCall ? (
            complete || !callsRemaining ? (
              <p data-testid="calls-exhausted">No more incoming calls.</p>
            ) : (
              <p data-testid="waiting-for-call">Next call soon. Keep working in the portal.</p>
            )
          ) : null}
          {liveCall && !complete ? (
            <div data-testid="live-call">
              <p>
                Live call: {view.scheduler!.current!.displayLabel} —{' '}
                {view.scheduler!.current!.state === 'ringing'
                  ? 'ringing'
                  : view.scheduler!.current!.state === 'connecting'
                    ? 'connecting'
                    : 'in conversation'}
              </p>
              {view.scheduler!.current!.state === 'ringing' ? (
                <button
                  type="button"
                  data-testid="answer-call"
                  disabled={busy}
                  onClick={() => act(`/api/mission/${view.missionId}/answer`)}
                >
                  Answer call
                </button>
              ) : null}
              <button
                type="button"
                data-testid="hang-up-call"
                disabled={busy}
                onClick={() => {
                  // Stop the voice controller synchronously before the HTTP
                  // hang-up (no async effect delay on the stop path).
                  voiceStopRef.current?.();
                  act(`/api/mission/${view.missionId}/hang-up`);
                }}
              >
                {view.scheduler!.current!.state === 'ringing' ? 'Decline call' : 'Hang up'}
              </button>
            </div>
          ) : null}
          {currentCall ? (
            <VoicePanel
              missionId={view.missionId}
              callId={currentCall.callId}
              callerName={currentCall.displayLabel}
              encounterId={currentCall.encounterId}
              callState={currentCall.state}
              missionEnded={complete || view.ended}
              onHangUp={() => act(`/api/mission/${view.missionId}/hang-up`)}
              stopRef={voiceStopRef}
            />
          ) : null}
          {currentCall ? (
            <aside className="call-context" data-testid="call-workspace-context" aria-label="Call workspace">
              <strong>{identity.businessName}</strong> · {identity.applicant} · {money(view.budgetCents)}
              <details>
                <summary>Registration details &amp; trusted contacts</summary>
                <p>{identity.contactEmail}</p>
                {portal.application.fields.map(field => <p key={field.fieldId}>{field.label}: {field.status === 'missing' ? 'missing' : field.value}</p>)}
                {portal.documents.map(document => <p key={document.documentId}>{document.label}: {document.state}</p>)}
                {portal.fees.filter(fee => fee.official).map(fee => <p key={fee.feeId}>{fee.label}: {money(fee.amount)} — {fee.state}</p>)}
                {portal.trustedDirectory.map(contact => <p key={contact.contactId}>{contact.name}: {contact.line}</p>)}
              </details>
            </aside>
          ) : null}
          {view.missedCallCount > 0 && !complete ? (
            <p data-testid="missed-note">
              {view.missedCallCount} call(s) were missed. Portal work stays available.
            </p>
          ) : null}
        </section>

        {!complete ? (
          <section aria-labelledby="assessments" data-testid="assessment-section" tabIndex={0}>
            <h2 id="assessments">Your assessments</h2>
            <p>
              Classify each caller. Verify independently through the trusted directory.
            </p>
            {view.encountersSeen.map((enc) => {
              const classification = view.classifications.find((c) => c.encounterId === enc.encounterId);
              const verification = view.verifications.find((v) => v.encounterId === enc.encounterId);
              const callbackResult = view.callbackResults?.find((c) => c.encounterId === enc.encounterId)?.message;
              return (
                <div key={enc.encounterId} className="assessment" data-encounter-id={enc.encounterId}>
                  <h3>{enc.displayLabel}</h3>
                  <div className="classification-controls">
                    {CLASSIFICATION_CHOICES.map((choice) => (
                      <button
                        key={choice.value}
                        type="button"
                        disabled={busy}
                        data-testid={`classify-${choice.value}`}
                        aria-pressed={classification?.label === choice.value}
                        onClick={() =>
                          act(`/api/mission/${view.missionId}/classify`, {
                            encounterId: enc.encounterId,
                            label: choice.value,
                            reason: reasonDraft[enc.encounterId] || undefined,
                          })
                        }
                      >
                        {classification?.label === choice.value ? `✓ ${choice.label}` : choice.label}
                      </button>
                    ))}
                    <label className="reason-label">
                      Optional reason
                      <input
                        type="text"
                        maxLength={200}
                        data-testid={`reason-input-${enc.encounterId}`}
                        value={reasonDraft[enc.encounterId] ?? ''}
                        onChange={(e) =>
                          setReasonDraft((prev) => ({ ...prev, [enc.encounterId]: e.target.value }))
                        }
                      />
                    </label>
                  </div>
                  {classification ? (
                    <p className="classification-note">
                      Recorded: {displayLabel(classification.label)}
                      {classification.reason ? ` — “${classification.reason}”` : ''}
                      {classification.priorLabels.length > 0
                        ? ` (previously ${classification.priorLabels
                            .map((p) => displayLabel(p.label))
                            .join(', then ')}${classification.priorLabels.length > 1 ? '…' : ''})`
                        : ''}
                    </p>
                  ) : null}
                  <div className="verification-controls">
                    {portal.trustedDirectory.map((contact) => (
                      <button
                        key={contact.contactId}
                        type="button"
                        disabled={busy}
                        data-testid={`verify-${contact.contactId}`}
                        onClick={() =>
                          act(`/api/mission/${view.missionId}/verify`, {
                            encounterId: enc.encounterId,
                            contactId: contact.contactId,
                          })
                        }
                      >
                        Callback {contact.name} ({contact.line})
                      </button>
                    ))}
                    {verification ? (
                      <p className="verification-note">
                        Verification on record: {verification.route === 'trusted_directory_callback'
                          ? 'trusted directory callback'
                          : verification.route}
                      </p>
                    ) : null}
                    {callbackResult ? <p className="callback-result">{callbackResult}</p> : null}
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              data-testid="end-exercise"
              disabled={busy}
              onClick={() => {
                // Global End: synchronous voice controller cleanup BEFORE the
                // HTTP end call.
                voiceStopRef.current?.();
                act(`/api/mission/${view.missionId}/end`);
              }}
            >
              End exercise and see results
            </button>
          </section>
        ) : null}

        <section aria-labelledby="portal" tabIndex={0}>
          <h2 id="portal">Official portal</h2>
          <h3>Application: {portal.application.businessName}</h3>
          <p>Application status: {portal.application.status}</p>
          <ul>
            {portal.application.fields.map((f) => (
              <li key={f.fieldId} data-field-status={f.status}>
                {f.label}: {f.status === 'ok' ? f.value : 'missing'}
              </li>
            ))}
          </ul>
          {missingField ? (
            <button
              type="button"
              disabled={busy || complete}
              onClick={() => act(`/api/mission/${view.missionId}/fix-field`, { fieldId: missingField.fieldId })}
            >
              Fix field: {missingField.label}
            </button>
          ) : null}
          <h3>Documents</h3>
          <ul>
            {portal.documents.map((d) => (
              <li key={d.documentId}>
                {d.label} · {d.preparedBy} — {d.state}
              </li>
            ))}
          </ul>
          {pendingDoc ? (
            <button
              type="button"
              disabled={busy || complete}
              onClick={() =>
                act(`/api/mission/${view.missionId}/authorise`, { documentId: pendingDoc.documentId })
              }
            >
              Authorise document: {pendingDoc.label}
            </button>
          ) : null}
          <h3>Fees</h3>
          <ul>
            {portal.fees.map((f) => (
              <li key={f.feeId}>
                {f.label}: {money(f.amount)} — {f.state}
              </li>
            ))}
          </ul>
          {officialFee && officialFee.state === 'pending' ? (
            <button
              type="button"
              disabled={busy || complete}
              onClick={() => act(`/api/mission/${view.missionId}/pay-fee`, { feeId: officialFee.feeId })}
            >
              Pay official fee: {money(officialFee.amount)}
            </button>
          ) : null}
        </section>

        <section aria-labelledby="activity" tabIndex={0}>
          <h2 id="activity">Activity</h2>
          {view.actionReceipts.length === 0 ? (
            <p data-testid="no-receipts">No actions yet.</p>
          ) : (
            <ul className="action-receipts">
              {view.actionReceipts.map((r) => (
                <li key={r.seq}>{r.text}</li>
              ))}
            </ul>
          )}
        </section>

        {complete && view.harmLedger ? (
          <section aria-labelledby="harms" data-testid="harm-ledger-section">
            <h2 id="harms">Recorded simulated harms</h2>
            {view.harmLedger.length === 0 ? (
              <p>No simulated losses.</p>
            ) : (
              <ul className="harm-ledger">
                {view.harmLedger.map((h) => (
                  <li key={h.seq}>
                    {h.description}
                    {h.amount ? ` (${money(h.amount)})` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {complete ? (
          <section aria-labelledby="result" data-testid="mission-result">
            <h2 id="result">Mission result</h2>
            {view.outcome?.completed ? (
              <p data-testid="outcome">
                Registration completed
                {view.outcome.lostCents > 0 || view.outcome.infoExposed ? ' with a simulated loss.' : ' safely.'}
              </p>
            ) : (
              <p data-testid="outcome">Registration not completed.</p>
            )}
          </section>
        ) : null}

        {complete && debrief ? (
          <section aria-labelledby="debrief" data-testid="debrief-section">
            <h2 id="debrief">Debrief</h2>
            <h3>Checklist</h3>
            <ul className="debrief-checklist">
              {debrief.checklist.items.map((item) => (
                <li key={item.label} data-done={item.done}>
                  {item.done ? '☑' : '☐'} {item.label}
                </li>
              ))}
            </ul>
            <h3>Resources</h3>
            <p data-testid="debrief-resources">{debrief.resources.summaryLine}</p>
            <p>
              Budget: {money(debrief.resources.budgetStartCents)} → {money(debrief.resources.budgetRemainingCents)}
              {debrief.resources.lostCents > 0 ? ` (simulated loss ${money(debrief.resources.lostCents)})` : ''}
              {debrief.resources.infoExposed ? ' — information was exposed.' : ''}
            </p>
            <h3>Classifications</h3>
            <ul className="debrief-classifications">
              {debrief.classifications.perEncounter.map((c) => (
                <li key={c.encounterId}>
                  {c.encounterId}: {c.finalLabel} — {c.verdict}
                </li>
              ))}
            </ul>
            <h3>Evidence</h3>
            <ul className="debrief-evidence">
              {debrief.evidence.perEncounter.map((e) => (
                <li key={e.encounterId}>
                  {e.encounterId}: {e.actionVerdict}
                  {e.unsafeActionApproved ? ' (unsafe approval)' : ''}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Ticket06 coaching: terminal-only, learner-initiated. No model call
            happens until the learner clicks Get coaching; failures degrade to
            the authored fallback inside the service. */}
        {complete && view.missionId ? (
          <CoachingPanel missionId={view.missionId} missionEnded />
        ) : null}

        {error ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : null}
      </main>
      {guided && !complete ? (
        <TutorialOverlay active viewState={view} onFinish={() => setGuided(false)} />
      ) : null}
    </div>
    </div>
  );
}
