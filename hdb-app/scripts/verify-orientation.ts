/**
 * Orientation verification: does our transpose mapping actually rotate pixels
 * the same way ffmpeg's autorotate does? Extract one frame with (a) default
 * autorotate (ffmpeg's own ground truth) and (b) our pipeline
 * (-autorotate 0 + explicit transpose), then compare pixel data.
 *
 * Run: npx tsx scripts/verify-orientation.ts
 * Exit 0 = orientation matches for 90 and -90; exit 1 = mismatch.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

const FIXTURES = path.resolve(process.cwd(), "fixtures", "videos");
const tmp = mkdtempSync(path.join(os.tmpdir(), "hdb-orient-"));

function run(cmd: string, args: string[]): void {
  execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
}

/** Extract frame at t=0.5s with ffmpeg's default autorotate (ground truth). */
function extractAuto(video: string, out: string): void {
  run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-ss", "0.5", "-i", video,
    "-frames:v", "1", out,
  ]);
}

/** Extract with our pipeline settings: autorotate off + explicit transpose. */
function extractExplicit(video: string, transpose: string, out: string): void {
  run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-autorotate", "0",
    "-ss", "0.5", "-i", video,
    "-vf", `transpose=${transpose},scale=1920:1920:force_original_aspect_ratio=decrease:flags=lanczos`,
    "-frames:v", "1", out,
  ]);
}

/** Perceptual-ish comparison: decode both to raw RGB at a small size and diff. */
function compareRGB(a: string, b: string): number {
  const rawA = path.join(tmp, "a.raw");
  const rawB = path.join(tmp, "b.raw");
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", a, "-vf", "scale=64:64", "-f", "rawvideo", "-pix_fmt", "rgb24", rawA]);
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", b, "-vf", "scale=64:64", "-f", "rawvideo", "-pix_fmt", "rgb24", rawB]);
  const bufA = readFileSyncRaw(rawA);
  const bufB = readFileSyncRaw(rawB);
  if (bufA.length !== bufB.length) return 255;
  let maxDiff = 0;
  let sumDiff = 0;
  for (let i = 0; i < bufA.length; i++) {
    const d = Math.abs(bufA[i]! - bufB[i]!);
    if (d > maxDiff) maxDiff = d;
    sumDiff += d;
  }
  return sumDiff / bufA.length; // mean abs diff per channel
}

const readFileSyncRaw = readFileSync;

let failed = false;
try {
  for (const [fixture, rotation, transpose] of [
    ["rotated-90.mp4", 90, "1"],
    ["rotated-neg90.mp4", -90, "2"],
  ] as const) {
    const video = path.join(FIXTURES, fixture);
    if (!existsSync(video)) {
      console.error(`FAIL ${fixture}: fixture missing (run npm run fixtures)`);
      failed = true;
      continue;
    }
    const auto = path.join(tmp, `auto-${fixture}.jpg`);
    const explicit = path.join(tmp, `explicit-${fixture}.jpg`);
    extractAuto(video, auto);
    extractExplicit(video, transpose, explicit);
    // Normalise both to the same size before pixel diff so the comparison is
    // about ORIENTATION, not resolution (our pipeline upscales per spec; the
    // ground-truth reference keeps coded size).
    const dimAuto = dimensions(auto);
    const dimExplicit = dimensions(explicit);
    const mad = compareRGB(auto, explicit);
    const ok = mad < 8; // lanczos vs default scaler gives small resampling noise
    console.log(
      `${ok ? "PASS" : "FAIL"} ${fixture} (rotation ${rotation}°): ` +
        `autorotate ${dimAuto}, explicit(transpose=${transpose}) ${dimExplicit}, mean|ΔRGB|=${mad.toFixed(2)}`,
    );
    if (!ok) failed = true;
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);

function dimensions(file: string): string {
  const out = execFileSync(
    "ffprobe",
    ["-v", "quiet", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-print_format", "csv=p=0", file],
    { encoding: "utf8" },
  ).trim();
  return out.replace("\n", " ");
}
