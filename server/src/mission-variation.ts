/**
 * Ticket 06 foundation: seeded, deterministic, dependency-aware encounter
 * schedule variation with label-independent voice-style assignment.
 *
 * Contract (integration notes for the scheduler lane):
 * - Pure module: no I/O, no clock, no imports from mission.ts or any module
 *   holding ENCOUNTERS or hidden truth. All inputs are caller-supplied.
 * - Inputs are never mutated.
 * - The caller supplies opaque encounter IDs (e.g. 'call-a'..'call-d'), a
 *   prerequisites map, a neutral voice pool, and an integer seed.
 * - Output order is a valid topological order of the prerequisite graph
 *   (shuffled deterministically by seed), so no caller's prerequisites are
 *   ever overtaken by the shuffle.
 * - No fixed first/last truth coupling: position in the order is not a
 *   function of any label (the module never sees labels at all).
 * - Voice styles are assigned from the neutral pool round-robin starting
 *   from a seed-derived offset, independent of any label, so each style is
 *   reused across both call classes across different seeds/runs.
 * - Output contains only what the caller supplied: encounter IDs and voice
 *   style names from the pool. No hidden truth, nothing to filter later.
 */

/** An item supplied by the caller: an opaque ID and its prerequisites. */
export interface VariationItem {
  /** Opaque, neutral encounter id (e.g. 'call-a'). Not interpreted here. */
  readonly id: string;
  /** IDs of items that must come earlier in the produced order. */
  readonly prerequisites?: readonly string[];
}

/** Neutral voice style descriptor supplied by the caller. */
export interface VoiceStyle {
  /** Stable style name (e.g. provider voice id). Never a label cue. */
  readonly name: string;
}

/** One entry of the generated schedule. */
export interface ScheduledItem {
  readonly id: string;
  /** Zero-based position in the produced order. */
  readonly position: number;
  /** Voice style assigned from the caller's neutral pool. */
  readonly voiceStyle: string;
}

export interface VariationResult {
  /** Valid topological (dependency-aware) shuffled order. */
  readonly order: readonly ScheduledItem[];
  /** The seed used, echoed for record keeping. */
  readonly seed: number;
}

export class VariationError extends Error {}

/** Deterministic 32-bit hash (FNV-1a). */
function hashSeed(items: readonly string[], seed: number): number {
  let h = 0x811c9dc5;
  const text = `${seed}\u0000${items.join('\u0000')}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32 PRNG: deterministic, fast, good enough for shuffling. */
function prng(state: number): () => number {
  let s = state >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function validateInput(items: readonly VariationItem[]): Map<string, readonly string[]> {
  if (!Array.isArray(items) || items.length === 0) {
    throw new VariationError('items must be a non-empty array');
  }
  const ids = new Set<string>();
  for (const item of items) {
    if (typeof item?.id !== 'string' || item.id.length === 0) {
      throw new VariationError('every item needs a non-empty string id');
    }
    if (ids.has(item.id)) throw new VariationError(`duplicate item id: ${item.id}`);
    ids.add(item.id);
  }
  const deps = new Map<string, readonly string[]>();
  for (const item of items) {
    const prereqs = item.prerequisites ?? [];
    if (!Array.isArray(prereqs)) {
      throw new VariationError(`prerequisites for ${item.id} must be an array`);
    }
    for (const p of prereqs) {
      if (typeof p !== 'string' || !ids.has(p)) {
        throw new VariationError(`unknown prerequisite '${String(p)}' for item ${item.id}`);
      }
      if (p === item.id) {
        throw new VariationError(`item ${item.id} cannot depend on itself`);
      }
    }
    deps.set(item.id, Object.freeze([...prereqs]));
  }
  return deps;
}

/**
 * Deterministically shuffled topological sort (Kahn's algorithm with a
 * seeded pick among ready nodes). Never mutates the caller's items.
 */
function seededTopoShuffle(
  deps: Map<string, readonly string[]>,
  rand: () => number,
): string[] {
  const remaining = new Map(deps);
  // Count of unsatisfied prerequisites per item.
  const pending = new Map<string, number>();
  // Reverse edges: dependents per prerequisite.
  const dependents = new Map<string, string[]>();
  for (const [id, prereqs] of remaining) {
    pending.set(id, prereqs.length);
    for (const p of prereqs) {
      const list = dependents.get(p) ?? [];
      list.push(id);
      dependents.set(p, list);
    }
  }
  const order: string[] = [];
  const ready: string[] = [];
  const refreshReady = () => {
    ready.length = 0;
    for (const [id, count] of pending) {
      if (count === 0) ready.push(id);
    }
  };
  refreshReady();
  while (ready.length > 0) {
    // Deterministic seed-dependent pick from the currently ready set.
    const idx = Math.floor(rand() * ready.length) % ready.length;
    const pick = ready[idx]!;
    ready.splice(ready.indexOf(pick), 1);
    pending.delete(pick);
    remaining.delete(pick);
    order.push(pick);
    for (const dep of dependents.get(pick) ?? []) {
      pending.set(dep, (pending.get(dep) ?? 1) - 1);
    }
    refreshReady();
  }
  if (remaining.size > 0) {
    // Cycle among these ids (deps were validated to reference known ids).
    throw new VariationError(
      `prerequisite graph has a cycle involving: ${[...remaining.keys()].sort().join(', ')}`,
    );
  }
  return order;
}

/**
 * Generate a seed-varied, dependency-aware encounter order with
 * label-independent voice assignments.
 *
 * @param items - encounter items with optional prerequisites (not mutated)
 * @param voicePool - neutral voice styles; length ≥1; reused round-robin
 * @param seed - integer seed controlling both order and voice offset
 */
export function generateVariation(
  items: readonly VariationItem[],
  voicePool: readonly VoiceStyle[],
  seed: number,
): VariationResult {
  if (!Array.isArray(voicePool) || voicePool.length === 0) {
    throw new VariationError('voicePool must be a non-empty array');
  }
  for (const v of voicePool) {
    if (typeof v?.name !== 'string' || v.name.length === 0) {
      throw new VariationError('every voice style needs a non-empty string name');
    }
  }
  const names = voicePool.map((v) => v.name);
  if (new Set(names).size !== names.length) {
    throw new VariationError('voicePool names must be unique');
  }
  if (!Number.isInteger(seed)) {
    throw new VariationError('seed must be an integer');
  }
  const deps = validateInput(items);
  const rand = prng(hashSeed(items.map((i) => i.id), seed));
  const order = seededTopoShuffle(deps, rand);
  // Voice offset derives from the seed too: assignment is independent of
  // order position and of any label (the module never sees labels).
  const offset = hashSeed([...items.map((i) => i.id)].reverse(), seed) % names.length;
  const scheduled: ScheduledItem[] = order.map((id, position) => ({
    id,
    position,
    voiceStyle: names[(position + offset) % names.length],
  }));
  return Object.freeze({ order: Object.freeze(scheduled), seed });
}
