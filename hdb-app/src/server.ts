/**
 * HDB Checker — HTTP server (ticket 02).
 *
 * One Cloud Run-shaped service: static browser build + analysis operation.
 *
 * Endpoints:
 *   GET  /healthz            — liveness (judging labs / deployment checks)
 *   GET  /api/health          — liveness alias
 *   GET  /api/limits          — displayed limits (size/duration/formats)
 *   POST /api/analysis        — multipart upload {video, inspectionId, areaLabel}
 *                               → AnalysisResult JSON (evidence via /api/frame)
 *   GET  /api/frame/:frameId  — evidence image (JPEG) for a returned frameId
 *
 * Upload handling: the request body is streamed to a unique temp file with a
 * hard byte cap (25 MiB) — oversized uploads are rejected mid-stream BEFORE
 * any media or model processing. Duration and decodability are checked with
 * ffprobe inside analyseVideo before any model call. Filenames never reach a
 * shell: every child process uses argument arrays.
 */

import http from "node:http";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { existsSync, statSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import busboy from "busboy";

import { analyseVideo } from "./analysis.js";
import { buildDefaultAdapter } from "./adapter-factory.js";
import type { AnalysisResult, ClassificationAdapter, ExtractedFrame } from "./types.js";
import {
  MAX_DURATION_SECONDS,
  MAX_UPLOAD_BYTES,
  SUPPORTED_EXTENSIONS,
  SUPPORTED_MIME_TYPES,
} from "./types.js";

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? "0.0.0.0";

interface FrameStoreEntry {
  bytes: Buffer;
  mimeType: string;
  sha256: string;
  timestampMs: number;
  analysisId: string;
}

/**
 * Evidence store for the running process. Process-local and bounded — Cloud
 * Run temp memory is NOT durable user storage (spec). Keeps evidence for the
 * most recent analyses only; /api/frame answers 404 for anything else.
 */
const frameStore = new Map<string, FrameStoreEntry>();
const MAX_STORED_FRAMES = 400;
const recentAnalysisIds: string[] = [];

function rememberAnalysis(result: AnalysisResult, frameBytes: Map<string, Buffer>): void {
  for (const frame of result.frames) {
    const bytes = frameBytes.get(frame.frameId);
    if (!bytes) continue;
    frameStore.set(frame.frameId, {
      bytes,
      mimeType: frame.mimeType,
      sha256: frame.sha256,
      timestampMs: frame.timestampMs,
      analysisId: result.metadata.analysisId,
    });
  }
  recentAnalysisIds.push(result.metadata.analysisId);
  while (recentAnalysisIds.length > 3) {
    const oldest = recentAnalysisIds.shift();
    if (!oldest) break;
    for (const [id, entry] of frameStore) {
      if (entry.analysisId === oldest) frameStore.delete(id);
    }
  }
  while (frameStore.size > MAX_STORED_FRAMES) {
    const oldestKey = frameStore.keys().next().value;
    if (oldestKey === undefined) break;
    frameStore.delete(oldestKey);
  }
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(data),
    "cache-control": "no-store",
  });
  res.end(data);
}

interface UploadParsed {
  videoPath: string;
  videoSize: number;
  fields: Record<string, string>;
  declaredMime: string;
  originalName: string;
}

interface Rejection {
  status: number;
  code: string;
  message: string;
  guidance: string;
}

/**
 * Streaming multipart parse with busboy (pinned dependency): file bytes are
 * piped to disk in bounded chunks (never fully buffered in memory), the 25 MiB
 * cap is enforced on the file part with early abort, and part/field counts are
 * bounded against multipart abuse.
 */
const MAX_MULTIPART_PARTS = 10;
const MAX_MULTIPART_FIELDS = 16;
const MAX_FIELD_BYTES = 4 * 1024; // per text field

async function parseMultipart(
  req: http.IncomingMessage,
  boundary: string,
  tmpDir: string,
): Promise<{ parsed?: UploadParsed; rejection?: Rejection }> {
  const videoPath = path.join(tmpDir, "upload.bin");
  const fields: Record<string, string> = {};

  return await new Promise((resolve) => {
    let parsed: UploadParsed | undefined;
    let fileBytes = 0;
    let partCount = 0;
    let fieldCount = 0;
    let settled = false;
    let fileHandleClosed = true;

    const finish = (rejection?: Rejection): void => {
      if (settled) return;
      settled = true;
      if (rejection) {
        void rm(videoPath, { force: true });
        resolve({ rejection });
      } else {
        resolve({ parsed });
      }
    };

    const bb = busboy({
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      limits: {
        fileSize: MAX_UPLOAD_BYTES,
        files: MAX_MULTIPART_PARTS,
        fields: MAX_MULTIPART_FIELDS,
        fieldSize: MAX_FIELD_BYTES,
      },
    });

    bb.on("file", (_name: string, stream: Readable, info: { filename: string; mimeType: string }) => {
      partCount++;
      if (parsed) {
        // Second file part: reject rather than silently overwrite.
        req.unpipe(bb);
        stream.resume();
        finish({
          status: 400,
          code: "too_many_parts",
          message: "Upload contains more than one file part.",
          guidance: "Send exactly one video file per request.",
        });
        return;
      }
      fileHandleClosed = false;
      const out = createWriteStream(videoPath);
      stream.on("data", (chunk: Buffer) => {
        fileBytes += chunk.length;
        if (fileBytes > MAX_UPLOAD_BYTES) {
          req.unpipe(bb);
          bb.removeAllListeners();
          out.destroy();
          fileHandleClosed = true;
          finish({
            status: 413,
            code: "too_large",
            message: `Upload exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MiB limit.`,
            guidance: "Trim or compress the clip to under 25 MiB (shorter duration or lower resolution) and try again.",
          });
        }
      });
      stream.pipe(out);
      out.on("finish", () => {
        fileHandleClosed = true;
        parsed = {
          videoPath,
          videoSize: fileBytes,
          fields,
          declaredMime: (info.mimeType ?? "").toLowerCase(),
          originalName: info.filename ?? "upload",
        };
      });
      out.on("error", (err) => {
        fileHandleClosed = true;
        finish({ status: 500, code: "read_failed", message: `Could not store upload: ${err.message}`, guidance: "Retry the upload." });
      });
      stream.on("limit", () => {
        // busboy fileSize cap hit (defence in depth alongside the data cap).
        req.unpipe(bb);
        out.destroy();
        fileHandleClosed = true;
        finish({
          status: 413,
          code: "too_large",
          message: `Upload exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MiB limit.`,
          guidance: "Trim or compress the clip to under 25 MiB and try again.",
        });
      });
    });

    bb.on("field", (name: string, value: string) => {
      fieldCount++;
      if (fieldCount <= MAX_MULTIPART_FIELDS) fields[name] = value.slice(0, MAX_FIELD_BYTES);
    });

    bb.on("partsLimit", () =>
      finish({ status: 400, code: "too_many_parts", message: "Upload contains too many multipart parts.", guidance: "Send one video file and a few text fields." }),
    );
    bb.on("fieldsLimit", () =>
      finish({ status: 400, code: "too_many_parts", message: "Upload contains too many form fields.", guidance: "Send fewer text fields." }),
    );
    bb.on("error", (err: Error) =>
      finish({ status: 400, code: "read_failed", message: `Malformed multipart body: ${err.message}`, guidance: "Retry the upload from the browser form." }),
    );
    bb.on("close", () => {
      if (!fileHandleClosed) {
        // File write still in flight; wait for finish/error to settle.
        const poll = setInterval(() => {
          if (fileHandleClosed) {
            clearInterval(poll);
            finish();
          }
        }, 10);
      } else {
        finish();
      }
    });

    req.on("error", (err) =>
      finish({ status: 400, code: "read_failed", message: `Upload stream failed: ${err.message}`, guidance: "Retry the upload." }),
    );
    req.pipe(bb);
  });
}

/** Static assets from the built browser bundle. */
const PUBLIC_DIR = path.resolve(process.cwd(), "dist", "public");
const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

function serveStatic(res: http.ServerResponse, urlPath: string): void {
  const rel = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^([/\\])+/, ""));
  if (filePath.startsWith(PUBLIC_DIR) && existsSync(filePath) && statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "content-type": MIME_BY_EXT[ext] ?? "application/octet-stream" });
    res.end(readFileSync(filePath));
    return;
  }
  // SPA fallback.
  const index = path.join(PUBLIC_DIR, "index.html");
  if (existsSync(index)) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(readFileSync(index));
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Not found (browser build missing — run npm run build in hdb-app).");
}

export interface ServerOptions {
  /** Injectable adapter for deterministic tests; defaults to the live env-key adapter. */
  adapter?: ClassificationAdapter;
}

export function createServer(options?: ServerOptions): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    try {
      if (req.method === "GET" && (url.pathname === "/healthz" || url.pathname === "/api/health")) {
        json(res, 200, { status: "ok", service: "hdb-app", ticket: "02" });
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/limits") {
        json(res, 200, {
          maxDurationSeconds: MAX_DURATION_SECONDS,
          maxUploadBytes: MAX_UPLOAD_BYTES,
          supportedMimeTypes: SUPPORTED_MIME_TYPES,
          supportedExtensions: SUPPORTED_EXTENSIONS,
          note: "Limits are enforced on both the browser and the server before any model processing.",
        });
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/api/frame/")) {
        const frameId = decodeURIComponent(url.pathname.slice("/api/frame/".length));
        const entry = frameStore.get(frameId);
        if (!entry) {
          json(res, 404, {
            error: "frame_not_found",
            message: "Evidence frame is not available (the evidence store is process-local and bounded).",
          });
          return;
        }
        res.writeHead(200, {
          "content-type": entry.mimeType,
          "x-frame-sha256": entry.sha256,
          "x-frame-timestamp-ms": String(entry.timestampMs),
        });
        res.end(entry.bytes);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/analysis") {
        const contentType = req.headers["content-type"] ?? "";
        const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
        if (!contentType || !boundaryMatch) {
          json(res, 400, {
            error: {
              code: "unsupported_type",
              message: "Expected multipart/form-data with a video file.",
              guidance: "Submit the analysis form from the browser interface.",
            },
          });
          return;
        }
        const boundary = (boundaryMatch[1] ?? boundaryMatch[2] ?? "").trim();
        const tmpDir = path.join(os.tmpdir(), `hdb-upload-${randomUUID()}`);
        await mkdir(tmpDir, { recursive: true });
        try {
          const { parsed, rejection } = await parseMultipart(req, boundary, tmpDir);
          if (rejection) {
            json(res, rejection.status, { error: rejection });
            return;
          }
          if (!parsed || parsed.videoSize === 0) {
            json(res, 400, {
              error: { code: "no_file", message: "No video file was received.", guidance: "Choose a video file in the form and submit again." },
            });
            return;
          }

          // Cheap pre-probe container check (filename/declared MIME only —
          // decodability and duration are probed next, still pre-model).
          const ext = parsed.originalName.toLowerCase().split(".").pop() ?? "";
          const mimeOk = SUPPORTED_MIME_TYPES.some((m) => parsed.declaredMime.startsWith(m));
          const extOk = (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
          if (!mimeOk && !extOk) {
            json(res, 415, {
              error: {
                code: "unsupported_type",
                message: `Unsupported file type (${parsed.declaredMime || `.${ext}`}). This slice accepts MP4 and WebM.`,
                guidance: "Export the clip as MP4 (H.264) or WebM from your phone or computer, then upload again.",
              },
            });
            return;
          }

          const frameBytes = new Map<string, Buffer>();
          // Server-side cancellation: a client disconnect aborts the analysis
          // controller, which stops SCHEDULING new provider calls; work the
          // provider already accepted may still finish and is preserved as
          // partial results (never discarded).
          const abortController = new AbortController();
          req.on("close", () => {
            if (!res.writableEnded) abortController.abort(new Error("client disconnected"));
          });
          const runId = `run-${randomUUID()}`; // versioned run identifier: a retry creates a NEW run and never overwrites a completed prior run
          let result = await analyseVideo(
            {
              videoPath: parsed.videoPath,
              originalName: parsed.originalName,
              inspectionId: sanitizeId(parsed.fields.inspectionId ?? "") || `insp-${randomUUID()}`,
              areaLabel: (parsed.fields.areaLabel ?? "").slice(0, 200) || "Unlabelled area",
              runId,
            },
            options?.adapter ?? buildDefaultAdapter(),
            {
              signal: abortController.signal,
              // Embed evidence data URLs in the accepted result: the
              // process-local /api/frame store alone is unsafe across Cloud
              // Run instances. Omissions past the 16 MiB budget are explicit.
              embedEvidenceDataUrls: true,
              onFrameExtracted: (frame: ExtractedFrame, bytes: Buffer) => {
                frameBytes.set(frame.frameId, bytes);
              },
            },
          );

          // Description grounding (03b): one integration point after
          // analyseVideo, before remember/response. A catastrophic description
          // failure must never erase classifier findings — the original
          // findings are retained with an explicit limitation.
          try {
            const { describeFindings } = await import("./descriptions.js");
            result = await describeFindings(result, frameBytes);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            result = {
              ...result,
              limitations: {
                ...result.limitations,
                descriptionNote: `Automatic description of findings failed (${message}); classification findings are preserved without model descriptions.`,
              },
            };
          }

          // Map well-defined failure codes to precise HTTP statuses.
          if (result.status === "failed") {
            const code = result.error?.code ?? "analysis_failed";
            const status = code === "too_long" ? 413 : code === "undecodable" ? 415 : 422;
            json(res, status, result);
            return;
          }

          rememberAnalysis(result, frameBytes);
          json(res, 200, result);
          return;
        } finally {
          await rm(tmpDir, { recursive: true, force: true });
        }
      }
      if (req.method === "GET" && !url.pathname.startsWith("/api/")) {
        serveStatic(res, url.pathname);
        return;
      }
      json(res, 404, { error: "not_found" });
    } catch (err) {
      // True finally semantics: unexpected errors inside the analysis path
      // (including mid-analysis throws) still fall through to the upload-dir
      // cleanup in the enclosing finally, then surface a structured 500 —
      // never a clean-looking result and never a dangling temp dir.
      const message = err instanceof Error ? err.message : String(err);
      json(res, 500, { error: { code: "internal", message, guidance: "Retry the analysis. If it repeats, shorten the clip." } });
    }
  });
}

function sanitizeId(v: string): string {
  return v.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

const isDirectRun = process.argv[1] && (process.argv[1].endsWith("server.ts") || process.argv[1].endsWith("server.js"));
if (isDirectRun) {
  createServer().listen(PORT, HOST, () => {
    console.log(`hdb-app listening on http://${HOST}:${PORT}`);
  });
}
