/**
 * Minimal developer CLI for ticket 01.
 *
 * Usage:
 *   node dist/cli.js <image> [--adapter live|recorded] [--recorded <file>] [--json]
 *
 * Prints the full audit: source reference/hash, quality answer, all four
 * category answers, per-category routing, versions, provider usage and the
 * raw provider response.
 */

import {
  loadImageInput,
  mimeFromExtension,
  runClassification,
  type ClassificationAudit,
} from "./classify.js";
import { LiveDecisionAdapter } from "./live-adapter.js";
import { RecordedResponseAdapter } from "./recorded-adapter.js";
import { CATEGORY_QUESTION_IDS, QUALITY_QUESTION_ID } from "./questions.js";

function parseArgs(argv: string[]): {
  image?: string;
  adapter: "live" | "recorded";
  recordedFile?: string;
  json: boolean;
} {
  const out = { adapter: "live" as "live" | "recorded", json: false };
  let image: string | undefined;
  let recordedFile: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--adapter") out.adapter = argv[++i] as "live" | "recorded";
    else if (a === "--recorded") recordedFile = argv[++i];
    else if (a === "--json") out.json = true;
    else if (a === "--help" || a === "-h") {
      printUsage();
      process.exit(0);
    } else if (!image) image = a;
    else {
      console.error(`Unexpected argument: ${a}`);
      printUsage();
      process.exit(2);
    }
  }
  if (!image) {
    printUsage();
    process.exit(2);
  }
  return { image, ...out, recordedFile };
}

function printUsage(): void {
  console.log(`Usage: hdb-classifier <image> [options]

Options:
  --adapter live|recorded   Which adapter to run through (default: live)
  --recorded <file>         Recorded scenario JSON for --adapter recorded
  --json                    Print the full audit as JSON
  -h, --help                Show this help`);
}

function statusLine(
  status: string,
  detail: string | undefined,
): string {
  return status === "ok" ? detail ?? "ok" : `UNASSESSED (${status})`;
}

function printHuman(audit: ClassificationAudit): void {
  const { result, routing, image } = audit;
  console.log("=== HDB Checker — ticket 01 classification audit ===");
  console.log(`adapter:            ${audit.adapter}`);
  console.log(`image:              ${image.ref}`);
  console.log(`sha256:             ${image.sha256}`);
  console.log(`bytes/type:         ${image.bytes} / ${image.mimeType}`);
  console.log(
    `versions:           questions=${routing.questionSetVersion} schema=${routing.schemaVersion} thresholds=${routing.thresholdsVersion}`,
  );
  console.log(
    `thresholds:         quality>=${routing.thresholds.qualityAssessableMin} candidate>=${routing.thresholds.candidateMin} no-positive<${routing.thresholds.noPositiveMax}`,
  );
  console.log("");
  console.log(`--- ${QUALITY_QUESTION_ID} (choice) ---`);
  if (result.quality.status === "ok") {
    console.log(
      `choice=${result.quality.choice} p=${result.quality.pChoice?.toFixed(3)} -> quality: ${routing.qualityDecision} (p assessable>=${routing.thresholds.qualityAssessableMin})`,
    );
  } else {
    console.log(`UNASSESSED (${result.quality.status}) -> quality: ${routing.qualityDecision}`);
  }
  console.log("");
  console.log("--- category answers (noul, routed on p(positive), never winner confidence) ---");
  for (const c of routing.categories) {
    const p = c.pPositive !== undefined ? `p(positive)=${c.pPositive.toFixed(3)}` : "p(positive)=n/a";
    const conf = c.winnerConfidence !== undefined ? ` winnerConfidence=${c.winnerConfidence.toFixed(3)} (not routed on)` : "";
    console.log(`${c.questionId.padEnd(24)} [${c.answerStatus}] ${p}${conf}`);
    console.log(`${"".padEnd(24)} -> ${c.decision}  (${c.rationale})`);
  }
  console.log("");
  if (routing.unassessedCount > 0) {
    console.log(`unassessed answers: ${routing.unassessedCount} (${routing.unassessedQuestionIds.join(", ")})`);
  }
  if (result.callStatus) {
    console.log(`call status:        ${result.callStatus}${result.blockReason ? ` (${result.blockReason})` : ""}`);
    if (result.callErrorMessage) console.log(`call error:         ${result.callErrorMessage}`);
  }
  if (result.usage) {
    console.log(
      `provider usage:     in=${result.usage.totalInputTokens ?? "?"} out=${result.usage.totalOutputTokens ?? "?"} total=${result.usage.totalTokens ?? "?"}` +
        (result.usage.inputTokensByModality?.length
          ? ` byModality=${JSON.stringify(result.usage.inputTokensByModality)}`
          : ""),
    );
  }
  if (result.rawResponse !== undefined) {
    console.log("raw provider answers (verbatim):");
    console.log(JSON.stringify(result.rawResponse, null, 2));
  }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (!mimeFromExtension(args.image!) && !args.image!.startsWith("fixture:")) {
    console.error(`Cannot determine image type of "${args.image}"`);
    return 2;
  }

  let audit: ClassificationAudit;
  if (args.adapter === "recorded") {
    if (!args.recordedFile) {
      console.error("--adapter recorded requires --recorded <file>");
      return 2;
    }
    const adapter = await RecordedResponseAdapter.fromFile(args.recordedFile);
    let input;
    if (args.image!.startsWith("fixture:")) {
      // Synthetic fixture refs hash their ref text; no real image is read.
      input = {
        imageRef: args.image!,
        imageSha256: (await import("node:crypto")).createHash("sha256").update(args.image!).digest("hex"),
        imageBase64: Buffer.from(args.image!).toString("base64"),
        mimeType: "image/jpeg",
      };
    } else {
      input = await loadImageInput(args.image!);
    }
    audit = await runClassification(adapter, input);
  } else {
    const adapter = new LiveDecisionAdapter();
    const input = await loadImageInput(args.image!);
    audit = await runClassification(adapter, input);
  }

  if (args.json) {
    console.log(JSON.stringify(audit, null, 2));
  } else {
    printHuman(audit);
  }

  // Exit non-zero when the call itself failed so scripts notice.
  return audit.result.callStatus === "failed" ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });

export { CATEGORY_QUESTION_IDS };
