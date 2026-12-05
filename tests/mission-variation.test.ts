import { describe, expect, it } from 'vitest';
import {
  generateVariation,
  VariationError,
  type VariationItem,
  type VoiceStyle,
} from '../server/src/mission-variation';

// Synthetic encounter IDs matching the neutral ids that exist in the app
// (call-a..call-d). No hidden truth is imported or encoded here: truths used
// in this file are SYNTHETIC and exist only inside tests.
const IDS = ['call-a', 'call-b', 'call-c', 'call-d'] as const;

const POOL: readonly VoiceStyle[] = [
  { name: 'style-1' },
  { name: 'style-2' },
  { name: 'style-3' },
];

/** Synthetic label map for the four ids — test-only, never shipped. */
const SYNTHETIC_TRUTH: Record<string, 'scam' | 'legitimate'> = {
  'call-a': 'legitimate',
  'call-b': 'scam',
  'call-c': 'legitimate',
  'call-d': 'scam',
};

function itemsWithDeps(
  prereqs: Partial<Record<(typeof IDS)[number], readonly string[]>>,
): VariationItem[] {
  return IDS.map((id) => ({ id, prerequisites: prereqs[id] ?? [] }));
}

describe('generateVariation — validation', () => {
  it('rejects empty items and empty voice pool', () => {
    expect(() => generateVariation([], POOL, 1)).toThrow(VariationError);
    expect(() => generateVariation(itemsWithDeps({}), [], 1)).toThrow(VariationError);
  });

  it('rejects duplicate ids, unknown prerequisites, self-dependency', () => {
    const dup: VariationItem[] = [
      { id: 'call-a' },
      { id: 'call-a' },
      { id: 'call-b' },
      { id: 'call-c' },
      { id: 'call-d' },
    ];
    expect(() => generateVariation(dup, POOL, 1)).toThrow(VariationError);
    expect(() =>
      generateVariation(itemsWithDeps({ 'call-b': ['call-z'] }), POOL, 1),
    ).toThrow(VariationError);
    expect(() =>
      generateVariation(itemsWithDeps({ 'call-a': ['call-a'] }), POOL, 1),
    ).toThrow(VariationError);
  });

  it('rejects cyclic prerequisite graphs', () => {
    const cyclic: VariationItem[] = [
      { id: 'call-a', prerequisites: ['call-b'] },
      { id: 'call-b', prerequisites: ['call-c'] },
      { id: 'call-c', prerequisites: ['call-a'] },
      { id: 'call-d' },
    ];
    expect(() => generateVariation(cyclic, POOL, 7)).toThrow(/cycle/);
  });

  it('rejects non-integer seed and duplicate voice names', () => {
    expect(() => generateVariation(itemsWithDeps({}), POOL, 1.5)).toThrow(VariationError);
    expect(() =>
      generateVariation(
        itemsWithDeps({}),
        [{ name: 'x' }, { name: 'x' }],
        1,
      ),
    ).toThrow(VariationError);
  });
});

describe('generateVariation — dependency correctness', () => {
  const DEPS = { 'call-c': ['call-a' as const], 'call-d': ['call-b' as const] };

  it('every id appears exactly once', () => {
    for (const seed of [0, 1, 42, 999, 123456]) {
      const { order } = generateVariation(itemsWithDeps(DEPS), POOL, seed);
      expect(order.map((o) => o.id).sort()).toEqual([...IDS].sort());
      expect(new Set(order.map((o) => o.id)).size).toBe(IDS.length);
      expect(order.map((o) => o.position)).toEqual([0, 1, 2, 3]);
    }
  });

  it('prerequisites always precede dependents', () => {
    for (const seed of [0, 1, 2, 3, 5, 8, 13, 21, 34, 55]) {
      const { order } = generateVariation(itemsWithDeps(DEPS), POOL, seed);
      const pos = new Map(order.map((o) => [o.id, o.position]));
      expect(pos.get('call-a')!).toBeLessThan(pos.get('call-c')!);
      expect(pos.get('call-b')!).toBeLessThan(pos.get('call-d')!);
    }
  });
});

describe('generateVariation — variation across seeds', () => {
  it('produces at least two different valid orders across dozens of seeds', () => {
    const orders = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const { order } = generateVariation(itemsWithDeps({}), POOL, seed);
      orders.add(order.map((o) => o.id).join('>'));
    }
    expect(orders.size).toBeGreaterThanOrEqual(2);
  });

  it('voice styles get reused across synthetic labels across seeds (no label cue)', () => {
    // For each synthetic label class, collect which voice styles it received
    // across many seeds. Each class must see more than one style, and the
    // two classes' style sets must overlap — a style is never tied to a class.
    for (const label of ['scam', 'legitimate'] as const) {
      const stylesPerLabel = new Set<string>();
      for (let seed = 0; seed < 60; seed++) {
        const { order } = generateVariation(itemsWithDeps({}), POOL, seed);
        for (const o of order) {
          if (SYNTHETIC_TRUTH[o.id] === label) stylesPerLabel.add(o.voiceStyle);
        }
      }
      expect(stylesPerLabel.size).toBeGreaterThan(1);
    }
    const scamStyles = new Set<string>();
    const legitStyles = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const { order } = generateVariation(itemsWithDeps({}), POOL, seed);
      for (const o of order) {
        (SYNTHETIC_TRUTH[o.id] === 'scam' ? scamStyles : legitStyles).add(o.voiceStyle);
      }
    }
    for (const s of scamStyles) expect(legitStyles.has(s)).toBe(true);
  });

  it('output exposes only opaque ids and pool names (no hidden truth)', () => {
    const { order } = generateVariation(itemsWithDeps({}), POOL, 3);
    const serialized = JSON.stringify(order);
    for (const id of IDS) {
      expect(serialized).toContain(id);
    }
    for (const style of POOL) {
      expect(serialized).toContain(style.name);
    }
    expect(serialized).not.toMatch(/scam|legitimate|truth/i);
  });
});

describe('generateVariation — determinism and purity', () => {
  it('same inputs and seed give identical output', () => {
    const a = generateVariation(itemsWithDeps({ 'call-d': ['call-a'] }), POOL, 99);
    const b = generateVariation(itemsWithDeps({ 'call-d': ['call-a'] }), POOL, 99);
    expect(b).toEqual(a);
  });

  it('does not mutate caller input', () => {
    const items = itemsWithDeps({ 'call-c': ['call-a'] });
    const snapshot = JSON.stringify(items);
    generateVariation(items, POOL, 5);
    expect(JSON.stringify(items)).toBe(snapshot);
  });

  it('different seeds give different results (not all identical)', () => {
    const results = new Set<string>();
    for (let seed = 0; seed < 12; seed++) {
      const { order } = generateVariation(itemsWithDeps({}), POOL, seed);
      results.add(JSON.stringify(order.map((o) => [o.id, o.voiceStyle])));
    }
    expect(results.size).toBeGreaterThan(1);
  });
});
