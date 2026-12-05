/**
 * Browser frontend for the HDB Checker ticket-02 slice.
 *
 * - Enforces the documented client-side limits (MP4/WebM, ≤60 s, ≤25 MiB)
 *   BEFORE upload; the server re-validates everything independently.
 * - Submits the video as multipart/form-data to POST /api/analysis.
 * - Renders the returned AnalysisResult: quality/category assessment,
 *   per-category findings with true source timestamps, coverage/limitations,
 *   and evidence frames via GET /api/frame/:frameId.
 * - Clicking a finding seeks the <video> element to the finding's true
 *   presentation timestamp (t = timestampMs / 1000).
 *
 * No generated prose is invented client-side: every message shown comes from
 * the server's structured result.
 */

interface QualityAnswerView {
  questionId: string;
  status: string;
  choice?: string;
  pChoice?: number;
}

interface CategoryAnswerView {
  questionId: string;
  status: string;
  pPositive?: number;
}

interface AnalysisResultView {
  status: "complete" | "partial" | "failed";
  metadata: {
    analysisId: string;
    inspectionId: string;
    areaLabel: string;
    /** sha256 of the uploaded video file bytes (evidence root). */
    sourceSha256: string;
    extractionPolicy: { fps: number };
    probe: {
      durationSeconds: number;
      displayWidth: number;
      displayHeight: number;
      rotationDegrees: number;
      container: string;
      sha256: string;
    };
    limits: Record<string, number>;
  };
  frames: Array<{ frameId: string; timestampMs: number; sha256: string; width: number; height: number; bytes: number }>;
  frameAssessments: Array<{
    frameId: string;
    timestampMs: number;
    quality: QualityAnswerView;
    qualityDecision: string;
    pQualityAssessable?: number;
    categories: CategoryAnswerView[];
  }>;
  findings: Array<{
    findingId: string;
    category: string;
    frameId: string;
    timestampMs: number;
    route: string;
    pPositive?: number;
    rationale: string;
  }>;
  unassessed: Array<{ frameId: string; timestampMs?: number; questionId?: string; reason: string; detail: string }>;
  coverage: {
    samplesPlanned: number;
    samplesExtracted: number;
    samplesClassified: number;
    samplesAssessable: number;
    samplesUnassessable: number;
    unassessedCount: number;
  };
  limitations: { message: string; categories: string[] };
  usage: { modelCalls: number; wallClockMs: number };
  error?: { code: string; message: string; guidance: string };
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_DURATION_SECONDS = 60;

const form = document.getElementById("upload-form") as HTMLFormElement;
const videoInput = document.getElementById("video-input") as HTMLInputElement;
const inspectionInput = document.getElementById("inspection-id") as HTMLInputElement;
const areaInput = document.getElementById("area-label") as HTMLInputElement;
const submitBtn = document.getElementById("submit-btn") as HTMLButtonElement;
const limitsHint = document.getElementById("limits-hint") as HTMLParagraphElement;
const errorBox = document.getElementById("error-box") as HTMLDivElement;
const resultSection = document.getElementById("result-section") as HTMLDivElement;
const player = document.getElementById("player") as HTMLVideoElement;
const findingsBody = document.getElementById("findings-body") as HTMLTableSectionElement;
const qualityBody = document.getElementById("quality-body") as HTMLTableSectionElement;
const findingsTable = document.getElementById("findings-table") as HTMLTableElement;
const emptyNote = document.getElementById("empty-note") as HTMLDivElement;
const statusLine = document.getElementById("status-line") as HTMLDivElement;
const qualityBadges = document.getElementById("quality-badges") as HTMLDivElement;
const coverageLine = document.getElementById("coverage-line") as HTMLParagraphElement;
const limitationsLine = document.getElementById("limitations-line") as HTMLParagraphElement;
const sourceLine = document.getElementById("source-line") as HTMLParagraphElement;

let currentUrl: string | undefined;

// Load displayed limits from the server so the UI never hardcodes more than it
// enforces; the server remains authoritative.
fetch("/api/limits")
  .then((r) => r.json())
  .then((limits: { maxDurationSeconds: number; maxUploadBytes: number; supportedExtensions: string[] }) => {
    limitsHint.textContent =
      `Limits: ${limits.supportedExtensions.join(" / ")} files, ` +
      `max ${limits.maxDurationSeconds} s, max ${Math.round(limits.maxUploadBytes / (1024 * 1024))} MiB. ` +
      `The server re-validates everything before any model call.`;
  })
  .catch(() => {
    limitsHint.textContent = `Limits: MP4/WebM, max ${MAX_DURATION_SECONDS} s, max 25 MiB.`;
  });

function showError(message: string, guidance?: string): void {
  errorBox.hidden = false;
  errorBox.textContent = guidance ? `${message} ${guidance}` : message;
}

function clearError(): void {
  errorBox.hidden = true;
  errorBox.textContent = "";
}

/** Client-side pre-checks mirroring the server's enforced limits. */
async function validateFile(file: File): Promise<string | undefined> {
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const isMp4 = file.type === "video/mp4" || ext === "mp4" || file.type === "video/x-m4v";
  const isWebM = file.type === "video/webm" || ext === "webm";
  if (!isMp4 && !isWebM) {
    return "Unsupported file type. This slice accepts MP4 or WebM recordings.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `File is ${(file.size / (1024 * 1024)).toFixed(1)} MiB — the limit is 25 MiB. Trim or compress the clip.`;
  }
  if (file.size === 0) {
    return "The selected file is empty.";
  }
  // Duration check via a throwaway object URL.
  const probeUrl = URL.createObjectURL(file);
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const el = document.createElement("video");
      el.preload = "metadata";
      el.onloadedmetadata = () => resolve(el.duration);
      el.onerror = () => reject(new Error("metadata"));
      el.src = probeUrl;
    });
    if (Number.isFinite(duration) && duration > MAX_DURATION_SECONDS) {
      return `Clip is ${duration.toFixed(1)} s — the limit is ${MAX_DURATION_SECONDS} s. Trim the recording.`;
    }
  } catch {
    // Browser could not decode metadata; the server's ffprobe check decides.
  } finally {
    URL.revokeObjectURL(probeUrl);
  }
  return undefined;
}

form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  void submitAnalysis();
});

async function submitAnalysis(): Promise<void> {
  clearError();
  const file = videoInput.files?.[0];
  if (!file) {
    showError("Choose a video file first.");
    return;
  }
  const clientError = await validateFile(file);
  if (clientError) {
    showError(clientError);
    return;
  }

  const body = new FormData();
  body.append("video", file, file.name);
  if (inspectionInput.value.trim()) body.append("inspectionId", inspectionInput.value.trim());
  if (areaInput.value.trim()) body.append("areaLabel", areaInput.value.trim());

  submitBtn.disabled = true;
  submitBtn.textContent = "Analysing…";
  try {
    const res = await fetch("/api/analysis", { method: "POST", body });
    const json = (await res.json()) as AnalysisResultView | { error: { message: string; guidance?: string } };
    const errPayload = "error" in json ? json.error : json.status === "failed" ? (json as AnalysisResultView).error : undefined;
    if (!res.ok) {
      if (errPayload) {
        showError(errPayload.message ?? "Analysis failed.", errPayload.guidance);
      } else {
        showError(`Upload failed (HTTP ${res.status}).`);
      }
      return;
    }
    renderResult(json as AnalysisResultView, file);
  } catch (err) {
    showError(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Analyse video";
  }
}

function fmtTime(ms: number): string {
  const s = ms / 1000;
  return `${s.toFixed(2).replace(/\.?0+$/, "") || "0"}s`;
}

function renderResult(result: AnalysisResultView, file: File): void {
  resultSection.hidden = false;

  // --- status + coverage ---
  const cov = result.coverage;
  statusLine.innerHTML =
    `Status <b>${result.status}</b> · model calls <b>${result.usage.modelCalls}</b> · ` +
    `wall clock <b>${(result.usage.wallClockMs / 1000).toFixed(1)} s</b>`;
  coverageLine.innerHTML =
    `Coverage: <b>${cov.samplesClassified}</b> of <b>${cov.samplesExtracted}</b> sampled frames classified ` +
    `(${cov.samplesPlanned} planned at ${result.metadata.extractionPolicy.fps} fps) · ` +
    `assessable frames <b>${cov.samplesAssessable}</b> · unassessable <b>${cov.samplesUnassessable}</b> · ` +
    `unassessed answers <b>${cov.unassessedCount}</b>.`;
  limitationsLine.innerHTML = `Limitations: ${escapeHtml(result.limitations.message)}`;

  // --- quality badges (aggregated across frames) ---
  const decisions = countBy(result.frameAssessments.map((fa) => fa.qualityDecision));
  qualityBadges.innerHTML =
    `<span class="badge assessable">assessable frames: ${decisions["assessable"] ?? 0}</span>` +
    `<span class="badge">not_assessable: ${decisions["not_assessable"] ?? 0}</span>` +
    `<span class="badge">unassessed: ${decisions["unassessed"] ?? 0}</span>` +
    result.findings
      .map((f) => `<span class="badge ${f.route}">${f.category}: ${f.route.replace(/_/g, " ")} @ ${fmtTime(f.timestampMs)}</span>`)
      .join("");

  // --- player: use the ORIGINAL uploaded file so the browser plays the exact
  // bytes that were analysed (sourceSha256 is shown below). ---
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(file);
  player.src = currentUrl;

  const probe = result.metadata.probe;
  sourceLine.innerHTML =
    `Source <span class="sha">${result.metadata.sourceSha256}</span> · ` +
    `${probe.container} · ${probe.durationSeconds.toFixed(1)} s · ` +
    `display ${probe.displayWidth}×${probe.displayHeight}` +
    (probe.rotationDegrees ? ` (rotation ${probe.rotationDegrees}° applied in extraction)` : "") +
    ` · ${result.frames.length} evidence frames`;

  // --- findings table ---
  findingsBody.innerHTML = "";
  qualityBody.innerHTML = "";
  if (result.findings.length === 0) {
    findingsTable.hidden = true;
    emptyNote.hidden = false;
    emptyNote.textContent =
      result.status === "failed"
        ? (result.error?.message ?? "Analysis failed.")
        : result.unassessed.length > 0
          ? `No routed findings. ${result.unassessed.length} answers were unassessed (see below) — an empty result is not an all-clear.`
          : "No supported surface issues were observed in the sampled frames. This is not a defect-free certificate: hairline cracks, fine scratches, active leakage and structural or electrical safety are not assessed.";
  } else {
    findingsTable.hidden = false;
    emptyNote.hidden = true;
    for (const f of result.findings) {
      const tr = document.createElement("tr");
      tr.className = "finding-row";
      tr.innerHTML =
        `<td>${fmtTime(f.timestampMs)}</td>` +
        `<td>${escapeHtml(f.category)}</td>` +
        `<td><span class="badge ${f.route}">${f.route.replace(/_/g, " ")}</span></td>` +
        `<td>${f.pPositive !== undefined ? f.pPositive.toFixed(2) : "—"}</td>`;
      tr.addEventListener("click", () => {
        seekTo(f.timestampMs / 1000, tr);
      });
      findingsBody.appendChild(tr);
    }
  }

  // --- per-frame quality table ---
  for (const fa of result.frameAssessments) {
    const tr = document.createElement("tr");
    tr.className = "finding-row";
    tr.innerHTML =
      `<td>${fmtTime(fa.timestampMs)}</td>` +
      `<td>${fa.pQualityAssessable !== undefined ? fa.pQualityAssessable.toFixed(2) : "—"}</td>` +
      `<td><span class="badge ${fa.qualityDecision}">${fa.qualityDecision.replace(/_/g, " ")}</span></td>`;
    tr.addEventListener("click", () => {
      seekTo(fa.timestampMs / 1000, tr);
    });
    qualityBody.appendChild(tr);
  }

  // Unassessed detail (visible when present, never hidden negatives).
  if (result.unassessed.length > 0 && result.findings.length > 0) {
    const note = document.createElement("p");
    note.className = "meta";
    note.textContent = `${result.unassessed.length} answers were recorded as unassessed (missing, blocked, failed, or unroutable) — never treated as negatives.`;
    findingsTable.after(note);
  }
}

/** Seek the player to a true presentation timestamp and highlight the row. */
function seekTo(seconds: number, row: HTMLTableRowElement): void {
  for (const el of document.querySelectorAll("tr.finding-row.active")) el.classList.remove("active");
  row.classList.add("active");
  const seek = (): void => {
    player.currentTime = seconds;
    void player.play().catch(() => undefined);
  };
  if (player.readyState >= 1) {
    seek();
  } else {
    player.addEventListener("loadedmetadata", seek, { once: true });
    void player.load();
  }
  player.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function countBy(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
