/* ==========================================================================
 * JioSync — Header
 * ---------------------------------------------------------------------------
 * The editorial masthead: brand mark, session switcher, and the live status
 * row (eval badge, engine pill, Telegram Bot, Re-solve). Warm paper surface
 * with a hairline rule — think dispatch letterhead, not a SaaS navbar.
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

/** JioSync brand mark: Telegram paper-plane nested in a compass motif. */
function BrandMark() {
  return (
    <span
      className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal text-paper"
      aria-hidden="true"
    >
      {/* compass ring + cardinal tick */}
      <span className="absolute inset-0 rounded-full border border-dashed border-paper/40" />
      <Compass size={20} strokeWidth={1.75} className="absolute text-paper/70" />
      <MessageSquare size={13} strokeWidth={2.25} className="relative mt-0.5 ml-3.5 fill-paper text-teal" />
    </span>
  );
}

/** Live eval badge with a hover/focus tooltip over the full suite result. */
function EvalBadge({ evalSummary }: { evalSummary: EvalSummary | null }) {
  const [open, setOpen] = useState(false);
  const ok = evalSummary?.ok ?? false;
  const label = evalSummary
    ? `${evalSummary.passed}/${evalSummary.totalCases} Evals ${ok ? 'Passed' : 'Failed'}`
    : 'Evals …';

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
          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ' +
          (evalSummary === null
            ? 'border-paper-line bg-paper text-ink-faint'
            : ok
              ? 'border-sage/30 bg-sage-wash text-sage hover:bg-sage/15'
              : 'border-terracotta/30 bg-terracotta-wash text-terracotta')
        }
      >
        <span
          className={
            'h-1.5 w-1.5 rounded-full ' +
            (evalSummary === null
              ? 'bg-ink-faint'
              : ok
                ? 'bg-sage'
                : 'bg-terracotta')
          }
        />
        <span className="tabular">{label}</span>
      </button>

      {open && evalSummary && (
        <div
          role="tooltip"
          className="rise-in absolute right-0 top-full z-40 mt-2 w-72 rounded-lg border border-paper-line bg-paper-raised p-3 shadow-lg"
        >
          <p className="font-display text-sm font-semibold text-ink">
            Deterministic solver suite
          </p>
          <dl className="mt-2 space-y-1 text-xs text-ink-soft">
            <div className="flex justify-between">
              <dt>Pass rate</dt>
              <dd className="mono-meta">
                {Math.round(evalSummary.passRate * 100)}% ({evalSummary.passed}/{evalSummary.totalCases})
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>Mean case duration</dt>
              <dd className="mono-meta">{evalSummary.meanDurationMs.toFixed(0)} ms</dd>
            </div>
            <div className="flex justify-between">
              <dt>Slowest case</dt>
              <dd className="mono-meta">
                {evalSummary.slowestCase
                  ? `${evalSummary.slowestCase.id} · ${evalSummary.slowestCase.durationMs.toFixed(0)} ms`
                  : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>Failures</dt>
              <dd className={evalSummary.failed > 0 ? 'mono-meta text-terracotta' : 'mono-meta text-sage'}>
                {evalSummary.failed}
              </dd>
            </div>
          </dl>
          {evalSummary.failures.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-paper-line pt-2">
              {evalSummary.failures.slice(0, 3).map((f) => (
                <li key={f.id} className="mono-meta truncate text-terracotta">
                  ✗ {f.id}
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
    <header className="border-b border-paper-line bg-paper/95 backdrop-blur-sm">
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
        {/* --- Brand ---------------------------------------------------- */}
        <div className="flex items-center gap-3">
          <BrandMark />
          <div className="leading-tight">
            <h1 className="font-display text-lg font-bold tracking-tight text-ink">
              JioSync
            </h1>
            <p className="text-[11px] font-medium text-ink-soft">
              Telegram Trip Consensus Engine
            </p>
          </div>
        </div>

        {/* --- Session switcher ------------------------------------------ */}
        <div className="order-3 flex min-w-0 flex-1 items-center gap-2 md:order-none md:justify-center">
          <div className="relative min-w-0 max-w-md flex-1">
            <label htmlFor="jiosync-session" className="sr-only">
              Active Telegram group session
            </label>
            <select
              id="jiosync-session"
              value={activeSessionId}
              onChange={(e) => onSelectSession(e.target.value)}
              disabled={isBusy}
              className="w-full cursor-pointer appearance-none truncate rounded-md border border-paper-line bg-paper-raised py-1.5 pl-3 pr-8 text-sm font-medium text-ink transition-colors hover:border-paper-line-strong disabled:opacity-60"
            >
              {sessions.length === 0 && <option value="">No sessions yet</option>}
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.readinessScore}% ready
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-faint"
            />
          </div>
          <button
            type="button"
            onClick={onOpenImportModal}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-dashed border-paper-line-strong px-2.5 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:border-teal hover:text-teal"
          >
            <FileUp size={13} />
            <span className="hidden sm:inline">+ Import Telegram JSON</span>
            <span className="sm:hidden">Import</span>
          </button>
        </div>

        {/* --- Status row -------------------------------------------------- */}
        <div className="ml-auto flex items-center gap-2">
          <EvalBadge evalSummary={evalSummary} />

          <span
            title={
              isGemini
                ? `Live Gemini extraction — ${modelUsed}`
                : 'No Gemini key configured — deterministic local engine'
            }
            className={
              'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold sm:inline-flex ' +
              (isGemini
                ? 'border-teal/25 bg-teal-wash text-teal'
                : 'border-amber/25 bg-amber-wash text-amber')
            }
          >
            <span
              className={
                'h-1.5 w-1.5 rounded-full ' + (isGemini ? 'bg-teal-bright' : 'bg-amber')
              }
              aria-hidden="true"
            />
            {isGemini ? `Gemini 4 Live` : 'Local Engine'}
            {isGemini && modelUsed && (
              <span className="mono-meta font-normal">{modelUsed}</span>
            )}
          </span>

          <button
            type="button"
            onClick={onOpenBotModal}
            className={
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ' +
              (telegramConfigured
                ? 'border-teal bg-teal text-paper hover:bg-teal-bright'
                : 'border-paper-line bg-paper-raised text-ink-soft hover:border-teal hover:text-teal')
            }
          >
            <Bot size={14} />
            Telegram Bot
          </button>

          <button
            type="button"
            onClick={onReanalyze}
            disabled={isBusy}
            title="Re-run extraction + solver over the chat"
            aria-label="Re-solve session"
            className="inline-flex items-center justify-center rounded-md border border-paper-line bg-paper-raised p-2 text-ink-soft transition-colors hover:border-teal hover:text-teal disabled:opacity-50"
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