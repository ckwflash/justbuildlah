// Controllable-clock call scheduler for Scam Gym ticket 03.
//
// Pure, standalone, dependency-free: no real timers, no I/O, no coupling to
// the mission engine. The mission engine (or a future integration) advances
// time by calling tick(now) with its own clock values, so tests are fully
// deterministic without fake timers.
//
// Privacy boundary (AC7): this module accepts only neutral encounter ids and
// timestamps — never hidden truth, scripts, or rationales. Public state
// exposes only already delivered / current call info; queued (future)
// encounter ids stay private until they ring.
//
// Lifecycle (scam-gym.md:141): call states are ringing, connecting, active,
// ended. At most one call is ringing/connecting/active at a time; every
// other call queues. Ending the exercise is idempotent and takes priority
// over pending calls; late events after end are ignored. A missed call is
// retained as history, never silently lost (AC4).

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type CallState = 'ringing' | 'connecting' | 'active' | 'ended';

export type CallEndReason =
  | 'learner_hangup'
  | 'missed_ring_timeout'
  | 'duration_cap'
  | 'mission_cap'
  | 'exercise_ended'
  | 'provider_failure';

export type MissionEndReason = 'mission_cap' | 'exercise_ended';

/** Neutral per-call history record: no truth, no script, no rationale. */
export interface PublicCallInfo {
  callId: string;
  encounterId: string;
  displayLabel: string;
  state: CallState;
  answered: boolean;
  /** True when the learner never picked up before the ring timeout. */
  missed: boolean;
  endReason: CallEndReason | null;
  /** Conversation length, null if the call was never connected. */
  durationMs: number | null;
}

export interface CurrentCallView {
  callId: string;
  encounterId: string;
  displayLabel: string;
  state: Exclude<CallState, 'ended'>;
  /** Elapsed ms since ring start, as of the last tick(now). */
  elapsedSinceRingMs: number;
  /** When the ringing call will be missed if it keeps ringing. */
  missedAt: number | null;
  /** When the active call will hit the duration cap. */
  cappedAt: number | null;
}

/**
 * Public scheduler state. Only already-delivered / current call info appears
 * here; queued encounter ids are never included (privacy, AC7).
 */
export interface CallSchedulerView {
  /** Null when nothing is ringing, connecting, or active. */
  current: CurrentCallView | null;
  /** All calls that have already rung, in ring order. */
  calls: PublicCallInfo[];
  /** How many calls are still queued (count only — no future ids). */
  queuedCount: number;
  /** Terminal: once true, every late event is ignored. */
  ended: boolean;
  missionEndedAt: number | null;
  missionEndReason: MissionEndReason | null;
}

/** Neutral events the mission engine can log or forward to the client. */
export type SchedulerEvent =
  | { type: 'call_ringing'; at: number; callId: string; encounterId: string; displayLabel: string }
  | { type: 'call_connecting'; at: number; callId: string; encounterId: string }
  | { type: 'call_connected'; at: number; callId: string; encounterId: string }
  | { type: 'call_missed'; at: number; callId: string; encounterId: string }
  | { type: 'call_ended'; at: number; callId: string; encounterId: string; reason: CallEndReason }
  | { type: 'mission_ended'; at: number; reason: MissionEndReason };

/** One scheduled incoming call. Neutral ids only — no truth here. */
export interface ScheduledCall {
  /** Unique neutral encounter id (e.g. 'call-a'); encodes no truth. */
  encounterId: string;
  /** Neutral display name shown to the learner. */
  displayLabel: string;
  /** Earliest time this call may ring; undefined = as soon as free. */
  availableFromMs?: number;
}

export interface CallSchedulerOptions {
  /** Unanswered calls become missed after this long (default 20_000). */
  ringTimeoutMs?: number;
  /** Per-call hard duration cap once connected (default 90_000). */
  maxCallDurationMs?: number;
  /** Mission-wide cap from the first tick (default 600_000 = ten minutes). */
  missionCapMs?: number;
  /** Time in 'connecting' before the call becomes active (default 1_000). */
  connectDelayMs?: number;
}

const DEFAULTS: Required<CallSchedulerOptions> = {
  ringTimeoutMs: 20_000,
  maxCallDurationMs: 90_000,
  missionCapMs: 600_000,
  connectDelayMs: 1_000,
};

/**
 * Validates timing options: every bound must be finite; caps and the ring
 * timeout must be strictly positive so deadlines can never be disabled by
 * a bad value; the connect delay may be zero.
 */
function requireFinitePositive(name: string, value: number | undefined, allowZero = false): void {
  if (value === undefined) return;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CallSchedulerError(`${name} must be a finite number`);
  }
  if (allowZero ? value < 0 : value <= 0) {
    throw new CallSchedulerError(`${name} must be ${allowZero ? 'non-negative' : 'positive'}`);
  }
}

export class CallSchedulerError extends Error {}

// ---------------------------------------------------------------------------
// Scheduler
// ---------------------------------------------------------------------------

interface InternalCall {
  callId: string;
  encounterId: string;
  displayLabel: string;
  state: CallState;
  rangAt: number;
  /** Set on the answer input; the connecting phase starts here. */
  answeredAt: number | null;
  /** Set when connecting completes and the conversation starts. */
  connectedAt: number | null;
  endedAt: number | null;
  endReason: CallEndReason | null;
  answered: boolean;
  missed: boolean;
}

/**
 * Deterministic, controllable-clock scheduler.
 *
 * Every transition happens inside tick(now) or an explicit learner input,
 * ordered by the monotonic clock this class keeps internally (time never
 * rewinds; a stale `now` is clamped to the last seen value).
 */
export class CallScheduler {
  private readonly opts: Required<CallSchedulerOptions>;
  private readonly schedule: ScheduledCall[];
  private readonly calls: InternalCall[] = [];
  private nextQueueIndex = 0;
  private lastNow: number;
  private missionEnd: { at: number; reason: MissionEndReason } | null = null;
  private events: SchedulerEvent[] = [];

  constructor(schedule: ScheduledCall[], options: CallSchedulerOptions = {}) {
    if (schedule.length === 0) {
      throw new CallSchedulerError('schedule must contain at least one call');
    }
    const seen = new Set<string>();
    for (const c of schedule) {
      if (typeof c.encounterId !== 'string' || c.encounterId.length === 0) {
        throw new CallSchedulerError('each scheduled call needs a non-empty encounterId');
      }
      if (seen.has(c.encounterId)) {
        throw new CallSchedulerError(`duplicate encounterId: ${c.encounterId}`);
      }
      seen.add(c.encounterId);
      if (typeof c.displayLabel !== 'string' || c.displayLabel.length === 0) {
        throw new CallSchedulerError('each scheduled call needs a non-empty displayLabel');
      }
    }
    this.schedule = schedule.map((c) => ({ ...c }));
    requireFinitePositive('ringTimeoutMs', options.ringTimeoutMs);
    requireFinitePositive('maxCallDurationMs', options.maxCallDurationMs);
    requireFinitePositive('missionCapMs', options.missionCapMs);
    requireFinitePositive('connectDelayMs', options.connectDelayMs, true);
    for (const c of schedule) {
      requireFinitePositive(`availableFromMs (${c.encounterId})`, c.availableFromMs, true);
    }
    this.opts = { ...DEFAULTS, ...options };
    // The clock starts at the first observed time value.
    this.lastNow = Number.NEGATIVE_INFINITY;
  }

  // -- time -----------------------------------------------------------------

  /**
   * Advance the clock to `now` and apply every time-driven transition in
   * priority order: mission cap, ring timeouts, connecting -> active,
   * per-call duration cap, delivery of newly due queue entries.
   * Returns the resulting public view.
   */
  tick(now: number): CallSchedulerView {
    const t = this.sanitizeTime(now);
    this.enforceDeadlines(t);
    this.deliverDue(t);
    return this.view();
  }

  // -- learner inputs -------------------------------------------------------

  /**
   * Answer the ringing call. Returns false if nothing is ringing.
   * Clock-enforced deadlines always win: a call whose ring timeout has
   * already passed (even with no prior tick) is missed first, so a late
   * answer can never resurrect it.
   */
  answer(now: number): boolean {
    const t = this.sanitizeTime(now);
    if (this.missionEnd) return false;
    this.enforceDeadlines(t);
    const current = this.currentCall();
    if (!current || current.state !== 'ringing') return false;
    current.state = 'connecting';
    current.answeredAt = t;
    current.answered = true;
    this.events.push({ type: 'call_connecting', at: t, callId: current.callId, encounterId: current.encounterId });
    // Connecting may complete immediately if connectDelayMs has elapsed.
    if (this.opts.connectDelayMs === 0) this.activate(current, t);
    return true;
  }

  /**
   * Hang up the current call. Works from ringing (decline), connecting, or
   * active. Deadlines are enforced first: at the mission cap the call ends
   * with reason 'mission_cap' and this input becomes a no-op. Returns false
   * if there is nothing to hang up or the mission already ended.
   */
  hangUp(now: number): boolean {
    const t = this.sanitizeTime(now);
    if (this.missionEnd) return false;
    // Capture the intended target, enforce the clock, then act only if that
    // same call is still current — a deadline transition must not be
    // overridden by the learner input, and the input must never land on a
    // different call.
    const target = this.currentCall();
    if (!target) return false;
    this.enforceDeadlines(t);
    if (this.missionEnd || this.currentCall() !== target) return false;
    if (target.state === 'ringing') target.missed = true; // declined while ringing
    this.endCall(target, t, 'learner_hangup');
    return true;
  }

  /**
   * Idempotent exercise end (AC11): takes priority over pending calls,
   * stops any live conversation, and drops the queue. Late events after
   * this are ignored by every mutator.
   */
  endExercise(now: number, reason: MissionEndReason = 'exercise_ended'): CallSchedulerView {
    const t = this.sanitizeTime(now);
    if (this.missionEnd) return this.view();
    this.missionEnd = { at: t, reason };
    const current = this.currentCall();
    if (current) this.endCall(current, t, 'exercise_ended');
    this.events.push({ type: 'mission_ended', at: t, reason });
    return this.view();
  }

  /**
   * Provider failure (AC10): close the affected call and continue the
   * mission. Never marks the learner wrong; the call simply ends.
   */
  providerFailure(now: number, callId?: string): boolean {
    const t = this.sanitizeTime(now);
    if (this.missionEnd) return false;
    const target = callId ? this.calls.find((c) => c.callId === callId) : this.currentCall();
    if (!target || target.state === 'ended') return false;
    // Deadlines first: at the mission cap the call ends with reason
    // 'mission_cap', not 'provider_failure'. Re-fetch afterwards: TS cannot
    // model the state mutation inside enforceDeadlines, so the earlier
    // guard's narrowing stays stale.
    this.enforceDeadlines(t);
    if (this.missionEnd) return false;
    const current = this.currentCall();
    if (!current || current.callId !== target.callId || current.state === 'ended') return false;
    this.endCall(current, t, 'provider_failure');
    return true;
  }

  /**
   * Re-queue an encounter whose voice session failed on OUR side (provider
   * error), so the learner can retry the SAME encounter: the call is
   * delivered again as soon as the line is free, keeping its neutral id and
   * label (ticket05 AC10 — a provider failure never marks the learner wrong
   * nor skips an encounter). The original ended call keeps its
   * 'provider_failure' end reason in the history; the re-queued delivery
   * gets a FRESH call id, exactly like any other ring. Idempotent per
   * encounter: re-queueing while the same encounter is already pending or
   * live is a no-op. Returns false if the mission has ended or the
   * encounter is not part of the schedule.
   */
  requeueEncounter(now: number, encounterId: string): boolean {
    const t = this.sanitizeTime(now);
    if (this.missionEnd) return false;
    const entry = this.schedule.find((c) => c.encounterId === encounterId);
    if (!entry) return false;
    const pending =
      this.nextQueueIndex < this.schedule.length &&
      this.schedule[this.nextQueueIndex]!.encounterId === encounterId;
    const live = this.currentCall()?.encounterId === encounterId;
    if (pending || live) return false;
    // Drop it into the queue directly after the not-yet-delivered entries so
    // undelivered encounters keep their relative order and the retry rings
    // right after the current call finishes.
    this.schedule.splice(this.nextQueueIndex, 0, { ...entry, availableFromMs: t });
    return true;
  }

  // -- queries --------------------------------------------------------------

  /** Call id of the live call (ringing/connecting/active), or null. */
  currentCallId(): string | null {
    return this.currentCall()?.callId ?? null;
  }

  /** History of all calls that have rung, in ring order. */
  callHistory(): PublicCallInfo[] {
    return this.calls.map(toPublicCallInfo);
  }

  /** Missed calls retained as history (AC4) — never silently dropped. */
  missedCalls(): PublicCallInfo[] {
    return this.calls.filter((c) => c.missed).map(toPublicCallInfo);
  }

  /** Events emitted since the last drain. */
  drainEvents(): SchedulerEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  view(): CallSchedulerView {
    const current = this.currentCall();
    const t = this.lastNow === Number.NEGATIVE_INFINITY ? 0 : this.lastNow;
    return {
      current: current ? this.currentView(current, t) : null,
      calls: this.calls.map(toPublicCallInfo),
      queuedCount: this.schedule.length - this.nextQueueIndex,
      ended: this.missionEnd !== null,
      missionEndedAt: this.missionEnd?.at ?? null,
      missionEndReason: this.missionEnd?.reason ?? null,
    };
  }

  // -- internals ------------------------------------------------------------

  private sanitizeTime(now: number): number {
    if (typeof now !== 'number' || !Number.isFinite(now)) {
      throw new CallSchedulerError('scheduler methods need a finite numeric time');
    }
    // The internal clock never rewinds: a stale `now` is clamped.
    this.lastNow = Math.max(now, this.lastNow);
    return this.lastNow;
  }

  private applyTransitions(t: number): void {
    this.enforceDeadlines(t);
    this.deliverDue(t);
  }

  /**
   * Time-driven transitions only — never delivers queued calls. Called
   * before every learner/provider input so deadlines always take priority.
   */
  private enforceDeadlines(t: number): void {
    // 1. Mission cap has absolute priority over every call transition (AC11).
    if (!this.missionEnd && this.missionCapExceeded(t)) {
      const current = this.currentCall();
      if (current) this.endCall(current, t, 'mission_cap');
      this.missionEnd = { at: t, reason: 'mission_cap' };
      this.events.push({ type: 'mission_ended', at: t, reason: 'mission_cap' });
      return;
    }
    if (this.missionEnd) return; // ended: no further transitions, ever

    const current = this.currentCall();

    // 2. Ring timeout: unanswered long enough -> missed.
    if (current && current.state === 'ringing' && t - current.rangAt >= this.opts.ringTimeoutMs) {
      current.missed = true;
      this.endCall(current, t, 'missed_ring_timeout');
      this.events.push({ type: 'call_missed', at: t, callId: current.callId, encounterId: current.encounterId });
    }

    // 3. connecting -> active after connectDelayMs.
    if (current && current.state === 'connecting' && current.answeredAt !== null) {
      const connectedAt = current.answeredAt + this.opts.connectDelayMs;
      if (t >= connectedAt) this.activate(current, Math.min(connectedAt, t));
    }

    // 4. Per-call duration cap on the active conversation.
    const active = this.currentCall();
    if (active && active.state === 'active' && active.connectedAt !== null) {
      if (t - active.connectedAt >= this.opts.maxCallDurationMs) {
        this.endCall(active, t, 'duration_cap');
      }
    }
  }

  private missionCapExceeded(t: number): boolean {
    // The mission window starts at the first observed time value.
    const startedAt = this.calls.length > 0 ? this.calls[0]!.rangAt : t;
    const firstTime = this.firstObservedAt;
    return t - (firstTime ?? startedAt) >= this.opts.missionCapMs;
  }

  private firstObservedAt: number | null = null;

  private deliverDue(t: number): void {
    if (this.firstObservedAt === null) this.firstObservedAt = t;
    if (this.missionEnd) return; // ended: the queue is frozen forever
    while (this.nextQueueIndex < this.schedule.length && !this.currentCall()) {
      const next = this.schedule[this.nextQueueIndex]!;
      const from = next.availableFromMs ?? this.firstObservedAt;
      if (t < from) break;
      this.nextQueueIndex += 1;
      const call: InternalCall = {
        callId: `call-${this.nextQueueIndex}`,
        encounterId: next.encounterId,
        displayLabel: next.displayLabel,
        state: 'ringing',
        rangAt: t,
        answeredAt: null,
        connectedAt: null,
        endedAt: null,
        endReason: null,
        answered: false,
        missed: false,
      };
      this.calls.push(call);
      this.events.push({
        type: 'call_ringing',
        at: t,
        callId: call.callId,
        encounterId: call.encounterId,
        displayLabel: call.displayLabel,
      });
    }
  }

  private currentCall(): InternalCall | null {
    return (
      this.calls.find((c) => c.state === 'ringing' || c.state === 'connecting' || c.state === 'active') ?? null
    );
  }

  private activate(c: InternalCall, t: number): void {
    c.state = 'active';
    c.connectedAt = t;
    this.events.push({ type: 'call_connected', at: t, callId: c.callId, encounterId: c.encounterId });
  }

  private endCall(c: InternalCall, t: number, reason: CallEndReason): void {
    if (c.state === 'ended') return; // idempotent
    c.state = 'ended';
    c.endedAt = t;
    c.endReason = reason;
    this.events.push({ type: 'call_ended', at: t, callId: c.callId, encounterId: c.encounterId, reason });
  }

  private currentView(c: InternalCall, t: number): CurrentCallView {
    return {
      callId: c.callId,
      encounterId: c.encounterId,
      displayLabel: c.displayLabel,
      state: c.state as CurrentCallView['state'],
      elapsedSinceRingMs: Math.max(0, t - c.rangAt),
      missedAt: c.state === 'ringing' ? c.rangAt + this.opts.ringTimeoutMs : null,
      cappedAt: c.state === 'active' && c.connectedAt !== null ? c.connectedAt + this.opts.maxCallDurationMs : null,
    };
  }
}

function toPublicCallInfo(c: InternalCall): PublicCallInfo {
  return {
    callId: c.callId,
    encounterId: c.encounterId,
    displayLabel: c.displayLabel,
    state: c.state,
    answered: c.answered,
    missed: c.missed,
    endReason: c.endReason,
    durationMs: c.connectedAt !== null && c.endedAt !== null ? c.endedAt - c.connectedAt : null,
  };
}
