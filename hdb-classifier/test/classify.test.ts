/**
 * Deterministic offline tests for ticket 01 — no network access.
 * All recorded responses are labelled synthetic fixtures.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { RecordedResponseAdapter } from "../src/recorded-adapter.js";
import { runClassification } from "../src/classify.js";
import { normalizeSuccessResponse } from "../src/normalize.js";
import { routeCategory, routeQuality } from "../src/routing.js";
import { SCENARIOS } from "./fixtures.js";

function adapter(): RecordedResponseAdapter {
  return new RecordedResponseAdapter(SCENARIOS);
}

function inputFor(ref: string) {
  return {
    imageRef: ref,
    imageSha256: "test-hash-" + ref,
    imageBase64: Buffer.from(ref).toString("base64"),
    mimeType: "image/jpeg",
  };
}

test("clear damage: assessable frame, chip routes to candidate on positive probability", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:clear-damage"));
  assert.equal(audit.routing.qualityDecision, "assessable");
  const chip = audit.routing.categories.find((c) => c.questionId === "visible_chip")!;
  assert.equal(chip.decision, "candidate");
  assert.equal(chip.pPositive, 0.91);
  // Winner confidence is preserved but distinct from the routing input.
  assert.equal(chip.winnerConfidence, 0.91);
  const crack = audit.routing.categories.find((c) => c.questionId === "visible_crack")!;
  assert.equal(crack.decision, "no_positive_observation");
  // All four category answers present and ok.
  assert.equal(audit.routing.categories.length, 4);
  assert.ok(audit.routing.categories.every((c) => c.answerStatus === "ok"));
  // Usage and raw answers preserved.
  assert.equal(audit.result.usage?.totalInputTokens, 1180);
  assert.ok(audit.result.rawResponse);
});

test("clean surface: high winner confidence on negatives must NOT route to candidate", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:clean-surface"));
  assert.equal(audit.routing.qualityDecision, "assessable");
  for (const c of audit.routing.categories) {
    assert.ok(
      c.decision === "no_positive_observation",
      `${c.questionId} routed ${c.decision} despite confident negative`,
    );
    // Winner confidence is ~0.97 — if routing used it, this would be a candidate.
    assert.ok((c.winnerConfidence ?? 0) >= 0.9);
  }
});

test("grout/shadow confusing negative: middle band routes to needs_closer_look", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:grout-shadow"));
  const crack = audit.routing.categories.find((c) => c.questionId === "visible_crack")!;
  assert.equal(crack.pPositive, 0.52);
  assert.equal(crack.decision, "needs_closer_look");
  assert.equal(audit.routing.qualityDecision, "assessable");
});

test("blurred image: poor quality stays unassessed despite low defect scores", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:blurred"));
  assert.equal(audit.routing.qualityDecision, "not_assessable");
  assert.ok(audit.routing.categories.every((c) => c.decision === "unassessed"));
  // p(assessable) is recorded, not silently converted to a clean result.
  assert.ok((audit.routing.pQualityAssessable ?? 0) < 0.8);
});

test("quality boundary: p(assessable) exactly at threshold is assessable, just below is not", () => {
  const okAnswer = {
    questionId: "surface_quality" as const,
    status: "ok" as const,
    choice: "assessable" as const,
    pChoice: 0.8,
  };
  assert.equal(routeQuality(okAnswer).decision, "assessable");
  const lowAnswer = { ...okAnswer, pChoice: 0.79 };
  assert.equal(routeQuality(lowAnswer).decision, "not_assessable");
});

test("category boundaries: 0.349 / 0.35 / 0.799 / 0.8 route correctly on assessable frames", () => {
  const mk = (p: number) => ({
    questionId: "visible_crack" as const,
    status: "ok" as const,
    pPositive: p,
    winnerConfidence: Math.max(p, 1 - p),
  });
  assert.equal(routeCategory(mk(0.349), "assessable").decision, "no_positive_observation");
  assert.equal(routeCategory(mk(0.35), "assessable").decision, "needs_closer_look");
  assert.equal(routeCategory(mk(0.799), "assessable").decision, "needs_closer_look");
  assert.equal(routeCategory(mk(0.8), "assessable").decision, "candidate");
});

test("missing answer stays unassessed and does not become a negative", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:missing-answer"));
  const peeling = audit.routing.categories.find((c) => c.questionId === "peeling_finish")!;
  assert.equal(peeling.answerStatus, "missing");
  assert.equal(peeling.decision, "unassessed");
  assert.ok(audit.routing.unassessedQuestionIds.includes("peeling_finish"));
  // Positive answers on the same frame still route.
  const chip = audit.routing.categories.find((c) => c.questionId === "visible_chip")!;
  assert.equal(chip.decision, "candidate");
});

test("malformed answer (noul out of range) stays unassessed", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:malformed-answer"));
  const stain = audit.routing.categories.find((c) => c.questionId === "water_stain_appearance")!;
  assert.equal(stain.answerStatus, "malformed");
  assert.equal(stain.decision, "unassessed");
});

test("duplicate answer id is flagged, not collapsed silently", () => {
  const normalized = normalizeSuccessResponse({
    answers: {
      surface_quality: [{ type: "choice", choice: "assessable" }, { type: "choice", choice: "blocked" }],
      visible_crack: { type: "noul", noul: 0.5, confidence: 0.5 },
      visible_chip: { type: "noul", noul: 0.5, confidence: 0.5 },
      peeling_finish: { type: "noul", noul: 0.5, confidence: 0.5 },
      water_stain_appearance: { type: "noul", noul: 0.5, confidence: 0.5 },
    },
  });
  assert.equal(normalized.quality.status, "duplicate");
  assert.equal(normalized.duplicateIds.includes("surface_quality"), true);
});

test("provider failure preserves the failure as unassessed, not a negative", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:provider-error"));
  assert.equal(audit.result.callStatus, "failed");
  assert.match(audit.result.callErrorMessage ?? "", /503 UNAVAILABLE/);
  assert.equal(audit.routing.qualityDecision, "unassessed");
  assert.ok(audit.routing.categories.every((c) => c.decision === "unassessed"));
  // Every category stays auditable: four explicit failed statuses, not an
  // empty list — a failed call must not make questions disappear.
  assert.equal(audit.routing.categories.length, 4);
  assert.ok(audit.routing.categories.every((c) => c.answerStatus === "failed"));
  assert.deepEqual(audit.routing.unassessedQuestionIds, [
    "visible_crack",
    "visible_chip",
    "peeling_finish",
    "water_stain_appearance",
  ]);
});

test("blocked input is recorded as blocked, not an empty success", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:blocked"));
  assert.equal(audit.result.callStatus, "blocked");
  assert.equal(audit.result.blockReason, "image_safety");
  assert.equal(audit.routing.qualityDecision, "unassessed");
  assert.ok(audit.routing.categories.every((c) => c.decision === "unassessed"));
});

test("mixed positives on one frame: two categories route independently", async () => {
  const scenarios = [
    ...SCENARIOS,
    {
      matchRef: "fixture:mixed",
      label: "synthetic: mixed positives",
      synthetic: true as const,
      response: {
        answers: {
          surface_quality: {
            type: "choice",
            choice: "assessable",
            confidence: 0.96,
            probabilities: { assessable: 0.96, unclear: 0.02, blocked: 0.02 },
          },
          visible_crack: { type: "noul", noul: 0.86, confidence: 0.86 },
          visible_chip: { type: "noul", noul: 0.42, confidence: 0.58 },
          peeling_finish: { type: "noul", noul: 0.05, confidence: 0.95 },
          water_stain_appearance: { type: "noul", noul: 0.88, confidence: 0.88 },
        },
        usage: { total_input_tokens: 1000, total_output_tokens: 0, total_tokens: 1000 },
      },
    },
  ];
  const audit = await runClassification(new RecordedResponseAdapter(scenarios), inputFor("fixture:mixed"));
  const byId = new Map(audit.routing.categories.map((c) => [c.questionId, c]));
  assert.equal(byId.get("visible_crack")!.decision, "candidate");
  assert.equal(byId.get("visible_chip")!.decision, "needs_closer_look");
  assert.equal(byId.get("peeling_finish")!.decision, "no_positive_observation");
  assert.equal(byId.get("water_stain_appearance")!.decision, "candidate");
});

test("recorded adapter is deterministic: same input, same output", async () => {
  const a = await runClassification(adapter(), inputFor("fixture:grout-shadow"));
  const b = await runClassification(adapter(), inputFor("fixture:grout-shadow"));
  assert.deepEqual(a.routing, b.routing);
  assert.deepEqual(a.result.rawResponse, b.result.rawResponse);
});

test("no network is required: every scenario runs fully offline", async () => {
  // Running the full set proves no scenario depends on live endpoints.
  for (const scenario of SCENARIOS) {
    const audit = await runClassification(adapter(), inputFor(scenario.matchRef));
    assert.equal(audit.adapter, "recorded");
    assert.ok(audit.routing.categories.length === 4 || audit.result.callStatus === "failed");
  }
});

test("audit preserves question/schema/threshold versions", async () => {
  const audit = await runClassification(adapter(), inputFor("fixture:clear-damage"));
  assert.match(audit.questionSetVersion, /^hdb-surface-q/);
  assert.match(audit.schemaVersion, /^classification-schema/);
  assert.match(audit.thresholdsVersion, /^thresholds-/);
  assert.equal(audit.routing.thresholds.candidateMin, 0.8);
  assert.equal(audit.routing.thresholds.noPositiveMax, 0.35);
  assert.equal(audit.routing.thresholds.qualityAssessableMin, 0.8);
});
