/**
 * Browser automated check for the ticket-02 slice (run with server live).
 * Uses playwright-core against the preinstalled Chromium build.
 * Verifies: page loads, limits hint, client rejects an oversized/overlong
 * file, end-to-end upload with the real fixture, findings table, click-to-seek
 * to a true timestamp.
 */
import { chromium } from "playwright-core";
import { statSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8080";
const FIXTURE = new URL("../fixtures/videos/vfr-variable.mp4", import.meta.url).pathname;

const launchOpts = {
  executablePath: "/home/haojun/.cache/ms-playwright/chromium-1217/chrome-linux64/chrome",
  args: ["--no-sandbox"],
};

async function waitForServer() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not come up");
}

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

await waitForServer();
const browser = await chromium.launch(launchOpts);
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(BASE, { waitUntil: "networkidle" });

  check("page loads with title", (await page.title()).includes("HDB Checker"));
  const hint = await page.textContent("#limits-hint");
  check("limits hint rendered from /api/limits", hint.includes("60") && hint.includes("25"), hint?.trim().slice(0, 80));

  // Client-side rejection: fabricate an overlong-duration file by stubbing the
  // metadata probe is not possible without a real long video; instead test the
  // unsupported-type path, which is pure client-side.
  const rejectMsg = await page.evaluate(() => {
    const input = document.querySelector("#video-input");
    const dt = new DataTransfer();
    const file = new File(["not a video"], "notes.txt", { type: "text/plain" });
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await page.click("#submit-btn");
  await page.waitForSelector("#error-box:not([hidden])", { timeout: 5000 });
  const errText = await page.textContent("#error-box");
  check("client rejects unsupported type before upload", rejectMsg && errText.includes("MP4"), errText?.trim().slice(0, 80));

  // End-to-end with the real fixture (adapter is live but keyless in this run:
  // the server records unassessed, and the page still renders coverage).
  const fixtureStat = statSync(FIXTURE);
  await page.setInputFiles("#video-input", FIXTURE);
  await page.fill("#inspection-id", "insp-browser-check");
  await page.fill("#area-label", "Bedroom wall");
  await page.click("#submit-btn");
  await page.waitForSelector("#result-section:not([hidden])", { timeout: 180_000 });

  const status = await page.textContent("#status-line");
  check("result section renders with status line", status.includes("model calls"), status?.trim().slice(0, 120));
  const coverage = await page.textContent("#coverage-line");
  check("coverage line shows sampled counts", /of \d+ sampled frames classified/.test(coverage ?? ""), coverage?.trim().slice(0, 120));
  const srcLine = await page.textContent("#source-line");
  check("source sha256 displayed", /[0-9a-f]{64}/.test(srcLine ?? ""));
  const playerSrc = await page.evaluate(() => document.querySelector("#player")?.src.startsWith("blob:") ?? false);
  check("player uses uploaded object URL", playerSrc);

  // Quality table rows exist (one per extracted frame).
  const qualityRows = await page.locator("#quality-body tr").count();
  check("per-frame quality rows rendered", qualityRows > 0, `${qualityRows} rows`);

  const emptyNoteHidden = await page.evaluate(() => document.querySelector("#empty-note")?.hidden ?? true);
  const findingsRows = await page.locator("#findings-body tr").count();
  check("findings table or empty-note present", findingsRows > 0 || !emptyNoteHidden, `${findingsRows} findings, emptyNote hidden=${emptyNoteHidden}`);

  // Click-to-seek: click a quality row and confirm the player seeks.
  const firstQualityTime = await page.locator("#quality-body tr td").first().textContent();
  await page.click("#quality-body tr");
  await page.waitForFunction(
    (t) => {
      const v = document.querySelector("#player");
      return v && !v.seeking && Math.abs(v.currentTime - t) < 0.6;
    },
    parseFloat(firstQualityTime ?? "0"),
    { timeout: 8000 },
  );
  const ct = await page.evaluate(() => document.querySelector("#player")?.currentTime);
  check("clicking a row seeks player to true timestamp", typeof ct === "number" && Math.abs(ct - parseFloat(firstQualityTime)) < 0.6, `currentTime=${ct} vs ${firstQualityTime}`);

  check("fixture size within 25MiB", fixtureStat.size <= 25 * 1024 * 1024, `${(fixtureStat.size / 1024).toFixed(0)} KiB`);
} finally {
  await browser.close();
}

const failed = checks.filter((c) => !c.ok);
console.log(`\nbrowser-check: ${checks.length - failed.length}/${checks.length} passed`);
process.exit(failed.length ? 1 : 0);
