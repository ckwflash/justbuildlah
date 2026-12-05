import type { ReactNode } from 'react';
import { Wallet, Utensils, Footprints, MapPin, ArrowRight } from 'lucide-react';
import type {
  ExtractedTripState,
  ParticipantProfile,
  SolvedConsensus,
} from '@shared/types';
import { readableAvatarBg } from '../lib/color';
import { CitationPill } from './CitationPill';

/**
 * ConstraintsTab — the "who wants what" ledger.
 *
 * Three blocks:
 *   1. the binding group budget ceiling (lowest hard cap wins),
 *   2. one card per participant with hard/soft constraints + #msg-id citations,
 *   3. the mind-change audit trail, proving overrides are tracked not lost.
 */

export interface ConstraintsTabProps {
  extracted: ExtractedTripState;
  solved: SolvedConsensus;
  onJumpToCitation: (messageId: string) => void;
}

/** SGD in dispatch format: S$650 (no decimals unless cents matter). */
export function sgd(amount: number): string {
  const rounded = Math.round(amount);
  return `S$${rounded.toLocaleString('en-SG')}`;
}

function Avatar({
  participant,
  size = 28,
}: {
  participant: Pick<ParticipantProfile, 'initials' | 'color'>;
  size?: number;
}) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        background: readableAvatarBg(participant.color),
        fontSize: Math.round(size * 0.42),
        fontFamily: 'var(--font-display)',
      }}
    >
      {participant.initials}
    </span>
  );
}

function Pill({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'sage' | 'terracotta' | 'amber' | 'teal';
}) {
  const map: Record<string, string> = {
    neutral: 'bg-[var(--paper-sunken)] text-[var(--ink-soft)] border-[var(--paper-line)]',
    sage: 'bg-[var(--sage-wash)] text-[var(--sage-ink)] border-[#b9dec2]',
    terracotta: 'bg-[var(--terracotta-wash)] text-[var(--terracotta-ink)] border-[#f5c2a8]',
    amber: 'bg-[var(--amber-wash)] text-[var(--amber-ink)] border-[#edd19c]',
    teal: 'bg-[var(--teal-wash)] text-[var(--teal)] border-[#b9d9d4]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs font-medium ${map[tone]}`}
    >
      {children}
    </span>
  );
}

/** Returns true when a budget note is essentially repeating its own citation quote. */
function isNoteRedundant(note: string | undefined, quote: string): boolean {
  if (!note) return true;
  const n = note.trim().toLowerCase();
  const q = quote.trim().toLowerCase();
  if (!n) return true;
  if (q.includes(n) || n.includes(q.slice(0, Math.min(24, q.length)))) return true;
  return false;
}

export function ConstraintsTab({ extracted, solved, onJumpToCitation }: ConstraintsTabProps) {
  const { budgetAnalysis } = solved;
  const bindingHard = budgetAnalysis.groupHardCapSgd;

  return (
    <div className="space-y-6">
      {/* ---------------------------------------------------------------- */}
      {/* Group budget ceiling                                             */}
      {/* ---------------------------------------------------------------- */}
      <section className="card overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-line)] bg-[var(--paper-sunken)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Wallet size={16} className="text-[var(--teal)]" />
            <h3 className="text-[15.5px]">Group Budget Ceiling</h3>
          </div>
          <span className="mono-meta uppercase">lowest hard cap wins the whole trip</span>
        </header>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 px-4 py-3.5">
          <div>
            <div className="mono-meta uppercase">binding hard cap</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-[30px] leading-none font-bold tabular text-[var(--teal)]">
                {bindingHard === null ? 'None' : sgd(bindingHard)}
              </span>
              {bindingHard !== null ? (
                <span className="text-[13.5px] text-[var(--ink-soft)]">
                  all-in per person ·{' '}
                  <strong className="font-semibold text-[var(--ink)]">
                    {budgetAnalysis.bindingParticipant ?? 'group'}
                  </strong>{' '}
                  is binding
                </span>
              ) : (
                <span className="text-[13.5px] text-[var(--ink-soft)]">nobody declared a hard cap</span>
              )}
            </div>
          </div>
          {budgetAnalysis.groupSoftCapSgd !== null && (
            <div>
              <div className="mono-meta uppercase">lowest soft cap</div>
              <span className="mt-1 inline-block font-mono text-[20px] leading-none font-semibold tabular text-[var(--amber-ink)]">
                {sgd(budgetAnalysis.groupSoftCapSgd)}
              </span>
            </div>
          )}
        </div>

        {/* Per-destination affordability */}
        <div className="grid gap-2.5 px-4 pb-4 sm:grid-cols-2">
          {budgetAnalysis.perDestination.map((d) => {
            const fits = d.fitsAllHardCaps;
            return (
              <div
                key={d.destination}
                className={`rounded-[var(--radius-md)] border px-3.5 py-2.5 ${
                  fits
                    ? 'border-[#b9dec2] bg-[var(--sage-wash)]'
                    : 'border-[#f5c2a8] bg-[var(--terracotta-wash)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[14px] font-semibold text-[var(--ink)]">{d.destination}</span>
                    <span
                      className={`rounded px-1.5 py-px font-mono text-[11px] font-semibold uppercase ${
                        fits
                          ? 'bg-[var(--paper-raised)] text-[var(--sage-ink)]'
                          : 'bg-[var(--paper-raised)] text-[var(--terracotta-ink)]'
                      }`}
                    >
                      {fits ? 'Fits cap' : 'Exceeds cap'}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[14px] font-semibold tabular text-[var(--ink)]">
                    {sgd(d.totalEstPerPersonSgd)}
                    <span className="ml-0.5 text-xs font-normal text-[var(--ink-soft)]">/pax</span>
                  </span>
                </div>
                {fits ? (
                  <p className="mt-1 text-xs font-medium text-[var(--sage-ink)]">
                    Within every participant's hard budget ceiling
                  </p>
                ) : (
                  <div className="mt-1.5 space-y-1">
                    {d.pricedOutParticipants.map((p) => (
                      <p
                        key={`${d.destination}-${p.name}`}
                        className="text-xs font-medium tabular text-[var(--terracotta-ink)]"
                      >
                        Prices out <strong>{p.name}</strong> by{' '}
                        <span className="font-mono font-semibold">{sgd(p.shortfallSgd)}</span>{' '}
                        <span className="font-mono opacity-85">(cap {sgd(p.maxSgd)})</span>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {budgetAnalysis.perDestination.length === 0 && (
            <p className="text-[13.5px] text-[var(--ink-soft)]">No destination economics extracted yet.</p>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Participant constraint cards                                     */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <h3 className="text-[15.5px]">Participant Constraints</h3>
          <span className="mono-meta uppercase">{extracted.participants.length} people extracted</span>
        </div>

        <div className="grid gap-2.5 lg:grid-cols-2">
          {extracted.participants.map((p) => (
            <article key={p.name} className="card rise-in px-3.5 py-3">
              <header className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar participant={p} />
                  <h4 className="truncate text-[14.5px]">{p.name}</h4>
                </div>
                {p.budget && (
                  <Pill tone={p.budget.strictness === 'hard' ? 'terracotta' : 'amber'}>
                    {p.budget.strictness} budget
                  </Pill>
                )}
              </header>

              <div className="mt-2.5 space-y-2">
                {/* Budget */}
                {p.budget ? (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13.5px]">
                      <Wallet size={13} className="translate-y-[2px] text-[var(--ink-faint)]" aria-hidden="true" />
                      <span className="font-mono font-semibold tabular text-[var(--ink)]">
                        {sgd(p.budget.maxSgd)}
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold uppercase ${
                          p.budget.strictness === 'hard'
                            ? 'text-[var(--terracotta-ink)]'
                            : 'text-[var(--amber-ink)]'
                        }`}
                      >
                        {p.budget.strictness}
                      </span>
                      {typeof p.budget.previousMaxSgd === 'number' && (
                        <span className="mono-meta line-through decoration-[var(--terracotta)]">
                          {sgd(p.budget.previousMaxSgd)}
                        </span>
                      )}
                      <span className="mono-meta">
                        {p.budget.includesFlights ? 'incl. flights' : 'excl. flights'}
                      </span>
                    </div>
                    {!isNoteRedundant(p.budget.note, p.budget.citation.quote) && (
                      <p className="text-xs text-[var(--ink-soft)]">{p.budget.note}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      <CitationPill citation={p.budget.citation} onJump={onJumpToCitation} />
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--ink-faint)]">No budget stated in the chat.</p>
                )}

                {/* Dietary */}
                {p.dietary.length > 0 && (
                  <div className="space-y-1.5">
                    {p.dietary.map((diet, i) => (
                      <div key={`${p.name}-diet-${i}`} className="flex flex-wrap items-center gap-1.5">
                        <Utensils size={13} className="shrink-0 text-[var(--ink-faint)]" aria-hidden="true" />
                        <Pill tone={diet.strictness === 'hard' ? 'terracotta' : 'neutral'}>
                          {diet.requirement}
                          <span className="font-mono text-[11px] font-semibold uppercase">
                            · {diet.strictness}
                          </span>
                        </Pill>
                        <CitationPill citation={diet.citation} onJump={onJumpToCitation} compact />
                      </div>
                    ))}
                  </div>
                )}

                {/* Pace */}
                {p.pace && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-soft)]">
                    <Footprints size={13} className="shrink-0 text-[var(--ink-faint)]" aria-hidden="true" />
                    <span>Pace</span>
                    <Pill tone="teal">{p.pace.value}</Pill>
                    <CitationPill citation={p.pace.citation} onJump={onJumpToCitation} compact />
                  </div>
                )}

                {/* Destination votes — each paired cleanly with its own citation */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <MapPin size={13} className="shrink-0 text-[var(--ink-faint)]" aria-hidden="true" />
                  {p.destinationVotes.length > 0 ? (
                    p.destinationVotes.map((v) => {
                      const opt = extracted.destinations.find((d) => d.name === v);
                      const cite = opt?.citations.find((c) => c.sender === p.name) ?? opt?.citations[0];
                      return (
                        <span key={`${p.name}-vote-${v}`} className="inline-flex max-w-full flex-wrap items-center gap-1">
                          <Pill tone="sage">
                            <MapPin size={11} aria-hidden="true" />
                            {v}
                          </Pill>
                          {cite && (
                            <CitationPill citation={cite} onJump={onJumpToCitation} compact />
                          )}
                        </span>
                      );
                    })
                  ) : (
                    <span className="text-xs text-[var(--ink-faint)]">No destination vote yet</span>
                  )}
                </div>

                {/* Loose remarks */}
                {p.notes.map((note) => (
                  <p key={`${p.name}-note-${note}`} className="text-xs leading-relaxed text-[var(--ink-soft)]">
                    <span aria-hidden="true" className="text-[var(--ink-faint)]">
                      Note:{' '}
                    </span>
                    {note}
                  </p>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Mind-change audit trail                                          */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15.5px]">Mind-Change Audit Trail</h3>
          <span className="mono-meta uppercase">later message wins · nothing silently dropped</span>
        </div>

        {extracted.overrides.length === 0 ? (
          <p className="card px-4 py-4 text-[13.5px] text-[var(--ink-soft)]">
            No overrides detected. Everyone kept their original constraints.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {extracted.overrides.map((o, i) => (
              <li
                key={`${o.participant}-${o.field}-${i}`}
                className="rise-in overflow-hidden rounded-[var(--radius-lg)] border border-[var(--paper-line)] bg-[var(--paper-raised)]"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <div className="flex flex-wrap items-center gap-2 border-b border-[var(--paper-line)] bg-[var(--amber-wash)] px-3.5 py-2">
                  <span className="font-mono text-xs font-semibold uppercase text-[var(--amber-ink)]">
                    {o.field} changed
                  </span>
                  <span className="text-[13px] font-semibold text-[var(--ink)]">{o.participant}</span>
                </div>
                <div className="grid gap-3 px-3.5 py-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                  <div className="min-w-0 space-y-1">
                    <div className="mono-meta uppercase">was</div>
                    <div className="break-words font-mono text-[13px] text-[var(--ink-soft)] line-through decoration-[var(--terracotta)]">
                      {o.previousValue}
                    </div>
                    <CitationPill citation={o.oldCitation} onJump={onJumpToCitation} tone="amber" />
                  </div>

                  <ArrowRight
                    size={16}
                    className="hidden shrink-0 text-[var(--teal)] sm:block"
                    aria-hidden="true"
                  />

                  <div className="min-w-0 space-y-1">
                    <div className="mono-meta uppercase">now</div>
                    <div className="break-words font-mono text-[13px] font-semibold text-[var(--ink)]">
                      {o.newValue}
                    </div>
                    <CitationPill citation={o.newCitation} onJump={onJumpToCitation} tone="teal" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
