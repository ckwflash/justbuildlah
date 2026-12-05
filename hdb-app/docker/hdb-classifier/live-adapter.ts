/**
 * Live Decisions API adapter: one `decisions.create` call to
 * `gemini-decision-1` via the pinned @google/genai SDK.
 *
 * The Decisions API is served under v1beta
 * (POST generativelanguage.googleapis.com/v1beta/decisions), so the client is
 * initialized with GoogleGenAIOptions.apiVersion = "v1beta".
 *
 * API key is read from GEMINI_API_KEY (or GOOGLE_API_KEY) and is never printed,
 * logged, or written to the repository.
 *
 * The request/response contract is typed from the installed SDK declarations
 * AND verified against the live service: successful gemini-decision-1
 * round-trips on real photographs are recorded in FEASIBILITY.md and in
 * fixtures/live-outputs/ (committed CLI transcripts).
 */

import type {
  ClassificationAdapter,
  EvaluateImageInput,
  EvaluateImageResult,
} from "./adapter.js";
import { normalizeSuccessResponse } from "./normalize.js";
import { buildQuestions } from "./questions.js";
import type {
  Decisions,
  GoogleGenAIOptions,
} from "./sdk-types.js";

export const DECISION_MODEL = "gemini-decision-1";
export const SDK_VERSION = "@google/genai 3.7.0";
export const API_VERSION = "v1beta";

/** Minimal structural type for the injected client; real types in sdk-types.ts. */
export interface DecisionsClientLike {
  create(
    body: Decisions.CreateDecisionRequest & { api_version?: string },
    apiVersion?: string,
  ): Promise<Decisions.CreateDecisionResponse>;
}

export interface LiveAdapterOptions {
  apiKey?: string;
  /**
   * Injectable for tests; receives the SDK options we would pass to
   * GoogleGenAI so the request/config shape can be asserted offline. Defaults
   * to the real GoogleGenAI constructor from @google/genai (loaded lazily via
   * dynamic import — ESM-safe, no `require`). The adapter loads the SDK itself
   * inside evaluateImage(); callers only need the public interface.
   */
  clientFactory?: (options: GoogleGenAIOptions) => {
    decisions: DecisionsClientLike;
  };
}

/** Build the Decisions API request body for one image (exported for tests). */
export function buildDecisionRequest(input: EvaluateImageInput): {
  model: string;
  input: Decisions.CreateDecisionRequest["input"];
  questions: Decisions.CreateDecisionRequest["questions"];
} {
  return {
    model: DECISION_MODEL,
    input: [
      {
        type: "text",
        text: "Classify the visible condition of this HDB interior surface photo.",
      },
      {
        type: "image",
        mime_type: input.mimeType,
        data: input.imageBase64,
      },
    ],
    questions: buildQuestions() as Decisions.CreateDecisionRequest["questions"],
  };
}

export class LiveDecisionAdapter implements ClassificationAdapter {
  readonly name = "live";
  private decisions?: DecisionsClientLike;
  private factory: (options: GoogleGenAIOptions) => { decisions: DecisionsClientLike };
  private apiKey?: string;
  /** Set when the deferred SDK import failed; surfaced on the next call. */
  private loadError?: string;

  constructor(options: LiveAdapterOptions = {}) {
    this.factory = options.clientFactory ?? defaultClientFactory;
    this.apiKey = options.apiKey;
  }

  private async loadClient(): Promise<DecisionsClientLike> {
    if (this.decisions) return this.decisions;
    if (this.loadError) throw new Error(`SDK load failed: ${this.loadError}`);
    // Injected factory (tests): no key requirement and no real SDK import —
    // the factory receives empty-string SDK options it can assert on.
    if (this.factory !== defaultClientFactory) {
      this.decisions = this.factory(sdkOptions(this.apiKey ?? "")).decisions;
      return this.decisions;
    }
    const apiKey = this.apiKey ?? process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new Error(
        "Live Decision 1 adapter requires GEMINI_API_KEY (or GOOGLE_API_KEY) in the environment. " +
          "See FEASIBILITY.md for the recorded access/billing status.",
      );
    }
    try {
      // Load the real SDK class first: the default factory throws if the
      // dynamic import has not been resolved. evaluateImage() does this
      // itself, so callers never need to know about loadGenAI().
      await loadGenAI();
      const client = this.factory(sdkOptions(apiKey));
      this.decisions = client.decisions;
      return this.decisions;
    } catch (err) {
      this.loadError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  async evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult> {
    try {
      const decisions = await this.loadClient();
      const response = await decisions.create(buildDecisionRequest(input), API_VERSION);
      const normalized = normalizeSuccessResponse(response);
      return {
        ...normalized,
        imageRef: input.imageRef,
        imageSha256: input.imageSha256,
      };
    } catch (err) {
      return this.failure(input, err instanceof Error ? err.message : String(err));
    }
  }

  private failure(input: EvaluateImageInput, message: string): EvaluateImageResult {
    return {
      ...unassessedResult(),
      rawResponse: undefined,
      callStatus: "failed",
      callErrorMessage: message,
      imageRef: input.imageRef,
      imageSha256: input.imageSha256,
    };
  }
}

/**
 * Default factory: the real GoogleGenAI constructor, loaded lazily via dynamic
 * import (ESM-safe — `require` is not defined in ES module scope).
 * loadClient() awaits loadGenAI() before invoking this, so `loadedGoogleGenAI`
 * is always resolved here.
 */
const defaultClientFactory = (options: GoogleGenAIOptions): { decisions: DecisionsClientLike } => {
  if (!loadedGoogleGenAI) {
    throw new Error(
      "@google/genai not loaded yet: loadClient() must await loadGenAI() before building the client",
    );
  }
  return { decisions: new loadedGoogleGenAI(options).decisions as unknown as DecisionsClientLike };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let loadedGoogleGenAI: any;

/** Load the real SDK class once; safe to call repeatedly. */
export async function loadGenAI(): Promise<void> {
  if (loadedGoogleGenAI) return;
  const mod = await import("@google/genai");
  loadedGoogleGenAI = mod.GoogleGenAI;
}

/** SDK options we pass to GoogleGenAI; exported so tests can assert the shape. */
export function sdkOptions(apiKey: string): GoogleGenAIOptions {
  return {
    apiKey,
    httpOptions: { apiVersion: API_VERSION },
  };
}

/** Every category explicitly unassessed — failure is never a negative. */
export function unassessedResult(): {
  quality: { questionId: typeof QUALITY_ID; status: "failed" };
  categories: { questionId: CategoryQuestionId; status: "failed" }[];
} {
  return {
    quality: { questionId: QUALITY_ID, status: "failed" },
    categories: CATEGORY_IDS.map((questionId) => ({ questionId, status: "failed" as const })),
  };
}

const QUALITY_ID = "surface_quality" as const;

import { CATEGORY_QUESTION_IDS as CATEGORY_IDS, type CategoryQuestionId } from "./questions.js";
