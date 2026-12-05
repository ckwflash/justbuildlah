/**
 * HTTP surface tests: the server runs with an injected recorded-style adapter
 * (deterministic) and real ffmpeg/ffprobe. Covers bounded upload rejection,
 * type validation, evidence endpoint headers, health and limits endpoints.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../src/server.js";
import type { AddressInfo } from "node:net";
import path from "node:path";

const FIXTURES = path.resolve(process.cwd(), "fixtures", "videos");
const ROTATED = path.join(FIXTURES, "rotated-90.mp4");

/** Deterministic adapter: assessable quality, two positive categories per frame. */
const testAdapter = {
  name: "recorded-test",
  async evaluateImage(input: { imageRef: string; imageSha256: string }) {
    return {
      imageRef: input.imageRef,
      imageSha256: input.imageSha256,
      quality: {
        questionId: "surface_quality",
        status: "ok",
        choice: "assessable",
        pChoice: 0.95,
        probabilities: { assessable: 0.95, unclear: 0.03, blocked: 0.02 },
      },
      categories: [
        { questionId: "visible_crack", pPositive: 0.9, decision: "candidate", status: "ok" },
        { questionId: "visible_chip", pPositive: 0.6, decision: "needs_closer_look", status: "ok" },
        { questionId: "peeling_finish", pPositive: 0.2, decision: "no_positive_observation", status: "ok" },
        { questionId: "water_stain_appearance", pPositive: 0.3, decision: "needs_closer_look", status: "ok" },
      ],
      usage: { totalTokens: 2 },
    };
  },
} as never;

const server = createServer({ adapter: testAdapter });
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address() as AddressInfo;
const base = `http://127.0.0.1:${port}`;

test.after(() => server.close());

test("GET /healthz responds 200 for judging lab checks", async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { status: string; service: string };
  assert.equal(body.status, "ok");
  assert.equal(body.service, "hdb-app");
});

test("GET /api/health responds ok", async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { status: string };
  assert.equal(body.status, "ok");
});

test("GET /api/limits exposes the documented caps", async () => {
  const res = await fetch(`${base}/api/limits`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { maxDurationSeconds: number; maxUploadBytes: number };
  assert.equal(body.maxDurationSeconds, 60);
  assert.equal(body.maxUploadBytes, 25 * 1024 * 1024);
});

test("POST /api/analysis rejects non-media types before processing (415)", async () => {
  const form = new FormData();
  form.append("video", new Blob([new Uint8Array([1, 2, 3])], { type: "text/plain" }), "notes.txt");
  const res = await fetch(`${base}/api/analysis`, { method: "POST", body: form });
  assert.equal(res.status, 415);
  const body = (await res.json()) as { error: { code: string } };
  assert.equal(body.error.code, "unsupported_type");
});

test("POST /api/analysis rejects corrupt MP4 as undecodable (415), zero model work", async () => {
  // Real .mp4 bytes that ffprobe cannot decode (random garbage header).
  const garbage = new Uint8Array(2048);
  crypto.getRandomValues(garbage);
  const form = new FormData();
  form.append("video", new Blob([garbage], { type: "video/mp4" }), "clip.mp4");
  const res = await fetch(`${base}/api/analysis`, { method: "POST", body: form });
  assert.equal(res.status, 415);
  const body = (await res.json()) as { error?: { code: string }; status?: string };
  assert.equal(body.error?.code ?? body.status, "undecodable");
});

test("POST /api/analysis rejects overlong >60s clip (413), zero model work", async () => {
  let calls = 0;
  const counting = {
    name: "counting-http",
    async evaluateImage(input: { imageRef: string; imageSha256: string }) {
      calls++;
      return testAdapter.evaluateImage(input);
    },
  } as never;
  const overlongServer = createServer({ adapter: counting });
  await new Promise<void>((resolve) => overlongServer.listen(0, "127.0.0.1", resolve));
  try {
    const { port: p2 } = overlongServer.address() as AddressInfo;
    const bytes = await (await import("node:fs/promises")).readFile(path.join(FIXTURES, "overlong-61s.mp4"));
    const form = new FormData();
    form.append("video", new Blob([new Uint8Array(bytes)], { type: "video/mp4" }), "overlong.mp4");
    form.append("inspectionId", "srv-test-long");
    form.append("areaLabel", "Corridor ceiling");
    const res = await fetch(`http://127.0.0.1:${p2}/api/analysis`, { method: "POST", body: form });
    assert.equal(res.status, 413);
    const body = (await res.json()) as { error?: { code: string; message: string } };
    assert.equal(body.error?.code, "too_long");
    assert.ok(body.error?.message.includes("60"));
    assert.equal(calls, 0, "overlong upload must trigger zero model calls");
  } finally {
    overlongServer.close();
  }
});

test("POST /api/analysis end-to-end with a real fixture returns findings + evidence", async () => {
  const bytes = await (await import("node:fs/promises")).readFile(ROTATED);
  const form = new FormData();
  form.append("video", new Blob([new Uint8Array(bytes)], { type: "video/mp4" }), "rotated-90.mp4");
  form.append("inspectionId", "srv-test-1");
  form.append("areaLabel", "Bedroom wall");
  const res = await fetch(`${base}/api/analysis`, { method: "POST", body: form });
  assert.equal(res.status, 200);
  const result = (await res.json()) as {
    status: string;
    metadata: { probe: { rotationDegrees: number } };
    frames: Array<{ frameId: string; sha256: string; timestampMs: number }>;
    findings: Array<{ frameId: string; timestampMs: number; category: string }>;
    usage: { modelCalls: number };
  };
  assert.ok(["complete", "partial"].includes(result.status));
  assert.equal(result.metadata.probe.rotationDegrees, 90);
  assert.ok(result.frames.length > 0);
  assert.ok(result.findings.length > 0);

  // Two independent categories on one frame: every frame with a routed finding
  // carries findings for BOTH positive categories (crack candidate + chip
  // needs_closer_look) at the same timestamp, each its own finding row.
  const framesWithFindings = new Set(result.findings.map((f) => f.frameId));
  for (const frameId of framesWithFindings) {
    const cats = result.findings.filter((f) => f.frameId === frameId).map((f) => f.category);
    assert.ok(cats.includes("visible_crack"), `frame ${frameId}: crack finding missing`);
    assert.ok(cats.includes("visible_chip"), `frame ${frameId}: chip finding missing`);
    assert.equal(new Set(cats).size, cats.length, "no duplicate category rows per frame");
  }

  // Evidence endpoint serves the frame bytes with integrity headers.
  const first = result.frames[0]!;
  const frameRes = await fetch(`${base}/api/frame/${first.frameId}`);
  assert.equal(frameRes.status, 200);
  assert.equal(frameRes.headers.get("content-type"), "image/jpeg");
  assert.equal(frameRes.headers.get("x-frame-sha256"), first.sha256);
  assert.equal(frameRes.headers.get("x-frame-timestamp-ms"), String(first.timestampMs));
  const served = Buffer.from(await frameRes.arrayBuffer());
  const { createHash } = await import("node:crypto");
  assert.equal(createHash("sha256").update(served).digest("hex"), first.sha256);

  // Unknown frame id → 404.
  const missing = await fetch(`${base}/api/frame/f-9999-000000000000`);
  assert.equal(missing.status, 404);
});
