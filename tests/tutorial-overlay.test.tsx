// Tests for TutorialOverlay (ticket07 TUTORIAL lane).
//
// Contract under test: a LIVE guide over the real mission — no mission
// starts/advances/approves automatically, no audio/mic, no fabricated game
// state, no hidden-truth hints. Highlights attach to real sections on the
// active step and are removed on step change, exit, and unmount. Escape,
// Next, Back, Exit, and Continue playing behave per the overlay contract;
// focus is never trapped and End exercise stays reachable.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { TutorialOverlay, TUTORIAL_HIGHLIGHT_CLASS, TUTORIAL_OVERLAY_CLASS } from '../client/src/tutorial-overlay';
import type { MissionView } from '../client/src/app';

afterEach(cleanup);

// Minimal real-shape MissionView stubs (never fabricated by the component —
// these simulate what the parent passes in from its live mission state).
function makeView(overrides: Partial<MissionView> = {}): MissionView {
  return {
    missionId: 'm1',
    state: 'running',
    goal: 'Register Kopi Corner Studio',
    disclosure: 'Training simulation.',
    identity: { businessName: 'Kopi Corner Studio', applicant: 'Ayu', contactEmail: 'ayu@example.com' },
    protectedResources: [],
    checklist: [],
    budgetCents: 50000,
    actionReceipts: [],
    portal: {
      application: { businessName: 'Kopi Corner Studio', fields: [], status: 'incomplete' },
      fees: [],
      documents: [],
      trustedDirectory: [{ contactId: 'c1', name: 'Service Ops Line', role: 'Official', line: '1800-000-000' }],
    },
    pendingCards: [],
    scheduler: null,
    missedCallCount: 0,
    encountersSeen: [],
    classifications: [],
    verifications: [],
    debrief: null,
    ended: false,
    ...overrides,
  } as unknown as MissionView;
}

// Mount the real sections the overlay's steps point at, plus an End
// exercise button that must stay reachable while the guide is open.
// Each test gets a FRESH body (no duplicate ids leaking between tests);
// cleanup() removes the rendered overlay, so remove the harness sections too.
function mountSections(view: MissionView | null): void {
  cleanup();
  document.body.innerHTML = '';
  // Sections live OUTSIDE the render container: React 19's createRoot clears
  // its container's existing children on mount.
  const main = document.createElement('main');
  main.id = 'workspace';
  main.innerHTML = `
    <section aria-labelledby="briefing"><h2 id="briefing">Mission briefing</h2>
      <ul class="trusted-directory"><li>Directory</li></ul></section>
    <section aria-labelledby="incoming"><h2 id="incoming">Incoming calls</h2></section>
    <section aria-labelledby="assessments"><h2 id="assessments">Your assessments</h2>
      <button type="button" data-testid="end-exercise">End exercise and see results</button></section>
    <section aria-labelledby="portal"><h2 id="portal">Official portal</h2></section>
  `;
  document.body.appendChild(main);
  const mount = document.createElement('div');
  main.appendChild(mount);
  render(
    <TutorialOverlay active onFinish={vi.fn()} viewState={view} />,
    { container: mount },
  );
}

  // Fresh minimal mount for callback-focused tests. Includes the sections the
  // welcome/briefing steps highlight (outside the render container — React 19
  // createRoot clears its container's existing children on mount) plus the End
  // exercise button that must stay reachable. Returns the render result so
  // tests can rerender into the SAME container (poll-simulation tests).
  function mountOverlay(props: { onFinish: () => void; onReplay?: () => void; viewState?: MissionView | null }) {
    cleanup();
    document.body.innerHTML = '';
    const main = document.createElement('main');
    main.id = 'workspace';
    main.innerHTML = `
      <section aria-labelledby="briefing"><h2 id="briefing">Mission briefing</h2></section>
      <section aria-labelledby="assessments"><h2 id="assessments">Your assessments</h2>
        <button type="button" data-testid="end-exercise">End exercise and see results</button></section>
    `;
    document.body.appendChild(main);
    const mount = document.createElement('div');
    main.appendChild(mount);
    return render(
      <TutorialOverlay active {...props} />,
      { container: mount },
    );
  }

describe('TutorialOverlay', () => {
  it('renders nothing when inactive and offers no steps on mount otherwise', () => {
    const onFinish = vi.fn();
    const { container } = render(<TutorialOverlay active={false} onFinish={onFinish} />);
    expect(container.querySelector('.' + TUTORIAL_OVERLAY_CLASS)).toBeNull();

    mountSections(makeView());
    expect(screen.getByRole('complementary', { name: 'Tutorial guide' })).toBeTruthy();
  });

  it('starts on the first step and navigates Next / Back', () => {
    mountSections(makeView());
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(/Step 2 of/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
    // No Back on the first step.
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('Exit guide and Continue playing both call onFinish exactly once', () => {
    const onFinish = vi.fn();
    mountOverlay({ onFinish });
    fireEvent.click(screen.getByRole('button', { name: 'Exit guide' }));
    expect(onFinish).toHaveBeenCalledTimes(1);

    cleanup();
    const onFinish2 = vi.fn();
    mountOverlay({ onFinish: onFinish2, viewState: makeView() });
    // Advance to the final step where Continue playing appears.
    const next = () => screen.queryByRole('button', { name: 'Next' });
    while (next()) fireEvent.click(next()!);
    fireEvent.click(screen.getByRole('button', { name: 'Continue playing' }));
    expect(onFinish2).toHaveBeenCalledTimes(1);
  });

  it('Escape exits the guide (no focus trap)', () => {
    const onFinish = vi.fn();
    mountOverlay({ onFinish, viewState: makeView() });
    // Focus lives outside the overlay and stays free — no trap.
    const end = document.querySelector('[data-testid="end-exercise"]') as HTMLButtonElement;
    end.focus();
    expect(document.activeElement).toBe(end);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('highlights the active step target and cleans up on step change', () => {
    mountSections(makeView());
    // Welcome step highlights #briefing.
    const briefing = document.getElementById('briefing')!;
    expect(briefing.classList.contains(TUTORIAL_HIGHLIGHT_CLASS)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    // Step 2 also targets #briefing (still highlighted, single instance).
    expect(document.querySelectorAll('.' + TUTORIAL_HIGHLIGHT_CLASS).length).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    // Step 3 targets .trusted-directory; #briefing is cleaned up.
    expect(briefing.classList.contains(TUTORIAL_HIGHLIGHT_CLASS)).toBe(false);
    const directory = document.querySelector('.trusted-directory')!;
    expect(directory.classList.contains(TUTORIAL_HIGHLIGHT_CLASS)).toBe(true);
  });

  it('cleans up highlights on unmount', () => {
    mountSections(makeView());
    expect(document.querySelectorAll('.' + TUTORIAL_HIGHLIGHT_CLASS).length).toBeGreaterThan(0);
    cleanup();
    expect(document.querySelectorAll('.' + TUTORIAL_HIGHLIGHT_CLASS).length).toBe(0);
  });

  it('offers no hints or fabricated state: text stays advisory, no approve/classify controls', () => {
    mountSections(makeView());
    const guide = screen.getByRole('complementary', { name: 'Tutorial guide' });
    expect(guide.textContent).not.toMatch(/correct answer|approved for you|we paid/i);
    expect(guide.querySelectorAll('[data-testid^="classify-"]').length).toBe(0);
    expect(guide.querySelectorAll('[data-testid^="verify-"]').length).toBe(0);
    // Missed calls are explained as recoverable, never auto-handled.
    const nextBtn = screen.getByRole('button', { name: 'Next' });
    let sawRecoverable = false;
    for (let i = 0; i < 8 && nextBtn; i++) {
      if (guide.textContent!.includes('stays available')) sawRecoverable = true;
      fireEvent.click(nextBtn);
    }
    if (guide.textContent!.includes('stays available')) sawRecoverable = true;
    expect(sawRecoverable).toBe(true);
  });

  it('does not mutate the mission or fire network/mission actions automatically', () => {
    const onFinish = vi.fn();
    const onReplay = vi.fn();
    mountOverlay({ onFinish, onReplay, viewState: makeView() });
    // No mission controls inside the overlay; Replay only offered on the
    // final step and only via the explicit parent callback.
    expect(document.querySelector('[data-testid="answer-call"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replay mission' })).toBeNull();
    expect(onReplay).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('offers Replay mission only on the last step, via the explicit parent callback', () => {
    const onFinish = vi.fn();
    const onReplay = vi.fn();
    mountOverlay({ onFinish, onReplay, viewState: makeView() });
    const next = () => screen.queryByRole('button', { name: 'Next' });
    while (next()) fireEvent.click(next()!);
    const replay = screen.getByRole('button', { name: 'Replay mission' });
    fireEvent.click(replay);
    expect(onReplay).toHaveBeenCalledTimes(1);
    // Replay is an explicit new-session action for the parent; the overlay
    // itself neither starts nor ends the mission.
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('clamps the step index when availability shrinks; render and effect agree on the highlight', () => {
    document.body.innerHTML = '';
    const main = document.createElement('main');
    main.id = 'workspace';
    main.innerHTML = `
      <section aria-labelledby="briefing"><h2 id="briefing">Mission briefing</h2>
        <ul class="trusted-directory"><li>Directory</li></ul></section>
      <section aria-labelledby="incoming"><h2 id="incoming">Incoming calls</h2></section>
      <section aria-labelledby="assessments"><h2 id="assessments">Your assessments</h2></section>
      <section aria-labelledby="portal"><h2 id="portal">Official portal</h2></section>
    `;
    document.body.appendChild(main);
    const mount = document.createElement('div');
    main.appendChild(mount);

    // Start with assessments available (an encounter has been seen): 7 steps.
    const withEncounters = makeView({
      encountersSeen: [{ encounterId: 'e1' }] as unknown as MissionView['encountersSeen'],
    });
    const onFinish = vi.fn();
    const { rerender } = render(
      <TutorialOverlay active onFinish={onFinish} viewState={withEncounters} />,
      { container: mount },
    );

    // Walk to the assessments step (index 4 of 7): highlight #assessments.
    const next = () => screen.getByRole('button', { name: 'Next' });
    for (let i = 0; i < 4; i++) fireEvent.click(next());
    expect(screen.getByText(/Step 5 of 7/)).toBeTruthy();
    expect(document.getElementById('assessments')!.classList.contains(TUTORIAL_HIGHLIGHT_CLASS)).toBe(true);

    // A poll returns a NEW viewState where assessments no longer exists:
    // available steps shrink 7 -> 6 and the index clamps. Render AND the
    // highlight effect must use the SAME derived step (portal, index 4),
    // never a stale unfiltered STEPS[4] = assessments.
    rerender(<TutorialOverlay active onFinish={onFinish} viewState={makeView({ encountersSeen: [] })} />);
    expect(screen.getByText(/Step 5 of 6/)).toBeTruthy();
    expect(document.getElementById('assessments')!.classList.contains(TUTORIAL_HIGHLIGHT_CLASS)).toBe(false);
    expect(document.getElementById('portal')!.classList.contains(TUTORIAL_HIGHLIGHT_CLASS)).toBe(true);
  });

  it('poll re-renders (new viewState identity, same steps) do NOT re-scroll the same highlight', () => {
    const scrollSpy = vi.fn();
    const original = (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView = scrollSpy;
    try {
      const onFinish = vi.fn();
      const { rerender } = mountOverlay({ onFinish, viewState: makeView() });
      // Initial highlight scroll for the welcome step (#briefing): exactly one.
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      // Simulate the parent's ~1s poll: NEW viewState objects, same shape —
      // the highlight effect must not re-run for identical step identity.
      // Rerender into the SAME instance so React state (stepIndex) and the
      // root persist. (No second mount: remounting would add its own scroll.)
      rerender(<TutorialOverlay active onFinish={onFinish} viewState={makeView({ budgetCents: 49000 })} />);
      rerender(<TutorialOverlay active onFinish={onFinish} viewState={makeView({ missedCallCount: 1 })} />);
      expect(scrollSpy).toHaveBeenCalledTimes(1); // no re-scroll while poll ticks
      expect(document.getElementById('briefing')!.classList.contains(TUTORIAL_HIGHLIGHT_CLASS)).toBe(true);

      // A REAL step change still scrolls (exactly once more).
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(scrollSpy).toHaveBeenCalledTimes(2);
    } finally {
      if (original === undefined) {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      } else {
        (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView = original;
      }
    }
  });
});
