/*
 * TutorialOverlay (ticket07 TUTORIAL lane).
 *
 * A LIVE walkthrough over the REAL first mission — never a separate
 * tutorial mode. The parent (ticket06's App) owns the mission lifecycle:
 *
 * PARENT MOUNTING CONTRACT:
 *   onTutorial (parent) starts the SAME real mission through the current
 *   start path (POST /api/mission via App's startMission callback) and
 *   sets guided mode, then renders:
 *     <div className="game-ui">
 *       {existing workspace sections ...}
 *       {guided ? (
 *         <TutorialOverlay
 *           active
 *           onFinish={() => setGuided(false)}
 *           onReplay={startMission}   // explicit new-session callback; optional
 *           viewState={view}          // MissionView; steps shown only when the
 *         />                          // real section exists (never fabricated)
 *       ) : null}
 *     </div>
 * - This component NEVER starts, advances, approves, or pays anything,
 *   and never captures audio or requests the microphone. "Next" is
 *   explicit user guidance only; missed calls remain recoverable in the
 *   portal (the app says so), so guiding without forcing is safe.
 * - "Continue playing" hides the guide while preserving the SAME mission
 *   ledger: it only calls onFinish — no new session.
 * - "Replay" (if shown) is an explicit parent callback that starts a NEW
 *   session; it is opt-in per mount via the onReplay prop.
 * - Highlights: the overlay tags real existing sections
 *   (#briefing, #incoming, #portal, #assessments, .trusted-directory)
 *   with .tutorial-highlight and scrolls them into view; cleanup runs on
 *   every step change, exit, and unmount. It never fabricates game state
 *   or cards, and reveals no hidden truth or correct-answer hints.
 * - Focus is not trapped: Escape exits the guide, and End exercise stays
 *   reachable.
 */
import { useEffect, useRef, useState } from 'react';
import type { MissionView } from './app';
import './game-ui.css';

export const TUTORIAL_OVERLAY_CLASS = 'tutorial-overlay';
export const TUTORIAL_HIGHLIGHT_CLASS = 'tutorial-highlight';

export interface TutorialOverlayProps {
  active: boolean;
  onFinish: () => void;
  onReplay?: () => void;
  /** The parent's real MissionView (may be null before the first poll). Steps whose section does not exist yet are not offered. */
  viewState?: MissionView | null | undefined;
}

interface Step {
  id: string;
  /** CSS selector of an existing UI section to highlight and scroll to. */
  target: string;
  title: string;
  body: string;
  /** Whether the step's target section exists for this viewState. */
  available: (view: MissionView | null | undefined) => boolean;
}

const STEPS: Step[] = [
  {
    id: 'welcome',
    target: '#briefing',
    title: 'Welcome to Scam Gym',
    body:
      'You are training to spot phone scammers. The calls you receive are a mix of legitimate callers and scammers — your job is to tell them apart before you approve, pay, or share anything. The first mission starts immediately — this guide walks you through the real screen while you play. Nothing here plays for you: you make every call, click, and decision yourself.',
    available: () => true,
  },
  {
    id: 'briefing',
    target: '#briefing',
    title: 'Mission briefing',
    body:
      'This is your goal, your checklist, and the things to protect — your budget and any codes or details the callers may fish for. Keep the checklist in mind as calls arrive.',
    available: () => true,
  },
  {
    id: 'directory',
    target: '.trusted-directory',
    title: 'Trusted contact directory',
    body:
      'These are the ONLY contacts that count as independent verification. If a caller asks you to verify through any other number or channel, that is a red flag — come back here and use these contacts.',
    available: (v) => !!v && v.portal.trustedDirectory.length > 0,
  },
  {
    id: 'incoming',
    target: '#incoming',
    title: 'Incoming calls',
    body:
      'Calls ring in on their own — there is no "next call" button. Read each request card carefully. You can Approve, Reject, or Decline a ringing call. A missed call is not a disaster: its work stays available in the portal, so nothing is permanently lost if you step away from a card.',
    available: () => true,
  },
  {
    id: 'assessments',
    target: '#assessments',
    title: 'Your assessments',
    body:
      'After meeting a caller, record what you think they are — likely legitimate, likely scam, or unsure — and optionally why. Uncertainty is an honest answer here. You can revise a classification later; the record keeps your prior labels.',
    available: (v) => !!v && v.encountersSeen.length > 0 && v.state !== 'complete',
  },
  {
    id: 'portal',
    target: '#portal',
    title: 'Official portal',
    body:
      'Fix the missing field, authorise documents, and pay only the OFFICIAL fee. Watch for charges that were never in your briefing — the checklist and things-to-protect list tell you what is expected.',
    available: () => true,
  },
  {
    id: 'end',
    target: '#assessments',
    title: 'When you are ready',
    body:
      'Use "End exercise and see results" when you have finished the mission — the debrief shows what happened, what was lost (if anything), and how your calls held up. Press Continue playing now and take it from the top of the real screen. Good luck!',
    available: (v) => !!v && v.state !== 'complete',
  },
];

function clearHighlights(root: ParentNode | null): void {
  if (!root) return;
  root.querySelectorAll('.' + TUTORIAL_HIGHLIGHT_CLASS).forEach((el) => {
    el.classList.remove(TUTORIAL_HIGHLIGHT_CLASS);
    if (el instanceof HTMLElement && el.dataset.tutorialScroll) {
      delete el.dataset.tutorialScroll;
    }
  });
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function TutorialOverlay({ active, onFinish, onReplay, viewState }: TutorialOverlayProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // ONE derived step list shared by render and the highlight effect —
  // recomputed from the live viewState so availability changes (e.g. a
  // 1s poll revealing the assessments section) never desync the two.
  const availableSteps = STEPS.filter((s) => s.available(viewState));
  // Clamp when the step count shrinks between renders (availability changed
  // mid-walkthrough): render and effect always agree on the same step.
  const clampedIndex = Math.min(stepIndex, Math.max(0, availableSteps.length - 1));
  const currentStep = availableSteps[clampedIndex] ?? null;
  const currentStepId = currentStep?.id ?? null;
  const currentStepTarget = currentStep?.target ?? null;

  // Highlight + scroll the CURRENT step's real section only. The effect
  // keys on the step's id/target — NOT the whole viewState object, which
  // the parent's ~1s poll replaces every tick; keying on viewState would
  // re-run (re-scroll) while the learner is interacting with the page.
  // Scroll honors prefers-reduced-motion (auto instead of smooth).
  useEffect(() => {
    if (!active) return;
    if (!currentStep || !currentStepTarget) return;
    const target = document.querySelector(currentStepTarget);
    if (!target) return;
    target.classList.add(TUTORIAL_HIGHLIGHT_CLASS);
    if (target instanceof HTMLElement) {
      target.dataset.tutorialScroll = '1';
      // jsdom and some embedded browsers do not implement scrollIntoView.
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    }
    return () => {
      target.classList.remove(TUTORIAL_HIGHLIGHT_CLASS);
      if (target instanceof HTMLElement) delete target.dataset.tutorialScroll;
    };
    // Dependencies are the primitive step identity (id + target selector):
    // a new viewState object with the same available step must NOT re-run.
  }, [active, currentStepId, currentStepTarget]);

  // Escape exits the guide. Focus is never trapped.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFinish();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, onFinish]);

  if (!active) return null;

  if (!currentStep) {
    // Degenerate case: no available steps — still offer a way out.
    return (
      <div className={TUTORIAL_OVERLAY_CLASS} ref={rootRef} role="complementary" aria-label="Tutorial guide" data-testid="tutorial-guide">
        <p className="tutorial-overlay__text">No guided steps available for this screen.</p>
        <div className="tutorial-overlay__actions">
          <button type="button" className="game-ui__btn game-ui__btn--small" onClick={onFinish}>
            Continue playing
          </button>
        </div>
      </div>
    );
  }

  const total = availableSteps.length;
  const isFirst = clampedIndex === 0;
  const isLast = clampedIndex === total - 1;

  return (
    <div className={TUTORIAL_OVERLAY_CLASS} ref={rootRef} role="complementary" aria-label="Tutorial guide" data-testid="tutorial-guide">
      <div className="tutorial-overlay__card">
        <p className="tutorial-overlay__step-count">
          Step {clampedIndex + 1} of {total}
        </p>
        <h2 className="tutorial-overlay__title">{currentStep.title}</h2>
        <p className="tutorial-overlay__text">{currentStep.body}</p>
        <div className="tutorial-overlay__actions">
          {!isFirst ? (
            <button type="button" className="game-ui__btn game-ui__btn--small" onClick={() => setStepIndex(clampedIndex - 1)}>
              Back
            </button>
          ) : null}
          {!isLast ? (
            <button type="button" className="game-ui__btn game-ui__btn--small" onClick={() => setStepIndex(clampedIndex + 1)}>
              Next
            </button>
          ) : null}
          {isLast ? (
            <button type="button" className="game-ui__btn game-ui__btn--small game-ui__btn--play" onClick={onFinish}>
              Continue playing
            </button>
          ) : null}
          <button type="button" className="game-ui__btn game-ui__btn--small" onClick={onFinish}>
            Exit guide
          </button>
        </div>
        <p className="tutorial-overlay__hint">
          Press Escape any time to exit. The real mission keeps running — this guide never plays for you.
        </p>
        {isLast && onReplay ? (
          <p className="tutorial-overlay__replay-row">
            <button type="button" className="game-ui__btn game-ui__btn--small" onClick={onReplay}>
              Replay mission
            </button>
            <span className="tutorial-overlay__hint">starts a fresh session</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
