/** Shared per-frame presentation for recorded inspections and future live feeds. */
export interface FrameThumbnail {
  frameId: string;
  timestampMs: number;
  assessment: "assessable" | "unassessed";
  reason: string;
  evidenceDataUrl?: string;
}

interface FrameResult {
  frames: Array<{ frameId: string; timestampMs: number; evidenceDataUrl?: string }>;
  frameAssessments?: Array<{
    frameId: string;
    qualityDecision: string;
    routing?: { categories?: Array<{ decision: string }> };
  }>;
}

const escape = (value: string): string => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Reports embed image bytes only, never temporary server URLs or active content. */
export function safeFrameImage(value?: string): string | undefined {
  return value && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(value) ? value : undefined;
}

export function frameThumbnails(result: FrameResult, evidence = new Map<string, string>()): FrameThumbnail[] {
  const assessments = new Map((result.frameAssessments ?? []).map((a) => [a.frameId, a]));
  return result.frames.map((frame) => {
    const answer = assessments.get(frame.frameId);
    const categoryMissing = answer?.routing?.categories?.some((c) => c.decision === "unassessed");
    const assessable = answer?.qualityDecision === "assessable" && !categoryMissing;
    return {
      frameId: frame.frameId,
      timestampMs: frame.timestampMs,
      assessment: assessable ? "assessable" : "unassessed",
      reason: !answer ? "No completed assessment" : categoryMissing ? "Some category answers unassessed" : assessable ? "Usable sampled surface; not an all-clear" : "Quality insufficient or assessment incomplete",
      evidenceDataUrl: safeFrameImage(evidence.get(frame.frameId) ?? frame.evidenceDataUrl),
    };
  });
}

export const FRAME_GALLERY_CSS = `
.frame-gallery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;margin:12px 0}
.frame-thumbnail{margin:0;border:2px solid #935b00;border-radius:8px;padding:8px;background:#fff8e8;color:#352c1d;break-inside:avoid;font:inherit;text-align:left}
.frame-thumbnail.assessable{border-color:#176345;background:#ecf8f0;color:#153e2b}
.frame-thumbnail img{display:block;width:100%;height:150px;object-fit:contain;background:#16212b;border-radius:4px}
.frame-thumbnail .frame-image-missing{display:flex;height:150px;align-items:center;padding:8px;background:#edf0f3;color:#495365}
.frame-thumbnail figcaption,.frame-thumbnail .frame-caption{display:block;font-size:12px;line-height:1.5;margin-top:6px}
.frame-thumbnail strong{display:block}.frame-thumbnail .frame-reason{display:block;font-size:11px}
button.frame-thumbnail{cursor:pointer}button.frame-thumbnail:focus-visible{outline:3px solid #245fbd;outline-offset:3px}
@media print{.frame-gallery-grid{grid-template-columns:repeat(4,minmax(0,1fr))}.frame-thumbnail img{height:130px}}
`;

export function frameGalleryHtml(frames: FrameThumbnail[], interactive = false): string {
  const tag = interactive ? "button" : "figure";
  return `<section class="frame-gallery" aria-label="Sampled source frames"><h2>Sampled source frames</h2><p>Green: assessable. Amber: unassessed or incomplete. These are sampled moments, not the percentage of the property inspected. Frame images are separate from kept findings.</p><div class="frame-gallery-grid">${frames.map((f) => {
    const image = safeFrameImage(f.evidenceDataUrl);
    const time = `${(f.timestampMs / 1000).toFixed(3)} s`;
    return `<${tag} class="frame-thumbnail ${f.assessment}" data-frame-id="${escape(f.frameId)}" data-time-ms="${f.timestampMs}"${interactive ? ' type="button"' : ""}>${image ? `<img src="${escape(image)}" alt="Source frame at ${time}" loading="lazy" />` : '<span class="frame-image-missing">Image unavailable — retain the source clip</span>'}<${interactive ? "span" : "figcaption"} class="frame-caption">${time}<strong>${f.assessment === "assessable" ? "Assessable" : "Unassessed"}</strong><span class="frame-reason">${escape(f.reason)}</span></${interactive ? "span" : "figcaption"}></${tag}>`;
  }).join("")}</div></section>`;
}
