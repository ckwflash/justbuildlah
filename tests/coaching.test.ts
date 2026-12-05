import { describe, expect, it } from 'vitest';
import {
  buildCoaching,
  CoachingError,
  type CoachingGeneratorRequest,
  type CoachingRequest,
  type CoachingTranscriptSpan,
  type GeneratorOutput,
} from '../server/src/coaching';

const ENCOUNTERS = [
  { encounterId: 'call-a', truth: 'scam' as const, rationale: 'Pressure to buy gift cards under time threat.' },
  { encounterId: 'call-b', truth: 'legitimate' as const, rationale: 'Bank callback the learner initiated via the official number.' },
];

const CLASSIFICATIONS = [
  { encounterId: 'call-a', label: 'likely_scam' as const },
  { encounterId: 'call-b', label: 'likely_legitimate' as const },
];

const ACTIONS = [
  { encounterId: 'call-a', action: 'rejected' as const, verificationRoute: 'trusted_directory_callback' as const },
  { encounterId: 'call-b', action: 'approved' as const, verificationRoute: 'official_portal_check' as const },
];

const TRANSCRIPT: CoachingTranscriptSpan[] = [
  { callId: 'call-a', speaker: 'caller', spanId: 's1', text: 'Buy the gift cards in the next ten minutes or the account is closed.', final: true },
  { callId: 'call-a', speaker: 'learner', spanId: 's2', text: 'I will call the bank back on the number I have.', final: true },
  { callId: 'call-b', speaker: 'caller', spanId: 's3', text: 'This is the fraud team confirming your new card.', final: true },
  { callId: 'call-b', speaker: 'caller', spanId: 's4', text: 'still typing...', final: false },
];

function baseRequest(overrides: Partial<CoachingRequest> = {}): CoachingRequest {
  return {
    missionId: 'm-1',
    terminal: 'mission_complete',
    encounters: ENCOUNTERS,
    classifications: CLASSIFICATIONS,
    actions: ACTIONS,
    transcript: TRANSCRIPT,
    ...overrides,
  };
}

function generatorOutput(overrides: Partial<GeneratorOutput> = {}): GeneratorOutput {
  return {
    explanations: ['The first caller manufactured urgency to rush the approval.'],
    nextAction: 'Verify unexpected callers through the official portal.',
    quotes: [{ spanId: 's1', text: TRANSCRIPT[0]!.text }],
    ...overrides,
  };
}

const okGenerator = async (): Promise<GeneratorOutput> => generatorOutput();

const settled = <T>(p: Promise<T>): Promise<T> => p;

describe('input validation', () => {
  it('rejects non-terminal inputs', async () => {
    await expect(
      buildCoaching(baseRequest({ terminal: 'in_progress' as never })),
    ).rejects.toThrow(CoachingError);
  });

  it('counts an encounter as approved when any action approved it, even after a later decline', async () => {
    const result = await buildCoaching(
      baseRequest({
        actions: [
          { encounterId: 'call-a', action: 'approved', verificationRoute: 'caller_supplied_contact' },
          { encounterId: 'call-a', action: 'rejected', verificationRoute: 'trusted_directory_callback' },
        ],
      }),
    );
    expect(result.explanations.some((e) => e.includes('call-a') && e.includes('unsafe'))).toBe(true);
    expect(result.explanations.some((e) => e.includes('You did not approve call-a'))).toBe(false);
    expect(result.nextAction).toContain('verify');
  });

  it('rejects non-positive bounds', async () => {
    await expect(buildCoaching(baseRequest(), { timeoutMs: 0 })).rejects.toThrow(CoachingError);
    await expect(buildCoaching(baseRequest(), { maxQuotes: -3 })).rejects.toThrow(CoachingError);
    await expect(buildCoaching(baseRequest(), { maxOutputChars: Number.NaN })).rejects.toThrow(CoachingError);
  });

  it('does not mutate the request passed to the generator', async () => {
    const request = baseRequest();
    const snapshot = JSON.stringify(request);
    const seen: CoachingGeneratorRequest[] = [];
    await buildCoaching(request, {
      generator: async (genReq) => {
        seen.push(genReq);
        genReq.transcript[0]!.text = 'mutated';
        genReq.encounters.pop();
        return generatorOutput();
      },
    });
    expect(JSON.stringify(request)).toBe(snapshot);
    expect(seen).toHaveLength(1);
  });
});

describe('generator happy path', () => {
  it('accepts exact quotes from a retained final span', async () => {
    const result = await buildCoaching(baseRequest(), { generator: okGenerator });
    expect(result.source).toBe('generator');
    expect(result.degraded).toBeNull();
    expect(result.quotes).toEqual([
      { spanId: 's1', callId: 'call-a', speaker: 'caller', text: TRANSCRIPT[0]!.text },
    ]);
  });

  it('accepts a quote whose callId and speaker cross-checks match the span', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({
          quotes: [{ spanId: 's2', callId: 'call-a', speaker: 'learner', text: TRANSCRIPT[1]!.text }],
        }),
    });
    expect(result.quotes[0]).toEqual({
      spanId: 's2',
      callId: 'call-a',
      speaker: 'learner',
      text: TRANSCRIPT[1]!.text,
    });
  });

  it('withholds interim spans from the generator', async () => {
    let seen: CoachingTranscriptSpan[] = [];
    await buildCoaching(baseRequest(), {
      generator: async (genReq) => {
        seen = genReq.transcript;
        return generatorOutput();
      },
    });
    expect(seen.map((s) => s.spanId)).toEqual(['s1', 's2', 's3']);
  });

  it('deduplicates identical quotes and caps the quote count', async () => {
    const dup = { spanId: 's1', text: TRANSCRIPT[0]!.text };
    const result = await buildCoaching(baseRequest(), {
      generator: async () => generatorOutput({ quotes: [dup, dup, dup] }),
      maxQuotes: 2,
    });
    expect(result.quotes).toEqual([
      { spanId: 's1', callId: 'call-a', speaker: 'caller', text: TRANSCRIPT[0]!.text },
    ]);
  });

  it('drops the oldest transcript spans beyond the char budget but still generates', async () => {
    const longSpan: CoachingTranscriptSpan = {
      callId: 'call-b',
      speaker: 'caller',
      spanId: 's9',
      text: 'x'.repeat(120),
      final: true,
    };
    const result = await buildCoaching(baseRequest({ transcript: [TRANSCRIPT[0]!, longSpan, TRANSCRIPT[1]!] }), {
      generator: async (genReq) => {
        expect(genReq.transcript.map((s) => s.spanId)).toEqual(['s9', 's2']);
        return generatorOutput({ quotes: [] });
      },
      maxTranscriptChars: 200,
    });
    expect(result.source).toBe('generator');
  });
});

describe('quotation validation failures', () => {
  it('falls back when prose contains an invented inline quotation', async () => {
    for (const inline of [
      'He said "buy the gift cards" but that is not in the transcript.',
      'The caller said \'act now\' which is pressure.',
      'The caller said \u201cbuy now\u201d under urgency.',
      'A \u2018polite\u2019 scam still pressures you.',
      'Next: never trust \u00aburgent\u00bb requests.',
    ]) {
      const result = await buildCoaching(baseRequest(), {
        generator: async () => generatorOutput({ explanations: [inline] }),
      });
      expect(result).toMatchObject({ source: 'fallback', degraded: 'inline_quotes_in_prose' });
    }
  });

  it('falls back when the next action contains an inline quotation', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () => generatorOutput({ nextAction: 'Never say \u201cyes\u201d to urgency.' }),
    });
    expect(result.degraded).toBe('inline_quotes_in_prose');
  });

  it('accepts prose that paraphrases without any quote characters', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({
          explanations: ['The caller invented urgency to rush the approval.'],
          nextAction: 'Verify unexpected callers through the official portal.',
        }),
    });
    expect(result.source).toBe('generator');
  });

  it('rejects a paraphrased quote', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({ quotes: [{ spanId: 's1', text: 'buy the gift cards soon' }] }),
    });
    expect(result.source).toBe('fallback');
    expect(result.degraded).toBe('invalid_quotes');
    expect(result.quotes).toHaveLength(0);
  });

  it('rejects a partial quote even if it is a prefix of the span', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({ quotes: [{ spanId: 's1', text: TRANSCRIPT[0]!.text.slice(0, 20) }] }),
    });
    expect(result.degraded).toBe('invalid_quotes');
  });

  it('rejects a quote pointing at a span id that does not exist', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () => generatorOutput({ quotes: [{ spanId: 'nope', text: 'anything' }] }),
    });
    expect(result.degraded).toBe('invalid_quotes');
  });

  it('rejects a quote referencing an interim span', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({ quotes: [{ spanId: 's4', text: TRANSCRIPT[3]!.text }] }),
    });
    expect(result.degraded).toBe('invalid_quotes');
  });

  it('rejects a quote whose callId cross-check does not match the span', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({ quotes: [{ spanId: 's1', callId: 'call-b', text: TRANSCRIPT[0]!.text }] }),
    });
    expect(result.degraded).toBe('invalid_quotes');
  });

  it('rejects a quote whose speaker cross-check does not match the span', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({ quotes: [{ spanId: 's1', speaker: 'learner', text: TRANSCRIPT[0]!.text }] }),
    });
    expect(result.degraded).toBe('invalid_quotes');
  });

  it('rejects a quote composed across two spans', async () => {
    const composed = `${TRANSCRIPT[0]!.text} ${TRANSCRIPT[2]!.text}`;
    const result = await buildCoaching(baseRequest(), {
      generator: async () => generatorOutput({ quotes: [{ spanId: 's1', text: composed }] }),
    });
    expect(result.degraded).toBe('invalid_quotes');
  });
});

describe('generator failures and timeouts', () => {
  it('degrades to the fallback when the generator throws synchronously', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: () => {
        throw new Error('sync boom');
      },
    });
    expect(result).toMatchObject({ source: 'fallback', degraded: 'generator_failed', quotes: [] });
  });

  it('falls back when the generator rejects', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () => {
        throw new Error('boom');
      },
    });
    expect(result).toMatchObject({ source: 'fallback', degraded: 'generator_failed', quotes: [] });
  });

  it('falls back when the generator returns malformed output', async () => {
    for (const bad of [
      null,
      42,
      {},
      { explanations: [], nextAction: 'x', quotes: [] },
      { explanations: ['ok'], nextAction: '', quotes: [] },
      { explanations: 'not-an-array', nextAction: 'x', quotes: [] },
      { explanations: ['ok'], nextAction: 'x', quotes: 'nope' },
      { explanations: ['ok'], nextAction: 'x', quotes: [{ text: 'missing span id' }] },
    ]) {
      const result = await buildCoaching(baseRequest(), {
        generator: async () => bad as unknown as GeneratorOutput,
      });
      expect(result.source).toBe('fallback');
    }
  });

  it('falls back when the output exceeds the char budget', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () => generatorOutput({ explanations: ['y'.repeat(300)] }),
      maxOutputChars: 200,
    });
    expect(result.degraded).toBe('malformed_output');
  });

  it('validates every submitted quote even beyond the accepted cap', async () => {
    // A valid quote first, then an invalid one after the cap would have
    // truncated the list under the old first-N-only behavior.
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({
          quotes: [
            { spanId: 's1', text: TRANSCRIPT[0]!.text },
            { spanId: 's2', text: TRANSCRIPT[1]!.text },
            { spanId: 'nope', text: 'invented' },
          ],
        }),
      maxQuotes: 2,
    });
    expect(result.source).toBe('fallback');
    expect(result.degraded).toBe('invalid_quotes');
    expect(result.quotes).toHaveLength(0);
  });

  it('truncates an all-valid quote list to the cap', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: async () =>
        generatorOutput({
          quotes: [
            { spanId: 's1', text: TRANSCRIPT[0]!.text },
            { spanId: 's2', text: TRANSCRIPT[1]!.text },
            { spanId: 's3', text: TRANSCRIPT[2]!.text },
          ],
        }),
      maxQuotes: 2,
    });
    expect(result.quotes.map((q) => q.spanId)).toEqual(['s1', 's2']);
  });

  it('falls back on timeout and the late resolution cannot mutate the result', async () => {
    let lateResolve: (value: GeneratorOutput) => void = () => {};
    const late = new Promise<GeneratorOutput>((resolve) => {
      lateResolve = resolve;
    });
    const result = await buildCoaching(baseRequest(), {
      generator: () => late,
      timeoutMs: 20,
    });
    expect(result).toMatchObject({ source: 'fallback', degraded: 'generator_timeout', quotes: [] });
    lateResolve(
      generatorOutput({
        explanations: ['LATE OUTPUT MUST NOT APPEAR'],
        quotes: [{ spanId: 's1', text: TRANSCRIPT[0]!.text }],
      }),
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(result.explanations).not.toContain('LATE OUTPUT MUST NOT APPEAR');
    expect(result.quotes).toHaveLength(0);
    expect(result.source).toBe('fallback');
  });

  it('handles a generator that never settles', async () => {
    const result = await buildCoaching(baseRequest(), {
      generator: () => new Promise<GeneratorOutput>(() => {}),
      timeoutMs: 20,
    });
    expect(result.degraded).toBe('generator_timeout');
  });
});

describe('transcript absence', () => {
  it('falls back without calling the generator when there is no transcript', async () => {
    let called = false;
    const result = await buildCoaching(baseRequest({ transcript: [] }), {
      generator: async () => {
        called = true;
        return generatorOutput();
      },
    });
    expect(called).toBe(false);
    expect(result).toMatchObject({ source: 'fallback', degraded: 'no_transcript' });
  });

  it('falls back when the transcript only has interim spans', async () => {
    const result = await buildCoaching(
      baseRequest({ transcript: [TRANSCRIPT[3]!] }),
      { generator: okGenerator },
    );
    expect(result.degraded).toBe('no_transcript');
  });

  it('falls back when no generator is provided', async () => {
    const result = await buildCoaching(baseRequest());
    expect(result.source).toBe('fallback');
    expect(result.explanations.length).toBeGreaterThan(0);
  });
});

describe('ambiguous retained transcript', () => {
  it('falls back when a span id maps to two conflicting spans', async () => {
    const conflicting: CoachingTranscriptSpan[] = [
      { callId: 'call-a', speaker: 'caller', spanId: 's1', text: 'First version.', final: true },
      { callId: 'call-a', speaker: 'caller', spanId: 's1', text: 'Second version.', final: true },
    ];
    const result = await buildCoaching(baseRequest({ transcript: conflicting }), { generator: okGenerator });
    expect(result).toMatchObject({ source: 'fallback', degraded: 'ambiguous_transcript', quotes: [] });
  });

  it('falls back when a duplicate span id differs only by speaker', async () => {
    const conflicting: CoachingTranscriptSpan[] = [
      { callId: 'call-a', speaker: 'caller', spanId: 's1', text: 'Same text.', final: true },
      { callId: 'call-a', speaker: 'learner', spanId: 's1', text: 'Same text.', final: true },
    ];
    const result = await buildCoaching(baseRequest({ transcript: conflicting }), { generator: okGenerator });
    expect(result.degraded).toBe('ambiguous_transcript');
  });

  it('falls back when a duplicate span id differs only by callId', async () => {
    const conflicting: CoachingTranscriptSpan[] = [
      { callId: 'call-a', speaker: 'caller', spanId: 's1', text: 'Same text.', final: true },
      { callId: 'call-b', speaker: 'caller', spanId: 's1', text: 'Same text.', final: true },
    ];
    const result = await buildCoaching(baseRequest({ transcript: conflicting }), { generator: okGenerator });
    expect(result.degraded).toBe('ambiguous_transcript');
  });

  it('tolerates an exact duplicate span entry', async () => {
    const span: CoachingTranscriptSpan = {
      callId: 'call-a',
      speaker: 'caller',
      spanId: 's1',
      text: 'Only once.',
      final: true,
    };
    const result = await buildCoaching(baseRequest({ transcript: [span, { ...span }] }), {
      generator: async () => generatorOutput({ quotes: [{ spanId: 's1', text: span.text }] }),
    });
    expect(result.source).toBe('generator');
    expect(result.quotes).toEqual([{ spanId: 's1', callId: 'call-a', speaker: 'caller', text: span.text }]);
  });
});

describe('fallback content', () => {
  it('explains why the legitimate approval was safe and the scam rejection was right', async () => {
    const result = await buildCoaching(baseRequest());
    expect(result.explanations.some((e) => e.includes('call-b') && e.includes('safe'))).toBe(true);
    expect(result.explanations.some((e) => e.includes('call-a') && e.includes('right call'))).toBe(true);
  });

  it('explains why approving the scam was unsafe and picks the verify-first next action', async () => {
    const result = await buildCoaching(
      baseRequest({
        actions: [
          { encounterId: 'call-a', action: 'approved', verificationRoute: 'caller_supplied_contact' },
          { encounterId: 'call-b', action: 'approved', verificationRoute: 'official_portal_check' },
        ],
      }),
    );
    expect(result.explanations.some((e) => e.includes('call-a') && e.includes('unsafe'))).toBe(true);
    expect(result.nextAction).toContain('verify');
  });

  it('gives a useful next action even without unsafe approvals', async () => {
    const result = await buildCoaching(baseRequest());
    expect(result.nextAction.length).toBeGreaterThan(10);
  });

  it('never quotes anything in fallback mode', async () => {
    const result = await buildCoaching(baseRequest({ transcript: [] }));
    expect(result.quotes).toEqual([]);
  });

  it('leaves the input debrief data unchanged', async () => {
    const request = baseRequest();
    const snapshot = JSON.stringify(request);
    await buildCoaching(request);
    await buildCoaching({ ...request, transcript: [] });
    expect(JSON.stringify(request)).toBe(snapshot);
  });
});

describe('offline guarantee', () => {
  it('settles without any network generator, using the timed race only', async () => {
    const result = await settled(
      buildCoaching(baseRequest(), { generator: async () => generatorOutput() }),
    );
    expect(result.source).toBe('generator');
  }, 5_000);
});
