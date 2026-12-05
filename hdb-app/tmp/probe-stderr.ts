import { runProcess } from "../src/analysis.js";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
const outDir = mkdtempSync(path.join(os.tmpdir(), "ex-"));
const res = await runProcess("ffmpeg", [
  "-hide_banner","-nostdin","-v","info","-autorotate","0",
  "-i","fixtures/videos/rotated-90.mp4",
  "-vf","transpose=1,scale=w=1920:h=1920:force_original_aspect_ratio=decrease:flags=lanczos,select='isnan(prev_selected_t)+gte(t\\,prev_selected_t+0.500000)',showinfo",
  "-fps_mode","passthrough","-q:v","2","-frames:v","20",
  "-nostats",
  path.join(outDir,"f%08d.jpg"),
], { timeoutSeconds: 60, maxOutputBytes: 8_000_000 });
console.log("code", res.code, "stderrLen", res.stderr.length);
console.log(res.stderr.slice(0, 1500));
