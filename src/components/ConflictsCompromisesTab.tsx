import { useState } from 'react';
import {
  CircleExclamationPoint,
  Sparkles,
  Vote,
  Copy,
  ExternalLink,
  Send,
  LoaderCircle,
  CircleDollarSign,
  MapPin,
  CalendarRange,
} from 'lucide-react';
import type { Citation, CompromiseProposal, ConflictItem, TripSession } from '@shared/types';

/**
 * ConflictsCompromisesTab — where JioSync stops reporting problems and starts
 * negotiating them.
 *
 * Top half: the deterministic conflict register (blockers vs warnings).
 * Bottom half: the proactive mediator — Gemini 4 drafts grounded compromises
 * and turns each one into a native Telegram poll or a Singlish nudge.
 */

export interface ConflictsCompromisesTabProps {
  session: TripSession;
  onJumpToCitation: (messageId: string) => void;
  onGenerateCompromises: () => void;
  onSendTelegramPoll: (proposal: CompromiseProposal) => void;
  /** Push a ready message into the left-hand Telegram stream. */
  onInjectIntoChat?: (text: string) => void;
  onToast: (message: string) => void;
  isBusy: boolean;
}

const KIND_LABEL: Record<ConflictItem['kind'], string> = {
  DATE_CLASH: 'date clash',
  BUDGET_EXCEEDED: 'budget exceeded',
  DIETARY_GAP: 'dietary gap',
  PACE_MISMATCH: 'pace mismatch',
  SPLIT_DESTINATION: 'split destination',
};

function money(n: number): string {
  return `S$${Math.round(n).toLocaleString('en-SG')}`;
}

function CitationPill({ citation, onJump }: { citation: Citation; onJump: (id: string) => void }) {
  return (
    <button
      type="button"
      className="citation-chip max-w-full"
      onClick={() => onJump(citation.messageId)}
      title={`"${citation.quote}" — ${citation.sender}\nClick to highlight in the chat`}
    >
      <span className="max-w-[26ch] truncate">"{citation.quote}"</span>
      <span className="opacity-60">· {citation.sender.split(' ')[0]}</span>
    </button>
  );
}

function ConflictCard({
  conflict,
  onJump,
}: {
  conflict: ConflictItem;
  onJump: (id: string) => void;
}) {
  const blocker = conflict.severity === 'blocker';
  return (
    <article
      className="rise-in rounded-[var(--radius-lg)] border border-[var(--paper-line)] bg-[var(--paper-raised)] px-3 py-2.5"
      style={{ borderLeft: `3px solid ${blocker ? 'var(--terracotta)' : 'var(--amber)'}` }}
    >
      <header className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
            blocker
              ? 'bg-[var(--terracotta-wash)] text-[var(--terracotta)]'
              : 'bg-[var(--amber-wash)] text-[var(--amber)]'
          }`}
        >
          <CircleExclamationPoint size={11} />
          {conflict.severity}
        </span>
        <span className="mono-meta uppercase">{KIND_LABEL[conflict.kind]}</span>
        <h4 className="text-[14px] text-[var(--ink)]">{conflict.title}</h4>
      </header>

      <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-soft)]">{conflict.summary}</p>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {conflict.affectedParticipants.map((name) => (
          <span
            key={`${conflict.id}-${name}`}
            className="rounded-[var(--radius-sm)] bg-[var(--paper-sunken)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-soft)]"
          >
            {name}
          </span>
        ))}
        {conflict.citations.map((c) => (
          <CitationPill key={`${conflict.id}-${c.messageId}-${c.quote}`} citation={c} onJump={onJump} />
        ))}
      </div>
    </article>
  );
}

function CompromiseCard({
  proposal,
  index,
  onSendTelegramPoll,
  onInjectIntoChat,
  onToast,
  isBusy,
}: {
  proposal: CompromiseProposal;
  index: number;
  onSendTelegramPoll: (proposal: CompromiseProposal) => void;
  onInjectIntoChat?: (text: string) => void;
  onToast: (message: string) => void;
  isBusy: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function copyNudge() {
    try {
      await navigator.clipboard.writeText(proposal.singlishNudgeDraft);
      setCopied(true);
      onToast('Singlish nudge copied — paste it into the group');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onToast('Clipboard blocked — select the nudge text manually');
    }
  }

  return (
    <article
      className="rise-in overflow-hidden rounded-[var(--radius-lg)] border border-[var(--paper-line)] bg-[var(--paper-raised)]"
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--paper-line)] bg-[var(--teal-wash)] px-3 py-2.5">
        <div>
          <h4 className="text-[14px] text-[var(--teal)]">{proposal.title}</h4>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[12px] text-[var(--ink)]">
            <span className="inline-flex items-center gap-1">
              <MapPin size={11} className="text-[var(--teal)]" />
              {proposal.destination}
            </span>
            <span className="inline-flex items-center gap-1">
              <CalendarRange size={11} className="text-[var(--teal)]" />
              {proposal.dates}
            </span>
            <span className="inline-flex items-center gap-1">
              <CircleDollarSign size={11} className="text-[var(--teal)]" />
              {money(proposal.estCostSgd)}/person
            </span>
          </div>
        </div>
        {proposal.solvesConflicts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="mono-meta uppercase">resolves</span>
            {proposal.solvesConflicts.map((id) => (
              <span
                key={`${proposal.id}-${id}`}
                className="rounded-[var(--radius-sm)] bg-[var(--sage-wash)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--sage)]"
              >
                {id}
              </span>
            ))}
          </div>
        )}
      </header>

      <div className="space-y-2 px-3 py-2.5">
        <p className="text-[13px] leading-relaxed text-[var(--ink)]">{proposal.rationale}</p>
        <p className="rounded-[var(--radius-md)] bg-[var(--paper-sunken)] px-2.5 py-1.5 text-[12px] leading-relaxed text-[var(--ink-soft)]">
          <span className="mono-meta uppercase">tradeoffs · </span>
          {proposal.tradeoffs}
        </p>

        {/* Ready-to-send drafts */}
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--paper-line-strong)] bg-[var(--paper-sunken)] px-2.5 py-2">
          <div className="mono-meta uppercase">ready-to-send</div>
          <p className="mt-1 text-[12px] text-[var(--ink)]">
            <span className="mono-meta">poll · </span>
            {proposal.telegramPollDraft}
          </p>
          {proposal.telegramPollOptions.length > 0 && (
            <p className="mt-0.5 flex flex-wrap gap-1">
              {proposal.telegramPollOptions.map((o) => (
                <span
                  key={`${proposal.id}-${o}`}
                  className="rounded-[var(--radius-sm)] bg-[var(--paper-raised)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-soft)]"
                >
                  {o}
                </span>
              ))}
            </p>
          )}
          <p className="mt-1.5 text-[12px] leading-relaxed whitespace-pre-wrap text-[var(--ink)]">
            <span className="mono-meta">nudge · </span>
            {proposal.singlishNudgeDraft}
          </p>
        </div>

        {/* Grounding sources */}
        {proposal.sources.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mono-meta uppercase">grounded via google search</span>
            {proposal.sources.map((s) => (
              <a
                key={s.url}
                href={s.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex max-w-[30ch] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--paper-line)] bg-[var(--paper-sunken)] px-1.5 py-0.5 text-[11px] text-[var(--teal)] transition-colors hover:border-[var(--teal)]"
              >
                <ExternalLink size={10} />
                <span className="truncate">{s.title}</span>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* One-click Telegram actions */}
      <footer className="flex flex-wrap items-center gap-2 border-t border-[var(--paper-line)] px-3 py-2.5">
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onSendTelegramPoll(proposal)}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--teal)] px-3 py-1.5 text-[12px] font-semibold text-[var(--paper)] transition-colors hover:bg-[var(--teal-bright)] disabled:cursor-not-allowed disabled:opacity-55"
        >
          <Vote size={13} />
          Launch Telegram Poll
        </button>
        <button
          type="button"
          onClick={copyNudge}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--paper-line-strong)] bg-[var(--paper-raised)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--teal)] hover:text-[var(--teal)]"
        >
          <Copy size={13} />
          {copied ? 'Copied!' : 'Copy Singlish Nudge'}
        </button>
        {onInjectIntoChat && (
          <button
            type="button"
            onClick={() => {
              onInjectIntoChat(proposal.singlishNudgeDraft);
              onToast('Nudge posted into the Telegram stream');
            }}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-transparent px-2 py-1.5 text-[12px] font-medium text-[var(--teal)] underline-offset-2 transition-colors hover:underline"
          >
            <Send size={12} />
            Post to chat
          </button>
        )}
      </footer>
    </article>
  );
}

export function ConflictsCompromisesTab({
  session,
  onJumpToCitation,
  onGenerateCompromises,
  onSendTelegramPoll,
  onInjectIntoChat,
  onToast,
  isBusy,
}: ConflictsCompromisesTabProps) {
  const conflicts = session.solved.conflicts;
  const blockers = conflicts.filter((c) => c.severity === 'blocker');
  const warnings = conflicts.filter((c) => c.severity === 'warning');
  const compromises = session.compromises;

  return (
    <div className="space-y-6">
      {/* ---------------------------------------------------------------- */}
      {/* Conflict register                                                */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px]">Active Conflicts</h3>
          <div className="flex items-center gap-2">
            <span className="rounded-[var(--radius-sm)] bg-[var(--terracotta-wash)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--terracotta)]">
              {blockers.length} blockers
            </span>
            <span className="rounded-[var(--radius-sm)] bg-[var(--amber-wash)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--amber)]">
              {warnings.length} warnings
            </span>
          </div>
        </div>

        {conflicts.length === 0 ? (
          <p
            className="card px-4 py-4 text-[13px] text-[var(--sage)]"
            style={{ borderLeft: '3px solid var(--sage)' }}
          >
            No conflicts detected — the group already agrees on dates, budget and destination.
          </p>
        ) : (
          <div className="space-y-2">
            {blockers.map((c) => (
              <ConflictCard key={c.id} conflict={c} onJump={onJumpToCitation} />
            ))}
            {warnings.map((c) => (
              <ConflictCard key={c.id} conflict={c} onJump={onJumpToCitation} />
            ))}
          </div>
        )}
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Proactive mediator                                               */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15px]">Proactive Mediator</h3>
          <span className="mono-meta uppercase">gemini 4 + google search grounding</span>
        </div>

        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <h4 className="text-[14px]">Draft grounded compromises for the group</h4>
              <p className="mt-0.5 max-w-[52ch] text-[12px] leading-relaxed text-[var(--ink-soft)]">
                Reads the conflict register and the destination economics, then drafts a concrete plan with
                cost per person, tradeoffs per participant, a Telegram poll and a Singlish nudge.
              </p>
            </div>
            <button
              type="button"
              onClick={onGenerateCompromises}
              disabled={isBusy}
              className="inline-flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--terracotta)] px-3.5 py-2 text-[13px] font-semibold text-[var(--paper)] shadow-[0_6px_18px_-10px_rgba(194,65,12,0.9)] transition-colors hover:bg-[#9a3412] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />}
              Generate Grounded Compromises (Gemini 4 + Search)
            </button>
          </div>

          <div className="space-y-2 border-t border-[var(--paper-line)] bg-[var(--paper-sunken)] px-3 py-3">
            {compromises.length === 0 ? (
              <p className="px-1 py-3 text-center text-[13px] text-[var(--ink-soft)]">
                No compromises drafted yet — press the button above and JioSync will negotiate on the
                group's behalf.
              </p>
            ) : (
              compromises.map((proposal, i) => (
                <CompromiseCard
                  key={proposal.id}
                  proposal={proposal}
                  index={i}
                  onSendTelegramPoll={onSendTelegramPoll}
                  onInjectIntoChat={onInjectIntoChat}
                  onToast={onToast}
                  isBusy={isBusy}
                />
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}