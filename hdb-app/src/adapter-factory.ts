/**
 * ClassificationAdapter wiring for the hdb-app runtime.
 *
 * Default runtime: the REAL live Decision 1 adapter (hdb-classifier), with the
 * API key supplied by the environment only (GEMINI_API_KEY / GOOGLE_API_KEY).
 * The key is never read into app code paths beyond passing it to the adapter,
 * never printed, never copied into the repo.
 *
 * Integration tests inject a deterministic adapter (e.g. the recorded-response
 * adapter from hdb-classifier) instead — the analyseVideo seam takes the
 * adapter as an explicit argument, so no network is required for tests.
 */

import { LiveDecisionAdapter } from "../../hdb-classifier/src/live-adapter.js";
import type { ClassificationAdapter } from "../../hdb-classifier/src/adapter.js";

export function buildDefaultAdapter(): ClassificationAdapter {
  // LiveDecisionAdapter reads GEMINI_API_KEY / GOOGLE_API_KEY itself at call
  // time and produces an explicit unassessed failure when absent — no key
  // handling or logging lives in this file.
  return new LiveDecisionAdapter();
}

export { RecordedResponseAdapter } from "../../hdb-classifier/src/recorded-adapter.js";
