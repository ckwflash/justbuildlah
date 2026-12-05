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
    { predictionId: "p1", category: "visible_crack", intervalSec: [3, 4], matchedPhysicalIssueKey: "pi-1" },
    { predictionId: "p2", category: "visible_crack", intervalSec: [4, 5], matchedPhysicalIssueKey: "pi-1" },
    { predictionId: "p3", category: "visible_crack", intervalSec: [5, 6], matchedPhysicalIssueKey: "pi-1" },
  ]);
  assert.equal(result.truePositives, 1);
  assert.equal(result.duplicates, 2);
  // duplicate_fp IS a false positive: it counts in the precision denominator
  // (tp + fp = 3 predictions, 1 correct).
  assert.equal(result.falsePositives, 2);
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
    // Even with the right identity key, a wrong category cannot match.
    { predictionId: "p1", category: "visible_chip", intervalSec: [3, 4], matchedPhysicalIssueKey: "pi-1" },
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
    { predictionId: "p1", category: "peeling_finish", intervalSec: [9, 10], matchedPhysicalIssueKey: "pi-1" }, // evidence ts 9 = 1s past end
  ]);
  assert.equal(noSupport.truePositives, 0);

  const supported = matchPredictions(gt, [
    { predictionId: "p1", category: "peeling_finish", intervalSec: [9, 10], evidenceTimestampSec: 9, evidenceSupportsIdentity: true, matchedPhysicalIssueKey: "pi-1" },
  ]);
  assert.equal(supported.truePositives, 1);
  assert.equal(supported.records[0]!.usedTolerance, true);

  const beyondTolerance = matchPredictions(gt, [
    { predictionId: "p1", category: "peeling_finish", intervalSec: [11, 12], evidenceTimestampSec: 11, evidenceSupportsIdentity: true, matchedPhysicalIssueKey: "pi-1" },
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

// ---------------------------------------------------------------------------
// Regression tests for the five scoring defects (VERIFICATION.md review).
// ---------------------------------------------------------------------------

import { scoreClip as scoreClipFn, unassessedSecondsFromIntervals } from "../src/runner.js";
import type { SavedPredictions } from "../src/runner.js";
import { matchPredictions as matchFn } from "../src/matching.js";

type Issue = ClipAnnotation["issues"][number];

function issue(spec: Partial<Issue> & Pick<Issue, "issueId" | "category">): Issue {
  return {
    physicalIssueKey: `pi-${spec.issueId}`,
    visibleIntervalSec: [0, 10],
    description: "test issue",
    evidenceImages: [],
    ...spec,
  } as Issue;
}

/** Sealed non-synthetic annotation, suitable for scoreClip. */
function realAnn(clipId: string, issues: Issue[], durationSec?: number): ClipAnnotation {
  const a = ann({ clipId, issues, synthetic: false, durationSec } as Partial<ClipAnnotation>);
  a.annotationSeal = computeSeal(a);
  verifyAnnotation(a);
  return a;
}

function preds(
  findings: Array<{
    category: ClipAnnotation["issues"][number]["category"];
    intervalSec: [number, number];
    evidenceTimestampSec?: number;
    evidenceSupportsIdentity?: boolean;
    matchedPhysicalIssueKey?: string;
  }>,
  queue: Array<"c" | "u">,
  extra?: Partial<SavedPredictions["byClip"][string]>,
): SavedPredictions["byClip"][string] {
  return {
    status: "ok",
    findings,
    candidateFindingIds: queue.map((q, i) => (q === "c" ? `p${i + 1}` : "")).filter(Boolean),
    uncertainFindingIds: queue.map((q, i) => (q === "u" ? `p${i + 1}` : "")).filter(Boolean),
    unassessedIntervalsSec: [],
    requestCount: 1,
    latencyMs: 1,
    costUsd: null,
    ...extra,
  };
}

test("defect 1: missing human-audited identity => unmatched even with agreeing category+time", () => {
  const a = realAnn("idn-1", [
    issue({ issueId: "g1", category: "visible_crack", physicalIssueKey: "pi-k1", visibleIntervalSec: [2, 6] }),
  ]);
  // prediction lands dead-centre in the interval with the right category, but
  // carries NO matchedPhysicalIssueKey — identity must never be inferred.
  const { score } = scoreClipFn(a, preds([
    { category: "visible_crack", intervalSec: [3, 4] },
  ], ["c"]));
  assert.equal(score.match!.truePositives, 0);
  assert.equal(score.match!.falsePositives, 1);
  assert.equal(score.match!.records[0]!.outcome, "missing_identity");
  assert.deepEqual(score.match!.missedGtIssueIds, ["g1"]);
});

test("defect 1: same-category simultaneous distinct issues match only via explicit identity", () => {
  const a = realAnn("idn-2", [
    issue({ issueId: "g1", category: "visible_crack", physicalIssueKey: "pi-crack-A", visibleIntervalSec: [2, 6] }),
    issue({ issueId: "g2", category: "visible_crack", physicalIssueKey: "pi-crack-B", visibleIntervalSec: [2, 6] }),
  ]);
  // Two overlapping same-category GT issues, two predictions: each prediction
  // carries an explicit identity, so BOTH match (previously the greedy pass
  // could double-count one issue or match on time alone).
  const { score, perCategory } = scoreClipFn(a, preds([
    { category: "visible_crack", intervalSec: [3, 4], matchedPhysicalIssueKey: "pi-crack-A" },
    { category: "visible_crack", intervalSec: [4, 5], matchedPhysicalIssueKey: "pi-crack-B" },
  ], ["c", "c"]));
  assert.equal(score.match!.truePositives, 2);
  assert.equal(score.match!.falsePositives, 0);
  assert.equal(perCategory.get("visible_crack")!.candidateTp, 2);
  // Wrong identity keys: neither matches.
  const bad = scoreClipFn(a, preds([
    { category: "visible_crack", intervalSec: [3, 4], matchedPhysicalIssueKey: "pi-unknown" },
    { category: "visible_crack", intervalSec: [4, 5], matchedPhysicalIssueKey: "pi-unknown" },
  ], ["c", "c"]));
  assert.equal(bad.score.match!.truePositives, 0);
  assert.deepEqual(bad.score.match!.missedGtIssueIds, ["g1", "g2"]);
});

test("defect 2: holdout command scores ONLY holdout clips (dev predictions ignored)", async () => {
  // tmp dataset: 4 dev + 3 holdout synthetic clips, all synthetic => all
  // excluded. Instead verify via scored-clip identity: inject a dev clipId
  // into predictions; the holdout report must not score any dev clip even
  // though the runner loaded dev annotations for the leakage guard.
  const allPreds: SavedPredictions = {
    pipelineId: "B_decision1_frames",
    configSnapshotSha256: "s",
    modelId: "m",
    byClip: {
      "syn-dev-01": preds([], []),
      "syn-dev-02": preds([], []),
      "syn-dev-03": preds([], []),
      "syn-dev-04": preds([], []),
    },
  };
  // dev run: dev clips scored (then excluded as synthetic) => clipCount 0 but
  // syntheticClipsExcluded lists exactly the dev clips.
  const devReport = await runEvaluation({ datasetRoot: tmp, manifest, predictions: allPreds, split: "dev", generatedAt: "F" });
  assert.deepEqual(devReport.syntheticClipsExcluded.sort(), ["syn-dev-01", "syn-dev-02", "syn-dev-03", "syn-dev-04"]);
  // holdout run: only the 3 holdout clips are scored/excluded — dev clips are
  // NOT in the holdout report at all despite being loaded for leakage guard.
  const holdReport = await runEvaluation({ datasetRoot: tmp, manifest, predictions: allPreds, split: "holdout", generatedAt: "F" });
  assert.deepEqual(holdReport.syntheticClipsExcluded.sort(), ["syn-hold-01", "syn-hold-02", "syn-hold-03"]);
  assert.equal(holdReport.metrics.clipCount, 0);
  assert.ok(!JSON.stringify(holdReport).includes("syn-dev"));
});

test("defect 3: duplicate_fp counts in falsePositives and precision denominator exactly once", () => {
  const a = realAnn("dup-1", [
    issue({ issueId: "g1", category: "visible_chip", physicalIssueKey: "pi-dup", visibleIntervalSec: [0, 5] }),
  ]);
  const { score, perCategory } = scoreClipFn(a, preds([
    { category: "visible_chip", intervalSec: [1, 2], matchedPhysicalIssueKey: "pi-dup" },
    { category: "visible_chip", intervalSec: [2, 3], matchedPhysicalIssueKey: "pi-dup" },
    { category: "visible_chip", intervalSec: [3, 4], matchedPhysicalIssueKey: "pi-dup" },
  ], ["c", "c", "c"]));
  assert.equal(score.match!.truePositives, 1);
  assert.equal(score.match!.duplicates, 2);
  assert.equal(score.match!.falsePositives, 2); // duplicates ARE false positives
  // precision denominator = tp + fp = 3, i.e. every prediction counted once
  const row = perCategory.get("visible_chip")!;
  assert.equal(row.candidateTp, 1);
  assert.equal(row.candidateFp, 2);
});

test("defect 4: uncertain-first order cannot steal a candidate true positive", async () => {
  const a = realAnn("q-1", [
    issue({ issueId: "g1", category: "water_stain_appearance", physicalIssueKey: "pi-q", visibleIntervalSec: [2, 6] }),
  ]);
  // The UNCERTAIN finding appears FIRST in the saved findings array and points
  // at the same GT issue; the candidate finding comes later. With independent
  // per-queue matching the candidate must still get its TP, and the uncertain
  // duplicate becomes a combined FP (not a candidate FP).
  const { score, perCategory } = scoreClipFn(a, preds([
    { category: "water_stain_appearance", intervalSec: [3, 4], matchedPhysicalIssueKey: "pi-q" }, // p1: uncertain
    { category: "water_stain_appearance", intervalSec: [4, 5], matchedPhysicalIssueKey: "pi-q" }, // p2: candidate
  ], ["u", "c"]));
  // candidate queue scored independently: 1 TP
  assert.equal(perCategory.get("water_stain_appearance")!.candidateTp, 1);
  assert.equal(perCategory.get("water_stain_appearance")!.candidateFp, 0);
  // combined: same GT matched by both queues => 1 combined TP + 1 combined FP
  assert.equal(score.combinedTp, 1);
  assert.equal(score.combinedFp, 1);
  // candidate precision denominator = 1 (not inflated by the uncertain dup)
  const m = aggregate(
    [score],
    [{ category: "water_stain_appearance", gtIssues: 1, tp: 1, fp: 0 }],
    [{ category: "water_stain_appearance", gt: 1, candidateTp: 1, candidateFp: 0, combinedTp: 1, combinedFp: 1 }],
  );
  assert.equal(m.candidate.precision.numerator, 1);
  assert.equal(m.candidate.precision.denominator, 1);
  assert.equal(m.combined.precision.denominator, 2);
  assert.equal(m.combined.recall.numerator, 1);
});

test("round1: candidate nonmatches are tallied in per-category combinedFp (candidate FP + uncertain TP)", async () => {
  const a = realAnn("r1-cfp", [
    issue({ issueId: "g1", category: "visible_crack", physicalIssueKey: "pi-r1a", visibleIntervalSec: [2, 6] }),
  ]);
  // p1 (candidate): right identity+category but 5s outside the interval AND
  // evidenceSupportsIdentity unset => candidate FP. p2 (uncertain): matches g1.
  const { score, perCategory } = scoreClipFn(a, preds([
    { category: "visible_crack", intervalSec: [11, 12], evidenceTimestampSec: 11, matchedPhysicalIssueKey: "pi-r1a" }, // p1: candidate FP
    { category: "visible_crack", intervalSec: [3, 4], matchedPhysicalIssueKey: "pi-r1a" }, // p2: uncertain TP
  ], ["c", "u"]));
  const row = perCategory.get("visible_crack")!;
  assert.equal(row.candidateTp, 0);
  assert.equal(row.candidateFp, 1);
  // global combinedFp counts the candidate nonmatch...
  assert.equal(score.combinedFp, 1);
  assert.equal(score.combinedTp, 1);
  // ...and so must the per-category combinedFp (previously 0).
  assert.equal(row.combinedFp, 1);
  assert.equal(row.combinedTp, 1);
});

test("round1: uncertain_input unassessed time equals source duration even with overlapping intervals", () => {
  const a = realAnn("r1-ui", [
    issue({ issueId: "g1", category: "visible_crack", physicalIssueKey: "pi-r1b", visibleIntervalSec: [0, 4] }),
  ], 40);
  // Pipeline declared uncertain_input AND listed full-clip overlapping ranges:
  // the unassessed total must be exactly the 40s source duration, never more.
  const { score } = scoreClipFn(a, preds([], [], {
    status: "uncertain_input" as const,
    unassessedIntervalsSec: [[0, 40], [0, 40], [10, 30]],
  }));
  assert.equal(score.unassessedSeconds, 40);
  // Without a known source duration, fall back to the clamped union.
  const a2 = realAnn("r1-ui2", [], /* durationSec */ undefined);
  const { score: s2 } = scoreClipFn(a2, preds([], [], {
    status: "uncertain_input" as const,
    unassessedIntervalsSec: [[0, 40], [0, 40]],
  }), { defaultDurationSec: null });
  assert.equal(s2.unassessedSeconds, 40);
});

test("defect 5: per-minute denominators use source duration, not assessedDurationSec", () => {
  const a = realAnn("dur-1", [
    issue({ issueId: "g1", category: "peeling_finish", physicalIssueKey: "pi-dur", visibleIntervalSec: [0, 4] }),
  ], /* durationSec */ 60);
  const { score } = scoreClipFn(a, preds([
    { category: "peeling_finish", intervalSec: [1, 2], matchedPhysicalIssueKey: "pi-dur" },
  ], ["c"], { assessedDurationSec: 10 })); // pipeline assessed only 10s of a 60s clip
  assert.equal(score.durationSec, 60); // SOURCE duration, not assessed
  const m = aggregate([score], [], []);
  assert.ok(Math.abs(m.falsePositivesPerMinute.clipMinutes - 1) < 1e-9);
  assert.equal(m.falsePositivesPerMinute.fpTotal, 0);
});

test("defect 5: unassessed ranges are unioned and clamped to the source duration", () => {
  // overlapping ranges count once; ranges past the clip end are clamped.
  // [0,10]∪[5,15] = [0,15] (15s), plus [20,25] (5s) = 20s of a 30s clip
  assert.equal(unassessedSecondsFromIntervals([[0, 10], [5, 15], [20, 25]], 30), 20);
  assert.equal(unassessedSecondsFromIntervals([[28, 40]], 30), 2);
  assert.equal(unassessedSecondsFromIntervals([[-5, 3]], 30), 3);
  assert.equal(unassessedSecondsFromIntervals([[0, 10]], null), 10);
  const a = realAnn("dur-2", [
    issue({ issueId: "g1", category: "visible_crack", physicalIssueKey: "pi-dur2", visibleIntervalSec: [0, 4] }),
  ], 30);
  const { score } = scoreClipFn(a, preds([
    { category: "visible_crack", intervalSec: [1, 2], matchedPhysicalIssueKey: "pi-dur2" },
  ], ["c"], { unassessedIntervalsSec: [[0, 10], [5, 35]] }));
  // [0,10]∪[5,35] clamped to [0,30] => 30s unassessed of a 30s clip
  assert.equal(score.unassessedSeconds, 30);
});

test("poor-input and failed clips stay in FP/minute and uncertain denominators", () => {
  const a = realAnn("poor-1", [], 30);
  const a2: ClipAnnotation = { ...a, clipId: "poor-2", annotationSeal: null, assessability: { judgement: "poor_input", note: "dark" } };
  a2.annotationSeal = computeSeal(a2);
  const failed = scoreClipFn(a, undefined, { defaultDurationSec: 30 });
  const poor = scoreClipFn(a2, preds([], []));
  const m = aggregate([failed.score, poor.score], [], []);
  assert.equal(m.clipCount, 2);
  assert.equal(m.failedClipCount, 1);
  assert.equal(m.poorInputClipCount, 1);
  assert.ok(Math.abs(m.falsePositivesPerMinute.clipMinutes - 1) < 1e-9); // both clips still in denominators
});
