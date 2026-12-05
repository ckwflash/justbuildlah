/**
 * ffmpeg/ffprobe media helpers — keyframe JPEG + per-step voice clip extraction.
 * Degrades gracefully (returns inputs unchanged) when ffmpeg is absent,
 * in which case the browser client captures keyframes via <canvas>.
 */
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { RecipeStep } from '../../shared/types';

const execFileAsync = promisify(execFile);

let ffmpegAvailable: Promise<boolean> | null = null;

export function checkFfmpeg(): Promise<boolean> {
  if (!ffmpegAvailable) {
    ffmpegAvailable = execFileAsync('ffmpeg', ['-version'])
      .then(() => true)
      .catch(() => false);
  }
  return ffmpegAvailable;
}

export async function probeVideoDuration(videoPath: string): Promise<number | undefined> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      videoPath,
    ], { timeout: 15_000 });
    const duration = Number.parseFloat(stdout.trim());
    return Number.isFinite(duration) && duration > 0 ? duration : undefined;
  } catch {
    return undefined;
  }
}

function sanitizeRecipeId(recipeId: string): string {
  // Recipe IDs are nanoid(10) or sample ids; be strict anyway (no shell, but no traversal either).
  return recipeId.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Extract a JPEG keyframe and an MP3 voice clip for every step.
 * Per-step failures are swallowed so one bad timestamp never kills analysis.
 */
export async function extractStepMedia(
  videoPath: string,
  recipeId: string,
  steps: RecipeStep[]
): Promise<RecipeStep[]> {
  if (!(await checkFfmpeg())) return steps;

  const safeId = sanitizeRecipeId(recipeId);
  const mediaDir = path.resolve('data/uploads/media', safeId);
  await mkdir(mediaDir, { recursive: true });

  for (const step of steps) {
    const n = step.stepNumber;
    const keyframePath = path.join(mediaDir, `step-${n}.jpg`);
    const voicePath = path.join(mediaDir, `voice-${n}.mp3`);

    try {
      // Keyframe at peak action moment — safe numeric args, no shell interpolation.
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss', String(step.keyframeSec),
        '-i', videoPath,
        '-frames:v', '1',
        '-q:v', '3',
        keyframePath,
      ], { timeout: 30_000 });
      step.keyframeUrl = `/uploads/media/${safeId}/step-${n}.jpg`;
    } catch (err) {
      console.warn(`[media] keyframe extraction failed for step ${n}: ${(err as Error).message}`);
    }

    try {
      const startSec = step.startSec;
      const endSec = Math.max(step.endSec, step.startSec + 1);
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss', String(startSec),
        '-to', String(endSec),
        '-i', videoPath,
        '-vn',
        '-q:a', '4',
        voicePath,
      ], { timeout: 30_000 });
      step.voiceClipUrl = `/uploads/media/${safeId}/voice-${n}.mp3`;
    } catch (err) {
      console.warn(`[media] voice clip extraction failed for step ${n}: ${(err as Error).message}`);
    }
  }

  return steps;
}