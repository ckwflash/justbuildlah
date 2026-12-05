// Avatars lane tests: CallerAvatar static ID map, panel render + prop pass.
// All controller/panel behaviour tests live in tests/voice-panel.test.tsx
// (24 tests) and tests/voice-controller.test.ts (26 tests) and must stay
// untouched — this file only ADDS coverage for the avatar lane.
import { describe, expect, it, afterEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import { CallerAvatar, avatarSrcForEncounter } from '../client/src/caller-avatar';
import { VoicePanel } from '../client/src/voice-panel';
import type { VoicePanelController, VoicePanelControllerFactory } from '../client/src/voice-panel';
import type { VoiceControllerView, VoiceFailureReason, VoiceStartOptions } from '../client/src/voice-controller';

// --- avatarSrcForEncounter: opaque ID → static path map -------------------

describe('avatarSrcForEncounter static map', () => {
  it('maps the four known encounter IDs to caller-a..d static paths', () => {
    expect(avatarSrcForEncounter('call-a')).toBe('/avatars/caller-a.webp');
    expect(avatarSrcForEncounter('call-b')).toBe('/avatars/caller-b.webp');
    expect(avatarSrcForEncounter('call-c')).toBe('/avatars/caller-c.webp');
    expect(avatarSrcForEncounter('call-d')).toBe('/avatars/caller-d.webp');
  });

  it('falls back to the neutral portrait for unknown, empty or missing IDs', () => {
    expect(avatarSrcForEncounter('call-zzz')).toBe('/avatars/caller-neutral.webp');
    expect(avatarSrcForEncounter('')).toBe('/avatars/caller-neutral.webp');
    expect(avatarSrcForEncounter(null)).toBe('/avatars/caller-neutral.webp');
    expect(avatarSrcForEncounter(undefined)).toBe('/avatars/caller-neutral.webp');
  });
});

// --- CallerAvatar rendering ------------------------------------------------

describe('CallerAvatar component', () => {
  afterEach(cleanup);

  it('renders an img with the fictional-portrait alt (never a truth cue or answer label)', () => {
    render(<CallerAvatar encounterId="call-a" callerName="Registration desk" />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('src')).toBe('/avatars/caller-a.webp');
    expect(img.getAttribute('alt')).toBe('Fictional caller portrait');
  });

  it('marks the ringing state with data-ringing for the bounce animation', () => {
    const { rerender } = render(<CallerAvatar encounterId="call-b" ringing />);
    expect(screen.getByTestId('caller-avatar').getAttribute('data-ringing')).toBe('true');
    rerender(<CallerAvatar encounterId="call-b" ringing={false} />);
    expect(screen.getByTestId('caller-avatar').getAttribute('data-ringing')).toBe('false');
  });

  it('shows the caller name and omits the name element when absent', () => {
    const { unmount } = render(<CallerAvatar encounterId="call-c" callerName="Doc provider" />);
    expect(screen.getByTestId('caller-avatar-name').textContent).toBe('Doc provider');
    unmount();
    render(<CallerAvatar encounterId="call-c" />);
    expect(screen.queryByTestId('caller-avatar-name')).toBeNull();
  });
});

// --- VoicePanel integration: optional encounterId renders the avatar -------

// Faithful minimal fake controller (same shape as the one in voice-panel tests).
const IDLE_VIEW: VoiceControllerView = {
  state: 'idle',
  muted: false,
  captions: [],
  error: null,
  failureReason: null,
};

function makeFakeController(): VoicePanelController {
  const listeners = new Set<() => void>();
  let view: VoiceControllerView = IDLE_VIEW;
  return {
    getView: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start(_options: VoiceStartOptions) {
      view = { ...IDLE_VIEW, state: 'connecting' };
      listeners.forEach((l) => l());
    },
    setMuted(muted: boolean) {
      view = { ...view, muted };
      listeners.forEach((l) => l());
    },
    interrupt() {},
    end(_reason?: VoiceFailureReason) {
      view = { ...IDLE_VIEW, state: 'ended' };
      listeners.forEach((l) => l());
    },
  };
}

const factory: VoicePanelControllerFactory = () => makeFakeController();

const baseProps = {
  missionId: 'm1',
  callId: 'call-1',
  callerName: 'Registration desk',
  callState: 'ringing',
  missionEnded: false,
  onHangUp: () => undefined,
  createController: factory,
};

describe('VoicePanel with optional encounterId', () => {
  afterEach(cleanup);

  it('renders the caller avatar with the mapped static path and the ringing class', () => {
    render(<VoicePanel {...baseProps} encounterId="call-a" />);
    const avatar = screen.getByTestId('caller-avatar');
    expect(avatar.getAttribute('data-ringing')).toBe('true'); // callState === 'ringing'
    const img = within(avatar).getByRole('img');
    expect(img.getAttribute('src')).toBe('/avatars/caller-a.webp');
    expect(img.getAttribute('alt')).toBe('Fictional caller portrait');
  });

  it('uses the neutral fallback for an unknown encounterId and never breaks', () => {
    render(<VoicePanel {...baseProps} encounterId="call-unknown" />);
    expect(within(screen.getByTestId('caller-avatar')).getByRole('img').getAttribute('src')).toBe('/avatars/caller-neutral.webp');
  });

  it('still renders fine without the optional prop (no avatar breakage, old props intact)', () => {
    render(<VoicePanel {...baseProps} />);
    expect(within(screen.getByTestId('caller-avatar')).getByRole('img').getAttribute('src')).toBe('/avatars/caller-neutral.webp');
    // All pre-existing panel testids and aria labels remain.
    expect(screen.getByTestId('voice-status').textContent).toBe('Voice not started');
    expect(screen.getByRole('button', { name: 'Answer by voice' })).toBeTruthy();
    expect(screen.getByTestId('voice-caller-name').textContent).toBe('Registration desk');
  });

  it('does not auto-start voice on render (explicit start only, even with avatar)', () => {
    let starts = 0;
    const controller = makeFakeController();
    const origStart = controller.start.bind(controller);
    controller.start = async (o: VoiceStartOptions) => {
      starts += 1;
      await origStart(o);
    };
    render(<VoicePanel {...baseProps} createController={() => controller} encounterId="call-d" />);
    expect(starts).toBe(0);
  });
});
