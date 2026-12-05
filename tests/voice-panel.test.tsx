// Ticket04 focused tests for the React voice panel.
// Deterministic only: a faithful injected controller fake (same exported API
// as VoiceController), NO network, NO live audio, NO real permission prompts.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import {
  VoicePanel,
  type VoicePanelController,
  type VoicePanelStateSnapshot,
} from '../client/src/voice-panel';
import type {
  VoiceCaption,
  VoiceControllerView,
  VoiceStartOptions,
} from '../client/src/voice-controller';

afterEach(cleanup);

// ---------------------------------------------------------------------------
// Faithful fake controller: mirrors the real controller's observable
// behaviour (state machine, subscribe/getView, start ordering, mute/
// interrupt/end effects) with full observability for assertions.
// ---------------------------------------------------------------------------

type PanelState = VoiceControllerView['state'];

class FakeController implements VoicePanelController {
  view: VoiceControllerView = {
    state: 'idle',
    muted: false,
    captions: [],
    error: null,
    failureReason: null,
  };
  listeners = new Set<() => void>();
  startCalls: VoiceStartOptions[] = [];
  mutedCalls: boolean[] = [];
  interruptCalls = 0;
  endCalls: (string | undefined)[] = [];
  /** When set, start() resolves (or is left pending) via tests. */
  startResolver: ((onReady: () => void) => void) | null = null;

  getView(): VoiceControllerView {
    return this.view;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async start(options: VoiceStartOptions): Promise<void> {
    this.startCalls.push(options);
    // The real controller goes permission → connecting first.
    this.setState('requesting_permission');
    if (this.startResolver) {
      await new Promise<void>((resolve) => {
        this.startResolver!(() => resolve());
      });
    }
  }

  setMuted(muted: boolean): void {
    this.mutedCalls.push(muted);
    this.view = { ...this.view, muted };
    this.notify();
  }

  interrupt(): void {
    this.interruptCalls += 1;
  }

  end(reason?: string): void {
    this.endCalls.push(reason);
    this.setState('ended');
  }

  /** Test helper: mimic the controller's bridge progression. */
  setState(state: PanelState): void {
    this.view = { ...this.view, state };
    this.notify();
  }

  setError(message: string): void {
    this.view = { ...this.view, state: 'error', error: message };
    this.notify();
  }

  pushCaption(caption: VoiceCaption): void {
    this.view = { ...this.view, captions: [...this.view.captions, caption] };
    this.notify();
  }

  notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

function makeProps(overrides: Partial<Parameters<typeof VoicePanel>[0]> = {}) {
  return {
    missionId: 'mission-1',
    callId: 'call-1',
    callerName: 'Unknown caller',
    callState: 'ringing',
    missionEnded: false,
    onHangUp: vi.fn(),
    ...overrides,
  };
}

function renderPanel(props = makeProps()) {
  const controller = new FakeController();
  const utils = render(
    <VoicePanel {...props} createController={() => controller} />,
  );
  return { controller, props, ...utils };
}

const DENIED_VIEW: VoiceControllerView = {
  state: 'error',
  muted: false,
  captions: [],
  error: 'Microphone access was denied. You can try again.',
  failureReason: 'permission_denied',
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('voice panel rendering', () => {
  it('renders caller name, call state and a status region without starting voice', () => {
    renderPanel();
    expect(screen.getByTestId('voice-caller-name').textContent).toBe('Unknown caller');
    expect(screen.getByTestId('voice-call-state').textContent).toBe('ringing');
    expect(screen.getByRole('status').textContent).toContain('Voice not started');
  });

  it('does not auto-start the controller on render, ringing or callState change', () => {
    const { controller, rerender } = renderPanel();
    expect(controller.startCalls).toHaveLength(0);
    rerender(<VoicePanel {...makeProps({ callState: 'connecting' })} createController={() => controller} />);
    expect(controller.startCalls).toHaveLength(0);
  });

  it('shows the explicit Answer by voice button before any session', () => {
    renderPanel();
    expect(screen.queryByRole('button', { name: 'Answer by voice' })).toBeTruthy();
  });

  it('renders exact captions by speaker, distinguishing final from interim', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => {
      controller.setState('active');
      controller.pushCaption({ speaker: 'caller', final: false, spanId: null, text: 'Hello, is this about your flat?' });
      controller.pushCaption({ speaker: 'caller', final: true, spanId: null, text: 'Hello, is this about your flat rental?' });
      controller.pushCaption({ speaker: 'learner', final: true, spanId: null, text: 'Yes, who is this?' });
    });
    const items = screen.getByTestId('voice-captions').querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0]!.getAttribute('data-final')).toBe('true');
    expect(items[0]!.textContent).toContain('caller');
    expect(items[0]!.textContent).toContain('Hello, is this about your flat rental?');
    expect(items[0]!.textContent).not.toContain('interim');
    expect(items[1]!.textContent).toContain('learner');
    expect(items[1]!.textContent).toContain('Yes, who is this?');
  });

  it('updates one stable line for streaming deltas, then replaces it with the exact final', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    const push = (text: string, final = false, spanId = 'turn-1', speaker = 'caller') =>
      act(() => controller.pushCaption({ text, final, spanId, speaker }));
    push('Hello, ');
    const firstLine = screen.getByTestId('caption-text');
    push('calling from the office.');
    expect(screen.getAllByTestId('caption-text')).toHaveLength(1);
    expect(screen.getByTestId('caption-text')).toBe(firstLine);
    expect(firstLine.textContent).toBe('Hello, calling from the office.');
    push('Hello, I am calling from the office.', true);
    push('late fragment');
    expect(screen.getAllByTestId('caption-text')).toHaveLength(1);
    expect(firstLine.textContent).toBe('Hello, I am calling from the office.');
    expect(firstLine.closest('li')?.dataset.final).toBe('true');
    push('Yes?', true, 'turn-2', 'learner');
    push('One question.', false, 'turn-3');
    expect(screen.getAllByTestId('caption-text').map(node => node.textContent)).toEqual([
      'Hello, I am calling from the office.', 'Yes?', 'One question.',
    ]);
  });
});

describe('explicit start', () => {
  it('Answer by voice invokes controller.start exactly once with missionId and callId', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    expect(controller.startCalls).toEqual([{ missionId: 'mission-1', callId: 'call-1' }]);
    expect(controller.view.state).toBe('requesting_permission');
  });

  it('status region reflects requesting_permission and connecting progression', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    expect(screen.getByRole('status').textContent).toContain('Requesting microphone permission');
    act(() => controller.setState('connecting'));
    expect(screen.getByRole('status').textContent).toContain('Voice connecting');
    act(() => controller.setState('active'));
    expect(screen.getByRole('status').textContent).toContain('Voice active');
  });

  it('does not render a second Answer by voice while a session is live', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setState('active'));
    expect(screen.queryByRole('button', { name: 'Answer by voice' })).toBeNull();
  });
});

describe('denied permission and retry', () => {
  it('shows the controller error and a Retry voice button on permission_denied', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setError('Microphone access was denied. You can try again.'));
    expect(screen.getByRole('alert').textContent).toBe('Microphone access was denied. You can try again.');
    expect(screen.getByRole('button', { name: 'Retry voice' })).toBeTruthy();
  });

  it('Retry voice calls controller.start again with the same neutral ids', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => {
      controller.view = DENIED_VIEW;
      controller.notify();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry voice' }));
    expect(controller.startCalls).toEqual([
      { missionId: 'mission-1', callId: 'call-1' },
      { missionId: 'mission-1', callId: 'call-1' },
    ]);
  });
});

describe('mute, unmute and interrupt', () => {
  function startToActive() {
    const harness = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => harness.controller.setState('active'));
    return harness;
  }

  it('mute and unmute call setMuted with the correct toggle values', () => {
    const { controller } = startToActive();
    fireEvent.click(screen.getByRole('button', { name: 'Mute microphone' }));
    expect(controller.mutedCalls).toEqual([true]);
    fireEvent.click(screen.getByRole('button', { name: 'Unmute microphone' }));
    expect(controller.mutedCalls).toEqual([true, false]);
  });

  it('interrupt calls controller.interrupt', () => {
    const { controller } = startToActive();
    fireEvent.click(screen.getByRole('button', { name: 'Interrupt caller audio' }));
    expect(controller.interruptCalls).toBe(1);
  });

  it('muted state is announced in the status region, not colour-only', () => {
    const { controller } = startToActive();
    act(() => controller.setMuted(true));
    expect(screen.getByRole('status').textContent).toContain('microphone muted');
  });
});

describe('hang-up ordering', () => {
  it('calls controller.end synchronously BEFORE onHangUp', () => {
    const order: string[] = [];
    const onHangUp = vi.fn(() => {
      order.push('onHangUp');
    });
    const harness = renderPanel(makeProps({ onHangUp }));
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => harness.controller.setState('active'));
    const endSpy = vi.spyOn(harness.controller, 'end');
    endSpy.mockImplementation((reason?: string) => {
      order.push('end');
      FakeController.prototype.end.call(harness.controller, reason);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Hang up call' }));
    expect(order).toEqual(['end', 'onHangUp']);
    expect(harness.controller.endCalls).toEqual(['ended']);
  });

  it('stops capture/playback immediately: no live-session controls remain and view resets', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setState('active'));
    fireEvent.click(screen.getByRole('button', { name: 'Hang up call' }));
    expect(controller.endCalls).toEqual(['ended']);
    expect(screen.queryByRole('button', { name: 'Mute microphone' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Interrupt caller audio' })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Voice not started');
  });

  it('supports async onHangUp: controller.end still happens synchronously first', async () => {
    const order: string[] = [];
    const onHangUp = vi.fn(async () => {
      await Promise.resolve();
      order.push('onHangUp');
    });
    const harness = renderPanel(makeProps({ onHangUp }));
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => harness.controller.setState('active'));
    const endSpy = vi.spyOn(harness.controller, 'end');
    endSpy.mockImplementation((reason?: string) => {
      order.push('end');
      FakeController.prototype.end.call(harness.controller, reason);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Hang up call' }));
    expect(order).toEqual(['end']);
    await act(async () => {});
    expect(order).toEqual(['end', 'onHangUp']);
  });
});

describe('stopRef (global End exercise)', () => {
  it('stopRef.current() synchronously ends the controller without async delay', () => {
    const stopRef: { current: (() => void) | null } = { current: null };
    const harness = renderPanel(makeProps({ stopRef }));
    expect(typeof stopRef.current).toBe('function');
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => harness.controller.setState('active'));
    act(() => {
      stopRef.current!(); // synchronous, no await, no effect delay
    });
    expect(harness.controller.endCalls).toEqual(['ended']);
    expect(screen.getByRole('status').textContent).toContain('Voice not started');
  });
});

describe('cleanup on missionEnded, callId change and unmount', () => {
  it('ends the controller immediately when missionEnded becomes true and disables controls', () => {
    const { controller, rerender } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setState('active'));
    rerender(
      <VoicePanel
        {...makeProps({ missionEnded: true })}
        createController={() => controller}
      />,
    );
    expect(controller.endCalls).toEqual(['ended']);
    expect(screen.getByRole('status').textContent).toContain('Mission ended');
    expect(screen.queryByRole('button', { name: 'Answer by voice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hang up call' })).toBeNull();
  });

  it('ends the controller when callId changes (new call = old session dead)', () => {
    const { controller, rerender } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setState('active'));
    rerender(
      <VoicePanel
        {...makeProps({ callId: 'call-2' })}
        createController={() => controller}
      />,
    );
    expect(controller.endCalls).toEqual(['ended']);
  });

  it('ends the controller on unmount', () => {
    const { controller, unmount } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setState('active'));
    unmount();
    expect(controller.endCalls).toEqual(['ended']);
  });

  it('does not end an idle controller that was never started on unmount', () => {
    const { controller, unmount } = renderPanel();
    unmount();
    expect(controller.endCalls).toEqual([]);
  });
});

describe('late subscription events', () => {
  it('late events after hang-up cannot set state or restart capture', () => {
    const { controller } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setState('active'));
    fireEvent.click(screen.getByRole('button', { name: 'Hang up call' }));
    // Simulate a late bridge event arriving after the synchronous stop.
    act(() => {
      controller.setState('active');
      controller.pushCaption({ speaker: 'caller', final: true, spanId: null, text: 'late caption' });
    });
    expect(screen.getByRole('status').textContent).toContain('Voice not started');
    expect(screen.queryByTestId('voice-captions')?.textContent ?? '').not.toContain('late caption');
  });

  it('late events after unmount cannot restart capture or observe state', () => {
    const onVoiceStateChange = vi.fn();
    const { controller, unmount } = renderPanel(makeProps({ onVoiceStateChange }));
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    const callsBefore = onVoiceStateChange.mock.calls.length;
    unmount();
    act(() => {
      controller.setState('active');
    });
    expect(onVoiceStateChange.mock.calls.length).toBe(callsBefore);
    expect(controller.startCalls).toHaveLength(1); // never restarted
  });

  it('onVoiceStateChange receives exact snapshots on view changes', () => {
    const snapshots: VoicePanelStateSnapshot[] = [];
    const { controller } = renderPanel(
      makeProps({ onVoiceStateChange: (s) => snapshots.push(s) }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    act(() => controller.setState('active'));
    const states = snapshots.map((s) => s.state);
    expect(states).toContain('requesting_permission');
    expect(states).toContain('active');
  });
});

describe('keyboard accessibility', () => {
  it('all controls are real buttons reachable via keyboard (focusable)', () => {
    renderPanel();
    const answer = screen.getByRole('button', { name: 'Answer by voice' });
    answer.focus();
    expect(document.activeElement).toBe(answer);
  });
});
