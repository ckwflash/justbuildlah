/**
 * Ticket 05 harness tests — deterministic, offline, synthetic-labelled only.
 * Covers: one-to-one duplicate handling, failed clips retained in
 * denominators, dev/holdout leakage guard, deterministic report tables,
 * sealing enforcement, tolerance rules and synthetic exclusion.
 */

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

import type { ClipAnnotation, DatasetManifest } from "../src/annotation-schema.js";
import { computeSeal, verifyAnnotation, checkSplitLeakage } from "../src/seal.js";
import { matchPredictions } from "../src/matching.js";
import { aggregate, wilson95 } from "../src/metrics.js";
import {
  assertWithinRoot,
  loadSavedPredictions,
  runEvaluation,
  scoreClip,
} from "../src/runner.js";
import { SyntheticPipeline } from "../src/synthetic-pipeline.js";
import { makeSyntheticDataset } from "../scripts/make-synthetic-dataset.js";

let tmp: string;
let manifest: DatasetManifest;

before(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "hdb-eval-test-"));
  manifest = await makeSyntheticDataset(tmp);
});

after(async () => {
  await rm(tmp, { recursive: true, force: true });
});

function ann(spec: Partial<ClipAnnotation> & Pick<ClipAnnotation, "clipId" | "issues">): ClipAnnotation {
  const base: ClipAnnotation = {
    schemaVersion: "hdb-eval-annotation-1",
    clipId: spec.clipId,
    videoFile: null,
    videoSha256: null,
    provenance: {
      provenance: "synthetic_test",
      consent: "synthetic_not_real_footage",
      physicalSpace: { kind: "synthetic_space", label: `synthetic:${spec.clipId}` },
    },
    assessability: { judgement: "assessable" },
    issues: spec.issues,
    annotationSeal: null,
    annotatedBy: "test",
    annotatedAt: "2026-01-01T00:00:00Z",
    synthetic: true,
    ...spec,
  } as ClipAnnotation;
  return base;
}

test("matching: one GT issue matches once; duplicate predictions are false positives", () => {
  const gt = [
    { issueId: "g1", category: "visible_crack" as const, physicalIssueKey: "pi-1", visibleIntervalSec: [2, 6] as [number, number] },
  ];
  const result = matchPredictions(gt, [
    { predictionId: "p1", category: "visible_crack", intervalSec: [3, 4] },
    { predictionId: "p2", category: "visible_crack", intervalSec: [4, 5] },
    { predictionId: "p3", category: "visible_crack", intervalSec: [5, 6] },
  ]);
  assert.equal(result.truePositives, 1);
  assert.equal(result.duplicates, 2);
  assert.equal(result.falsePositives, 0);
  // the duplicates point at the same GT issue
  const dups = result.records.filter((r) => r.outcome === "duplicate_fp");
  assert.ok(dups.every((r) => r.gtIssueId === "g1"));
  assert.deepEqual(result.missedGtIssueIds, []);
});

test("matching: category must agree even when intervals overlap", () => {
  const gt = [
    { issueId: "g1", category: "visible_crack" as const, physicalIssueKey: "pi-1", visibleIntervalSec: [2, 6] as [number, number] },
  ];
  const result = matchPredictions(gt, [
    { predictionId: "p1", category: "visible_chip", intervalSec: [3, 4] },
  ]);
  assert.equal(result.truePositives, 0);
  assert.equal(result.falsePositives, 1);
  assert.deepEqual(result.missedGtIssueIds, ["g1"]);
});

test("matching: 2s tolerance honoured only with evidence-identity support", () => {
  const gt = [
    { issueId: "g1", category: "peeling_finish" as const, physicalIssueKey: "pi-1", visibleIntervalSec: [5, 8] as [number, number] },
  ];
  const noSupport = matchPredictions(gt, [
    { predictionId: "p1", category: "peeling_finish", intervalSec: [9, 10] }, // evidence ts 9 = 1s past end
  ]);
  assert.equal(noSupport.truePositives, 0);

  const supported = matchPredictions(gt, [
    { predictionId: "p1", category: "peeling_finish", intervalSec: [9, 10], evidenceTimestampSec: 9, evidenceSupportsIdentity: true },
  ]);
  assert.equal(supported.truePositives, 1);
  assert.equal(supported.records[0]!.usedTolerance, true);

  const beyondTolerance = matchPredictions(gt, [
    { predictionId: "p1", category: "peeling_finish", intervalSec: [11, 12], evidenceTimestampSec: 11, evidenceSupportsIdentity: true },
  ]);
  assert.equal(beyondTolerance.truePositives, 0);
});

test("sealing: edited-after-seal annotations are rejected", () => {
  const a = ann({
    clipId: "c1",
    issues: [{ issueId: "i1", category: "visible_chip", physicalIssueKey: "pi-9", visibleIntervalSec: [0, 2], description: "chip", evidenceImages: [] }],
  });
  a.annotationSeal = computeSeal(a);
  verifyAnnotation(a); // ok
  a.issues[0]!.visibleIntervalSec = [0, 5]; // tamper
  assert.throws(() => verifyAnnotation(a), /seal mismatch/);
});

test("leakage guard: same physical space or issue across splits aborts", () => {
  const mk = (clipId: string, split: string, space: string, piKey: string) => ({
    clipId,
    split,
    annotation: ann({
      clipId,
      issues: [{ issueId: "i1", category: "visible_crack", physicalIssueKey: piKey, visibleIntervalSec: [0, 1], description: "x", evidenceImages: [] }],
      provenance: {
        provenance: "synthetic_test",
        consent: "synthetic_not_real_footage",
        physicalSpace: { kind: "real_space", spaceId: space },
      } as never,
    }),
  });
  // distinct spaces: ok
  assert.doesNotThrow(() =>
    checkSplitLeakage([mk("a", "dev", "flat-1-living", "p1"), mk("b", "holdout", "flat-2-living", "p2")]),
  );
  // same space across splits: throws
  assert.throws(
    () => checkSplitLeakage([mk("a", "dev", "flat-1-living", "p1"), mk("b", "holdout", "flat-1-living", "p2")]),
    /leakage detected[\s\S]*flat-1-living/,
  );
  // same physical issue across splits: throws
  assert.throws(
    () => checkSplitLeakage([mk("a", "dev", "flat-1-living", "p1"), mk("b", "holdout", "flat-9-kitchen", "p1")]),
    /leakage detected[\s\S]*p1/,
  );
});

test("failed pipeline runs stay in denominators with unassessed duration", () => {
  const a = ann({
    clipId: "f1",
    issues: [{ issueId: "i1", category: "visible_crack", physicalIssueKey: "pi-f", visibleIntervalSec: [0, 4], description: "x", evidenceImages: [] }],
  });
  a.annotationSeal = computeSeal(a);
  const { score, perCategory } = scoreClip(a, undefined, { defaultDurationSec: 30 });
  assert.equal(score.match, null);
  assert.equal(score.gtIssueCount, 1);
  assert.equal(score.unassessedSeconds, 30);
  // GT still counted in the per-category denominators
  assert.equal(perCategory.get("visible_crack")!.gt, 1);

  const metrics = aggregate(
    [score],
    [{ category: "visible_crack", gtIssues: 1, tp: 0, fp: 0 }],
    [{ category: "visible_crack", gt: 1, candidateTp: 0, candidateFp: 0, combinedTp: 0, combinedFp: 0 }],
  );
  assert.equal(metrics.clipCount, 1);
  assert.equal(metrics.failedClipCount, 1);
  assert.equal(metrics.candidate.recall.denominator, 1);
  assert.equal(metrics.candidate.recall.numerator, 0);
});

test("Wilson interval: spec example (10/12) roughly 55-95%", () => {
  const w = wilson95(10, 12);
  assert.ok(w.low > 0.55 && w.low < 0.60, `low ${w.low}`);
  assert.ok(w.high > 0.90 && w.high < 0.96, `high ${w.high}`);
});

test("synthetic pipeline refuses to be measured: runner excludes synthetic clips from reports", async () => {
  const predictions = {
    pipelineId: "B_decision1_frames",
    configSnapshotSha256: "snap-test",
    modelId: "synthetic-script-v1",
    byClip: {
      "syn-dev-01": {
        status: "ok" as const,
        findings: [
          { category: "visible_crack" as const, intervalSec: [1.5, 2.5] as [number, number] },
          { category: "visible_chip" as const, intervalSec: [6, 7] as [number, number] },
        ],
        candidateFindingIds: ["s1-placeholder-not-used"],
        uncertainFindingIds: [],
        unassessedIntervalsSec: [],
        requestCount: 1,
        latencyMs: 5,
        costUsd: null,
      },
    },
  };
  const report = await runEvaluation({ datasetRoot: tmp, manifest, predictions, split: "dev", generatedAt: "FIXED" });
  // all 4 dev clips are synthetic => excluded => empty measured report
  assert.deepEqual(report.syntheticClipsExcluded.sort(), ["syn-dev-01", "syn-dev-02", "syn-dev-03", "syn-dev-04"]);
  assert.equal(report.metrics.clipCount, 0);
  assert.equal(report.sealedHoldout, false);
});

test("dev command path guard: traversal outside the split root is refused", () => {
  assert.throws(() => assertWithinRoot("/x/data/dev", "/x/data/holdout/c/annotation.json"), /escapes the permitted root/);
  assert.doesNotThrow(() => assertWithinRoot("/x/data/dev", "/x/data/dev/c/annotation.json"));
});

test("deterministic tables: same saved predictions reproduce byte-identical reports", async () => {
  const predictions = {
    pipelineId: "B_decision1_frames",
    configSnapshotSha256: "snap-fixed",
    modelId: "synthetic-script-v1",
    byClip: {},
  };
  const a = await runEvaluation({ datasetRoot: tmp, manifest, predictions, split: "dev", generatedAt: "FIXED" });
  const b = await runEvaluation({ datasetRoot: tmp, manifest, predictions, split: "dev", generatedAt: "FIXED" });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("holdout run verifies full frozen manifest; tampered annotation aborts", async () => {
  // Read a holdout annotation, tamper, expect the holdout run to fail.
  const file = path.join(tmp, "data/holdout/syn-hold-01/annotation.json");
  const original = await readFile(file, "utf8");
  const tampered = JSON.parse(original);
  tampered.issues[0]!.visibleIntervalSec = [3, 9];
  await writeFile(file, JSON.stringify(tampered, null, 2) + "\n");
  try {
    await assert.rejects(
      () =>
        runEvaluation({
          datasetRoot: tmp,
          manifest,
          predictions: { pipelineId: "x", configSnapshotSha256: "s", modelId: null, byClip: {} },
          split: "holdout",
        }),
      /manifest hash mismatch|seal mismatch/,
    );
  } finally {
    await writeFile(file, original);
  }
});

test("holdout split of the synthetic dataset passes the cross-split leakage guard", async () => {
  const report = await runEvaluation({
    datasetRoot: tmp,
    manifest,
    predictions: { pipelineId: "x", configSnapshotSha256: "s", modelId: null, byClip: {} },
    split: "holdout",
  });
  assert.equal(report.split, "holdout");
  assert.equal(report.sealedHoldout, true);
});

test("saved predictions loader validates shape", async () => {
  const p = path.join(tmp, "bad-preds.json");
  await writeFile(p, JSON.stringify({ pipelineId: "x" }));
  await assert.rejects(() => loadSavedPredictions(p), /missing pipelineId\/byClip/);
});

test("config snapshot hash is deterministic and covers model/thresholds/sampling", async () => {
  const s1 = new SyntheticPipeline([], { modelId: "m1", versions: { q: "v1" }, sampling: "1fps", thresholds: { t: 0.8 } });
  const s2 = new SyntheticPipeline([], { modelId: "m1", versions: { q: "v1" }, sampling: "1fps", thresholds: { t: 0.8 } });
  const s3 = new SyntheticPipeline([], { modelId: "m2", versions: { q: "v1" }, sampling: "1fps", thresholds: { t: 0.8 } });
  assert.equal(s1.configSnapshot.snapshotSha256, s2.configSnapshot.snapshotSha256);
  assert.notEqual(s1.configSnapshot.snapshotSha256, s3.configSnapshot.snapshotSha256);
});
