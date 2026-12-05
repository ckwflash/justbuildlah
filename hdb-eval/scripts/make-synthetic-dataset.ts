/**
 * Creates the sealed SYNTHETIC test dataset used by the harness tests.
 * Deterministic, offline, clearly labelled synthetic — NEVER measured.
 *
 * Run: node --import tsx scripts/make-synthetic-dataset.ts testdata
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { ClipAnnotation, DatasetManifest } from "../src/annotation-schema.js";
import { ANNOTATION_SCHEMA_VERSION, DATASET_SCHEMA_VERSION } from "../src/annotation-schema.js";
import { checkSplitLeakage, computeManifestHash, computeSeal } from "../src/seal.js";

const ANNOTATED_AT = "2026-01-01T00:00:00Z";

interface Spec {
  clipId: string;
  split: "dev" | "holdout";
  space: string;
  issues: Array<{ category: string; physicalIssueKey: string; interval: [number, number] }>;
  assessability: "assessable" | "unclear" | "blocked" | "poor_input";
  synthetic: true;
}

const SPECS: Spec[] = [
  // dev split: flat-A spaces
  { clipId: "syn-dev-01", split: "dev", space: "synthetic:flatA-living", assessability: "assessable",
    issues: [
      { category: "visible_crack", physicalIssueKey: "pi-dev-1", interval: [1, 4] },
      { category: "visible_chip", physicalIssueKey: "pi-dev-2", interval: [6, 9] },
    ] },
  { clipId: "syn-dev-02", split: "dev", space: "synthetic:flatA-bedroom", assessability: "assessable",
    issues: [{ category: "water_stain_appearance", physicalIssueKey: "pi-dev-3", interval: [2, 8] }] },
  { clipId: "syn-dev-03", split: "dev", space: "synthetic:flatA-kitchen", assessability: "unclear",
    issues: [] },
  { clipId: "syn-dev-04", split: "dev", space: "synthetic:flatB-living", assessability: "assessable",
    issues: [{ category: "peeling_finish", physicalIssueKey: "pi-dev-4", interval: [0, 5] }] },
  // holdout split: different synthetic spaces, distinct physical issues
  { clipId: "syn-hold-01", split: "holdout", space: "synthetic:flatC-living", assessability: "assessable",
    issues: [
      { category: "visible_crack", physicalIssueKey: "pi-hold-1", interval: [3, 6] },
      { category: "peeling_finish", physicalIssueKey: "pi-hold-2", interval: [7, 10] },
    ] },
  { clipId: "syn-hold-02", split: "holdout", space: "synthetic:flatD-kitchen", assessability: "assessable",
    issues: [{ category: "visible_chip", physicalIssueKey: "pi-hold-3", interval: [1, 2] }] },
  { clipId: "syn-hold-03", split: "holdout", space: "synthetic:flatE-bedroom", assessability: "poor_input",
    issues: [] },
];

function annotationFor(spec: Spec): ClipAnnotation {
  return {
    schemaVersion: ANNOTATION_SCHEMA_VERSION,
    clipId: spec.clipId,
    videoFile: null, // synthetic clips have no video bytes
    videoSha256: null,
    provenance: {
      provenance: "synthetic_test",
      consent: "synthetic_not_real_footage",
      physicalSpace: { kind: "synthetic_space", label: spec.space },
      captureNotes: "SCRIPTED SYNTHETIC FIXTURE — not real footage, excluded from measured reports",
    },
    assessability: spec.assessability === "assessable"
      ? { judgement: "assessable" }
      : { judgement: spec.assessability, note: "synthetic poor/unclear example" },
    issues: spec.issues.map((i, idx) => ({
      issueId: `${spec.clipId}-i${idx + 1}`,
      category: i.category as never,
      physicalIssueKey: i.physicalIssueKey,
      visibleIntervalSec: i.interval,
      description: `SYNTHETIC scripted issue ${idx + 1} (${i.category})`,
      evidenceImages: [],
    })),
    annotationSeal: null,
    annotatedBy: "synthetic-script",
    annotatedAt: ANNOTATED_AT,
    synthetic: true,
  };
}

export async function makeSyntheticDataset(root: string): Promise<DatasetManifest> {
  const clips: DatasetManifest["clips"] = [];
  const sealed: Array<{ clipId: string; split: string; seal: string | null }> = [];
  for (const spec of SPECS) {
    const dir = path.join("data", spec.split, spec.clipId);
    await mkdir(path.join(root, dir), { recursive: true });
    const annotation = annotationFor(spec);
    annotation.annotationSeal = computeSeal(annotation);
    await writeFile(
      path.join(root, dir, "annotation.json"),
      JSON.stringify(annotation, null, 2) + "\n",
      "utf8",
    );
    clips.push({ clipId: spec.clipId, split: spec.split, dir, annotationFile: path.join(dir, "annotation.json") });
    sealed.push({ clipId: spec.clipId, split: spec.split, seal: annotation.annotationSeal });
  }
  const manifest: DatasetManifest = {
    schemaVersion: DATASET_SCHEMA_VERSION,
    datasetName: "hdb-eval-synthetic-test-dataset",
    createdAt: ANNOTATED_AT,
    frozen: true,
    manifestSha256: computeManifestHash(sealed),
    clips,
  };
  await writeFile(path.join(root, "dataset.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  checkSplitLeakage(
    clips.map((c) => {
      const spec = SPECS.find((s) => s.clipId === c.clipId)!;
      const annotation = annotationFor(spec);
      annotation.annotationSeal = computeSeal(annotation);
      return { clipId: c.clipId, split: c.split, annotation };
    }),
  );
  return manifest;
}

if (process.argv[1] && process.argv[1].endsWith("make-synthetic-dataset.ts")) {
  const root = process.argv[2] ?? "testdata";
  makeSyntheticDataset(root).then(
    (m) => {
      console.log(`synthetic dataset written to ${root}: ${m.clips.length} clips, manifest ${m.manifestSha256?.slice(0, 12)}`);
    },
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
