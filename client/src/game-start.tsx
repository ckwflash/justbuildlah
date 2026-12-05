/*
 * GameStart (ticket07 game front-end lane).
 *
 * Start-screen control pair for Scam Gym: exactly two prominent,
 * chunky video-game buttons — PLAY and TUTORIAL — in the playful
 * hand-drawn portrait world (warm cream / coral / teal / mustard, bold
 * ink outlines) established by client/public/avatars/.
 *
 * PARENT MOUNTING CONTRACT (ticket06 owns App until its commit):
 *   <div className="game-ui">
 *     <GameStart onPlay={startMission} onTutorial={startTutorial}
 *                busy={busy} error={error} />
 *   </div>
 * - onPlay starts the real mission through the existing start path
 *   (POST /api/mission via App's startMission callback).
 * - onTutorial ALSO starts the SAME real mission through the same start
 *   path, then switches App into guided mode (see TutorialOverlay).
 * - Neither prop may auto-fire on mount; the component performs no
 *   network, audio, or microphone work of its own.
 * - The PLAY button's accessible name includes "Start mission" so the
 *   existing /Start mission/i tests keep finding it uniquely.
 *
 * Styling: this module imports ./game-ui.css, scoped under .game-ui /
 * .tutorial-overlay classes so it can also style existing game buttons
 * when the parent wraps the workspace in .game-ui. Local font stack
 * only — no external font dependency. No automatic audio or mic capture.
 */
import { useState } from 'react';
import './game-ui.css';

export const GAME_UI_CLASS = 'game-ui';
export const PLAY_LABEL = 'Play — Start mission';
export const TUTORIAL_LABEL = 'Tutorial — guided walkthrough';

export interface GameStartProps {
  onPlay: () => void;
  onTutorial: () => void;
  busy: boolean;
  error?: string | null;
}

export function GameStart({ onPlay, onTutorial, busy, error }: GameStartProps) {
  const [announce, setAnnounce] = useState<string | null>(null);
  return (
    <div className={GAME_UI_CLASS}>
      <div className="game-ui__controls" role="group" aria-label="Mission controls">
        <button
          type="button"
          className="game-ui__btn game-ui__btn--play"
          disabled={busy}
          data-testid="play-button"
          aria-label={PLAY_LABEL}
          onClick={() => {
            setAnnounce('Starting mission…');
            onPlay();
          }}
        >
          <span aria-hidden="true" className="game-ui__btn-emoji">▶</span>
          <span className="game-ui__btn-face">PLAY</span>
        </button>
        <button
          type="button"
          className="game-ui__btn game-ui__btn--tutorial"
          disabled={busy}
          data-testid="tutorial-button"
          aria-label={TUTORIAL_LABEL}
          onClick={() => {
            setAnnounce('Starting the guided tutorial mission…');
            onTutorial();
          }}
        >
          <span aria-hidden="true" className="game-ui__btn-emoji">?</span>
          <span className="game-ui__btn-face">TUTORIAL</span>
        </button>
      </div>
      {/* Text status stays visible for assistive tech and contrast rules —
          the tactile button styling never replaces the status line. */}
      {announce ? (
        <p className="game-ui__status" role="status">{announce}</p>
      ) : null}
      {error ? (
        <p role="alert" className="game-ui__error">{error}</p>
      ) : null}
      {busy ? (
        <p className="game-ui__status" role="status">Working…</p>
      ) : null}
    </div>
  );
}
