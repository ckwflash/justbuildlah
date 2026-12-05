/* ==========================================================================
 * JioSync — Header
 * ---------------------------------------------------------------------------
 * Editorial travel-dispatch masthead: brand mark, session switcher, and live
 * status controls (eval badge, engine pill, Telegram Bot, Re-solve).
 * ========================================================================== */

import { useState } from 'react';
import {
  Bot,
  ChevronDown,
  Compass,
  FileUp,
  Loader2,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import type { EvalSummary } from '@shared/types';
import type { SessionSummary } from '../lib/api';

export interface HeaderProps {
  sessions: SessionSummary[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  engine: 'gemini' | 'local-fallback';
  modelUsed: string;
  evalSummary: EvalSummary | null;
  telegramConfigured: boolean;
  onOpenBotModal: () => void;
  onOpenImportModal: () => void;
  onReanalyze: () => void;
  isBusy: boolean;
}

/** JioSync brand mark: dispatch compass with tucked chat indicator. */
function BrandMark() {
  return (
    <span
      className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal text-paper sm:h-10 sm:w-10"
      aria-hidden="true"
    >
      <span className="absolute inset-0.5 rounded-full border border-dashed border-paper/35" />
      <Compass size={19} strokeWidth={1.8} className="text-paper" />
      <span className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-paper text-teal ring-1 ring-teal/20">
        <MessageSquare size={9} strokeWidth={2.5} className="fill-teal/15 text-teal" />
      </span>
    </span>
  );
}

/** Live eval badge with a hover/focus tooltip over the full suite result. */
function EvalBadge({ evalSummary }: { evalSummary: EvalSummary | null }) {
  const [open, setOpen] = useState(false);
  const ok = evalSummary?.ok ?? false;
  const fullLabel = evalSummary
    ? `${evalSummary.passed}/${evalSummary.totalCases} Evals ${ok ? 'Passed' : 'Failed'}`
    : 'Evals…';
  const shortLabel = evalSummary
    ? `${evalSummary.passed}/${evalSummary.totalCases} Evals`
    : 'Evals…';

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label="Solver verification suite results"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className={
          'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors ' +
          (evalSummary === null
            ? 'border-paper-line bg-paper text-ink-faint'
            : ok
              ? 'border-[#b9dec2] bg-sage-wash text-sage-ink hover:bg-[#dff0e3]'
              : 'border-[#f5c2a8] bg-terracotta-wash text-terracotta-ink')
        }
      >
        <span
          className={
            'h-1.5 w-1.5 shrink-0 rounded-full ' +
            (evalSummary === null
              ? 'bg-ink-faint'
              : ok
                ? 'bg-sage'
                : 'bg-terracotta')
          }
          aria-hidden="true"
        />
        <span className="tabular hidden sm:inline">{fullLabel}</span>
        <span className="tabular sm:hidden">{shortLabel}</span>
      </button>

      {open && evalSummary && (
        <div
          role="tooltip"
          className="rise-in absolute right-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-[var(--radius-md)] border border-paper-line-strong bg-paper-raised p-3.5 shadow-[0_12px_28px_-14px_rgba(28,25,23,0.35)]"
        >
          <p className="font-display text-sm font-semibold text-ink">
            Deterministic solver suite
          </p>
          <dl className="mt-2 space-y-1.5 text-xs text-ink-soft">
            <div className="flex justify-between gap-2">
              <dt>Pass rate</dt>
              <dd className="mono-meta text-ink">
                {Math.round(evalSummary.passRate * 100)}% ({evalSummary.passed}/{evalSummary.totalCases})
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Mean case duration</dt>
              <dd className="mono-meta text-ink">{evalSummary.meanDurationMs.toFixed(0)} ms</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Slowest case</dt>
              <dd className="mono-meta truncate text-ink">
                {evalSummary.slowestCase
                  ? `${evalSummary.slowestCase.id} · ${evalSummary.slowestCase.durationMs.toFixed(0)} ms`
                  : 'N/A'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Failures</dt>
              <dd className={evalSummary.failed > 0 ? 'mono-meta text-terracotta-ink' : 'mono-meta text-sage-ink'}>
                {evalSummary.failed}
              </dd>
            </div>
          </dl>
          {evalSummary.failures.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-paper-line pt-2">
              {evalSummary.failures.slice(0, 3).map((f) => (
                <li key={f.id} className="mono-meta truncate text-terracotta-ink">
                  Failed: {f.id}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function Header({
  sessions,
  activeSessionId,
  onSelectSession,
  engine,
  modelUsed,
  evalSummary,
  telegramConfigured,
  onOpenBotModal,
  onOpenImportModal,
  onReanalyze,
  isBusy,
}: HeaderProps) {
  const isGemini = engine === 'gemini';

  return (
    <header className="shrink-0 border-b border-paper-line bg-paper">
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-5 lg:gap-x-4">
        {/* --- Brand ---------------------------------------------------- */}
        <div className="flex shrink-0 items-center gap-2.5">
          <BrandMark />
          <div className="leading-tight">
            <h1 className="font-display text-[20px] leading-none font-bold tracking-[-0.02em] text-ink">
              JioSync
            </h1>
            <p className="mt-0.5 hidden text-xs font-medium text-ink-soft sm:block">
              Telegram Trip Consensus Engine
            </p>
          </div>
        </div>

        {/* --- Session switcher (own full row on mobile, centered on md+) */}
        <div className="order-3 flex w-full basis-full min-w-0 items-center gap-2 md:order-none md:w-auto md:basis-auto md:flex-1 md:justify-center">
          <div className="relative min-w-0 max-w-md flex-1">
            <label htmlFor="jiosync-session" className="sr-only">
              Active Telegram group session
            </label>
            <select
              id="jiosync-session"
              value={activeSessionId}
              onChange={(e) => onSelectSession(e.target.value)}
              disabled={isBusy}
              className="h-9 w-full cursor-pointer appearance-none truncate rounded-[var(--radius-md)] border border-paper-line-strong bg-paper-raised pl-3 pr-8 text-[13.5px] font-medium text-ink transition-colors hover:border-teal disabled:opacity-60"
            >
              {sessions.length === 0 && <option value="">No sessions yet</option>}
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {Math.round(s.readinessScore)}% ready
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-soft"
            />
          </div>
          <button
            type="button"
            onClick={onOpenImportModal}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border border-dashed border-paper-line-strong bg-paper-raised px-2.5 text-xs font-semibold text-ink-soft transition-colors hover:border-teal hover:bg-teal-wash/40 hover:text-teal"
          >
            <FileUp size={14} />
            <span className="hidden lg:inline">Import Telegram JSON</span>
            <span className="lg:hidden">Import</span>
          </button>
        </div>

        {/* --- Status row ----------------------------------------------- */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <EvalBadge evalSummary={evalSummary} />

          <span
            title={
              isGemini
                ? `Live Gemini extraction (${modelUsed})`
                : 'No Gemini key configured: running deterministic local engine'
            }
            className={
              'hidden h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold xl:inline-flex ' +
              (isGemini
                ? 'border-[#b9d9d4] bg-teal-wash text-teal'
                : 'border-[#edd19c] bg-amber-wash text-amber-ink')
            }
          >
            <span
              className={
                'h-1.5 w-1.5 rounded-full ' + (isGemini ? 'bg-teal-bright' : 'bg-amber')
              }
              aria-hidden="true"
            />
            {isGemini ? 'Gemini 4 Live' : 'Local Engine'}
            {isGemini && modelUsed && (
              <span className="mono-meta font-normal text-teal">{modelUsed}</span>
            )}
          </span>

          <button
            type="button"
            onClick={onOpenBotModal}
            className={
              'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border px-2.5 text-xs font-semibold transition-colors ' +
              (telegramConfigured
                ? 'border-teal bg-teal text-paper hover:bg-teal-bright'
                : 'border-paper-line-strong bg-paper-raised text-ink hover:border-teal hover:text-teal')
            }
          >
            <Bot size={14} />
            <span className="hidden sm:inline">Telegram Bot</span>
            <span className="sm:hidden">Bot</span>
          </button>

          <button
            type="button"
            onClick={onReanalyze}
            disabled={isBusy}
            title="Re-run extraction and solver over the chat"
            aria-label="Re-solve session"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-paper-line-strong bg-paper-raised text-ink-soft transition-colors hover:border-teal hover:text-teal disabled:opacity-50"
          >
            {isBusy ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
