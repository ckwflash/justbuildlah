import { useCallback, useState } from 'react';
import { ArrowLeft, Check, Link2, Printer } from 'lucide-react';
import type { HealthResponse } from '../../shared/types';

interface HeaderProps {
  health: HealthResponse | null;
  viewingRecipe: boolean;
  onBackToStudio: () => void;
}

export default function Header({
  health,
  viewingRecipe,
  onBackToStudio,
}: HeaderProps) {
  const [copied, setCopied] = useState(false);

  const copyShareLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      window.prompt('Copy this share link:', window.location.href);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  }, []);

  const statusPill: { label: string; className: string; dot: string } = health
    ? health.hasGeminiApiKey
      ? {
          label: `Gemini 4 Live · ${health.configuredModel}`,
          className: 'border-[#BBD4C9] bg-[#EBF4F0] text-[#245646]',
          dot: 'bg-[#245646]',
        }
      : {
          label: 'Demo Showcase Mode · Add GEMINI_API_KEY',
          className: 'border-[#E4CCA0] bg-[#FBF4E6] text-[#854F0B]',
          dot: 'bg-[#854F0B]',
        }
    : {
        label: 'Checking the kitchen…',
        className: 'border-linen bg-parchment text-ink-soft',
        dot: 'bg-ink-soft/50',
      };

  return (
    <header className="no-print sticky top-0 z-40 border-b border-linen bg-parchment/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl min-w-0 flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 sm:px-6">
        {/* Masthead */}
        <button
          type="button"
          onClick={onBackToStudio}
          className="group flex min-w-0 items-center gap-3 text-left"
        >
          <span
            aria-hidden
            className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#A83E1D] text-xl font-semibold text-[#FFFDF9] shadow-sm transition-transform group-hover:-rotate-3"
          >
            估
          </span>
          <span className="min-w-0">
            <span className="font-display block truncate text-xl font-semibold leading-tight text-ink">
              Agak-Agak
            </span>
            <span className="block truncate text-xs uppercase tracking-[0.18em] text-ink-soft">
              Family Recipe Preserver
            </span>
          </span>
        </button>

        {/* Gemini status pill */}
        <span
          className={`inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border px-3 py-2 font-mono text-xs ${statusPill.className}`}
        >
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusPill.dot}`} />
          <span className="truncate">{statusPill.label}</span>
        </span>

        {/* Recipe nav chrome */}
        {viewingRecipe && (
          <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBackToStudio}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-linen bg-card px-3.5 py-2 text-sm text-ink transition-colors hover:border-ink-soft/40 hover:bg-parchment"
            >
              <ArrowLeft size={15} aria-hidden />
              Back to Kitchen Studio
            </button>
            <button
              type="button"
              onClick={() => void copyShareLink()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-linen bg-card px-3.5 py-2 text-sm text-ink transition-colors hover:border-jade/40 hover:bg-jade/5"
            >
              {copied ? (
                <Check size={15} className="text-jade" aria-hidden />
              ) : (
                <Link2 size={15} aria-hidden />
              )}
              {copied ? 'Link copied!' : 'Copy Share Link'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-linen bg-card px-3.5 py-2 text-sm text-ink transition-colors hover:border-terracotta/40 hover:bg-terracotta/5"
            >
              <Printer size={15} aria-hidden />
              Print Heirloom Card
            </button>
          </div>
        )}
      </div>
    </header>
  );
}