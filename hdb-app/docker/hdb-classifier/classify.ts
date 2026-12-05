/**
 * runClassification: the shared path both the CLI and tests cross. One image
 * through one adapter, then routing. Audit details are preserved verbatim.
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type {
  ClassificationAdapter,
  EvaluateImageInput,
  EvaluateImageResult,
} from "./adapter.js";
import { routeImage, type RoutingResult } from "./routing.js";

const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/gif",
  "image/bmp",
  "image/tiff",
]);

export interface ClassificationAudit {
  adapter: string;
  image: { ref: string; sha256: string; bytes: number; mimeType: string };
  questionSetVersion: string;
  schemaVersion: string;
  thresholdsVersion: string;
  result: EvaluateImageResult;
  routing: RoutingResult;
}

export function mimeFromExtension(path: string): string | undefined {
  const ext = path.toLowerCase().split(".").pop();
  switch (ext) {
    case "png": return "image/png";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "heic": return "image/heic";
    case "heif": return "image/heif";
    case "gif": return "image/gif";
    case "bmp": return "image/bmp";
    case "tif":
    case "tiff": return "image/tiff";
    default: return undefined;
  }
}

/** Load image bytes into adapter input (hash from the exact bytes sent). */
export async function loadImageInput(
  path: string,
  mimeTypeOverride?: string,
): Promise<EvaluateImageInput> {
  const bytes = await readFile(path);
  const mimeType = mimeTypeOverride ?? mimeFromExtension(path);
  if (!mimeType || !ALLOWED_MIME.has(mimeType)) {
    throw new Error(
      `Unsupported image type for "${path}" (detected: ${mimeType ?? "unknown"}). ` +
        "Supported: png, jpeg, webp, heic, heif, gif, bmp, tiff.",
    );
  }
  return {
    imageRef: path,
    imageSha256: createHash("sha256").update(bytes).digest("hex"),
    imageBase64: bytes.toString("base64"),
    mimeType,
  };
}

export async function runClassification(
  adapter: ClassificationAdapter,
  input: EvaluateImageInput,
): Promise<ClassificationAudit> {
  const result = await adapter.evaluateImage(input);
  const categories = result.categories ?? [];
  const routing = routeImage(result.quality, categories);
  return {
    adapter: adapter.name,
    image: {
      ref: input.imageRef,
      sha256: input.imageSha256,
      bytes: Math.ceil((input.imageBase64.length * 3) / 4),
      mimeType: input.mimeType,
    },
    questionSetVersion: routing.questionSetVersion,
    schemaVersion: routing.schemaVersion,
    thresholdsVersion: routing.thresholdsVersion,
    result,
    routing,
  };
}
