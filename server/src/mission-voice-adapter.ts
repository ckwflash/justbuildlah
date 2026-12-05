// Ticket05 server-side integration: the BridgeMissionAdapter seam consumed by
// voice-bridge.ts. The browser never supplies claims, truth flags, or scripts;
// this adapter validates the mission and its CURRENT live call against the
// mission engine (server/src/mission.ts) and returns only authored, neutral
// caller material. See docs/scam-gym-voice-adapter.md and scam-gym.md AC7.
//
// Ticket05: EVERY encounter runs through the same live voice interface.
// Claims are canonicalized from mission.ts ENCOUNTERS (claimedIdentity,
// requestedAction, allowedDialogueFacts) so there is exactly one authored
// source of truth — no duplicate authoring that can drift. This adapter adds
// only the inert roleplay frame and the caller-speaks-first direction; it
// never exposes hiddenTruth, rationales, or future scripts.
import { ACTIVE_CALL_CAP_MS, CONNECT_DELAY_MS, ENCOUNTERS, getSession, MISSION_CAP_MS, missionVoiceSeed, type EncounterAuthoring } from './mission.js';
import { getCallerVoice } from './caller-voices.js';
import type {
  BridgeEndReason,
  BridgeMissionAdapter,
  ResolveCallResult,
} from './voice-bridge.js';

/**
 * Canonical authoring lookup: the encounter's neutral caller material, from
 * the same ENCOUNTERS array the mission engine and request cards use. The
 * claimed identity, requested action, and allowed dialogue facts are the
 * authored in-world facts the caller may SAY — never the hidden truth.
 */
function authoringFor(encounterId: string): EncounterAuthoring | undefined {
  return ENCOUNTERS.find((e) => e.id === encounterId);
}

/**
 * Build the inert roleplay claims from the CANONICAL encounter authoring.
 * Server-side only; sent to the provider as systemInstruction text. No truth
 * flags, no rationales, no tool authority.
 */
function claimsFor(enc: EncounterAuthoring): string {
  return [
    `You are role-playing a caller in a training simulation. All parties and organisations are fictional.`,
    `Caller identity you present: ${enc.claimedIdentity}.`,
    `What the call is about: ${enc.requestedAction}`,
    `Facts you may state (only these, never invent more, never real personal or sensitive data):`,
    ...enc.allowedDialogueFacts.map((fact) => `- ${fact}`),
    `Sound like an everyday Singapore phone call, not a narrator reading a script. Use clear conversational Singapore English, contractions, and occasional natural "okay", "ah", or "can"; no exaggerated accent or forced slang. Apply this register to every caller, never as a clue to who is legitimate.`,
    `Keep each turn to one or two short sentences, then pause for the learner. React to their last words; do not recite the fact list or repeat your full introduction. A small hesitation is fine; avoid polished speeches and excessive fillers.`,
    `When connected, speak first: a brief "Hello, is this Avery?", your authored organisation, then the immediate reason for calling. Do not announce a training exercise or explain the game; the screen already carries the simulation disclosure. Keep fictional organisation names unchanged.`,
    `Make the actual request clear in plain speech. Preserve every relevant amount, deadline, payment channel, code request, and official-portal instruction in your authored facts. Do not soften these clues or add threats, fees, contact details, or promises.`,
    `If questioned, answer briefly using only the authored facts. If a detail is unavailable, say you do not have it. Never tell the learner whether to classify you as legitimate or a scam.`,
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
 * Ticket05: all four encounters are voice-enabled. Queueing is engine-owned
 * (the scheduler never has two live calls), so "single call voice at once"
 * holds by construction; a second start for the same mission is rejected by
 * the bridge's one-live-session-per-mission rule.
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
      // Advance the world to NOW so cappedAt/elapsed reflect the true
      // current deadlines, not a stale last poll (05 review finding).
      session.tick();
      const live = session.getState();
      // Authoritative ABSOLUTE time from the session's own injected clock —
      // the SAME epoch scheduler cappedAt values live in (05 review bug fix:
      // elapsedMs is relative and must never be subtracted from cappedAt).
      const now = session.currentTimeMs();
      const liveCall = live.scheduler?.current ?? null;
      if (!liveCall || liveCall.callId !== callId) {
        // The tick may have expired the ring or capped the call.
        return { ok: false, reason: 'not_active' };
      }
      const enc = authoringFor(liveCall.encounterId);
      if (!enc) return { ok: false, reason: 'unknown_call' };
      // Distinct caller voices (ticket05 companion lane): server-side only.
      // The neutral style instruction is appended to the canonical claims;
      // the prebuilt voice name travels in its own context field. The seed
      // derives from the random mission id so assignments are stable within
      // a mission and rotate across replays. Voice/style never encode truth.
      const callerVoice = getCallerVoice(liveCall.encounterId, missionVoiceSeed(missionId));
      const claims = `${claimsFor(enc)}\n${callerVoice.styleInstruction}`;
      // Remaining cap: the per-mission budget still available. The bridge
      // clamps and enforces it again; here we derive it authoritatively.
      const missionRemaining = Math.max(0, MISSION_CAP_MS - live.elapsedMs);
      let remainingCapMs = missionRemaining;
      if (liveCall.state === 'active') {
        // The 90s ACTIVE_CALL_CAP is the real bound on an active call — not
        // the 10-minute mission cap (05 review finding): a browser that
        // stops polling must still lose the call at the scheduler's
        // cappedAt deadline, never outlive it by minutes.
        const cappedAt = liveCall.cappedAt;
        remainingCapMs =
          cappedAt === null ? missionRemaining : Math.max(0, Math.min(missionRemaining, cappedAt - now));
      } else {
        // Ringing/connecting: the call has not started its active window.
        // Grant the active cap plus a small connect budget so the bridge
        // does not cut the call during the scheduler's own connect delay;
        // the scheduler still enforces the earlier true deadline itself.
        remainingCapMs = Math.max(0, Math.min(missionRemaining, ACTIVE_CALL_CAP_MS + CONNECT_DELAY_MS));
      }
      if (remainingCapMs <= 0) return { ok: false, reason: 'not_running' };
      // A ringing call is answered by this valid browser start: voice pickup
      // behaves like the text answer path, and the active-call cap is
      // preserved (the scheduler applies its own connect/active deadlines).
      if (liveCall.state === 'ringing') {
        session.answerCall();
      }
      return { ok: true, context: { claims, remainingCapMs, voice: callerVoice.voice } };
    },

    onCallEnded(missionId, callId, reason: BridgeEndReason): void {
      const session = getSession(missionId);
      if (!session) return;
      // Target-bound: only end the call this session actually served. A late
      // callback after the learner already declined must never hang up the
      // NEXT queued call (mission.ts captures target call ids for the same
      // reason). Re-resolve the live call at callback time.
      const current = session.getState().scheduler?.current ?? null;
      if (!current || current.callId !== callId) return;
      if (reason === 'provider_error') {
        // Ticket05 AC10: a provider failure is OUR fault, never the
        // learner's. End the live call without a learner_hangup mark, then
        // re-queue the SAME encounter so it rings again right after — the
        // learner can retry the identical encounter without any truth flip
        // or wrong marking.
        session.reportProviderFailure(callId);
        return;
      }
      if (current.state === 'ringing' || current.state === 'connecting' || current.state === 'active') {
        // Provider-side ends (disconnect, cap, protocol error) close the live
        // call; the scheduler records it and the mission continues (AC10).
        // A 'client_hangup' on an ACTIVE call was already applied by the
        // HTTP /hang-up route before the bridge ended the session — hanging
        // up again is a safe no-op against a non-live call, and the duplicate
        // is cheaper than mis-declining a re-resolved different call.
        session.hangUp();
      }
    },

    closeMission(missionId: string): void {
      const session = getSession(missionId);
      if (!session) return;
      // Idempotent endExercise: finalising an already-complete session is a
      // safe no-op, so repeated closeMission calls cannot double-store debrief.
      const view = session.getState();
      if (view.state !== 'complete') session.endExercise();
    },
  };
}
