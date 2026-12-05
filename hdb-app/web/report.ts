/**
 * HDB Checker — AI-assisted draft report builder (ticket 04).
 *
 * Produces a print-friendly HTML report (Save as PDF via browser printing)
 * and a downloadable JSON report. Strict rules:
 * - Only KEPT findings enter the kept-findings section, with their images,
 *   source timestamps, area/date/filename/notes/limitations.
 * - Pending and dismissed counts appear in the summary WITHOUT details.
 * - An empty kept list produces an explicit "no findings were kept" summary
 *   that retains limitations — NEVER "defect-free", never an HDB-accepted
 *   claim.
 * - The report identifies itself as an AI-assisted draft, separates
 *   observations from possible causes, and never claims HDB acceptance.
 * - All owner/model strings are HTML-escaped before interpolation; image
 *   sources are actual evidence data URLs only (no fake thumbnails, no
 *   process-local /api/frame URLs in the exported file).
 */

import type { OwnerFindingRecord, ReviewState } from "./review-store.js";
import { FRAME_GALLERY_CSS, frameGalleryHtml, safeFrameImage, type FrameThumbnail } from "./frame-gallery.js";

/** Local view of the immutable Finding (plus the 03b description, optional). */
export interface ReportFindingInput {
  findingKey: string;
  runId: string;
  findingId: string;
  origin: "ai" | "owner";
  category: string;
  timestampMs: number;
  route?: string;
  pPositive?: number;
  /** Model/03b observation (ai) or template fallback; owner edit wins. */
  observation?: string;
  tentativeLocation?: string;
  alternativeExplanation?: string;
  nextCheck?: string;
  outcome?: string;
  descriptionSource?: "model" | "template";
  /** Owner overrides (from OwnerFindingRecord). */
  state: ReviewState;
  ownerLocation?: string;
  ownerNotes?: string;
  ownerObservation?: string;
  /** Evidence: data URL of the actual evidence image (required for kept AI findings). */
  evidenceDataUrl?: string;
}

export interface ReportSummary {
  frameGallery?: FrameThumbnail[];
  inspectionId: string;
  areaLabel: string;
  sourceFilename: string;
  createdAtIso: string;
  runId: string;
  adapterName?: string;
  status: string;
  limitations: {
    message?: string;
    emptyResultReason?: string;
    categories: string[];
    unassessedRangesMs?: Array<{ startMs: number; endMs: number }>;
  };
  coverage?: { samplesPlanned: number; samplesExtracted: number; samplesClassified: number };
  counts: { kept: number; pending: number; dismissed: number; unassessedAnswers?: number };
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-SG", { year: "numeric", month: "long", day: "numeric" });
}

export function formatTimestamp(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function escapeHtml(s: string | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const REPORT_HEADER_NOTE =
  "This is an AI-assisted DRAFT inspection report generated from a video recording. " +
  "It is NOT a professional inspection and has NOT been reviewed or accepted by HDB or any qualified inspector. " +
  "Each item below is a tentative visible observation for you to verify in person — it may be wrong. " +
  "Possible causes are separated from observations because the video does not establish causes.";

const EMPTY_KEPT_NOTE =
  "No findings were kept in this draft. This does NOT mean the property is defect-free: the automated " +
  "review only samples moments from the clip, can miss small or briefly visible issues, and does not assess " +
  "structural, electrical or concealed conditions. Review the limitations below and inspect the areas in person.";

export function reportJson(summary: ReportSummary, kept: ReportFindingInput[]): unknown {
  return {
    reportType: "hdb-checker-ai-assisted-draft",
    generatedAtIso: new Date().toISOString(),
    inspection: {
      inspectionId: summary.inspectionId,
      areaLabel: summary.areaLabel,
      sourceFilename: summary.sourceFilename,
      createdAtIso: summary.createdAtIso,
      analysisRunId: summary.runId,
      adapter: summary.adapterName,
      analysisStatus: summary.status,
    },
    summary: {
      keptCount: summary.counts.kept,
      pendingCount: summary.counts.pending,
      dismissedCount: summary.counts.dismissed,
      note:
        summary.counts.kept === 0
          ? EMPTY_KEPT_NOTE
          : "Counts include only findings the owner explicitly kept. Pending and dismissed findings are counted but their details are not included.",
    },
    limitations: summary.limitations,
    coverage: summary.coverage,
    sampledFrames: (summary.frameGallery ?? []).map((frame) => ({ ...frame, evidenceDataUrl: safeFrameImage(frame.evidenceDataUrl) })),
    keptFindings: kept.map((f) => ({
      findingId: f.findingId,
      origin: f.origin,
      category: f.category,
      timestampMs: f.timestampMs,
      timestamp: formatTimestamp(f.timestampMs),
      observation: f.ownerObservation || f.observation || "(no observation text)",
      location: f.ownerLocation || f.tentativeLocation || "(unspecified)",
      possibleCausesOrAlternatives: f.alternativeExplanation,
      suggestedNextCheck: f.nextCheck,
      modelEvidenceOutcome: f.outcome,
      descriptionSource: f.descriptionSource,
      ownerNotes: f.ownerNotes,
      route: f.route,
      pPositive: f.pPositive,
      evidence: f.evidenceDataUrl
        ? { dataUrl: f.evidenceDataUrl, timestampMs: f.timestampMs }
        : { note: "evidence image unavailable" },
    })),
  };
}

export function reportHtml(summary: ReportSummary, kept: ReportFindingInput[]): string {
  const counts = summary.counts;
  const keptBlocks = kept
    .map((f, i) => {
      const observation = f.ownerObservation || f.observation || "(no observation text recorded)";
      const location = f.ownerLocation || f.tentativeLocation || "unspecified — add the location you recognise";
      const originLabel = f.origin === "owner" ? "Added by owner" : "AI-flagged (draft)";
      const outcomeLine =
        f.outcome && f.descriptionSource === "model"
          ? `<p class="outcome">Evidence assessment (model): ${escapeHtml(f.outcome)} — treated as a tentative view, not a verdict.</p>`
          : "";
      const img = f.evidenceDataUrl
        ? `<img class="evidence" src="${f.evidenceDataUrl}" alt="Evidence frame at ${formatTimestamp(f.timestampMs)}" />`
        : `<div class="evidence-missing">Evidence image unavailable for this finding.</div>`;
      const alternatives = f.alternativeExplanation
        ? `<p class="alt"><span>Possible alternative / cause to rule out:</span> ${escapeHtml(f.alternativeExplanation)}</p>`
        : "";
      const nextCheck = f.nextCheck
        ? `<p class="alt"><span>Suggested next check:</span> ${escapeHtml(f.nextCheck)}</p>`
        : "";
      const notes = f.ownerNotes ? `<p class="notes"><span>Owner notes:</span> ${escapeHtml(f.ownerNotes)}</p>` : "";
      return `
  <section class="finding">
    <h3>${i + 1}. ${escapeHtml(categoryLabel(f.category))} — ${formatTimestamp(f.timestampMs)}${f.timestampMs % 1000 ? "." + String(f.timestampMs % 1000).padStart(3, "0") : ""}</h3>
    <p class="origin">${originLabel}${f.route ? ` · route: ${escapeHtml(f.route.replace(/_/g, " "))}` : ""}</p>
    ${outcomeLine}
    <p class="obs"><span>Observation:</span> ${escapeHtml(observation)}</p>
    <p class="obs"><span>Location:</span> ${escapeHtml(location)}</p>
    ${alternatives}
    ${nextCheck}
    ${notes}
    ${img}
    <p class="meta">Source timestamp ${formatTimestamp(f.timestampMs)} (${f.timestampMs} ms) · area: ${escapeHtml(summary.areaLabel)} · inspection date: ${formatDate(summary.createdAtIso)} · source file: ${escapeHtml(summary.sourceFilename)}</p>
  </section>`;
    })
    .join("\n");

  const keptSection = keptBlocks
    ? keptBlocks
    : `<section class="empty-kept"><p><b>${escapeHtml(EMPTY_KEPT_NOTE)}</b></p></section>`;

  const ranges = (summary.limitations.unassessedRangesMs ?? [])
    .map((r) => `${formatTimestamp(r.startMs)}–${formatTimestamp(r.endMs)}`)
    .join(", ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>HDB Checker — AI-assisted draft report (kept findings)</title>
<style>
  ${FRAME_GALLERY_CSS}
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; color: #1c2b3a; line-height: 1.5; }
  .page { max-width: 800px; margin: 0 auto; padding: 28px 24px 64px; }
  .draft-banner { background: #fff6e0; border: 2px solid #d8a419; border-radius: 8px; padding: 12px 16px; font-size: 0.9rem; margin-bottom: 20px; }
  h1 { font-size: 1.3rem; margin: 0 0 2px; }
  h2 { font-size: 1.05rem; margin: 24px 0 8px; border-bottom: 1px solid #d7dee6; padding-bottom: 4px; }
  h3 { font-size: 0.98rem; margin: 18px 0 6px; }
  .meta-grid { font-size: 0.88rem; color: #444; }
  .summary-box { background: #f2f6fa; border: 1px solid #d7dee6; border-radius: 8px; padding: 12px 16px; font-size: 0.9rem; }
  .finding { border: 1px solid #d7dee6; border-radius: 8px; padding: 12px 16px; margin: 14px 0; break-inside: avoid; }
  .obs span, .alt span, .notes span { font-weight: 600; }
  .origin { color: #5b6b7c; font-size: 0.8rem; margin: 2px 0; }
  .outcome { color: #5b6b7c; font-size: 0.82rem; font-style: italic; }
  .evidence { max-width: 100%; max-height: 420px; border: 1px solid #ccc; border-radius: 6px; margin-top: 8px; }
  .evidence-missing { color: #a8681c; font-size: 0.85rem; margin-top: 8px; }
  .meta { color: #5b6b7c; font-size: 0.75rem; margin-top: 8px; }
  .empty-kept { background: #fdf3e4; border: 1px solid #ecd8b4; border-radius: 8px; padding: 14px 18px; }
  .limitations li { font-size: 0.86rem; margin: 4px 0; }
  footer { color: #5b6b7c; font-size: 0.78rem; margin-top: 32px; border-top: 1px solid #d7dee6; padding-top: 10px; }
  @media print { .page { padding: 0; } .finding { break-inside: avoid; } }
</style>
</head>
<body>
<div class="page">
  <div class="draft-banner">${escapeHtml(REPORT_HEADER_NOTE)}</div>
  <h1>AI-assisted draft inspection report</h1>
  <p class="meta-grid">
    Area: <b>${escapeHtml(summary.areaLabel)}</b> ·
    Inspection date: ${formatDate(summary.createdAtIso)} ·
    Source file: ${escapeHtml(summary.sourceFilename)} ·
    Analysis run: <span style="font-family:monospace">${escapeHtml(summary.runId)}</span>
  </p>

  <h2>Summary</h2>
  <div class="summary-box">
    <p><b>${counts.kept}</b> finding${counts.kept === 1 ? "" : "s"} kept in this draft ·
       <b>${counts.pending}</b> still pending review ·
       <b>${counts.dismissed}</b> dismissed by the owner.</p>
    <p>Pending and dismissed items are counted only — their details are not part of this kept-findings report.
       Kept status means the owner wants the item discussed; it is not a professional certification and not an HDB acceptance.</p>
  </div>

  <h2>Kept findings</h2>
  ${keptSection}

  ${frameGalleryHtml(summary.frameGallery ?? [])}

  <h2>Analysis limitations</h2>
  <ul class="limitations">
    ${summary.limitations.message ? `<li>${escapeHtml(summary.limitations.message)}</li>` : ""}
    ${summary.limitations.emptyResultReason ? `<li>${escapeHtml(summary.limitations.emptyResultReason)}</li>` : ""}
    <li>Categories assessed: ${escapeHtml(summary.limitations.categories.join(", ") || "none")} — visible appearance only; severity, cause, compliance and safety are not assessed.</li>
    ${ranges ? `<li>Unassessed time ranges: ${escapeHtml(ranges)} — these moments were not evaluated at all.</li>` : ""}
    ${summary.coverage ? `<li>Frame coverage: ${summary.coverage.samplesClassified} of ${summary.coverage.samplesExtracted} extracted frames classified (${summary.coverage.samplesPlanned} planned at 2 fps) — sampling is not complete coverage.</li>` : ""}
  </ul>

  <footer>
    Generated by HDB Checker (AI-assisted draft) from the owner's own recording. Observations and possible causes are
    separated throughout. No statement in this report is a claim that HDB has accepted, recognised or agreed to address any issue.
    Discuss the kept items with your Building Service Centre or contractor and verify each one in person.
  </footer>
</div>
</body>
</html>`;
}

function categoryLabel(category: string): string {
  const labels: Record<string, string> = {
    visible_crack: "Possible visible crack",
    visible_chip: "Possible visible chip / surface damage",
    peeling_finish: "Possible peeling or blistered finish",
    water_stain_appearance: "Possible water-stain appearance",
  };
  return labels[category] ?? `Possible issue (${category.replace(/_/g, " ")})`;
}
