import { useMemo } from 'react';
import { Check, X, CalendarRange, Users } from 'lucide-react';
import type {
  DateAvailabilityStatus,
  ExtractedTripState,
  ParticipantProfile,
  SolvedConsensus,
} from '@shared/types';

/**
 * DateHeatmapTab — the deterministic layer of the Truth Board.
 *
 * Nothing on this tab is model-generated: it is a straight projection of
 * `solved.dateGrid` (who can travel which day) and `solved.topWindows`
 * (the Pareto-ranked candidate windows the local solver produced).
 *
 * Every cell and every blocker badge carries a citation, so the whole
 * matrix doubles as a clickable index into the source Telegram chat.
 */

export interface DateHeatmapTabProps {
  extracted: ExtractedTripState;
  solved: SolvedConsensus;
  onJumpToCitation: (messageId: string) => void;
}

/** ISO date -> weekday / day / month parts, computed in UTC so no TZ drift. */
function dayParts(iso: string): { weekday: string; day: string; month: string } {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return { weekday: '—', day: '??', month: '—' };
  return {
    weekday: d.toLocaleDateString('en-SG', { weekday: 'short', timeZone: 'UTC' }),
    day: d.toLocaleDateString('en-SG', { day: '2-digit', timeZone: 'UTC' }),
    month: d.toLocaleDateString('en-SG', { month: 'short', timeZone: 'UTC' }),
  };
}

function inWindow(iso: string, start: string, end: string): boolean {
  return iso >= start && iso <= end;
}

const STATUS_GLYPH: Record<DateAvailabilityStatus | 'unknown', string> = {
  available: '✓',
  unavailable: '✕',
  prefer_avoid: '~',
  unknown: '·',
};

const STATUS_LABEL: Record<DateAvailabilityStatus | 'unknown', string> = {
  available: 'Available',
  unavailable: 'Unavailable',
  prefer_avoid: 'Would rather avoid',
  unknown: 'No message — unknown',
};

const STATUS_CLASS: Record<DateAvailabilityStatus | 'unknown', string> = {
  available: 'cell-available border-[#bbf7d0]',
  unavailable: 'cell-unavailable border-[#fecdd3]',
  prefer_avoid: 'cell-prefer-avoid border-[#fde68a]',
  unknown: 'cell-unknown border-[var(--paper-line)]',
};

function Avatar({
  participant,
  size = 24,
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
        fontSize: Math.round(size * 0.42),
        fontFamily: 'var(--font-display)',
        letterSpacing: '0.01em',
      }}
    >
      {participant.initials}
    </span>
  );
}

export function DateHeatmapTab({ extracted, solved, onJumpToCitation }: DateHeatmapTabProps) {
  const { dateGrid, topWindows, bestWindow } = solved;

  const rows = useMemo(() => {
    const byName = new Map(extracted.participants.map((p) => [p.name, p]));
    const names = Object.keys(dateGrid.byParticipant);
    // Known participants first (in chat order), then anyone the grid invented.
    const ordered = [
      ...extracted.participants.map((p) => p.name).filter((n) => names.includes(n)),
      ...names.filter((n) => !extracted.participants.some((p) => p.name === n)),
    ];
    return ordered.map((name) => ({
      name,
      profile: byName.get(name) ?? {
        name,
        initials: name.slice(0, 2).toUpperCase(),
        color: '#57534e',
      } as ParticipantProfile,
    }));
  }, [dateGrid.byParticipant, extracted.participants]);

  const dates = dateGrid.dates;
  const gridTemplate = `132px repeat(${dates.length}, minmax(38px, 1fr))`;
  const bestLabel = bestWindow?.label;

  return (
    <div className="space-y-6">
      {/* ---------------------------------------------------------------- */}
      {/* Availability matrix                                              */}
      {/* ---------------------------------------------------------------- */}
      <section className="card overflow-hidden">
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--paper-line)] px-4 py-3">
          <div>
            <h3 className="flex items-center gap-2 text-[15px] text-[var(--ink)]">
              <CalendarRange size={16} className="text-[var(--teal)]" />
              Deterministic Date Availability Matrix
            </h3>
            <p className="mono-meta mt-0.5">
              {dates.length} days × {rows.length} people · solver-owned, zero LLM guessing
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['available', 'Available'],
                ['prefer_avoid', 'Prefer avoid'],
                ['unavailable', 'Unavailable'],
                ['unknown', 'Unknown'],
              ] as const
            ).map(([status, label]) => (
              <span
                key={status}
                className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[11px] font-medium ${STATUS_CLASS[status]}`}
              >
                <span aria-hidden className="font-semibold">
                  {STATUS_GLYPH[status]}
                </span>
                {label}
              </span>
            ))}
          </div>
        </header>

        <div className="overflow-x-auto">
          <div style={{ display: 'grid', gridTemplateColumns: gridTemplate, minWidth: 'min-content' }}>
            {/* Corner + date headers */}
            <div className="sticky left-0 z-10 bg-[var(--paper-raised)] px-3 py-2">
              <span className="mono-meta uppercase">participant</span>
            </div>
            {dates.map((iso) => {
              const parts = dayParts(iso);
              const inside = inWindow(iso, extracted.candidateWindowStart, extracted.candidateWindowEnd);
              return (
                <div
                  key={iso}
                  className={`border-b border-[var(--paper-line)] px-1 py-2 text-center ${
                    inside ? 'bg-[var(--teal-wash)]' : 'bg-[var(--paper-raised)]'
                  }`}
                >
                  <div
                    className={`mono-meta uppercase ${inside ? '!text-[var(--teal)] font-semibold' : ''}`}
                  >
                    {parts.weekday}
                  </div>
                  <div className="font-mono text-[13px] font-semibold tabular text-[var(--ink)]">
                    {parts.day}
                  </div>
                  <div className="mono-meta">{parts.month}</div>
                </div>
              );
            })}

            {/* One row per participant */}
            {rows.map(({ name, profile }) => {
              const byDate = dateGrid.byParticipant[name] ?? {};
              return (
                <div key={name} className="contents">
                  <div className="sticky left-0 z-10 flex items-center gap-2 border-b border-[var(--paper-line)] bg-[var(--paper-raised)] px-3 py-1.5">
                    <Avatar participant={profile} />
                    <span className="truncate text-[13px] font-medium text-[var(--ink)]">{name}</span>
                  </div>
                  {dates.map((iso) => {
                    const cell = byDate[iso];
                    const status = cell?.status ?? 'unknown';
                    const citation = cell?.citation;
                    const hasJump = Boolean(citation);
                    const inside = inWindow(iso, extracted.candidateWindowStart, extracted.candidateWindowEnd);
                    const inner = (
                      <span
                        className={`flex h-full min-h-[34px] items-center justify-center rounded-[var(--radius-sm)] border text-[13px] font-semibold ${STATUS_CLASS[status]} ${
                          inside ? 'ring-1 ring-inset ring-[color-mix(in_srgb,var(--teal)_22%,transparent)]' : ''
                        }`}
                      >
                        <span aria-hidden>{STATUS_GLYPH[status]}</span>
                        <span className="sr-only">
                          {name}, {iso}: {STATUS_LABEL[status]}
                        </span>
                      </span>
                    );
                    return (
                      <div key={`${name}-${iso}`} className="border-b border-[var(--paper-line)] p-0.5">
                        {hasJump && citation ? (
                          <button
                            type="button"
                            onClick={() => onJumpToCitation(citation.messageId)}
                            className="block w-full rounded-[var(--radius-sm)] transition-transform duration-[var(--dur-fast)] hover:-translate-y-px active:translate-y-0"
                            title={`${name} · ${iso} · ${STATUS_LABEL[status]}\n"${citation.quote}" — ${citation.sender}`}
                          >
                            {inner}
                          </button>
                        ) : (
                          <div title={`${name} · ${iso} · ${STATUS_LABEL[status]}`}>{inner}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        <p className="mono-meta border-t border-[var(--paper-line)] bg-[var(--paper-sunken)] px-4 py-2">
          Teal columns = candidate window {extracted.candidateWindowStart} → {extracted.candidateWindowEnd} ·
          click any marked cell to jump to the message it came from
        </p>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Ranked candidate windows                                         */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[15px]">
            <Users size={16} className="text-[var(--teal)]" />
            Top Ranked Candidate Windows
          </h3>
          <span className="mono-meta uppercase">Pareto sort · attendance › blockers › soft aversions</span>
        </div>

        <ol className="space-y-2">
          {topWindows.length === 0 && (
            <li className="card px-4 py-6 text-center text-[13px] text-[var(--ink-soft)]">
              No candidate windows scored yet — import a chat to run the solver.
            </li>
          )}

          {topWindows.map((w, index) => {
            const isTop = index === 0;
            const isBest = bestLabel !== undefined && w.label === bestLabel;
            return (
              <li
                key={`${w.startDate}-${w.endDate}-${index}`}
                className={`rise-in rounded-[var(--radius-lg)] border p-3 transition-colors ${
                  isTop
                    ? 'border-[var(--teal)] bg-[var(--teal)] text-[var(--paper)] shadow-[0_6px_20px_-12px_rgba(19,78,74,0.7)]'
                    : 'border-[var(--paper-line)] bg-[var(--paper-raised)]'
                }`}
                style={{ animationDelay: `${index * 40}ms` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-semibold ${
                        isTop ? 'bg-[var(--paper)] text-[var(--teal)]' : 'bg-[var(--teal-wash)] text-[var(--teal)]'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span className="text-[14px] font-semibold">{w.label}</span>
                    {isBest && !isTop && (
                      <span className="rounded-[var(--radius-sm)] bg-[var(--sage-wash)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--sage)]">
                        solver pick
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-[13px] font-semibold tabular ${
                        isTop ? 'text-[var(--paper)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      {w.attendanceCount}/{w.totalParticipants} in
                    </span>
                    <span
                      className={`font-mono text-[11px] tabular ${
                        isTop ? 'text-[color-mix(in_srgb,var(--paper)_75%,transparent)]' : 'text-[var(--ink-faint)]'
                      }`}
                    >
                      {w.nights}N
                    </span>
                  </div>
                </div>

                {/* Score bar */}
                <div className="mt-2 flex items-center gap-2">
                  <div
                    className={`h-1.5 flex-1 overflow-hidden rounded-full ${
                      isTop ? 'bg-[color-mix(in_srgb,var(--paper)_25%,transparent)]' : 'bg-[var(--paper-line)]'
                    }`}
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-[var(--ease-out-soft)]"
                      style={{
                        width: `${Math.round(w.score * 100)}%`,
                        background: isTop ? 'var(--paper)' : 'var(--teal)',
                      }}
                    />
                  </div>
                  <span
                    className={`font-mono text-[11px] tabular ${
                      isTop ? 'text-[color-mix(in_srgb,var(--paper)_80%,transparent)]' : 'text-[var(--ink-faint)]'
                    }`}
                  >
                    score {(w.score * 100).toFixed(0)}
                  </span>
                </div>

                {/* Attendance + blockers */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 font-mono text-[11px] ${
                      isTop
                        ? 'bg-[color-mix(in_srgb,var(--paper)_18%,transparent)] text-[var(--paper)]'
                        : 'bg-[var(--sage-wash)] text-[var(--sage)]'
                    }`}
                  >
                    <Check size={11} />
                    {w.availableParticipants.join(', ') || 'nobody'}
                  </span>

                  {w.preferAvoidParticipants.map((name) => (
                    <span
                      key={`avoid-${w.startDate}-${name}`}
                      title="Could travel, but would rather not"
                      className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 font-mono text-[11px] ${
                        isTop
                          ? 'bg-[color-mix(in_srgb,#f59e0b_35%,transparent)] text-[#fff7ed]'
                          : 'bg-[var(--amber-wash)] text-[var(--amber)]'
                      }`}
                    >
                      ~ {name}
                    </span>
                  ))}

                  {w.blockedParticipants.map((b) => (
                    <button
                      key={`block-${w.startDate}-${b.name}`}
                      type="button"
                      onClick={() => onJumpToCitation(b.citation.messageId)}
                      title={`Blocked: ${b.reason}\n"${b.citation.quote}" — ${b.citation.sender}`}
                      className={`inline-flex max-w-full items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 font-mono text-[11px] underline-offset-2 transition-colors hover:underline ${
                        isTop
                          ? 'bg-[color-mix(in_srgb,var(--terracotta)_70%,#000_0%)] text-[#fff1ea]'
                          : 'bg-[var(--terracotta-wash)] text-[var(--terracotta)]'
                      }`}
                    >
                      <X size={11} />
                      <span className="truncate">
                        {b.name}: {b.reason}
                      </span>
                    </button>
                  ))}

                  {w.blockedParticipants.length === 0 && (
                    <span
                      className={`font-mono text-[11px] ${
                        isTop ? 'text-[color-mix(in_srgb,var(--paper)_70%,transparent)]' : 'text-[var(--ink-faint)]'
                      }`}
                    >
                      no blockers on this window
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Open questions the solver could not resolve on its own */}
      {extracted.unresolvedQuestions.length > 0 && (
        <section className="card px-4 py-3">
          <h4 className="text-[13px] font-semibold">Still open in the chat</h4>
          <ul className="mt-1.5 space-y-1">
            {extracted.unresolvedQuestions.map((q) => (
              <li key={q} className="flex gap-2 text-[13px] text-[var(--ink-soft)]">
                <span aria-hidden className="mt-[2px] text-[var(--amber)]">
                  ?
                </span>
                {q}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
