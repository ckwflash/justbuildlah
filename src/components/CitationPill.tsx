import { Quote } from 'lucide-react';
import type { Citation } from '@shared/types';

/** Formats a message ID as a scannable provenance anchor (e.g. "#pen-005"). */
export function formatMessageTag(messageId: string): string {
  const trimmed = messageId.trim();
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

/**
 * Strips decorative leading emoji glyphs (such as ballot box / sparkle icons)
 * that can render as broken tofu boxes in web fonts.
 */
export function cleanLeadingSymbols(text: string): string {
  return text.replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\s]+/u, '').trim();
}

export interface CitationPillProps {
  citation: Citation;
  onJump: (messageId: string) => void;
  tone?: 'teal' | 'amber' | 'terracotta';
  showSender?: boolean;
  compact?: boolean;
}

const TONE_CLASSES: Record<NonNullable<CitationPillProps['tone']>, string> = {
  teal: 'border-[#c3dcd8] bg-[var(--teal-wash)] text-[var(--teal)] hover:border-[var(--teal)] hover:bg-[var(--teal)] hover:text-[var(--paper)]',
  amber:
    'border-[#edd19c] bg-[var(--amber-wash)] text-[var(--amber-ink)] hover:border-[var(--amber-ink)] hover:bg-[var(--amber-ink)] hover:text-[var(--paper)]',
  terracotta:
    'border-[#f5c2a8] bg-[var(--terracotta-wash)] text-[var(--terracotta-ink)] hover:border-[var(--terracotta)] hover:bg-[var(--terracotta)] hover:text-[var(--paper)]',
};

/**
 * Unified clickable provenance chip used across every Truth Board tab.
 * Always displays the clickable `#msg-id` anchor + verbatim quote so a judge
 * can visually match the claim on the board to the source message in Telegram.
 */
export function CitationPill({
  citation,
  onJump,
  tone = 'teal',
  showSender = false,
  compact = false,
}: CitationPillProps) {
  const tag = formatMessageTag(citation.messageId);
  const firstName = citation.sender.split(' ')[0];
  const quoteText = citation.quote.trim();

  return (
    <button
      type="button"
      onClick={() => onJump(citation.messageId)}
      className={`citation-chip group max-w-full border ${TONE_CLASSES[tone]}`}
      title={`${tag} · "${quoteText}" (${citation.sender})\nClick to highlight in the Telegram chat`}
    >
      <span className="shrink-0 font-semibold">{tag}</span>
      {quoteText && (
        <>
          <Quote size={10} className="shrink-0 opacity-75" aria-hidden="true" />
          <span className={`${compact ? 'max-w-[16ch]' : 'max-w-[24ch]'} truncate`}>
            “{quoteText}”
          </span>
        </>
      )}
      {showSender && firstName && (
        <span className="shrink-0 opacity-80">· {firstName}</span>
      )}
    </button>
  );
}
