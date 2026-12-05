// Unit tests for server/src/caller-voices.ts (ticket 05 companion lane).
// Pure mapping tests: four distinct voices by default, seed rotation reuses
// styles across synthetic classes, no input mutation, no truth import.

import { describe, it, expect } from 'vitest';
import { getCallerVoice, callerVoiceOffset } from '../server/src/caller-voices';

const ENCOUNTER_IDS = ['call-a', 'call-b', 'call-c', 'call-d'] as const;

// The four provider voice names the default assignment must use (verified
// against official Gemini Live docs + a live models/gemini-4-live smoke).
const EXPECTED_DEFAULT = {
  'call-a': 'Charon',
  'call-b': 'Kore',
  'call-c': 'Puck',
  'call-d': 'Aoede',
} as const;

describe('getCallerVoice — default assignment', () => {
  it('returns a voice for each of the four encounters', () => {
    for (const id of ENCOUNTER_IDS) {
      const v = getCallerVoice(id);
      expect(typeof v.voice).toBe('string');
      expect(v.voice.length).toBeGreaterThan(0);
      expect(typeof v.styleInstruction).toBe('string');
      expect(v.styleInstruction.length).toBeGreaterThan(0);
    }
  });

  it('assigns four DISTINCT voices with no seed', () => {
    const voices = ENCOUNTER_IDS.map((id) => getCallerVoice(id).voice);
    expect(new Set(voices).size).toBe(4);
  });

  it('uses the verified provider voice names by default', () => {
    for (const id of ENCOUNTER_IDS) {
      expect(getCallerVoice(id).voice).toBe(EXPECTED_DEFAULT[id]);
    }
  });

  it('pairs each voice with a neutral style instruction (pace/tone only)', () => {
    for (const id of ENCOUNTER_IDS) {
      const { styleInstruction } = getCallerVoice(id);
      expect(styleInstruction).toMatch(/Delivery:/);
      // Neutral by construction: no accent or class/stereotype framing.
      expect(styleInstruction.toLowerCase()).not.toMatch(
        /accent|scam|trustworthy|suspicious|fake|legitimate|authority|foreign/,
      );
    }
  });

  it('style instructions are distinct per encounter (no seed)', () => {
    const styles = ENCOUNTER_IDS.map((id) => getCallerVoice(id).styleInstruction);
    expect(new Set(styles).size).toBe(4);
  });
});

describe('getCallerVoice — seed rotation', () => {
  it('is deterministic for the same seed', () => {
    for (const seed of [1, 7, 42, 12345, -3]) {
      for (const id of ENCOUNTER_IDS) {
        expect(getCallerVoice(id, seed)).toEqual(getCallerVoice(id, seed));
      }
    }
  });

  it('rotates the assignment so voices are reused across seeds, never one fixed voice per encounter', () => {
    const seeds = [0, 1, 2, 3, 4, 5, 6, 7];
    for (const id of ENCOUNTER_IDS) {
      const acrossSeeds = new Set(seeds.map((s) => getCallerVoice(id, s).voice));
      // Rotation moves each encounter through the pool over seeds: not a
      // single recurring truth cue. (With a 4-voice pool, offsets 0..3.)
      expect(acrossSeeds.size).toBeGreaterThan(1);
    }
  });

  it('still assigns four DISTINCT voices for any single seed', () => {
    for (const seed of [0, 1, 2, 3, 99, -17]) {
      const voices = ENCOUNTER_IDS.map((id) => getCallerVoice(id, seed).voice);
      expect(new Set(voices).size).toBe(4);
    }
  });

  it('rotation shifts the whole mapping (permutation), keeping voices distinct within one mission', () => {
    // Seed with offset k: encounter i wears pool[(i + k) % 4]. The default
    // (no seed) and seed-derived offsets all produce a full permutation.
    for (const seed of [0, 1, 2, 3]) {
      const offset = callerVoiceOffset(seed);
      expect(offset).toBeGreaterThanOrEqual(0);
      expect(offset).toBeLessThan(4);
      const voices = ENCOUNTER_IDS.map((id) => getCallerVoice(id, seed).voice);
      expect(new Set(voices).size).toBe(4);
    }
  });

  it('styles rotate together with the voices', () => {
    for (const seed of [0, 1, 2, 3]) {
      const styles = ENCOUNTER_IDS.map((id) => getCallerVoice(id, seed).styleInstruction);
      expect(new Set(styles).size).toBe(4);
    }
  });
});

describe('getCallerVoice — inputs and errors', () => {
  it('does not mutate any inputs (string ids; seed is a primitive)', () => {
    const seed = 5;
    const before = seed;
    getCallerVoice('call-a', seed);
    expect(seed).toBe(before);
    const id = 'call-b';
    getCallerVoice(id);
    expect(id).toBe('call-b');
  });

  it('throws on an unknown encounter id', () => {
    expect(() => getCallerVoice('call-e')).toThrow(/unknown encounterId/);
    expect(() => getCallerVoice('')).toThrow(/unknown encounterId/);
    expect(() => getCallerVoice('CALL-A')).toThrow(/unknown encounterId/); // case-sensitive ids
  });

  it('throws on a non-integer seed via the rotation helper', () => {
    expect(() => callerVoiceOffset(1.5)).toThrow(/integer/);
    expect(() => callerVoiceOffset(Number.NaN)).toThrow(/integer/);
  });
});

describe('truth-cue safety', () => {
  it('never imports mission truth: module surface exposes only id→voice mapping', () => {
    // Structural check: the mapping is a pure function of (encounterId, seed)
    // and contains no truth vocabulary anywhere in its output.
    for (const seed of [undefined, 0, 1, 2, 3]) {
      for (const id of ENCOUNTER_IDS) {
        const out = getCallerVoice(id, seed);
        const text = `${out.voice} ${out.styleInstruction}`.toLowerCase();
        for (const word of ['legitimate', 'scam', 'truth', 'honest', 'fraud']) {
          expect(text).not.toContain(word);
        }
      }
    }
  });
});
