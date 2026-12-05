/**
 * Deterministic recorded-response adapter.
 *
 * Returns previously recorded provider responses from a JSON file. No network,
 * no randomness: the same input always yields the same result. Recorded
 * responses are SYNTHETIC fixtures (labelled as such) — they prove interface
 * correctness, not detection quality or live feasibility.
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type {
  ClassificationAdapter,
  EvaluateImageInput,
  EvaluateImageResult,
} from "./adapter.js";
import { normalizeSuccessResponse } from "./normalize.js";
import { CATEGORY_QUESTION_IDS, QUALITY_QUESTION_ID } from "./questions.js";

export interface RecordedScenario {
  /** Matched against the input imageRef (exact) or via `matchRef` substring. */
  matchRef: string;
  /** Human-visible label; synthetic fixtures must say "synthetic". */
  label: string;
  synthetic: true;
  /** Either a full success response body (answers/usage/prompt_feedback)... */
  response?: unknown;
  /** ...or a call-level failure. */
  error?: string;
  /** Call-level block (prompt_feedback.block_reason is the real shape; this is a test hook). */
  blockedReason?: string;
}

export interface RecordedScenarioFile {
  format: "hdb-classifier-recorded-responses";
  synthetic: true;
  note: string;
  scenarios: RecordedScenario[];
}

/**
 * Call-level failure result: every question keeps an explicit failed status so
 * each of the five remains auditable in the routing output (a failed call must
 * never collapse to an empty category list).
 */
function failedResult(
  input: EvaluateImageInput,
  message: string,
): EvaluateImageResult {
  return {
    quality: { questionId: QUALITY_QUESTION_ID, status: "failed" },
    categories: CATEGORY_QUESTION_IDS.map((questionId) => ({
      questionId,
      status: "failed" as const,
    })),
    callStatus: "failed",
    callErrorMessage: message,
    imageRef: input.imageRef,
    imageSha256: input.imageSha256,
  };
}

export class RecordedResponseAdapter implements ClassificationAdapter {
  readonly name = "recorded";
  constructor(private readonly scenarios: RecordedScenario[]) {}

  static async fromFile(path: string): Promise<RecordedResponseAdapter> {
    const text = await readFile(path, "utf8");
    const parsed = JSON.parse(text) as RecordedScenarioFile;
    if (parsed.format !== "hdb-classifier-recorded-responses" || parsed.synthetic !== true) {
      throw new Error(`${path} is not a labelled synthetic recorded-response file`);
    }
    return new RecordedResponseAdapter(parsed.scenarios);
  }

  async evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult> {
    const scenario = this.scenarios.find(
      (s) => s.matchRef === input.imageRef || input.imageRef.includes(s.matchRef),
    );
    if (!scenario) {
      return failedResult(
        input,
        `No recorded scenario matches imageRef "${input.imageRef}"`,
      );
    }
    if (scenario.error) {
      return failedResult(input, scenario.error);
    }
    if (scenario.blockedReason) {
      return {
        quality: { questionId: QUALITY_QUESTION_ID, status: "blocked" },
        categories: CATEGORY_QUESTION_IDS.map((questionId) => ({
          questionId,
          status: "blocked" as const,
        })),
        callStatus: "blocked",
        blockReason: scenario.blockedReason,
        imageRef: input.imageRef,
        imageSha256: input.imageSha256,
      };
    }
    const normalized = normalizeSuccessResponse(scenario.response);
    return {
      ...normalized,
      imageRef: input.imageRef,
      imageSha256: input.imageSha256,
    };
  }
}

/** Convenience: hash image bytes the same way the CLI does. */
export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}
