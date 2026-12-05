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
  low: { label: 'Low heat', className: 'bg-[#EBF4F0] text-[#245646]' },
  'medium-low': { label: 'Medium-low', className: 'bg-[#FBF4E6] text-[#854F0B]' },
  medium: { label: 'Medium heat', className: 'bg-[#FBF4E6] text-[#854F0B]' },
  'medium-high': { label: 'Medium-high', className: 'bg-[#FBF0EC] text-[#9A3516]' },
  high: { label: 'High heat', className: 'bg-[#FBF0EC] text-[#9A3516]' },
  off: { label: 'Heat off', className: 'bg-[#EDF1EC] text-[#534942]' },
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
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#F4F6F3] p-6">
        <div className="rounded-2xl border border-[#DCE2DA] bg-[#FFFFFF] p-8 text-center">
          <p className="font-display text-2xl text-[#1F1915]">No steps to cook along with.</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 rounded-full bg-[#245646] px-6 py-2.5 text-sm font-semibold text-[#FFFFFF]"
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
      className="fixed inset-0 z-50 overflow-y-auto bg-[#F4F6F3] text-[#1F1915]"
      role="dialog"
      aria-modal="true"
      aria-label={`Cook-along mode: ${recipe.title}`}
    >
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-5 sm:px-6">
        {/* ------------------------- top bar ------------------------- */}
        <header className="mb-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-balance text-2xl font-semibold text-[#1F1915] sm:text-3xl">
                {recipe.title}
              </h1>
              <p className="mt-1 text-sm text-[#534942]">
                Cook-Along · {recipe.cookName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cook-along mode (Esc)"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#DCE2DA] bg-[#FFFFFF] text-[#1F1915] transition-colors hover:bg-[#EDF1EC]"
            >
              <X size={20} />
            </button>
          </div>

          {/* Segmented step progress */}
          <div className="mt-4 flex items-center gap-3">
            <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[#1F1915]">
              Step {stepIndex + 1} of {totalSteps}
            </span>
            <div className="flex flex-1 gap-1.5" aria-hidden="true">
              {recipe.steps.map((s, i) => (
                <button
                  key={s.stepNumber}
                  type="button"
                  title={`Step ${s.stepNumber}: ${s.title}`}
                  onClick={() => setStepIndex(i)}
                  className={`h-2.5 flex-1 rounded-full transition-colors ${
                    i < stepIndex
                      ? 'bg-[#245646]'
                      : i === stepIndex
                        ? 'bg-[#A83E1D]'
                        : 'bg-[#DCE2DA]'
                  }`}
                />
              ))}
            </div>
          </div>
        </header>

        {/* ------------------------ main stage ------------------------ */}
        <main className="flex-1 space-y-5">
          {/* Keyframe + step identity */}
          <div className="overflow-hidden rounded-2xl border border-[#DCE2DA] bg-[#FFFFFF] divide-y divide-[#DCE2DA]">
            {step.keyframeUrl ? (
              <img
                src={step.keyframeUrl}
                alt={`Keyframe for step ${step.stepNumber}: ${step.title}`}
                className="max-h-72 w-full object-cover"
              />
            ) : (
              <div className="flex h-40 w-full items-center justify-center bg-[#EDF1EC] px-6 text-center">
                <span className="font-display text-lg text-[#534942]">
                  Step {step.stepNumber} · {step.title}
                </span>
              </div>
            )}
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-balance text-2xl font-semibold text-[#1F1915] sm:text-3xl">
                  {step.stepNumber}. {step.title}
                </h2>
                <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${heat.className}`}>
                  <Flame size={13} />
                  {heat.label}
                </span>
              </div>
              {step.originalQuote && (
                <blockquote className="mt-4 border-y border-[#DCE2DA] py-3 max-w-[64ch]">
                  <p className="font-display text-base text-[#1F1915] text-pretty">
                    &ldquo;{step.originalQuote}&rdquo;
                  </p>
                  {step.englishTranslation && (
                    <p className="mt-1 text-sm text-[#534942] text-pretty">{step.englishTranslation}</p>
                  )}
                </blockquote>
              )}

              {/* Calibrated instruction — big & readable from the stove */}
              <p className="mt-5 max-w-[62ch] text-xl font-semibold leading-relaxed text-[#1F1915] text-pretty sm:text-2xl">
                {step.calibratedInstruction}
              </p>
            </div>

            {/* Sensory cues — flat hairline columns, zero nested cards */}
            <div className="grid grid-cols-1 divide-y divide-[#DCE2DA] bg-[#F8FAF7] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#245646]">
                  <Eye size={14} /> See
                </p>
                <p className="mt-1.5 text-sm leading-snug text-[#1F1915] text-pretty">{step.sensoryCues.visual}</p>
              </div>
              <div className="p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#9A3516]">
                  <Headphones size={14} /> Hear
                </p>
                <p className="mt-1.5 text-sm leading-snug text-[#1F1915] text-pretty">{step.sensoryCues.audio}</p>
              </div>
              <div className="p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#854F0B]">
                  <Wind size={14} /> Aroma &amp; texture
                </p>
                <p className="mt-1.5 text-sm leading-snug text-[#1F1915] text-pretty">{step.sensoryCues.aromaOrTexture}</p>
              </div>
            </div>

            {/* Calibrated countdown timer */}
            <div
              className={`p-5 text-center transition-colors sm:p-6 ${
                stepReady ? 'bg-[#245646] text-[#FFFFFF]' : 'bg-[#FFFFFF] text-[#1F1915]'
              }`}
            >
              <p className={`text-xs font-semibold tracking-wide ${stepReady ? 'text-[#FFFFFF]' : 'text-[#534942]'}`}>
                {stepReady ? 'Step ready' : 'Calibrated timer'}
              </p>
              <p
                className={`font-mono mt-1 text-6xl font-semibold tabular-nums sm:text-7xl ${
                  timerDone && !stepReady ? 'text-[#A83E1D]' : ''
                }`}
              >
                {timerDisplay}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={toggleTimer}
                  className={`min-h-[44px] rounded-full px-8 py-2.5 text-base font-semibold transition-colors ${
                    stepReady
                      ? 'bg-[#FFFFFF] text-[#245646]'
                      : running
                        ? 'bg-[#A83E1D] text-[#FFFFFF] hover:bg-[#8E3317]'
                        : 'bg-[#245646] text-[#FFFFFF] hover:bg-[#1C4538]'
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
                  className="min-h-[44px] rounded-full border border-[#DCE2DA] bg-[#FFFFFF] px-5 py-2.5 font-mono text-sm font-semibold tabular-nums text-[#1F1915] transition-colors hover:bg-[#EDF1EC]"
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
                  className="min-h-[44px] rounded-full border border-[#DCE2DA] bg-[#FFFFFF] px-5 py-2.5 text-sm font-semibold text-[#1F1915] transition-colors hover:bg-[#EDF1EC]"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Original voice + multilingual Gemini Audio */}
            <div className="px-5 pb-5 sm:px-6">
              <DialectAudioPlayer step={step} videoUrl={recipe.videoUrl} cookName={recipe.cookName} />
            </div>
          </div>
        </main>

        {/* ------------------------ bottom nav ------------------------ */}
        <footer className="sticky bottom-0 mt-6 flex gap-3 border-t border-[#DCE2DA] bg-[#F4F6F3]/95 py-4 backdrop-blur-sm">
          <button
            type="button"
            onClick={goPrev}
            disabled={stepIndex === 0}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border border-[#DCE2DA] bg-[#FFFFFF] px-4 py-3 text-base font-semibold text-[#1F1915] transition-colors hover:bg-[#EDF1EC] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={20} /> Previous Step
          </button>
          <button
            type="button"
            onClick={isLastStep ? onClose : goNext}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-[#A83E1D] px-4 py-3 text-base font-semibold text-[#FFFFFF] transition-colors hover:bg-[#8E3317]"
          >
            {isLastStep ? 'Finish Cooking' : 'Next Step'}
            {!isLastStep && <ChevronRight size={20} />}
          </button>
        </footer>
        <p className="pb-4 pt-2 text-center text-xs text-[#534942]">
          Keyboard: ← → steps · Space timer · Esc close
        </p>
      </div>
    </div>
  );
}