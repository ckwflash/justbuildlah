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
          className: 'border-jade/30 bg-jade/10 text-jade',
          dot: 'bg-jade',
        }
      : {
          label: 'Demo Showcase Mode · Add GEMINI_API_KEY',
          className: 'border-turmeric/40 bg-turmeric/10 text-turmeric',
          dot: 'bg-turmeric',
        }
    : {
        label: 'Checking the kitchen…',
        className: 'border-linen bg-parchment text-ink-soft',
        dot: 'bg-ink-soft/50',
      };

  return (
    <header className="no-print sticky top-0 z-40 border-b border-linen bg-parchment/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 sm:px-6">
        {/* Masthead */}
        <button
          type="button"
          onClick={onBackToStudio}
          className="group flex items-center gap-3 text-left"
        >
          <span
            aria-hidden
            className="font-display flex h-10 w-10 items-center justify-center rounded-md bg-terracotta text-xl font-semibold text-[#FFFDF9] shadow-sm transition-transform group-hover:-rotate-3"
          >
            估
          </span>
          <span>
            <span className="font-display block text-xl font-semibold leading-tight text-ink">
              Agak-Agak
            </span>
            <span className="block text-[11px] uppercase tracking-[0.18em] text-ink-soft">
              Family Recipe Preserver
            </span>
          </span>
        </button>

        {/* Gemini status pill */}
        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[11px] ${statusPill.className}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dot}`} />
          {statusPill.label}
        </span>

        {/* Recipe nav chrome */}
        {viewingRecipe && (
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onBackToStudio}
              className="inline-flex items-center gap-1.5 rounded-full border border-linen bg-card px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-ink-soft/40 hover:bg-parchment"
            >
              <ArrowLeft size={15} aria-hidden />
              Back to Kitchen Studio
            </button>
            <button
              type="button"
              onClick={() => void copyShareLink()}
              className="inline-flex items-center gap-1.5 rounded-full border border-linen bg-card px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-jade/40 hover:bg-jade/5"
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
              className="inline-flex items-center gap-1.5 rounded-full border border-linen bg-card px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-terracotta/40 hover:bg-terracotta/5"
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