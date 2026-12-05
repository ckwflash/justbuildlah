import { useCallback, useState } from 'react';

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
  encountersSeen: { encounterId: string; displayLabel: string; card: RequestCard | null }[];
  checklistSummary: { fieldFixed: boolean; documentAuthorised: boolean; officialFeePaid: boolean };
  outcome: { completed: boolean; lostCents: number; infoExposed: boolean } | null;
  harmLedger: { seq: number; kind: string; description: string; amount?: number }[] | null;
}

function money(cents: number): string {
  return `S$${(cents / 100).toFixed(2)}`;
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

export function App() {
  const [view, setView] = useState<MissionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = useCallback(
    async (path: string, body?: unknown) => {
      setBusy(true);
      setError(null);
      try {
        setView(await api<MissionView>(path, body));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'action failed');
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const startMission = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setView(await api<MissionView>('/api/mission'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed to start mission');
    } finally {
      setBusy(false);
    }
  }, []);

  if (!view) {
    return (
      <div className="app-shell">
        <header>
          <h1>{APP_SHELL_TITLE}</h1>
        </header>
        <p className="disclosure" role="note">
          {SIMULATION_DISCLOSURE}
        </p>
        <main id="workspace">
          <button type="button" onClick={startMission} disabled={busy}>
            Start mission: Kopi Corner Studio registration
          </button>
          {error ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : null}
        </main>
      </div>
    );
  }

  const complete = view.state === 'complete';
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
  const allCallsDelivered = view.encountersSeen.length >= 4;
  const showNextCall = !complete && !allCallsDelivered;

  return (
    <div className="app-shell">
      <header>
        <h1>{APP_SHELL_TITLE}</h1>
        <p className="disclosure banner" role="note">
          {view.disclosure}
        </p>
      </header>
      <main id="workspace">
        <section aria-labelledby="briefing">
          <h2 id="briefing">Mission briefing</h2>
          <p className="goal">{view.goal}</p>
          <p>
            You are <strong>{identity.applicant}</strong>, registering{' '}
            <strong>{identity.businessName}</strong>. Fictional contact: {identity.contactEmail}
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

        <section aria-labelledby="incoming">
          <h2 id="incoming">Incoming calls</h2>
          {view.pendingCards.length === 0 ? (
            <p data-testid="no-calls">No pending calls. You can still work in the portal below.</p>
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
          {showNextCall ? (
            <button
              type="button"
              data-testid="next-call"
              disabled={busy}
              onClick={() => act(`/api/mission/${view.missionId}/deliver`)}
            >
              Next incoming call
            </button>
          ) : null}
          {allCallsDelivered && view.pendingCards.length === 0 ? (
            <p data-testid="calls-exhausted">No more incoming calls.</p>
          ) : null}
        </section>

        <section aria-labelledby="portal">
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
                {d.label} (prepared by {d.preparedBy}) — {d.state}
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

        <section aria-labelledby="activity">
          <h2 id="activity">Activity</h2>
          {view.actionReceipts.length === 0 ? (
            <p data-testid="no-receipts">Nothing has happened yet.</p>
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
              <p>No simulated harms were recorded.</p>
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

        {error ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : null}
      </main>
    </div>
  );
}
