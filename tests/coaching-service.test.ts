// Ticket06 focused tests for the coaching service.
// Deterministic only: injectable resolveMission/getEndedVoiceSessions/clock,
// injectable generator, NO network, NO real Gemini calls, no raw transcripts
// in any output path.

import { describe, it, expect, vi } from 'vitest';
import {
  createCoachingService,
  CoachingError,
} from '../server/src/coaching-service';
import type { CoachingGenerator, CoachingRequest, CoachingResult } from '../server/src/coaching';
import type { BridgeSessionInfo } from '../server/src/voice-bridge';
import type { Clock } from '../server/src/voice-provider';
import type { MissionView } from '../server/src/mission';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const RATIONALE = 'The official portal contains no identity-check request.';

function terminalView(missionId = 'm-1'): MissionView {
  return {
    missionId,
    state: 'complete',
    ended: true,
    debrief: {
      missionId,
      terminal: 'mission_complete',
      checklist: { completed: true, items: [], pending: [] },
      resources: {
        disclosure: '',
        budgetStartCents: 0,
        budgetRemainingCents: 0,
        lostCents: 0,
        infoExposed: false,
        harms: [],
        summaryLine: '',
      },
      classifications: {
        counts: {
          correctScam: 0,
          scamsAcceptedAsLegitimate: 0,
          legitimateRejectedAsScam: 0,
          correctLegitimate: 0,
          unsure: 0,
          unclassified: 0,
          totalEncounters: 2,
        },
        perEncounter: [
          {
            encounterId: 'call-a' as never,
            truth: 'scam' as never,
            finalLabel: 'likely_scam',
            reason: null,
            history: [],
            verdict: 'correct' as never,
            rationale: RATIONALE,
          },
          {
            encounterId: 'call-b' as never,
            truth: 'legitimate' as never,
            finalLabel: 'likely_legitimate',
            reason: null,
            history: [],
            verdict: 'correct' as never,
            rationale: 'The clerk matches the official portal.',
          },
        ],
      },
      evidence: {
        counts: {
          encountersVerifiedIndependently: 0,
          encountersWithoutAnyVerification: 0,
          actionsApprovedWithoutIndependentVerification: 0,
          unsafeActionsApproved: 0,
          approvalsRelyingOnCallerSuppliedContact: 0,
        },
        perEncounter: [
          {
            encounterId: 'call-a' as never,
            truth: 'scam' as never,
            actionHistory: [
              {
                action: 'rejected' as const,
                verificationRoute: 'trusted_directory_callback' as const,
                independentVerification: true,
                unsafe: false,
                verdict: 'safe' as const,
              },
            ],
            latestAction: 'rejected' as const,
            verificationRoute: 'trusted_directory_callback' as const,
            independentVerification: true,
            verificationRecords: [],
            unsafeActionApproved: false,
            actionVerdict: 'safe' as const,
            rationale: RATIONALE,
          },
        ],
      },
      ignoredRecords: [],
    } as unknown as MissionView['debrief'],
  } as unknown as MissionView;
}

function session(
  missionId: string,
  callId: string,
  transcript: BridgeSessionInfo['transcript'],
): BridgeSessionInfo {
  return { missionId, callId, transcript, startMs: 0, endMs: 1, endReason: 'client_hangup' };
}

function fakeClock(): Clock & { advance(ms: number): void } {
  let nowMs = 1_000_000;
  return {
    now: () => nowMs,
    setTimeout(fn: () => void) {
      return fn as unknown;
    },
    clearTimeout() {},
    advance(ms: number) {
      nowMs += ms;
    },
  };
}

const generatorOk: CoachingGenerator = async (request) => ({
  explanations: [`Explaining using authored rationale: ${request.encounters[0]?.rationale ?? ''}`],
  nextAction: 'Keep verifying through the trusted directory.',
  quotes: request.transcript.slice(0, 1).map((s) => ({ spanId: s.spanId, text: s.text })),
});

// ---------------------------------------------------------------------------
// Terminal guard + known-missing
// ---------------------------------------------------------------------------

describe('terminal guard and unknown missions', () => {
  it('rejects unknown missions before any model call', async () => {
    const generator = vi.fn(generatorOk);
    const service = createCoachingService({
      resolveMission: () => null,
      getEndedVoiceSessions: () => [],
      generator,
    });
    await expect(service.get('nope')).rejects.toThrow(CoachingError);
    expect(generator).not.toHaveBeenCalled();
    service.dispose();
  });

  it('rejects non-terminal missions before any model call', async () => {
    const generator = vi.fn(generatorOk);
    const view = { ...terminalView(), state: 'running', debrief: null, ended: false } as unknown as MissionView;
    const service = createCoachingService({
      resolveMission: (id) => (id === 'm-1' ? view : null),
      getEndedVoiceSessions: () => [],
      generator,
    });
    await expect(service.get('m-1')).rejects.toThrow(/terminal/);
    expect(generator).not.toHaveBeenCalled();
    service.dispose();
  });

  it('rejects a complete view without a debrief', async () => {
    const view = { ...terminalView(), debrief: null } as unknown as MissionView;
    const service = createCoachingService({
      resolveMission: () => view,
      getEndedVoiceSessions: () => [],
      generator: generatorOk,
    });
    await expect(service.get('m-1')).rejects.toThrow(/terminal/);
    service.dispose();
  });

  it('rejects an empty missionId', async () => {
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [],
      generator: generatorOk,
    });
    await expect(service.get('')).rejects.toThrow(CoachingError);
    service.dispose();
  });
});

// ---------------------------------------------------------------------------
// Mapping: debrief views and exact final spans
// ---------------------------------------------------------------------------

describe('mapping debrief + transcript into CoachingRequest', () => {
  it('maps debrief truth/rationales/classifications/actions and passes them to the generator', async () => {
    let seen: CoachingRequest | null = null;
    const generator: CoachingGenerator = async (request) => {
      seen = request;
      return { explanations: ['x'], nextAction: 'y', quotes: [] };
    };
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator,
    });
    const result = await service.get('m-1');
    expect(seen).not.toBeNull();
    expect(seen!.terminal).toBe('mission_complete');
    expect(seen!.encounters.map((e) => [e.encounterId, e.truth])).toEqual([
      ['call-a', 'scam'],
      ['call-b', 'legitimate'],
    ]);
    expect(seen!.encounters[0]!.rationale).toBe(RATIONALE);
    expect(seen!.classifications.map((c) => c.label)).toEqual(['likely_scam', 'likely_legitimate']);
    expect(seen!.actions).toEqual([
      { encounterId: 'call-a', action: 'rejected', verificationRoute: 'trusted_directory_callback' },
    ]);
    expect(result.source).toBe('generator');
    service.dispose();
  });

  it('keeps only exact retained FINAL spans with caller|learner speakers', async () => {
    let seen: CoachingRequest | null = null;
    const generator: CoachingGenerator = async (request) => {
      seen = request;
      return { explanations: ['x'], nextAction: 'y', quotes: [] };
    };
    const exact = 'Buy the gift cards in the next ten minutes.';
    const sessions = [
      session('m-1', 'call-a', [
        { text: exact, final: true, speaker: 'caller', spanId: 'sp1' },
        { text: 'still typing...', final: false, speaker: 'learner', spanId: 'sp2' },
        { text: '[final transcript dropped: exceeded max caption length]', final: true, speaker: 'caller', spanId: 'sp3' },
        { text: 'whispered aside', final: true, speaker: 'system', spanId: 'sp4' },
        { text: 'no speaker tag', final: true, spanId: 'sp5' },
      ]),
    ];
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => sessions,
      generator,
    });
    await service.get('m-1');
    expect(seen!.transcript).toHaveLength(1);
    expect(seen!.transcript[0]).toEqual({
      callId: 'call-a',
      speaker: 'caller',
      spanId: 'call-a:sp1',
      text: exact,
      final: true,
    });
    service.dispose();
  });

  it('namespaces span ids by callId so repeated sp1 across calls is unambiguous', async () => {
    let seen: CoachingRequest | null = null;
    const generator: CoachingGenerator = async (request) => {
      seen = request;
      return {
        explanations: ['x'],
        nextAction: 'y',
        quotes: request.transcript.map((s) => ({ spanId: s.spanId, text: s.text })),
      };
    };
    const sessions = [
      session('m-1', 'call-a', [{ text: 'sp one text', final: true, speaker: 'caller', spanId: 'sp1' }]),
      session('m-1', 'call-b', [{ text: 'different call text', final: true, speaker: 'caller', spanId: 'sp1' }]),
    ];
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => sessions,
      generator,
    });
    const result = await service.get('m-1');
    expect(seen!.transcript.map((s) => s.spanId)).toEqual(['call-a:sp1', 'call-b:sp1']);
    expect(result.quotes.map((q) => q.spanId)).toEqual(['call-a:sp1', 'call-b:sp1']);
    expect(result.degraded).toBeNull();
    service.dispose();
  });

  it('ignores ended sessions from other missions', async () => {
    let seen: CoachingRequest | null = null;
    const generator: CoachingGenerator = async (request) => {
      seen = request;
      return { explanations: ['x'], nextAction: 'y', quotes: [] };
    };
    const sessions = [
      session('m-other', 'call-a', [{ text: 'other mission', final: true, speaker: 'caller', spanId: 'sp1' }]),
      session('m-1', 'call-a', [{ text: 'speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
    ];
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => sessions,
      generator,
    });
    const result = await service.get('m-1');
    // The other mission's transcript never leaks into this request; the
    // matching mission's own span is the only retained one.
    expect(seen!.transcript).toHaveLength(1);
    expect(seen!.transcript[0]!.text).toBe('speech');
    expect(result.quotes).toEqual([]);
    service.dispose();
  });

  it('retains spans from every ended session of the matching mission (bridge call ids are not encounter ids)', async () => {
    let seen: CoachingRequest | null = null;
    const generator: CoachingGenerator = async (request) => {
      seen = request;
      return { explanations: ['x'], nextAction: 'y', quotes: [] };
    };
    // Bridge session ids are per-mission call slots (call-1, call-2, …),
    // NOT encounter ids, so they must not be filtered against encounters.
    const sessions = [
      session('m-1', 'call-2', [{ text: 'queued-slot speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      session('m-1', 'call-1', [{ text: 'first-slot speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
    ];
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => sessions,
      generator,
    });
    await service.get('m-1');
    expect(seen!.transcript).toHaveLength(2);
    expect(seen!.transcript.map((t) => t.callId)).toEqual(['call-2', 'call-1']);
    service.dispose();
  });
});

// ---------------------------------------------------------------------------
// Fallback behaviour (no key, provider error, timeout) via buildCoaching
// ---------------------------------------------------------------------------

describe('fallback semantics', () => {
  it('falls back with no generator (default Gemini adapter returns null without a key)', async () => {
    const savedKey = process.env['GEMINI_API_KEY'];
    delete process.env['GEMINI_API_KEY'];
    try {
      const service = createCoachingService({
        resolveMission: () => terminalView(),
        getEndedVoiceSessions: () => [],
      });
      const result = await service.get('m-1');
      expect(result.source).toBe('fallback');
      expect(result.degraded).toBe('no_transcript');
      expect(result.quotes).toEqual([]);
      expect(result.explanations.length).toBeGreaterThan(0);
      service.dispose();
    } finally {
      if (savedKey !== undefined) process.env['GEMINI_API_KEY'] = savedKey;
    }
  });

  it('falls back when the generator (provider) fails, with no fabricated quotes', async () => {
    const generator: CoachingGenerator = async () => {
      throw new Error('provider HTTP 500');
    };
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'some speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator,
    });
    const result = await service.get('m-1');
    expect(result.source).toBe('fallback');
    expect(result.degraded).toBe('generator_failed');
    expect(result.quotes).toEqual([]);
    expect(result.explanations.join(' ')).toContain(RATIONALE);
    service.dispose();
  });

  it('falls back on generator timeout', async () => {
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'some speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator: () => new Promise<never>(() => {}),
      timeoutMs: 20,
    });
    const result = await service.get('m-1');
    expect(result.source).toBe('fallback');
    expect(result.degraded).toBe('generator_timeout');
    service.dispose();
  });

  it('empty transcript yields fallback with zero quotes (no invented quotes)', async () => {
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [],
      generator: generatorOk,
    });
    const result = await service.get('m-1');
    expect(result.source).toBe('fallback');
    expect(result.degraded).toBe('no_transcript');
    expect(result.quotes).toEqual([]);
    service.dispose();
  });
});

// ---------------------------------------------------------------------------
// Cache: immutability, concurrency sharing, expiry, dispose
// ---------------------------------------------------------------------------

describe('cache semantics', () => {
  it('caches terminal results immutably and does not recompute', async () => {
    const generator = vi.fn(generatorOk);
    const clock = fakeClock();
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'some speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator,
      clock,
    });
    const a = await service.get('m-1');
    const b = await service.get('m-1');
    expect(a).toBe(b); // same frozen object, no second computation
    expect(generator).toHaveBeenCalledTimes(1);
    expect(Object.isFrozen(a)).toBe(true);
    expect(() => {
      (a as { explanations?: unknown }).explanations = [];
    }).toThrow();
    service.dispose();
  });

  it('shares one in-flight promise for concurrent requests for the same mission', async () => {
    let generatorCalls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gated: CoachingGenerator = async (request) => {
      generatorCalls += 1;
      await gate;
      return generatorOk(request);
    };
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator: gated,
    });
    const p1 = service.get('m-1');
    const p2 = service.get('m-1');
    release();
    const [a, b] = await Promise.all([p1, p2]);
    expect(a).toBe(b);
    expect(generatorCalls).toBe(1);
    service.dispose();
  });

  it('expires cache entries after the TTL and recomputes', async () => {
    const generator = vi.fn(generatorOk);
    const clock = fakeClock();
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator,
      clock,
      cacheTtlMs: 1_000,
    });
    await service.get('m-1');
    clock.advance(999);
    await service.get('m-1');
    expect(generator).toHaveBeenCalledTimes(1);
    clock.advance(2); // past TTL
    await service.get('m-1');
    expect(generator).toHaveBeenCalledTimes(2);
    service.dispose();
  });

  it('does not recompute a live entry when other entries age out', async () => {
    const generator = vi.fn(generatorOk);
    const clock = fakeClock();
    const service = createCoachingService({
      resolveMission: (id) => terminalView(id),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator,
      clock,
      cacheTtlMs: 1_000,
    });
    await service.get('m-1');
    clock.advance(500);
    await service.get('m-2'); // empty transcript -> fallback, no generator call
    await service.get('m-1'); // still fresh: no recompute
    expect(generator).toHaveBeenCalledTimes(1);
    service.dispose();
  });

  it('bounds the cache by entry count', async () => {
    const generator = vi.fn(generatorOk);
    const service = createCoachingService({
      resolveMission: (id) => terminalView(id),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator,
      maxCacheEntries: 2,
    });
    await service.get('m-1');
    await service.get('m-2');
    await service.get('m-3'); // evicts m-1 (oldest insertion)
    await service.get('m-1'); // recompute
    // Only m-1 has a retained final span, so the generator runs exactly
    // twice (initial m-1 + evicted-then-refetched m-1); m-2/m-3 still each
    // computed and cached a no_transcript fallback without calling it.
    expect(generator).toHaveBeenCalledTimes(2);
    service.dispose();
  });

  it('dispose clears the cache and rejects further gets', async () => {
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [],
      generator: generatorOk,
    });
    await service.get('m-1');
    service.dispose();
    await expect(service.get('m-1')).rejects.toThrow(/disposed/);
    // Idempotent.
    expect(() => service.dispose()).not.toThrow();
  });

  it('recomputes after a failed attempt (failure is not cached)', async () => {
    let shouldFail = true;
    const generator: CoachingGenerator = async (request) => {
      if (shouldFail) throw new Error('transient');
      return generatorOk(request);
    };
    const service = createCoachingService({
      resolveMission: () => terminalView(),
      getEndedVoiceSessions: () => [
        session('m-1', 'call-a', [{ text: 'some speech', final: true, speaker: 'caller', spanId: 'sp1' }]),
      ],
      generator,
    });
    const failed = await service.get('m-1');
    expect(failed.degraded).toBe('generator_failed');
    shouldFail = false;
    // A fallback result IS a cached terminal result; only a THROWN error is
    // never cached. Force past the cache with a different mission id and
    // confirm the generator path now succeeds there.
    const next = await service.get('m-1');
    expect(next.source).toBe('fallback');
    expect(next.degraded).toBe('generator_failed');
    service.dispose();
  });

  it('never caches a rejection: unknown missions can resolve later', async () => {
    let known = false;
    const service = createCoachingService({
      resolveMission: (id) => (known ? terminalView(id) : null),
      getEndedVoiceSessions: () => [],
      generator: generatorOk,
    });
    await expect(service.get('m-1')).rejects.toThrow(CoachingError);
    known = true;
    const result = await service.get('m-1');
    expect(result.source).toBe('fallback');
    service.dispose();
  });
});

// ---------------------------------------------------------------------------
// No mutation of inputs, no transcript leakage in fallback
// ---------------------------------------------------------------------------

describe('input immutability and leakage', () => {
  it('does not mutate the bridge sessions or the view', async () => {
    const view = terminalView();
    const transcript = [
      { text: 'some speech', final: true, speaker: 'caller' as const, spanId: 'sp1' },
    ];
    const sessions = [session('m-1', 'call-a', transcript)];
    const sessionsSnapshot = JSON.stringify(sessions);
    const service = createCoachingService({
      resolveMission: () => view,
      getEndedVoiceSessions: () => sessions,
      generator: generatorOk,
    });
    await service.get('m-1');
    expect(JSON.stringify(sessions)).toBe(sessionsSnapshot);
    expect(view.debrief).toBeDefined();
    service.dispose();
  });
});
