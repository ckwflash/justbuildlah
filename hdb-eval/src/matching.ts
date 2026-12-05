/**
 * Prediction-to-annotation matching.
 *
 * Rules (spec, HDB-CHECKER-SPEC.md "Detection evaluation with real Gemini calls"):
 * - A match requires category agreement AND physical issue identity (from the
 *   human annotation's physicalIssueKey — never inferred automatically).
 * - The prediction timestamp must lie inside the annotated visible interval,
 *   with at most 2 seconds of tolerance, and only when the evidence still
 *   visibly supports identity (evidenceSupportsIdentity flag on the prediction
 *   when the tolerance window is used).
 * - One ground-truth issue matches at most once; extra predictions for the
 *   same issue are duplicates and count as false positives.
 */

import type { EvalCategory } from "./annotation-schema.js";
import type { PipelineFinding } from "./pipeline-bridge.js";

/** Max interval-annotation tolerance in seconds. */
export const INTERVAL_TOLERANCE_SEC = 2.0;

export interface MatchableGroundTruthIssue {
  issueId: string;
  category: EvalCategory;
  physicalIssueKey: string;
  visibleIntervalSec: [number, number];
}

export interface PredictionRecord {
  /** Stable id for audit (e.g. "f3"). */
  predictionId: string;
  category: EvalCategory;
  intervalSec: [number, number];
  /** Timestamp the pipeline offers as evidence (defaults to interval start). */
  evidenceTimestampSec?: number;
  /**
   * Only meaningful when the match relies on tolerance: did the returned
   * evidence visibly depict the issue? The caller (pipeline wrapper / human
   * audit layer) supplies this; the matcher never invents it.
   */
  evidenceSupportsIdentity?: boolean;
}

export type MatchOutcome =
  | "matched" // counts as a true positive for the GT issue
  | "duplicate_fp" // a later prediction for an already-matched GT issue
  | "category_fp" // right physical region/time, wrong category (or no GT)
  | "missed_interval" // plausible GT existed but timestamp outside tolerance
  | "no_ground_truth"; // prediction in a stretch with no GT issue at all

export interface MatchRecord {
  predictionId: string;
  /** GT issue matched, when outcome is "matched" or "duplicate_fp". */
  gtIssueId?: string;
  outcome: MatchOutcome;
  /** Distance from evidence timestamp to the matched/nearest interval (sec). */
  distanceSec?: number;
  /** True when the ≤2s tolerance window was used for this match. */
  usedTolerance: boolean;
}

export interface MatchResult {
  records: MatchRecord[];
  /** GT issue ids that no prediction matched. */
  missedGtIssueIds: string[];
  truePositives: number;
  duplicates: number;
  falsePositives: number;
}

function evidenceTimestamp(p: PredictionRecord): number {
  return p.evidenceTimestampSec ?? p.intervalSec[0];
}

/**
 * Whether a prediction's evidence timestamp lies in [start - tol, end + tol]
 * of the GT interval, and identity support holds when tolerance is used.
 */
function withinInterval(
  gt: MatchableGroundTruthIssue,
  ts: number,
  evidenceSupportsIdentity: boolean,
): { inside: boolean; distance: number; usedTolerance: boolean } {
  const [start, end] = gt.visibleIntervalSec;
  const distance = ts < start ? start - ts : ts > end ? ts - end : 0;
  if (distance === 0) return { inside: true, distance: 0, usedTolerance: false };
  if (distance <= INTERVAL_TOLERANCE_SEC) {
    // Tolerance only honoured when the evidence visibly supports identity.
    return { inside: evidenceSupportsIdentity === true, distance, usedTolerance: true };
  }
  return { inside: false, distance, usedTolerance: false };
}

/**
 * Greedy one-to-one matching: each prediction is assigned to the closest
 * unmatched GT issue it validly matches; once matched, that GT issue cannot
 * absorb further predictions (they become duplicate false positives).
 */
export function matchPredictions(
  groundTruth: MatchableGroundTruthIssue[],
  predictions: PredictionRecord[],
): MatchResult {
  const matchedGt = new Set<string>();
  const records: MatchRecord[] = [];

  for (const p of predictions) {
    // Candidates: same category, GT issue not yet matched, timestamp valid.
    let best: { gt: MatchableGroundTruthIssue; distance: number; usedTolerance: boolean } | null = null;
    for (const gt of groundTruth) {
      if (gt.category !== p.category) continue;
      if (matchedGt.has(gt.issueId)) continue;
      const w = withinInterval(gt, evidenceTimestamp(p), p.evidenceSupportsIdentity ?? false);
      if (!w.inside) continue;
      if (!best || w.distance < best.distance) {
        best = { gt, distance: w.distance, usedTolerance: w.usedTolerance };
      }
    }

    if (best) {
      matchedGt.add(best.gt.issueId);
      records.push({
        predictionId: p.predictionId,
        gtIssueId: best.gt.issueId,
        outcome: "matched",
        distanceSec: best.distance,
        usedTolerance: best.usedTolerance,
      });
      continue;
    }

    // No fresh GT matched. Classify the false-positive flavour.
    let nearest: { gt: MatchableGroundTruthIssue; distance: number } | null = null;
    for (const gt of groundTruth) {
      const w = withinInterval(gt, evidenceTimestamp(p), true);
      const dist = w.inside ? w.distance : Number.POSITIVE_INFINITY;
      if (dist !== Number.POSITIVE_INFINITY && (!nearest || dist < nearest.distance)) {
        nearest = { gt, distance: dist };
      }
    }

    if (nearest) {
      const isDup = matchedGt.has(nearest.gt.issueId);
      records.push({
        predictionId: p.predictionId,
        gtIssueId: nearest.gt.issueId,
        outcome: isDup ? "duplicate_fp" : "category_fp",
        distanceSec: nearest.distance,
        usedTolerance: false,
      });
      continue;
    }

    // Check "missed_interval": same-category GT exists anywhere in the clip
    // but the timestamp was too far; otherwise no GT at that region at all.
    const anySameCategory = groundTruth.some((gt) => gt.category === p.category);
    records.push({
      predictionId: p.predictionId,
      outcome: anySameCategory ? "missed_interval" : "no_ground_truth",
      usedTolerance: false,
    });
  }

  const missedGtIssueIds = groundTruth
    .filter((gt) => !matchedGt.has(gt.issueId))
    .map((gt) => gt.issueId);

  return {
    records,
    missedGtIssueIds,
    truePositives: records.filter((r) => r.outcome === "matched").length,
    duplicates: records.filter((r) => r.outcome === "duplicate_fp").length,
    falsePositives: records.filter(
      (r) => r.outcome === "category_fp" || r.outcome === "missed_interval" || r.outcome === "no_ground_truth",
    ).length,
  };
}
