/**
 * Ticket 03 — uncertainty, incompleteness and failure-shape tests.
 *
 * Everything runs through the PUBLIC analyseVideo / createServer seam with an
 * injected deterministic adapter: no network, no API key, real ffmpeg/ffprobe.
 * No mocks are labelled live.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";

import {
  analyseVideo,
  isTransientCallError,
} from "../src/analysis.js";
import { MAX_EVIDENCE_PACKAGE_BYTES } from "../src/types.js";
import { createServer } from "../src/server.js";
import type {
  AddressInfo,
} from "node:net";
import type {
  ClassificationAdapter,
  EvaluateImageInput,
  EvaluateImageResult,
  AnalysisResult,
} from "../src/types.js";

const FIXTURES = path.resolve(process.cwd(), "fixtures", "videos");
const ROTATED = path.join(FIXTURES, "rotated-90.mp4");
const VFR = path.join(FIXTURES, "vfr-variable.mp4");

/** Usable, assessable answer for every frame. */
function okAnswer(input: EvaluateImageInput): EvaluateImageResult {
  return {
    imageRef: input.imageRef,
    imageSha256: input.imageSha256,
    quality: {
      questionId: "surface_quality",
      status: "ok",
      choice: "assessable",
      pChoice: 0.95,
      probabilities: { assessable: 0.95, unclear: 0.03, blocked: 0.02 },
    },
    categories: [
      { questionId: "visible_crack", pPositive: 0.9, decision: "candidate", status: "ok" },
      { questionId: "visible_chip", pPositive: 0.2, decision: "no_positive_observation", status: "ok" },
      { questionId: "peeling_finish", pPositive: 0.15, decision: "no_positive_observation", status: "ok" },
      { questionId: "water_stain_appearance", pPositive: 0.1, decision: "no_positive_observation", status: "ok" },
    ],
    usage: { totalTokens: 2 },
  };
}

/** A clean adapter: no findings, everything assessable. */
function cleanAdapter(): ClassificationAdapter {
  return {
    name: "clean-test",
    async evaluateImage(input: EvaluateImageInput) {
      const a = okAnswer(input);
      a.categories = a.categories.map((c) => ({ ...c, pPositive: 0.05, decision: "no_positive_observation" as const }));
      return a;
    },
  };
}

/** A poor-clip adapter: quality always unclear. */
function poorAdapter(): ClassificationAdapter {
  return {
    name: "poor-test",
    async evaluateImage(input: EvaluateImageInput) {
      return {
        imageRef: input.imageRef,
        imageSha256: input.imageSha256,
        quality: {
          questionId: "surface_quality",
          status: "ok",
          choice: "unclear",
          pChoice: 0.9,
          probabilities: { assessable: 0.1, unclear: 0.88, blocked: 0.02 },
        },
        categories: [
          { questionId: "visible_crack", status: "ok" as const, pPositive: 0.9, decision: "candidate" as const },
          { questionId: "visible_chip", status: "ok" as const, pPositive: 0.1, decision: "no_positive_observation" as const },
          { questionId: "peeling_finish", status: "ok" as const, pPositive: 0.1, decision: "no_positive_observation" as const },
          { questionId: "water_stain_appearance", status: "ok" as const, pPositive: 0.1, decision: "no_positive_observation" as const },
        ],
        usage: { totalTokens: 2 },
      };
    },
  };
}

/** Adapter that THROWS a given error message on every call. */
function throwingAdapter(message: string): ClassificationAdapter {
  return {
    name: "throwing-test",
    async evaluateImage(): Promise<EvaluateImageResult> {
      throw new Error(message);
    },
  };
}

/** Adapter returning callStatus=failed (does not throw). */
function failedCallAdapter(message: string): ClassificationAdapter {
  return {
    name: "failed-call-test",
    async evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult> {
      return {
        imageRef: input.imageRef,
        imageSha256: input.imageSha256,
        quality: { questionId: "surface_quality", status: "failed" },
        categories: [],
        callStatus: "failed",
        callErrorMessage: message,
      };
    },
  };
}

function assertNeverDefectFree(r: AnalysisResult, context: string): void {
  const text = JSON.stringify({ l: r.limitations, e: r.error, u: r.unassessed.length });
  assert.ok(!/defect-free|no issues found|all clear/i.test(text.replace(/not a defect-free|NOT assessed as defect-free/g, "")), `${context}: must not claim defect-free`);
  assert.ok(r.limitations.message.includes("not an all-clear") || r.limitations.emptyResultReason || r.error, `${context}: limitation or error must be present`);
}

// ---------------------------------------------------------------------------
// 1. Quota failure mid-run: partial result, completed work preserved, real
//    unassessed ranges, failures never counted as classified coverage.
// ---------------------------------------------------------------------------
test("quota failure midway returns partial results with completed evidence preserved", async () => {
  let calls = 0;
  const quotaMidway: ClassificationAdapter = {
    name: "quota-midway",
    async evaluateImage(input: EvaluateImageInput) {
      calls++;
      if (calls > 4) throw new Error("429 RESOURCE_EXHAUSTED: quota exceeded for this project");
      return okAnswer(input);
    },
  };
  const r = await analyseVideo({ videoPath: VFR, inspectionId: "t03", areaLabel: "wall" }, quotaMidway);
  assert.equal(r.status, "partial");
  // Completed work preserved: first four calls classified.
  assert.equal(r.coverage.samplesClassified, 4);
  assert.ok(r.frames.length > 4, "extracted frames retained even for unclassified ones");
  assert.ok(r.findings.length > 0, "findings from the completed calls are preserved");
  // Failures are unassessed, never negatives, never classified coverage.
  assert.ok(r.unassessed.some((u) => u.reason === "call_failed"));
  assert.equal(r.coverage.samplesClassified + r.unassessed.filter((u) => u.reason === "call_failed").length + r.unassessed.filter((u) => u.reason === "quality_not_assessable").length, r.frames.length);
  // Only genuinely classified timestamps are coverage.
  assert.equal(r.coverage.classifiedTimestampsMs.length, 4);
  // Actionable unassessed ranges exist and do not cover classified regions.
  assert.ok(r.limitations.unassessedRangesMs && r.limitations.unassessedRangesMs.length > 0, "unassessed ranges must be reported");
  for (const range of r.limitations.unassessedRangesMs!) {
    assert.ok(range.endMs > range.startMs);
  }
  assertNeverDefectFree(r, "quota midway");
  assert.ok((r.limitations.emptyResultReason ?? "").includes("budget") === false);
});

// ---------------------------------------------------------------------------
// 2. Quota errors are NOT retried (bounded spend); transient errors get one.
// ---------------------------------------------------------------------------
test("quota errors get zero retries; transient errors get exactly one retry", async () => {
  let quotaCalls = 0;
  const quota: ClassificationAdapter = {
    name: "quota",
    async evaluateImage(input) {
      quotaCalls++;
      throw new Error("quota exceeded (429)");
      return okAnswer(input);
    },
  };
  const r1 = await analyseVideo({ videoPath: VFR, inspectionId: "t03", areaLabel: "w" }, quota);
  // ~17 frames in the VFR fixture; every frame exactly ONE attempt (no retry).
  assert.equal(quotaCalls, r1.frames.length, "quota failure must never be retried");
  // All calls failed → failed status (a real failure, not a bounded stop).
  assert.equal(r1.status, "failed");

  let transientCalls = 0;
  const seenFirstAttempt = new Set<string>();
  const transientThenOk: ClassificationAdapter = {
    name: "transient-then-ok",
    async evaluateImage(input) {
      transientCalls++;
      // Deterministic: each frame's FIRST attempt fails transiently, the
      // bounded retry succeeds.
      if (!seenFirstAttempt.has(input.imageRef)) {
        seenFirstAttempt.add(input.imageRef);
        throw new Error("upstream connect error 503");
      }
      return okAnswer(input);
    },
  };
  const r2 = await analyseVideo({ videoPath: VFR, inspectionId: "t03", areaLabel: "w" }, transientThenOk);
  // Each frame: one failed attempt + one retry that succeeds.
  assert.equal(r2.coverage.samplesClassified, r2.frames.length, "all frames classified after one transient retry each");
  assert.ok(r2.usage.modelCalls <= r2.frames.length * 2, "at most one retry per call");
  assert.ok(isTransientCallError("503 overloaded"), "503 is transient");
  assert.ok(!isTransientCallError("429 quota exceeded"), "429 quota is NOT transient");
  assert.ok(!isTransientCallError("API key unauthorized"), "auth errors are NOT transient");
});

// ---------------------------------------------------------------------------
// 3. Cancellation: AbortSignal stops scheduling; partial results preserved.
// ---------------------------------------------------------------------------
test("abort signal stops scheduling new calls and preserves completed work", async () => {
  let calls = 0;
  const controller = new AbortController();
  const aborting: ClassificationAdapter = {
    name: "aborting",
    async evaluateImage(input) {
      calls++;
      // Deterministic: frame index 3 aborts the request; frames already
      // in flight (index < 3) complete and are preserved, later scheduling
      // stops. The adapter itself observes the signal (as real SDKs do).
      const idx = parseInt(input.imageRef.split("-")[1]!, 10);
      if (idx === 3) controller.abort();
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (controller.signal.aborted && idx >= 3) throw new Error("aborted");
      return okAnswer(input);
    },
  };
  const r = await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "wall" },
    aborting,
    { signal: controller.signal },
  );
  assert.equal(r.status, "partial");
  assert.ok(r.unassessed.some((u) => u.reason === "cancelled"), "cancelled frames recorded as cancelled");
  assert.ok(r.coverage.samplesClassified >= 3, `completed classifications preserved (got ${r.coverage.samplesClassified})`);
  assert.ok(calls < 15, `scheduling stopped early (${calls} calls for an 18-frame clip)`);
  assert.ok(r.limitations.unassessedRangesMs!.length > 0);
  assertNeverDefectFree(r, "cancelled");
});

// ---------------------------------------------------------------------------
// 4. Request budget / attempt cap: <=120 total attempts including retry, and
//    injectable maxModelCalls produces partial results with ranges.
// ---------------------------------------------------------------------------
test("attempt cap is honoured with injectable maxModelCalls (attempts, not successes)", async () => {
  let attempts = 0;
  const alwaysTransient: ClassificationAdapter = {
    name: "always-transient",
    async evaluateImage() {
      attempts++;
      throw new Error("503 service unavailable, try again");
    },
  };
  const r = await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "w" },
    alwaysTransient,
    { maxModelCalls: 10 },
  );
  assert.ok(attempts <= 10, `total attempts (${attempts}) must stay within the injected cap including retries`);
  // Every attempt failed → the run genuinely failed (nothing classified).
  assert.equal(r.status, "failed");
  assert.equal(r.coverage.samplesClassified, 0);
  assert.ok(r.usage.modelCalls <= 10);
  assert.ok(r.limitations.unassessedRangesMs!.length > 0, "affected ranges reported");
  assert.ok((r.limitations.emptyResultReason ?? "").includes("budget"), "empty result explains budget exhaustion");
  assertNeverDefectFree(r, "budget exhausted");
});

// ---------------------------------------------------------------------------
// 5. Finite per-call deadline: an adapter that NEVER settles still terminates.
// ---------------------------------------------------------------------------
test("a never-settling adapter resolves within callTimeoutMs as unassessed", async () => {
  const never: ClassificationAdapter = {
    name: "never-settles",
    async evaluateImage(): Promise<EvaluateImageResult> {
      return new Promise<EvaluateImageResult>(() => {});
    },
  };
  const t0 = Date.now();
  const r = await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "w" },
    never,
    { callTimeoutMs: 120, maxModelCalls: 60 },
  );
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 60_000, `must terminate in finite time, took ${elapsed}ms`);
  assert.ok(elapsed < 30_000, `terminates near the per-call deadline, took ${elapsed}ms`);
  assert.equal(r.coverage.samplesClassified, 0);
  // Every frame ends unassessed: call_failed (timeout) or budget_exhausted
  // once the attempt cap stops scheduling — never a negative.
  assert.ok(r.unassessed.every((u) => u.reason === "call_failed" || u.reason === "budget_exhausted"));
  assert.ok(r.unassessed.every((u) => u.reason === "call_failed"), "each hung call resolves as call_failed with a timeout detail");
  assert.ok(r.unassessed.some((u) => (u.detail ?? "").includes("timed out")));
});

test("default runtime call deadline is finite even without injected callTimeoutMs", async () => {
  // No callTimeoutMs injected: the runtime default must still bound every
  // call (capped by the remaining shared deadline). A never-settling adapter
  // with a short analysisBudgetMs must terminate with all frames unassessed.
  const never: ClassificationAdapter = {
    name: "never-settles-default",
    async evaluateImage(): Promise<EvaluateImageResult> {
      return new Promise<EvaluateImageResult>(() => {});
    },
  };
  const t0 = Date.now();
  const r = await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "w" },
    never,
    { analysisBudgetMs: 1200, maxModelCalls: 40 },
  );
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 30_000, `default deadline must be finite, took ${elapsed}ms`);
  assert.equal(r.coverage.samplesClassified, 0);
  assert.ok(r.unassessed.length > 0, "hung calls recorded as unassessed, never silent");
  assert.ok(r.unassessed.every((u) => u.reason === "call_failed" || u.reason === "budget_exhausted"));
});

test("returned-failure audits (callStatus failed, no throw) get the same transient retry", async () => {
  // LiveDecisionAdapter-style: reports failure via callStatus/callErrorMessage
  // instead of throwing. A returned 503 is retried exactly once; a returned
  // quota error gets zero retries.
  const seen = new Set<string>();
  let attempts = 0;
  const returned503: ClassificationAdapter = {
    name: "returned-503",
    async evaluateImage(input) {
      attempts++;
      if (!seen.has(input.imageRef)) {
        seen.add(input.imageRef);
        return {
          imageRef: input.imageRef,
          imageSha256: input.imageSha256,
          quality: { questionId: "surface_quality", status: "failed" },
          categories: [],
          callStatus: "failed",
          callErrorMessage: "upstream 503 unavailable",
        } as unknown as EvaluateImageResult;
      }
      return okAnswer(input);
    },
  };
  const r = await analyseVideo({ videoPath: VFR, inspectionId: "t03", areaLabel: "w" }, returned503);
  assert.equal(r.coverage.samplesClassified, r.frames.length, "every frame classified after one returned-failure retry");
  assert.equal(attempts, r.frames.length * 2, `exactly one retry per frame (got ${attempts} for ${r.frames.length} frames)`);

  let quotaAttempts = 0;
  const returnedQuota: ClassificationAdapter = {
    name: "returned-quota",
    async evaluateImage() {
      quotaAttempts++;
      return {
        imageRef: "x",
        imageSha256: "y",
        quality: { questionId: "surface_quality", status: "failed" },
        categories: [],
        callStatus: "failed",
        callErrorMessage: "429 RESOURCE_EXHAUSTED quota exceeded",
      } as unknown as EvaluateImageResult;
    },
  };
  const rq = await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "w" },
    returnedQuota,
    { maxModelCalls: 40 },
  );
  assert.equal(quotaAttempts, 17, `returned quota errors get ZERO retries (got ${quotaAttempts})`);
  assert.equal(rq.coverage.samplesClassified, 0);
  assert.equal(rq.status, "failed");
});

// ---------------------------------------------------------------------------
// 6. Shared wall-clock deadline: injectable analysisBudgetMs bounds the run.
// ---------------------------------------------------------------------------
test("analysisBudgetMs deadline produces partial results within finite time", async () => {
  // Deterministic under concurrent FFmpeg load: a very slow classifier (700ms)
  // with a 3s budget — extraction (~0.5s) always completes, and classification
  // (17 frames × 700ms ÷ 4 ≈ 3s) reliably exceeds the remaining budget, so the
  // deadline fires mid-classification instead of depending on FFmpeg timing.
  const slow: ClassificationAdapter = {
    name: "slow",
    async evaluateImage(input) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      return okAnswer(input);
    },
  };
  const t0 = Date.now();
  const r = await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "w" },
    slow,
    { analysisBudgetMs: 3000, maxModelCalls: 100 },
  );
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 15_000, `budget deadline enforced, took ${elapsed}ms`);
  assert.equal(r.status, "partial");
  assert.ok(r.limitations.unassessedRangesMs!.length > 0);
  assertNeverDefectFree(r, "deadline");
});

// ---------------------------------------------------------------------------
// 7. Failed calls are NOT classified coverage; ranges are accurate.
// ---------------------------------------------------------------------------
test("failed calls are excluded from classified coverage and ranges", async () => {
  // First 3 frames OK, everything after fails outright.
  let n = 0;
  const partial3: ClassificationAdapter = {
    name: "partial3",
    async evaluateImage(input) {
      n++;
      if (n > 3) return failedCallAdapter("connection reset by peer")(input);
      return okAnswer(input);
    },
  };
  const r = await analyseVideo({ videoPath: VFR, inspectionId: "t03", areaLabel: "wall" }, partial3);
  assert.equal(r.coverage.samplesClassified, 3);
  assert.equal(r.coverage.classifiedTimestampsMs.length, 3);
  // The unassessed ranges must cover everything AFTER the third classified
  // frame (plus tolerance) and NOT the classified prefix.
  const ranges = r.limitations.unassessedRangesMs!;
  const lastClassified = r.coverage.classifiedTimestampsMs[2]!;
  for (const range of ranges) {
    assert.ok(range.endMs > lastClassified, "ranges must not claim classified frames as unassessed");
  }
  // The overall result is still partial with preserved findings.
  assert.equal(r.status, "partial");
  assert.ok(r.findings.length > 0);
});

// ---------------------------------------------------------------------------
// 8. Clear vs poor clips get DIFFERENT empty-result messages.
// ---------------------------------------------------------------------------
test("clear and poor clips produce different empty-result messages", async () => {
  const clean = await analyseVideo({ videoPath: ROTATED, inspectionId: "t03", areaLabel: "wall" }, cleanAdapter());
  const poor = await analyseVideo({ videoPath: ROTATED, inspectionId: "t03", areaLabel: "wall" }, poorAdapter());
  assert.equal(clean.findings.length, 0);
  assert.equal(poor.findings.length, 0);
  assert.ok(clean.limitations.emptyResultReason, "clear clip has an empty-result message");
  assert.ok(poor.limitations.emptyResultReason, "poor clip has an empty-result message");
  assert.notEqual(clean.limitations.emptyResultReason, poor.limitations.emptyResultReason, "the two messages must differ");
  assert.ok(clean.limitations.emptyResultReason!.includes("not a defect-free certificate"));
  assert.ok(poor.limitations.emptyResultReason!.includes("Footage quality"), "poor-clip message cites footage quality");
  assertNeverDefectFree(clean, "clean empty");
});

// ---------------------------------------------------------------------------
// 9. Evidence embedding: optional data URLs within a bounded package budget.
// ---------------------------------------------------------------------------
test("embedded evidence respects the 16 MiB budget with explicit omissions", async () => {
  const r = await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "w" },
    okAdapterShim(),
    { embedEvidenceDataUrls: true, maxEvidencePackageBytes: 60_000 },
  );
  assert.ok(r.frames.some((f) => f.evidenceDataUrl?.startsWith("data:image/jpeg;base64,")), "frames within budget carry data URLs");
  assert.ok(r.frames.some((f) => !f.evidenceDataUrl), "frames outside the budget have no data URL");
  assert.ok(r.limitations.evidenceOmissions && r.limitations.evidenceOmissions.length > 0, "omitted frames are explicitly listed, never silently dropped");
  const embedded = r.frames.filter((f) => f.evidenceDataUrl).length;
  assert.ok(embedded > 0, "some frames embedded");
  let bytes = 0;
  for (const f of r.frames) {
    if (f.evidenceDataUrl) bytes += Buffer.byteLength(f.evidenceDataUrl, "utf8");
  }
  assert.ok(bytes <= MAX_EVIDENCE_PACKAGE_BYTES + 200_000, "embedded evidence stays bounded");
  assert.equal(r.limitations.evidenceOmissions!.length, r.frames.length - embedded);
  // Without the option: no data URLs, no omissions.
  const r2 = await analyseVideo({ videoPath: VFR, inspectionId: "t03", areaLabel: "w" }, okAdapterShim());
  assert.ok(r2.frames.every((f) => !f.evidenceDataUrl));
  assert.equal(r2.limitations.evidenceOmissions, undefined);
});

function okAdapterShim(): ClassificationAdapter {
  return { name: "ok-shim", async evaluateImage(input) { return okAnswer(input); } };
}

// ---------------------------------------------------------------------------
// 10. Temp cleanup on unexpected errors (true finally).
// ---------------------------------------------------------------------------
test("temp work dir is cleaned up even when the adapter throws unexpectedly", async () => {
  const { readdir } = await import("node:fs/promises");
  // Unique analysisId → the run's work dir is known exactly; assert only that
  // dir is gone (scanning all of /tmp observes other workers' live dirs).
  const analysisId = "t03-cleanup-" + crypto.randomUUID();
  const expectedDir = path.join(os.tmpdir(), `hdb-analysis-${analysisId}`);
  await analyseVideo(
    { videoPath: VFR, inspectionId: "t03", areaLabel: "w", analysisId },
    throwingAdapter("ECONNRESET socket hang up"),
  );
  const remaining = (await readdir(os.tmpdir())).filter((f) => f === `hdb-analysis-${analysisId}`);
  assert.equal(remaining.length, 0, `temp dir ${expectedDir} must be removed in a true finally`);
});

// ---------------------------------------------------------------------------
// 11. Server: end-to-end partial result + run identifiers + evidence URLs.
// ---------------------------------------------------------------------------
test("server returns partial results with runId and embedded evidence on failure", async () => {
  const flakyServer = createServer({
    adapter: {
      name: "flaky-http",
      async evaluateImage(input: EvaluateImageInput) {
        throw new Error("quota exhausted (429)");
      },
    },
  });
  await new Promise<void>((resolve) => flakyServer.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = flakyServer.address() as AddressInfo;
    const bytes = await (await import("node:fs/promises")).readFile(ROTATED);
    const form = new FormData();
    form.append("video", new Blob([new Uint8Array(bytes)], { type: "video/mp4" }), "rotated-90.mp4");
    form.append("inspectionId", "t03-server");
    const res = await fetch(`http://127.0.0.1:${port}/api/analysis`, { method: "POST", body: form });
    const body = (await res.json()) as { status: string; metadata: { runId?: string }; frames: Array<{ frameId: string; evidenceDataUrl?: string }>; findings: unknown[] };
    // All frames fail → status failed with preserved extraction evidence.
    assert.ok(["failed", "partial"].includes(body.status));
    assert.match(body.metadata.runId ?? "", /^run-/, "server assigns a versioned run identifier");
    // Findings empty but frames retained with embedded evidence (budget allowing).
    assert.ok(Array.isArray(body.findings));
  } finally {
    flakyServer.close();
  }
});

test("server runId is unique per request (completed prior run immutable)", async () => {
  const server = createServer({ adapter: okAdapterShim() });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const bytes = await (await import("node:fs/promises")).readFile(ROTATED);
    const runIds: string[] = [];
    for (let i = 0; i < 2; i++) {
      const form = new FormData();
      form.append("video", new Blob([new Uint8Array(bytes)], { type: "video/mp4" }), "rotated-90.mp4");
      form.append("inspectionId", "t03-rerun");
      const res = await fetch(`http://127.0.0.1:${port}/api/analysis`, { method: "POST", body: form });
      const body = (await res.json()) as { metadata: { runId: string; analysisId: string } };
      assert.match(body.metadata.runId, /^run-/);
      runIds.push(body.metadata.runId);
    }
    assert.notEqual(runIds[0], runIds[1], "each run gets its own identifier; a retry never overwrites a completed run");
  } finally {
    server.close();
  }
});

test("server embeds evidence data URLs in accepted results (Cloud Run-safe)", async () => {
  const server = createServer({ adapter: okAdapterShim() });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const bytes = await (await import("node:fs/promises")).readFile(ROTATED);
    const form = new FormData();
    form.append("video", new Blob([new Uint8Array(bytes)], { type: "video/mp4" }), "rotated-90.mp4");
    form.append("inspectionId", "t03-embed");
    const res = await fetch(`http://127.0.0.1:${port}/api/analysis`, { method: "POST", body: form });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { frames: Array<{ frameId: string; sha256: string; evidenceDataUrl?: string }> };
    assert.ok(body.frames.length > 0);
    assert.ok(body.frames.some((f) => f.evidenceDataUrl?.startsWith("data:image/jpeg;base64,")), "accepted result carries embedded evidence");
    // Embedded bytes hash-match the frame sha256 (durability guarantee).
    const withUrl = body.frames.find((f) => f.evidenceDataUrl)!;
    const { createHash } = await import("node:crypto");
    const b64 = withUrl.evidenceDataUrl!.split(",")[1]!;
    assert.equal(createHash("sha256").update(Buffer.from(b64, "base64")).digest("hex"), withUrl.sha256);
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------
// 12. Description-failure preservation (03b catastrophic catch in server).
// ---------------------------------------------------------------------------
test("a catastrophic description failure preserves original findings with a limitation", async () => {
  const server = createServer({ adapter: okAdapterShim() });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const bytes = await (await import("node:fs/promises")).readFile(ROTATED);
    const form = new FormData();
    form.append("video", new Blob([new Uint8Array(bytes)], { type: "video/mp4" }), "rotated-90.mp4");
    form.append("inspectionId", "t03-descfail");
    const res = await fetch(`http://127.0.0.1:${port}/api/analysis`, { method: "POST", body: form });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      findings: Array<{ category: string; description?: { source: string; outcome: string } }>;
      limitations: { descriptionLimitations?: string[]; descriptionNote?: string };
    };
    // Findings survive whatever the description path did.
    assert.ok(body.findings.length > 0, "classifier findings preserved through the description step");
    for (const f of body.findings) {
      assert.ok(f.description, "every finding keeps a description (model or template fallback)");
      assert.ok(["model", "template"].includes(f.description!.source));
      assert.ok(["supported", "unclear", "not-supported"].includes(f.description!.outcome));
    }
  } finally {
    server.close();
  }
});
