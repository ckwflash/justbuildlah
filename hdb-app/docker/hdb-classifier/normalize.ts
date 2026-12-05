/**
 * Response normalization: validate provider answers once, shared by the live
 * and recorded adapters. Missing data stays missing; a blocked request is not
 * an empty successful classification.
 */

import type {
  CategoryAnswer,
  EvaluateImageResult,
  ProviderUsage,
  QualityAnswer,
  RawAnswer,
} from "./adapter.js";
import { CATEGORY_QUESTION_IDS, QUALITY_QUESTION_ID } from "./questions.js";

const NUL_MIN = 0.01;
const NUL_MAX = 0.99;
const PROB_MIN = 0;
const PROB_MAX = 1;
const VALID_QUALITY_CHOICES = ["assessable", "unclear", "blocked"] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asRawAnswer(v: unknown): RawAnswer | undefined {
  return isRecord(v) ? (v as RawAnswer) : undefined;
}

function finiteIn(v: unknown, lo: number, hi: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined;
}

/**
 * Validate the quality choice distribution: all three outcomes present,
 * each in [0,1], and summing to 1 (±0.01 tolerance for provider rounding).
 * A three-way choice has no complement shortcut, so a missing outcome can
 * never be invented — an incomplete distribution is malformed, period.
 */
const DISTRIBUTION_SUM_TOLERANCE = 0.01;
export function validQualityDistribution(probabilities: unknown): Record<
  "assessable" | "unclear" | "blocked",
  number
> | undefined {
  if (!isRecord(probabilities)) return undefined;
  const out: Partial<Record<"assessable" | "unclear" | "blocked", number>> = {};
  for (const key of VALID_QUALITY_CHOICES) {
    const n = finiteIn(probabilities[key], PROB_MIN, PROB_MAX);
    if (n === undefined) return undefined; // missing outcome → malformed
    out[key] = n;
  }
  const sum = VALID_QUALITY_CHOICES.reduce((acc, k) => acc + out[k]!, 0);
  if (Math.abs(sum - 1) > DISTRIBUTION_SUM_TOLERANCE) return undefined;
  return out as Record<"assessable" | "unclear" | "blocked", number>;
}

/** Normalize the answers map of a CreateDecisionResponse. */
export function normalizeAnswers(answers: unknown): {
  quality: QualityAnswer;
  categories: CategoryAnswer[];
  duplicateIds: string[];
} {
  const map = isRecord(answers) ? answers : {};
  const duplicateIds: string[] = [];

  // Quality (choice).
  let quality: QualityAnswer;
  const qRawValues = map[QUALITY_QUESTION_ID];
  if (Array.isArray(qRawValues)) {
    duplicateIds.push(QUALITY_QUESTION_ID);
    quality = { questionId: QUALITY_QUESTION_ID, status: "duplicate", raw: asRawAnswer(qRawValues[0]) };
  } else if (qRawValues === undefined) {
    quality = { questionId: QUALITY_QUESTION_ID, status: "missing" };
  } else {
    const raw = asRawAnswer(qRawValues);
    const choice = raw?.choice;
    const pWin = finiteIn(raw?.probabilities?.[choice as string], PROB_MIN, PROB_MAX);
    const probs = validQualityDistribution(raw?.probabilities);
    const ok =
      raw?.type === "choice" &&
      typeof choice === "string" &&
      (VALID_QUALITY_CHOICES as readonly string[]).includes(choice) &&
      pWin !== undefined &&
      probs !== undefined;
    quality = ok
      ? {
          questionId: QUALITY_QUESTION_ID,
          status: "ok",
          choice: choice as QualityAnswer["choice"],
          pChoice: probs![choice as "assessable" | "unclear" | "blocked"],
          probabilities: probs!,
          raw,
        }
      : { questionId: QUALITY_QUESTION_ID, status: "malformed", raw };
  }

  // Categories (noul).
  const categories: CategoryAnswer[] = CATEGORY_QUESTION_IDS.map((id) => {
    const v = map[id];
    if (Array.isArray(v)) {
      duplicateIds.push(id);
      return { questionId: id, status: "duplicate" as CategoryAnswer["status"], raw: asRawAnswer(v[0]) };
    }
    if (v === undefined) return { questionId: id, status: "missing" as CategoryAnswer["status"] };
    const raw = asRawAnswer(v);
    const p = finiteIn(raw?.noul, NUL_MIN, NUL_MAX);
    const conf = finiteIn(raw?.confidence, PROB_MIN, PROB_MAX);
    if (raw?.type !== "noul" || p === undefined) {
      const status: CategoryAnswer["status"] = "malformed";
      return { questionId: id, status, raw };
    }
    return {
      questionId: id,
      status: "ok" as CategoryAnswer["status"],
      pPositive: p,
      // Generic winner confidence: NOT a defect score.
      winnerConfidence: conf ?? Math.max(p, 1 - p),
      raw,
    };
  });

  return { quality, categories, duplicateIds };
}

function normalizeUsage(usage: unknown): ProviderUsage | undefined {
  if (!isRecord(usage)) return undefined;
  return {
    totalInputTokens: typeof usage.total_input_tokens === "number" ? usage.total_input_tokens : undefined,
    totalOutputTokens: typeof usage.total_output_tokens === "number" ? usage.total_output_tokens : undefined,
    totalTokens: typeof usage.total_tokens === "number" ? usage.total_tokens : undefined,
    inputTokensByModality: Array.isArray(usage.input_tokens_by_modality)
      ? usage.input_tokens_by_modality.map((m) => {
          const rec = isRecord(m) ? m : {};
          return {
            modality: String(rec.modality ?? "unknown"),
            tokens: typeof rec.tokens === "number" ? rec.tokens : 0,
          };
        })
      : undefined,
    raw: usage,
  };
}

/**
 * Normalize a successful CreateDecisionResponse body. Answers may still be
 * missing/malformed per question — that is recorded per-question.
 */
export function normalizeSuccessResponse(response: unknown): {
  quality: QualityAnswer;
  categories: CategoryAnswer[];
  usage?: ProviderUsage;
  rawResponse?: unknown;
  callStatus?: "failed" | "blocked";
  blockReason?: string;
  duplicateIds: string[];
} {
  const rec = isRecord(response) ? response : {};
  const promptFeedback = isRecord(rec.prompt_feedback) ? rec.prompt_feedback : undefined;
  const blockReason = typeof promptFeedback?.block_reason === "string" ? promptFeedback.block_reason : undefined;

  if (blockReason) {
    // Blocked call: the provider did NOT evaluate the questions. Force every
    // answer to unassessed even if the response body also carries seemingly
    // valid answers — a blocked call must never route to a negative/candidate.
    return {
      quality: { questionId: QUALITY_QUESTION_ID, status: "blocked", raw: asRawAnswer(rec.prompt_feedback) },
      categories: CATEGORY_QUESTION_IDS.map((id) => ({
        questionId: id,
        status: "blocked" as const,
      })),
      duplicateIds: [],
      usage: normalizeUsage(rec.usage),
      rawResponse: response,
      callStatus: "blocked",
      blockReason,
    };
  }

  const { quality, categories, duplicateIds } = normalizeAnswers(rec.answers);

  return {
    quality,
    categories,
    duplicateIds,
    usage: normalizeUsage(rec.usage),
    rawResponse: response,
    // Blocked request: answers were not evaluated (answers is empty per docs).
    callStatus: blockReason ? "blocked" : undefined,
    blockReason,
  };
}

export { asRawAnswer };
