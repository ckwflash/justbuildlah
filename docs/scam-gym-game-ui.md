# Scam Gym — Game Front-End & Tutorial Lane (ticket07)

Owner lane: new files only — `client/src/game-start.tsx`,
`client/src/tutorial-overlay.tsx`, `client/src/game-ui.css`,
`tests/game-start.test.tsx`, `tests/tutorial-overlay.test.tsx`, and this
document. App/main/global styles/server remain owned by ticket06 until its
commit; nothing was edited outside the lane.

## Status

- `GameStart`, `TutorialOverlay`, `game-ui.css` implemented; both test files
  green (17 tests). Full suite: 411 passed / 2 failed, where the 2 failures
  are pre-existing flaky timeouts in `tests/voice-bridge.test.ts` (fail on a
  clean HEAD worktree too — not this lane's code).
- `tsc --noEmit` clean.
- Impeccable changed-file detector: run once after edits over
  `client/src/game-start.tsx`, `client/src/tutorial-overlay.tsx`,
  `client/src/game-ui.css` (+ test files). Result: **no findings** (empty
  JSON from `detect --json --changed` and from explicit file list). Note: the
  static pass scans regex-level rules only on `.css/.tsx`; contrast and
  element rules need a served page, so the mount-time capture pass (after
  ticket06's App commit) should run `detect http://localhost:PORT`.

## Integration contract (parent mounting, ticket06 App)

```tsx
// Start screen (no mission yet):
<div className="game-ui">            {/* wrapper class gates shared styling */}
  <GameStart
    onPlay={startMission}            // existing real start path (POST /api/mission)
    onTutorial={() => { startMission(); setGuided(true); }}
    busy={busy}
    error={error}
  />
</div>

// During a mission (guided mode):
<div className="game-ui">
  {/* existing workspace sections, ids unchanged: */}
  {/* #briefing, #incoming, #assessments, #portal, .trusted-directory */}
  {guided ? (
    <TutorialOverlay
      active
      onFinish={() => setGuided(false)}   // hides guide, SAME mission ledger
      onReplay={startMission}             // optional; explicit new session
      viewState={view}                    // live MissionView from the poll
    />
  ) : null}
</div>
```

Notes for the parent:

- `GameStart` performs no network, audio, or mic work; both callbacks fire
  only on click. The PLAY button's accessible name is
  `Play — Start mission`, keeping the existing `/Start mission/i` test
  matches unique.
- `TutorialOverlay` never starts, advances, approves, pays, or captures
  anything. "Next" is advisory; missed calls are explained as recoverable in
  the portal. Steps whose target section does not exist for the current
  `viewState` are not offered (availability predicates in
  `client/src/tutorial-overlay.tsx`, `STEPS` array).
- Highlights use `.tutorial-highlight` (outline only, no layout shift);
  cleanup runs on every step change, exit, and unmount. `scrollIntoView` is
  feature-checked (jsdom / embedded browsers lack it).
- Escape exits the guide; focus is not trapped; End exercise stays
  reachable. The overlay card sits fixed at the bottom; the page below stays
  interactive (`pointer-events: none` on the shell, re-enabled on the card).

## Styling world

Playful hand-drawn portrait world matching `client/public/avatars/*.webp`:
warm cream `#fff8ec`, coral `#ff8a66`, teal `#7fd8d3`, bold ink
`#2b2344`. Chunky 3px-outline buttons with offset soft shadows (real blur,
not zero-blur halos), hover lift, pressed sink, visible `:focus-visible`
rings, disabled dimming. Local font stack
(`"Trebuchet MS", "Comic Sans MS", "Segoe UI", system-ui, sans-serif`) — no
external font dependency. Existing game buttons under `.game-ui .app-shell`
receive the same tactile treatment without touching global styles. Status
text and errors stay as visible text (never replaced by button styling).
`prefers-reduced-motion` disables the transforms/transitions.

## Critique / polish pass

Self-review after implementation:

- Contrast: ink `#2b2344` on cream/coral/teal all exceed 4.5:1; step-count
  teal `#0e6b66` on cream ≥4.5:1; hint gray `#4a4162` on cream ≥4.5:1.
- Buttons: min-height 48px (40px small), visible focus rings on both the new
  and the restyled existing buttons, hover/active states change background
  and shadow without reducing text contrast.
- The static detector undercounts (no served page); the two things it could
  not check — computed contrast and tiny-text rules — were verified by hand
  against the palette values above.
- Reduced motion honored; no entrance animations, no autoplay motion.

## Test coverage

- `tests/game-start.test.tsx` (8): exactly two buttons, distinct accessible
  names, `Start mission` alias unique, callback wiring, no fire on mount,
  busy-disabled + status, error alert, keyboard reachability, wrapper class.
- `tests/tutorial-overlay.test.tsx` (9): inactive renders nothing, Next/Back
  navigation, Exit + Continue playing → `onFinish`, Escape exits, highlight
  attach/step-change cleanup/unmount cleanup, no fabricated controls or
  hidden-truth hints, recoverability copy, no auto mission/audio actions,
  Replay only on the last step via the explicit parent callback.

## Left for the mount step (ticket06 commit)

1. Wire the two mounts above in App (one Next step, per coordinator).
2. Full live + UI test regression on the mounted App
   (`tests/app-shell.test.tsx`, `tests/mission-ui.test.tsx` plus the new
   tests).
3. Capture at 360px and desktop once served (`impeccable shot`), and run the
   served-page detector (`detect http://localhost:PORT`).
