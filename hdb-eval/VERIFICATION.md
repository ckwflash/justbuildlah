# hdb-eval VERIFICATION — ticket 05 (PARTIAL status preserved)

Ticket 05 remains **partially complete**. This file states exactly what is
implemented and verified, and what is blocked, so nobody mistakes scaffolding
for measured results.

## Verified in this workspace (all checks pass, deterministic, offline)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | pass (tsc --noEmit, strict) |
| Build | `npm run build` | pass |
| Tests | `npm test` | 14/14 pass (node:test + tsx) |
| Dev report determinism | `node dist/cli.js dev testdata /tmp/preds.json` run twice, `diff` | byte-identical reports |
| Dev/holdout separation | dev report contains no holdout reference; path guard test | pass |
| Holdout seal + freeze verification | tamper test | run aborts with `manifest hash mismatch` / `seal mismatch` |
| Leakage guard | same physical space / physical issue across splits | aborted with explicit leak list |
| One-to-one matching | duplicate predictions on one GT issue | 1 TP + 2 duplicate FPs |
| Wilson interval | wilson95(10,12) ≈ 55–95% | matches spec example |

Test files: `test/eval-harness.test.ts` (deterministic synthetic fixtures only,
regenerated into a tmp dir by `scripts/make-synthetic-dataset.ts`).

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

1. **Real owner clips do not exist.** Recording consented footage across
   ≥2 physical flats/rooms, ≥2 phones, varied light is a HUMAN task. Empty
   templates: `data/dev/README-dev-template.md`,
   `data/holdout/README-holdout-template.md`. Nothing was invented to fill
   them: no annotation in `data/` exists, and none is fabricated.
2. **Dataset floors unreachable**: ≥20 clips, ≥30 distinct issues, ≥8
   negative/confusing clips, ≥8 holdout clips, ≥12 holdout issues, ≥10
   holdout positives per category claim. With zero real clips, NO measured
   performance number exists anywhere in this package; every metric in a
   report over the synthetic dataset has denominator 0 / `null` values, and
   synthetic clips are listed under `syntheticClipsExcluded`.
3. **Pipelines A and B live implementations are deferred**: they need
   ticket 02 to export `analyseVideo` from `hdb-app/src/analysis.ts` and the
   result types in `hdb-app/src/types.ts`. That directory does not exist yet
   in this workspace. Pipeline C additionally needs ticket 03. Integration
   is intentionally deferred rather than approximated — no duplicate video
   analysis logic was written.
4. **No paid evaluation has been run** (and none may be run until a labelled
   real dataset exists). `GEMINI_API_KEY` was not used; no network model
   calls were made.

## What slowed the loop

- Ticket 02's `hdb-app/` module was absent, so the bridge had to be defined
  purely from the task description of its future exports; integration code
  for A/B/C is deliberately left unwritten rather than guessed.
- A real bug found and fixed during testing: `note: undefined` fields
  serialize as JSON `null`, silently breaking seal reproducibility; the
  canonical-JSON seal now matches what is recomputed from disk (fixture
  generator fixed; the seal test now guards this class of bug).
- The leakage guard initially skipped synthetic clips entirely, which made
  real-space leakage untestable with fixtures; it now skips only synthetic
  SPACE identities and always checks real spaces and physical-issue keys.

## Remaining work to finish ticket 05 (not started, needs 02/03 + data)

### Orchestrator review: unresolved scoring defects

The 14 passing tests establish scaffolding behaviour only. Review identified
the following defects; this harness must not support measured accuracy claims
until they are corrected and covered by regression tests:

- `matchPredictions` matches category and timestamp without comparing physical
  issue identity on the prediction, so distinct simultaneous issues can match.
- The holdout runner loads both splits to check leakage, then scores both
  development and holdout clips instead of only holdout clips.
- `MatchResult.falsePositives` omits `duplicate_fp` outcomes.
- Candidate and combined queues share one matching pass; an uncertain finding
  can consume a ground-truth match before a candidate is scored.
- `scoreClip` prefers assessed duration over source duration, which can distort
  time-based denominators on partial clips.

See `tickets/hdb-checker/PROGRESS.md` for the ticket 06 freeze dependency.

- Wrap ticket 02's `analyseVideo` as pipelines A and B; ticket 03's workflow
  as pipeline C.
- Collect + annotate real clips to the spec floors; freeze a real dataset.
- Run and record the actual comparison tables, raw + owner-corrected scoring,
  against the proposed demo gates.
