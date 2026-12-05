/** Offline browser verification; tiny synthetic images are test assets only. */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { frameThumbnails, frameGalleryHtml, FRAME_GALLERY_CSS, safeFrameImage } from "../web/frame-gallery.js";
import { reportHtml, reportJson, type ReportSummary } from "../web/report.js";

const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1XcAAAAASUVORK5CYII=";
const frames = frameThumbnails({
  frames: [
    { frameId: "synthetic-clear", timestampMs: 0, evidenceDataUrl: image },
    { frameId: "synthetic-poor", timestampMs: 3056, evidenceDataUrl: image },
    { frameId: "synthetic-missing", timestampMs: 5000 },
  ],
  frameAssessments: [
    { frameId: "synthetic-clear", qualityDecision: "assessable" },
    { frameId: "synthetic-poor", qualityDecision: "not_assessable" },
  ],
});
assert.deepEqual(frames.map((f) => f.assessment), ["assessable", "unassessed", "unassessed"]);
assert.equal(safeFrameImage('javascript:alert(1)'), undefined);
assert.equal(safeFrameImage('data:image/svg+xml;base64,PHN2Zz4='), undefined);
const partial = frameThumbnails({ frames: [{frameId:"partial",timestampMs:0}], frameAssessments: [{frameId:"partial",qualityDecision:"assessable",routing:{categories:[{decision:"unassessed"}]}}] });
assert.equal(partial[0].assessment, "unassessed");
const summary: ReportSummary = {
  inspectionId: "synthetic-gallery-check", areaLabel: "Synthetic test", sourceFilename: "synthetic.mp4",
  createdAtIso: "2026-12-05T05:00:00Z", runId: "synthetic-run", status: "partial",
  limitations: { message: "Synthetic offline UI check, no accuracy claim", categories: [] },
  counts: { kept: 0, pending: 0, dismissed: 0 }, frameGallery: frames,
};
const json = reportJson(summary, []) as {sampledFrames:unknown[];keptFindings:unknown[]};
assert.equal(json.sampledFrames.length, 3);
assert.equal(json.keptFindings.length, 0);
const browser = await chromium.launch({executablePath:"/home/haojun/.cache/ms-playwright/chromium-1217/chrome-linux64/chrome",args:["--no-sandbox"]});
try {
  const page = await browser.newPage();
  await page.setContent(`<style>${FRAME_GALLERY_CSS}</style>${frameGalleryHtml(frames,true)}`);
  assert.equal(await page.locator("button.frame-thumbnail").count(), 3);
  assert.equal(await page.locator(".frame-thumbnail.assessable").count(), 1);
  assert.equal(await page.locator(".frame-thumbnail.unassessed").count(), 2);
  assert.equal(await page.locator(".frame-thumbnail img").count(), 2);
  assert.equal(await page.locator(".frame-image-missing").count(), 1);
  assert.equal(await page.locator("button[data-time-ms='3056']").getAttribute("type"), "button");
  const colors = await page.locator(".frame-thumbnail").evaluateAll((els) => els.map((el) => getComputedStyle(el).borderColor));
  assert.notEqual(colors[0], colors[1]);
  await page.setContent(reportHtml(summary, []));
  assert.equal(await page.locator("figure.frame-thumbnail").count(), 3);
  assert.equal(await page.locator("figure.frame-thumbnail img").count(), 2);
  assert.match(await page.locator(".empty-kept").innerText(), /No findings were kept/);
  assert.match(await page.locator(".frame-gallery").innerText(), /Unassessed/);
  await page.emulateMedia({media:"print"});
  assert.equal(await page.locator(".frame-gallery").isVisible(), true);
  console.log("PASS: all sampled frames rendered; assessable/unassessed text and borders distinct; missing image explicit; safe embedded images; HTML/JSON zero-kept report retains gallery; print gallery visible.");
} finally { await browser.close(); }
