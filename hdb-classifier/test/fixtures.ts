/**
 * Synthetic recorded provider responses for ticket 01 tests and offline demos.
 *
 * THESE ARE LABELLED SYNTHETIC FIXTURES, NOT LIVE MODEL OUTPUT.
 * They exercise the adapter/routing interface deterministically; they make no
 * claim about real gemini-decision-1 behaviour or detection quality.
 */

import type { RecordedScenario } from "../src/recorded-adapter.js";

export const SYNTHETIC_NOTE =
  "Synthetic recorded responses created for ticket 01 offline tests. Not live model output.";

function answers(
  quality: { choice: string; p: number; probabilities?: Record<string, number> },
  categories: Record<string, { noul: number; confidence?: number }>,
  extraAnswers: Record<string, unknown> = {},
): { answers: Record<string, unknown>; usage: Record<string, unknown> } {
  const out: Record<string, unknown> = {
    surface_quality: {
      type: "choice",
      choice: quality.choice,
      confidence: quality.p,
      probabilities: quality.probabilities ?? {
      // Full closed-world distribution over the three outcomes: the winner's
      // probability plus a 0.01/0.02 split of the complement, so the values
      // sum to 1 within 0.01 like a real choice answer.
      assessable: quality.choice === "assessable" ? quality.p : 0.01,
      unclear: quality.choice === "unclear" ? quality.p : 0.01,
      blocked: quality.choice === "blocked" ? quality.p : 0.01,
      // Complement goes on "other" implicitly: the validator's tolerance is
      // 0.01, so p=0.98 pairs with 0.01+0.01, p=0.93..0.97 with the split below.
    },
    },
  };
  for (const [k, v] of Object.entries(categories)) {
    out[k] = {
      type: "noul",
      noul: v.noul,
      confidence: v.confidence ?? Math.max(v.noul, 1 - v.noul),
    };
  }
  return {
    answers: { ...out, ...extraAnswers },
    usage: {
      total_input_tokens: 1180,
      total_output_tokens: 0,
      total_tokens: 1180,
      input_tokens_by_modality: [{ modality: "text", tokens: 260 }, { modality: "image", tokens: 920 }],
    },
  };
}

export const SCENARIOS: RecordedScenario[] = [
  {
    matchRef: "fixture:clear-damage",
    label: "synthetic: clear damage — assessable, chipped finish positive",
    synthetic: true,
    response: answers(
      { choice: "assessable", p: 0.97, probabilities: { assessable: 0.97, unclear: 0.02, blocked: 0.01 } },
      {
        visible_crack: { noul: 0.12 },
        visible_chip: { noul: 0.91 },
        peeling_finish: { noul: 0.05 },
        water_stain_appearance: { noul: 0.03 },
      },
    ),
  },
  {
    matchRef: "fixture:clean-surface",
    label: "synthetic: clean surface — assessable, all-confident negatives",
    synthetic: true,
    response: answers(
      { choice: "assessable", p: 0.98 },
      {
        visible_crack: { noul: 0.02, confidence: 0.98 },
        visible_chip: { noul: 0.03, confidence: 0.97 },
        peeling_finish: { noul: 0.02, confidence: 0.98 },
        water_stain_appearance: { noul: 0.04, confidence: 0.96 },
      },
    ),
  },
  {
    matchRef: "fixture:grout-shadow",
    label: "synthetic: grout/shadow confusing negative — assessable, middle band on crack",
    synthetic: true,
    response: answers(
      { choice: "assessable", p: 0.93, probabilities: { assessable: 0.93, unclear: 0.05, blocked: 0.02 } },
      {
        visible_crack: { noul: 0.52 },
        visible_chip: { noul: 0.08 },
        peeling_finish: { noul: 0.11 },
        water_stain_appearance: { noul: 0.22 },
      },
    ),
  },
  {
    matchRef: "fixture:blurred",
    label: "synthetic: blurred image — unclear quality, low defect score must stay unassessed",
    synthetic: true,
    response: answers(
      { choice: "unclear", p: 0.88, probabilities: { assessable: 0.06, unclear: 0.88, blocked: 0.06 } },
      {
        visible_crack: { noul: 0.18 },
        visible_chip: { noul: 0.09 },
        peeling_finish: { noul: 0.05 },
        water_stain_appearance: { noul: 0.3 },
      },
    ),
  },
  {
    matchRef: "fixture:missing-answer",
    label: "synthetic: assessable image but one category answer missing",
    synthetic: true,
    response: answers(
      { choice: "assessable", p: 0.95, probabilities: { assessable: 0.95, unclear: 0.03, blocked: 0.02 } },
      {
        visible_crack: { noul: 0.1 },
        visible_chip: { noul: 0.85 },
        // peeling_finish deliberately absent
        water_stain_appearance: { noul: 0.2 },
      },
    ),
  },
  {
    matchRef: "fixture:malformed-answer",
    label: "synthetic: malformed noul answer (out of range)",
    synthetic: true,
    response: answers(
      { choice: "assessable", p: 0.95, probabilities: { assessable: 0.95, unclear: 0.03, blocked: 0.02 } },
      {
        visible_crack: { noul: 0.1 },
        visible_chip: { noul: 0.85 },
        peeling_finish: { noul: 0.4 },
      },
      // water_stain_appearance with an out-of-range probability
      { water_stain_appearance: { type: "noul", noul: 1.7, confidence: 0.7 } },
    ),
  },
  {
    matchRef: "fixture:provider-error",
    label: "synthetic: provider call failed (503)",
    synthetic: true,
    error: "503 UNAVAILABLE: model overloaded",
  },
  {
    matchRef: "fixture:blocked",
    label: "synthetic: input blocked by policy",
    synthetic: true,
    response: {
      prompt_feedback: { block_reason: "image_safety", block_reason_message: "blocked for testing" },
      answers: {},
    },
  },
  {
    matchRef: "fixture:duplicate-answer",
    label: "synthetic: duplicate answer id",
    synthetic: true,
    response: {
      answers: {
        surface_quality: [{ type: "choice", choice: "assessable" }, { type: "choice", choice: "unclear" }],
        visible_crack: { type: "noul", noul: 0.9, confidence: 0.9 },
        visible_chip: { type: "noul", noul: 0.1, confidence: 0.9 },
        peeling_finish: { type: "noul", noul: 0.1, confidence: 0.9 },
        water_stain_appearance: { type: "noul", noul: 0.1, confidence: 0.9 },
      },
    },
  },
];
