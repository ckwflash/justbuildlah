/**
 * HDB Checker — stable analysis result types (ticket 02).
 *
 * These types are the exported contract consumed by tickets 03 (uncertainty
 * handling), 03b (grounded descriptions), 04 (owner review + export) and 05
 * (evaluation harness). Change them only with a version bump.
 *
 * Invariants (HDB-CHECKER-TECH-PLAN.md, "Inspection analysis module"):
 * - every finding references existing source evidence (frameId of a frame in
 *   `frames`, exactly as extracted — never a reconstructed timestamp);
 * - frame timestamps are SOURCE presentation timestamps from ffprobe, never
 *   assumed from frame numbers;
 * - a failed/blocked/missing answer is never a negative: it stays unassessed;
 * - results never change owner review state (no review state lives here).
 */

import type {
  AnswerStatus,
  CategoryAnswer,
  QualityAnswer,
  ProviderUsage,
} from "../../hdb-classifier/src/adapter.js";
import type { RoutingResult } from "../../hdb-classifier/src/routing.js";

export { AnswerStatus, CategoryAnswer, QualityAnswer, ProviderUsage, RoutingResult };

/** Question set / schema / threshold versions come from the shared classifier. */
export {
  QUESTION_SET_VERSION,
  SCHEMA_VERSION,
  THRESHOLDS_VERSION,
} from "../../hdb-classifier/src/questions.js";

export const ANALYSIS_SCHEMA_VERSION = "hdb-analysis-v1";

/** Supported upload containers. Actual decodability is probed with ffprobe. */
export const SUPPORTED_MIME_TYPES = ["video/mp4", "video/webm"] as const;
export const SUPPORTED_EXTENSIONS = ["mp4", "webm"] as const;

/** Spec limits: 60 s, 25 MiB, two fps sampling, 120 frame cap, ≤1920 longest edge. */
export const MAX_DURATION_SECONDS = 60;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const SAMPLE_FPS = 2;
export const MAX_FRAMES = 120;
export const MAX_LONGEST_EDGE = 1920;
/** Frame-classifier concurrency + total call cap (spec defaults). */
export const MAX_CONCURRENT_MODEL_CALLS = 4;
export const MAX_MODEL_CALLS = 120;
/** Whole-analysis wall-clock budget, in milliseconds. */
export const ANALYSIS_BUDGET_MS = 180_000;
/** Per-extracted-frame file size cap: larger frames are re-encoded, never sent. */
export const MAX_FRAME_BYTES = 4 * 1024 * 1024;
/** Per-extracted-frame decode budget. */
export const FRAME_EXTRACT_TIMEOUT_SECONDS = 20;
export const FFPROBE_TIMEOUT_SECONDS = 10;
/** Evidence package (embedded data URLs) memory cap: 16 MiB. */
export const MAX_EVIDENCE_PACKAGE_BYTES = 16 * 1024 * 1024;

export type UploadErrorCode =
  | "no_file"
  | "too_large"
  | "too_long"
  | "unsupported_type"
  | "undecodable"
  | "read_failed";

/** Pre-decode validation failure. Always actionable; never reaches the model. */
export interface UploadRejection {
  code: UploadErrorCode;
  message: string;
  /** What the client can do about it (shown verbatim in the UI). */
  guidance: string;
  observed?: { bytes?: number; durationSeconds?: number; mimeType?: string };
}

/** Probe result from ffprobe: actual media metadata, not filename guesses. */
export interface MediaProbe {
  container: string;
  durationSeconds: number;
  /** Declared display rotation applied by the container (degrees, clockwise). */
  rotationDegrees: number;
  /** Coded width/height from the bitstream (pre-rotation). */
  codedWidth: number;
  codedHeight: number;
  /** Display width/height after rotation metadata is applied. */
  displayWidth: number;
  displayHeight: number;
  codecName: string;
  /** Average frame rate as parsed from ffprobe (informational; VFR clips vary). */
  avgFrameRate: string;
  sizeBytes: number;
  sha256: string;
  /** ffprobe frame count when reported; absent for some VFR streams. */
  frameCount?: number;
}

/** One extracted frame: deterministic evidence with a real source timestamp. */
export interface ExtractedFrame {
  /** Stable ID: `f-<index>-<first12 of frame sha256>`. */
  frameId: string;
  /** Zero-based sample index in extraction order (earliest timestamp first). */
  index: number;
  /**
   * SOURCE presentation timestamp in milliseconds (rounded), from ffprobe /
   * ffmpeg PTS. NEVER reconstructed from a frame number.
   */
  timestampMs: number;
  /** Exact float PTS in seconds as reported by ffmpeg. */
  ptsSeconds: number;
  /** sha256 of the extracted image bytes exactly as sent to the classifier. */
  sha256: string;
  /** Extracted image byte count. */
  bytes: number;
  mimeType: "image/jpeg";
  width: number;
  height: number;
  /** Rotation inherited from the source video (already applied to pixels). */
  sourceRotationDegrees: number;
  /**
   * Optional embedded evidence image as a `data:image/jpeg;base64,...` URL,
   * present only when the caller asked for embedded evidence AND the
   * 16 MiB evidence-package budget allowed it. The /api/frame endpoint stays
   * the primary delivery path (Cloud Run instances are not durable storage);
   * this field exists so the accepted result carries its own evidence when
   * the client cannot rely on the process-local frame store.
   */
  evidenceDataUrl?: string;
}

/** Why a sample produced no routing decision (never collapses to a negative). */
export type UnassessedReason =
  | "quality_not_assessable"
  | "quality_answer_unusable"
  | "category_answer_unusable"
  | "call_failed"
  | "call_blocked"
  | "frame_extraction_failed"
  | "budget_exhausted"
  | "cancelled";

export interface UnassessedRecord {
  frameId?: string;
  timestampMs?: number;
  questionId?: string;
  answerStatus?: AnswerStatus;
  reason: UnassessedReason;
  detail?: string;
}

/** A routed observation derived from one frame and one category question. */
export interface Finding {
  findingId: string;
  category: string;
  /** Evidence frame — must exist in `frames`. */
  frameId: string;
  /** Source presentation timestamp of the evidence frame (ms). */
  timestampMs: number;
  /** candidate | needs_closer_look — from the shared routing module. */
  route: "candidate" | "needs_closer_look";
  /** Positive probability that drove routing (noul), never winner confidence. */
  pPositive: number;
  /** Quality decision of the frame at routing time. */
  qualityDecision: string;
  /** Routing rationale from the shared routing module (audit trail). */
  rationale: string;
  /**
   * Optional grounded description (ticket 03b). OWNER REVIEW STATE DOES NOT
   * LIVE HERE — pending/kept/dismissed belongs to the ticket-04 review store,
   * and nothing in this module ever auto-keeps a finding.
   */
  description?: {
    observation: string;
    tentativeLocation: string;
    alternativeExplanation: string;
    nextCheck: string;
    outcome: "supported" | "unclear" | "not-supported";
    source: "model" | "template";
  };
}

/** Per-frame quality + routing summary, for audit and coverage accounting. */
export interface FrameAssessment {
  frameId: string;
  timestampMs: number;
  quality: QualityAnswer;
  qualityDecision: RoutingResult["qualityDecision"];
  pQualityAssessable?: number;
  categories: CategoryAnswer[];
  routing: RoutingResult;
  /** Frame-level error from a failed/blocked call (rare; per-question too). */
  callError?: string;
}

/** Totals describing what was actually processed — coverage ≠ % inspected. */
export interface AnalysisCoverage {
  samplesPlanned: number;
  samplesExtracted: number;
  samplesClassified: number;
  samplesAssessable: number;
  samplesUnassessable: number;
  unassessedCount: number;
  /** Monotonically increasing true source times of successfully classified samples, in ms. */
  classifiedTimestampsMs: number[];
}

export interface AnalysisLimitations {
  /** Videos never show walls/fixtures that never appear: sampling ≠ coverage. */
  message: string;
  /** Categories enabled in this slice. */
  categories: string[];
  /** Human-readable limits that produced empty/partial results. */
  emptyResultReason?: string;
  /** Time ranges (ms) that could not be assessed at all. */
  unassessedRangesMs?: Array<{ startMs: number; endMs: number }>;
  /** Frames whose evidence image was NOT embedded due to the evidence cap. */
  evidenceOmissions?: Array<{ frameId: string; timestampMs: number }>;
  /** Per-run description-grounding limitations (ticket 03b), one string each. */
  descriptionLimitations?: string[];
  /** Set when description grounding failed catastrophically (03b integration). */
  descriptionNote?: string;
}

export interface AnalysisUsage {
  modelCalls: number;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  totalTokens?: number;
  adapter: string;
  wallClockMs: number;
}

/** Outcome of one analyseVideo call. */
export type AnalysisStatus = "complete" | "partial" | "failed";

export interface AnalysisMetadata {
  schemaVersion: string;
  analysisId: string;
  inspectionId: string;
  areaLabel: string;
  runId: string;
  startedAtIso: string;
  finishedAtIso: string;
  probe: MediaProbe;
  /** sha256 of the uploaded video FILE bytes (the evidence root). */
  sourceSha256: string;
  extractionPolicy: {
    fps: number;
    maxFrames: number;
    maxLongestEdge: number;
    /** How rotation was handled for extraction. */
    rotationHandling: string;
    note: string;
  };
  adapterName: string;
}

export interface AnalysisResult {
  status: AnalysisStatus;
  metadata: AnalysisMetadata;
  /** All successfully extracted frames (evidence roots). */
  frames: ExtractedFrame[];
  /** Per-frame quality + routing audit. */
  frameAssessments: FrameAssessment[];
  /** Candidate + closer-look findings, one per frame per category. */
  findings: Finding[];
  unassessed: UnassessedRecord[];
  coverage: AnalysisCoverage;
  limitations: AnalysisLimitations;
  usage: AnalysisUsage;
  /** Populated only when status === "failed". */
  error?: { code: string; message: string; guidance?: string };
  /** Evidence images are NOT in the JSON result — fetch via /api/frame/:id. */
}

/** The deep module seam. One bounded video in, one AnalysisResult out. */
export interface AnalyseVideoInput {
  /** Absolute path to the already-validated uploaded video file. */
  videoPath: string;
  /** Original filename (audit only; never used as a shell argument). */
  originalName?: string;
  inspectionId: string;
  areaLabel: string;
  analysisId?: string;
  runId?: string;
  /** Abort signal: stops scheduling; work already accepted may still finish. */
  signal?: AbortSignal;
}

/** Re-export of the classifier seam types for downstream tickets. */
export type { ClassificationAdapter, EvaluateImageInput, EvaluateImageResult } from "../../hdb-classifier/src/adapter.js";
