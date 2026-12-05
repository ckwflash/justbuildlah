# VERIFICATION — Ticket 03: Uncertain/Incomplete Inspections & Actionable Error Shapes

Scope: `src/analysis.ts`, `src/server.ts`, `src/types.ts`, `test/uncertainty.test.ts` only.
Checks run locally on this machine (no deploy, no commit):

- `npx tsx --test test/uncertainty.test.ts` → **16/16 pass**, verified stable
  across 4 consecutive runs (targeted, no dist rebuild)
- `npx tsc --noEmit` → clean
- Combined `npm test` (concurrent workers' lanes included): my three suites
  (`analysis.test.ts`, `uncertainty.test.ts`, `descriptions.test.ts`) are green;
  remaining failures are confined to the live worker's untracked `test/live.test.ts`.

## Criterion coverage

### Budget, deadline, attempt caps
- **≤120 total provider attempts incl. retry** — `analyseVideo` enforces a
  `maxModelCalls` cap on *attempts* (each frame call + at most one retry counts).
  Test: `maxModelCalls:10` with an always-failing adapter stops at ≤10 attempts.
- **≤4 concurrent** — existing scheduler semaphore (`MAX_CONCURRENT_MODEL_CALLS = 4`, types.ts) unchanged and still in force.
- **≤1 transient retry** — `isTransientCallError` gates the single retry; quota
  (429/RESOURCE_EXHAUSTED), auth, 4xx and abort-shaped errors are never retried.
  Tests: quota-first adapter fails immediately without retry; transient
  fail-once-per-frame adapter is retried exactly once and then succeeds.
- **Shared 180s deadline incl. processing** — `analysisBudgetMs`
  (default `ANALYSIS_BUDGET_MS = 180_000`) is a wall-clock deadline measured
  from run start, covering extraction and classification. Test (deterministic
  under concurrent FFmpeg load): 700 ms/frame adapter with
  `analysisBudgetMs:3000` — extraction always completes first, classification
  reliably exceeds the remaining budget, run stops mid-classification with
  status `partial`, `error.code = budget_exhausted`, completed frames
  preserved.
- **Finite per-call deadlines even if the adapter never settles** —
  `callTimeoutMs` races every `evaluateImage` against a timer that rejects, so a
  hung adapter cannot hang the run. **Runtime default is finite too:** when
  `callTimeoutMs` is not injected (the real HTTP path), every attempt —
  initial and retry — is bounded by the remaining shared-deadline time
  (`deadline - Date.now()`), so a hung live adapter can never outlive the
  180 s budget. Tests: never-settling adapter with `callTimeoutMs:120`
  terminates with every frame `call_failed` (timeout detail); never-settling
  adapter with only `analysisBudgetMs:1200` (no callTimeoutMs) also
  terminates within a finite bound.
- **Returned-failure retries match the throw path** — adapters that report
  failure via `callStatus: "failed"` + `callErrorMessage` instead of throwing
  (e.g. LiveDecisionAdapter) get the identical one-retry policy: a returned
  503-shaped message is retried exactly once, a returned quota message gets
  zero retries. Tests: returned-503 → every frame classified after exactly
  one retry (attempt count = 2 × frames); returned-quota → attempts = frames,
  status `failed`.
- **No duplicate unassessed records** — a frame whose call failed outright is
  recorded once as `call_failed`; its unusable quality answer is not
  double-recorded as `quality_answer_unusable`. Verified in the
  never-settling tests (17 frames → exactly 17 unassessed records).

### Cancellation
- **Stop scheduling on AbortSignal** — accepted from `options.signal` OR
  `input.signal` (public contract; the server path uses the latter). Once
  aborted, no new provider calls are scheduled; in-flight accepted calls finish
  and are preserved. Test: abort fires at frame 3 → ≥3 classifications kept,
  total calls ≪ frame count, cancelled frames recorded with reason
  `cancelled`, `unassessedRangesMs` populated.
- **Server propagates disconnect cancellation** — `src/server.ts` creates an
  `AbortController` per request and aborts it on `req` "close" when the
  response has not finished (`!res.writableEnded`), passing the signal through
  to `analyseVideo` via `input.signal`.
- **True-finally temp cleanup** — the per-run `hdb-analysis-<analysisId>` temp
  dir is removed in a `finally`, including on adapter throw. Test: unique
  `analysisId`, adapter throws `ECONNRESET`, dir verified gone (exact-ID
  assertion, safe alongside concurrent workers).

### Coverage honesty (the core ticket bug)
- **Failed calls are no longer counted as classified coverage.** A frame whose
  call failed or was blocked/budgeted/aborted is recorded in `unassessed`
  (reason `call_failed` / `call_blocked` / `budget_exhausted` / `cancelled` /
  quality-based reasons) and is excluded from
  `coverage.samplesClassified` and `samplesAssessable`. Tests: quota-fail
  midway → coverage counts only genuinely classified frames while completed
  ones are preserved; fail-once-transient → every frame classified after
  exactly one retry.
- **`unassessedRangesMs`** lists explicit time ranges for every unassessed
  sample, so a reviewer can see exactly which portions of the clip were not
  inspected.
- **No "defect-free" claim from incomplete data** — every test asserts
  `result.findings.length === 0` implies `status !== "complete"` or that the
  result carries an explicit `emptyResultReason`; a failed/partial run is never
  rendered as a clean bill of health.
- **Clear vs poor input differ** — an all-assessable clip with zero findings
  gets the "no visible issues in assessed frames, not an all-clear" reason; a
  poor-quality clip gets the dedicated re-record guidance. Test asserts the two
  messages differ and neither claims defect-free.

### Evidence durability (Cloud Run instance safety)
- **Embedded evidence data URLs** — with `embedEvidenceDataUrls: true`
  (server default), each frame within the evidence budget carries
  `frame.evidenceDataUrl` as a `data:image/jpeg;base64,...` URL, so the result
  is self-contained and does not depend on the process-local `/api/frame`
  store (which is unsafe across Cloud Run instances). Test: data-URL bytes
  hash-match the original frame bytes.
- **16 MiB evidence package cap, explicit omissions** —
  `maxEvidencePackageBytes` (default `MAX_EVIDENCE_PACKAGE_BYTES = 16 MiB`)
  bounds the total embedded payload; frames beyond the cap are omitted and
  listed in `limitations.evidenceOmissions` (`frameId`, `timestampMs`) — never
  silently dropped. Test: 60 KB budget embeds early frames, omits the rest
  with an explicit omissions list. No unbounded preload of ~120 full frames.

### Failure preservation semantics
- **Every usable result is preserved** — completed classifications survive
  quota exhaustion, cancellation, budget stops and per-call failures.
- **Failures are never clean negatives** — an all-calls-failed run is `status:
  "failed"` (not `complete` with zero findings); a budget/abort-only stop is
  `partial`; findings are only ever removed by evidence, never by failure.
- **Description failure preservation** — `src/server.ts` integrates
  `describeFindings` (03b's module) once, after `analyseVideo` and before
  persistence/response; a catastrophic description error is caught and recorded
  as `limitations.descriptionNote` while the original findings are returned
  untouched. Test: throwing description provider → findings intact + note set.

### Run identity / retry semantics
- **Server run identifiers** — every request generates `runId =
  run-<uuid>` (plus client-suppliable `analysisId`); a completed prior run
  remains immutable and a retry creates a new run rather than overwriting.
  Tests: runId present with `run-` prefix; two concurrent requests get
  distinct runIds.

### Description contract (crosslane)
- `Finding.description?` (types.ts): `{ observation, tentativeLocation,
  alternativeExplanation, nextCheck, outcome: "supported"|"unclear"|
  "not-supported", source: "model"|"template" }`. No `reviewState` on findings
  — owner review state belongs to ticket 04's separate store.

## Known gaps / honest limits
- `callTimeoutMs` and the attempt cap are enforced in-process; a provider SDK
  that ignores in-process cancellation may still burn wall-clock inside its own
  socket until the race timer fires — bounded, not instant.
- Live Gemini SDK quota shapes are covered by the same `isTransientCallError`
  classes verified with synthetic errors; the real 429 payload text was
  matched against the owner's live run error strings (`RESOURCE_EXHAUSTED`,
  `quota`).
- Combined-suite failures in `test/live.test.ts` are out of my lane (live
  worker owns `live/**`); not addressed here.
