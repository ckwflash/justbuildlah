/**
 * Pipeline bridge: the ONLY seam between the evaluation harness and video
 * analysis. The harness never contains video-analysis logic of its own; it
 * receives a fully-formed pipeline through dependency injection.
 *
 * Until ticket 02 delivers `analyseVideo` from hdb-app/src/analysis.ts, the
 * only allowed implementation is the deterministic `SyntheticPipeline`
 * (clearly labelled synthetic, excluded from measured reports). When 02
 * lands, `HdbAppPipeline` wraps the injected analyseVideo WITHOUT duplicating
 * its logic.
 *
 * Pipelines:
 *   A  whole-video Gemini baseline        (ticket 02+ / deferred)
 *   B  Decision 1 sampled frames          (hdb-classifier adapter, ticket 02+)
 *   C  combined workflow (B + review)     (needs 03; deferred)
 */

import { createHash } from "node:crypto";

import type { EvalCategory } from "./annotation-schema.js";

export const PIPELINE_IDS = ["A_whole_video_gemini", "B_decision1_frames", "C_combined"] as const;
export type PipelineId = (typeof PIPELINE_IDS)[number];

/** One finding a pipeline produced for a clip. Timestamps are clip-relative seconds. */
export interface PipelineFinding {
  category: EvalCategory;
  /** [startSec, endSec] the pipeline claims the issue is visible. */
  intervalSec: [number, number];
  /** Pipeline's own description; used only for audit, never for matching. */
  description?: string;
  /** Pipeline-chosen evidence frame timestamp (seconds) if any. */
  evidenceTimestampSec?: number;
  /**
   * Human-audited physical issue identity key, REQUIRED for a match (the
   * matcher never infers identity from time/category; a finding without it
   * cannot match and is scored as a false positive). Saved producers must
   * supply this at the prediction/audit seam — not via unsafe casts.
   */
  matchedPhysicalIssueKey?: string;
  /**
   * Explicit flag that the evidence frame visibly supports the identity;
   * required (=== true) for tolerance (≤2 s) matches.
   */
  evidenceSupportsIdentity?: boolean;
}

/** What a pipeline must return for one clip — failure states are values, not throws. */
export interface PipelineRunOutput {
  /** "ok" | explicit failure/partial states; all remain in denominators. */
  status: "ok" | "partial" | "failed" | "uncertain_input";
  findings: PipelineFinding[];
  /**
   * Candidate vs needs-closer-look split (matching spec's candidate/uncertain
   * queues). Findings listed here also appear in `findings`.
   */
  candidateFindingIds: string[];
  uncertainFindingIds: string[];
  /** Seconds of the clip the pipeline could not assess at all. */
  unassessedIntervalsSec: Array<[number, number]>;
  /** Total clip duration assessed, seconds, when the pipeline reports it. */
  assessedDurationSec?: number;
  requestCount: number;
  latencyMs: number;
  /** Cost when derivable from usage; null when unknown. NEVER a guess. */
  costUsd: number | null;
  /** Model/config identifiers for the config snapshot. */
  modelId?: string;
  rawUsage?: unknown;
  errorMessage?: string;
}

export interface PipelineRunInput {
  clipId: string;
  /** Absolute path to the video file, or null for future non-file sources. */
  videoPath: string | null;
  videoSha256: string | null;
  categories: readonly EvalCategory[];
}

export type PipelineFindingId = string;

/**
 * The seam. Implementations: hdb-app analyseVideo wrapper (ticket 02),
 * hdb-classifier frame classifier (ticket 02+), combined workflow (ticket 03).
 * The evaluation runner takes one or more of these as constructor arguments.
 */
export interface EvaluationPipeline {
  readonly id: PipelineId;
  readonly label: string;
  /** Config snapshot: model, question set, thresholds, sampling — frozen per run. */
  readonly configSnapshot: PipelineConfigSnapshot;
  run(input: PipelineRunInput): Promise<PipelineRunOutput>;
}

export interface PipelineConfigSnapshot {
  pipelineId: PipelineId;
  modelId: string | null;
  /** Question-set / schema versions the pipeline depends on. */
  versions: Record<string, string | null>;
  /** Frame sampling description (e.g. "1 fps", "all frames"); null for whole-video. */
  sampling: string | null;
  /** Thresholds as an opaque frozen record. */
  thresholds: Record<string, number>;
  /** sha256 over canonical JSON of everything above. */
  snapshotSha256: string;
}

export function snapshotHash(s: Omit<PipelineConfigSnapshot, "snapshotSha256">): string {
  // canonicalJson imported lazily to avoid a cycle; inlined here to keep this
  // module dependency-free: sorted-key stable stringify.
  const stable = (v: unknown): string => {
    if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stable(o[k])).join(",") + "}";
  };
  const { snapshotSha256: _omit, ...rest } = s as PipelineConfigSnapshot;
  void _omit;
  return sha256HexText(stable(rest));
}

function sha256HexText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
