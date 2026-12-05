import { useCallback, useState } from 'react';
import { CalendarDays, Scale, Swords, MapPinned, CircleAlert } from 'lucide-react';
import type { CompromiseProposal, TripSession } from '@shared/types';
import { DateHeatmapTab } from './DateHeatmapTab';
import { ConstraintsTab } from './ConstraintsTab';
import { ConflictsCompromisesTab } from './ConflictsCompromisesTab';
import { ItineraryTab } from './ItineraryTab';

/**
 * TruthBoard — the right pane.
 *
 * One readiness gauge over four views. The gauge answers "can we book this?"
 * at a glance; the tabs answer "which specific constraint is holding us back"
 * and every evidence chip in every tab jumps back to the Telegram source.
 */

export interface TruthBoardProps {
  session: TripSession;
  onJumpToCitation: (messageId: string) => void;
  onGenerateCompromises: () => void;
  onSendTelegramPoll: (proposal: CompromiseProposal) => void;
  onInjectIntoChat?: (text: string) => void;
  onToast: (message: string) => void;
  isBusy: boolean;
}

type TabId = 'dates' | 'constraints' | 'conflicts' | 'plan';

const TAB_IDS: TabId[] = ['dates', 'constraints', 'conflicts', 'plan'];

/** Honour `#plan`-style hashes so a judge can be linked straight to a view. */
function initialTab(): TabId {
  const hash = window.location.hash.replace('#', '') as TabId;
  return TAB_IDS.includes(hash) ? hash : 'dates';
}

/* -------------------------------------------------------------------------- */
/* Readiness gauge                                                            */
/* -------------------------------------------------------------------------- */

/** Stroke colour ramp: terracotta when stuck, amber when negotiable, sage when done. */
function scoreStroke(score: number): string {
  if (score >= 80) return 'var(--sage)';
  if (score >= 55) return 'var(--amber)';
  return 'var(--terracotta)';
}

/** High-contrast WCAG AA text ramp for numerals inside pills & gauge. */
function scoreInk(score: number): string {
  if (score >= 80) return 'var(--sage-ink)';
  if (score >= 55) return 'var(--amber-ink)';
  return 'var(--terracotta-ink)';
}

function ReadinessGauge({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;
  const stroke = scoreStroke(clamped);
  const ink = scoreInk(clamped);

  return (
    <div className="relative h-[76px] w-[76px] shrink-0 sm:h-[88px] sm:w-[88px]">
      <svg
        viewBox="0 0 80 80"
        className="h-full w-full -rotate-90"
        role="img"
        aria-label={`Consensus readiness ${clamped} percent`}
      >
        <circle cx="40" cy="40" r={radius} fill="none" stroke="var(--paper-line)" strokeWidth="7.5" />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          style={{ transition: 'stroke-dasharray 600ms var(--ease-out-soft)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-[20px] leading-none font-bold tabular sm:text-[22px]" style={{ color: ink }}>
          {clamped}
        </span>
        <span className="mt-0.5 font-mono text-[11px] font-semibold tracking-wider text-ink-faint uppercase">
          ready
        </span>
      </div>
    </div>
  );
}

const BREAKDOWN_KEYS = [
  { key: 'dates', label: 'Dates' },
  { key: 'budget', label: 'Budget' },
  { key: 'destination', label: 'Dest' },
  { key: 'dietary', label: 'Dietary' },
  { key: 'alignment', label: 'Align' },
] as const;

/* -------------------------------------------------------------------------- */

export function TruthBoard({
  session,
  onJumpToCitation,
  onGenerateCompromises,
  onSendTelegramPoll,
  onInjectIntoChat,
  onToast,
  isBusy,
}: TruthBoardProps) {
  const [tab, setTabState] = useState<TabId>(initialTab);

  const setTab = useCallback((next: TabId) => {
    setTabState(next);
    window.history.replaceState(null, '', `#${next}`);
  }, []);
  const { solved, extracted } = session;

  const blockers = solved.conflicts.filter((c) => c.severity === 'blocker').length;
  const warnings = solved.conflicts.length - blockers;

  const tabs: { id: TabId; label: string; shortLabel: string; count: string; icon: typeof CalendarDays; badge?: 'danger' | 'amber' }[] = [
    {
      id: 'dates',
      label: 'Dates',
      shortLabel: 'Dates',
      count: `${solved.topWindows.length}`,
      icon: CalendarDays,
    },
    {
      id: 'constraints',
      label: 'Constraints & Overrides',
      shortLabel: 'Constraints',
      count: `${extracted.participants.length}`,
      icon: Scale,
      badge: extracted.overrides.length > 0 ? 'amber' : undefined,
    },
    {
      id: 'conflicts',
      label: 'Conflicts & Mediator',
      shortLabel: 'Conflicts',
      count: `${blockers + warnings}`,
      icon: Swords,
      badge: blockers > 0 ? 'danger' : undefined,
    },
    {
      id: 'plan',
      label: 'Trip Plan & Audio',
      shortLabel: 'Trip Plan',
      count: `${session.compromises.length}`,
      icon: MapPinned,
    },
  ];

  const active = tabs.find((t) => t.id === tab) ?? tabs[0];

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      {/* ---------------- Readiness header ---------------- */}
      <header className="shrink-0 border-b border-[var(--paper-line)] bg-[var(--paper-raised)] px-3.5 py-3 sm:px-4">
        <div className="flex items-start gap-3 sm:items-center sm:gap-4">
          <ReadinessGauge score={solved.readinessScore} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[18px] leading-tight">Consensus Readiness</h2>
                <p className="mono-meta mt-0.5 truncate">
                  {extracted.tripTitle} · {solved.conflicts.length} open{' '}
                  {solved.conflicts.length === 1 ? 'issue' : 'issues'} · {extracted.engine}
                </p>
              </div>
              {blockers > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('conflicts')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#f5c2a8] bg-[var(--terracotta-wash)] px-2.5 py-1 text-xs font-semibold text-[var(--terracotta-ink)] transition-colors hover:border-[var(--terracotta)] hover:bg-[#fae2d3]"
                >
                  <CircleAlert size={13} aria-hidden="true" />
                  <span className="tabular">
                    {blockers} {blockers === 1 ? 'blocker' : 'blockers'}
                  </span>
                  <span className="hidden sm:inline">· View</span>
                </button>
              )}
            </div>

            {/* Breakdown metrics: clean responsive grid, never clips on 390px */}
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              {BREAKDOWN_KEYS.map(({ key, label }) => {
                const value = Math.round(solved.breakdown[key]);
                const stroke = scoreStroke(value);
                const ink = scoreInk(value);
                return (
                  <div
                    key={key}
                    className="min-w-0 rounded-[var(--radius-sm)] border border-[var(--paper-line)] bg-[var(--paper-sunken)] px-2 py-1.5"
                    title={`${label}: ${value}/100`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="font-mono text-[11px] font-medium text-ink-faint uppercase">
                        {label}
                      </span>
                      <span className="font-mono text-xs font-semibold tabular" style={{ color: ink }}>
                        {value}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--paper-line)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${value}%`,
                          background: stroke,
                          transition: 'width 600ms var(--ease-out-soft)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {solved.summaryBullets.length > 0 && (
          <ul className="mt-2.5 space-y-1 border-t border-dashed border-[var(--paper-line)] pt-2">
            {solved.summaryBullets.slice(0, 3).map((b) => (
              <li key={b} className="flex gap-2 text-[13px] leading-snug text-[var(--ink-soft)]">
                <span aria-hidden="true" className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--teal)]" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}
      </header>

      {/* ---------------- Tab bar ---------------- */}
      <nav
        role="tablist"
        aria-label="Truth Board views"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--paper-line)] bg-[var(--paper-sunken)] px-2.5 py-1.5 sm:px-3"
      >
        {tabs.map(({ id, label, shortLabel, count, icon: Icon, badge }) => {
          const isActive = id === tab;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setTab(id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? 'border-[var(--paper-line-strong)] bg-[var(--paper-raised)] text-[var(--teal)] shadow-[0_1px_2px_rgba(28,25,23,0.06)]'
                  : 'border-transparent text-[var(--ink-soft)] hover:bg-[color-mix(in_srgb,var(--paper-raised)_65%,transparent)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={14} className={isActive ? 'text-[var(--teal)]' : 'text-[var(--ink-faint)]'} />
              <span className="hidden sm:inline">{label}</span>
              <span className="sm:hidden">{shortLabel}</span>
              <span
                className={`rounded-full px-1.5 py-px font-mono text-[11px] font-semibold tabular ${
                  isActive ? 'bg-[var(--teal-wash)] text-[var(--teal)]' : 'bg-[var(--paper-line)] text-[var(--ink-soft)]'
                }`}
              >
                {count}
              </span>
              {badge && (
                <span
                  aria-label={badge === 'danger' ? `${blockers} blockers` : `${extracted.overrides.length} overrides`}
                  className={`h-1.5 w-1.5 rounded-full ${badge === 'danger' ? 'bg-[var(--terracotta)]' : 'bg-[var(--amber)]'}`}
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* ---------------- Panel ---------------- */}
      <div
        role="tabpanel"
        aria-label={active.label}
        className="min-h-0 flex-1 overflow-y-auto bg-[var(--paper)] px-3.5 py-4 sm:px-4"
      >
        {tab === 'dates' && (
          <DateHeatmapTab extracted={extracted} solved={solved} onJumpToCitation={onJumpToCitation} />
        )}
        {tab === 'constraints' && (
          <ConstraintsTab extracted={extracted} solved={solved} onJumpToCitation={onJumpToCitation} />
        )}
        {tab === 'conflicts' && (
          <ConflictsCompromisesTab
            session={session}
            onJumpToCitation={onJumpToCitation}
            onGenerateCompromises={onGenerateCompromises}
            onSendTelegramPoll={onSendTelegramPoll}
            onInjectIntoChat={onInjectIntoChat}
            onToast={onToast}
            isBusy={isBusy}
          />
        )}
        {tab === 'plan' && (
          <ItineraryTab session={session} onJumpToCitation={onJumpToCitation} onToast={onToast} />
        )}
      </div>
    </div>
  );
}
