/**
 * HDB Checker — owner review UI controller (ticket 04).
 *
 * Renders the review workspace over an immutable AnalysisResult:
 * - keep / dismiss / edit each AI finding (observation + location + notes);
 * - add a manual owner issue at the CURRENT video time, with a canvas frame
 *   capture from the actual <video> element as evidence;
 * - merge selected findings into one group / split a member back out;
 * - switch between analysis runs (new run never overwrites prior edits);
 * - export the kept findings as printable HTML (Save as PDF) + JSON.
 *
 * Review state is PENDING by default; only an explicit owner action changes
 * it. Owner actions are stored per runId so a rerun preserves earlier edits.
 */

import type { OwnerFindingRecord, ReviewGroupRecord, ReviewState, StoredInspection } from "./review-store.js";
import {
  makeFindingKey,
  newManualFindingId,
  saveGroup,
  saveOwnerAction,
  saveLastVideoTime,
  storageEstimate,
} from "./review-store.js";
import { escapeHtml, formatTimestamp, reportHtml, reportJson } from "./report.js";
import { FRAME_GALLERY_CSS, frameGalleryHtml, frameThumbnails } from "./frame-gallery.js";

/** View model for one review row (AI finding or owner-added). */
export interface ReviewRow {
  findingKey: string;
  findingId: string;
  runId: string;
  origin: "ai" | "owner";
  category: string;
  timestampMs: number;
  route?: string;
  pPositive?: number;
  observation: string;
  tentativeLocation: string;
  alternativeExplanation?: string;
  nextCheck?: string;
  outcome?: string;
  descriptionSource?: "model" | "template";
  evidenceUrl?: string;
  state: ReviewState;
  location?: string;
  notes?: string;
  ownerObservation?: string;
  groupId?: string;
  mergedIntoPrimary?: boolean;
  isPrimary?: boolean;
}

export interface ReviewWorkspace {
  inspection: StoredInspection;
  runId: string;
  rows: ReviewRow[];
  /** Counts across ALL rows of the active run (including group members). */
  counts: { kept: number; pending: number; dismissed: number };
}

function baseOfResult(result: unknown): {
  metadata: { runId: string; inspectionId: string; areaLabel: string; adapterName: string };
  status: string;
  frames: Array<{ frameId: string; timestampMs: number; evidenceDataUrl?: string }>;
  frameAssessments?: Array<{ frameId: string; qualityDecision: string; routing?: { categories?: Array<{ decision: string }> } }>;
  findings: Array<{
    findingId: string;
    category: string;
    frameId: string;
    timestampMs: number;
    route: string;
    pPositive: number;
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
  limitations: { message?: string; emptyResultReason?: string; categories?: string[]; unassessedRangesMs?: Array<{ startMs: number; endMs: number }> };
  coverage?: { samplesPlanned: number; samplesExtracted: number; samplesClassified: number };
  unassessed?: unknown[];
} {
  return result as never;
}

/** Build the review rows for one run, layering stored owner actions + groups. */
export function buildRows(inspection: StoredInspection, runId: string): ReviewWorkspace {
  const run = inspection.runs.find((r) => r.runId === runId);
  if (!run) throw new Error(`Unknown run ${runId}`);
  const result = baseOfResult(run.result);
  const frameUrl = new Map<string, string | undefined>();
  for (const f of result.frames) frameUrl.set(f.frameId, f.evidenceDataUrl);

  const rows: ReviewRow[] = [];
  const aiKeys = new Set<string>();

  for (const f of result.findings) {
    const key = makeFindingKey(runId, f.findingId);
    aiKeys.add(key);
    const action = inspection.actions.get(key);
    const desc = f.description;
    rows.push({
      findingKey: key,
      findingId: f.findingId,
      runId,
      origin: "ai",
      category: f.category,
      timestampMs: f.timestampMs,
      route: f.route,
      pPositive: f.pPositive,
      observation: desc?.observation ?? "",
      tentativeLocation: desc?.tentativeLocation ?? "",
      alternativeExplanation: desc?.alternativeExplanation,
      nextCheck: desc?.nextCheck,
      outcome: desc?.outcome,
      descriptionSource: desc?.source,
      evidenceUrl: frameUrl.get(f.frameId),
      state: action?.state ?? "pending",
      location: action?.location,
      notes: action?.notes,
      ownerObservation: action?.observation,
    });
  }

  // Owner-added findings for this run.
  for (const [key, action] of inspection.actions) {
    if (action.runId === runId && action.origin === "owner") {
      rows.push({
        findingKey: key,
        findingId: action.findingKey.split(":").slice(1).join(":"),
        runId,
        origin: "owner",
        category: action.category ?? "owner_issue",
        timestampMs: action.timestampMs ?? 0,
        observation: action.observation ?? "",
        tentativeLocation: "",
        evidenceUrl: action.evidenceDataUrl,
        state: action.state,
        location: action.location,
        notes: action.notes,
        ownerObservation: action.observation,
      });
    }
  }

  rows.sort((a, b) => a.timestampMs - b.timestampMs || a.findingKey.localeCompare(b.findingKey));

  // Overlay merge groups: members keep their row but are marked as merged;
  // only the primary member renders its own detail block in the UI.
  const groupsForRun = [...inspection.groups.values()].filter((g) => g.runId === runId);
  for (const g of groupsForRun) {
    const members = rows.filter((r) => g.memberKeys.includes(r.findingKey));
    for (const m of members) {
      m.groupId = g.groupId;
      m.isPrimary = g.memberKeys[0] === m.findingKey;
      m.mergedIntoPrimary = !m.isPrimary;
    }
  }

  const counts = { kept: 0, pending: 0, dismissed: 0 };
  for (const r of rows) counts[r.state]++;

  return { inspection, runId, rows, counts };
}

export interface ExportContext {
  inspection: StoredInspection;
  runId: string;
  /** Resolved evidence data URL per findingKey (owner evidence or run frame). */
  evidenceByKey: Map<string, string>;
  frameEvidence?: Map<string, string>;
}

/** Assemble the report inputs from the current review state. */
export function buildExport(ctx: ExportContext): {
  summary: Parameters<typeof reportHtml>[0];
  kept: Parameters<typeof reportHtml>[1];
} {
  const { inspection, runId, evidenceByKey } = ctx;
  const run = inspection.runs.find((r) => r.runId === runId)!;
  const result = baseOfResult(run.result);
  const workspace = buildRows(inspection, runId);
  const kept = workspace.rows.filter((r) => r.state === "kept");

  const inputs: Parameters<typeof reportHtml>[1] = kept.map((r) => ({
    findingKey: r.findingKey,
    runId: r.runId,
    findingId: r.findingId,
    origin: r.origin,
    category: r.category,
    timestampMs: r.timestampMs,
    route: r.route,
    pPositive: r.pPositive,
    observation: r.observation || (r.origin === "owner" ? "Owner-added observation" : ""),
    tentativeLocation: r.tentativeLocation,
    alternativeExplanation: r.alternativeExplanation,
    nextCheck: r.nextCheck,
    outcome: r.outcome,
    descriptionSource: r.descriptionSource,
    state: r.state,
    ownerLocation: r.location,
    ownerNotes: r.notes,
    ownerObservation: r.ownerObservation,
    evidenceDataUrl: evidenceByKey.get(r.findingKey),
  }));

  const summary: Parameters<typeof reportHtml>[0] = {
    frameGallery: frameThumbnails(result, ctx.frameEvidence),
    inspectionId: result.metadata.inspectionId,
    areaLabel: inspection.meta.areaLabel || result.metadata.areaLabel,
    sourceFilename: inspection.meta.filename,
    createdAtIso: inspection.meta.createdAtIso,
    runId,
    adapterName: run.adapterName,
    status: result.status,
    limitations: {
      message: result.limitations?.message,
      emptyResultReason: result.limitations?.emptyResultReason,
      categories: result.limitations?.categories ?? [],
      unassessedRangesMs: result.limitations?.unassessedRangesMs,
    },
    coverage: result.coverage
      ? {
          samplesPlanned: result.coverage.samplesPlanned,
          samplesExtracted: result.coverage.samplesExtracted,
          samplesClassified: result.coverage.samplesClassified,
        }
      : undefined,
    counts: {
      kept: workspace.counts.kept,
      pending: workspace.counts.pending,
      dismissed: workspace.counts.dismissed,
      unassessedAnswers: result.unassessed?.length,
    },
  };

  return { summary, kept: inputs };
}

// ---------------------------------------------------------------------------
// DOM controller
// ---------------------------------------------------------------------------

export interface ReviewDom {
  root: HTMLElement;
  video: HTMLVideoElement;
}

export class ReviewController {
  private inspection: StoredInspection | undefined;
  private runId: string | undefined;
  private dom: ReviewDom | undefined;
  /** frameId → object URL (run-limited cache). */
  private frameUrls = new Map<string, string>();
  /** findingKey → evidence data URL (resolved lazily for export). */
  private evidenceByKey = new Map<string, string>();
  private frameEvidenceByRun = new Map<string, Map<string, string>>();
  /** findingKey → blob (for evidence persistence of manual findings). */
  private manualEvidence = new Map<string, string>();
  private selection: string[] = [];

  attach(inspection: StoredInspection, dom: ReviewDom): void {
    this.inspection = inspection;
    this.dom = dom;
    this.runId = inspection.meta.activeRunId ?? inspection.runs[inspection.runs.length - 1]?.runId;
    void storageEstimate().then((est) => {
      const el = document.getElementById("storage-hint");
      if (el && est) {
        el.textContent = `Local storage used: ${(est.usage / (1024 * 1024)).toFixed(1)} MiB of about ${(est.quota / (1024 * 1024)).toFixed(0)} MiB available.`;
      }
    });
  }

  get activeRunId(): string | undefined {
    return this.runId;
  }

  setActiveRun(runId: string): void {
    this.runId = runId;
  }

  /** Resolve evidence: manual evidence first, then run frame (data URL or fetched). */
  private evidenceFor(row: ReviewRow): string | undefined {
    if (row.origin === "owner" && row.evidenceUrl) return row.evidenceUrl;
    if (this.evidenceByKey.has(row.findingKey)) return this.evidenceByKey.get(row.findingKey);
    return row.evidenceUrl;
  }

  registerEvidence(findingKey: string, dataUrl: string): void {
    this.evidenceByKey.set(findingKey, dataUrl);
  }

  registerFrameEvidence(runId: string, frameId: string, dataUrl: string): void {
    let frames = this.frameEvidenceByRun.get(runId);
    if (!frames) { frames = new Map(); this.frameEvidenceByRun.set(runId, frames); }
    frames.set(frameId, dataUrl);
  }

  /** Render the review workspace for the active run into #review-section. */
  render(): void {
    if (!this.inspection || !this.runId || !this.dom) return;
    const root = this.dom.root;
    root.innerHTML = "";
    const ws = buildRows(this.inspection, this.runId);

    // Run selector + counts header.
    const header = document.createElement("div");
    header.className = "review-header";
    const runOptions = this.inspection.runs
      .map((r) => {
        const label = `Run ${r.runId.slice(0, 8)} · ${new Date(r.createdAtIso).toLocaleString()}${r.runId === this.runId ? " (active)" : ""}${r.adapterName ? ` · ${r.adapterName}` : ""}`;
        return `<option value="${escapeHtml(r.runId)}"${r.runId === this.runId ? " selected" : ""}>${escapeHtml(label)}</option>`;
      })
      .join("");
    header.innerHTML = `
      <div class="row" style="align-items:center;gap:10px">
        <label for="run-select" style="font-weight:600">Analysis run:</label>
        <select id="run-select" class="run-select">${runOptions}</select>
        <span class="counts">
          <span class="badge kept">kept ${ws.counts.kept}</span>
          <span class="badge pending">pending ${ws.counts.pending}</span>
          <span class="badge dismissed">dismissed ${ws.counts.dismissed}</span>
        </span>
        <button id="export-html-btn" type="button">Export report (print / Save as PDF)</button>
        <button id="export-json-btn" type="button" class="secondary">Download JSON</button>
      </div>
      <p class="hint">Review state starts as <b>pending</b> — only your explicit action puts a finding in the report.
      A new analysis run never changes an earlier run's kept/dismissed decisions; switch runs above to revisit them.</p>`;
    root.appendChild(header);

    const activeResult = baseOfResult(this.inspection.runs.find((r) => r.runId === this.runId)!.result);
    const gallery = document.createElement("div");
    gallery.innerHTML = `<style>${FRAME_GALLERY_CSS}</style>${frameGalleryHtml(frameThumbnails(activeResult, this.frameEvidenceByRun.get(this.runId)), true)}`;
    gallery.querySelectorAll<HTMLButtonElement>("button[data-time-ms]").forEach((button) => {
      button.addEventListener("click", () => { if (this.dom) this.dom.video.currentTime = Number(button.dataset.timeMs) / 1000; });
    });
    root.appendChild(gallery);

    // Manual add control.
    const manual = document.createElement("div");
    manual.className = "manual-add";
    manual.innerHTML = `
      <div class="row" style="align-items:flex-end;gap:10px">
        <div class="field" style="max-width:260px">
          <label for="manual-category">Add issue the model missed (at current video time)</label>
          <select id="manual-category">
            <option value="visible_crack">Visible crack</option>
            <option value="visible_chip">Chip / surface damage</option>
            <option value="peeling_finish">Peeling finish</option>
            <option value="water_stain_appearance">Water-stain appearance</option>
          </select>
        </div>
        <div class="field" style="max-width:280px">
          <label for="manual-observation">What do you see?</label>
          <input type="text" id="manual-observation" placeholder="e.g. chipped tile edge near the door" />
        </div>
        <button id="manual-add-btn" type="button">Add at current frame</button>
        <span class="hint" id="manual-time-hint"></span>
      </div>`;
    root.appendChild(manual);

    // Merge/split toolbar (acts on selected rows).
    const toolbar = document.createElement("div");
    toolbar.className = "merge-toolbar";
    toolbar.innerHTML = `
      <span class="hint">Tick rows to combine repeat views of the same physical issue, then:</span>
      <button id="merge-btn" type="button" class="secondary">Merge selected</button>
      <button id="split-btn" type="button" class="secondary">Split selected out of group</button>
      <span class="hint" id="merge-hint"></span>`;
    root.appendChild(toolbar);

    const list = document.createElement("div");
    list.className = "review-list";
    root.appendChild(list);

    if (ws.rows.length === 0) {
      list.innerHTML = `<p class="empty-note">No findings in this run. The analysis found no supported issues in the sampled frames — this is not a defect-free certificate. You can still add an issue you noticed yourself using the control above.</p>`;
    }

    for (const row of ws.rows) {
      list.appendChild(this.renderRow(row, ws));
    }

    // Wire header actions.
    (header.querySelector("#run-select") as HTMLSelectElement).addEventListener("change", (ev) => {
      const target = ev.target as HTMLSelectElement;
      this.runId = target.value;
      if (this.inspection) {
        this.inspection.meta.activeRunId = target.value;
        void saveOwnerActionlessMetaPersist(target.value);
      }
      this.render();
    });
    (header.querySelector("#export-html-btn") as HTMLButtonElement).addEventListener("click", () => this.exportHtml());
    (header.querySelector("#export-json-btn") as HTMLButtonElement).addEventListener("click", () => this.exportJson());
    (manual.querySelector("#manual-add-btn") as HTMLButtonElement).addEventListener("click", () => void this.addManualFinding());
    (toolbar.querySelector("#merge-btn") as HTMLButtonElement).addEventListener("click", () => void this.mergeSelected());
    (toolbar.querySelector("#split-btn") as HTMLButtonElement).addEventListener("click", () => void this.splitSelected());
  }

  private renderRow(row: ReviewRow, ws: ReviewWorkspace): HTMLElement {
    const card = document.createElement("article");
    card.className = `review-card state-${row.state}${row.mergedIntoPrimary ? " merged-member" : ""}`;
    card.dataset.findingKey = row.findingKey;

    const stateBadge = `<span class="badge ${row.state}">${row.state}</span>`;
    const originBadge = row.origin === "owner" ? `<span class="badge owner">added by owner</span>` : "";
    const routeBadge = row.route ? `<span class="badge ${row.route}">${escapeHtml(row.route.replace(/_/g, " "))}</span>` : "";
    const outcomeBadge =
      row.outcome && row.descriptionSource === "model"
        ? `<span class="badge outcome">model: ${escapeHtml(row.outcome)}</span>`
        : row.descriptionSource === "template"
          ? `<span class="badge outcome">template description (model unavailable)</span>`
          : "";

    const groupLine = row.groupId
      ? row.isPrimary
        ? `<p class="group-line">Primary of merged group — ${escapeHtml(String(ws.rows.filter((r) => r.groupId === row.groupId).length))} member observations combined.</p>`
        : `<p class="group-line">Merged into group (observation retained; see primary card for the report entry).</p>`
      : "";

    const evidence = this.evidenceFor(row);
    const img = evidence
      ? `<img class="evidence-thumb" src="${evidence}" alt="Evidence frame at ${formatTimestamp(row.timestampMs)}" data-role="evidence" />`
      : `<div class="evidence-thumb missing" data-role="evidence">evidence loading…</div>`;

    const observationText = row.ownerObservation || row.observation || "(no description available for this finding)";
    const locationText = row.location || row.tentativeLocation || "";
    const pPos = row.pPositive !== undefined ? ` · p(positive) ${row.pPositive.toFixed(2)}` : "";

    card.innerHTML = `
      <div class="card-head">
        <input type="checkbox" class="select-check" data-role="select" aria-label="select for merge/split" />
        <b>${escapeHtml(categoryLabelFor(row.category))}</b>
        <button type="button" class="link seek-btn" data-role="seek">${formatTimestamp(row.timestampMs)}</button>
        ${stateBadge}${originBadge}${routeBadge}${outcomeBadge}${pPos}
      </div>
      ${groupLine}
      <div class="card-body">
        ${img}
        <div class="card-fields">
          <p class="obs">${escapeHtml(observationText)}</p>
          ${row.alternativeExplanation ? `<p class="alt">Possible alternative: ${escapeHtml(row.alternativeExplanation)}</p>` : ""}
          ${row.nextCheck ? `<p class="alt">Next check: ${escapeHtml(row.nextCheck)}</p>` : ""}
          <label>Location <input type="text" data-role="location" value="${escapeHtml(locationText)}" placeholder="e.g. left of the balcony door" /></label>
          <label>Notes <input type="text" data-role="notes" value="${escapeHtml(row.notes ?? "")}" placeholder="anything to tell BSC / contractor" /></label>
          <label>Observation edit <input type="text" data-role="observation" value="${escapeHtml(row.ownerObservation ?? "")}" placeholder="${escapeHtml(row.observation || "your own wording")}" /></label>
          <div class="actions">
            <button type="button" data-role="keep" class="keep${row.state === "kept" ? " active" : ""}">Keep</button>
            <button type="button" data-role="dismiss" class="dismiss${row.state === "dismissed" ? " active" : ""}">Dismiss</button>
            <button type="button" data-role="reset" class="secondary${row.state === "pending" ? " active" : ""}">Back to pending</button>
          </div>
        </div>
      </div>`;

    card.querySelector('[data-role="seek"]')?.addEventListener("click", () => {
      if (this.dom) {
        this.dom.video.currentTime = row.timestampMs / 1000;
        void this.dom.video.play().catch(() => undefined);
        this.dom.video.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    card.querySelector('[data-role="select"]')?.addEventListener("change", (ev) => {
      const checked = (ev.target as HTMLInputElement).checked;
      if (checked) this.selection.push(row.findingKey);
      else this.selection = this.selection.filter((k) => k !== row.findingKey);
    });

    const persist = async (mutate: (rec: OwnerFindingRecord) => OwnerFindingRecord): Promise<void> => {
      if (!this.inspection) return;
      const existing = this.inspection.actions.get(row.findingKey);
      const base: OwnerFindingRecord = existing ?? {
        findingKey: row.findingKey,
        runId: row.runId,
        origin: row.origin,
        state: "pending",
      };
      const next = mutate({ ...base, updatedAtIso: new Date().toISOString() });
      try {
        await saveOwnerAction(next);
      } catch (err) {
        // Explicit storage-exhaustion recovery: surface the error, change
        // nothing — the row stays in its prior state, never a fake save.
        window.dispatchEvent(new CustomEvent("hdb-storage-error", {
          detail: err instanceof Error ? { message: err.message, detail: (err as { detail?: string }).detail } : { message: String(err) },
        }));
        return;
      }
      this.inspection.actions.set(row.findingKey, next);
      row.state = next.state;
      row.location = next.location;
      row.notes = next.notes;
      row.ownerObservation = next.observation;
      this.render();
    };

    card.querySelector('[data-role="keep"]')?.addEventListener("click", () => void persist((r) => ({ ...r, state: "kept" })));
    card.querySelector('[data-role="dismiss"]')?.addEventListener("click", () => void persist((r) => ({ ...r, state: "dismissed" })));
    card.querySelector('[data-role="reset"]')?.addEventListener("click", () => void persist((r) => ({ ...r, state: "pending" })));
    card.querySelector('[data-role="location"]')?.addEventListener("change", (ev) =>
      void persist((r) => ({ ...r, location: (ev.target as HTMLInputElement).value })));
    card.querySelector('[data-role="notes"]')?.addEventListener("change", (ev) =>
      void persist((r) => ({ ...r, notes: (ev.target as HTMLInputElement).value })));
    card.querySelector('[data-role="observation"]')?.addEventListener("change", (ev) =>
      void persist((r) => ({ ...r, observation: (ev.target as HTMLInputElement).value })));

    return card;
  }

  /** Capture the current video frame via canvas as manual-finding evidence. */
  private captureFrameDataUrl(): string | undefined {
    const video = this.dom?.video;
    if (!video || video.videoWidth === 0) return undefined;
    const canvas = document.createElement("canvas");
    const maxEdge = 960;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return undefined;
    ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  }

  private async addManualFinding(): Promise<void> {
    if (!this.inspection || !this.runId || !this.dom) return;
    const category = (document.getElementById("manual-category") as HTMLSelectElement).value;
    const observation = (document.getElementById("manual-observation") as HTMLInputElement).value.trim();
    if (!observation) {
      alert("Describe what you see before adding.");
      return;
    }
    const timestampMs = Math.round(this.dom.video.currentTime * 1000);
    const evidence = this.captureFrameDataUrl();
    const findingId = newManualFindingId();
    const findingKey = makeFindingKey(this.runId, findingId);
    const rec: OwnerFindingRecord = {
      findingKey,
      runId: this.runId,
      origin: "owner",
      state: "kept",
      category,
      observation,
      timestampMs,
      evidenceDataUrl: evidence,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    };
    await saveOwnerAction(rec);
    this.inspection.actions.set(findingKey, rec);
    this.render();
  }

  private async mergeSelected(): Promise<void> {
    if (!this.inspection || !this.runId) return;
    const keys = this.selection.filter((k) => k.startsWith(this.runId!));
    if (keys.length < 2) {
      this.setHint("merge-hint", "Select at least two findings to merge.");
      return;
    }
    const existingGroups = [...this.inspection.groups.values()].filter((g) => g.runId === this.runId);
    const members = new Set<string>(keys);
    for (const g of existingGroups) {
      if (keys.some((k) => g.memberKeys.includes(k))) {
        for (const m of g.memberKeys) members.add(m);
      }
    }
    const memberKeys = [...members];
    const groupId = `grp-${crypto.randomUUID()}`;
    const group: ReviewGroupRecord = { runId: this.runId, groupId, memberKeys, merged: true };
    await saveGroup(group);
    this.inspection.groups.set(`${this.runId}:${groupId}`, group);
    // Remove superseded single-finding groups fully covered by this merge.
    for (const [k, g] of this.inspection.groups) {
      if (g.runId === this.runId && g.groupId !== groupId && g.memberKeys.every((m) => members.has(m))) {
        this.inspection.groups.delete(k);
      }
    }
    this.selection = [];
    this.setHint("merge-hint", `Merged ${memberKeys.length} observations (all member evidence is retained).`);
    this.render();
  }

  private async splitSelected(): Promise<void> {
    if (!this.inspection || !this.runId) return;
    const keys = this.selection.filter((k) => k.startsWith(this.runId!));
    if (keys.length === 0) {
      this.setHint("merge-hint", "Select the merged rows to split out.");
      return;
    }
    let changed = 0;
    for (const [k, g] of [...this.inspection.groups]) {
      if (g.runId !== this.runId) continue;
      const remaining = g.memberKeys.filter((m) => !keys.includes(m));
      if (remaining.length !== g.memberKeys.length) {
        changed++;
        if (remaining.length >= 2) {
          const updated = { ...g, memberKeys: remaining, merged: true };
          this.inspection.groups.set(k, updated);
          await saveGroup(updated);
        } else {
          this.inspection.groups.delete(k);
        }
      }
    }
    this.selection = [];
    this.setHint("merge-hint", changed ? "Split the selected observations back out." : "Selected rows are not in a group.");
    this.render();
  }

  private setHint(id: string, text: string): void {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  private buildExportOrThrow(): ReturnType<typeof buildExport> {
    if (!this.inspection || !this.runId) throw new Error("No inspection to export.");
    // Resolve evidence data URLs for kept rows at export time (manual evidence
    // first, then run frames). AI finding evidence must be actual source frames.
    const ws = buildRows(this.inspection, this.runId);
    for (const row of ws.rows) {
      const ev = this.evidenceFor(row);
      if (ev) this.evidenceByKey.set(row.findingKey, ev);
    }
    return buildExport({ inspection: this.inspection, runId: this.runId, evidenceByKey: this.evidenceByKey, frameEvidence: this.frameEvidenceByRun.get(this.runId) });
  }

  exportHtml(): void {
    const { summary, kept } = this.buildExportOrThrow();
    const html = reportHtml(summary, kept);
    const win = window.open("", "_blank");
    if (!win) {
      alert("The browser blocked the report window. Allow pop-ups for this page to print the report.");
      return;
    }
    win.document.write(html);
    win.document.close();
  }

  exportJson(): void {
    const { summary, kept } = this.buildExportOrThrow();
    const json = reportJson(summary, kept);
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hdb-checker-report-${summary.inspectionId || "draft"}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

/** Persist the active-run pointer without an owner action (meta only). */
async function saveOwnerActionlessMetaPersist(_runId: string): Promise<void> {
  const { loadInspection, savePendingRequest } = await import("./review-store.js");
  const current = await loadInspection();
  if (current) await savePendingRequest({ ...current.meta, activeRunId: _runId }, current.meta.pendingRequest ?? false);
}

function categoryLabelFor(category: string): string {
  const labels: Record<string, string> = {
    visible_crack: "Possible visible crack",
    visible_chip: "Possible visible chip / surface damage",
    peeling_finish: "Possible peeling finish",
    water_stain_appearance: "Possible water-stain appearance",
    owner_issue: "Owner-added issue",
  };
  return labels[category] ?? category.replace(/_/g, " ");
}

export { formatTimestamp, saveLastVideoTime };
