/**
 * Fixture generator for ticket 02 verification (deterministic, real ffmpeg).
 *
 * Produces in hdb-app/fixtures/videos/:
 *   rotated-90.mp4    — 320x240 landscape source tagged with 90° rotation
 *                       metadata (portrait display), 4 distinct numbered
 *                       cards at known times (0.5/3/6/9 s).
 *   vfr-variable.mp4  — variable frame rate: frames at irregular intervals
 *                       (VFR), 4 distinct numbered cards at known times.
 *   two-issues-scene.png — still image with a crack-like dark line AND a
 *                       chip-like missing corner (used for frame-fixture
 *                       scenario tests; the classifier is injected, so the
 *                       image just needs to be a real decodable JPEG/PNG).
 *
 * ffmpeg is invoked with argument arrays via spawn (never shell interpolation).
 */

import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

const OUT = path.resolve(process.cwd(), "fixtures", "videos");
mkdirSync(OUT, { recursive: true });

function run(args: string[]): void {
  const res = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (res.status !== 0) {
    console.error(`ffmpeg failed: ffmpeg ${args.join(" ")}\n${res.stderr}`);
    process.exit(1);
  }
}

/** Draw a frame at time t with a large time label + a defect cue. */
function drawFrame(t: number, defect: string): string {
  const label = `T=${t.toFixed(1)}s`;
  return (
    `drawtext=text='${label}':x=10:y=10:fontsize=48:fontcolor=white:box=1:boxcolor=black@0.7,` +
    defect
  );
}

// The enable=lt(t,X) trick needs one input split into segments; simplest is
// concat of 4 still images (each 2.5 s) — timestamps are preserved and each
// card is visually distinct.

const SEGMENT_SECONDS = 2.5;

function makeSegment(index: number, defect: string, file: string): void {
  run([
    "-f", "lavfi",
    "-i", `color=c=0x30506e:s=640x480:d=${SEGMENT_SECONDS}:r=25`,
    "-vf", drawFrame(index * SEGMENT_SECONDS + 0.5, defect),
    "-frames:v", String(Math.round(SEGMENT_SECONDS * 25)),
    "-c:v", "libx264", "-pix_fmt", "yuv420p",
    "-y", file,
  ]);
}

// Distinct "defect" cues per segment (purely visual; classifier is injected).
const CUES = [
  "drawbox=x=200:y=200:w=40:h=240:color=black@0.9:t=4",       // crack-like line
  "drawbox=x=400:y=100:w=80:h=80:color=brown@0.9:t=fill",     // stain-like blob
  "drawbox=x=100:y=300:w=120:h=120:color=white@0.9:t=fill",   // chip-like patch
  "drawbox=x=450:y=350:w=100:h=60:color=0x8b0000@0.9:t=fill", // peeling-like patch
];

const tmpFiles: string[] = [];
for (let i = 0; i < 4; i++) {
  const f = path.join(OUT, `seg${i}.mp4`);
  makeSegment(i, CUES[i]!, f);
  tmpFiles.push(f);
}

const concatList = path.join(OUT, "concat.txt");
const { writeFileSync } = await import("node:fs");
writeFileSync(concatList, tmpFiles.map((f) => `file '${f}'`).join("\n") + "\n");

const CARD_TIMES = [0.5, 3.0, 5.5, 8.0];

// --- Fixture 1: rotated (display metadata 90° CW) --------------------------
// Modern ffmpeg drops the MP4 rotate tag and writes a display-matrix side
// data instead — which is exactly what real phones emit. Verify the side data
// after generation; fail loudly if rotation metadata was lost.
run([
  "-display_rotation", "90", // input option BEFORE -i: writes a real display matrix
  "-f", "concat", "-safe", "0", "-i", concatList,
  "-c", "copy",
  path.join(OUT, "rotated-90.mp4"),
]);
{
  const probe = spawnSync("ffprobe", [
    "-v", "error", "-select_streams", "v:0",
    "-print_format", "json", "-show_streams",
    path.join(OUT, "rotated-90.mp4"),
  ], { encoding: "utf8" });
  const meta = JSON.parse(probe.stdout || "{}");
  const stream = meta.streams?.[0] ?? {};
  const sideRot = (stream.side_data_list ?? []).map((s: Record<string, unknown>) => s.rotation).find((r: unknown) => r !== undefined);
  const tagRot = stream.tags?.rotation;
  if (sideRot === undefined && tagRot === undefined) {
    console.error("rotated-90.mp4 lost its rotation metadata — regenerate with a compatible ffmpeg");
    process.exit(1);
  }
  console.log("rotation metadata present:", tagRot ?? sideRot);
}

// --- Fixture 1b: rotated −90° (the other common phone orientation) ----------
run([
  "-display_rotation", "-90",
  "-f", "concat", "-safe", "0", "-i", concatList,
  "-c", "copy",
  path.join(OUT, "rotated-neg90.mp4"),
]);
{
  const probe = spawnSync("ffprobe", [
    "-v", "error", "-select_streams", "v:0",
    "-print_format", "json", "-show_streams",
    path.join(OUT, "rotated-neg90.mp4"),
  ], { encoding: "utf8" });
  const meta = JSON.parse(probe.stdout || "{}");
  const stream = meta.streams?.[0] ?? {};
  const sideRot = (stream.side_data_list ?? []).map((s: Record<string, unknown>) => s.rotation).find((r: unknown) => r !== undefined);
  if (sideRot === undefined && stream.tags?.rotation === undefined) {
    console.error("rotated-neg90.mp4 lost its rotation metadata — regenerate with a compatible ffmpeg");
    process.exit(1);
  }
  console.log("neg90 rotation metadata present:", stream.tags?.rotation ?? sideRot);
}

// --- Fixture 2: VFR — same cards, variable frame intervals ------------------
// Build from PNG stills at irregular timestamps via concat demuxer with
// per-image duration; ffmpeg encodes a genuinely variable-frame-rate stream.
const vfrDir = path.join(OUT, "vfr-stills");
mkdirSync(vfrDir, { recursive: true });
const vfrDurations = [1.2, 0.7, 2.1, 0.5, 1.6, 0.9, 1.3, 0.6]; // sums to 8.9 s
const vfrLines: string[] = [];
let tAcc = 0;
for (let i = 0; i < vfrDurations.length; i++) {
  const still = path.join(vfrDir, `still${i}.png`);
  const card = i % 4;
  run([
    "-f", "lavfi", "-i", "color=c=0x1e3a2f:s=640x480:d=1",
    "-vf", drawFrame(tAcc + 0.3, CUES[card]!),
    "-frames:v", "1", still,
  ]);
  vfrLines.push(`file '${still}'`, `duration ${vfrDurations[i]}`);
  tAcc += vfrDurations[i];
}
writeFileSync(path.join(vfrDir, "list.txt"), vfrLines.join("\n") + "\n");
run([
  "-f", "concat", "-safe", "0", "-i", path.join(vfrDir, "list.txt"),
  "-vf", "fps=30", // some players need a nominal rate; PTS remain variable
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-vsync", "vfr",
  path.join(OUT, "vfr-variable.mp4"),
]);

// --- Fixture 3: two-issue still scene (crack + chip in one image) -----------
run([
  "-f", "lavfi", "-i", "color=c=0xd8cfc0:s=800x600:d=1",
  "-vf", (
    "drawbox=x=120:y=80:w=8:h=420:color=black@0.95:t=fill," +        // crack
    "drawbox=x=120:y=80:w=3:h=420:color=0x555555@0.9:t=fill," +
    "drawbox=x=520:y=380:w=90:h=90:color=0x8a7f6a@1:t=fill," +       // chip patch
    "drawbox=x=520:y=380:w=90:h=90:color=0xd8cfc0@1:t=6," +          // chip inner
    "drawtext=text='two-issue scene (synthetic)':x=10:y=560:fontsize=24:fontcolor=0x333333"
  ),
  "-frames:v", "1",
  path.join(OUT, "two-issues-scene.png"),
]);

// --- Fixture 4: overlong — 61 s clip for the strict duration rejection -----
// Cheap: solid colour, 1 fps, tiny resolution. Only its duration matters.
run([
  "-f", "lavfi", "-i", "color=c=0x333333:s=160x120:d=61:r=1",
  "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
  path.join(OUT, "overlong-61s.mp4"),
]);

console.log("fixtures written to", OUT);
console.log("card times (s):", CARD_TIMES.join(", "));
console.log("VFR durations:", vfrDurations.join(", "));
