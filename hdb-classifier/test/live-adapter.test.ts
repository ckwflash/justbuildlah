/**
 * Offline regression tests for the LIVE adapter path (ticket 01 review round 1,
 * finding 3). These exercise the public `evaluateImage()` interface with an
 * injected `clientFactory`, so the request shape the live adapter builds, the
 * apiVersion it passes, and how it normalizes responses are all verified with
 * ZERO network access.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  API_VERSION,
  DECISION_MODEL,
  LiveDecisionAdapter,
  sdkOptions,
  type DecisionsClientLike,
} from "../src/live-adapter.js";
import type { EvaluateImageInput, EvaluateImageResult } from "../src/adapter.js";
import type { Decisions, GoogleGenAIOptions } from "../src/sdk-types.js";

function inputFor(ref: string): EvaluateImageInput {
  return {
    imageRef: ref,
    imageSha256: "test-hash-" + ref,
    imageBase64: Buffer.from(ref).toString("base64"),
    mimeType: "image/jpeg",
  };
}

interface CapturedCall {
  body: Decisions.CreateDecisionRequest & { api_version?: string };
  apiVersion?: string;
}

/** Factory that records the call and returns a scripted response. */
function makeHarness(response?: unknown, error?: Error): {
  adapter: LiveDecisionAdapter;
  calls: CapturedCall[];
  sdkOptionsSeen: GoogleGenAIOptions[];
} {
  const calls: CapturedCall[] = [];
  const sdkOptionsSeen: GoogleGenAIOptions[] = [];
  const decisions: DecisionsClientLike = {
    async create(body, apiVersion) {
      calls.push({ body, apiVersion });
      if (error) throw error;
      return response as Decisions.CreateDecisionResponse;
    },
  };
  const adapter = new LiveDecisionAdapter({
    apiKey: "test-key", // injected like the runtime env value; never a real secret
    clientFactory: (options) => {
      sdkOptionsSeen.push(options);
      return { decisions };
    },
  });
  return { adapter, calls, sdkOptionsSeen };
}

const GOOD_RESPONSE = {
  answers: {
    surface_quality: {
      type: "choice",
      choice: "assessable",
      confidence: 0.95,
      probabilities: { assessable: 0.95, unclear: 0.03, blocked: 0.02 },
    },
    visible_crack: { type: "noul", noul: 0.1, confidence: 0.9 },
    visible_chip: { type: "noul", noul: 0.9, confidence: 0.9 },
    peeling_finish: { type: "noul", noul: 0.2, confidence: 0.8 },
    water_stain_appearance: { type: "noul", noul: 0.3, confidence: 0.7 },
  },
  usage: {
    total_input_tokens: 2100,
    total_output_tokens: 0,
    total_tokens: 2100,
    input_tokens_by_modality: [
      { modality: "text", tokens: 1010 },
      { modality: "image", tokens: 1090 },
    ],
  },
};

test("live adapter builds the correct request via evaluateImage (no caller-side SDK load)", async () => {
  const { adapter, calls, sdkOptionsSeen } = makeHarness(GOOD_RESPONSE);
  const result = await adapter.evaluateImage(inputFor("live-test:ok"));

  // The SDK options passed to the factory carry the injected key and pin v1beta.
  assert.equal(sdkOptionsSeen.length, 1);
  assert.equal(sdkOptionsSeen[0].apiKey, "test-key");
  assert.equal(sdkOptionsSeen[0].httpOptions?.apiVersion, API_VERSION);

  // decisions.create received (body, "v1beta") — the apiVersion is the second
  // argument, not a body field.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].apiVersion, "v1beta");
  assert.equal(calls[0].body.api_version, undefined);

  // Request body shape: pinned model, image+text input, questions with
  // EXPLICIT type fields (the live API rejects questions without `type`).
  assert.equal(calls[0].body.model, DECISION_MODEL);
  const inputArr = calls[0].body.input as Array<Record<string, unknown>>;
  assert.equal(inputArr[0].type, "text");
  assert.equal(inputArr[1].type, "image");
  assert.equal(inputArr[1].mime_type, "image/jpeg");
  const questions = calls[0].body.questions as Record<string, Record<string, unknown>>;
  assert.equal(questions.surface_quality.type, "choice");
  for (const id of ["visible_crack", "visible_chip", "peeling_finish", "water_stain_appearance"]) {
    assert.equal(questions[id].type, "noul", `${id} must carry an explicit type`);
  }

  // Result carries routing-ready answers plus image provenance.
  assert.equal(result.callStatus, undefined);
  assert.equal(result.quality.status, "ok");
  assert.equal(result.imageRef, "live-test:ok");
  assert.equal(result.imageSha256, "test-hash-live-test:ok");
});

test("live adapter routes on positive probability and preserves raw answers/usage", async () => {
  const { adapter } = makeHarness(GOOD_RESPONSE);
  const result: EvaluateImageResult = await adapter.evaluateImage(inputFor("live-test:route"));

  const chip = result.categories.find((c) => c.questionId === "visible_chip")!;
  assert.equal(chip.status, "ok");
  assert.equal(chip.pPositive, 0.9);
  assert.equal(chip.winnerConfidence, 0.9);
  const crack = result.categories.find((c) => c.questionId === "visible_crack")!;
  assert.equal(crack.pPositive, 0.1); // noul, NOT winner confidence 0.9
  assert.equal(crack.winnerConfidence, 0.9); // preserved but not the routing input
  assert.equal(result.usage?.totalInputTokens, 2100);
  assert.equal(result.usage?.inputTokensByModality?.[1]?.tokens, 1090);
  assert.ok(result.rawResponse);
});

test("live adapter: provider call failure keeps every category auditable and failed", async () => {
  const { adapter } = makeHarness(undefined, new Error("503 UNAVAILABLE: model overloaded"));
  const result = await adapter.evaluateImage(inputFor("live-test:fail"));

  assert.equal(result.callStatus, "failed");
  assert.match(result.callErrorMessage ?? "", /503 UNAVAILABLE/);
  assert.equal(result.quality.status, "failed");
  // All four categories present with explicit failed status — never collapsed
  // to an empty list, never a negative.
  assert.equal(result.categories.length, 4);
  assert.ok(result.categories.every((c) => c.status === "failed"));
});

test("live adapter: blocked response forces unassessed even alongside valid answers", async () => {
  // Adversarial shape: prompt_feedback.block_reason set AND seemingly valid
  // answers present. The blocked call must win: everything unassessed.
  const { adapter } = makeHarness({
    prompt_feedback: { block_reason: "SAFETY", block_reason_message: "blocked" },
    answers: {
      surface_quality: {
        type: "choice",
        choice: "assessable",
        confidence: 0.99,
        probabilities: { assessable: 0.99, unclear: 0.005, blocked: 0.005 },
      },
      visible_crack: { type: "noul", noul: 0.95, confidence: 0.95 },
      visible_chip: { type: "noul", noul: 0.05, confidence: 0.95 },
      peeling_finish: { type: "noul", noul: 0.05, confidence: 0.95 },
      water_stain_appearance: { type: "noul", noul: 0.05, confidence: 0.95 },
    },
  });
  const result = await adapter.evaluateImage(inputFor("live-test:blocked"));

  assert.equal(result.callStatus, "blocked");
  assert.equal(result.blockReason, "SAFETY");
  assert.equal(result.quality.status, "blocked");
  assert.ok(result.categories.every((c) => c.status === "blocked"));
  // No pPositive survives — nothing can route negative/candidate off a blocked call.
  assert.ok(result.categories.every((c) => c.pPositive === undefined));
});

test("live adapter: missing per-question answers stay missing and unassessed", async () => {
  const { adapter } = makeHarness({
    answers: {
      surface_quality: {
        type: "choice",
        choice: "assessable",
        confidence: 0.95,
        probabilities: { assessable: 0.95, unclear: 0.03, blocked: 0.02 },
      },
      // visible_chip answer absent from the response.
      visible_crack: { type: "noul", noul: 0.1, confidence: 0.9 },
      peeling_finish: { type: "noul", noul: 0.1, confidence: 0.9 },
      water_stain_appearance: { type: "noul", noul: 0.1, confidence: 0.9 },
    },
  });
  const result = await adapter.evaluateImage(inputFor("live-test:missing"));
  const chip = result.categories.find((c) => c.questionId === "visible_chip")!;
  assert.equal(chip.status, "missing");
  assert.equal(chip.pPositive, undefined);
});

test("sdkOptions pins the apiVersion and carries the key; key never from a literal", () => {
  const opts = sdkOptions("env-injected-key");
  assert.equal(opts.apiKey, "env-injected-key");
  assert.equal(opts.httpOptions?.apiVersion, "v1beta");
  assert.equal(opts.vertexai, undefined); // Developer API, not Vertex
});

test("live adapter without any key fails fast with an actionable error", async () => {
  const saved = { gemini: process.env.GEMINI_API_KEY, google: process.env.GOOGLE_API_KEY };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  try {
    const adapter = new LiveDecisionAdapter(); // default factory, no key
    const result = await adapter.evaluateImage(inputFor("live-test:nokey"));
    assert.equal(result.callStatus, "failed");
    assert.match(result.callErrorMessage ?? "", /GEMINI_API_KEY/);
  } finally {
    if (saved.gemini !== undefined) process.env.GEMINI_API_KEY = saved.gemini;
    if (saved.google !== undefined) process.env.GOOGLE_API_KEY = saved.google;
  }
});
