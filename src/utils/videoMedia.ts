/**
 * Client-side video media utilities — browser Canvas keyframe capture and
 * measurement scaling helpers for the Agak-Agak heirloom recipe card.
 *
 * The server extracts crisp keyframes with ffmpeg when available; these
 * helpers keep the app fully functional locally (or in any browser) by
 * capturing keyframes straight from an attached `<video>` element.
 */

/** Nicely-rendered vulgar fractions for common cook quantities. */
const FRACTION_GLYPHS: ReadonlyArray<readonly [value: number, glyph: string]> = [
  [0.125, '⅛'],
  [0.25, '¼'],
  [0.333, '⅓'],
  [0.5, '½'],
  [0.667, '⅔'],
  [0.75, '¾'],
];

/** Metric equivalents (ml) for volume units that deserve a parenthetical. */
const ML_PER_UNIT: Readonly<Record<string, number>> = {
  tbsp: 15,
  tsp: 5,
  cup: 240,
  cups: 240,
};

/** Units that are already plural or invariant — never auto-pluralized. */
const INVARIANT_UNITS: ReadonlySet<string> = new Set([
  'tbsp',
  'tsp',
  'g',
  'kg',
  'ml',
  'l',
  'oz',
  'cloves',
]);

/**
 * Formats non-negative seconds as `MM:SS` (e.g. 75 -> "01:15", 8 -> "00:08").
 */
export function formatTimestamp(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Formats a numeric quantity the way a home cook writes it: vulgar fractions
 * for the common ones (½, ¼, ¾, ⅓, ⅔, ⅛), otherwise up to one decimal place
 * with no trailing `.0`.
 */
function formatQuantity(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const whole = Math.floor(value);
  const frac = value - whole;
  for (const [glyphValue, glyph] of FRACTION_GLYPHS) {
    if (Math.abs(frac - glyphValue) < 0.02) {
      return whole > 0 ? `${whole}${glyph}` : glyph;
    }
  }
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function pluralizeUnit(unit: string, amount: number): string {
  if (amount === 1) return unit;
  if (unit.endsWith('s') || INVARIANT_UNITS.has(unit.toLowerCase())) return unit;
  if (unit.toLowerCase().endsWith('s')) return unit;
  return `${unit}s`;
}

/**
 * Scales a calibrated ingredient amount by `factor` (servings multiplier).
 *
 * Returns the supplied `fallback` string whenever scaling is impossible or
 * unnecessary (`numericAmount` missing/non-finite, or `factor === 1`).
 * Otherwise renders a clean human quantity, e.g. `1½ tbsp (~22 ml)` when a
 * metric equivalent is meaningful for the unit.
 */
export function scaleAmount(
  numericAmount: number | undefined,
  unit: string | undefined,
  factor: number,
  fallback: string,
): string {
  if (numericAmount === undefined || !Number.isFinite(numericAmount)) return fallback;
  if (!Number.isFinite(factor) || factor === 1) return fallback;

  const scaled = numericAmount * factor;
  const quantity = formatQuantity(scaled);

  if (unit === undefined || unit.trim() === '') return quantity;

  const unitLabel = pluralizeUnit(unit.trim(), scaled);
  const base = `${quantity} ${unitLabel}`;

  const mlPerUnit = ML_PER_UNIT[unit.trim().toLowerCase()];
  if (mlPerUnit !== undefined) {
    const ml = scaled * mlPerUnit;
    const mlLabel = ml >= 10 ? String(Math.round(ml)) : ml.toFixed(1);
    return `${base} (~${mlLabel} ml)`;
  }
  return base;
}

interface WaitForEventOptions {
  event: string;
  timeoutMs: number;
}

function waitForEvent(el: HTMLVideoElement, { event, timeoutMs }: WaitForEventOptions): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      el.removeEventListener(event, onEvent);
      el.removeEventListener('error', onError);
      window.clearTimeout(timer);
    };
    const onEvent = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error(`video error while waiting for ${event}`));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`timeout waiting for ${event}`));
    }, timeoutMs);
    el.addEventListener(event, onEvent);
    el.addEventListener('error', onError);
  });
}

/**
 * Captures JPEG keyframes from a video URL entirely in the browser using a
 * detached `<video>` + `<canvas>` pipeline. Designed to *never* throw:
 * CORS taint, codec issues, or network hiccups yield a partial (possibly
 * empty) map instead of a rejected promise.
 *
 * - Waits up to 8s for `loadedmetadata`.
 * - Deduplicates timestamps and clamps each to `[0.1, duration - 0.1]`.
 * - Seeks sequentially (3s per-frame timeout) and draws at most 640px wide.
 *
 * @returns map of original timestamp (sec) -> JPEG data URL
 */
export async function extractKeyframesFromVideo(
  videoUrl: string,
  timestampsSec: number[],
): Promise<Record<number, string>> {
  const result: Record<number, string> = {};
  if (!videoUrl || !Array.isArray(timestampsSec) || timestampsSec.length === 0) {
    return result;
  }

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  try {
    await waitForEvent(video, { event: 'loadedmetadata', timeoutMs: 8000 });

    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const maxSeek = Math.max(0.1, duration - 0.1);

    const sourceWidth = video.videoWidth || 640;
    const sourceHeight = video.videoHeight || 360;
    const scale = Math.min(1, 640 / sourceWidth);
    const canvasWidth = Math.max(1, Math.round(sourceWidth * scale));
    const canvasHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return result;

    const unique = [...new Set(timestampsSec.filter((t) => Number.isFinite(t)))].sort((a, b) => a - b);

    for (const ts of unique) {
      const clamped = Math.min(Math.max(ts, 0.1), maxSeek);
      try {
        video.currentTime = clamped;
        await waitForEvent(video, { event: 'seeked', timeoutMs: 3000 });
        ctx.drawImage(video, 0, 0, canvasWidth, canvasHeight);
        result[ts] = canvas.toDataURL('image/jpeg', 0.82);
      } catch {
        // Skip this frame — CORS/codec/timeout; keep whatever we captured.
        continue;
      }
    }
  } catch {
    // Metadata load failed (CORS, codec, network) — return what we have.
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // best-effort cleanup
    }
  }

  return result;
}