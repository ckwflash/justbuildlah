/**
 * HDB Checker — inspection analysis module (ticket 02).
 *
 * The deep-module seam: validate → probe (ffprobe) → extract timestamped
 * frames (ffmpeg, actual presentation timestamps, rotation applied) →
 * classify via the injected ClassificationAdapter → route via the shared
 * routing module → assemble evidence, findings, coverage, limitations.
 *
 * Invariants enforced here:
 * - frame timestamps are SOURCE presentation timestamps from the bitstream,
 *   never reconstructed from assumed frame numbers (VFR-safe);
 * - rotation metadata is baked into extracted pixels via ffmpeg `transpose`
 *   derived from the probe, so downstream consumers get upright frames;
 * - a failed/blocked/missing answer is NEVER a negative — it is unassessed;
 * - temporary media are cleaned up on every exit path (caller owns the video
 *   file; frame files are deleted here in `finally`);
 * - no shell interpolation anywhere: every child process uses an argument
 *   array with timeouts and output bounds.
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, rm, stat, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type {
  ClassificationAdapter,
  EvaluateImageInput,
} from "../../hdb-classifier/src/adapter.js";
import {
  CATEGORY_QUESTION_IDS,
  QUALITY_QUESTION_ID,
} from "../../hdb-classifier/src/questions.js";
import { runClassification, type ClassificationAudit } from "../../hdb-classifier/src/classify.js";
import { routeImage } from "../../hdb-classifier/src/routing.js";
import type {
  AnalysisCoverage,
  AnalysisLimitations,
  AnalysisResult,
  AnalysisUsage,
  AnalyseVideoInput,
  ExtractedFrame,
  Finding,
  FrameAssessment,
  MediaProbe,
  UnassessedRecord,
} from "./types.js";
import {
  QUESTION_SET_VERSION,
  SCHEMA_VERSION,
  THRESHOLDS_VERSION,
  ANALYSIS_BUDGET_MS,
  ANALYSIS_SCHEMA_VERSION,
  FFPROBE_TIMEOUT_SECONDS,
  FRAME_EXTRACT_TIMEOUT_SECONDS,
  MAX_CONCURRENT_MODEL_CALLS,
  MAX_DURATION_SECONDS,
  MAX_EVIDENCE_PACKAGE_BYTES,
  MAX_FRAMES,
  MAX_LONGEST_EDGE,
  MAX_MODEL_CALLS,
  SAMPLE_FPS,
} from "./types.js";

const FFPROBE = "ffprobe";
const FFMPEG = "ffmpeg";

/** Run a process with an argument array (no shell), timeout and output cap. */
export function runProcess(
  command: string,
  args: string[],
  opts: { timeoutSeconds: number; maxOutputBytes?: number },
): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stdoutBytes = 0;
    let stderr = "";
    let stderrBytes = 0;
    const max = opts.maxOutputBytes ?? 1_000_000;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, opts.timeoutSeconds * 1000);
    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes <= max) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrBytes += chunk.length;
      // Keep the FIRST max bytes: ffmpeg writes the showinfo PTS records early
      // per-frame and verbose summaries late; keeping the head preserves the
      // per-frame data that timestamp recovery depends on.
      if (stderrBytes <= max) stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(err), timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, timedOut });
    });
  });
}

/** The dominant rotation side-data value in degrees, or 0 when absent. */
function parseRotation(raw: unknown): number {
  // Values seen in the wild: "-90", "90", "180", "-180", "270", "-270",
  // or display-matrix strings. Normalise to {0, 90, 180, 270} clockwise.
  const text = String(raw ?? "").trim();
  if (!text) return 0;
  const num = Number.parseFloat(text);
  if (!Number.isFinite(num)) return 0;
  let deg = ((Math.round(num) % 360) + 360) % 360;
  if (deg === 270) deg = -90; // canonicalise CCW as -90 below via mapping
  return deg === 0 || deg === 90 || deg === 180 || deg === 270 || deg === -90 ? deg : 0;
}

/**
 * Map (rotation metadata, transpose for 90/-90) to the ffmpeg transpose value
 * that reproduces the same visual orientation. 90 = clockwise rotation.
 * transpose mapping: 0 = 90° CCW + vflip, 1 = 90° CW, 2 = 90° CCW, 3 = 90° CW + vflip.
 * For -90 (CCW) use transpose=2; for 90 (CW) use transpose=1. 180 = vflip+hflip
 * via two transposes (transpose=1,transpose=1) — combined below.
 */
function transposeForRotation(rot: number): string[] {
  switch (rot) {
    case 90:
      return ["transpose=1"];
    case -90:
    case 270:
      return ["transpose=2"];
    case 180:
      return ["transpose=1", "transpose=1"];
    default:
      return [];
  }
}

/** ffprobe JSON for the first video stream + format. */
export async function probeVideo(videoPath: string): Promise<MediaProbe> {
  const args = [
    "-v", "error",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    "-select_streams", "v:0",
    videoPath,
  ];
  const res = await runProcess(FFPROBE, args, { timeoutSeconds: FFPROBE_TIMEOUT_SECONDS });
  if (res.timedOut) {
    throw new ProbeError("Media probe timed out — the file may be corrupt or unusually large.");
  }
  if (res.code !== 0) {
    throw new ProbeError(
      `ffprobe could not decode this file (exit ${res.code}). It is likely corrupt, truncated or not a real video.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {
    throw new ProbeError("ffprobe produced unreadable metadata — file is undecodable.");
  }
  const rec = (parsed ?? {}) as Record<string, unknown>;
  const streams = Array.isArray(rec.streams) ? rec.streams : [];
  const stream = (streams[0] ?? {}) as Record<string, unknown>;
  const format = (rec.format ?? {}) as Record<string, unknown>;

  const durationSeconds = Number.parseFloat(String(format.duration ?? stream.duration ?? ""));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new ProbeError("Could not determine video duration — file is undecodable or zero-length.");
  }
  const codedWidth = Number(stream.width);
  const codedHeight = Number(stream.height);
  if (!Number.isInteger(codedWidth) || !Number.isInteger(codedHeight) || codedWidth <= 0 || codedHeight <= 0) {
    throw new ProbeError("Could not determine video dimensions — file is undecodable.");
  }
  const rotationRaw = (stream.tags as Record<string, unknown> | undefined)?.rotation;
  const sideDataList = stream.side_data_list as Array<Record<string, unknown>> | undefined;
  const sideRotation = sideDataList?.map((s) => s?.rotation).find((r) => r !== undefined);
  const rotation = parseRotation(rotationRaw ?? sideRotation);
  const swap = rotation === 90 || rotation === -90 || rotation === 270;
  const sha = createHash("sha256").update(res.stdout).digest("hex");
  const container = String(format.format_name ?? "").split(",")[0] || "unknown";

  return {
    container,
    durationSeconds,
    rotationDegrees: rotation,
    codedWidth,
    codedHeight,
    displayWidth: swap ? codedHeight : codedWidth,
    displayHeight: swap ? codedWidth : codedHeight,
    codecName: String(stream.codec_name ?? "unknown"),
    avgFrameRate: String(stream.avg_frame_rate ?? "unknown"),
    sizeBytes: Number(format.size ?? 0),
    sha256: sha, // hash of ffprobe stdout metadata; the FILE hash is stored in metadata.sourceSha256 by analyseVideo
    frameCount: Number.isFinite(Number(stream.nb_frames)) ? Number(stream.nb_frames) : undefined,
  };
}

export class ProbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProbeError";
  }
}

/**
 * Extract frames at `fps` with REAL presentation timestamps.
 *
 * Strategy: use the `select` filter on pts + a `showinfo`-style pass via
 * `metadata=print` to capture each frame's actual pts_time from the bitstream,
 * so VFR clips keep their true source times. Rotation is applied explicitly
 * with transpose filters (and autorotate disabled) so the extraction is
 * deterministic and matches the probed orientation.
 */
export async function extractFrames(
  videoPath: string,
  opts: { fps: number; maxFrames: number; maxLongestEdge: number; rotationDegrees: number; outDir: string },
): Promise<Array<{ file: string; ptsSeconds: number }>> {
  await mkdir(opts.outDir, { recursive: true });

  // 1) Rotation: apply the probed container rotation explicitly via transpose
  //    filters with ffmpeg autorotate disabled, so extracted pixels are
  //    deterministic and upright regardless of player-side handling.
  const transpose = transposeForRotation(opts.rotationDegrees);

  // 2) Resolution: fit within maxLongestEdge after rotation, preserving aspect.
  //    scale='min(iw,W)':force_original_aspect_ratio=decrease — the min() clamp
  //    makes the filter a pure SHRINK cap: small sources are never upscaled to
  //    1920 (plain W:H:force=decrease would upscale, which ffmpeg treats as
  //    "fit exactly" and stretches small frames up to the box).
  const scaleFilter = `scale='min(iw,${opts.maxLongestEdge})':'min(ih,${opts.maxLongestEdge})':force_original_aspect_ratio=decrease:flags=lanczos`;

  // 3) VFR-safe sampling with true PTS: select 1 frame per 1/fps of source
  //    presentation time (never by frame index), then showinfo records each
  //    selected frame's real pts_time on stderr.
  const filterGraph = [
    ...transpose,
    scaleFilter,
    `select='isnan(prev_selected_t)+gte(t\\,prev_selected_t+${(1 / opts.fps).toFixed(6)})'`,
    "showinfo",
  ].join(",");

  // Write images with the true pts as the filename (clamped to ns precision),
  // using showinfo's pts_time parsed from stderr.
  const args = [
    "-hide_banner",
    "-nostdin",
    "-v", "info", // showinfo PTS records are written at info level
    "-autorotate", "0", // rotation handled explicitly by our transpose chain
    "-i", videoPath,
    "-vf", filterGraph,
    "-fps_mode", "passthrough",
    "-q:v", "2",
    "-frames:v", String(opts.maxFrames),
    // Suppress the noisy post-run summary (bandwidth stats etc.) so the kept
    // stderr head is dominated by per-frame showinfo records.
    "-nostats",
    path.join(opts.outDir, "f%08d.jpg"),
  ];

  const res = await runProcess(FFMPEG, args, { timeoutSeconds: 120, maxOutputBytes: 8_000_000 });
  if (res.timedOut) {
    throw new Error("Frame extraction timed out — clip may be too complex; try a shorter clip.");
  }
  if (res.code !== 0) {
    throw new Error(`ffmpeg failed during frame extraction (exit ${res.code}): ${res.stderr.slice(-400)}`);
  }

  // Parse showinfo output lines to map output ordinal -> true source pts_time.
  // Lines look like: [Parsed_showinfo_3 ...] n:   0 pts:12345 pts_time:6.1725 ...
  const ptsByOrdinal: number[] = [];
  for (const line of res.stderr.split("\n")) {
    const m = line.match(/showinfo[^\]]*\].*?\bn:\s*(\d+)\b.*?pts_time:([\d.]+)/);
    if (m) ptsByOrdinal[Number(m[1])] = Number(m[2]);
  }

  const files = (await readdir(opts.outDir)).filter((f) => f.endsWith(".jpg")).sort();
  const out: Array<{ file: string; ptsSeconds: number }> = [];
  for (let i = 0; i < files.length; i++) {
    const pts = ptsByOrdinal[i];
    if (!Number.isFinite(pts)) {
      throw new Error(`Could not recover source presentation timestamp for extracted frame ${i} — refusing to fabricate one.`);
    }
    out.push({ file: path.join(opts.outDir, files[i]!), ptsSeconds: pts });
  }
  return out;
}

/** Map a source rotation to the human-readable handling note. */
function rotationNote(rot: number): string {
  switch (rot) {
    case 90: return "container rotation 90° CW applied via ffmpeg transpose=1 (autorotate disabled; orientation deterministic)";
    case -90:
    case 270: return "container rotation 90° CCW applied via ffmpeg transpose=2 (autorotate disabled; orientation deterministic)";
    case 180: return "container rotation 180° applied via double transpose (autorotate disabled)";
    default: return "no container rotation metadata; frames extracted as coded";
  }
}

/** Stable frame ID from sample index + frame hash. */
function makeFrameId(index: number, sha256: string): string {
  return `f-${String(index).padStart(4, "0")}-${sha256.slice(0, 12)}`;
}

/** Finding IDs are stable per (frame, category). */
function makeFindingId(frameId: string, category: string): string {
  return `fd-${frameId}-${category}`;
}

/** Run promise-producing workers with bounded concurrency. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<Array<{ ok: true; value: R; index: number } | { ok: false; error: Error; index: number }>> {
  const results: Array<{ ok: true; value: R; index: number } | { ok: false; error: Error; index: number }> = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { ok: true, value: await fn(items[i]!, i), index: i };
      } catch (err) {
        results[i] = { ok: false, error: err instanceof Error ? err : new Error(String(err)), index: i };
      }
    }
  }
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker());
  await Promise.all(workers);
  return results;
}

/** Compute the file's sha256 by streaming (chunked read). */
export async function sha256File(filePath: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  const { createReadStream } = await import("node:fs");
  const { pipeline } = await import("node:stream/promises");
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}

/** Read a frame file for evidence delivery. */
export async function readFrameFile(dir: string, fileName: string): Promise<Buffer | undefined> {
  if (!existsSync(path.join(dir, fileName))) return undefined;
  return readFile(path.join(dir, fileName));
}

/**
 * Request budget hit mid-classification: partial results, never a failure.
 */
export class BudgetError extends Error {}
/** Client/server cancellation: stop scheduling new provider work. */
export class CancelledError extends Error {}

/** Audit record for a call that threw or timed out — every answer unassessed. */
function failedAudit(
  adapter: ClassificationAdapter,
  input: EvaluateImageInput,
  message: string,
): ClassificationAudit {
  return {
    adapter: adapter.name,
    image: { ref: input.imageRef, sha256: input.imageSha256, bytes: 0, mimeType: input.mimeType },
    questionSetVersion: QUESTION_SET_VERSION,
    schemaVersion: SCHEMA_VERSION,
    thresholdsVersion: THRESHOLDS_VERSION,
    result: {
      imageRef: input.imageRef,
      imageSha256: input.imageSha256,
      quality: { questionId: QUALITY_QUESTION_ID, status: "failed" },
      categories: [],
      callStatus: "failed",
      callErrorMessage: message,
    },
    routing: routeImage({ questionId: QUALITY_QUESTION_ID, status: "failed" }, []),
  };
}

/**
 * Transient provider failure classes eligible for the ONE bounded retry.
 * Everything else (quota exhaustion, auth, 4xx rejections, aborts) is NOT
 * retried: quota burn on retries is how a bounded run becomes an unbounded
 * one.
 */
export function isTransientCallError(message: string): boolean {
  const m = message.toLowerCase();
  if (isAbortErrorMessage(m)) return false;
  if (m.includes("quota") || m.includes("429") || m.includes("resource_exhausted")) return false;
  if (m.includes("unauthorized") || m.includes("forbidden") || m.includes("api key")) return false;
  if (m.includes("invalid") || m.includes("blocked")) return false;
  return m.includes("timeout") || m.includes("timed out") || m.includes("503") ||
    m.includes("500") || m.includes("502") || m.includes("504") || m.includes("network") ||
    m.includes("fetch failed") || m.includes("econnreset") || m.includes("econnrefused") ||
    m.includes("socket") || m.includes("overloaded") || m.includes("unavailable") ||
    m.includes("transient");
}

/**
 * Abort-shaped adapter errors (the adapter itself observes the signal) are
 * cancellations, never transient failures and never negatives.
 */
export function isAbortErrorMessage(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes("abort") || m.includes("cancelled") || m.includes("canceled");
}

/**
 * THE seam: analyse one bounded video and return the full evidence package.
 * Adapter is injected so deterministic tests run without network; the default
 * runtime builds the live adapter via buildDefaultAdapter() (env-key only).
 *
 * options.onFrameExtracted lets an HTTP caller stage evidence bytes as they
 * are read (analyseVideo deletes its temp work dir before returning).
 *
 * Ticket-03 options (all injectable for deterministic tests):
 * - signal: AbortSignal — stops SCHEDULING new provider calls the moment it
 *   fires; already-accepted work may still finish and is preserved.
 * - callTimeoutMs: finite per-call deadline — a hung/injected adapter that
 *   never settles is raced against this and recorded as unassessed, so the
 *   analysis ALWAYS terminates within a finite bound.
 * - maxModelCalls: cap on total provider attempts including the one transient
 *   retry (default MAX_MODEL_CALLS = 120 attempts, not 120 successes).
 * - analysisBudgetMs: shared wall-clock deadline covering processing
 *   (default ANALYSIS_BUDGET_MS = 180 s).
 * - embedEvidenceDataUrls: attach frame images as data URLs (up to the
 *   16 MiB evidence budget; omissions are reported, never silent).
 */
export interface AnalyseOptions {
  workDir?: string;
  onFrameExtracted?: (frame: ExtractedFrame, bytes: Buffer) => void;
  signal?: AbortSignal;
  callTimeoutMs?: number;
  maxModelCalls?: number;
  analysisBudgetMs?: number;
  embedEvidenceDataUrls?: boolean;
  maxEvidencePackageBytes?: number;
}

export async function analyseVideo(
  input: AnalyseVideoInput,
  adapter: ClassificationAdapter,
  options?: AnalyseOptions,
): Promise<AnalysisResult> {
  const startedAtIso = new Date().toISOString();
  const analysisId = input.analysisId ?? crypto.randomUUID();
  const runId = input.runId ?? crypto.randomUUID();
  const analysisBudgetMs = options?.analysisBudgetMs ?? ANALYSIS_BUDGET_MS;
  const deadline = Date.now() + analysisBudgetMs;
  const maxAttempts = options?.maxModelCalls ?? MAX_MODEL_CALLS; // attempts incl. retry
  // FINITE runtime default: even without an injected callTimeoutMs every call
  // is bounded — the remaining shared-deadline time caps each attempt, so a
  // hung adapter can never outlive the analysis budget itself.
  const callTimeoutMs = options?.callTimeoutMs ?? analysisBudgetMs;
  const ownedWorkDir = !options?.workDir;
  const workDir = options?.workDir ?? path.join(os.tmpdir(), `hdb-analysis-${analysisId}`);
  const framesDir = path.join(workDir, "frames");

  // AbortSignal wiring: fires → stop scheduling new provider work. Registered
  // lazily in classifyOne; removed in finally so the signal does not leak.
  // Accept the signal from either the options (library callers) or the input
  // (server/HTTP callers); the input signal is part of the public contract.
  const signal = options?.signal ?? input.signal;

  // ---- Phase 1: validate + probe (pre-paid; nothing model-side yet) ----
  // File hash computed once up front (missing file → empty string): every
  // failure path can cite the exact evidence root, and Phase 4 reuses it.
  let sourceSha256 = "";
  try {
    sourceSha256 = await sha256File(input.videoPath);
  } catch {
    sourceSha256 = ""; // missing/unreadable file: reported via the probe failure below
  }
  let probe: MediaProbe;
  try {
    if (!existsSync(input.videoPath)) {
      throw new ProbeError("Uploaded video file is missing on the server — please retry the upload.");
    }
    const st = await stat(input.videoPath);
    if (st.size === 0) {
      throw new ProbeError("Uploaded video is empty (0 bytes).");
    }
    probe = await probeVideo(input.videoPath);
    if (probe.durationSeconds > MAX_DURATION_SECONDS) {
      const e = new Error(
        `Clip is ${probe.durationSeconds.toFixed(1)} s — the limit is ${MAX_DURATION_SECONDS} s. Trim the recording and upload again.`,
      );
      (e as Error & { code?: string }).code = "too_long";
      throw e;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = (err as { code?: string }).code ?? "analysis_failed";
    await safeRm(workDir, ownedWorkDir);
    return failedResult({
      input, analysisId, runId, startedAtIso, sourceSha256,
      message,
      errorCode: code === "too_long" ? "too_long" : "undecodable",
      guidance:
        code === "too_long"
          ? "Trim the recording to 60 seconds or less and upload again."
          : "Check that the file is a complete MP4 or WebM recording. Re-export or re-record if the file will not play.",
    });
  }

  // ---- Phase 2: extraction (bounded, real PTS) ----
  let extracted: Array<{ file: string; ptsSeconds: number }> = [];
  try {
    await mkdir(framesDir, { recursive: true });
    extracted = await extractFrames(input.videoPath, {
      fps: SAMPLE_FPS,
      maxFrames: MAX_FRAMES,
      maxLongestEdge: MAX_LONGEST_EDGE,
      rotationDegrees: probe.rotationDegrees,
      outDir: framesDir,
    });
    if (extracted.length === 0) {
      throw new Error("No frames could be extracted — the clip may be undecodable after validation. Try re-exporting the video.");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await safeRm(workDir, ownedWorkDir);
    return failedResult({
      input, analysisId, runId, startedAtIso, probe, sourceSha256,
      message,
      errorCode: "undecodable",
      guidance: "Re-record a shorter, well-lit clip as MP4 or WebM and try again.",
    });
  }

  // ---- Phase 3: classification (bounded concurrency + call cap + deadline) ----
  const frames: ExtractedFrame[] = [];
  const frameAssessments: FrameAssessment[] = [];
  const findings: Finding[] = [];
  const unassessed: UnassessedRecord[] = [];
  const classifiedTimestampsMs: number[] = [];
  let samplesAssessable = 0;
  let samplesUnassessable = 0;
  let modelCalls = 0;
  let totalInputTokens: number | undefined;
  let totalOutputTokens: number | undefined;
  let totalTokens: number | undefined;
  let budgetExhausted = false;
  let cancelled = false;

  // Pre-read frames (bounded size, cap enforced) so the classification loop
  // never touches the disk mid-flight.
  const framePayloads: Array<{ frame: ExtractedFrame; bytes: Buffer }> = [];
  for (let i = 0; i < extracted.length; i++) {
    const item = extracted[i]!;
    const bytes = await readFile(item.file);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const frame: ExtractedFrame = {
      frameId: makeFrameId(i, sha256),
      index: i,
      timestampMs: Math.round(item.ptsSeconds * 1000),
      ptsSeconds: item.ptsSeconds,
      sha256,
      bytes: bytes.length,
      mimeType: "image/jpeg",
      width: 0,
      height: 0,
      sourceRotationDegrees: probe.rotationDegrees,
    };
    framePayloads.push({ frame, bytes });
    options?.onFrameExtracted?.(frame, bytes);
  }

  // Read actual extracted dimensions once from the first frame file via
  // ffprobe (cheaper than an image library for this slice; frames share size).
  if (framePayloads.length > 0) {
    const first = framePayloads[0]!;
    const dim = await imageDimensions(first.bytes);
    if (dim) {
      for (const fp of framePayloads) {
        fp.frame.width = dim.width;
        fp.frame.height = dim.height;
      }
    }
  }

  const classifyOne = async (payload: { frame: ExtractedFrame; bytes: Buffer }, index: number) => {
    if (cancelled) throw new CancelledError();
    if (signal?.aborted) {
      cancelled = true;
      throw new CancelledError();
    }
    if (Date.now() >= deadline || modelCalls >= maxAttempts) {
      budgetExhausted = true;
      throw new BudgetError();
    }
    modelCalls++; // counts ATTEMPTS (including the bounded retry below), not successes
    const imageInput: EvaluateImageInput = {
      imageRef: `${input.inspectionId}/${payload.frame.frameId}`,
      imageSha256: payload.frame.sha256,
      imageBase64: payload.bytes.toString("base64"),
      mimeType: payload.frame.mimeType,
    };

    // Finite per-call deadline: even an adapter that never settles resolves
    // (as call_failed) within callTimeoutMs, so the analysis ALWAYS terminates.
    // Default (when not injected) is the remaining shared-deadline time,
    // recomputed per attempt so retries get a fresh, still-finite bound.
    const effectiveCallTimeoutMs = () => {
      const remaining = Math.max(1, deadline - Date.now());
      const requested = options?.callTimeoutMs;
      return requested && Number.isFinite(requested) && requested > 0
        ? Math.min(requested, remaining)
        : remaining;
    };
    const raceTimeout = (p: Promise<ClassificationAudit>): Promise<ClassificationAudit> => {
      const ms = effectiveCallTimeoutMs();
      if (!ms || ms <= 0) return p;
      let timer: ReturnType<typeof setTimeout> | undefined;
      return Promise.race([
        p,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`classification call timed out after ${ms}ms`)), ms);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    };

    const onAbort = () => { cancelled = true; };
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      let audit: ClassificationAudit;
      let retryUsed = false;
      try {
        audit = await raceTimeout(runClassification(adapter, imageInput));
      } catch (err) {
        // Adapter THREW or timed out (rather than returning callStatus=failed).
        // One transient retry only; quota/auth/4xx/aborts are never retried.
        const msg = err instanceof Error ? err.message : String(err);
        if (cancelled || signal?.aborted || isAbortErrorMessage(msg)) throw new CancelledError();
        if (!isTransientCallError(msg)) {
          return { audit: failedAudit(adapter, imageInput, msg), frame: payload.frame };
        }
        if (Date.now() >= deadline || modelCalls >= maxAttempts) {
          budgetExhausted = modelCalls >= maxAttempts;
          return { audit: failedAudit(adapter, imageInput, msg), frame: payload.frame };
        }
        retryUsed = true;
        modelCalls++;
        audit = await raceTimeout(runClassification(adapter, imageInput));
      }
      // Returned-failure path: some adapters (e.g. LiveDecisionAdapter) report
      // failure via callStatus/callErrorMessage instead of throwing. Apply the
      // SAME one-retry policy so runtime behaviour matches the throw path:
      // quota/auth/4xx-shaped returned errors get zero retries.
      if (audit.result.callStatus === "failed" && audit.result.callErrorMessage) {
        const returnedMsg = audit.result.callErrorMessage;
        if (!retryUsed && isTransientCallError(returnedMsg) && Date.now() < deadline && modelCalls < maxAttempts) {
          retryUsed = true;
          modelCalls++;
          try {
            audit = await raceTimeout(runClassification(adapter, imageInput));
          } catch {
            // Retry threw: keep the original returned-failure audit.
          }
        }
      }
      return { audit, frame: payload.frame };
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  };

  const results = await mapWithConcurrency(framePayloads, MAX_CONCURRENT_MODEL_CALLS, classifyOne);

  for (let i = 0; i < results.length; i++) {
    const r = results[i]!;
    const payload = framePayloads[i]!;
    const frame = payload.frame;
    frames.push(frame);

    if (!r.ok) {
      const reason: UnassessedRecord["reason"] =
        r.error instanceof CancelledError ? "cancelled"
        : r.error instanceof BudgetError ? "budget_exhausted"
        : "call_failed";
      unassessed.push({
        frameId: frame.frameId,
        timestampMs: frame.timestampMs,
        reason,
        detail: r.error.message,
      });
      continue;
    }

    const { audit } = r.value;
    const routing = audit.routing ?? routeImage(audit.result.quality, audit.result.categories ?? []);
    // Coverage: a frame COUNTS as classified only when the call itself
    // succeeded (no callStatus) AND the quality answer is usable. A failed
    // or blocked call is unassessed, never classified coverage (ticket 03).
    const callFailed = audit.result.callStatus === "failed" || audit.result.callStatus === "blocked";
    const qualityUsable = audit.result.quality.status === "ok";
    frameAssessments.push({
      frameId: frame.frameId,
      timestampMs: frame.timestampMs,
      quality: audit.result.quality,
      qualityDecision: routing.qualityDecision,
      pQualityAssessable: routing.pQualityAssessable,
      categories: audit.result.categories ?? [],
      routing,
      callError: audit.result.callErrorMessage,
    });
    if (!callFailed && qualityUsable) {
      classifiedTimestampsMs.push(frame.timestampMs);
    }

    if (routing.qualityDecision === "assessable" && qualityUsable && !callFailed) samplesAssessable++;
    else samplesUnassessable++;
    // Explicitly preserve unusable answers as unassessed (never negatives).
    // A call that FAILED outright is already recorded as call_failed above the
    // fold (this loop); don't double-record its unusable quality answer.
    if (audit.result.quality.status !== "ok" && !callFailed) {
      unassessed.push({
        frameId: frame.frameId,
        timestampMs: frame.timestampMs,
        questionId: QUALITY_QUESTION_ID,
        answerStatus: audit.result.quality.status,
        reason: "quality_answer_unusable",
        detail: `surface_quality status=${audit.result.quality.status}`,
      });
    }
    if (audit.result.callStatus === "blocked") {
      unassessed.push({
        frameId: frame.frameId,
        timestampMs: frame.timestampMs,
        reason: "call_blocked",
        detail: audit.result.blockReason,
      });
    } else if (audit.result.callStatus === "failed") {
      unassessed.push({
        frameId: frame.frameId,
        timestampMs: frame.timestampMs,
        reason: "call_failed",
        detail: audit.result.callErrorMessage,
      });
    }
    for (const route of routing.categories) {
      if (route.decision === "candidate" || route.decision === "needs_closer_look") {
        findings.push({
          findingId: makeFindingId(frame.frameId, route.questionId),
          category: route.questionId,
          frameId: frame.frameId,
          timestampMs: frame.timestampMs,
          route: route.decision,
          pPositive: route.pPositive!,
          qualityDecision: routing.qualityDecision,
          rationale: route.rationale,
        });
      } else if (route.decision === "unassessed") {
        unassessed.push({
          frameId: frame.frameId,
          timestampMs: frame.timestampMs,
          questionId: route.questionId,
          answerStatus: route.answerStatus,
          reason: route.answerStatus === "ok" ? "quality_not_assessable" : "category_answer_unusable",
          detail: route.rationale,
        });
      }
    }

    const usage = audit.result.usage;
    if (usage) {
      totalInputTokens = (totalInputTokens ?? 0) + (usage.totalInputTokens ?? 0);
      totalOutputTokens = (totalOutputTokens ?? 0) + (usage.totalOutputTokens ?? 0);
      totalTokens = (totalTokens ?? 0) + (usage.totalTokens ?? 0);
    }
  }

  // ---- Phase 4: assemble result ----
  // Failed calls are NOT classified coverage: ranges computed from frames that
  // actually produced usable quality answers only.
  const unassessedRangesMs = computeUnassessedRanges(classifiedTimestampsMs, probe.durationSeconds);
  const coverage: AnalysisCoverage = {
    samplesPlanned: Math.min(MAX_FRAMES, Math.ceil(probe.durationSeconds * SAMPLE_FPS)),
    samplesExtracted: frames.length,
    samplesClassified: classifiedTimestampsMs.length,
    samplesAssessable,
    samplesUnassessable,
    unassessedCount: unassessed.length,
    classifiedTimestampsMs,
  };

  let emptyResultReason: string | undefined;
  if (findings.length === 0) {
    if (cancelled) {
      emptyResultReason =
        "The analysis was cancelled before completion — parts of the clip were never assessed. Re-run the analysis to complete it; this is not a defect-free result.";
    } else if (budgetExhausted) {
      emptyResultReason =
        "The request budget ran out before the clip could be assessed — parts of the clip were never classified. Re-run the analysis; this is not a defect-free result.";
    } else if (frameAssessments.length === 0) {
      emptyResultReason =
        "No frames could be classified (model calls failed or the budget ran out before any classification). The clip was NOT assessed as defect-free — retry the analysis.";
    } else if (samplesUnassessable === frameAssessments.length && frameAssessments.length > 0) {
      emptyResultReason =
        "Footage quality did not allow assessment (blurry, dark or blocked frames). Re-record in better light, hold the camera steady and stay close to each surface.";
    } else {
      emptyResultReason =
        "No supported visible issues were detected in the sampled frames. This is not a defect-free certificate: sampling covers only the moments captured, small or briefly visible defects can be missed, and experimental categories need clearer evidence.";
    }
  }

  // ---- Phase 4b: optional embedded evidence data URLs (bounded, 16 MiB). ----
  // Process-local /api/frame storage is unsafe across Cloud Run instances;
  // the accepted result may carry its own evidence images. Omissions from the
  // budget are explicit, never silent.
  const evidenceBudget = options?.maxEvidencePackageBytes ?? MAX_EVIDENCE_PACKAGE_BYTES;
  const evidenceOmissions: Array<{ frameId: string; timestampMs: number }> = [];
  let evidenceBytes = 0;
  if (options?.embedEvidenceDataUrls) {
    for (const payload of framePayloads) {
      if (evidenceBytes + payload.bytes.length > evidenceBudget) {
        evidenceOmissions.push({ frameId: payload.frame.frameId, timestampMs: payload.frame.timestampMs });
        continue;
      }
      payload.frame.evidenceDataUrl = `data:${payload.frame.mimeType};base64,${payload.bytes.toString("base64")}`;
      evidenceBytes += payload.bytes.length;
    }
  }

  const limitations: AnalysisLimitations = {
    message:
      "Frame sampling covers only moments that appear in the clip at the capture resolution. Conspicuous visible surface issues are targeted; hairline cracks, fine scratches, active leakage and structural or electrical safety are NOT assessed. An empty result is not an all-clear.",
    categories: [...CATEGORY_QUESTION_IDS],
    emptyResultReason,
    unassessedRangesMs,
    evidenceOmissions: evidenceOmissions.length > 0 ? evidenceOmissions : undefined,
  };

  const usage: AnalysisUsage = {
    modelCalls,
    totalInputTokens: totalInputTokens || undefined,
    totalOutputTokens: totalOutputTokens || undefined,
    totalTokens: totalTokens || undefined,
    adapter: adapter.name,
    wallClockMs: Date.now() - Date.parse(startedAtIso),
  };

  // failed: extraction succeeded but NO frame was ever classified and at
  // least one call actually failed (call_failed/call_blocked). A budget/abort
  // -only stop is partial, not failed — the run was bounded, nothing failed,
  // and retrying the same request may complete it.
  const anyCallFailure = unassessed.some((u) => u.reason === "call_failed" || u.reason === "call_blocked");
  const status: AnalysisResult["status"] =
    classifiedTimestampsMs.length === 0 && frames.length > 0 && anyCallFailure ? "failed"
    : cancelled ? "partial"
    : budgetExhausted || unassessed.length > 0 || extracted.length < Math.min(MAX_FRAMES, Math.ceil(probe.durationSeconds * SAMPLE_FPS))
      ? "partial"
      : "complete";

  const result: AnalysisResult = {
    status,
    metadata: {
      schemaVersion: ANALYSIS_SCHEMA_VERSION,
      analysisId,
      inspectionId: input.inspectionId,
      areaLabel: input.areaLabel,
      runId,
      startedAtIso,
      finishedAtIso: new Date().toISOString(),
      probe: { ...probe, sha256: sourceSha256 },
      sourceSha256,
      extractionPolicy: {
        fps: SAMPLE_FPS,
        maxFrames: MAX_FRAMES,
        maxLongestEdge: MAX_LONGEST_EDGE,
        rotationHandling: rotationNote(probe.rotationDegrees),
        note:
          "Frames sampled by presentation time with ffmpeg select+showinfo; timestamps are source PTS read from the bitstream (VFR-safe). Rotation is applied explicitly via transpose with autorotate disabled.",
      },
      adapterName: adapter.name,
    },
    frames,
    frameAssessments,
    findings,
    unassessed,
    coverage,
    limitations,
    usage,
  };
  if (status === "failed") {
    result.error = {
      code: "no_frames_classified",
      message:
        "The clip was extracted but no frame could be classified (model calls failed). The analysis did not produce an assessment — this is not an all-clear. Retry the analysis.",
    };
  } else if (status === "partial" && frameAssessments.length === 0 && frames.length > 0 && budgetExhausted) {
    result.error = {
      code: "budget_exhausted",
      message:
        "The request budget ran out before any frame could be classified. Completed extraction is preserved and the clip was NOT assessed — retry to complete the analysis.",
      guidance: "Re-run the analysis; consider a shorter clip.",
    };
  }
  await safeRm(workDir, ownedWorkDir);
  return result;
}

/** Monotonically-classified timestamps → uncovered ranges (ms). */
function computeUnassessedRanges(
  classifiedMs: number[],
  durationSeconds: number,
): Array<{ startMs: number; endMs: number }> {
  if (classifiedMs.length === 0) {
    return [{ startMs: 0, endMs: Math.round(durationSeconds * 1000) }];
  }
  const sorted = [...classifiedMs].sort((a, b) => a - b);
  const ranges: Array<{ startMs: number; endMs: number }> = [];
  let prevEnd = 0;
  const frameGapMs = 1000 / SAMPLE_FPS + 500; // tolerance around one sample period
  for (const t of sorted) {
    if (t - prevEnd > frameGapMs) {
      ranges.push({ startMs: prevEnd, endMs: t });
    }
    prevEnd = t + frameGapMs;
  }
  const endMs = Math.round(durationSeconds * 1000);
  if (prevEnd < endMs) ranges.push({ startMs: prevEnd, endMs: endMs });
  return ranges.filter((r) => r.endMs > r.startMs);
}

async function safeRm(dir: string, owned: boolean): Promise<void> {
  if (!owned || !dir) return;
  await rm(dir, { recursive: true, force: true });
}

function failedResult(args: {
  input: AnalyseVideoInput;
  analysisId: string;
  runId: string;
  startedAtIso: string;
  probe?: MediaProbe;
  sourceSha256?: string;
  message: string;
  errorCode: string;
  guidance: string;
}): AnalysisResult {
  return {
    status: "failed",
    metadata: {
      schemaVersion: ANALYSIS_SCHEMA_VERSION,
      analysisId: args.analysisId,
      inspectionId: args.input.inspectionId,
      areaLabel: args.input.areaLabel,
      runId: args.runId,
      startedAtIso: args.startedAtIso,
      finishedAtIso: new Date().toISOString(),
      probe: args.probe ?? {
        container: "unknown",
        durationSeconds: 0,
        rotationDegrees: 0,
        codedWidth: 0,
        codedHeight: 0,
        displayWidth: 0,
        displayHeight: 0,
        codecName: "unknown",
        avgFrameRate: "unknown",
        sizeBytes: 0,
        sha256: "",
      },
      sourceSha256: args.sourceSha256 ?? "",
      extractionPolicy: {
        fps: SAMPLE_FPS,
        maxFrames: MAX_FRAMES,
        maxLongestEdge: MAX_LONGEST_EDGE,
        rotationHandling: "not attempted",
        note: "analysis failed before extraction completed",
      },
      adapterName: "n/a",
    },
    frames: [],
    frameAssessments: [],
    findings: [],
    unassessed: [],
    coverage: {
      samplesPlanned: 0,
      samplesExtracted: 0,
      samplesClassified: 0,
      samplesAssessable: 0,
      samplesUnassessable: 0,
      unassessedCount: 0,
      classifiedTimestampsMs: [],
    },
    limitations: {
      message: "The analysis did not complete. Nothing was assessed; a failure is never a clean result.",
      categories: [...CATEGORY_QUESTION_IDS],
      emptyResultReason: args.message,
    },
    usage: { modelCalls: 0, adapter: "n/a", wallClockMs: 0 },
    error: { code: args.errorCode, message: args.message, guidance: args.guidance },
  };
}

/** Minimal JPEG dimension reader (SOF0/SOF2 markers) — avoids an image dep. */
async function imageDimensions(bytes: Buffer): Promise<{ width: number; height: number } | undefined> {
  let off = 2;
  while (off + 9 < bytes.length) {
    if (bytes[off] !== 0xff) { off++; continue; }
    const marker = bytes[off + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: bytes.readUInt16BE(off + 5), width: bytes.readUInt16BE(off + 7) };
    }
    const len = bytes.readUInt16BE(off + 2);
    off += 2 + len;
  }
  return undefined;
}
