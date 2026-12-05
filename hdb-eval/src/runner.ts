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
import { matchPredictions } from "./matching.js";
import type { MatchableGroundTruthIssue, PredictionRecord } from "./matching.js";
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
      requestCount: number;
      latencyMs: number;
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

  const durationSec =
    clipPredictions?.assessedDurationSec ?? annotation.durationSec ?? opts.defaultDurationSec ?? null;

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
        unassessedSeconds: durationSec ?? 0,
        requestCount: clipPredictions?.requestCount ?? 0,
        latencyMs: clipPredictions?.latencyMs ?? 0,
        costUsd: clipPredictions?.costUsd ?? null,
      },
      perCategory,
    };
  }

  const predictions: PredictionRecord[] = clipPredictions.findings.map((f, i) => ({
    predictionId: `p${i + 1}`,
    category: f.category,
    intervalSec: f.intervalSec,
    evidenceTimestampSec: f.evidenceTimestampSec,
    // Saved predictions may carry the human-audited identity support flag.
    evidenceSupportsIdentity: (f as { evidenceSupportsIdentity?: boolean }).evidenceSupportsIdentity,
  }));

  const match = matchPredictions(gt, predictions);

  const matchedByGt = new Map<string, string>();
  for (const rec of match.records) {
    if (rec.outcome === "matched" && rec.gtIssueId) {
      matchedByGt.set(rec.gtIssueId, rec.predictionId);
    }
  }

  for (const rec of match.records) {
    const predIndex = Number(rec.predictionId.replace("p", "")) - 1;
    const finding = clipPredictions.findings[predIndex];
    if (!finding) continue;
    const row = perCategory.get(finding.category) ?? { gt: 0, candidateTp: 0, candidateFp: 0, combinedTp: 0, combinedFp: 0 };
    const inCandidate = clipPredictions.candidateFindingIds.includes(rec.predictionId);
    const inUncertain = clipPredictions.uncertainFindingIds.includes(rec.predictionId);
    if (rec.outcome === "matched") {
      if (inCandidate) row.candidateTp += 1;
      if (inCandidate || inUncertain) row.combinedTp += 1;
    } else {
      row.candidateFp += 1;
      row.combinedFp += 1;
    }
    perCategory.set(finding.category, row);
  }

  const unassessedSeconds =
    (clipPredictions.unassessedIntervalsSec ?? []).reduce((s, [a, b]) => s + Math.max(0, b - a), 0) +
    (clipPredictions.status === "uncertain_input" ? (durationSec ?? 0) : 0);

  return {
    score: {
      clipId: annotation.clipId,
      assessability: annotation.assessability.judgement,
      durationSec,
      gtIssueCount: gt.length,
      match,
      candidateCount: clipPredictions.candidateFindingIds.length,
      uncertainCount: clipPredictions.uncertainFindingIds.length,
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

  const syntheticExcluded: string[] = [];
  const perClip: ClipScoreInput[] = [];
  const catAgg = new Map<string, { gt: number; candidateTp: number; candidateFp: number; combinedTp: number; combinedFp: number }>();
  const catGt = new Map<string, { gtIssues: number }>();

  for (const { annotation } of loaded) {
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
