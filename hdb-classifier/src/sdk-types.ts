/**
 * Type-only bridge to the pinned @google/genai SDK declarations.
 *
 * These are the REAL installed types (hdb-classifier/node_modules/@google/genai
 * dist/genai.d.ts), not hand-written approximations, so a contract mistake in
 * the live adapter is a compile error rather than a silent runtime mismatch.
 */

export type {
  Decisions,
  GoogleGenAIOptions,
  HttpOptions,
} from "@google/genai";
