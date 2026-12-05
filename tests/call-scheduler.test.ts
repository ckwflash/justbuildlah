// Unit tests for the ticket-03 call scheduler (server/src/call-scheduler.ts).
// Deterministic: time is driven entirely by explicit tick(now) values.
// Covered per task: queue no-overlap, missed calls retained as history,
// ring timeout, per-call duration cap, exact mission cap, end idempotence,
// and late events after end.
import { describe, expect, it } from 'vitest';
import {
  CallScheduler,
  CallSchedulerError,
  type CallSchedulerView,
  type SchedulerEvent,
  type ScheduledCall,
} from '../server/src/call-scheduler';

function scheduleOf(...encounterIds: string[]): ScheduledCall[] {
  return encounterIds.map((id) => ({ encounterId: id, displayLabel: `Label ${id}` }));
}

function ringAt(scheduler: CallScheduler, at: number): SchedulerEvent[] {
  scheduler.tick(at);
  return scheduler.drainEvents().filter((e) => e.type === 'call_ringing');
}

describe('scheduler construction', () => {
  it('rejects an empty schedule and duplicate encounter ids', () => {
    expect(() => new CallScheduler([])).toThrow(CallSchedulerError);
    expect(
      () =>
        new CallScheduler([
          { encounterId: 'call-a', displayLabel: 'A' },
          { encounterId: 'call-a', displayLabel: 'B' },
        ]),
    ).toThrow(CallSchedulerError);
  });

  it('delivers the first call immediately and starts with a private queue', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'));
    const v = s.tick(0);
    expect(v.current?.encounterId).toBe('call-a');
    expect(v.calls).toHaveLength(1);
    expect(v.queuedCount).toBe(1);
    expect(v.ended).toBe(false);
  });
});

describe('queue delivers one call at a time (no audio overlap)', () => {
  it('does not deliver the next call while one is live', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'));
    s.tick(0);
    expect(s.currentCallId()).not.toBeNull();
    const v = s.tick(5_000);
    // Still the same single call; the second stays queued.
    expect(v.calls).toHaveLength(1);
    expect(v.queuedCount).toBe(1);
    expect(s.currentCallId()).toBe('call-1');
  });

  it('delivers the next call only after the current one ends', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'));
    s.tick(0);
    s.answer(1_000);
    s.hangUp(2_000);
    const v = s.tick(2_001);
    expect(v.calls).toHaveLength(2);
    expect(v.current?.callId).toBe('call-2');
    expect(v.queuedCount).toBe(0);
  });

  it('never exposes queued encounter ids in public state', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b', 'call-c'));
    const raw = JSON.stringify(s.tick(0));
    expect(raw).not.toContain('call-b');
    expect(raw).not.toContain('call-c');
  });

  it('respects availableFromMs staggering', () => {
    const s = new CallScheduler([
      { encounterId: 'call-a', displayLabel: 'A' },
      { encounterId: 'call-b', displayLabel: 'B', availableFromMs: 60_000 },
    ]);
    s.tick(0);
    s.hangUp(1_000);
    let v = s.tick(30_000);
    expect(v.current).toBeNull();
    expect(v.queuedCount).toBe(1);
    v = s.tick(60_000);
    expect(v.current?.encounterId).toBe('call-b');
  });

  it('runs many sequential calls without overlap across the mission', () => {
    const s = new CallScheduler(scheduleOf('c1', 'c2', 'c3', 'c4'), {
      ringTimeoutMs: 10_000,
      missionCapMs: 600_000,
    });
    let now = 0;
    let answered = 0;
    for (let i = 0; i < 4; i++) {
      s.tick(now);
      expect(s.callHistory().filter((c) => c.state !== 'ended')).toHaveLength(1);
      if (s.answer(now + 500)) {
        answered += 1;
        s.hangUp(now + 1_500);
      }
      now += 30_000;
      s.tick(now);
    }
    expect(answered).toBe(4);
    expect(s.callHistory()).toHaveLength(4);
    expect(s.view().calls.every((c) => c.state === 'ended')).toBe(true);
  });
});

describe('answer / connecting / active lifecycle', () => {
  it('goes ringing -> connecting -> active after the connect delay', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { connectDelayMs: 1_000 });
    s.tick(0);
    expect(s.view().current?.state).toBe('ringing');
    s.answer(2_000);
    expect(s.view().current?.state).toBe('connecting');
    s.tick(2_500);
    expect(s.view().current?.state).toBe('connecting');
    s.tick(3_000);
    expect(s.view().current?.state).toBe('active');
  });

  it('answer returns false when nothing is ringing, and is not double-applied', () => {
    const s = new CallScheduler(scheduleOf('call-a'));
    expect(s.answer(0)).toBe(false);
    s.tick(0);
    expect(s.answer(100)).toBe(true);
    expect(s.answer(200)).toBe(false); // already connecting
  });

  it('emits a well-ordered event stream', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { connectDelayMs: 1_000 });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000);
    s.hangUp(3_000);
    const events = s.drainEvents();
    expect(events.map((e) => e.type)).toEqual([
      'call_ringing',
      'call_connecting',
      'call_connected',
      'call_ended',
    ]);
    const times = events.map((e) => e.at);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

describe('missed ringing timeout (retained as history, AC4)', () => {
  it('marks an unanswered call missed exactly at the ring timeout', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { ringTimeoutMs: 20_000 });
    s.tick(0);
    expect(s.view().current?.missedAt).toBe(20_000);
    s.tick(19_999);
    expect(s.view().current?.state).toBe('ringing');
    s.tick(20_000);
    const v = s.view();
    expect(v.current).toBeNull();
    expect(v.calls[0]).toMatchObject({ missed: true, answered: false, state: 'ended', endReason: 'missed_ring_timeout' });
  });

  it('retains missed calls in history after later calls complete', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'), { ringTimeoutMs: 20_000 });
    s.tick(0);
    s.tick(20_000); // call-a missed
    s.tick(20_001); // call-b starts ringing
    s.answer(20_500);
    s.tick(21_500);
    s.hangUp(22_000);
    const history = s.callHistory();
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ encounterId: 'call-a', missed: true });
    expect(history[1]).toMatchObject({ encounterId: 'call-b', missed: false, answered: true });
    expect(s.missedCalls()).toHaveLength(1);
    expect(s.missedCalls()[0]?.encounterId).toBe('call-a');
  });

  it('a declined (hang up while ringing) call is missed too', () => {
    const s = new CallScheduler(scheduleOf('call-a'));
    s.tick(0);
    s.hangUp(5_000);
    expect(s.callHistory()[0]).toMatchObject({ missed: true, endReason: 'learner_hangup' });
  });

  it('the next queued call starts once the missed call times out', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'), { ringTimeoutMs: 20_000 });
    s.tick(0);
    s.tick(20_000);
    expect(s.view().current?.encounterId).toBe('call-b');
  });
});

describe('per-call duration cap', () => {
  it('ends an active call exactly at the cap', () => {
    const s = new CallScheduler(scheduleOf('call-a'), {
      maxCallDurationMs: 90_000,
      connectDelayMs: 1_000,
    });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000); // active since 2_000
    expect(s.view().current?.cappedAt).toBe(92_000);
    s.tick(91_999);
    expect(s.view().current?.state).toBe('active');
    s.tick(92_000);
    expect(s.callHistory()[0]).toMatchObject({ state: 'ended', endReason: 'duration_cap' });
    expect(s.callHistory()[0]?.durationMs).toBe(90_000);
  });

  it('the cap applies from connect time, not ring time', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { maxCallDurationMs: 10_000, connectDelayMs: 1_000 });
    s.tick(0);
    s.answer(8_000); // late answer
    s.tick(15_000); // active since 9_000 -> still under cap
    expect(s.view().current?.state).toBe('active');
    s.tick(19_000); // 9_000 + 10_000
    expect(s.view().current).toBeNull();
    expect(s.callHistory()[0]?.durationMs).toBe(10_000);
  });
});

describe('mission ten-minute cap (AC11, server-enforced)', () => {
  it('ends everything exactly at the mission cap, mid-call', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'), {
      missionCapMs: 600_000,
      maxCallDurationMs: 120_000, // longer than the mission, so the cap wins
    });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000); // active since 2_000
    const v = s.tick(600_000);
    expect(v.ended).toBe(true);
    expect(v.missionEndReason).toBe('mission_cap');
    expect(v.missionEndedAt).toBe(600_000);
    expect(v.current).toBeNull();
    expect(v.calls[0]).toMatchObject({ state: 'ended', endReason: 'mission_cap' });
    expect(v.queuedCount).toBe(1); // call-b was never delivered
  });

  it('does not fire one tick before the cap', () => {
    const s = new CallScheduler(scheduleOf('call-a'), {
      missionCapMs: 600_000,
      ringTimeoutMs: 600_000, // keep ringing so only the cap can end it
    });
    s.tick(0);
    const v = s.tick(599_999);
    expect(v.ended).toBe(false);
    expect(v.current?.state).toBe('ringing');
  });

  it('the mission cap beats pending queue delivery', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'), { missionCapMs: 600_000 });
    s.tick(0);
    s.hangUp(1_000);
    s.tick(600_000); // cap fires; call-b must never ring
    const v = s.view();
    expect(v.ended).toBe(true);
    expect(v.calls).toHaveLength(1);
    expect(v.queuedCount).toBe(1);
    expect(s.currentCallId()).toBeNull();
  });

  it('the window starts at the first observed time, not construction', () => {
    const s = new CallScheduler(scheduleOf('call-a'), {
      missionCapMs: 600_000,
      ringTimeoutMs: 600_000,
    });
    s.tick(5_000); // first observed time
    expect(s.tick(604_999).ended).toBe(false);
    expect(s.tick(605_000).ended).toBe(true);
  });
});

describe('end exercise idempotence and late events (AC11)', () => {
  it('endExercise is idempotent: the first end wins', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { ringTimeoutMs: 20_000 });
    s.tick(0);
    const first = s.endExercise(10_000);
    const second = s.endExercise(50_000);
    expect(second).toEqual(first);
    expect(second.missionEndedAt).toBe(10_000);
  });

  it('late learner inputs after end are ignored', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'), { ringTimeoutMs: 20_000 });
    s.tick(0);
    s.drainEvents(); // discard setup events
    s.endExercise(5_000);
    expect(s.answer(6_000)).toBe(false);
    expect(s.hangUp(7_000)).toBe(false);
    expect(s.providerFailure(8_000)).toBe(false);
    const v = s.tick(100_000); // far in the future
    expect(v.ended).toBe(true);
    expect(v.calls).toHaveLength(1); // no new calls ever ring
    expect(v.queuedCount).toBe(1); // the queue is frozen, ids still private
    expect(s.drainEvents().filter((e) => e.type === 'call_ringing')).toHaveLength(0);
  });

  it('late inputs return the frozen view, never throw', () => {
    const s = new CallScheduler(scheduleOf('call-a'));
    s.tick(0);
    const ended = s.endExercise(1_000);
    expect(s.tick(9_000)).toEqual(ended);
    expect(s.callHistory()).toHaveLength(1);
  });
});

describe('hang up and provider failure', () => {
  it('hang up ends an active call with a recorded duration', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { connectDelayMs: 1_000 });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000);
    s.hangUp(30_000);
    expect(s.callHistory()[0]).toMatchObject({
      state: 'ended',
      endReason: 'learner_hangup',
      answered: true,
      missed: false,
    });
    expect(s.callHistory()[0]?.durationMs).toBe(28_000);
  });

  it('hang up returns false with nothing live', () => {
    const s = new CallScheduler(scheduleOf('call-a'));
    expect(s.hangUp(0)).toBe(false);
    s.tick(0);
    s.hangUp(1_000);
    expect(s.hangUp(2_000)).toBe(false);
  });

  it('provider failure closes the call but not the mission (AC10)', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'));
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000);
    expect(s.providerFailure(3_000)).toBe(true);
    const v = s.tick(3_001); // next tick delivers the queued call
    expect(v.calls[0]).toMatchObject({ endReason: 'provider_failure' });
    expect(v.ended).toBe(false);
    expect(v.current?.encounterId).toBe('call-b'); // mission continues
  });

  it('providerFailure targets a specific call id when given', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'));
    s.tick(0);
    s.hangUp(1_000);
    s.tick(1_001); // call-2 ringing
    expect(s.providerFailure(2_000, 'call-1')).toBe(false); // already ended
    expect(s.providerFailure(2_000, 'call-2')).toBe(true);
  });

  it('requeueEncounter re-rings a provider-failed encounter without skipping others (ticket05 AC10)', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b', 'call-c'));
    s.tick(0);
    s.answer(1_000);
    expect(s.providerFailure(2_000, 'call-1')).toBe(true);
    // Re-queue: the failed encounter goes back into the queue ahead of
    // nothing delivered yet — undelivered call-b keeps its place, retry
    // rings as soon as the line is free.
    expect(s.requeueEncounter(2_001, 'call-a')).toBe(true);
    const v = s.tick(2_002);
    expect(v.current?.encounterId).toBe('call-a'); // fresh ring, fresh call id
    expect(v.current?.callId).toBe('call-2');
    expect(v.calls[0]).toMatchObject({ encounterId: 'call-a', endReason: 'provider_failure' });
    // Idempotent while pending or live.
    expect(s.requeueEncounter(2_003, 'call-a')).toBe(false);
    // Deliver the retry to completion, then the queue order is b, c.
    s.hangUp(2_100);
    expect(s.tick(2_101).current?.encounterId).toBe('call-b');
    s.hangUp(2_200);
    expect(s.tick(2_201).current?.encounterId).toBe('call-c');
  });

  it('requeueEncounter is rejected after mission end and for unknown ids', () => {
    const s = new CallScheduler(scheduleOf('call-a'));
    s.tick(0);
    expect(s.requeueEncounter(1, 'call-zz')).toBe(false);
    s.endExercise(2);
    expect(s.requeueEncounter(3, 'call-a')).toBe(false);
  });
});

describe('deadline priority over learner inputs (review round 1)', () => {
  it('an answer at/after the ring deadline without any prior tick is a no-op', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { ringTimeoutMs: 20_000 });
    s.tick(0);
    s.drainEvents();
    expect(s.answer(20_000)).toBe(false); // exactly at deadline: already missed
    expect(s.answer(25_000)).toBe(false); // after deadline too
    const v = s.view();
    expect(v.calls[0]).toMatchObject({ missed: true, endReason: 'missed_ring_timeout' });
    // No connecting/connected events were emitted for the dead call.
    expect(s.drainEvents().filter((e) => e.type === 'call_connecting' || e.type === 'call_connected')).toHaveLength(0);
  });

  it('an answer before the deadline but after no tick still works', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { ringTimeoutMs: 20_000 });
    s.tick(0);
    expect(s.answer(19_999)).toBe(true);
    expect(s.view().current?.state).toBe('connecting');
  });

  it('a hang up exactly at the mission cap ends with reason mission_cap, not learner_hangup', () => {
    const s = new CallScheduler(scheduleOf('call-a'), {
      missionCapMs: 600_000,
      maxCallDurationMs: 120_000,
      ringTimeoutMs: 600_000,
    });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000);
    s.drainEvents();
    expect(s.hangUp(600_000)).toBe(false); // deadline wins; input ignored
    const v = s.view();
    expect(v.ended).toBe(true);
    expect(v.missionEndReason).toBe('mission_cap');
    expect(v.calls[0]?.endReason).toBe('mission_cap');
    expect(s.drainEvents().some((e) => e.type === 'call_ended' && e.reason === 'learner_hangup')).toBe(false);
  });

  it('a provider failure at the mission cap records mission_cap, not provider_failure', () => {
    const s = new CallScheduler(scheduleOf('call-a'), {
      missionCapMs: 600_000,
      maxCallDurationMs: 120_000,
      ringTimeoutMs: 600_000,
    });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000);
    expect(s.providerFailure(600_000)).toBe(false);
    expect(s.view().calls[0]?.endReason).toBe('mission_cap');
    expect(s.view().ended).toBe(true);
  });

  it('a stale input targeting an ended call cannot hit the next delivered call', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'), {
      ringTimeoutMs: 20_000,
      connectDelayMs: 1_000,
    });
    s.tick(0);
    s.drainEvents();
    // call-a's ring deadline passes without a tick; then the learner hangs up.
    // The overdue transition must end call-a as missed, and the input must not
    // act on any other call. Learner inputs enforce deadlines but never
    // deliver the queue — call-b only rings on the next tick.
    expect(s.hangUp(20_000)).toBe(false);
    let v = s.view();
    expect(v.calls[0]).toMatchObject({ encounterId: 'call-a', missed: true, endReason: 'missed_ring_timeout' });
    expect(v.current).toBeNull();
    expect(s.drainEvents().some((e) => e.type === 'call_ended' && e.reason === 'learner_hangup')).toBe(false);
    v = s.tick(20_001); // next tick delivers call-b, untouched by the stale input
    expect(v.calls[1]?.encounterId).toBe('call-b');
    expect(v.current?.callId).toBe('call-2');
    expect(v.current?.state).toBe('ringing');
  });

  it('a late endExercise-style event cannot affect the next call after a cap end', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b'), {
      missionCapMs: 600_000,
      maxCallDurationMs: 120_000,
      ringTimeoutMs: 600_000,
    });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000);
    s.tick(600_000); // cap fires
    s.drainEvents();
    expect(s.hangUp(600_001)).toBe(false);
    expect(s.answer(600_002)).toBe(false);
    expect(s.providerFailure(600_003)).toBe(false);
    const v = s.tick(700_000);
    expect(v.calls).toHaveLength(1); // call-b never rang
    expect(v.current).toBeNull();
    expect(s.drainEvents()).toHaveLength(0); // silence after end
  });

  it('rejects non-positive caps and non-finite timing options', () => {
    const base = [{ encounterId: 'call-a', displayLabel: 'A' }];
    expect(() => new CallScheduler(base, { ringTimeoutMs: 0 })).toThrow(CallSchedulerError);
    expect(() => new CallScheduler(base, { ringTimeoutMs: -1 })).toThrow(CallSchedulerError);
    expect(() => new CallScheduler(base, { maxCallDurationMs: 0 })).toThrow(CallSchedulerError);
    expect(() => new CallScheduler(base, { missionCapMs: Number.NaN })).toThrow(CallSchedulerError);
    expect(() => new CallScheduler(base, { connectDelayMs: Number.POSITIVE_INFINITY })).toThrow(CallSchedulerError);
    expect(
      () => new CallScheduler([{ encounterId: 'call-a', displayLabel: 'A', availableFromMs: Number.NaN }]),
    ).toThrow(CallSchedulerError);
    // connectDelayMs 0 and availableFromMs 0 are legitimate.
    expect(() => new CallScheduler(base, { connectDelayMs: 0 })).not.toThrow();
    expect(
      () => new CallScheduler([{ encounterId: 'call-a', displayLabel: 'A', availableFromMs: 0 }]),
    ).not.toThrow();
  });
});

describe('clock discipline', () => {
  it('time never rewinds: stale now values are clamped', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { ringTimeoutMs: 20_000 });
    s.tick(10_000);
    const v = s.tick(1_000); // stale
    expect(v.current?.elapsedSinceRingMs).toBe(0); // clamped to 10_000, ring at 10_000
  });

  it('rejects non-finite times', () => {
    const s = new CallScheduler(scheduleOf('call-a'));
    expect(() => s.tick(Number.NaN)).toThrow(CallSchedulerError);
    expect(() => s.tick(Number.POSITIVE_INFINITY)).toThrow(CallSchedulerError);
  });
});

describe('privacy: public state carries only neutral fields (AC7)', () => {
  it('the serialised view contains no truth-bearing keys or future ids', () => {
    const s = new CallScheduler(scheduleOf('call-a', 'call-b', 'call-c'));
    s.tick(0);
    s.answer(1_000);
    const raw = JSON.stringify(s.tick(2_000));
    expect(raw).not.toContain('hiddenTruth');
    expect(raw).not.toContain('legitimate');
    expect(raw).not.toContain('scam');
    expect(raw).not.toContain('rationale');
    expect(raw).not.toContain('call-b');
    expect(raw).not.toContain('call-c');
  });

  it('event payloads carry only neutral fields', () => {
    const s = new CallScheduler(scheduleOf('call-a'), { connectDelayMs: 1_000 });
    s.tick(0);
    s.answer(1_000);
    s.tick(2_000);
    s.hangUp(3_000);
    for (const e of s.drainEvents()) {
      const keys = Object.keys(e).sort();
      expect(keys).not.toContain('truth');
      expect(JSON.stringify(e)).not.toMatch(/scam|legitimate/i);
    }
  });
});
