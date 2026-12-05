/**
 * Deterministic tests for ticket 03b: grounded descriptions with a cap that
 * never removes findings. The DescriptionProvider is injected — no network,
 * no API key, no paid calls.
 *
 * Tests assert the PUBLIC describeFindings seam only:
 * - every original finding is retained in order, with route/category/timestamp
 *   untouched (no new findings, no drops, no reordering, no mutation);
 * - provider receives the ACTUAL source frame bytes (base64 round-trips to
 *   the evidence Map payload) for the exact (frameId, category) group;
 * - cap >10 groups: scheduled ≤10, the rest keep template descriptions and a
 *   visible descriptionLimitations entry;
 * - provider failure / timeout / malformed / prohibited-claims responses
 *   each fall back to the category template and preserve the finding;
 * - a "not-supported" model outcome stays in the result (never erases the
 *   candidate or changes its route);
 * - sources are exactly "model" or "template".
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  describeFindings,
  groupFindingsForDescription,
  validateDescriptionResponse,
  parseDescriptionPayload,
  containsProhibitedClaims,
  templateDescriptionFor,
  buildDescriptionResponseSchema,
  MAX_DESCRIPTION_GROUPS,
  MAX_DESCRIPTION_CONCURRENCY,
  DESCRIPTION_REQUEST_TIMEOUT_MS,
  CATEGORY_TEMPLATES,
} from "../src/descriptions.js";
import type {
  DescriptionProvider,
  DescriptionProviderInput,
} from "../src/descriptions.js";
import type {
  AnalysisResult,
  Finding,
  ExtractedFrame,
  AnalysisLimitations,
} from "../src/types.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const JPEG_MIETYPE = "image/jpeg";

/** Minimal deterministic JPEG-like payload per frame id. */
function frameBytes(frameId: string): Buffer {
  return Buffer.from(`jpeg-bytes-for-${frameId}`, "utf8");
}

function makeFrame(index: number): ExtractedFrame {
  const frameId = `f-${String(index).padStart(4, "0")}-deadbeef1234`;
  return {
    frameId,
    index,
    timestampMs: index * 500,
    ptsSeconds: index * 0.5,
    sha256: `sha-${frameId}`,
    bytes: frameBytes(frameId).length,
    mimeType: JPEG_MIETYPE,
    width: 64,
    height: 64,
    sourceRotationDegrees: 0,
  };
}

let nextFindingId = 0;
function makeFinding(category: string, frameId: string, route: "candidate" | "needs_closer_look" = "candidate"): Finding {
  nextFindingId += 1;
  return {
    findingId: `fd-${frameId}-${category}-${nextFindingId}`,
    category,
    frameId,
    timestampMs: 0,
    route,
    pPositive: 0.9,
    qualityDecision: "assessable",
    rationale: "test fixture",
  };
}

function baseResult(findings: Finding[]): AnalysisResult {
  const frameIds = [...new Set(findings.map((f) => f.frameId))];
  const frames = frameIds.map((_, i) => makeFrame(i));
  // Map frame ids deterministically to the fixtures above.
  const byId = new Map(frames.map((f, i) => [f.frameId, f]));
  // Remap: the fixtures above are named by index; ensure each finding's
  // frameId resolves to a real frame entry with bytes in the evidence map.
  const resolved = frames.map((f, i) => ({ ...f, frameId: frameIds[i] }));
  return {
    status: "complete",
    metadata: {
      schemaVersion: "hdb-analysis-v1",
      analysisId: "a-test",
      inspectionId: "i-test",
      areaLabel: "Living room",
      runId: "r-test",
      startedAtIso: new Date(0).toISOString(),
      finishedAtIso: new Date(0).toISOString(),
      probe: {
        container: "mp4",
        durationSeconds: 5,
        rotationDegrees: 0,
        codedWidth: 64,
        codedHeight: 64,
        displayWidth: 64,
        displayHeight: 64,
        codecName: "h264",
        avgFrameRate: "2/1",
        sizeBytes: 100,
        sha256: "source-sha",
      },
      sourceSha256: "source-sha",
      extractionPolicy: {
        fps: 2,
        maxFrames: 120,
        maxLongestEdge: 1920,
        rotationHandling: "none",
        note: "test",
      },
      adapterName: "test",
    },
    frames: resolved,
    frameAssessments: [],
    findings,
    unassessed: [],
    coverage: {
      samplesPlanned: frames.length,
      samplesExtracted: frames.length,
      samplesClassified: frames.length,
      samplesAssessable: frames.length,
      samplesUnassessable: 0,
      unassessedCount: 0,
      classifiedTimestampsMs: frames.map((f) => f.timestampMs),
    },
    limitations: {
      message: "test limitations",
      categories: ["visible_crack", "visible_chip", "peeling_finish", "water_stain_appearance"],
    } as AnalysisLimitations,
    usage: { modelCalls: 0, adapter: "test", wallClockMs: 0 },
  };
}

/** Evidence map with the ACTUAL bytes for each fixture frame id. */
function evidenceFor(result: AnalysisResult): Map<string, Buffer> {
  const m = new Map<string, Buffer>();
  for (const f of result.frames) m.set(f.frameId, frameBytes(f.frameId));
  return m;
}

/** A well-formed, clean model description payload. */
function okPayload(outcome: "supported" | "unclear" | "not-supported" = "supported"): Record<string, string> {
  return {
    observation: "A dark linear mark is visible on the wall surface.",
    tentativeLocation: "Upper-left area of the visible wall.",
    alternativeExplanation: "Could be a shadow cast by adjacent furniture.",
    nextCheck: "View the mark under different lighting to see whether it moves.",
    outcome,
  };
}

interface ProviderCall {
  input: DescriptionProviderInput;
}

/** Provider that records calls and returns a payload per (frameId, category). */
function recordingProvider(
  responder: (input: DescriptionProviderInput, callIndex: number) => unknown,
): { provider: DescriptionProvider; calls: ProviderCall[] } {
  const calls: ProviderCall[] = [];
  let n = 0;
  const provider: DescriptionProvider = async (input) => {
    const idx = n++;
    calls.push({ input });
    return responder(input, idx);
  };
  return { provider, calls };
}

// ---------------------------------------------------------------------------
// Validation / parsing unit behaviour
// ---------------------------------------------------------------------------

test("validateDescriptionResponse accepts a well-formed clean payload", () => {
  const v = validateDescriptionResponse(okPayload("unclear"));
  assert.ok(v);
  assert.equal(v.outcome, "unclear");
  assert.equal(v.observation, okPayload().observation);
});

test("validateDescriptionResponse rejects malformed shapes and lengths", () => {
  assert.equal(validateDescriptionResponse(undefined), undefined);
  assert.equal(validateDescriptionResponse("not an object"), undefined);
  assert.equal(validateDescriptionResponse([]), undefined);
  assert.equal(validateDescriptionResponse({ observation: 5 }), undefined);
  const missing = okPayload();
  delete (missing as Record<string, unknown>)["nextCheck"];
  assert.equal(validateDescriptionResponse(missing), undefined);
  const badOutcome = { ...okPayload(), outcome: "probably-fine" };
  assert.equal(validateDescriptionResponse(badOutcome), undefined);
  const tooLong = { ...okPayload(), observation: "x".repeat(401) };
  assert.equal(validateDescriptionResponse(tooLong), undefined);
  const empty = { ...okPayload(), tentativeLocation: "   " };
  assert.equal(validateDescriptionResponse(empty), undefined);
});

test("validateDescriptionResponse rejects prohibited cause/measurement/severity/compliance/safety claims", () => {
  const cause = { ...okPayload(), observation: "The stain was caused by water from the bathroom." };
  assert.equal(validateDescriptionResponse(cause), undefined);
  const measurement = { ...okPayload(), observation: "The crack measures 15 mm across." };
  assert.equal(validateDescriptionResponse(measurement), undefined);
  const severity = { ...okPayload(), observation: "This is a severe defect." };
  assert.equal(validateDescriptionResponse(severity), undefined);
  const compliance = { ...okPayload(), nextCheck: "Check compliance with HDB standards." };
  assert.equal(validateDescriptionResponse(compliance), undefined);
  const safety = { ...okPayload(), nextCheck: "Ensure the area is safe." };
  assert.equal(validateDescriptionResponse(safety), undefined);
});

test("containsProhibitedClaims flags risky wording and passes clean wording", () => {
  assert.ok(containsProhibitedClaims("caused by seepage"));
  assert.ok(containsProhibitedClaims("around 2 cm long"));
  assert.ok(containsProhibitedClaims("it is a major issue"));
  assert.ok(!containsProhibitedClaims("a dark mark is visible on the surface"));
});

test("parseDescriptionPayload extracts from JSON string, SDK text and wrapper shapes", () => {
  const payload = okPayload();
  assert.deepEqual(parseDescriptionPayload(JSON.stringify(payload)), payload);
  assert.deepEqual(parseDescriptionPayload({ text: JSON.stringify(payload) }), payload);
  assert.deepEqual(
    parseDescriptionPayload({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
    payload,
  );
  assert.deepEqual(parseDescriptionPayload({ description: payload }), payload);
  assert.equal(parseDescriptionPayload(undefined), undefined);
  assert.equal(parseDescriptionPayload("not json"), undefined);
});

// ---------------------------------------------------------------------------
// Public describeFindings seam
// ---------------------------------------------------------------------------

test("descriptions attach to every finding with exact sources and no structural changes", async () => {
  const f1 = makeFinding("visible_crack", "frame-a");
  const f2 = makeFinding("water_stain_appearance", "frame-a");
  const f3 = makeFinding("peeling_finish", "frame-b", "needs_closer_look");
  const result = baseResult([f1, f2, f3]);
  const evidence = evidenceFor(result);

  const { provider, calls } = recordingProvider(() => okPayload("supported"));
  const out = await describeFindings(result, evidence, { provider });

  // Every finding retained, same order, same route/category/frame.
  assert.equal(out.findings.length, 3);
  assert.deepEqual(out.findings.map((f) => f.findingId), [f1.findingId, f2.findingId, f3.findingId]);
  assert.deepEqual(out.findings.map((f) => f.route), ["candidate", "candidate", "needs_closer_look"]);
  assert.deepEqual(out.findings.map((f) => f.category), [f1.category, f2.category, f3.category]);

  // Each group got a model description; sources are exact.
  for (const f of out.findings) {
    assert.ok(f.description, "every finding must carry a description");
    assert.equal(f.description!.source, "model");
    assert.ok(
      f.description!.outcome === "supported" || f.description!.outcome === "unclear" || f.description!.outcome === "not-supported",
    );
  }

  // Provider saw the ACTUAL source bytes and exact (frameId, category).
  assert.equal(calls.length, 3); // 3 distinct (frame, category) groups
  const sent = new Map(calls.map((c) => [c.input.frameId + "|" + c.input.category, c.input]));
  for (const c of calls) {
    assert.equal(c.input.mimeType, JPEG_MIETYPE);
    const expected = frameBytes(c.input.frameId).toString("base64");
    assert.equal(c.input.imageBase64, expected, "provider must receive the actual evidence bytes");
    assert.ok(c.input.category.length > 0);
  }
  assert.ok(sent.has("frame-a|visible_crack"));
  assert.ok(sent.has("frame-a|water_stain_appearance"));
  assert.ok(sent.has("frame-b|peeling_finish"));

  // Input result not mutated.
  assert.equal(result.findings[0]!.description, undefined);
  assert.equal(result.findings.length, 3);
});

test("same-frame same-category repeat findings share one group and one call", async () => {
  const a = makeFinding("visible_crack", "frame-a");
  const b = makeFinding("visible_crack", "frame-a");
  const result = baseResult([a, b]);
  const { provider, calls } = recordingProvider(() => okPayload());
  const out = await describeFindings(result, evidenceFor(result), { provider });
  assert.equal(calls.length, 1, "exact same frame+category groups share one request");
  assert.equal(out.findings.length, 2);
  assert.equal(out.findings[0]!.description!.source, "model");
  assert.equal(out.findings[1]!.description!.source, "model");
});

test("different physical issues on the same frame are NOT auto-merged", async () => {
  const a = makeFinding("visible_crack", "frame-a");
  const b = makeFinding("water_stain_appearance", "frame-a");
  const result = baseResult([a, b]);
  const { provider, calls } = recordingProvider(() => okPayload());
  await describeFindings(result, evidenceFor(result), { provider });
  assert.equal(calls.length, 2, "different categories on one frame are separate groups");
});

test("cap >10 groups: only 10 described, every finding retained, cap limitation exposed", async () => {
  assert.equal(MAX_DESCRIPTION_GROUPS, 10);
  const NUM_GROUPS = 14;
  const findings: Finding[] = [];
  for (let i = 0; i < NUM_GROUPS; i++) {
    findings.push(makeFinding("visible_crack", `frame-${String(i).padStart(2, "0")}`));
  }
  const result = baseResult(findings);
  const evidence = evidenceFor(result);
  const { provider, calls } = recordingProvider(() => okPayload());
  const out = await describeFindings(result, evidence, { provider });

  // EVERY finding retained in the original order.
  assert.equal(out.findings.length, NUM_GROUPS);
  assert.deepEqual(out.findings.map((f) => f.findingId), findings.map((f) => f.findingId));

  // Exactly 10 model calls, the rest template.
  assert.equal(calls.length, MAX_DESCRIPTION_GROUPS);
  const modelCount = out.findings.filter((f) => f.description!.source === "model").length;
  const templateCount = out.findings.filter((f) => f.description!.source === "template").length;
  assert.equal(modelCount, MAX_DESCRIPTION_GROUPS);
  assert.equal(templateCount, NUM_GROUPS - MAX_DESCRIPTION_GROUPS);

  // Visible limitation naming the cap.
  const capLimit = (out.limitations.descriptionLimitations ?? []).find((s) => s.includes("Description cap reached"));
  assert.ok(capLimit, "cap must be exposed as a description limitation");
  assert.ok(capLimit!.includes(`only ${MAX_DESCRIPTION_GROUPS} of ${NUM_GROUPS}`));
});

test("provider failure falls back to the template and preserves the finding", async () => {
  const f1 = makeFinding("visible_crack", "frame-a");
  const f2 = makeFinding("visible_chip", "frame-b");
  const result = baseResult([f1, f2]);
  const provider: DescriptionProvider = async (input) => {
    if (input.frameId === "frame-a") throw new Error("simulated provider outage");
    return okPayload();
  };
  const out = await describeFindings(result, evidenceFor(result), { provider });
  assert.equal(out.findings.length, 2);
  const d1 = out.findings[0]!.description!;
  const d2 = out.findings[1]!.description!;
  assert.equal(d1.source, "template");
  assert.equal(d2.source, "model");
  assert.equal(d1.observation, templateDescriptionFor("visible_crack"));
  const failLimit = (out.limitations.descriptionLimitations ?? []).find((s) => s.includes("failed or were rejected"));
  assert.ok(failLimit, "failure must be exposed as a description limitation");
});

test("timeout / malformed / prohibited-claims responses each fall back to the template", async () => {
  const findings = [
    makeFinding("visible_crack", "frame-a"), // timeout
    makeFinding("visible_chip", "frame-b"), // malformed
    makeFinding("peeling_finish", "frame-c"), // prohibited claims
    makeFinding("water_stain_appearance", "frame-d"), // ok
  ];
  const result = baseResult(findings);
  const provider: DescriptionProvider = async (input) => {
    switch (input.frameId) {
      case "frame-a":
        // Never resolves: hits the injected finite deadline.
        return new Promise(() => {});
      case "frame-b":
        return { completely: "wrong shape" };
      case "frame-c":
        return { ...okPayload(), observation: "Peeling caused by water ingress over 30 cm." };
      default:
        return okPayload();
    }
  };
  const out = await describeFindings(result, evidenceFor(result), { provider, requestTimeoutMs: 50 });
  assert.equal(out.findings.length, 4);
  assert.equal(out.findings[0]!.description!.source, "template", "timeout falls back to template");
  assert.equal(out.findings[1]!.description!.source, "template", "malformed falls back to template");
  assert.equal(out.findings[2]!.description!.source, "template", "prohibited claims fall back to template");
  assert.equal(out.findings[3]!.description!.source, "model");
});

test("not-supported outcome stays visible and never erases or re-routes the finding", async () => {
  const f1 = makeFinding("visible_crack", "frame-a", "candidate");
  const result = baseResult([f1]);
  const { provider } = recordingProvider(() => okPayload("not-supported"));
  const out = await describeFindings(result, evidenceFor(result), { provider });
  assert.equal(out.findings.length, 1, "the candidate survives a not-supported description");
  assert.equal(out.findings[0]!.findingId, f1.findingId);
  assert.equal(out.findings[0]!.route, "candidate", "route is unchanged");
  assert.equal(out.findings[0]!.description!.source, "model");
  assert.equal(out.findings[0]!.description!.outcome, "not-supported");
});

test("total provider failure retains every finding with templates and a visible limitation", async () => {
  const findings = [makeFinding("visible_crack", "frame-a"), makeFinding("visible_chip", "frame-b")];
  const result = baseResult(findings);
  const provider: DescriptionProvider = async () => {
    throw new Error("all descriptions fail");
  };
  const out = await describeFindings(result, evidenceFor(result), { provider });
  assert.equal(out.findings.length, 2);
  for (const f of out.findings) {
    assert.equal(f.description!.source, "template");
    assert.equal(f.description!.observation, templateDescriptionFor(f.category));
  }
  const lims = out.limitations.descriptionLimitations ?? [];
  assert.ok(lims.some((s) => s.includes("No model descriptions could be produced")));
});

test("missing evidence bytes fall back to the template without a provider call", async () => {
  const f1 = makeFinding("visible_crack", "frame-a");
  const result = baseResult([f1]);
  const { provider, calls } = recordingProvider(() => okPayload());
  const out = await describeFindings(result, new Map(), { provider });
  assert.equal(calls.length, 0, "no provider call without evidence bytes");
  assert.equal(out.findings[0]!.description!.source, "template");
});

test("empty findings produce no calls and a description limitation is not fabricated", async () => {
  const result = baseResult([]);
  const { provider, calls } = recordingProvider(() => okPayload());
  const out = await describeFindings(result, evidenceFor(result), { provider });
  assert.equal(calls.length, 0);
  assert.equal(out.findings.length, 0);
  const lims = out.limitations.descriptionLimitations ?? [];
  assert.ok(lims.some((s) => s.includes("No candidate or closer-look findings")));
});

test("concurrency never exceeds MAX_DESCRIPTION_CONCURRENCY (2)", async () => {
  assert.equal(MAX_DESCRIPTION_CONCURRENCY, 2);
  let inFlight = 0;
  let peak = 0;
  const findings = Array.from({ length: 10 }, (_, i) => makeFinding("visible_crack", `frame-${String(i).padStart(2, "0")}`));
  const result = baseResult(findings);
  const provider: DescriptionProvider = async () => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return okPayload();
  };
  await describeFindings(result, evidenceFor(result), { provider });
  assert.ok(peak <= 2, `peak concurrency ${peak} must be <= 2`);
});

test("grouping utility: exact (frame,category) keying and first-appearance order", () => {
  const a = makeFinding("visible_crack", "f1");
  const b = makeFinding("visible_chip", "f1");
  const c = makeFinding("visible_crack", "f1");
  const d = makeFinding("visible_crack", "f2");
  const groups = groupFindingsForDescription([a, b, c, d]);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map((g) => `${g.frameId}/${g.category}`), ["f1/visible_crack", "f1/visible_chip", "f2/visible_crack"]);
  assert.equal(groups[0]!.findings.length, 2);
});

test("response schema is a constrained JSON schema with the required enum", () => {
  const schema = buildDescriptionResponseSchema() as Record<string, unknown>;
  assert.equal(schema["type"], "object");
  const props = schema["properties"] as Record<string, { type: string; enum?: string[] }>;
  assert.deepEqual(props["outcome"]!.enum, ["supported", "unclear", "not-supported"]);
  assert.deepEqual(
    new Set(schema["required"] as string[]),
    new Set(["observation", "tentativeLocation", "alternativeExplanation", "nextCheck", "outcome"]),
  );
});

test("category templates cover every enabled category and stay tentative", () => {
  for (const c of ["visible_crack", "visible_chip", "peeling_finish", "water_stain_appearance"]) {
    const t = templateDescriptionFor(c);
    assert.ok(t.length > 0);
    assert.ok(!containsProhibitedClaims(t), `template for ${c} must not contain prohibited claims`);
  }
  assert.ok(Object.keys(CATEGORY_TEMPLATES).length >= 4);
  const generic = templateDescriptionFor("some_new_category");
  assert.ok(generic.includes("some_new_category"));
});
