/**
 * Metric computation for the evaluation runner.
 *
 * Every published number is accompanied by its numerator and denominator and
 * a 95% Wilson score interval. Uncertain, failed and poor-input clips stay in
 * the denominators (they are never silently dropped).
 */

import type { EvalCategory } from "./annotation-schema.js";
import type { MatchResult } from "./matching.js";

export interface WilsonInterval {
  low: number;
  high: number;
}

/** 95% Wilson score interval for a binomial proportion. */
export function wilson95(successes: number, trials: number): WilsonInterval {
  if (trials <= 0) return { low: 0, high: 0 };
  const z = 1.959963984540054; // two-sided 95%
  const p = successes / trials;
  const denom = 1 + (z * z) / trials;
  const centre = p + (z * z) / (2 * trials);
  const spread = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * trials)) / trials);
  return {
    low: Math.max(0, (centre - spread) / denom),
    high: Math.min(1, (centre + spread) / denom),
  };
}

export interface CountedMetric {
  /** Metric name, e.g. "candidate_recall". */
  name: string;
  numerator: number;
  denominator: number;
  value: number | null; // null when denominator is 0
  wilson95: WilsonInterval | null;
}

function counted(name: string, successes: number, trials: number): CountedMetric {
  return {
    name,
    numerator: successes,
    denominator: trials,
    value: trials > 0 ? successes / trials : null,
    wilson95: trials > 0 ? wilson95(successes, trials) : null,
  };
}

export interface ClipScoreInput {
  clipId: string;
  /** Human-assessed quality; poor-input clips stay in the report. */
  assessability: "assessable" | "unclear" | "blocked" | "poor_input";
  /** Clip duration in seconds (from annotation or pipeline report). */
  durationSec: number | null;
  /** GT distinct issues in the clip. */
  gtIssueCount: number;
  match: MatchResult | null; // null when the pipeline run failed outright
  /** Finding ids in the candidate vs uncertain queues. */
  candidateCount: number;
  uncertainCount: number;
  /** Candidate-queue results (independent pass; duplicate_fp included in fp). */
  candidateTp: number;
  candidateFp: number;
  /** Combined candidate+uncertain queue results (independent per-queue matching). */
  combinedTp: number;
  combinedFp: number;
  unassessedSeconds: number;
  requestCount: number;
  latencyMs: number;
  costUsd: number | null;
}

export interface AggregateMetrics {
  clipCount: number;
  failedClipCount: number;
  uncertainClipCount: number;
  poorInputClipCount: number;
  gtDistinctIssues: number;
  candidate: {
    tp: number;
    fp: number;
    duplicates: number;
    recall: CountedMetric;
    precision: CountedMetric;
  };
  combined: {
    /** candidate + uncertain predictions treated as one queue. */
    tp: number;
    fp: number;
    recall: CountedMetric;
    precision: CountedMetric;
  };
  falsePositivesPerMinute: { value: number | null; fpTotal: number; clipMinutes: number };
  duplicateRate: CountedMetric;
  uncertainGroupsPerMinute: { value: number | null; groups: number; clipMinutes: number };
  unassessedDurationSec: number;
  sampledFrameCoverage: { value: number | null; coveredSec: number; totalAssessedSec: number };
  requests: number;
  latencyMsTotal: number;
  costUsdTotal: number | null; // null when ANY contributing cost is unknown
  perCategory: Array<{
    category: EvalCategory;
    gtIssues: number;
    tp: number;
    fp: number;
    recall: CountedMetric;
    precision: CountedMetric;
    /** A per-category quality claim is allowed only when this is true. */
    claimAllowed: boolean;
  }>;
}

export interface AggregateOptions {
  /** Categories are allowed their own claim at >= 10 holdout positives + negatives present. */
  minHoldoutPositivesForClaim: number; // spec default 10
}

export const DEFAULT_AGGREGATE_OPTIONS: AggregateOptions = {
  minHoldoutPositivesForClaim: 10,
};

export function aggregate(
  clips: ClipScoreInput[],
  perCategoryGt: Array<{ category: EvalCategory; gtIssues: number; tp: number; fp: number }>,
  perCategoryQueue: Array<{ category: EvalCategory; candidateTp: number; candidateFp: number; combinedTp: number; combinedFp: number }>,
  opts: AggregateOptions = DEFAULT_AGGREGATE_OPTIONS,
): AggregateMetrics {
  const total = clips.length;
  const failedClips = clips.filter((c) => c.match === null);
  const gtIssues = clips.reduce((s, c) => s + c.gtIssueCount, 0);

  const tp = clips.reduce((s, c) => s + c.candidateTp, 0);
  const dup = clips.reduce((s, c) => s + (c.match?.duplicates ?? 0), 0);
  // Candidate FP from the INDEPENDENT candidate-queue pass (defect 4 at the
  // aggregate level: the audit `match` includes uncertain findings and must
  // never inflate candidate metrics).
  const fp = clips.reduce((s, c) => s + c.candidateFp, 0);
  // Combined queue: candidate and uncertain queues are matched INDEPENDENTLY
  // (an uncertain finding can never steal a candidate's TP). A GT issue
  // matched by either queue is one combined TP; a GT matched by BOTH queues
  // contributes one extra combined FP (the redundant prediction).
  const combinedTp = clips.reduce((s, c) => s + c.combinedTp, 0);
  const combinedFp = clips.reduce((s, c) => s + c.combinedFp, 0);
  const clipMinutes = clips.reduce((s, c) => s + (c.durationSec ?? 0) / 60, 0);

  return {
    clipCount: total,
    failedClipCount: failedClips.length,
    uncertainClipCount: clips.filter((c) => c.assessability === "unclear").length,
    poorInputClipCount: clips.filter((c) => c.assessability === "poor_input" || c.assessability === "blocked").length,
    gtDistinctIssues: gtIssues,
    candidate: {
      tp,
      fp,
      duplicates: dup,
      recall: counted("candidate_recall", tp, gtIssues),
      precision: counted("candidate_precision", tp, tp + fp),
    },
    combined: {
      // Independent per-queue matching, unioned at the GT-issue level.
      tp: combinedTp,
      fp: combinedFp,
      recall: counted("combined_recall", combinedTp, gtIssues),
      precision: counted("combined_precision", combinedTp, combinedTp + combinedFp),
    },
    falsePositivesPerMinute: {
      value: clipMinutes > 0 ? fp / clipMinutes : null,
      fpTotal: fp,
      clipMinutes,
    },
    duplicateRate: counted("duplicate_rate", dup, tp + dup + fp),
    uncertainGroupsPerMinute: {
      value: clipMinutes > 0 ? clips.reduce((s, c) => s + c.uncertainCount, 0) / clipMinutes : null,
      groups: clips.reduce((s, c) => s + c.uncertainCount, 0),
      clipMinutes,
    },
    unassessedDurationSec: clips.reduce((s, c) => s + c.unassessedSeconds, 0),
    sampledFrameCoverage: {
      value: null, // set when sampled-frame coverage data exists
      coveredSec: 0,
      totalAssessedSec: 0,
    },
    requests: clips.reduce((s, c) => s + c.requestCount, 0),
    latencyMsTotal: clips.reduce((s, c) => s + c.latencyMs, 0),
    costUsdTotal: clips.some((c) => c.costUsd === null) ? null : clips.reduce((s, c) => s + (c.costUsd ?? 0), 0),
    perCategory: perCategoryQueue.map((q) => {
      const gtRow = perCategoryGt.find((r) => r.category === q.category);
      const gtCount = gtRow?.gtIssues ?? 0;
      const negativesPresent = perCategoryGt.some(
        (r) => r.category === q.category && (r.gtIssues === 0 || r.fp > 0),
      );
      return {
        category: q.category,
        gtIssues: gtCount,
        tp: q.candidateTp,
        fp: q.candidateFp,
        recall: counted(`recall_${q.category}`, q.candidateTp, gtCount),
        precision: counted(`precision_${q.category}`, q.candidateTp, q.candidateTp + q.candidateFp),
        claimAllowed: gtCount >= opts.minHoldoutPositivesForClaim && negativesPresent,
      };
    }),
  };
}
