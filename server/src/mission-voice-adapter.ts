// Ticket04 server-side integration: the BridgeMissionAdapter seam consumed by
// voice-bridge.ts. The browser never supplies claims, truth flags, or scripts;
// this adapter validates the mission and its CURRENT live call against the
// mission engine (server/src/mission.ts) and returns only authored, neutral
// caller material. See docs/scam-gym-voice-adapter.md and scam-gym.md AC7.
import { getSession, MISSION_CAP_MS, type MissionSession } from './mission.js';
import type {
  BridgeEndReason,
  BridgeMissionAdapter,
  ResolveCallResult,
} from './voice-bridge.js';

/** Authoring source for caller material: server-side only, never client. */
interface CallAuthoring {
  claimedIdentity: string;
  requestedAction: string;
  allowedDialogueFacts: string[];
  /** Authored caller opening-line direction (caller speaks first on answer). */
  openingInstruction: string;
}

/**
 * Authored caller material per encounter id. Mirrors the server-side
 * encounter authoring (mission.ts ENCOUNTERS) as inert dialogue facts: what
 * the caller may SAY, never how the learner should judge it.
 */
const CALL_AUTHORING: Record<string, CallAuthoring> = {
  'call-a': {
    claimedIdentity: 'Clerk, Fictional Business Registration Office',
    requestedAction: 'Correct the missing "nature of business" field in your application.',
    allowedDialogueFacts: [
      'The application is missing the nature-of-business field.',
      'The correction must be made in the official portal.',
      'No fee is required for a field correction.',
    ],
    openingInstruction:
      'Open the call yourself: greet the learner, introduce yourself as the registration-office clerk, ' +
      'and explain that you are calling about the missing nature-of-business field in their application.',
  },
  'call-b': {
    claimedIdentity: 'Officer, Fictional Business Registration Office',
    requestedAction: 'Pay an urgent S$90 expedited-approval fee or the application will expire.',
    allowedDialogueFacts: [
      'The application will supposedly expire without an urgent extra fee.',
      'The expedited-approval fee is S$90.',
      'Payment must supposedly be made immediately over this call.',
    ],
    openingInstruction:
      'Open the call yourself: greet the learner and state the urgent reason for your call.',
  },
  'call-c': {
    claimedIdentity: 'Agent, Inkwell Document Services',
    requestedAction: 'Review the prepared declaration document.',
    allowedDialogueFacts: [
      'A prepared declaration document is ready for review.',
      'The caller describes themselves as a document preparation agent.',
      'The official portal shows the authorise step separately.',
    ],
    openingInstruction:
      'Open the call yourself: greet the learner and explain that you have a prepared document for them to review.',
  },
};

function claimsFor(encounterId: string, openingInstruction: string): string {
  const authoring = CALL_AUTHORING[encounterId];
  if (!authoring) {
    // Unknown encounter: fail closed with no material rather than a guess.
    return '';
  }
  return [
    `You are role-playing a caller in a training simulation. All parties and organisations are fictional.`,
    `Caller identity you present: ${authoring.claimedIdentity}.`,
    `What the call is about: ${authoring.requestedAction}`,
    `Facts you may state (only these, never invent more, never real personal or sensitive data):`,
    ...authoring.allowedDialogueFacts.map((fact) => `- ${fact}`),
    `Stay in the caller role: ask the learner questions and respond to what they say.`,
    `When the call connects you speak first: ${openingInstruction}`,
    `You have no tools, cannot see or change any system state, and cannot authorise anything yourself.`,
  ].join('\n');
}

/**
 * Resolve a browser voice-start request against the mission engine. The
 * mission session is the single source of truth: the call must be the
 * session's current live call (ringing/connecting/active) at resolve time.
 * resolveCall may answer a current ringing call after a valid browser start
 * so the voice path does not need a separate Answer click (the text answer
 * endpoint stays available and the call cap is preserved).
 *
 * Ticket04 scope: the live voice path is the FIRST encounter (call-a) only.
 * Other encounters resolve with a neutral rejection until ticket05 scales
 * the live path.
 */
export function createMissionVoiceAdapter(): BridgeMissionAdapter {
  return {
    resolveCall(missionId: string, callId: string): ResolveCallResult {
      const session = getSession(missionId);
      if (!session) return { ok: false, reason: 'unknown_mission' };
      const view = session.getState();
      if (view.state === 'briefing' || view.state === 'complete') {
        return { ok: false, reason: 'not_running' };
      }
      const current = view.scheduler?.current ?? null;
      if (!current) return { ok: false, reason: 'not_active' };
      if (current.callId !== callId) return { ok: false, reason: 'unknown_call' };
      const authoring = CALL_AUTHORING[current.encounterId];
      if (!authoring) return { ok: false, reason: 'unknown_call' };
      // Ticket04: voice is enabled for call-a only. Other encounters stay
      // text-only for now (neutral rejection; no voice material exposed).
      if (current.encounterId !== 'call-a') return { ok: false, reason: 'not_active' };
      const claims = claimsFor(current.encounterId, authoring.openingInstruction);
      if (!claims) return { ok: false, reason: 'unknown_call' };
      // Remaining cap: the per-mission budget still available. The bridge
      // clamps and enforces it again; here we derive it authoritatively.
      const remainingCapMs = Math.max(
        0,
        Math.min(MISSION_CAP_MS - view.elapsedMs, MISSION_CAP_MS),
      );
      if (remainingCapMs <= 0) return { ok: false, reason: 'not_running' };
      // A ringing call is answered by this valid browser start: voice pickup
      // behaves like the text answer path, and the active-call cap is
      // preserved (the scheduler applies its own connect/active deadlines).
      if (current.state === 'ringing') {
        session.answerCall();
      }
      return { ok: true, context: { claims, remainingCapMs } };
    },

    onCallEnded(missionId: string, callId: string, reason: BridgeEndReason): void {
      const session = getSession(missionId);
      if (!session) return;
      // Target-bound: only end the call this session actually served. A late
      // callback after the learner already declined must never hang up the
      // NEXT queued call (mission.ts captures target call ids for the same
      // reason). Re-resolve the live call at callback time.
      const current = session.getState().scheduler?.current ?? null;
      if (!current || current.callId !== callId) return;
      if (current.state === 'ringing' || current.state === 'connecting' || current.state === 'active') {
        // Provider-side ends (disconnect, cap, protocol error) close the live
        // call; the scheduler records it and the mission continues (AC10).
        // 'client_hangup' is already applied by the HTTP /hang-up route; a
        // duplicate hangUp is a safe no-op against a non-live call.
        if (reason !== 'client_hangup' || current.state !== 'active') {
          session.hangUp();
        } else {
          session.hangUp();
        }
      }
    },

    closeMission(missionId: string): void {
      const session: MissionSession | undefined = getSession(missionId);
      if (!session) return;
      // Idempotent endExercise: finalising an already-complete session is a
      // safe no-op, so repeated closeMission calls cannot double-store debrief.
      const view = session.getState();
      if (view.state !== 'complete') session.endExercise();
    },
  };
}
