/* ==========================================================================
 * JioSync — Accessible participant colour helpers
 * ---------------------------------------------------------------------------
 * Server-supplied participant colours can be bright pastels (e.g. #3fb8a4,
 * #f2705f, #e8a838) that fail WCAG AA (4.5:1) both as text on white and as
 * avatar backgrounds under white initials. These deterministic helpers
 * preserve each participant's hue family while guaranteeing >= 4.8:1 contrast.
 * ========================================================================== */

function parseHex(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  return null;
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(lumA: number, lumB: number): number {
  const light = Math.max(lumA, lumB);
  const dark = Math.min(lumA, lumB);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Darkens a hex colour until it achieves at least `minRatio` contrast against
 * pure white (#ffffff), preserving the original RGB hue ratios.
 */
function darkenForWhiteContrast(hex: string, minRatio: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return '#134e4a';
  if (contrastRatio(1, relLuminance(rgb)) >= minRatio) return hex;

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const scaled: [number, number, number] = [rgb[0] * mid, rgb[1] * mid, rgb[2] * mid];
    if (contrastRatio(1, relLuminance(scaled)) >= minRatio) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return toHex(rgb[0] * lo, rgb[1] * lo, rgb[2] * lo);
}

/** Accessible foreground colour for participant names on warm paper / white. */
export function readableParticipantInk(hex: string): string {
  return darkenForWhiteContrast(hex, 5.1);
}

/** Accessible avatar fill colour under crisp white/paper initials. */
export function readableAvatarBg(hex: string): string {
  return darkenForWhiteContrast(hex, 4.9);
}
