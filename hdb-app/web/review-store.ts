/**
 * HDB Checker — owner review persistence (ticket 04).
 *
 * IndexedDB persistence for the current device:
 *   - the source video Blob;
 *   - one IMMUTABLE AnalysisResult JSON per analysis run (keyed by runId);
 *   - evidence images (Blobs) per run+frame, fetched from /api/frame/:id or
 *     taken from frame.evidenceDataUrl when present (ticket 03b);
 *   - owner actions keyed `${runId}:${findingId}` — a NEW run NEVER overwrites
 *     the kept/edited state of a prior run (prior runs stay selectable);
 *   - merge groups per run (member finding keys, merged flag);
 *   - inspection meta (area label, filename, active run, pending-request flag,
 *     last video position for refresh restore).
 *
 * Invariants (spec):
 * - Review states are pending/kept/dismissed; pending is the DEFAULT and only
 *   an explicit owner action changes it. Owner actions live separately from
 *   the immutable model analysis.
 * - Storage failure is EXPLICIT: QuotaExceededError surfaces as a typed
 *   StorageUnavailableError so the UI can offer export-before-leaving — there
 *   is no fake successful save.
 * - `window.__hdbForceQuotaError = true` is a labelled test hook used by the
 *   browser acceptance script to inject storage exhaustion; it is never set
 *   by the application itself.
 */

export type ReviewState = "pending" | "kept" | "dismissed";

/** One owner action (or owner-added finding) for one AI/owner finding. */
export interface OwnerFindingRecord {
  /** `${runId}:${findingId}` for AI findings; `m-<uuid>` for owner findings. */
  findingKey: string;
  runId: string;
  origin: "ai" | "owner";
  state: ReviewState;
  /** Owner-editable location (overrides the model suggestion when set). */
  location?: string;
  /** Owner notes shown in the report. */
  notes?: string;
  /** Owner-corrected observation text (overrides the model text when set). */
  observation?: string;
  /** Owner-added category (manual findings). */
  category?: string;
  /** Evidence timestamp in ms (manual findings; AI timestamps are immutable). */
  timestampMs?: number;
  /** Manual finding canvas snapshot, or owner-replaced evidence (data URL). */
  evidenceDataUrl?: string;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface ReviewGroupRecord {
  runId: string;
  /** Default: the findingId. A merged group gets a synthetic id. */
  groupId: string;
  /** Finding KEYS in display order; [0] is the primary member. */
  memberKeys: string[];
  merged: boolean;
  label?: string;
}

export interface RunRecord {
  runId: string;
  /** Immutable AnalysisResult JSON exactly as returned by the server. */
  result: unknown;
  createdAtIso: string;
  /** Adapter name from the result (audit: live vs recorded/synthetic). */
  adapterName?: string;
}

export interface InspectionMeta {
  inspectionId: string;
  areaLabel: string;
  filename: string;
  createdAtIso: string;
  /** Most recent completed run (active review target). */
  activeRunId?: string;
  /** True while an analysis request is in flight; restored as retryable. */
  pendingRequest?: boolean;
  pendingSinceIso?: string;
  /** Last video playback position (ms) for refresh restore. */
  lastVideoTime?: number;
}

export interface StoredInspection {
  meta: InspectionMeta;
  videoBlob?: Blob;
  runs: RunRecord[];
  /** All owner actions across runs, keyed by findingKey. */
  actions: Map<string, OwnerFindingRecord>;
  /** Merge groups, keyed `${runId}:${groupId}`. */
  groups: Map<string, ReviewGroupRecord>;
}

/** Typed storage failure — the UI MUST handle it explicitly. */
export class StorageUnavailableError extends Error {
  constructor(message: string, public readonly detail?: string) {
    super(message);
    this.name = "StorageUnavailableError";
  }
}

const DB_NAME = "hdb-inspection-review";
const DB_VERSION = 1;
const STORE_META = "meta";
const STORE_VIDEO = "video";
const STORE_RUNS = "runs";
const STORE_EVIDENCE = "evidence";
const STORE_ACTIONS = "actions";
const STORE_GROUPS = "groups";
const META_KEY = "current";

declare global {
  interface Window {
    /** Labelled TEST hook: force QuotaExceededError on every IDB write. */
    __hdbForceQuotaError?: boolean;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new StorageUnavailableError("IndexedDB is not available in this browser."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
      if (!db.objectStoreNames.contains(STORE_VIDEO)) db.createObjectStore(STORE_VIDEO);
      if (!db.objectStoreNames.contains(STORE_RUNS)) db.createObjectStore(STORE_RUNS);
      if (!db.objectStoreNames.contains(STORE_EVIDENCE)) db.createObjectStore(STORE_EVIDENCE);
      if (!db.objectStoreNames.contains(STORE_ACTIONS)) db.createObjectStore(STORE_ACTIONS);
      if (!db.objectStoreNames.contains(STORE_GROUPS)) db.createObjectStore(STORE_GROUPS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(new StorageUnavailableError("Could not open the local inspection database.", String(req.error)));
    req.onblocked = () =>
      reject(new StorageUnavailableError("The local inspection database is locked by another tab."));
  });
}

function isQuotaError(err: unknown): boolean {
  const e = err as { name?: string; code?: number };
  return e?.name === "QuotaExceededError" || e?.code === 22;
}

/** Single IDB request → Promise, with quota-force test hook + typed errors. */
function idbDone<T>(req: IDBRequest<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      const err = req.error;
      if (isQuotaError(err)) {
        reject(new StorageUnavailableError(
          `Local storage is full — the ${what} could not be saved.`,
          "Export your report before leaving, then delete some saved inspections or free up device space.",
        ));
      } else {
        reject(new StorageUnavailableError(`Could not save the ${what}.`, String(err)));
      }
    };
  });
}

async function put(store: string, key: IDBValidKey, value: unknown, what: string): Promise<void> {
  if (window.__hdbForceQuotaError) {
    throw new StorageUnavailableError(
      `Local storage is full — the ${what} could not be saved.`,
      "Export your report before leaving, then delete some saved inspections or free up device space.",
    );
  }
  const db = await openDb();
  try {
    const tx = db.transaction(store, "readwrite");
    await idbDone(tx.objectStore(store).put(value, key), what);
  } finally {
    db.close();
  }
}

async function get<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  try {
    const tx = db.transaction(store, "readonly");
    return await idbDone<T | undefined>(tx.objectStore(store).get(key) as IDBRequest<T | undefined>, `${store} read`);
  } finally {
    db.close();
  }
}

async function getAllEntries<T>(store: string): Promise<Array<{ key: IDBValidKey; value: T }>> {
  const db = await openDb();
  try {
    const tx = db.transaction(store, "readonly");
    const os = tx.objectStore(store);
    const keys = await idbDone<IDBValidKey[]>(os.getAllKeys(), `${store} keys`);
    const values = await idbDone<T[]>(os.getAll(), `${store} values`);
    return keys.map((key, i) => ({ key, value: values[i] as T }));
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// Inspection persistence
// ---------------------------------------------------------------------------

export function makeFindingKey(runId: string, findingId: string): string {
  return `${runId}:${findingId}`;
}

export function newManualFindingId(): string {
  return `m-${crypto.randomUUID()}`;
}

/** Persist everything about a completed analysis run. Old runs are untouched. */
export async function saveRun(
  meta: InspectionMeta,
  videoBlob: Blob,
  result: unknown,
  adapterName: string,
  evidenceBlobs: Map<string, Blob>,
): Promise<void> {
  const runId = (result as { metadata?: { runId?: string } }).metadata?.runId;
  if (!runId) throw new Error("Analysis result has no runId; refusing to store an unidentifiable run.");
  const run: RunRecord = {
    runId,
    result,
    createdAtIso: new Date().toISOString(),
    adapterName,
  };
  const storedMeta: InspectionMeta = {
    ...meta,
    activeRunId: runId,
    pendingRequest: false,
  };
  if (window.__hdbForceQuotaError) {
    throw new StorageUnavailableError(
      "Local storage is full — the analysis could not be saved.",
      "Export your report before leaving, then delete some saved inspections or free up device space.",
    );
  }
  const db = await openDb();
  try {
    const write = async (what: string, fn: (tx: IDBTransaction) => void): Promise<void> => {
      const tx = db.transaction([STORE_META, STORE_VIDEO, STORE_RUNS, STORE_EVIDENCE], "readwrite");
      let settled = false;
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => { settled = true; resolve(); };
        tx.onabort = () => { settled = true; reject(tx.error); };
        tx.onerror = () => { settled = true; reject(tx.error); };
      });
      fn(tx);
      await done;
      if (isQuotaError(tx.error)) {
        throw new StorageUnavailableError(
          `Local storage is full — the ${what} could not be saved.`,
          "Export your report before leaving, then delete some saved inspections or free up device space.",
        );
      }
    };

    // Video first: it is the largest irreplaceable item; if it fails the run
    // is NOT stored and the caller surfaces the quota error explicitly.
    await write("source video", (tx) => {
      tx.objectStore(STORE_VIDEO).put(videoBlob, META_KEY);
    });
    await write("inspection metadata", (tx) => {
      tx.objectStore(STORE_META).put(storedMeta, META_KEY);
    });
    await write("analysis run", (tx) => {
      tx.objectStore(STORE_RUNS).put(run, runId);
    });
    if (evidenceBlobs.size > 0) {
      await write("evidence images", (tx) => {
        const os = tx.objectStore(STORE_EVIDENCE);
        for (const [frameId, blob] of evidenceBlobs) {
          os.put(blob, `${runId}/${frameId}`);
        }
      });
    }
  } catch (err) {
    if (isQuotaError(err)) {
      throw new StorageUnavailableError(
        "Local storage is full — the analysis could not be saved.",
        "Export your report before leaving, then delete some saved inspections or free up device space.",
      );
    }
    throw err;
  } finally {
    db.close();
  }
}

/** Load the full stored inspection (all runs + all owner actions). */
export async function loadInspection(): Promise<StoredInspection | undefined> {
  const meta = await get<InspectionMeta>(STORE_META, META_KEY);
  if (!meta) return undefined;
  const videoBlob = await get<Blob>(STORE_VIDEO, META_KEY);
  const runs = (await getAllEntries<RunRecord>(STORE_RUNS)).map((e) => e.value);
  runs.sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
  const actions = new Map<string, OwnerFindingRecord>();
  for (const e of await getAllEntries<OwnerFindingRecord>(STORE_ACTIONS)) {
    actions.set(String(e.key), e.value);
  }
  const groups = new Map<string, ReviewGroupRecord>();
  for (const e of await getAllEntries<ReviewGroupRecord>(STORE_GROUPS)) {
    groups.set(String(e.key), e.value);
  }
  return { meta, videoBlob, runs, actions, groups };
}

export async function saveOwnerAction(record: OwnerFindingRecord): Promise<void> {
  await put(STORE_ACTIONS, record.findingKey, record, "review edit");
}

export async function saveOwnerActions(records: OwnerFindingRecord[]): Promise<void> {
  if (records.length === 0) return;
  if (window.__hdbForceQuotaError) {
    throw new StorageUnavailableError(
      "Local storage is full — the review edits could not be saved.",
      "Export your report before leaving, then delete some saved inspections or free up device space.",
    );
  }
  const db = await openDb();
  try {
    const tx = db.transaction(STORE_ACTIONS, "readwrite");
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
    for (const r of records) tx.objectStore(STORE_ACTIONS).put(r, r.findingKey);
    await done;
  } catch (err) {
    if (isQuotaError(err)) {
      throw new StorageUnavailableError(
        "Local storage is full — the review edits could not be saved.",
        "Export your report before leaving, then delete some saved inspections or free up device space.",
      );
    }
    throw err;
  } finally {
    db.close();
  }
}

export async function saveGroup(group: ReviewGroupRecord): Promise<void> {
  await put(STORE_GROUPS, `${group.runId}:${group.groupId}`, group, "grouping change");
}

export async function loadEvidenceBlob(runId: string, frameId: string): Promise<Blob | undefined> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_EVIDENCE, "readonly");
      const req = tx.objectStore(STORE_EVIDENCE).get([runId, frameId]);
      req.onsuccess = () => resolve((req.result as { blob: Blob } | undefined)?.blob);
      req.onerror = () => reject(req.error ?? new Error("evidence read failed"));
    });
  } finally {
    db.close();
  }
}

export async function savePendingRequest(meta: InspectionMeta, pending: boolean): Promise<void> {
  const stored: InspectionMeta = pending
    ? { ...meta, pendingRequest: true, pendingSinceIso: new Date().toISOString() }
    : { ...meta, pendingRequest: false };
  await put(STORE_META, META_KEY, stored, "request state");
}

export async function saveLastVideoTime(seconds: number): Promise<void> {
  const meta = await get<InspectionMeta>(STORE_META, META_KEY);
  if (!meta) return;
  await put(STORE_META, META_KEY, { ...meta, lastVideoTime: seconds }, "playback position");
}

/** Delete the whole local inspection (owner control over retained footage). */
export async function deleteInspection(): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction([STORE_META, STORE_VIDEO, STORE_RUNS, STORE_EVIDENCE, STORE_ACTIONS, STORE_GROUPS], "readwrite");
    for (const s of [STORE_META, STORE_VIDEO, STORE_RUNS, STORE_EVIDENCE, STORE_ACTIONS, STORE_GROUPS]) {
      tx.objectStore(s).clear();
    }
  } finally {
    db.close();
  }
}

/** Storage estimate for the quota hint (best-effort; never throws). */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | undefined> {
  try {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
    }
  } catch {
    /* best-effort only */
  }
  return undefined;
}
