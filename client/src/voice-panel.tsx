// Ticket04 React voice panel: the explicit "Answer by voice" UI surface.
//
// This component owns NO voice lifecycle logic of its own — every mic,
// permission, socket and playback decision is delegated to the injected
// VoiceController (client/src/voice-controller.ts). The panel:
//
//  - NEVER starts capture automatically (not on render, not on ringing,
//    not on callState/prop changes). Capture starts only when the user
//    presses the explicit "Answer by voice" button, which calls
//    controller.start({ missionId, callId }). The controller requests
//    microphone permission first and only opens the backend WS after the
//    grant, so the backend never sees the call before consent.
//  - Hang up ends the controller SYNCHRONOUSLY (mic tracks, playback and
//    socket teardown) BEFORE invoking the external (possibly async)
//    onHangUp callback — no effect-only async delay on the stop path.
//  - When missionEnded becomes true, when callId changes, or on unmount,
//    the controller is ended immediately and its late subscription events
//    can no longer set state or restart capture (session-token gate).
//  - Exposes an optional stopRef prop so a parent's global "End exercise"
//    button can trigger the same synchronous controller cleanup directly,
//    without going through an effect.
//  - The callId prop is the NEUTRAL scheduler.callId — it is passed to the
//    controller verbatim and is never treated as ground truth about the
//    caller. No secret or hidden caller tags are rendered or inferred;
//    only the callerName display string given by the parent is shown.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  VoiceController,
  type VoiceControllerView,
  type VoiceFailureReason,
  type VoiceStartOptions,
} from './voice-controller';
import { CallerAvatar } from './caller-avatar';

/** Presentation only: join streaming deltas; final text stays exact. */
function captionLines(captions: VoiceControllerView['captions']): VoiceControllerView['captions'] {
  const lines: VoiceControllerView['captions'] = [];
  for (const caption of captions) {
    let index = caption.spanId
      ? lines.findIndex(line => line.spanId === caption.spanId && line.speaker === caption.speaker)
      : -1;
    if (!caption.spanId) {
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]!;
        if (!line.final && line.spanId === null && line.speaker === caption.speaker) { index = i; break; }
      }
    }
    const previous = lines[index];
    if (!previous) {
      lines.push({ ...caption });
    } else if (!previous.final) {
      // The wire sends interim deltas and an authoritative full final span.
      const text = caption.final ? caption.text : previous.text + caption.text;
      if (text.length <= 4000) lines[index] = { ...caption, text };
    }
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Public prop API
// ---------------------------------------------------------------------------

/** Minimal structural surface the panel needs; the real VoiceController satisfies it. */
export interface VoicePanelController {
  getView(): VoiceControllerView;
  subscribe(listener: () => void): () => void;
  start(options: VoiceStartOptions): Promise<void>;
  setMuted(muted: boolean): void;
  interrupt(): void;
  end(reason?: VoiceFailureReason): void;
}

/** Injectable factory (tests pass a faithful fake; production uses the real controller). */
export type VoicePanelControllerFactory = () => VoicePanelController;

/** User-safe snapshot forwarded to the parent on every voice view change. */
export type VoicePanelStateSnapshot = VoiceControllerView;

export interface VoicePanelProps {
  missionId: string;
  /** Neutral scheduler call id; never truth, passed verbatim to the controller. */
  callId: string;
  /** Display-only caller label; no hidden or secret tags are attached. */
  callerName: string;
  /** Optional opaque encounter ID for the static caller avatar (avatars lane).
   * Maps to a pre-generated friendly portrait; unknown IDs get the neutral
   * fallback. Carries NO truth — every caller looks equally friendly/goofy. */
  encounterId?: string | null;
  /** Scheduler call state string (e.g. 'ringing' | 'connected'); display only. */
  callState: string;
  /** When true the voice session is force-ended and controls are disabled. */
  missionEnded: boolean;
  /** External hang-up; called AFTER the synchronous controller.end(). May be async. */
  onHangUp: () => void | Promise<void>;
  /** Optional observer of every controller view change (gated on cleanup). */
  onVoiceStateChange?: (snapshot: VoicePanelStateSnapshot) => void;
  /** Optional injectable controller factory (defaults to the real VoiceController). */
  createController?: VoicePanelControllerFactory;
  /** Optional parent ref holding a synchronous stop() for a global End button. */
  stopRef?: { current: (() => void) | null };
}

const IDLE_VIEW: VoiceControllerView = {
  state: 'idle',
  muted: false,
  captions: [],
  error: null,
  failureReason: null,
};

const defaultControllerFactory: VoicePanelControllerFactory = () => new VoiceController();

function stateLabel(view: VoiceControllerView): string {
  switch (view.state) {
    case 'idle':
      return 'Voice not started';
    case 'requesting_permission':
      return 'Requesting microphone permission…';
    case 'connecting':
      return 'Voice connecting…';
    case 'active':
      return view.muted ? 'Voice active (microphone muted)' : 'Voice active';
    case 'ended':
      return 'Voice ended';
    case 'error':
      return 'Voice error';
  }
}

function canAnswer(view: VoiceControllerView): boolean {
  return view.state === 'idle' || view.state === 'ended';
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function VoicePanel({
  missionId,
  callId,
  callerName,
  encounterId,
  callState,
  missionEnded,
  onHangUp,
  onVoiceStateChange,
  createController,
  stopRef,
}: VoicePanelProps) {
  const [view, setView] = useState<VoiceControllerView>(IDLE_VIEW);

  const controllerRef = useRef<VoicePanelController | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  // Session token: incremented on every synchronous stop. Subscription
  // callbacks capture the token at attach time; a late event carrying a
  // stale token can never set state or restart capture.
  const sessionRef = useRef(0);
  const onVoiceStateChangeRef = useRef(onVoiceStateChange);
  onVoiceStateChangeRef.current = onVoiceStateChange;

  const applyView = useCallback((next: VoiceControllerView, session: number) => {
    if (sessionRef.current !== session) return; // late event from an ended session
    setView(next);
    onVoiceStateChangeRef.current?.(next);
  }, []);

  /** Synchronous stop: unsubscribes, controller.end(), resets local view. */
  const stopVoice = useCallback(() => {
    const controller = controllerRef.current;
    sessionRef.current += 1;
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    controllerRef.current = null;
    if (controller) controller.end('ended'); // synchronous teardown of mic/playback/socket
    setView(IDLE_VIEW);
  }, []);

  // Global End-exercise hook: parent can invoke stopRef.current() to run the
  // same synchronous cleanup as the panel's own hang-up button.
  useEffect(() => {
    if (!stopRef) return;
    stopRef.current = stopVoice;
    return () => {
      stopRef.current = null;
    };
  }, [stopRef, stopVoice]);

  // Lifecycle cleanup: end the controller immediately when missionEnded flips
  // true, when callId changes, or on unmount. Never auto-starts anything.
  useEffect(() => {
    if (missionEnded) stopVoice();
    return stopVoice;
  }, [missionEnded, callId, stopVoice]);

  const ensureController = useCallback((): VoicePanelController => {
    const existing = controllerRef.current;
    if (existing) return existing;
    const controller = (createController ?? defaultControllerFactory)();
    const session = sessionRef.current;
    const unsubscribe = controller.subscribe(() => applyView(controller.getView(), session));
    unsubscribeRef.current = unsubscribe;
    controllerRef.current = controller;
    return controller;
  }, [applyView, createController]);

  /** Explicit user action only. The controller asks for mic permission and
   * opens the backend only after the grant; the panel never pre-approves. */
  const handleAnswer = useCallback(() => {
    if (missionEnded) return;
    const controller = ensureController();
    applyView(controller.getView(), sessionRef.current);
    void controller.start({ missionId, callId }).catch(() => {
      /* controller reports failures through its view; nothing to do here */
    });
  }, [applyView, callId, ensureController, missionId, missionEnded]);

  const handleHangUp = useCallback(() => {
    // 1. Synchronous controller cleanup first (mic + playback + socket stop now).
    stopVoice();
    // 2. External async hang-up only after the synchronous stop completed.
    void onHangUp();
  }, [onHangUp, stopVoice]);

  const handleMuteToggle = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.setMuted(!controller.getView().muted);
  }, []);

  const handleInterrupt = useCallback(() => {
    controllerRef.current?.interrupt();
  }, []);

  const hasSession = view.state !== 'idle';
  const canMute = view.state === 'connecting' || view.state === 'active';
  const showAnswer = !missionEnded && canAnswer(view);
  const showError = view.state === 'error' && view.error !== null;
  const showRetry = !missionEnded && view.state === 'error';

  return (
    <section aria-label="Voice panel">
      <h3>Voice call</h3>
      <CallerAvatar
        encounterId={encounterId}
        callerName={callerName}
        ringing={callState === 'ringing'}
      />
      <p>
        Caller: <span data-testid="voice-caller-name">{callerName}</span>
      </p>
      <p>
        Status: <span data-testid="voice-call-state">{callState}</span>
      </p>
      <p role="status" aria-live="polite" data-testid="voice-status">
        {missionEnded ? 'Mission ended' : stateLabel(view)}
      </p>

      {missionEnded ? (
        <p>Call closed.</p>
      ) : (
        <>
          {showAnswer ? (
            <button type="button" onClick={handleAnswer} aria-label="Answer by voice">
              Answer by voice
            </button>
          ) : null}
          {showRetry ? (
            <button type="button" onClick={handleAnswer} aria-label="Retry voice">
              Retry voice
            </button>
          ) : null}
          {canMute ? (
            <button
              type="button"
              onClick={handleMuteToggle}
              aria-label={view.muted ? 'Unmute microphone' : 'Mute microphone'}
              aria-pressed={view.muted}
            >
              {view.muted ? 'Unmute' : 'Mute'}
            </button>
          ) : null}
          {view.state === 'active' ? (
            <button type="button" onClick={handleInterrupt} aria-label="Interrupt caller audio">
              Interrupt
            </button>
          ) : null}
          {hasSession ? (
            <button type="button" onClick={handleHangUp} aria-label="Hang up call">
              Hang up
            </button>
          ) : null}
        </>
      )}

      {showError ? (
        <p role="alert" data-testid="voice-error">
          {view.error}
        </p>
      ) : null}

      <div>
        <h4>Captions</h4>
        <ul aria-label="Live captions" aria-live="polite" data-testid="voice-captions">
          {captionLines(view.captions).map((caption, index) => (
            <li key={index} data-final={caption.final ? 'true' : 'false'} data-span-id={caption.spanId ?? undefined}>
              <span data-testid="caption-speaker">{caption.speaker ?? 'unknown'}</span>
              {': '}
              <span data-testid="caption-text">{caption.text}</span>
              {caption.final ? null : ' …'}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default VoicePanel;
