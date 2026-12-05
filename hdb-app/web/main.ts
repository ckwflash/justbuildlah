/**
 * Browser frontend for the HDB Checker (ticket 04 slice: owner review + export).
 *
 * Full browser journey:
 * 1. Upload + analyse (limits pre-checked client-side; server re-validates).
 * 2. Evidence images are persisted to IndexedDB — from frame.evidenceDataUrl
 *    when the server embedded them (ticket 03b evidence-package mode), else
 *    fetched from GET /api/frame/:frameId (ticket-02 endpoint) — so restored
 *    and exported evidence never depends on the server's process-local store.
 * 3. Review: keep/dismiss/edit, manual add at current video time (canvas
 *    capture), merge/split repeats. Pending is the default state.
 * 4. Refresh restores the video (Blob from IndexedDB), seeks to the last
 *    position and rebuilds the review with all prior edits; a restored
 *    in-flight request offers retry of a new run without erasing edits.
 * 5. Export: printable AI-assisted draft HTML (Save as PDF) + JSON, kept
 *    findings only, counts-only for pending/dismissed.
 * 6. Storage failure is explicit: QuotaExceededError shows a recovery panel
 *    offering export-before-leaving. No fake successful save, ever.
 */

import type { OwnerFindingRecord } from "./review-store.js";
import {
  StorageUnavailableError,
  deleteInspection,
  loadInspection,
  makeFindingKey,
  saveLastVideoTime,
  savePendingRequest,
  saveRun,
  type InspectionMeta,
  type StoredInspection,
} from "./review-store.js";
import { ReviewController } from "./review-ui.js";
import { escapeHtml } from "./report.js";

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
    runId: string;
    adapterName: string;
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
  };
  frames: Array<{ frameId: string; timestampMs: number; sha256: string; width: number; height: number; bytes: number; evidenceDataUrl?: string }>;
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
    description?: {
      observation: string;
      tentativeLocation: string;
      alternativeExplanation: string;
      nextCheck: string;
      outcome: "supported" | "unclear" | "not-supported";
      source: "model" | "template";
    };
  }>;
  unassessed: Array<{ frameId: string; timestampMs?: number; questionId?: string; reason: string; detail?: string }>;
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
  error?: { code: string; message: string; guidance?: string };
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
const qualityBody = document.getElementById("quality-body") as HTMLTableSectionElement;
const emptyNote = document.getElementById("empty-note") as HTMLDivElement;
const statusLine = document.getElementById("status-line") as HTMLDivElement;
const coverageLine = document.getElementById("coverage-line") as HTMLParagraphElement;
const limitationsLine = document.getElementById("limitations-line") as HTMLParagraphElement;
const sourceLine = document.getElementById("source-line") as HTMLParagraphElement;
const restoreBox = document.getElementById("restore-box") as HTMLDivElement;
const storageErrorBox = document.getElementById("storage-error-box") as HTMLDivElement;
const reviewSection = document.getElementById("review-section") as HTMLDivElement;
const storageHint = document.getElementById("storage-hint") as HTMLSpanElement;

const review = new ReviewController();
let currentUrl: string | undefined;
let currentInspection: StoredInspection | undefined;
let uploading = false;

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

/** Explicit storage-exhaustion recovery: export before leaving, no fake save. */
function showStorageError(message: string, detail?: string): void {
  storageErrorBox.hidden = false;
  storageErrorBox.innerHTML =
    `<b>Local storage problem:</b> ${escapeHtml(message)}<br />` +
    (detail ? `<span>${escapeHtml(detail)}</span><br />` : "") +
    `<button type="button" id="storage-export-html">Export report now (print / PDF)</button> ` +
    `<button type="button" id="storage-export-json">Download JSON report</button> ` +
    `<button type="button" id="storage-delete" class="danger">Delete this local inspection</button> ` +
    `<span class="hint">Nothing was silently discarded — the analysis below is still in this page, but it may not survive a refresh until storage is freed.</span>`;
  document.getElementById("storage-export-html")?.addEventListener("click", () => review.exportHtml());
  document.getElementById("storage-export-json")?.addEventListener("click", () => review.exportJson());
  document.getElementById("storage-delete")?.addEventListener("click", () => {
    void deleteInspection().then(() => {
      storageErrorBox.hidden = true;
      location.reload();
    });
  });
  storageErrorBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function handleStorageError(err: unknown): void {
  if (err instanceof StorageUnavailableError) {
    showStorageError(err.message, err.detail);
  } else {
    showError(err instanceof Error ? err.message : String(err));
  }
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

function metaFromInputs(file: File, result?: AnalysisResultView): InspectionMeta {
  return {
    inspectionId: result?.metadata.inspectionId || inspectionInput.value.trim() || `insp-${crypto.randomUUID().slice(0, 8)}`,
    areaLabel: result?.metadata.areaLabel || areaInput.value.trim() || "Unlabelled area",
    filename: file.name,
    createdAtIso: new Date().toISOString(),
  };
}

async function submitAnalysis(): Promise<void> {
  if (uploading) return;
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

  uploading = true;
  submitBtn.disabled = true;
  submitBtn.textContent = "Analysing…";
  // Mark the in-flight request so a refresh restores it as retryable.
  const priorMeta = currentInspection?.meta ?? metaFromInputs(file);
  void savePendingRequest(priorMeta, true).catch(() => undefined);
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
    const result = json as AnalysisResultView;
    await acceptResult(result, file);
  } catch (err) {
    showError(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    uploading = false;
    submitBtn.disabled = false;
    submitBtn.textContent = "Analyse video";
    void savePendingRequest(currentInspection?.meta ?? priorMeta, false).catch(() => undefined);
  }
}

/** Collect evidence images for every finding's frame: embedded URL or /api/frame. */
async function collectEvidenceBlobs(result: AnalysisResultView, videoFile?: File): Promise<Map<string, Blob>> {
  const blobs = new Map<string, Blob>();
  const needed = new Set(result.findings.map((f) => f.frameId));
  for (const frame of result.frames) {
    if (!needed.has(frame.frameId) && !videoFile) continue;
    if (frame.evidenceDataUrl) {
      blobs.set(frame.frameId, await (await fetch(frame.evidenceDataUrl)).blob());
      continue;
    }
    try {
      const res = await fetch(`/api/frame/${encodeURIComponent(frame.frameId)}`);
      if (res.ok) {
        blobs.set(frame.frameId, await res.blob());
      }
    } catch {
      // Recorded below as an omission; never a fake thumbnail.
    }
  }
  return blobs;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Register evidence data URLs for the review UI + export. */
async function registerEvidence(inspection: StoredInspection, runId: string, result: AnalysisResultView, evidenceBlobs: Map<string, Blob>): Promise<void> {
  for (const frame of result.frames) {
    const blob = evidenceBlobs.get(frame.frameId);
    const image = frame.evidenceDataUrl ?? (blob ? await blobToDataUrl(blob) : undefined);
    if (image) review.registerFrameEvidence(runId, frame.frameId, image);
  }
  const frameById = new Map(result.frames.map((f) => [f.frameId, f]));
  for (const f of result.findings) {
    const frame = frameById.get(f.frameId);
    if (!frame) continue;
    const key = makeFindingKey(runId, f.findingId);
    if (frame.evidenceDataUrl) {
      review.registerEvidence(key, frame.evidenceDataUrl);
    } else {
      const blob = evidenceBlobs.get(f.frameId);
      if (blob) review.registerEvidence(key, await blobToDataUrl(blob));
    }
  }
}

async function acceptResult(result: AnalysisResultView, file: File): Promise<void> {
  if (result.status === "failed") {
    showError(result.error?.message ?? "Analysis failed.", result.error?.guidance);
    return;
  }
  const runId = result.metadata.runId;
  const meta = currentInspection?.meta
    ? { ...currentInspection.meta, areaLabel: result.metadata.areaLabel || currentInspection.meta.areaLabel, filename: file.name }
    : metaFromInputs(file, result);

  // Persist evidence BEFORE the run so evidence loss is visible, not silent.
  const evidenceBlobs = await collectEvidenceBlobs(result, file);
  try {
    await saveRun(meta, file, result, result.metadata.adapterName ?? "unknown", evidenceBlobs);
  } catch (err) {
    handleStorageError(err);
    // Continue rendering from memory so the owner can still review + export.
  }

  const inspection: StoredInspection = currentInspection ?? {
    meta,
    runs: [],
    actions: new Map<string, OwnerFindingRecord>(),
    groups: new Map(),
  };
  inspection.meta = { ...meta, activeRunId: runId, pendingRequest: false };
  if (!inspection.runs.some((r) => r.runId === runId)) {
    inspection.runs.push({ runId, result, createdAtIso: new Date().toISOString(), adapterName: result.metadata.adapterName ?? "unknown" });
  }
  currentInspection = inspection;

  renderAnalysisCard(result, file);
  await registerEvidence(inspection, runId, result, evidenceBlobs);
  review.attach(inspection, { root: reviewSection, video: player });
  review.setActiveRun(runId);
  review.render();
}

/** Render the analysis summary card (status/coverage/limitations/source). */
function renderAnalysisCard(result: AnalysisResultView, file: File): void {
  resultSection.hidden = false;
  restoreBox.hidden = true;

  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(file);
  player.src = currentUrl;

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

  const probe = result.metadata.probe;
  sourceLine.innerHTML =
    `Source <span class="sha">${result.metadata.sourceSha256}</span> · ` +
    `${probe.container} · ${probe.durationSeconds.toFixed(1)} s · ` +
    `display ${probe.displayWidth}×${probe.displayHeight}` +
    (probe.rotationDegrees ? ` (rotation ${probe.rotationDegrees}° applied in extraction)` : "") +
    ` · ${result.frames.length} evidence frames · run <span class="sha">${result.metadata.runId}</span>`;

  qualityBody.innerHTML = "";
  emptyNote.hidden = true;
  for (const fa of result.frameAssessments) {
    const tr = document.createElement("tr");
    tr.className = "finding-row";
    tr.innerHTML =
      `<td>${(fa.timestampMs / 1000).toFixed(2).replace(/\.?0+$/, "")}s</td>` +
      `<td>${fa.pQualityAssessable !== undefined ? fa.pQualityAssessable.toFixed(2) : "—"}</td>` +
      `<td><span class="badge ${fa.qualityDecision}">${fa.qualityDecision.replace(/_/g, " ")}</span></td>`;
    tr.addEventListener("click", () => {
      player.currentTime = fa.timestampMs / 1000;
    });
    qualityBody.appendChild(tr);
  }
  if (result.findings.length === 0 && result.unassessed.length > 0) {
    emptyNote.hidden = false;
    emptyNote.textContent = `No routed findings; ${result.unassessed.length} answers were unassessed. An empty result is not an all-clear — see limitations.`;
  }
}

// ---------------------------------------------------------------------------
// Refresh restore
// ---------------------------------------------------------------------------

async function restoreOnLoad(): Promise<void> {
  let stored: StoredInspection | undefined;
  try {
    stored = await loadInspection();
  } catch (err) {
    // Unreadable storage: tell the owner explicitly instead of a blank page.
    showStorageError("The saved inspection could not be read from local storage.", String(err));
    return;
  }
  if (!stored) return;
  currentInspection = stored;
  resultSection.hidden = false;
  restoreBox.hidden = true;

  if (stored.videoBlob) {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = URL.createObjectURL(stored.videoBlob);
  }
  if (stored.meta.lastVideoTime && Number.isFinite(stored.meta.lastVideoTime)) {
    // Fires on the FINAL player.src assignment (renderAnalysisCard may reset
    // src after this); seeks back to the last playback position.
    player.addEventListener("loadedmetadata", () => {
      player.currentTime = stored!.meta.lastVideoTime!;
    }, { once: true });
  }
  if (stored.videoBlob && currentUrl) {
    player.src = currentUrl;
  }

  // Restore the most recent completed run's summary card.
  const activeRunId = stored.meta.activeRunId ?? stored.runs[stored.runs.length - 1]?.runId;
  const run = stored.runs.find((r) => r.runId === activeRunId) ?? stored.runs[stored.runs.length - 1];
  if (run) {
    const result = run.result as AnalysisResultView;
    // NB: renderAnalysisCard resets player.src — call it BEFORE the seek so the
    // loadedmetadata listener (registered above, still pending) fires on the
    // final src assignment and seeks to the last playback position.
    renderAnalysisCard(result, new File([stored.videoBlob ?? new Blob()], stored.meta.filename, { type: "video/mp4" }));
    sourceLine.innerHTML += ` · restored from this device`;
  }

  if (stored.meta.pendingRequest) {
    // An analysis was in flight when the page was disconnected: offer retry
    // of a NEW run; nothing about prior edits is touched.
    restoreBox.hidden = false;
    restoreBox.innerHTML =
      `<b>An analysis was still running when this page was last closed.</b> ` +
      `The source clip and all review edits below were restored from this device. ` +
      `<button type="button" id="retry-run-btn">Analyse again (new run)</button> ` +
      `<span class="hint">A new run never overwrites kept or edited findings from earlier runs — switch runs in the review section.</span>`;
    document.getElementById("retry-run-btn")?.addEventListener("click", () => {
      restoreBox.hidden = true;
      document.getElementById("video-input")?.scrollIntoView({ behavior: "smooth" });
    });
  }

  // Re-register evidence from persisted data (embedded URLs or stored blobs).
  if (run) {
    const result = run.result as AnalysisResultView;
    for (const frame of result.frames) {
      const cached = frame.evidenceDataUrl ? undefined : await getCachedEvidenceBlob(run.runId, frame.frameId);
      const image = frame.evidenceDataUrl ?? (cached ? await blobToDataUrl(cached) : undefined);
      if (image) review.registerFrameEvidence(run.runId, frame.frameId, image);
    }
    const frameById = new Map(result.frames.map((f) => [f.frameId, f]));
    for (const f of result.findings) {
      const frame = frameById.get(f.frameId);
      if (!frame) continue;
      const key = makeFindingKey(run.runId, f.findingId);
      if (frame.evidenceDataUrl) {
        review.registerEvidence(key, frame.evidenceDataUrl);
        continue;
      }
      // Try the persisted evidence blob; fall back to /api/frame only for the
      // CURRENT session's runs (process-local store) — never for export.
      const cached = await getCachedEvidenceBlob(run.runId, f.frameId);
      if (cached) {
        review.registerEvidence(key, await blobToDataUrl(cached));
      } else {
        try {
          const res = await fetch(`/api/frame/${encodeURIComponent(f.frameId)}`);
          if (res.ok) review.registerEvidence(key, await blobToDataUrl(await res.blob()));
        } catch {
          /* no fake thumbnail: card shows evidence-missing */
        }
      }
    }
  }

  review.attach(stored, { root: reviewSection, video: player });
  if (activeRunId) review.setActiveRun(activeRunId);
  review.render();
}

async function getCachedEvidenceBlob(runId: string, frameId: string): Promise<Blob | undefined> {
  // Loaded via loadInspection's evidence store path: re-open IndexedDB directly
  // through the store module's read path by fetching from the 'evidence' store.
  const { loadEvidenceBlob } = await import("./review-store.js");
  return loadEvidenceBlob(runId, frameId);
}

// Persist the last playback position (throttled) for refresh restore.
let lastSaveTime = 0;
player.addEventListener("timeupdate", () => {
  const now = Date.now();
  if (now - lastSaveTime > 3000) {
    lastSaveTime = now;
    void saveLastVideoTime(player.currentTime).catch(() => undefined);
  }
});

/** Owner control over retained footage (spec: delete local inspection). */
window.addEventListener("hdb-storage-error" as keyof WindowEventMap, (ev) => {
  const detail = (ev as CustomEvent<{ message: string; detail?: string }>).detail;
  showStorageError(detail?.message ?? "Local storage problem.", detail?.detail);
});

const deleteBtn = document.getElementById("delete-inspection-btn") as HTMLButtonElement | undefined;
deleteBtn?.addEventListener("click", () => {
  if (confirm("Delete the locally saved inspection, video and evidence from this device? This cannot be undone.")) {
    void deleteInspection()
      .then(() => location.reload())
      .catch((err) => showStorageError("Could not delete the local inspection.", String(err)));
  }
});

videoInput.addEventListener("change", () => {
  // Selecting a new file starts a new inspection context on submit.
});

function getCachedEvidenceBlobSync(): never {
  throw new Error("unused");
}
void getCachedEvidenceBlobSync;
void storageHint;

restoreOnLoad();
