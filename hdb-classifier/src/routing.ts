/**
 * Routing: combine the quality answer and the four category positive
 * probabilities into per-category routing decisions. Routing uses the
 * category's positive probability (noul) — NEVER the generic winner
 * confidence, which for noul equals max(p, 1-p) and is high for confident
 * negatives.
 */

import type {
  AnswerStatus,
  CategoryAnswer,
  QualityAnswer,
} from "./adapter.js";
import {
  CANDIDATE_MIN,
  NO_POSITIVE_MAX,
  QUALITY_ASSESSABLE_MIN,
  QUESTION_SET_VERSION,
  SCHEMA_VERSION,
  THRESHOLDS_VERSION,
} from "./questions.js";

export type RouteDecision =
  /** p >= 0.80 on an assessable frame: candidate finding. */
  | "candidate"
  /** 0.35 <= p < 0.80 on an assessable frame: needs a closer look. */
  | "needs_closer_look"
  /** p < 0.35 on an assessable frame: no positive observation (not evidence the area passed). */
  | "no_positive_observation"
  /** Missing, malformed, duplicate, blocked or failed answer: unassessed. Never a negative. */
  | "unassessed";

export type QualityDecision =
  /** p(assessable) >= 0.80. */
  | "assessable"
  /** p(assessable) < 0.80 with a usable unclear/blocked/other answer. */
  | "not_assessable"
  /** Quality answer itself missing/malformed/duplicate/blocked/failed. */
  | "unassessed";

export interface CategoryRoute {
  questionId: string;
  answerStatus: AnswerStatus;
  qualityDecision: QualityDecision;
  /** Positive probability when the answer is ok; absent otherwise. */
  pPositive?: number;
  /** Winner confidence, preserved to demonstrate it is NOT the routing input. */
  winnerConfidence?: number;
  decision: RouteDecision;
  rationale: string;
}

export interface RoutingResult {
  questionSetVersion: string;
  schemaVersion: string;
  thresholdsVersion: string;
  thresholds: { qualityAssessableMin: number; noPositiveMax: number; candidateMin: number };
  qualityDecision: QualityDecision;
  pQualityAssessable?: number;
  qualityAnswerStatus: AnswerStatus;
  categories: CategoryRoute[];
  /** Counts of unassessed answers, kept visible for partial-coverage audits. */
  unassessedCount: number;
  unassessedQuestionIds: string[];
}

export function routeQuality(quality: QualityAnswer): { decision: QualityDecision; pAssessable?: number } {
  if (quality.status !== "ok" || quality.choice === undefined || quality.pChoice === undefined) {
    return { decision: "unassessed" };
  }
  // p(assessable) from the closed-world probabilities when present, else P(win)
  // when the winning choice is "assessable".
  const pAssessable = quality.choice === "assessable"
    ? quality.probabilities?.assessable ?? quality.pChoice
    : quality.probabilities?.assessable ?? 1 - quality.pChoice;
  if (quality.choice === "assessable") {
    return {
      decision: pAssessable >= QUALITY_ASSESSABLE_MIN ? "assessable" : "not_assessable",
      pAssessable,
    };
  }
  return { decision: "not_assessable", pAssessable };
}

export function routeCategory(
  category: CategoryAnswer,
  quality: QualityDecision,
): CategoryRoute {
  const base: CategoryRoute = {
    questionId: category.questionId,
    answerStatus: category.status,
    qualityDecision: quality,
    winnerConfidence: category.winnerConfidence,
    decision: "unassessed",
    rationale: "",
  };

  if (category.status !== "ok" || category.pPositive === undefined) {
    const reason: Partial<Record<AnswerStatus, string>> = {
      missing: "provider answer absent",
      malformed: "answer type/shape/range invalid",
      duplicate: "answer id appeared more than once",
      blocked: "provider blocked the input",
      failed: "provider call failed",
    };
    return {
      ...base,
      decision: "unassessed",
      rationale: `unassessed: ${reason[category.status] ?? category.status}`,
    };
  }

  if (quality !== "assessable") {
    return {
      ...base,
      pPositive: category.pPositive,
      decision: "unassessed",
      rationale: `unassessed: frame quality is ${quality}, category answer not routed`,
    };
  }

  const p = category.pPositive;
  if (p < NO_POSITIVE_MAX) {
    return {
      ...base,
      pPositive: p,
      decision: "no_positive_observation",
      rationale: `p(positive)=${p.toFixed(2)} < ${NO_POSITIVE_MAX}`,
    };
  }
  if (p < CANDIDATE_MIN) {
    return {
      ...base,
      pPositive: p,
      decision: "needs_closer_look",
      rationale: `0.35 <= p(positive)=${p.toFixed(2)} < ${CANDIDATE_MIN}`,
    };
  }
  return {
    ...base,
    pPositive: p,
    decision: "candidate",
    rationale: `p(positive)=${p.toFixed(2)} >= ${CANDIDATE_MIN} on an assessable frame`,
  };
}

export function routeImage(
  quality: QualityAnswer,
  categories: CategoryAnswer[],
): RoutingResult {
  const { decision: qualityDecision, pAssessable } = routeQuality(quality);
  const routed = categories.map((c) => routeCategory(c, qualityDecision));
  const unassessed = routed.filter((r) => r.decision === "unassessed");
  return {
    questionSetVersion: QUESTION_SET_VERSION,
    schemaVersion: SCHEMA_VERSION,
    thresholdsVersion: THRESHOLDS_VERSION,
    thresholds: {
      qualityAssessableMin: QUALITY_ASSESSABLE_MIN,
      noPositiveMax: NO_POSITIVE_MAX,
      candidateMin: CANDIDATE_MIN,
    },
    qualityDecision,
    pQualityAssessable: pAssessable,
    qualityAnswerStatus: quality.status,
    categories: routed,
    unassessedCount: unassessed.length,
    unassessedQuestionIds: unassessed.map((r) => r.questionId),
  };
}
