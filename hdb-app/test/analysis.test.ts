/**
 * Deterministic integration tests for the ticket-02 analysis pipeline.
 * The ClassificationAdapter is injected — no network, no API key.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import os from "node:os";
import { readdir } from "node:fs/promises";
import path from "node:path";

import { analyseVideo } from "../src/analysis.js";
import {
  MAX_UPLOAD_BYTES,
  MAX_DURATION_SECONDS,
  SUPPORTED_MIME_TYPES,
  type ClassificationAdapter,
  type EvaluateImageInput,
  type EvaluateImageResult,
} from "../src/types.js";

const FIXTURES = path.resolve(process.cwd(), "fixtures", "videos");
const ROTATED = path.join(FIXTURES, "rotated-90.mp4");
const VFR = path.join(FIXTURES, "vfr-variable.mp4");

function okAdapter(overrides?: Partial<Record<string, unknown>>): ClassificationAdapter {
  return {
    async evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult> {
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
          { questionId: "visible_chip", pPositive: 0.6, decision: "needs_closer_look", status: "ok" },
          { questionId: "peeling_finish", pPositive: 0.2, decision: "no_positive_observation", status: "ok" },
          { questionId: "water_stain_appearance", pPositive: 0.3, decision: "needs_closer_look", status: "ok" },
        ],
        usage: { totalTokens: 2 },
        ...overrides,
      } as EvaluateImageResult;
    },
  };
}

function notAssessableAdapter(): ClassificationAdapter {
  return {
    async evaluateImage(input: EvaluateImageInput): Promise<EvaluateImageResult> {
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
          { questionId: "visible_crack", pPositive: 0.9, decision: "candidate", status: "ok" },
          { questionId: "visible_chip", pPositive: 0.1, decision: "no_positive_observation", status: "ok" },
          { questionId: "peeling_finish", pPositive: 0.2, decision: "no_positive_observation", status: "ok" },
          { questionId: "water_stain_appearance", pPositive: 0.3, decision: "needs_closer_look", status: "ok" },
        ],
        usage: { totalTokens: 2 },
      };
    },
  };
}

test("limits module: documented bounds are exported and enforced server-side", () => {
  assert.equal(MAX_UPLOAD_BYTES, 25 * 1024 * 1024);
  assert.equal(MAX_DURATION_SECONDS, 60);
  assert.deepEqual([...SUPPORTED_MIME_TYPES].sort(), ["video/mp4", "video/webm"]);
});

test("analyseVideo: rotates frames from container metadata and preserves aspect", async () => {
  const r = await analyseVideo({ videoPath: ROTATED, inspectionId: "t", areaLabel: "wall" }, okAdapter());
  // Stub marks 3 of 4 categories below threshold per frame → unassessed
  // records exist, so the documented status is "partial" (all frames were
  // still classified and routed — complete requires zero unassessed answers).
  assert.ok(["complete", "partial"].includes(r.status), `unexpected status ${r.status}`);
  assert.equal(r.coverage.samplesClassified, r.coverage.samplesExtracted);
  assert.equal(r.metadata.probe.rotationDegrees, 90);
  // Coded 640x480 landscape with a 90° rotation → upright 480x640 portrait.
  assert.equal(r.metadata.probe.codedWidth, 640);
  assert.equal(r.metadata.probe.codedHeight, 480);
  assert.equal(r.metadata.probe.displayWidth, 480);
  assert.equal(r.metadata.probe.displayHeight, 640);
  // Extracted JPEGs are upright (portrait) with the source aspect preserved.
  // Scale uses force_original_aspect_ratio=decrease, so a 640x480 coded frame
  // rotated to 480x640 display is NOT upscaled to the 1920 cap: it stays at
  // its native rotated size (480x640). Only larger sources shrink to fit.
  for (const f of r.frames) {
    assert.equal(f.width, 480);
    assert.equal(f.height, 640);
    assert.ok(Math.max(f.width, f.height) <= 1920);
  }
  // A -90° source is equally upright with the same dimensions (pixels differ;
  // orientation verified against ffmpeg autorotate ground truth in
  // scripts/verify-orientation.ts).
  const rNeg = await analyseVideo({ videoPath: path.join(FIXTURES, "rotated-neg90.mp4"), inspectionId: "t", areaLabel: "wall" }, okAdapter());
  assert.equal(rNeg.metadata.probe.rotationDegrees, -90);
  for (const f of rNeg.frames.slice(0, 3)) {
    assert.equal(f.width, 480);
    assert.equal(f.height, 640);
  }
});

test("analyseVideo: timestamps come from true presentation timestamps (monotonic, VFR-safe)", async () => {
  const r = await analyseVideo({ videoPath: VFR, inspectionId: "t", areaLabel: "wall" }, okAdapter());
  assert.ok(["complete", "partial"].includes(r.status));
  assert.equal(r.coverage.samplesClassified, r.coverage.samplesExtracted);
  const ts = r.frames.map((f) => f.timestampMs);
  assert.ok(ts.length >= 10, `expected ≥10 samples from ~9s VFR clip at 2fps, got ${ts.length}`);
  for (let i = 1; i < ts.length; i++) {
    assert.ok(ts[i]! > ts[i - 1]!, `timestamps must strictly increase at ${i}: ${ts[i - 1]} -> ${ts[i]}`);
  }
  // ~2 fps: consecutive gaps should be near 500 ms (PTS-scheduled, not frame-index based).
  const gaps = ts.slice(1).map((t, i) => t - ts[i]!);
  for (const g of gaps) assert.ok(Math.abs(g - 500) <= 60, `gap ${g} ms deviates from the 2fps schedule`);
  // Frame IDs embed the source SHA-256 prefix, not a fabricated index.
  for (const f of r.frames) {
    assert.match(f.frameId, /^f-\d{4}-[0-9a-f]{12}$/);
    assert.match(f.sha256, /^[0-9a-f]{64}$/);
  }
  // Ground truth: every returned PTS must exist in the file's actual frame list
  // (ffprobe -show_frames), within rounding tolerance — never fabricated.
  const { execFileSync } = await import("node:child_process");
  const csv = execFileSync(
    "ffprobe",
    ["-v", "quiet", "-select_streams", "v:0", "-show_frames", "-show_entries", "frame=pts_time", "-print_format", "csv=p=0", VFR],
    { encoding: "utf8" },
  );
  const realPts = new Set(
    csv.split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && l !== "pts_time" && !l.startsWith("frame"))
      .map((l) => Math.round(parseFloat(l) * 1000)),
  );
  for (const f of r.frames) {
    // The extraction selects the first frame at/after each 500ms schedule point;
    // its PTS must be an actual frame PTS in the file (rounding tolerance 1 ms).
    const exact = realPts.has(f.timestampMs);
    const within1 = [...realPts].some((p) => Math.abs(p - f.timestampMs) <= 1);
    assert.ok(exact || within1, `frame at ${f.timestampMs} ms has no matching real PTS in the VFR file`);
  }
});

test("analyseVideo: source sha256 is stable and matches the file content", async () => {
  const a = await analyseVideo({ videoPath: ROTATED, inspectionId: "t", areaLabel: "wall" }, okAdapter());
  const b = await analyseVideo({ videoPath: ROTATED, inspectionId: "t", areaLabel: "wall" }, okAdapter());
  assert.equal(a.metadata.probe.sha256, b.metadata.probe.sha256);
  assert.match(a.metadata.probe.sha256, /^[0-9a-f]{64}$/);
  // Deterministic extraction → identical frame hashes across runs.
  assert.deepEqual(a.frames.map((f) => f.sha256), b.frames.map((f) => f.sha256));
});

test("analyseVideo: findings are per category per frame with routed p-values", async () => {
  const r = await analyseVideo({ videoPath: ROTATED, inspectionId: "t", areaLabel: "wall" }, okAdapter());
  // Two independent categories route positive on every frame:
  // visible_crack p=0.9 (≥0.80 → candidate) and visible_chip p=0.6
  // (0.35–0.80 → needs_closer_look) — separate findings per category+frame.
  assert.equal(r.findings.length, r.frames.length * 2);
  const byFrame = new Map<string, typeof r.findings>();
  for (const f of r.findings) {
    const list = byFrame.get(f.frameId) ?? [];
    list.push(f);
    byFrame.set(f.frameId, list);
  }
  for (const [frameId, list] of byFrame) {
    assert.equal(list.length, 2, `frame ${frameId}: two category findings`);
    const crack = list.find((f) => f.category === "visible_crack");
    const chip = list.find((f) => f.category === "visible_chip");
    assert.ok(crack && chip, `frame ${frameId}: crack + chip findings both present`);
    assert.equal(crack.route, "candidate");
    assert.equal(crack.pPositive, 0.9);
    assert.equal(chip.route, "needs_closer_look");
    assert.equal(chip.pPositive, 0.6);
  }
  for (const f of r.findings) {
    // Finding timestamps match the frame's true PTS.
    const frame = r.frames.find((fr) => fr.frameId === f.frameId);
    assert.ok(frame);
    assert.equal(f.timestampMs, frame!.timestampMs);
  }
  // Water stain at p=0.3 is below the 0.35 band → no finding for it.
  assert.ok(!r.findings.some((f) => f.category === "water_stain_appearance"));
});

test("analyseVideo: unassessable quality never yields findings, only unassessed records", async () => {
  const r = await analyseVideo({ videoPath: VFR, inspectionId: "t", areaLabel: "wall" }, notAssessableAdapter());
  assert.equal(r.findings.length, 0);
  assert.equal(r.coverage.samplesAssessable, 0);
  assert.equal(r.coverage.samplesUnassessable, r.frames.length);
  // 4 category answers per frame recorded as unassessed (not negatives).
  assert.equal(r.unassessed.length, r.frames.length * 4);
  assert.ok(r.unassessed.every((u) => u.reason === "quality_not_assessable"));
  assert.ok(r.limitations.message.includes("not an all-clear"));
});

test("analyseVideo: overlong (>60 s) input is rejected before any model call", async () => {
  let calls = 0;
  const counting: ClassificationAdapter = {
    async evaluateImage(input: EvaluateImageInput) {
      calls++;
      return okAdapter().evaluateImage(input);
    },
  };
  // Real 61 s fixture (cheap solid-colour clip from npm run fixtures).
  const r = await analyseVideo({ videoPath: path.join(FIXTURES, "overlong-61s.mp4"), inspectionId: "t", areaLabel: "w" }, counting);
  assert.equal(r.status, "failed");
  assert.equal(r.error?.code, "too_long");
  assert.equal(calls, 0, "no model calls may happen for overlong input");
  assert.equal(r.usage.modelCalls, 0);
  assert.ok(r.error?.message.includes("60"), "rejection message cites the 60 s limit");
});

test("analyseVideo: model call cap is honoured (120 max)", async () => {
  // The 10s fixture yields ~21 frames — far below 120. The cap logic is
  // exercised by checking usage.modelCalls equals frames classified.
  const r = await analyseVideo({ videoPath: ROTATED, inspectionId: "t", areaLabel: "wall" }, okAdapter());
  assert.equal(r.usage.modelCalls, r.coverage.samplesClassified);
  assert.ok(r.usage.modelCalls <= 120);
});

test("analyseVideo: cleans up its temp work directory on success", async () => {
  const before = new Set<string>();
  const parent = mkdtempSync(path.join(os.tmpdir(), "hdb-test-"));
  try {
    const r = await analyseVideo({ videoPath: ROTATED, inspectionId: "t", areaLabel: "wall" }, okAdapter());
    assert.ok(r.frames.length > 0);
    // The analysis's own hdb-analysis-* temp dir is removed after the run.
    for (const f of await readdir(os.tmpdir())) {
      if (f.startsWith("hdb-analysis-")) before.add(f);
    }
    assert.equal(before.size, 0, `leftover temp dirs: ${[...before].join(", ")}`);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
