/**
 * Ticket 04 browser acceptance: the full owner-review journey, end to end.
 *
 * Starts a REAL hdb-app HTTP server with a RecordedResponseAdapter injected so
 * the "AI findings" are deterministic and explicitly synthetic-labelled, then
 * drives a real Chromium through:
 *   upload → analyse → review (keep/dismiss/edit) → manual add at video time
 *   → merge/split → refresh-restore (video + seek + edits) → forced storage
 *   quota error with export-before-leaving → new run (starts pending, prior
 *   edits preserved only in the earlier run) → export HTML/JSON assertions
 *   → empty-kept explicit summary.
 *
 * Synthetic findings are labelled SYNTHETIC everywhere they appear; the script
 * never claims live-model accuracy.
 *
 * Usage: npx tsx scripts/browser-review-check.ts
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "../src/server.js";
import { RecordedResponseAdapter } from "../src/adapter-factory.js";

const require_ = createRequire(import.meta.url);
const { chromium } = require_("playwright-core") as typeof import("playwright-core");

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const APP_ROOT = resolve(__dirname, "..");
const CHROMIUM = "/home/haojun/.cache/ms-playwright/chromium-1217/chrome-linux64/chrome";
const FIXTURE = join(APP_ROOT, "fixtures", "videos", "vfr-variable.mp4");
const INSPECTION_ID = "insp-review-check";
const PORT = 8123;
const BASE = `http://127.0.0.1:${PORT}`;

const PASS: string[] = [];
const FAIL: string[] = [];
function check(name: string, ok: boolean, detail = ""): void {
  const line = `${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`;
  console.log(line);
  (ok ? PASS : FAIL).push(line);
}

/**
 * Raw provider body in the shape the classifier contract normalizes:
 * surface_quality is a `choice` answer; each category question ID carries a
 * `noul` answer ({type:"noul", noul: p}) — NOT a generic "noul" key with a
 * choice. visible_crack positive (candidate findings), the other three
 * categories below threshold so only crack findings are routed.
 */
function syntheticAdapter(): RecordedResponseAdapter {
  return new RecordedResponseAdapter([
    {
      matchRef: `${INSPECTION_ID}/`,
      label: "SYNTHETIC review-check scenarios (never live findings)",
      synthetic: true,
      response: {
        answers: {
          surface_quality: { type: "choice", choice: "assessable", probabilities: { assessable: 0.97, unclear: 0.02, blocked: 0.01 } },
          visible_crack: { type: "noul", noul: 0.93, confidence: 0.9 },
          visible_chip: { type: "noul", noul: 0.05, confidence: 0.9 },
          peeling_finish: { type: "noul", noul: 0.05, confidence: 0.9 },
          water_stain_appearance: { type: "noul", noul: 0.05, confidence: 0.9 },
        },
        usage: { total_tokens: 100 },
      },
    },
  ]);
}

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server never became healthy at ${url}`);
}

async function analyseFixture(page: import("playwright-core").Page): Promise<void> {
  // Re-fill the inspection id every run: after a refresh-restore the form
  // inputs are empty, and a generated inspection id would break the adapter's
  // matchRef (every call would fail instead of returning synthetic findings).
  await page.fill("#inspection-id", INSPECTION_ID);
  await page.setInputFiles("#video-input", FIXTURE);
  await page.click("#submit-btn");
  await page.waitForFunction(
    () => {
      const section = document.querySelector("#result-section");
      return section instanceof HTMLElement && !section.hidden;
    },
    undefined, { timeout: 60000 },
  );
  await page.waitForSelector(".review-card", { timeout: 30000 });
}

async function main(): Promise<void> {
  const distIndex = join(APP_ROOT, "dist", "public", "index.html");
  try {
    readFileSync(distIndex);
  } catch {
    throw new Error("dist/public/index.html missing — run `npx vite build` in hdb-app first.");
  }

  const adapter = syntheticAdapter();
  const server = createServer({ adapter });
  await new Promise<void>((res) => server.listen(PORT, "127.0.0.1", res));
  await waitForServer(`${BASE}/api/health`);
  console.log(`test server on ${BASE} (adapter: ${adapter.name}, SYNTHETIC scenarios only)`);

  let browser: import("playwright-core").Browser | undefined;
  try {
    browser = await chromium.launch({ executablePath: CHROMIUM, args: ["--no-sandbox"] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log(`  [pageerror] ${e.message}`));

    // ---- 1. Load page -----------------------------------------------------
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    check("page loads with title", (await page.title()).includes("HDB Checker"));

    // ---- 2. Upload + analyse ---------------------------------------------
    await page.fill("#inspection-id", INSPECTION_ID);
    await page.fill("#area-label", "SYNTHETIC rehearsal — living room wall");
    await analyseFixture(page);
    const statusText = await page.textContent("#status-line");
    check("analysis completes with model calls", !!statusText && statusText.includes("model calls"), (statusText ?? "").slice(0, 80));

    // ---- 3. Review cards render, pending default --------------------------
    const cardCount = await page.locator(".review-card").count();
    check("review cards rendered for findings", cardCount > 0, `${cardCount} cards`);
    const pendingBadges = await page.locator(".review-card.state-pending").count();
    check("all findings start pending", pendingBadges === cardCount, `${pendingBadges}/${cardCount} pending`);

    // ---- 4. Keep one finding, dismiss another, edit a third ---------------
    await page.locator('.review-card.state-pending [data-role="keep"]').first().click();
    await page.waitForFunction(
      () => document.querySelectorAll(".review-card.state-kept").length >= 1,
      undefined, { timeout: 5000 },
    );
    check("keep action marks card kept", true);

    const dismissTarget = page.locator(".review-card.state-pending").first();
    const dismissKey = await dismissTarget.getAttribute("data-finding-key");
    await dismissTarget.locator('[data-role="dismiss"]').click();
    await page.waitForFunction(
      (key) => document.querySelector(`[data-finding-key="${key}"]`)?.classList.contains("state-dismissed"),
      dismissKey, { timeout: 5000 },
    );
    check("dismiss action marks that card dismissed", true);

    const keptCard = page.locator(".review-card.state-kept").first();
    const notesInput = keptCard.locator('[data-role="notes"]');
    await notesInput.fill("Owner note: hairline crack above door frame — SYNTHETIC example text");
    await notesInput.dispatchEvent("change");
    await page.waitForTimeout(500); // saveOwnerAction + re-render
    const noteValue = await page.locator(`[data-finding-key="${await keptCard.getAttribute("data-finding-key")}"] [data-role="notes"]`).inputValue();
    check("owner note edited on kept finding", noteValue.includes("hairline"), noteValue.slice(0, 60));

    // ---- 5. Manual finding at current video time --------------------------
    await page.evaluate(() => {
      const v = document.querySelector("#player") as HTMLVideoElement;
      v.currentTime = 1.5;
    });
    await page.selectOption("#manual-category", "visible_crack");
    await page.fill("#manual-observation", "Manual check: faint scuff near skirting (SYNTHETIC example)");
    await page.click("#manual-add-btn");
    await page.waitForFunction(
      () => [...document.querySelectorAll(".review-card .badge.owner")].length >= 1,
      undefined, { timeout: 5000 },
    );
    check("manual finding added with owner badge", true);
    const ownerCard = page.locator(".review-card", { has: page.locator(".badge.owner") }).first();
    check("manual finding starts kept with captured evidence", await ownerCard.getAttribute("class").then((c) => (c ?? "").includes("state-kept")));
    check("manual finding evidence image rendered", (await ownerCard.locator("img.evidence-thumb").count()) === 1);

    // ---- 6. Merge two findings, then split back ---------------------------
    const boxes = page.locator('.review-card [data-role="select"]');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.click("#merge-btn");
    await page.waitForFunction(
      () => [...document.querySelectorAll(".review-card .group-line, .review-card.group-line")].length >= 1 ||
        document.querySelector("#merge-hint")?.textContent?.includes("Merged"),
      undefined, { timeout: 5000 },
    );
    const mergedKeys = (await page.evaluate(() =>
      [...document.querySelectorAll(".review-card")].filter((c) => c.className.includes("merged-member")).length,
    )) > 0 || ((await page.textContent("#merge-hint")) ?? "").includes("Merged");
    check("merge creates repeat group retaining members", mergedKeys);

    // mergeSelected clears the selection — re-tick the merged rows, then split.
    const boxes2 = page.locator('.review-card [data-role="select"]');
    await boxes2.nth(0).check();
    await boxes2.nth(1).check();
    await page.click("#split-btn");
    await page.waitForFunction(
      () => document.querySelectorAll(".merged-member").length === 0,
      undefined, { timeout: 5000 },
    );
    check("split removes repeat group (members retained as rows)", (await page.locator(".review-card").count()) === cardCount + 1);

    // ---- 7. Refresh restore: video + seek + review state ------------------
    // Use the seek control (plays the video) so timeupdate fires and the
    // throttled lastVideoTime save actually runs before reload.
    await page.locator('[data-role="seek"]').first().click();
    await page.waitForTimeout(4200); // allow throttled lastVideoTime save
    await page.evaluate(() => {
      (document.querySelector("#player") as HTMLVideoElement).pause();
      (document.querySelector("#player") as HTMLVideoElement).currentTime = 3.25;
    });
    await page.waitForTimeout(1200);
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(
      () => {
        const section = document.querySelector("#result-section");
        return section instanceof HTMLElement && !section.hidden;
      },
      undefined, { timeout: 20000 },
    );
    check("after refresh result section restored", true);
    const videoSrc = await page.getAttribute("#player", "src");
    check("video restored from IndexedDB blob", !!videoSrc && videoSrc.startsWith("blob:"));
    await page.waitForFunction(
      () => {
        const v = document.querySelector("#player") as HTMLVideoElement | null;
        return !!v && v.readyState >= 1 && Math.abs(v.currentTime - 3.25) < 1.5;
      },
      undefined, { timeout: 15000 },
    );
    check("player seeks back to last position after refresh", true);
    await page.waitForSelector(".review-card", { timeout: 15000 });
    const keptAfter = await page.locator(".review-card.state-kept").count();
    const ownerAfter = await page.locator(".review-card .badge.owner").count();
    check("kept + manual findings survive refresh", keptAfter >= 1 && ownerAfter >= 1, `kept=${keptAfter} owner=${ownerAfter}`);
    const keptKeyAfter = await page.locator(".review-card.state-kept").first().getAttribute("data-finding-key");
    const noteAfter = await page.locator(`[data-finding-key="${keptKeyAfter}"] [data-role="notes"]`).inputValue();
    check("owner note survives refresh", noteAfter.includes("hairline"));

    // ---- 8. Forced storage quota error → explicit recovery ----------------
    await page.evaluate(() => {
      (window as unknown as { __hdbForceQuotaError: boolean }).__hdbForceQuotaError = true;
    });
    await page.locator('.review-card.state-pending [data-role="keep"]').first().click();
    await page.waitForSelector("#storage-error-box:not([hidden])", { timeout: 5000 });
    const errText = await page.textContent("#storage-error-box");
    check("quota error shows explicit recovery panel", !!errText && errText.toLowerCase().includes("storage is full"), (errText ?? "").slice(0, 100));
    check("recovery panel offers export + delete", (await page.locator("#storage-export-html").count()) === 1 && (await page.locator("#storage-delete").count()) === 1);
    await page.evaluate(() => {
      (window as unknown as { __hdbForceQuotaError: boolean }).__hdbForceQuotaError = false;
    });
    // The failed action stays pending: re-apply it for later steps.
    await page.locator('.review-card.state-pending [data-role="keep"]').first().click();
    await page.waitForTimeout(400);

    // ---- 9. Export HTML: kept findings with real evidence -----------------
    const [popup] = await Promise.all([
      page.waitForEvent("popup", { timeout: 10000 }),
      page.click("#export-html-btn"),
    ]);
    const popupHtml = await popup!.content();
    check("HTML export opens printable draft", popupHtml.toLowerCase().includes("ai-assisted draft"));
    check("export contains kept finding text", popupHtml.includes("hairline crack above door frame"));
    check("export embeds real evidence image", popupHtml.includes("<img") && popupHtml.includes("data:image/"));
    await popup!.close();

    // ---- 10. Export JSON --------------------------------------------------
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      page.click("#export-json-btn"),
    ]);
    const report = JSON.parse(readFileSync(await download.path(), "utf8")) as {
      summary: { keptCount: number; pendingCount: number; dismissedCount: number; note: string };
      keptFindings: Array<{ observation?: string; evidence?: { dataUrl?: string; note?: string } }>;
    };
    check("JSON summary counts present", report.summary.keptCount >= 1 && report.summary.dismissedCount >= 1,
      `kept=${report.summary.keptCount} pending=${report.summary.pendingCount} dismissed=${report.summary.dismissedCount}`);
    check("JSON keptFindings present with evidence", report.keptFindings.length >= 1 &&
      report.keptFindings.every((k) => k.observation || k.evidence?.dataUrl || k.evidence?.note));

    // ---- 11. New run: starts pending, prior edits only in earlier run -----
    const run1Key = await page.locator(".review-card.state-kept").first().getAttribute("data-finding-key");
    const run1Kept = await page.locator(".review-card.state-kept").count();
    const run1Dismissed = await page.locator(".review-card.state-dismissed").count();
    await analyseFixture(page); // second run, same fixture + adapter
    await page.waitForFunction(() => document.querySelectorAll("#run-select option").length >= 2, undefined, { timeout: 30000 });
    check("second analysis adds selectable run", true);
    const run2Kept = await page.locator(".review-card.state-kept").count();
    const run2Dismissed = await page.locator(".review-card.state-dismissed").count();
    const run2Cards = await page.locator(".review-card").count();
    check("new run starts pending (no carried-over states)", run2Kept === 0 && run2Dismissed === 0 && run2Cards > 0,
      `cards=${run2Cards} kept=${run2Kept} dismissed=${run2Dismissed}`);
    check("new run evidence cards still render", run2Cards >= 1);
    // Switch back to run 1: its immutable per-run edits are intact.
    await page.selectOption("#run-select", { index: 0 });
    await page.waitForSelector(".review-card", { timeout: 10000 });
    const backKept = await page.locator(".review-card.state-kept").count();
    const backDismissed = await page.locator(".review-card.state-dismissed").count();
    const backKey = await page.locator(".review-card.state-kept").first().getAttribute("data-finding-key");
    check("earlier run still has its own kept/dismissed edits", backKept === run1Kept && backDismissed === run1Dismissed,
      `kept=${backKept}/${run1Kept} dismissed=${backDismissed}/${run1Dismissed}`);
    check("earlier run kept finding is the same evidence-grounded row", backKey === run1Key);
    await page.selectOption("#run-select", { index: 1 });
    await page.waitForSelector(".review-card", { timeout: 10000 });

    // ---- 12. Empty-kept summary is explicit, never defect-free ------------
    await page.evaluate(() => {
      document.querySelectorAll('.review-card [data-role="dismiss"]').forEach((b) => (b as HTMLButtonElement).click());
    });
    await page.waitForTimeout(800);
    const [popup2] = await Promise.all([
      page.waitForEvent("popup", { timeout: 10000 }),
      page.click("#export-html-btn"),
    ]);
    const emptyHtml = await popup2!.content();
    check("empty-kept export is explicit", /no findings were kept/i.test(emptyHtml));
    // The only allowed mention of defect-free is the negated disclaimer; strip
    // the negated phrase and assert no unqualified claim remains.
    const bareDefectFree = emptyHtml.replace(/does NOT mean the property is defect-free/gi, "");
    check("no unqualified defect-free claim", !/defect[- ]free/i.test(bareDefectFree));
    // The only allowed HDB-acceptance mention is the negation; strip it too.
    const bareHdb = emptyHtml.replace(/NOT been reviewed or accepted by HDB/gi, "");
    check("report never claims HDB acceptance", !/accepted by HDB/i.test(bareHdb));
    await popup2!.close();
  } finally {
    await browser?.close();
    server.close();
  }

  // ---- 13. Mid-flight disconnect: server accepts a reconnect -------------
  {
    const server2 = createServer({ adapter: syntheticAdapter() });
    await new Promise<void>((res) => server2.listen(PORT + 1, "127.0.0.1", res));
    await waitForServer(`http://127.0.0.1:${PORT + 1}/api/health`);
    let browser2: import("playwright-core").Browser | undefined;
    try {
      browser2 = await chromium.launch({ executablePath: CHROMIUM, args: ["--no-sandbox"] });
      const ctx = await browser2.newContext();
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${PORT + 1}/`, { waitUntil: "networkidle" });
      await page.setInputFiles("#video-input", FIXTURE);
      await page.click("#submit-btn");
      await page.waitForTimeout(300); // close while analysis is in flight
      await page.close();
      await ctx.close();
      const b3 = await chromium.launch({ executablePath: CHROMIUM, args: ["--no-sandbox"] });
      const p3 = await (await b3.newContext()).newPage();
      await p3.goto(`http://127.0.0.1:${PORT + 1}/`, { waitUntil: "networkidle" });
      check("server healthy for reconnect after mid-flight close", (await p3.title()).includes("HDB Checker"));
      await b3.close();
      // Cross-restart restore of source + pendingRequest retry panel requires a
      // persistent profile (IndexedDB is context-isolated); covered via the
      // same-context refresh path in section 7. Documented, not asserted here.
    } finally {
      await browser2?.close();
      server2.close();
    }
  }

  console.log(`\n${PASS.length} passed, ${FAIL.length} failed`);
  if (FAIL.length > 0) {
    console.log("FAILURES:\n" + FAIL.join("\n"));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
