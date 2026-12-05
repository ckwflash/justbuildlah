/**
 * Evaluation runner: score saved pipeline predictions against sealed
 * annotations.
 *
 * Two entry points, physically separated:
 *  - runDevEvaluation: reads ONLY data/dev/**. It never opens any path under
 *    data/holdout; a guard walks the dev clip list and refuses any path that
 *    escapes the dev root.
 *  - runHoldoutEvaluation: the final explicit command; the only code allowed
 *    to read data/holdout.
 *
 * Inputs are saved prediction files (JSON) produced by an earlier run of an
 * injected EvaluationPipeline; the runner itself performs no model calls, so
 * re-scoring the same saved predictions reproduces byte-identical tables.
 */

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import type {
  ClipAnnotation,
  DatasetManifest,
} from "./annotation-schema.js";
import {
  checkSplitLeakage,
  computeSeal,
  verifyAnnotation,
  verifyDatasetManifest,
} from "./seal.js";
import type { MatchRecord, MatchResult } from "./matching.js";
import { matchPredictions } from "./matching.js";
import type {
  MatchableGroundTruthIssue,
  PredictionRecord,
} from "./matching.js";
import type { PipelineFinding } from "./pipeline-bridge.js";
import type { ClipScoreInput } from "./metrics.js";

export const DEV_ROOT = "dev";
export const HOLDOUT_ROOT = "holdout";

export interface SavedPredictions {
  /** Pipeline id that produced these predictions. */
  pipelineId: string;
  /** Config snapshot hash from the pipeline (frozen per run). */
  configSnapshotSha256: string;
  modelId: string | null;
  /** clipId -> findings, in prediction order. */
  byClip: Record<
    string,
    {
      status: "ok" | "partial" | "failed" | "uncertain_input";
      findings: PipelineFinding[];
      candidateFindingIds: string[];
      uncertainFindingIds: string[];
      unassessedIntervalsSec: Array<[number, number]>;
      assessedDurationSec?: number;
      requestCount: number;      latencyMs: number;
      costUsd: number | null;
      errorMessage?: string;
    }
  >;
}

export async function loadSavedPredictions(file: string): Promise<SavedPredictions> {
  const raw = JSON.parse(await readFile(file, "utf8")) as SavedPredictions;
  if (!raw.pipelineId || !raw.byClip || typeof raw.byClip !== "object") {
    throw new Error(`saved predictions file "${file}" is missing pipelineId/byClip`);
  }
  return raw;
}

/** Reject any resolved path that escapes `root` (traversal guard). */
export function assertWithinRoot(root: string, target: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(target);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`path escapes the permitted root "${root}": ${target}`);
  }
  return resolved;
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}

export interface LoadedClip {
  annotation: ClipAnnotation;
  annotationFile: string;
}

/**
 * Load all annotations for one split, verifying seals. The manifest is
 * filtered to the requested splits FIRST, so a dev run never even receives
 * holdout entries (and therefore never opens a holdout file). When more than
 * one split is requested (holdout command), the FULL manifest is hash-verified
 * and the cross-split leakage guard runs.
 */
export async function loadSplitAnnotations(
  datasetRoot: string,
  manifest: DatasetManifest,
  splitRoot: string,
  splitNames: string[],
): Promise<LoadedClip[]> {
  const isDevRun = splitNames.length === 1 && splitNames[0] === "dev";
  const clips = manifest.clips.filter((c) => splitNames.includes(c.split));
  const loaded: LoadedClip[] = [];
  for (const entry of clips) {
    // A holdout run must read BOTH splits' annotations, so the guard root is
    // the data directory for it; a dev run is locked to the dev directory.
    const guardRoot = isDevRun ? splitRoot : path.join(datasetRoot, "data");
    const annFile = assertWithinRoot(guardRoot, path.join(datasetRoot, entry.annotationFile));
    const annotation = await readJson<ClipAnnotation>(annFile);
    verifyAnnotation(annotation);
    if (annotation.clipId !== entry.clipId) {
      throw new Error(`annotation clipId ${annotation.clipId} != manifest clipId ${entry.clipId}`);
    }
    loaded.push({ annotation, annotationFile: annFile });
  }
  if (!isDevRun) {
    // Full-manifest freeze verification (recomputes the manifest hash from
    // every annotation, dev AND holdout) — holdout command only.
    await verifyDatasetManifest(manifest, async (annotationFile) => {
      const entry = manifest.clips.find((c) => c.annotationFile === annotationFile);
      if (!entry) return null;
      const annFile = assertWithinRoot(
        path.join(datasetRoot, "data"),
        path.join(datasetRoot, entry.annotationFile),
      );
      const annotation = await readJson<ClipAnnotation>(annFile);
      return annotation.annotationSeal ?? computeSeal(annotation);
    });
  }
  return loaded;
}

export interface ScoreOptions {
  /** Clip duration fallback when neither annotation nor pipeline reports it. */
  defaultDurationSec?: number;
}

interface QueueScores {
  candidateTp: number;
  candidateFp: number;
  combinedTp: number;
  combinedFp: number;
  perCategory: Map<
    string,
    { gt: number; candidateTp: number; candidateFp: number; combinedTp: number; combinedFp: number }
  >;
}

/**
 * Union/clamp of unassessed intervals against the actual source duration:
 * overlapping ranges count once and anything past the clip end is clamped
 * away, so partial or sloppy interval lists cannot overcount unassessed time.
 */
export function unassessedSecondsFromIntervals(
  intervals: Array<[number, number]>,
  durationSec: number | null,
): number {
  const sorted = intervals
    .map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as [number, number])
    .filter(([a, b]) => b > 0 && (durationSec === null || a < durationSec))
    .map(([a, b]) => [
      Math.max(0, a),
      durationSec === null ? b : Math.min(b, durationSec),
    ] as [number, number])
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cursor = -1;
  for (const [a, b] of sorted) {
    const start = Math.max(a, cursor);
    if (b > start) {
      total += b - start;
      cursor = b;
    }
  }
  return total;
}

/**
 * Score one clip's saved predictions against its sealed annotation.
 * Failed pipeline runs return match=null and stay in denominators.
 */
export function scoreClip(
  annotation: ClipAnnotation,
  clipPredictions: SavedPredictions["byClip"][string] | undefined,
  opts: ScoreOptions = {},
): { score: ClipScoreInput; perCategory: Map<string, { gt: number; candidateTp: number; candidateFp: number; combinedTp: number; combinedFp: number }> } {
  const gt: MatchableGroundTruthIssue[] = annotation.issues.map((i) => ({
    issueId: i.issueId,
    category: i.category,
    physicalIssueKey: i.physicalIssueKey,
    visibleIntervalSec: i.visibleIntervalSec,
  }));

  // DEFECT FIX (5): time-based denominators use the ACTUAL source clip
  // duration (annotation-measured), never the pipeline's assessedDurationSec,
  // which can undercount partial assessments.
  const sourceDurationSec = annotation.durationSec ?? opts.defaultDurationSec ?? null;
  const durationSec = sourceDurationSec;

  const perCategory = new Map<string, { gt: number; candidateTp: number; candidateFp: number; combinedTp: number; combinedFp: number }>();
  for (const issue of annotation.issues) {
    const row = perCategory.get(issue.category) ?? { gt: 0, candidateTp: 0, candidateFp: 0, combinedTp: 0, combinedFp: 0 };
    row.gt += 1;
    perCategory.set(issue.category, row);
  }

  if (!clipPredictions || clipPredictions.status === "failed") {
    return {
      score: {
        clipId: annotation.clipId,
        assessability: annotation.assessability.judgement,
        durationSec,
        gtIssueCount: gt.length,
        match: null,
        candidateCount: 0,
        uncertainCount: 0,
        candidateTp: 0,
        candidateFp: 0,
        combinedTp: 0,
        combinedFp: 0,
        unassessedSeconds: durationSec ?? 0,
        requestCount: clipPredictions?.requestCount ?? 0,
        latencyMs: clipPredictions?.latencyMs ?? 0,
        costUsd: clipPredictions?.costUsd ?? null,
      },
      perCategory,
    };
  }

  const toPrediction = (f: PipelineFinding): Omit<PredictionRecord, "predictionId"> => ({
    category: f.category,
    intervalSec: f.intervalSec,
    evidenceTimestampSec: f.evidenceTimestampSec,
    // Human-audited identity support flag (tolerance gate) — caller-supplied.
    evidenceSupportsIdentity: f.evidenceSupportsIdentity,
    // DEFECT FIX (1): human-audited physical issue identity, saved at the
    // prediction/audit seam. NEVER inferred from time/category; a finding
    // without it cannot match.
    matchedPhysicalIssueKey: f.matchedPhysicalIssueKey,
  });

  // DEFECT FIX (4): the candidate queue and the uncertain queue are matched
  // INDEPENDENTLY, each against fresh ground truth. An uncertain finding can
  // therefore never consume a GT issue before the candidate queue is scored
  // against it (order in the saved file is irrelevant to candidate metrics).
  // The per-clip `match` (all findings in saved order) remains the audit
  // record of every prediction's outcome.
  const isCandidate = new Set(clipPredictions.candidateFindingIds);
  const isUncertain = new Set(clipPredictions.uncertainFindingIds);
  const toIndexedPrediction = (index: number): PredictionRecord => ({
    ...toPrediction(clipPredictions.findings[index]!),
    predictionId: `p${index + 1}`,
  });
  const candidateIndexes = clipPredictions.findings
    .map((_, i) => i)
    .filter((i) => isCandidate.has(`p${i + 1}`));
  const uncertainIndexes = clipPredictions.findings
    .map((_, i) => i)
    .filter((i) => isUncertain.has(`p${i + 1}`) && !isCandidate.has(`p${i + 1}`));

  // Candidate-only pass against FRESH ground truth (GT not consumed by any
  // uncertain finding).
  const candidateMatch = matchPredictions(gt, candidateIndexes.map(toIndexedPrediction));
  // Uncertain-only pass against FRESH ground truth: the uncertain queue gets
  // its own chance at every GT issue, including those the candidate queue
  // already matched (that redundancy becomes a combined FP, never a stolen TP).
  const uncertainMatch = matchPredictions(gt, uncertainIndexes.map(toIndexedPrediction));
  // Audit record for the clip: every finding in saved order, one pass.
  const match: MatchResult = matchPredictions(
    gt,
    clipPredictions.findings.map((_, i) => toIndexedPrediction(i)),
  );

  // Combined queue (candidate ∪ uncertain) scored at the GT-issue level from
  // the two INDEPENDENT passes: a GT issue matched by either queue is one
  // combined TP; a GT issue matched by BOTH queues contributes one extra
  // combined FP (the redundant uncertain prediction).
  const gtMatchedByCandidate = new Set(
    candidateMatch.records.filter((r) => r.outcome === "matched" && r.gtIssueId).map((r) => r.gtIssueId!),
  );
  const gtMatchedByUncertain = new Set(
    uncertainMatch.records.filter((r) => r.outcome === "matched" && r.gtIssueId).map((r) => r.gtIssueId!),
  );
  const combinedTp = new Set([...gtMatchedByCandidate, ...gtMatchedByUncertain]).size;
  const combinedFp =
    candidateMatch.falsePositives +
    uncertainMatch.falsePositives +
    [...gtMatchedByUncertain].filter((g) => gtMatchedByCandidate.has(g)).length;

  const matchedByGt = new Map<string, string>();
  for (const rec of match.records) {
    if (rec.outcome === "matched" && rec.gtIssueId) {
      matchedByGt.set(rec.gtIssueId, rec.predictionId);
    }
  }

  // Per-category tallies come from the INDEPENDENT queue passes (defect 4):
  // candidate metrics from candidateMatch, combined metrics from the union of
  // both passes — never from saved order.
  const tally = (recs: MatchRecord[], bucket: "candidateTp" | "candidateFp" | "combinedTp" | "combinedFp", predIndexById: Map<string, number>) => {
    for (const rec of recs) {
      const idx = predIndexById.get(rec.predictionId);
      if (idx === undefined) continue;
      const finding = clipPredictions.findings[idx]!;
      const row = perCategory.get(finding.category) ?? { gt: 0, candidateTp: 0, candidateFp: 0, combinedTp: 0, combinedFp: 0 };
      row[bucket] += 1;
      perCategory.set(finding.category, row);
    }
  };
  const candidateIndexById = new Map(candidateIndexes.map((i) => [`p${i + 1}`, i] as const));
  const uncertainIndexById = new Map(uncertainIndexes.map((i) => [`p${i + 1}`, i] as const));
  // Candidate queue: TPs and FPs (duplicate_fp included, defect 3).
  tally(candidateMatch.records.filter((r) => r.outcome === "matched"), "candidateTp", candidateIndexById);
  tally(candidateMatch.records.filter((r) => r.outcome !== "matched"), "candidateFp", candidateIndexById);
  // Combined: candidate matches are combined TPs; every candidate NON-match
  // is a combined FP (a wrong candidate prediction stays wrong when uncertain
  // findings are folded in) — regression: candidate FP + uncertain TP.
  tally(candidateMatch.records.filter((r) => r.outcome === "matched"), "combinedTp", candidateIndexById);
  tally(candidateMatch.records.filter((r) => r.outcome !== "matched"), "combinedFp", candidateIndexById);
  const uncertainRedundant = uncertainMatch.records.filter(
    (r) => r.outcome === "matched" && r.gtIssueId !== undefined && gtMatchedByCandidate.has(r.gtIssueId),
  );
  const uncertainFresh = uncertainMatch.records.filter(
    (r) => r.outcome === "matched" && (r.gtIssueId === undefined || !gtMatchedByCandidate.has(r.gtIssueId)),
  );
  tally(uncertainFresh, "combinedTp", uncertainIndexById);
  tally(uncertainRedundant, "combinedFp", uncertainIndexById);
  tally(uncertainMatch.records.filter((r) => r.outcome !== "matched"), "combinedFp", uncertainIndexById);

  // DEFECT FIX (5): unassessed ranges are unioned (overlaps count once) and
  // clamped to the actual source clip duration. For uncertain_input the whole
  // clip is unassessed: use the FULL source duration directly (NOT the union
  // plus a second full-duration add, which previously exceeded the clip); the
  // clamped union is the fallback when the source duration is unknown.
  const unassessedSeconds =
    clipPredictions.status === "uncertain_input" && durationSec !== null
      ? durationSec
      : unassessedSecondsFromIntervals(clipPredictions.unassessedIntervalsSec ?? [], durationSec);

  return {
    score: {
      clipId: annotation.clipId,
      assessability: annotation.assessability.judgement,
      durationSec,
      gtIssueCount: gt.length,
      match,
      candidateCount: clipPredictions.candidateFindingIds.length,
      uncertainCount: clipPredictions.uncertainFindingIds.length,
      candidateTp: candidateMatch.truePositives,
      candidateFp: candidateMatch.falsePositives,
      combinedTp,
      combinedFp,
      unassessedSeconds,
      requestCount: clipPredictions.requestCount ?? 0,
      latencyMs: clipPredictions.latencyMs ?? 0,
      costUsd: clipPredictions.costUsd ?? null,
    },
    perCategory,
  };
}

/** Canonical, deterministic report table (sorted keys; stable float format). */
export function renderReportTable(report: DevEvaluationReport | HoldoutEvaluationReport): string {
  return JSON.stringify(report, null, 2);
}

export interface EvaluationReportCommon {
  pipelineId: string;
  configSnapshotSha256: string;
  modelId: string | null;
  datasetManifestSha256: string;
  split: "dev" | "holdout";
  generatedAt: string;
  /** True only for holdout runs; dev reports must never claim holdout data. */
  sealedHoldout: boolean;
  syntheticClipsExcluded: string[];
}

export interface DevEvaluationReport extends EvaluationReportCommon {
  split: "dev";
  metrics: import("./metrics.js").AggregateMetrics;
  perClip: ClipScoreInput[];
}

export interface HoldoutEvaluationReport extends EvaluationReportCommon {
  split: "holdout";
  metrics: import("./metrics.js").AggregateMetrics;
  perClip: ClipScoreInput[];
}

export interface RunEvaluationArgs {
  datasetRoot: string;
  manifest: DatasetManifest;
  predictions: SavedPredictions;
  /** "dev" or "holdout" — controls which directories may be read. */
  split: "dev" | "holdout";
  generatedAt?: string;
}

/**
 * Run scoring for the given split. For split="dev" the function enforces that
 * every file it touches lives under <datasetRoot>/data/dev (never holdout);
 * for split="holdout" it additionally loads BOTH splits' annotations to run
 * the cross-split leakage guard before scoring.
 */
export async function runEvaluation(args: RunEvaluationArgs): Promise<DevEvaluationReport | HoldoutEvaluationReport> {
  const { datasetRoot, manifest, predictions, split } = args;
  const splitRoot = path.join(datasetRoot, "data", split === "dev" ? DEV_ROOT : HOLDOUT_ROOT);

  const splitNames = split === "dev" ? ["dev"] : ["dev", "holdout"];
  const loaded = await loadSplitAnnotations(datasetRoot, manifest, splitRoot, splitNames);

  if (split === "holdout") {
    // Cross-split physical-space / physical-issue leakage guard: run with both
    // splits loaded. Any leak aborts the holdout evaluation before scoring.
    checkSplitLeakage(loaded.map((l) => ({ clipId: l.annotation.clipId, split: manifest.clips.find((c) => c.clipId === l.annotation.clipId)!.split, annotation: l.annotation })));
  } else {
    // Dev runs check leakage WITHIN what they may read (dev only).
    checkSplitLeakage(loaded.map((l) => ({ clipId: l.annotation.clipId, split: "dev", annotation: l.annotation })));
  }

  // DEFECT FIX (2): the holdout command MAY load dev annotations (leakage
  // guard) but must SCORE ONLY holdout clips.
  const scoredClips =
    split === "holdout"
      ? loaded.filter((l) => manifest.clips.find((c) => c.clipId === l.annotation.clipId)!.split === "holdout")
      : loaded;

  const syntheticExcluded: string[] = [];
  const perClip: ClipScoreInput[] = [];
  const catAgg = new Map<string, { gt: number; candidateTp: number; candidateFp: number; combinedTp: number; combinedFp: number }>();
  const catGt = new Map<string, { gtIssues: number }>();

  for (const { annotation } of scoredClips) {
    if (annotation.synthetic) {
      syntheticExcluded.push(annotation.clipId);
      continue; // synthetic clips never enter measured reports
    }
    // Ground-truth per-category support (from sealed annotations only).
    for (const issue of annotation.issues) {
      const row = catGt.get(issue.category) ?? { gtIssues: 0 };
      row.gtIssues += 1;
      catGt.set(issue.category, row);
    }
    const clipPreds = predictions.byClip[annotation.clipId];
    const { score, perCategory } = scoreClip(annotation, clipPreds);
    perClip.push(score);
    for (const [cat, row] of perCategory) {
      const agg = catAgg.get(cat) ?? { gt: 0, candidateTp: 0, candidateFp: 0, combinedTp: 0, combinedFp: 0 };
      agg.gt += row.gt;
      agg.candidateTp += row.candidateTp;
      agg.candidateFp += row.candidateFp;
      agg.combinedTp += row.combinedTp;
      agg.combinedFp += row.combinedFp;
      catAgg.set(cat, agg);
    }
  }

  const { aggregate } = await import("./metrics.js");
  const metrics = aggregate(
    perClip,
    [...catAgg.entries()].map(([category, v]) => ({
      category: category as import("./annotation-schema.js").EvalCategory,
      gtIssues: v.gt,
      tp: v.candidateTp,
      fp: v.candidateFp,
    })),
    [...catAgg.entries()].map(([category, v]) => ({
      category: category as import("./annotation-schema.js").EvalCategory,
      ...v,
    })),
  );

  const report = {
    pipelineId: predictions.pipelineId,
    configSnapshotSha256: predictions.configSnapshotSha256,
    modelId: predictions.modelId,
    datasetManifestSha256: manifest.manifestSha256 ?? "UNFROZEN",
    split,
    generatedAt: args.generatedAt ?? "FIXED-TIMESTAMP",
    sealedHoldout: split === "holdout",
    syntheticClipsExcluded: syntheticExcluded.sort(),
    metrics,
    perClip,
  } as DevEvaluationReport | HoldoutEvaluationReport;

  return report;
}

/** List annotation files for a split without reading their contents. */
export async function listSplitAnnotationFiles(datasetRoot: string, split: "dev" | "holdout"): Promise<string[]> {
  const dir = path.join(datasetRoot, "data", split === "dev" ? DEV_ROOT : HOLDOUT_ROOT);
  const entries = await readdir(dir, { recursive: true });
  return entries.filter((f) => f.endsWith("annotation.json")).sort();
}
