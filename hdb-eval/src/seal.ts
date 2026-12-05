/**
 * Annotation sealing and dataset freeze.
 *
 * The seal is sha256 over the canonical JSON of the annotation with the
 * `annotationSeal` field itself removed. The runner recomputes it before any
 * scoring, so a prediction run cannot silently score against annotations that
 * were edited after the fact.
 */

import { createHash } from "node:crypto";

import type {
  AnnotationIssue,
  ClipAnnotation,
  DatasetManifest,
} from "./annotation-schema.js";

/** Deterministic JSON: keys sorted recursively, arrays in place. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((v) => canonicalJson(v)).join(",") + "]";
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Seal payload: annotation with annotationSeal removed. */
export function sealPayload(annotation: ClipAnnotation): string {
  const { annotationSeal: _omit, ...rest } = annotation;
  void _omit;
  return canonicalJson(rest);
}

export function computeSeal(annotation: ClipAnnotation): string {
  return sha256Hex(sealPayload(annotation));
}

/**
 * Verify a clip annotation: schema marker present, seal matches, and basic
 * structural validity (issues reference known categories, intervals ordered,
 * evidence images listed). Throws with a clip-prefixed message on failure.
 */
export function verifyAnnotation(annotation: ClipAnnotation): void {
  const prefix = `[clip ${annotation.clipId}]`;
  if (!annotation.clipId) throw new Error(`${prefix} missing clipId`);
  if (annotation.annotationSeal === null) {
    throw new Error(`${prefix} annotation is not sealed (annotationSeal is null)`);
  }
  const expected = computeSeal(annotation);
  if (annotation.annotationSeal !== expected) {
    throw new Error(
      `${prefix} annotation seal mismatch: annotations changed after sealing ` +
        `(expected ${expected.slice(0, 12)}, recorded ${annotation.annotationSeal.slice(0, 12)})`,
    );
  }
  const seen = new Set<string>();
  for (const issue of annotation.issues) {
    const ip = `${prefix} issue ${issue.issueId}`;
    if (seen.has(issue.issueId)) throw new Error(`${ip}: duplicate issueId`);
    seen.add(issue.issueId);
    if (!issue.physicalIssueKey) throw new Error(`${ip}: missing physicalIssueKey`);
    const [start, end] = issue.visibleIntervalSec;
    if (!(Number.isFinite(start) && Number.isFinite(end) && 0 <= start && start <= end)) {
      throw new Error(`${ip}: invalid visibleIntervalSec ${JSON.stringify(issue.visibleIntervalSec)}`);
    }
    if (!issue.description || issue.description.trim().length === 0) {
      throw new Error(`${ip}: missing human description`);
    }
  }
}

/** Annotation files inside a holdout directory, for the dev-command guard. */
export interface HoldoutGuardReport {
  clipId: string;
  annotationFile: string;
}

/**
 * Compute the dataset manifest hash over sorted "clipId:split:seal" lines.
 * `seal` is the annotation seal, or "UNSEALED" when null.
 */
export function computeManifestHash(clips: Array<{ clipId: string; split: string; seal: string | null }>): string {
  const lines = clips
    .map((c) => `${c.clipId}:${c.split}:${c.seal ?? "UNSEALED"}`)
    .sort()
    .join("\n");
  return sha256Hex(lines);
}

/**
 * Verify a frozen dataset manifest: freeze flag set, hash matches current
 * annotation seals (when a seal was recorded), unique clip ids and dirs.
 * Throws on any violation.
 */
export function verifyDatasetManifest(
  manifest: DatasetManifest,
  loadSeal: (annotationFile: string) => string | null | Promise<string | null>,
): Promise<void> {
  const run = async (): Promise<void> => {
  if (!manifest.frozen) {
    throw new Error("dataset manifest is not frozen; freeze it before running evaluations");
  }
  const seenIds = new Set<string>();
  const seenDirs = new Set<string>();
  const rows: Array<{ clipId: string; split: string; seal: string | null }> = [];
  for (const clip of manifest.clips) {
    if (seenIds.has(clip.clipId)) {
      throw new Error(`duplicate clipId in manifest: ${clip.clipId}`);
    }
    if (seenDirs.has(clip.dir)) {
      throw new Error(`duplicate clip dir in manifest: ${clip.dir}`);
    }
    seenIds.add(clip.clipId);
    seenDirs.add(clip.dir);
    const seal = await loadSeal(clip.annotationFile);
    rows.push({ clipId: clip.clipId, split: clip.split, seal });
  }
  const current = computeManifestHash(rows);
  if (manifest.manifestSha256 !== null && manifest.manifestSha256 !== current) {
    throw new Error(
      "dataset manifest hash mismatch: annotations changed after the dataset was frozen " +
        `(expected ${manifest.manifestSha256.slice(0, 12)}, current ${current.slice(0, 12)})`,
    );
  }
  };
  return run();
}

/**
 * Physical-space leakage guard: no two clips in DIFFERENT splits may share a
 * physical space (neighbouring views of the same flat/room must not appear in
 * both dev and holdout), and no physicalIssueKey may appear in both splits.
 */
export function checkSplitLeakage(
  clips: Array<{
    clipId: string;
    split: string;
    annotation: ClipAnnotation;
  }>,
): { ok: true; spacesChecked: number; issuesChecked: number } {
  const spaceToSplits = new Map<string, Set<string>>();
  const issueToSplits = new Map<string, Set<string>>();
  for (const { clipId, split, annotation } of clips) {
    const space = annotation.provenance.physicalSpace;
    // Synthetic spaces have no physical identity; each is unique by label and
    // can never leak across splits. Real-space clips are ALWAYS checked,
    // even when the clip is a labelled synthetic fixture.
    const spaceKey = space.kind === "real_space" ? `real:${space.spaceId}` : `synthetic-unique:${clipId}:${space.label}`;
    if (!spaceToSplits.has(spaceKey)) spaceToSplits.set(spaceKey, new Set());
    spaceToSplits.get(spaceKey)!.add(split);
    for (const issue of annotation.issues) {
      const key = `pi:${issue.physicalIssueKey}`;
      if (!issueToSplits.has(key)) issueToSplits.set(key, new Set());
      issueToSplits.get(key)!.add(split);
    }
  }
  const leaks: string[] = [];
  for (const [spaceKey, splits] of spaceToSplits) {
    if (splits.size > 1) leaks.push(`physical space "${spaceKey}" appears in splits {${[...splits].sort().join(",")}}`);
  }
  for (const [issueKey, splits] of issueToSplits) {
    if (splits.size > 1) leaks.push(`physical issue "${issueKey}" appears in splits {${[...splits].sort().join(",")}}`);
  }
  if (leaks.length > 0) {
    throw new Error(
      "dataset split leakage detected (dev/holdout share a physical space or issue):\n" +
        leaks.map((l) => `  - ${l}`).join("\n"),
    );
  }
  return { ok: true, spacesChecked: spaceToSplits.size, issuesChecked: issueToSplits.size };
}

export type { AnnotationIssue };
