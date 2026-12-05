import { useCallback, useState } from 'react';
import { CalendarDays, Scale, Swords, MapPinned } from 'lucide-react';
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

/** Colour ramp: terracotta when stuck, amber when negotiable, sage when done. */
function scoreTone(score: number): string {
  if (score >= 80) return 'var(--sage)';
  if (score >= 55) return 'var(--amber)';
  return 'var(--terracotta)';
}

function ReadinessGauge({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;
  const tone = scoreTone(clamped);

  return (
    <div className="relative h-[92px] w-[92px] shrink-0">
      <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" role="img" aria-label={`Consensus readiness ${clamped} percent`}>
        <circle cx="40" cy="40" r={radius} fill="none" stroke="var(--paper-line)" strokeWidth="8" />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke={tone}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          style={{ transition: 'stroke-dasharray 600ms var(--ease-out-soft)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-[22px] leading-none font-semibold tabular" style={{ color: tone }}>
          {clamped}
        </span>
        <span className="mono-meta uppercase">ready</span>
      </div>
    </div>
  );
}

const BREAKDOWN_KEYS = [
  { key: 'dates', label: 'Dates' },
  { key: 'budget', label: 'Budget' },
  { key: 'destination', label: 'Dest' },
  { key: 'dietary', label: 'Dietary' },
  { key: 'alignment', label: 'Alignment' },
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

  const tabs: { id: TabId; label: string; count: string; icon: typeof CalendarDays; badge?: 'danger' | 'amber' }[] = [
    {
      id: 'dates',
      label: 'Dates',
      count: `${solved.topWindows.length}`,
      icon: CalendarDays,
    },
    {
      id: 'constraints',
      label: 'Constraints & Overrides',
      count: `${extracted.participants.length}`,
      icon: Scale,
      badge: extracted.overrides.length > 0 ? 'amber' : undefined,
    },
    {
      id: 'conflicts',
      label: 'Conflicts & Mediator',
      count: `${blockers + warnings}`,
      icon: Swords,
      badge: blockers > 0 ? 'danger' : undefined,
    },
    {
      id: 'plan',
      label: 'Trip Plan & Audio',
      count: `${session.compromises.length}`,
      icon: MapPinned,
    },
  ];

  const active = tabs.find((t) => t.id === tab) ?? tabs[0];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* ---------------- Readiness header ---------------- */}
      <header className="border-b border-[var(--paper-line)] bg-[var(--paper-raised)] px-4 py-3">
        <div className="flex items-center gap-4">
          <ReadinessGauge score={solved.readinessScore} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] leading-tight">Consensus Readiness</h2>
            <p className="mono-meta mt-0.5 truncate">
              {extracted.tripTitle} · {solved.conflicts.length} open issues · engine {extracted.engine}
            </p>

            {/* Breakdown pills */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {BREAKDOWN_KEYS.map(({ key, label }) => {
                const value = Math.round(solved.breakdown[key]);
                const tone = scoreTone(value);
                return (
                  <div
                    key={key}
                    className="min-w-[92px] flex-1 rounded-[var(--radius-sm)] border border-[var(--paper-line)] bg-[var(--paper-sunken)] px-2 py-1"
                    title={`${label}: ${value}/100`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="mono-meta uppercase">{label}</span>
                      <span className="font-mono text-[11px] font-semibold tabular" style={{ color: tone }}>
                        {value}
                      </span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--paper-line)]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${value}%`, background: tone, transition: 'width 600ms var(--ease-out-soft)' }}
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
              <li key={b} className="flex gap-2 text-[12.5px] leading-snug text-[var(--ink-soft)]">
                <span aria-hidden className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--teal)]" />
                {b}
              </li>
            ))}
          </ul>
        )}
      </header>

      {/* ---------------- Tab bar ---------------- */}
      <nav
        role="tablist"
        aria-label="Truth Board views"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--paper-line)] bg-[var(--paper-sunken)] px-2 py-1.5"
      >
        {tabs.map(({ id, label, count, icon: Icon, badge }) => {
          const isActive = id === tab;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setTab(id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] px-2.5 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-[var(--paper-raised)] text-[var(--teal)] shadow-[0_1px_0_var(--paper-line)]'
                  : 'text-[var(--ink-soft)] hover:bg-[color-mix(in_srgb,var(--paper-raised)_60%,transparent)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={13} className={isActive ? 'text-[var(--teal)]' : 'text-[var(--ink-faint)]'} />
              {label}
              <span
                className={`rounded-full px-1.5 py-px font-mono text-[10px] tabular ${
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
        className="min-h-0 flex-1 overflow-y-auto bg-[var(--paper)] px-4 py-4"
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