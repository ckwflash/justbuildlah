import type { ReactNode } from 'react';
import { Wallet, Utensils, Footprints, MapPin, ArrowRight, Quote } from 'lucide-react';
import type {
  Citation,
  ExtractedTripState,
  ParticipantProfile,
  SolvedConsensus,
} from '@shared/types';

/**
 * ConstraintsTab — the "who wants what" ledger.
 *
 * Three blocks, in order of how much they convince a judge:
 *   1. the binding group budget ceiling (the cheapest wallet sets the trip),
 *   2. one card per participant with every hard/soft constraint + citations,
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
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        background: participant.color,
        fontSize: Math.round(size * 0.4),
        fontFamily: 'var(--font-display)',
      }}
    >
      {participant.initials}
    </span>
  );
}

/** Clickable provenance chip: verbatim quote from the source message. */
function QuoteChip({
  citation,
  onJump,
  tone = 'teal',
}: {
  citation: Citation;
  onJump: (messageId: string) => void;
  tone?: 'teal' | 'amber';
}) {
  return (
    <button
      type="button"
      onClick={() => onJump(citation.messageId)}
      className="citation-chip max-w-full"
      style={
        tone === 'amber'
          ? { background: 'var(--amber-wash)', color: 'var(--amber)' }
          : undefined
      }
      title={`"${citation.quote}" — ${citation.sender}\nClick to highlight in the chat`}
    >
      <Quote size={10} className="shrink-0" />
      <span className="max-w-[22ch] truncate">"{citation.quote}"</span>
      <span className="opacity-60">· msg</span>
    </button>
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
    sage: 'bg-[var(--sage-wash)] text-[var(--sage)] border-[#cfe7d5]',
    terracotta: 'bg-[var(--terracotta-wash)] text-[var(--terracotta)] border-[#fbd5c2]',
    amber: 'bg-[var(--amber-wash)] text-[var(--amber)] border-[#f6e0bb]',
    teal: 'bg-[var(--teal-wash)] text-[var(--teal)] border-[#c9e0dc]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[11px] font-medium ${map[tone]}`}
    >
      {children}
    </span>
  );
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
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--paper-line)] bg-[var(--paper-sunken)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Wallet size={16} className="text-[var(--teal)]" />
            <h3 className="text-[15px]">Group Budget Ceiling</h3>
          </div>
          <span className="mono-meta uppercase">lowest hard cap wins the whole trip</span>
        </header>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 px-4 py-3">
          <div>
            <div className="mono-meta uppercase">binding hard cap</div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[30px] leading-none font-semibold tabular text-[var(--teal)]">
                {bindingHard === null ? '—' : sgd(bindingHard)}
              </span>
              {bindingHard !== null && (
                <span className="text-[13px] text-[var(--ink-soft)]">
                  all-in per person ·{' '}
                  <strong className="font-semibold text-[var(--ink)]">
                    {budgetAnalysis.bindingParticipant ?? 'group'}
                  </strong>{' '}
                  is binding
                </span>
              )}
              {bindingHard === null && (
                <span className="text-[13px] text-[var(--ink-soft)]">nobody declared a hard cap</span>
              )}
            </div>
          </div>
          {budgetAnalysis.groupSoftCapSgd !== null && (
            <div>
              <div className="mono-meta uppercase">lowest soft cap</div>
              <span className="font-mono text-[18px] font-semibold tabular text-[var(--amber)]">
                {sgd(budgetAnalysis.groupSoftCapSgd)}
              </span>
            </div>
          )}
        </div>

        {/* Per-destination affordability */}
        <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2">
          {budgetAnalysis.perDestination.map((d) => {
            const fits = d.fitsAllHardCaps;
            return (
              <div
                key={d.destination}
                className={`rounded-[var(--radius-md)] border px-3 py-2 ${
                  fits
                    ? 'border-[#cfe7d5] bg-[var(--sage-wash)]'
                    : 'border-[#fbd5c2] bg-[var(--terracotta-wash)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--ink)]">{d.destination}</span>
                  <span className="font-mono text-[13px] font-semibold tabular text-[var(--ink)]">
                    {sgd(d.totalEstPerPersonSgd)}
                    <span className="ml-1 text-[10px] font-normal text-[var(--ink-faint)]">/person</span>
                  </span>
                </div>
                {fits ? (
                  <p className="mt-0.5 text-[12px] font-medium text-[var(--sage)]">Fits all caps</p>
                ) : (
                  <div className="mt-0.5 space-y-0.5">
                    {d.pricedOutParticipants.map((p) => (
                      <p key={`${d.destination}-${p.name}`} className="text-[12px] font-medium text-[var(--terracotta)]">
                        Prices out {p.name} by {sgd(p.shortfallSgd)}{' '}
                        <span className="font-mono text-[11px] opacity-70">(cap {sgd(p.maxSgd)})</span>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {budgetAnalysis.perDestination.length === 0 && (
            <p className="text-[13px] text-[var(--ink-soft)]">No destination economics extracted yet.</p>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Participant constraint cards                                     */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-[15px]">Participant Constraints</h3>
          <span className="mono-meta uppercase">{extracted.participants.length} people extracted</span>
        </div>

        <div className="grid gap-2 lg:grid-cols-2">
          {extracted.participants.map((p) => (
            <article key={p.name} className="card rise-in px-3 py-3">
              <header className="flex items-center gap-2">
                <Avatar participant={p} />
                <h4 className="text-[14px]">{p.name}</h4>
                {p.budget && (
                  <Pill tone={p.budget.strictness === 'hard' ? 'terracotta' : 'amber'}>
                    {p.budget.strictness} budget
                  </Pill>
                )}
              </header>

              {/* Budget */}
              <div className="mt-2 space-y-1">
                {p.budget ? (
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
                    <Wallet size={12} className="translate-y-[2px] text-[var(--ink-faint)]" />
                    <span className="font-mono font-semibold tabular text-[var(--ink)]">
                      {sgd(p.budget.maxSgd)}
                    </span>
                    <span
                      className={`font-mono text-[10px] uppercase ${
                        p.budget.strictness === 'hard' ? 'text-[var(--terracotta)]' : 'text-[var(--amber)]'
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
                    {p.budget.note && <span className="text-[12px] text-[var(--ink-soft)]">{p.budget.note}</span>}
                    <QuoteChip citation={p.budget.citation} onJump={onJumpToCitation} />
                  </div>
                ) : (
                  <p className="text-[12px] text-[var(--ink-faint)]">No budget stated in the chat.</p>
                )}

                {/* Dietary */}
                {p.dietary.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Utensils size={12} className="text-[var(--ink-faint)]" />
                    {p.dietary.map((diet, i) => (
                      <span key={`${p.name}-diet-${i}`} className="inline-flex items-center gap-1">
                        <Pill tone={diet.strictness === 'hard' ? 'terracotta' : 'neutral'}>
                          {diet.requirement}
                          <span className="font-mono text-[10px] uppercase opacity-70">{diet.strictness}</span>
                        </Pill>
                        <button
                          type="button"
                          className="citation-chip"
                          onClick={() => onJumpToCitation(diet.citation.messageId)}
                          title={`"${diet.citation.quote}" — ${diet.citation.sender}`}
                        >
                          msg
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Pace */}
                {p.pace && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--ink-soft)]">
                    <Footprints size={12} className="text-[var(--ink-faint)]" />
                    pace
                    <Pill tone="teal">{p.pace.value}</Pill>
                    <button
                      type="button"
                      className="citation-chip"
                      onClick={() => onJumpToCitation(p.pace!.citation.messageId)}
                      title={`"${p.pace.citation.quote}" — ${p.pace.citation.sender}`}
                    >
                      msg
                    </button>
                  </div>
                )}

                {/* Destination votes */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <MapPin size={12} className="text-[var(--ink-faint)]" />
                  {p.destinationVotes.length > 0 ? (
                    p.destinationVotes.map((v) => (
                      <Pill key={`${p.name}-vote-${v}`} tone="sage">
                        <MapPin size={10} />
                        {v}
                      </Pill>
                    ))
                  ) : (
                    <span className="text-[12px] text-[var(--ink-faint)]">no destination vote</span>
                  )}
                  {p.destinationVotes.map((v) => {
                    const opt = extracted.destinations.find((d) => d.name === v);
                    const cite = opt?.citations.find((c) => c.sender === p.name) ?? opt?.citations[0];
                    return cite ? (
                      <button
                        key={`${p.name}-vote-cite-${v}`}
                        type="button"
                        className="citation-chip"
                        onClick={() => onJumpToCitation(cite.messageId)}
                        title={`"${cite.quote}" — ${cite.sender}`}
                      >
                        msg
                      </button>
                    ) : null;
                  })}
                </div>

                {/* Loose remarks */}
                {p.notes.map((note) => (
                  <p key={`${p.name}-note-${note}`} className="text-[12px] text-[var(--ink-soft)]">
                    <span aria-hidden className="text-[var(--ink-faint)]">
                      —{' '}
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
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-[15px]">Mind-Change Audit Trail</h3>
          <span className="mono-meta uppercase">later message wins · nothing silently dropped</span>
        </div>

        {extracted.overrides.length === 0 ? (
          <p className="card px-4 py-4 text-[13px] text-[var(--ink-soft)]">
            No overrides detected — this chat never changed its mind.
          </p>
        ) : (
          <ul className="space-y-2">
            {extracted.overrides.map((o, i) => (
              <li
                key={`${o.participant}-${o.field}-${i}`}
                className="rise-in overflow-hidden rounded-[var(--radius-lg)] border border-[var(--paper-line)] bg-[var(--paper-raised)]"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <div className="flex items-center gap-2 border-b border-[var(--paper-line)] bg-[var(--amber-wash)] px-3 py-1.5">
                  <span className="font-mono text-[10px] font-semibold uppercase text-[var(--amber)]">
                    {o.field} changed
                  </span>
                  <span className="text-[12px] font-medium text-[var(--ink)]">{o.participant}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                  <div className="min-w-[12ch]">
                    <div className="mono-meta uppercase">was</div>
                    <div className="font-mono text-[13px] text-[var(--ink-soft)] line-through decoration-[var(--terracotta)]">
                      {o.previousValue}
                    </div>
                    <QuoteChip citation={o.oldCitation} onJump={onJumpToCitation} tone="amber" />
                  </div>

                  <ArrowRight size={16} className="text-[var(--teal)]" aria-hidden />

                  <div className="min-w-[12ch]">
                    <div className="mono-meta uppercase">now</div>
                    <div className="font-mono text-[13px] font-semibold text-[var(--ink)]">{o.newValue}</div>
                    <QuoteChip citation={o.newCitation} onJump={onJumpToCitation} />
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