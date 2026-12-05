/**
 * Classification adapter interface + shared result types.
 *
 * Both the live Decisions API adapter and the deterministic recorded-response
 * adapter implement `evaluateImage`, so the routing/audit layer and every
 * integration test cross one seam.
 */

import type { CategoryQuestionId, QuestionId } from "./questions.js";

/** Raw answer as returned by the provider (normalized JSON shape only). */
export interface RawAnswer {
  type: "noul" | "choice" | "score";
  /** noul: calibrated P(true) in [0.01, 0.99]. */
  noul?: number;
  /** choice: winning option id. */
  choice?: string;
  /** choice/score: closed-world probabilities per option id. */
  probabilities?: Record<string, number>;
  /** Generic winner confidence = max(p_positive, 1 - p_positive) for noul. NEVER a defect score. */
  confidence?: number;
  score?: number;
  legend?: Record<string, string>;
  [k: string]: unknown;
}

export type AnswerStatus =
  /** A well-formed, usable answer of the expected type. */
  | "ok"
  /** The question id is absent from the provider response. */
  | "missing"
  /** The answer exists but is not the expected type / shape / range. */
  | "malformed"
  /** The same question id appears more than once. */
  | "duplicate"
  /** The provider blocked the input (prompt_feedback.block_reason). */
  | "blocked"
  /** The call itself failed (network, HTTP error, quota). */
  | "failed";

export interface CategoryAnswer {
  questionId: CategoryQuestionId;
  status: AnswerStatus;
  /** Calibrated P(true) when status === "ok", in [0.01, 0.99]. */
  pPositive?: number;
  /** Winner confidence. For noul this is max(p, 1-p): a confident NEGATIVE can be 0.99. */
  winnerConfidence?: number;
  /** Exact raw provider answer, preserved for audit. */
  raw?: RawAnswer;
}

export interface QualityAnswer {
  questionId: "surface_quality";
  status: AnswerStatus;
  /** Winning option when status === "ok": assessable | unclear | blocked. */
  choice?: "assessable" | "unclear" | "blocked";
  /** P(win) when status === "ok". */
  pChoice?: number;
  /** Closed-world probability per option when status === "ok". */
  probabilities?: Record<string, number>;
  raw?: RawAnswer;
}

export interface ProviderUsage {
  totalInputTokens?: number;
  totalOutputTokens?: number;
  totalTokens?: number;
  inputTokensByModality?: Array<{ modality: string; tokens: number }>;
  raw?: unknown;
}

export interface EvaluateImageInput {
  /** Stable reference for audit: path or identifier of the source image. */
  imageRef: string;
  /** sha256 of the image bytes (hex). */
  imageSha256: string;
  /** base64-encoded image bytes (no data: prefix). */
  imageBase64: string;
  mimeType: string;
}

export interface EvaluateImageResult {
  quality: QualityAnswer;
  categories: CategoryAnswer[];
  usage?: ProviderUsage;
  /** Raw provider response exactly as received (JSON-serializable). */
  rawResponse?: unknown;
  /** Present when the whole call failed or was blocked. */
  callStatus?: Extract<AnswerStatus, "failed" | "blocked">;
  callErrorMessage?: string;
  blockReason?: string;
  /** Echoed for audit by every adapter. */
  imageRef: string;
  imageSha256: string;
}

/**
 * The single seam: one image in, typed answers + usage + failure info out.
 * A blocked or failed call must NOT throw away information as a fake empty
 * success: it records callStatus instead of answers.
 */
export interface ClassificationAdapter {
  readonly name: string;
  evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult>;
}

/** questionId -> AnswerStatus summary for audit. */
export function summarizeStatuses(
  quality: QualityAnswer,
  categories: CategoryAnswer[],
): Record<QuestionId, AnswerStatus> {
  const out: Record<string, AnswerStatus> = { [quality.questionId]: quality.status };
  for (const c of categories) out[c.questionId] = c.status;
  return out;
}
