/**
 * CookAlongModal — full-screen, hands-free kitchen mode.
 *
 * Designed to be read from 2 feet away with flour-covered hands: warm cream
 * backdrop, crisp high-contrast ink, oversized countdown timer, sensory cue
 * cards that translate "until fragrant" into something you can see/hear,
 * and the DialectAudioPlayer for original voice + multilingual Gemini Audio.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { ChevronLeft, ChevronRight, Eye, Flame, Headphones, Wind, X } from 'lucide-react';
import type { RecipeCard, RecipeStep } from '../../shared/types';
import { formatTimestamp } from '../utils/videoMedia';
import { DialectAudioPlayer } from './DialectAudioPlayer';

export interface CookAlongModalProps {
  recipe: RecipeCard;
  initialStepIndex?: number;
  onClose: () => void;
}

const HEAT_STYLES: Readonly<Record<RecipeStep['heatLevel'], { label: string; className: string }>> = {
  low: { label: 'Low heat', className: 'bg-[#2E5E4E]/12 text-[#2E5E4E]' },
  'medium-low': { label: 'Medium-low', className: 'bg-[#C98A2C]/15 text-[#8a6117]' },
  medium: { label: 'Medium heat', className: 'bg-[#C98A2C]/20 text-[#8a6117]' },
  'medium-high': { label: 'Medium-high', className: 'bg-[#B84A27]/12 text-[#B84A27]' },
  high: { label: 'High heat', className: 'bg-[#B84A27]/18 text-[#B84A27]' },
  off: { label: 'Heat off', className: 'bg-[#6B5B4E]/12 text-[#6B5B4E]' },
};

/** Gentle 3-note rising chime (A5 → C#6 → E6) via Web Audio API — no mp3. */
function playCompletionChime(): void {
  try {
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const notes = [880, 1108.73, 1318.51];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = ctx.currentTime + i * 0.22;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.75);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 2000);
  } catch {
    // Audio blocked (autoplay policy etc.) — the "Step Ready!" flash still shows.
  }
}

export function CookAlongModal({ recipe, initialStepIndex = 0, onClose }: CookAlongModalProps): JSX.Element {
  const totalSteps = recipe.steps.length;
  const clampedInitial = totalSteps > 0 ? Math.min(Math.max(0, initialStepIndex), totalSteps - 1) : 0;
  const [stepIndex, setStepIndex] = useState(clampedInitial);
  const step = recipe.steps[stepIndex];

  /* ------------------------- countdown timer ------------------------- */
  const [remainingSec, setRemainingSec] = useState(step ? step.durationSec : 0);
  const [running, setRunning] = useState(false);
  const [stepReady, setStepReady] = useState(false);
  const readyTimerRef = useRef<number | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);

  // Lock background page scroll while modal is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Re-arm the timer and reset scroll whenever the step changes.
  useEffect(() => {
    setRemainingSec(step ? step.durationSec : 0);
    setRunning(false);
    setStepReady(false);
    if (readyTimerRef.current !== null) window.clearTimeout(readyTimerRef.current);
    if (modalRef.current) modalRef.current.scrollTop = 0;
  }, [stepIndex, step]);

  useEffect(() => {
    if (!running) return;
    if (remainingSec <= 0) {
      setRunning(false);
      setStepReady(true);
      playCompletionChime();
      if (readyTimerRef.current !== null) window.clearTimeout(readyTimerRef.current);
      readyTimerRef.current = window.setTimeout(() => setStepReady(false), 4000);
      return;
    }
    const id = window.setTimeout(() => setRemainingSec((r) => r - 1), 1000);
    return () => window.clearTimeout(id);
  }, [running, remainingSec]);

  useEffect(() => {
    return () => {
      if (readyTimerRef.current !== null) window.clearTimeout(readyTimerRef.current);
    };
  }, []);

  /* ---------------------------- navigation --------------------------- */

  const goPrev = useCallback((): void => {
    setStepIndex((i) => Math.max(0, i - 1));
  }, []);

  const goNext = useCallback((): void => {
    setStepIndex((i) => Math.min(totalSteps - 1, i + 1));
  }, [totalSteps]);

  const toggleTimer = useCallback((): void => {
    setStepReady(false);
    setRunning((r) => {
      if (!r && remainingSec <= 0) setRemainingSec(step ? step.durationSec : 0);
      return !r;
    });
  }, [remainingSec, step]);

  // Keyboard: Escape closes, arrows navigate, Space toggles the timer.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const active = document.activeElement;
      const onButton = active instanceof HTMLButtonElement || active instanceof HTMLInputElement;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === ' ' && !onButton) {
        e.preventDefault();
        toggleTimer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, goPrev, goNext, toggleTimer]);

  if (!step) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#FAF6EE] p-6">
        <div className="rounded-xl border border-[#E6DDD0] bg-[#FFFDF9] p-8 text-center">
          <p className="font-display text-2xl text-[#241C15]">No steps to cook along with.</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 rounded-full bg-[#2E5E4E] px-6 py-2.5 font-bold text-[#FFFDF9]"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const heat = HEAT_STYLES[step.heatLevel];
  const isLastStep = stepIndex === totalSteps - 1;
  const timerDisplay = formatTimestamp(Math.max(0, remainingSec));
  const timerDone = step.durationSec > 0 && remainingSec <= 0 && !running;

  return (
    <div
      ref={modalRef}
      className="fixed inset-0 z-50 overflow-y-auto bg-[#FAF6EE] text-[#241C15]"
      role="dialog"
      aria-modal="true"
      aria-label={`Cook-along mode: ${recipe.title}`}
    >
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-5 sm:px-6">
        {/* ------------------------- top bar ------------------------- */}
        <header className="mb-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#B84A27]">
                Cook-Along Mode · {recipe.cookName}
              </p>
              <h1 className="font-display mt-1 truncate text-2xl font-semibold sm:text-3xl">{recipe.title}</h1>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cook-along mode (Esc)"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-[#241C15] bg-[#FFFDF9] text-[#241C15] transition hover:bg-[#E6DDD0]"
            >
              <X size={22} />
            </button>
          </div>

          {/* Segmented step progress */}
          <div className="mt-4 flex items-center gap-3">
            <span className="shrink-0 font-mono text-sm font-semibold">
              Step {stepIndex + 1} of {totalSteps}
            </span>
            <div className="flex flex-1 gap-1.5" aria-hidden="true">
              {recipe.steps.map((s, i) => (
                <button
                  key={s.stepNumber}
                  type="button"
                  title={`Step ${s.stepNumber}: ${s.title}`}
                  onClick={() => setStepIndex(i)}
                  className={`h-2.5 flex-1 rounded-full transition ${
                    i < stepIndex
                      ? 'bg-[#2E5E4E]'
                      : i === stepIndex
                        ? 'bg-[#C98A2C]'
                        : 'bg-[#E6DDD0]'
                  }`}
                />
              ))}
            </div>
          </div>
        </header>

        {/* ------------------------ main stage ------------------------ */}
        <main className="flex-1">
          {/* Keyframe + step identity */}
          <div className="overflow-hidden rounded-2xl border-4 border-[#241C15] bg-[#FFFDF9] shadow-[6px_6px_0_#E6DDD0]">
            {step.keyframeUrl ? (
              <img
                src={step.keyframeUrl}
                alt={`Keyframe for step ${step.stepNumber}: ${step.title}`}
                className="max-h-72 w-full object-cover"
              />
            ) : (
              <div className="flex h-44 w-full items-center justify-center bg-gradient-to-br from-[#E6DDD0] to-[#FAF6EE]">
                <span className="font-display text-lg italic text-[#6B5B4E]">
                  Step {step.stepNumber} · {step.title}
                </span>
              </div>
            )}
            <div className="p-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-2xl font-semibold sm:text-3xl">
                  {step.stepNumber}. {step.title}
                </h2>
                <span className={`rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${heat.className}`}>
                  <Flame size={12} className="mr-1 inline" />
                  {heat.label}
                </span>
              </div>
              {step.originalQuote && (
                <blockquote className="mt-3 border-l-4 border-[#C98A2C] pl-3">
                  <p className="font-display text-base italic text-[#6B5B4E]">
                    &ldquo;{step.originalQuote}&rdquo;
                  </p>
                  {step.englishTranslation && (
                    <p className="mt-1 text-sm text-[#6B5B4E]">— {step.englishTranslation}</p>
                  )}
                </blockquote>
              )}
            </div>
          </div>

          {/* Calibrated instruction — big & readable from the stove */}
          <p className="mt-5 text-xl font-semibold leading-relaxed sm:text-2xl">
            {step.calibratedInstruction}
          </p>

          {/* Sensory cue cards */}
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E6DDD0] bg-[#FFFDF9] p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#2E5E4E]">
                <Eye size={14} /> See
              </p>
              <p className="mt-1.5 text-sm leading-snug">{step.sensoryCues.visual}</p>
            </div>
            <div className="rounded-xl border border-[#E6DDD0] bg-[#FFFDF9] p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#B84A27]">
                <Headphones size={14} /> Hear
              </p>
              <p className="mt-1.5 text-sm leading-snug">{step.sensoryCues.audio}</p>
            </div>
            <div className="rounded-xl border border-[#E6DDD0] bg-[#FFFDF9] p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#C98A2C]">
                <Wind size={14} /> Smell &amp; Texture
              </p>
              <p className="mt-1.5 text-sm leading-snug">{step.sensoryCues.aromaOrTexture}</p>
            </div>
          </div>

          {/* Calibrated countdown timer */}
          <div
            className={`mt-5 rounded-2xl border-2 p-5 text-center transition ${
              stepReady ? 'border-[#2E5E4E] bg-[#2E5E4E] text-[#FFFDF9]' : 'border-[#E6DDD0] bg-[#FFFDF9]'
            }`}
          >
            <p className={`text-xs font-bold uppercase tracking-[0.16em] ${stepReady ? 'text-[#FFFDF9]' : 'text-[#6B5B4E]'}`}>
              {stepReady ? '✦ Step Ready! ✦' : 'Calibrated Timer'}
            </p>
            <p className={`font-mono mt-1 text-6xl font-bold tabular-nums sm:text-7xl ${timerDone && !stepReady ? 'text-[#B84A27]' : ''}`}>
              {timerDisplay}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={toggleTimer}
                className={`rounded-full px-8 py-3 text-lg font-bold transition ${
                  stepReady
                    ? 'bg-[#FFFDF9] text-[#2E5E4E]'
                    : running
                      ? 'bg-[#B84A27] text-[#FFFDF9] hover:bg-[#9c3e20]'
                      : 'bg-[#2E5E4E] text-[#FFFDF9] hover:bg-[#24493d]'
                }`}
              >
                {running ? 'Pause' : remainingSec < step.durationSec ? 'Resume' : 'Start'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStepReady(false);
                  setRemainingSec((r) => r + 15);
                }}
                className="rounded-full border-2 border-[#241C15] bg-[#FFFDF9] px-5 py-3 font-mono font-bold text-[#241C15] transition hover:bg-[#E6DDD0]"
              >
                +15s
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setStepReady(false);
                  setRemainingSec(step.durationSec);
                }}
                className="rounded-full border-2 border-[#241C15] bg-[#FFFDF9] px-5 py-3 font-bold text-[#241C15] transition hover:bg-[#E6DDD0]"
              >
                Reset
              </button>
            </div>
          </div>

          {/* Original voice + multilingual Gemini Audio */}
          <div className="mt-5">
            <DialectAudioPlayer step={step} videoUrl={recipe.videoUrl} cookName={recipe.cookName} />
          </div>
        </main>

        {/* ------------------------ bottom nav ------------------------ */}
        <footer className="sticky bottom-0 mt-6 flex gap-3 border-t border-[#E6DDD0] bg-[#FAF6EE]/95 py-4 backdrop-blur">
          <button
            type="button"
            onClick={goPrev}
            disabled={stepIndex === 0}
            className="flex flex-1 items-center justify-center gap-2 rounded-full border-2 border-[#241C15] bg-[#FFFDF9] px-4 py-3.5 text-base font-bold text-[#241C15] transition hover:bg-[#E6DDD0] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={20} /> Previous Step
          </button>
          <button
            type="button"
            onClick={isLastStep ? onClose : goNext}
            className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#B84A27] px-4 py-3.5 text-base font-bold text-[#FFFDF9] transition hover:bg-[#9c3e20]"
          >
            {isLastStep ? 'Finish Cooking!' : 'Next Step'}
            {!isLastStep && <ChevronRight size={20} />}
          </button>
        </footer>
        <p className="pb-4 pt-2 text-center text-[11px] text-[#6B5B4E]">
          Keyboard: ← → steps · Space timer · Esc close
        </p>
      </div>
    </div>
  );
}