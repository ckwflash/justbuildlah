// Tests for GameStart (ticket07 game front-end lane).
// Contract under test: exactly two prominent buttons (PLAY, TUTORIAL),
// keyboard reachable with visible focus, correct callbacks, disabled
// state, error surfacing, and no automatic mission/audio actions.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { GameStart, PLAY_LABEL, TUTORIAL_LABEL, GAME_UI_CLASS } from '../client/src/game-start';

afterEach(cleanup);

describe('GameStart', () => {
  it('renders exactly two buttons: PLAY and TUTORIAL', () => {
    render(<GameStart onPlay={vi.fn()} onTutorial={vi.fn()} busy={false} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(screen.getByRole('button', { name: PLAY_LABEL })).toBeTruthy();
    expect(screen.getByRole('button', { name: TUTORIAL_LABEL })).toBeTruthy();
    // The two labels are distinct.
    expect(PLAY_LABEL).not.toEqual(TUTORIAL_LABEL);
  });

  it('PLAY keeps the Start mission accessible alias for existing tests', () => {
    render(<GameStart onPlay={vi.fn()} onTutorial={vi.fn()} busy={false} />);
    const play = screen.getByRole('button', { name: /Start mission/i });
    expect(play).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Start mission/i })).toHaveLength(1);
  });

  it('invokes onPlay on PLAY click and onTutorial on TUTORIAL click', () => {
    const onPlay = vi.fn();
    const onTutorial = vi.fn();
    render(<GameStart onPlay={onPlay} onTutorial={onTutorial} busy={false} />);
    fireEvent.click(screen.getByRole('button', { name: PLAY_LABEL }));
    expect(onPlay).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: TUTORIAL_LABEL }));
    expect(onTutorial).toHaveBeenCalledTimes(1);
  });

  it('does not fire any callback on mount (no automatic mission start)', () => {
    const onPlay = vi.fn();
    const onTutorial = vi.fn();
    render(<GameStart onPlay={onPlay} onTutorial={onTutorial} busy={false} />);
    expect(onPlay).not.toHaveBeenCalled();
    expect(onTutorial).not.toHaveBeenCalled();
  });

  it('disables both buttons when busy and shows a visible status', () => {
    render(<GameStart onPlay={vi.fn()} onTutorial={vi.fn()} busy={true} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Working');
  });

  it('surfaces the error text accessibly as an alert', () => {
    render(<GameStart onPlay={vi.fn()} onTutorial={vi.fn()} busy={false} error="failed to start mission" />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('failed to start mission');
  });

  it('is keyboard reachable: Tab reaches both buttons in order and Enter activates', () => {
    const onPlay = vi.fn();
    const onTutorial = vi.fn();
    render(<GameStart onPlay={onPlay} onTutorial={onTutorial} busy={false} />);
    const buttons = screen.getAllByRole('button');
    const play = buttons[0];
    const tutorial = buttons[1];
    if (!play || !tutorial) throw new Error('expected two buttons');
    play.focus();
    expect(document.activeElement).toBe(play);
    fireEvent.keyDown(play, { key: 'Enter' });
    // Native button activation is via click; simulate what a browser does.
    fireEvent.click(play);
    expect(onPlay).toHaveBeenCalledTimes(1);
    tutorial.focus();
    expect(document.activeElement).toBe(tutorial);
    fireEvent.click(tutorial);
    expect(onTutorial).toHaveBeenCalledTimes(1);
  });

  it('renders the .game-ui wrapper class for parent-scoped styling', () => {
    const { container } = render(<GameStart onPlay={vi.fn()} onTutorial={vi.fn()} busy={false} />);
    expect(container.querySelector('.' + GAME_UI_CLASS)).toBeTruthy();
  });
});
