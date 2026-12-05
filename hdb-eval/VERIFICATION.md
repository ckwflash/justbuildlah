# hdb-eval VERIFICATION — ticket 05 (PARTIAL status preserved)

Ticket 05 remains **partially complete**. This file states exactly what is
implemented and verified, and what is blocked, so nobody mistakes scaffolding
for measured results.

## Scoring-defect fixes (orchestrator review round, all regression-tested)

The five scoring defects from the review are FIXED and each is covered by a
regression test in `test/eval-harness.test.ts` (defect 1×2, 2, 3, 4, 5×2 plus
a failed/poor-clip denominators test):

1. **Identity is mandatory for every match.** A prediction must carry the
   human-audited `matchedPhysicalIssueKey` (saved at the prediction/audit
   seam on each finding). The matcher NEVER infers identity from
   time/category: a prediction without the key is recorded as
   `missing_identity` and counted as a false positive (`matching.ts`).
   Same-category simultaneous distinct issues match only via explicit
   identity keys.
2. **Holdout scores ONLY holdout clips.** The holdout command still LOADS dev
   annotations (for the full-manifest freeze check and cross-split leakage
   guard) but the scoring loop filters to holdout clips only; no dev clip id
   appears anywhere in a holdout report (`runner.ts runEvaluation`).
3. **`duplicate_fp` counts as a false positive exactly once.** It is included
   in `MatchResult.falsePositives`, in the per-category FP counters and hence
   in the precision denominator (tp + fp counts every wrong prediction
   once; `matching.ts`, `metrics.ts`).
4. **Queues are matched independently.** The candidate queue and the
   uncertain queue are each matched against FRESH ground truth; the saved
   order of findings is irrelevant to candidate metrics. A GT issue matched
   by both queues is one combined TP plus one combined FP (the redundant
   uncertain prediction). `aggregate` now builds candidate metrics from the
   independent candidate pass, never from the combined audit record
   (`runner.ts scoreClip`, `metrics.ts aggregate`).
5. **Time denominators use the ACTUAL source clip duration.**
   `assessedDurationSec` no longer overrides `annotation.durationSec` for
   FP/minute or uncertain/minute. Unassessed ranges are unioned (overlaps
   count once) and clamped to the source duration
   (`unassessedSecondsFromIntervals`), so partial/overlapping interval lists
   cannot overcount.

## Review fix round 1 (orchestrator review, all regression-tested)

Four follow-up defects found by the post-fix review are FIXED:

6. **Per-category combinedFp missed candidate nonmatches.** Global
   `combinedFp` already counted candidate false positives, but the per-category
   tally only added uncertain-queue contributions. Candidate nonmatches are
   now tallied into per-category `combinedFp` too (regression:
   candidate FP + uncertain TP ⇒ per-category combinedFp 1, combinedTp 1).
7. **uncertain_input double-counted unassessed time.** A clip with status
   `uncertain_input` added the full source duration ON TOP of the unioned
   `unassessedIntervalsSec`, so the total could exceed the clip. Now: with a
   known source duration the unassessed time IS the source duration; without
   one, the clamped union of the declared intervals is used (regression:
   uncertain_input with full overlapping intervals ⇒ exactly 40 s of a 40 s
   clip).
8. **Public identity fields on `PipelineFinding`.**
   `matchedPhysicalIssueKey` and `evidenceSupportsIdentity` are now declared
   on the public `PipelineFinding` type (`src/pipeline-bridge.ts`), so saved
   prediction producers supply the mandatory human-audit fields type-safely
   instead of via unsafe casts (the casts in `src/runner.ts` are gone).
9. **`withinInterval` distance restored.** A timestamp beyond the 2 s
   tolerance returned `distance: 0`, which corrupted nearest-miss reporting;
   it now returns the actual distance to the interval edge.

Preserved invariants (still tested): failed/uncertain/poor-input clips stay
in denominators; synthetic clips are excluded from measured reports; dev
never reads holdout; tolerance (≤2 s) still requires explicit
`evidenceSupportsIdentity`.

9. **`withinInterval` distance restored.** A timestamp beyond the 2 s
   tolerance returned `distance: 0`, which corrupted nearest-miss reporting;
   it now returns the actual distance to the interval edge.

Docs updated to current reality: `hdb-app` and `analyseVideo` exist (ticket 02
landed); the owner demo clip exists but is model-exposed development material
with NO independent annotations, so no measured dataset exists and no
performance number is claimed.

## Verified in this workspace (all checks pass, deterministic, offline)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | pass (tsc --noEmit, strict) |
| Build | `npm run build` | pass |
| Tests | `npm test` | 24/24 pass (node:test + tsx) |
| Dev report determinism | `node dist/cli.js dev testdata /tmp/preds.json` run twice, `diff` | byte-identical reports |
| Dev/holdout separation | dev report contains no holdout reference; path guard test | pass |
| Holdout seal + freeze verification | tamper test | run aborts with `manifest hash mismatch` / `seal mismatch` |
| Leakage guard | same physical space / physical issue across splits | aborted with explicit leak list |
| One-to-one matching | duplicate predictions on one GT issue | 1 TP + 2 duplicate FPs |
| Wilson interval | wilson95(10,12) ≈ 55–95% | matches spec example |

Test files: `test/eval-harness.test.ts` (deterministic synthetic fixtures only,
regenerated into a tmp dir by `scripts/make-synthetic-dataset.ts`).

### Adjacent bugs fixed while testing the defects

- `aggregate` built its `candidate` block from the combined audit match (which
  includes uncertain findings), inflating candidate tp/fp when a clip had an
  uncertain finding; candidate metrics now come from the independent
  candidate-queue pass only.
- Per-category counters were tallied from the saved-order audit pass, which
  mislabelled candidate/uncertain contributions; they now come from the
  independent queue passes.
- `note: undefined`-style `null`-serialization had already been fixed for
  seals; the identity field follows the same discipline (absent ≠ inferred).

## Implemented

- Annotation manifest schema with human physical-issue identity labels
  (`physicalIssueKey`), visible intervals, categories aligned with
  hdb-classifier `hdb-surface-q1`, provenance + consent labels,
  second-reviewer fields, `synthetic` marker.
- Sealing: sha256 over canonical JSON; runner refuses unsealed or post-seal
  edited annotations; dataset freeze hash (`dataset.json` →
  `manifestSha256`) detects any post-freeze annotation change.
- Split assignment with structural leakage guard (physical space AND physical
  issue may not appear in both dev and holdout).
- Pipeline injection bridge (`EvaluationPipeline`) with frozen config
  snapshot (model / question-set / thresholds / sampling + sha256). Pipelines
  A, B, C plug in here; the harness contains no video-analysis logic.
- Matching: category + physical issue + visible interval; ≤2 s tolerance only
  when `evidenceSupportsIdentity` is explicitly asserted; strict one-to-one
  (repeats are duplicate false positives).
- Metrics: numerators/denominators + 95% Wilson; candidate vs combined
  recall/precision; FP/minute; duplicate rate; uncertain groups/minute;
  unassessed duration; per-category support with ≥10-holdout-positives claim
  gate; request count, latency, cost (`null` when unknown, never estimated).
  Failed/uncertain/poor-input clips stay in denominators; synthetic clips are
  excluded from measured reports.
- CLI: `dev` (reads ONLY `data/dev/**`, traversal-guarded), `holdout` (only
  command that may read `data/holdout/**`; verifies full frozen manifest and
  cross-split leakage first), `check` (reads no annotation contents).
- Deterministic scoring of SAVED predictions: no model calls in the runner;
  same saved predictions → byte-identical tables.

## Blocked (human/data blockers — recorded, not worked around)

1. **No independently annotated real clips exist.** The owner demo clip
   (`hdb-app/fixtures/owner-demo-clip.mp4`) is model-exposed development
   material with no independent human annotations, so it is not evaluation
   data. Recording consented footage across ≥2 physical flats/rooms, ≥2
   phones, varied light — and annotating it independently of the model — is a
   HUMAN task. Empty templates: `data/dev/README-dev-template.md`,
   `data/holdout/README-holdout-template.md`. Nothing was invented to fill
   them: no annotation in `data/` exists, and none is fabricated.
2. **Dataset floors unreachable**: ≥20 clips, ≥30 distinct issues, ≥8
   negative/confusing clips, ≥8 holdout clips, ≥12 holdout issues, ≥10
   holdout positives per category claim. With zero real clips, NO measured
   performance number exists anywhere in this package; every metric in a
   report over the synthetic dataset has denominator 0 / `null` values, and
   synthetic clips are listed under `syntheticClipsExcluded`.
3. **Pipelines A and B live implementations are deferred**: `hdb-app` exists
   now and exports `analyseVideo` from `hdb-app/src/analysis.ts` (ticket 02
   landed); wiring it through the existing `EvaluationPipeline` injection seam
   is prepared but was not part of this defect round. Pipeline C additionally
   needs ticket 03. Integration is intentionally deferred rather than
   approximated — no duplicate video analysis logic was written.
4. **No paid evaluation has been run** (and none may be run until a labelled
   real dataset exists). `GEMINI_API_KEY` was not used; no network model
   calls were made.

## What slowed the loop

- Ticket 02's `hdb-app/` module was absent at the time, so the bridge had to
  be defined purely from the task description of its future exports;
  integration code for A/B/C is deliberately left unwritten rather than
  guessed. (`hdb-app` and `analyseVideo` exist NOW — see blocker 3.)
- The owner demo clip (`hdb-app/fixtures/owner-demo-clip.mp4`, ticket 04) is
  model-exposed development material WITHOUT independent annotations; it
  cannot serve as evaluation ground truth and does not change blocker 1.
- A real bug found and fixed during testing: `note: undefined` fields
  serialize as JSON `null`, silently breaking seal reproducibility; the
  canonical-JSON seal now matches what is recomputed from disk (fixture
  generator fixed; the seal test now guards this class of bug).
- The leakage guard initially skipped synthetic clips entirely, which made
  real-space leakage untestable with fixtures; it now skips only synthetic
  SPACE identities and always checks real spaces and physical-issue keys.

## Remaining work to finish ticket 05 (not started, needs 02/03 + data)

All five scoring defects listed by the review are now FIXED (see top of this
file). Still outstanding:

- Wrap ticket 02's `analyseVideo` as pipelines A and B; ticket 03's workflow
  as pipeline C (integration can be prepared via the existing
  `EvaluationPipeline` injection seam; the 03 moving interface and duplicate
  analysis are NOT guessed at here).
- Collect + annotate real clips to the spec floors; freeze a real dataset.
- Run and record the actual comparison tables, raw + owner-corrected scoring,
  against the proposed demo gates.

Remaining A/B/C + real-data blockers (unchanged by this defect round):

- **A/B/C pipelines**: still deferred on tickets 02 and 03 exports; the
  injection seam is unchanged and no analysis logic was duplicated.
- **Real data**: zero real clips exist; all dataset floors unreachable; no
  measured performance number exists anywhere in this package (blockers 1–4
  above all stand).
