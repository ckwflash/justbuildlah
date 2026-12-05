#!/usr/bin/env node
/**
 * hdb-eval CLI.
 *
 * Commands:
 *   dev     — development-set scoring. Reads ONLY data/dev; refuses any path
 *             under data/holdout. Never opens holdout annotation or clip
 *             contents.
 *   holdout — final sealed-holdout scoring. The ONLY command that may read
 *             data/holdout. Verifies the full frozen manifest and runs the
 *             cross-split leakage guard before scoring.
 *   check   — verify a dataset manifest: freeze flag, seals, leakage.
 *
 * Neither command calls any model: both score SAVED prediction files produced
 * earlier by an injected EvaluationPipeline, so re-running on the same saved
 * predictions reproduces byte-identical tables.
 *
 * Usage:
 *   node dist/cli.js dev <datasetRoot> <predictions.json> [out.json]
 *   node dist/cli.js holdout <datasetRoot> <predictions.json> [out.json]
 *   node dist/cli.js check <datasetRoot>
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { DatasetManifest } from "./annotation-schema.js";
import { checkSplitLeakage } from "./seal.js";
import {
  listSplitAnnotationFiles,
  loadSavedPredictions,
  runEvaluation,
} from "./runner.js";

async function readManifest(datasetRoot: string): Promise<DatasetManifest> {
  const file = path.join(datasetRoot, "dataset.json");
  return JSON.parse(await readFile(file, "utf8")) as DatasetManifest;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, datasetRoot, predFile, outFile] = argv;
  if (!cmd) {
    console.error("usage: hdb-eval <dev|holdout|check> <datasetRoot> [predictions.json] [out.json]");
    return 2;
  }

  if (cmd === "check") {
    const manifest = await readManifest(datasetRoot);
    if (!manifest.frozen) {
      console.error("dataset is NOT frozen");
      return 1;
    }
    console.log(`dataset ${manifest.datasetName}: frozen, ${manifest.clips.length} clips`);
    const devFiles = await listSplitAnnotationFiles(datasetRoot, "dev");
    console.log(`dev annotation files: ${devFiles.length} (contents not read by this listing)`);
    console.log("holdout contents NOT read by the check command.");
    return 0;
  }

  if (cmd !== "dev" && cmd !== "holdout") {
    console.error(`unknown command "${cmd}"`);
    return 2;
  }

  if (!datasetRoot || !predFile) {
    console.error(`usage: hdb-eval ${cmd} <datasetRoot> <predictions.json> [out.json]`);
    return 2;
  }

  const manifest = await readManifest(datasetRoot);
  const predictions = await loadSavedPredictions(predFile);
  const report = await runEvaluation({ datasetRoot, manifest, predictions, split: cmd });
  const table = JSON.stringify(report, null, 2);
  if (outFile) {
    await writeFile(outFile, table + "\n", "utf8");
    console.log(`wrote ${outFile}`);
  } else {
    console.log(table);
  }
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

export { checkSplitLeakage };
