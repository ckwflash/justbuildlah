/**
 * Annotation schema and clip-manifest types for the ticket 05 evaluation
 * dataset. Human annotations are recorded BEFORE model output is seen
 * (spec: HDB-CHECKER-SPEC.md:159); this file defines the shapes that make
 * that ordering auditable.
 *
 * All categories here mirror hdb-classifier/src/questions.ts
 * (QUESTION_SET_VERSION "hdb-surface-q1"): visible_crack, visible_chip,
 * peeling_finish, water_stain_appearance. Adding a category requires a new
 * question-set version in hdb-classifier, not a local edit.
 */

export const DATASET_SCHEMA_VERSION = "hdb-eval-dataset-1";
export const ANNOTATION_SCHEMA_VERSION = "hdb-eval-annotation-1";

export const EVAL_CATEGORIES = [
  "visible_crack",
  "visible_chip",
  "peeling_finish",
  "water_stain_appearance",
] as const;

export type EvalCategory = (typeof EVAL_CATEGORIES)[number];

/** Where the clip came from. Real owner footage is not available yet. */
export type ClipProvenance =
  /** Recorded by a real person for this project, with consent recorded. */
  | "project_recorded"
  /** Donated footage, consent recorded. */
  | "donated"
  /** Publicly shared footage whose licence permits this use. */
  | "public_licensed"
  /** Scripted/deterministic placeholder used ONLY for harness tests. */
  | "synthetic_test";

/** Consent state of a clip. Only `recorded_consent` clips may carry claims. */
export type ConsentLabel =
  | "recorded_consent"
  | "donor_consent"
  | "licence_verified"
  | /** Consent/licence not yet established. */ "pending"
  | /** Placeholder markers, never real footage. */ "synthetic_not_real_footage";

export type PhysicalSpace =
  /** Real physical location identity (e.g. "flat-411-living-room"). */
  | { kind: "real_space"; spaceId: string }
  /** Synthetic clips have no physical space; leakage guard treats each as unique. */
  | { kind: "synthetic_space"; label: string };

export interface ClipProvenanceBlock {
  provenance: ClipProvenance;
  consent: ConsentLabel;
  /** Phone/camera used, when known. Encourages multi-device variety. */
  captureDevice?: string;
  /** Free-text recording condition notes (lighting, time of day). */
  captureNotes?: string;
  /** Physical room/space the clip was recorded in. */
  physicalSpace: PhysicalSpace;
}

/** A physically distinct visible issue annotated by a human. */
export interface AnnotationIssue {
  /** Stable issue id, unique within the clip. */
  issueId: string;
  category: EvalCategory;
  /**
   * Physical issue identity: same defect = same id across clips of the same
   * visit. This is a HUMAN judgement label; the harness never infers physical
   * identity automatically.
   */
  physicalIssueKey: string;
  /** [startSec, endSec] seconds from clip start, when the issue is visible. */
  visibleIntervalSec: [number, number];
  /** Human's description of what is visibly wrong. */
  description: string;
  /** Relative paths (within the clip's directory) of evidence frames/images. */
  evidenceImages: string[];
  /** "ambiguous" issues are reviewed by a second person where available. */
  flaggedAmbiguous?: boolean;
  /** Resolution note from the second reviewer, when one exists. */
  secondReviewerResolution?: string;
}

/** Clip-level assessment conditions annotated by a human before any run. */
export interface ClipAssessability {
  /** Human-judged capture quality of the clip overall. */
  judgement: "assessable" | "unclear" | "blocked" | "poor_input";
  /** Human note on why the clip is unclear/blocked, if so. */
  note?: string;
}

/**
 * One clip's annotation manifest entry. Everything here is written by a human
 * (or, for synthetic test fixtures, by a clearly-labelled script) BEFORE any
 * model prediction for that clip exists.
 */
export interface ClipAnnotation {
  schemaVersion: typeof ANNOTATION_SCHEMA_VERSION;
  /** Unique clip id, stable across splits and runs. */
  clipId: string;
  /** Video file path relative to the split's data directory. */
  videoFile: string | null;
  /** sha256 of the video file bytes; null only when videoFile is null. */
  videoSha256: string | null;
  /** Duration in seconds as measured by an independent tool, if known. */
  durationSec?: number;
  provenance: ClipProvenanceBlock;
  assessability: ClipAssessability;
  issues: AnnotationIssue[];
  /**
   * Sealed BEFORE predictions: sha256 over the canonical JSON of this
   * annotation (excluding this field). The runner verifies it before scoring.
   */
  annotationSeal: string | null;
  /** Who annotated (initials or role), and when (ISO date). */
  annotatedBy: string;
  annotatedAt: string;
  /** Second-person review record, where available. */
  reviewedBy?: string;
  reviewedAt?: string;
  /**
   * Explicit marker: true ONLY for scripted synthetic examples used by the
   * harness tests. Synthetic clips are excluded from all measured reports.
   */
  synthetic: boolean;
  /** Free-text notes. */
  notes?: string;
}

/** Which split a clip belongs to. Assignment is frozen in dataset.json. */
export type SplitName = "dev" | "holdout";

export interface DatasetClipEntry {
  clipId: string;
  split: SplitName;
  /** Directory (relative to dataset root) holding the clip's files. */
  dir: string;
  annotationFile: string;
}

/**
 * dataset.json — the frozen split assignment. The dev command may read this
 * file but must never follow a holdout entry into its directory.
 */
export interface DatasetManifest {
  schemaVersion: typeof DATASET_SCHEMA_VERSION;
  datasetName: string;
  createdAt: string;
  frozen: boolean;
  /**
   * sha256 over the sorted "clipId:split:annotationSeal" lines of all clips,
   * computed at freeze time. Detects post-freeze edits of any annotation.
   */
  manifestSha256: string | null;
  clips: DatasetClipEntry[];
}

export function isEvalCategory(v: string): v is EvalCategory {
  return (EVAL_CATEGORIES as readonly string[]).includes(v);
}
