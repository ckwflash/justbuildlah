/**
 * Deterministic synthetic pipeline for harness tests ONLY.
 *
 * It performs no video analysis whatsoever: it maps a clipId to a scripted
 * finding set with pure functions. Every clip scored through it must be
 * marked `synthetic: true` in its annotation; the runner refuses to include
 * synthetic clips in measured reports and this pipeline refuses real clips.
 */

import type { EvalCategory } from "./annotation-schema.js";
import type {
  EvaluationPipeline,
  PipelineConfigSnapshot,
  PipelineFinding,
  PipelineRunInput,
  PipelineRunOutput,
} from "./pipeline-bridge.js";
import { PIPELINE_IDS, snapshotHash } from "./pipeline-bridge.js";

export interface SyntheticScript {
  clipId: string;
  findings: Array<{
    category: EvalCategory;
    intervalSec: [number, number];
    evidenceTimestampSec?: number;
    queue: "candidate" | "uncertain";
    evidenceSupportsIdentity?: boolean;
  }>;
  /** Force a failed run for this clip (stays in denominators). */
  fail?: boolean;
  unassessedIntervalsSec?: Array<[number, number]>;
  durationSec?: number;
  requestCount?: number;
  latencyMs?: number;
}

export class SyntheticPipeline implements EvaluationPipeline {
  readonly id = PIPELINE_IDS[1]; // "B_decision1_frames"
  readonly label = "synthetic-deterministic (NOT measured)";

  private scripts: Map<string, SyntheticScript>;

  constructor(scripts: SyntheticScript[], config?: Omit<PipelineConfigSnapshot, "snapshotSha256" | "pipelineId">) {
    this.scripts = new Map(scripts.map((s) => [s.clipId, s]));
    this.configSnapshot = {
      pipelineId: this.id,
      modelId: "synthetic-script-v1",
      versions: { syntheticScript: "1" },
      sampling: "scripted",
      thresholds: {},
      ...config,
      snapshotSha256: "",
    };
    this.configSnapshot = { ...this.configSnapshot, snapshotSha256: snapshotHash(this.configSnapshot) };
  }

  readonly configSnapshot: PipelineConfigSnapshot;

  async run(input: PipelineRunInput): Promise<PipelineRunOutput> {
    const script = this.scripts.get(input.clipId);
    const started = deterministicNow();
    if (!script) {
      return {
        status: "failed",
        findings: [],
        candidateFindingIds: [],
        uncertainFindingIds: [],
        unassessedIntervalsSec: [[0, 0]],
        requestCount: 0,
        latencyMs: 0,
        costUsd: null,
        modelId: "synthetic-script-v1",
        errorMessage: `no synthetic script for clip ${input.clipId}`,
      };
    }
    if (script.fail) {
      return {
        status: "failed",
        findings: [],
        candidateFindingIds: [],
        uncertainFindingIds: [],
        unassessedIntervalsSec: script.unassessedIntervalsSec ?? [],
        requestCount: script.requestCount ?? 1,
        latencyMs: script.latencyMs ?? deterministicNow() - started,
        costUsd: null,
        modelId: "synthetic-script-v1",
        errorMessage: "scripted failure (synthetic)",
      };
    }
    const findings: PipelineFinding[] = [];
    const candidateIds: string[] = [];
    const uncertainIds: string[] = [];
    script.findings.forEach((f, i) => {
      const id = `s${i + 1}`;
      findings.push({
        category: f.category,
        intervalSec: f.intervalSec,
        description: "synthetic scripted finding (not measured)",
        evidenceTimestampSec: f.evidenceTimestampSec,
      });
      (f.queue === "candidate" ? candidateIds : uncertainIds).push(id);
    });
    return {
      status: script.findings.length === 0 ? "uncertain_input" : "ok",
      findings,
      candidateFindingIds: candidateIds,
      uncertainFindingIds: uncertainIds,
      unassessedIntervalsSec: script.unassessedIntervalsSec ?? [],
      assessedDurationSec: script.durationSec,
      requestCount: script.requestCount ?? 1,
      latencyMs: script.latencyMs ?? deterministicNow() - started,
      costUsd: null, // synthetic: cost unknown -> must stay null everywhere
      modelId: "synthetic-script-v1",
    };
  }
}

/** Fixed "clock" so synthetic latency never leaks nondeterminism into tests. */
function deterministicNow(): number {
  return 0;
}
