/**
 * HDB Checker — grounded evidence descriptions (ticket 03b).
 *
 * A regular Gemini model examines candidate evidence groups (actual source
 * frame bytes + the category being checked) and returns a tentative,
 * visible-observation-only description. This module is deliberately narrow:
 *
 * - It CANNOT create categories, findings, or owner state changes. It only
 *   attaches `Finding.description` to findings that already exist in the
 *   input result.
 * - It NEVER removes, reorders, drops or merges findings. The description
 *   cap (MAX_DESCRIPTION_GROUPS = 10) limits how many groups get model
 *   descriptions; every finding beyond the cap (and every failure) keeps its
 *   category template description and the limitation is exposed.
 * - A description failure never erases a candidate: classifier findings —
 *   including needs_closer_look and reviewer-disagreement items — always
 *   remain in the review queue. An "unsupported" / "not-supported" outcome
 *   changes NOTHING about the finding's route or review state; it is recorded
 *   verbatim so the disagreement stays visible.
 * - Only tentative VISIBLE observations are allowed. Cause, measurement,
 *   severity, compliance and safety conclusions are prohibited: the prompt
 *   forbids them AND the response validator rejects outputs containing them
 *   (falls back to the category template).
 * - Bounded work: ≤10 groups per run, ≤2 concurrent requests, one finite
 *   per-request deadline, no recursive retry loop.
 *
 * The model provider is injectable for deterministic tests. The default
 * provider uses the installed @google/genai SDK with structured output
 * (responseMimeType + responseSchema) and a pinned model name; the API key
 * comes from the runtime environment only (GEMINI_API_KEY / GOOGLE_API_KEY)
 * and is never printed, logged or copied.
 */

import type {
  AnalysisResult,
  AnalysisLimitations,
  Finding,
} from "./types.js";

import {
  CATEGORY_QUESTION_IDS,
} from "../../hdb-classifier/src/questions.js";

// ---------------------------------------------------------------------------
// Local structural types (ticket 03b).
//
// Ticket 03 owns hdb-app/src/types.ts and may add the optional
// `Finding.description` field and optional `descriptionLimitations: string[]`
// on AnalysisLimitations. Until those land, these LOCAL structural types keep
// this slice compilable without touching shared files; they are deliberately
// shaped so reconciliation with 03's additions is a type-only change.
// ---------------------------------------------------------------------------

/** Grounded, tentative, visible-observation-only description of a finding. */
export interface FindingDescription {
  observation: string;
  tentativeLocation: string;
  alternativeExplanation: string;
  nextCheck: string;
  /** Evidence assessment of the description pass (never a route change). */
  outcome: "supported" | "unclear" | "not-supported";
  /** "model" for grounded descriptions, "template" for the fallback. */
  source: "model" | "template";
}

/** A finding that may carry a description (structural extension of Finding). */
export type DescribedFinding = Finding & { description?: FindingDescription };

/** AnalysisLimitations extended with the description limitations list. */
export interface DescribedLimitations extends AnalysisLimitations {
  descriptionLimitations?: string[];
}

/** Input to the injectable description provider (actual source frame bytes). */
export interface DescriptionProviderInput {
  category: string;
  mimeType: string;
  imageBase64: string;
  frameId: string;
}

/**
 * Injectable provider seam: one evidence group in, raw model output out.
 * Tests inject deterministic doubles (error / disagreement / cap / timeout /
 * malformed) and assert the actual source frame was used; the default uses
 * the installed @google/genai SDK with structured output.
 */
export type DescriptionProvider = (
  input: DescriptionProviderInput,
) => Promise<unknown>;

export interface DescriptionOptions {
  /** Injectable provider; defaults to the live SDK-backed provider. */
  provider?: DescriptionProvider;
  /**
   * Injectable per-request deadline (ms) for tests; defaults to
   * DESCRIPTION_REQUEST_TIMEOUT_MS. Always finite — never zero/absent.
   */
  requestTimeoutMs?: number;
}

/** Bounded accounting of one describeFindings run. */
export interface DescriptionUsage {
  groupsTotal: number;
  groupsDescribed: number;
  groupsFailed: number;
  groupsCapped: number;
  modelCalls: number;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  totalTokens?: number;
}

/** The describeFindings output: AnalysisResult plus structural extensions. */
export type DescribedAnalysisResult = Omit<AnalysisResult, "findings" | "limitations"> & {
  findings: DescribedFinding[];
  limitations: DescribedLimitations;
};

/** Spec limit: at most ten evidence-description groups per analysis run. */
export const MAX_DESCRIPTION_GROUPS = 10;
/** Bounded concurrency for description requests. */
export const MAX_DESCRIPTION_CONCURRENCY = 2;
/** Finite per-request deadline (ms); one attempt only — no retry loop. */
export const DESCRIPTION_REQUEST_TIMEOUT_MS = 30_000;
/** Pinned regular-Gemini description model (default; runtime-overridable). */
export const DEFAULT_DESCRIPTION_MODEL = "gemini-4-neon";
/** Field length caps enforced by the defensive validator. */
export const DESCRIPTION_FIELD_MAX_CHARS = 400;
export const DESCRIPTION_FIELD_MAX_LENGTH = 400;

/** Read the description model name from the runtime env (no config files). */
function envDescriptionModel(): string {
  const v = process.env.HDB_DESCRIPTION_MODEL;
  return v && v.trim() ? v.trim() : DEFAULT_DESCRIPTION_MODEL;
}

/** Category templates — tentative, visible-observation-only wording. */
export const CATEGORY_TEMPLATES: Record<string, string> = {
  visible_crack:
    "Classifier flagged a possible visible crack on this surface at this frame. Tentative location: inspect the flagged area of the surface shown. Next check: examine the surface in person under raking light to confirm whether a crack is present. This is a tentative visual observation only; no cause, measurement or seriousness conclusions are drawn here.",
  visible_chip:
    "Classifier flagged a possible visible chip in the finish at this frame. Tentative location: the flagged spot on the surface shown. Next check: look closely for a small localized defect where the finish is broken. This is a tentative visual observation only; no cause, measurement or seriousness conclusions are drawn here.",
  peeling_finish:
    "Classifier flagged possible peeling of the painted finish at this frame. Tentative location: the flagged area of the painted surface shown. Next check: press gently around the area to see whether the finish is lifting or hollow. This is a tentative visual observation only; no cause, measurement or seriousness conclusions are drawn here.",
  water_stain_appearance:
    "Classifier flagged a possible water-stain appearance at this frame. Tentative location: the stained-looking patch on the surface shown. Next check: compare the patch against nearby areas and check for dampness after rain. This is a tentative visual observation only; no cause, measurement or seriousness conclusions are drawn here.",
};

/** Fallback template for a category we do not have a bespoke template for. */
export const GENERIC_CATEGORY_TEMPLATE =
  "Classifier flagged this frame for a possible visible issue in category \"{category}\". Tentative location: the flagged area shown in the evidence frame. Next check: examine the area in person to confirm the visible condition. This is a tentative visual observation only; no cause, measurement or seriousness conclusions are drawn here.";

/** Human-readable template description for one category (defensive). */
export function templateDescriptionFor(category: string): string {
  const t = CATEGORY_TEMPLATES[category];
  return t ?? GENERIC_CATEGORY_TEMPLATE.replace("{category}", category);
}

// ---------------------------------------------------------------------------
// Prompt construction
// ---------------------------------------------------------------------------

const SYSTEM_INSTRUCTION =
  "You are an assistant that describes visible surface conditions in photographs of HDB flat interiors. " +
  "You examine the supplied evidence frame for ONE category of visible issue and produce a short, tentative, " +
  "visible-observation-only description. STRICT RULES: " +
  "(1) Describe only what is visibly observable in the image. " +
  "(2) NEVER state or imply cause (e.g. leaks cause, water seeped), measurement (sizes, lengths, areas, distances), " +
  "severity (mild/major/extent), compliance with any regulation or standard, or safety conclusions. " +
  "(3) Do not diagnose, do not recommend repairs beyond a simple visual next check, and do not certify anything. " +
  "(4) Give your evidence assessment as one of: supported, unclear, or not-supported — whether the image visibly supports the flagged category. " +
  "(5) Be concise: each field under 400 characters. Respond only with JSON matching the requested schema.";

const PROHIBITED_PATTERNS: RegExp[] = [
  /\bcaused by\b/i,
  /\bdue to\b/i,
  /\bseep(?:age|ing)\b.*\b(?:from|through)\b/i,
  /\b\d+(?:\.\d+)?\s*(?:mm|cm|m|metres?|meters?)\b/i,
  /\bsever(?:e|ity)\b/i,
  /\bmild\b/i,
  /\bmajor\b/i,
  /\bminor\b/i,
  /\bhairline\b/i,
  /\bcompl(?:iant|iance)\b/i,
  /\bregulation\b/i,
  /\bHDB (?:standard|guideline|rule)\b/i,
  /\bsafe\b/i,
  /\bdanger(?:ous)?\b/i,
  /\bhazard(?:ous)?\b/i,
  /\bstructur(?:e|al) (?:damage|integrity|issue)\b/i,
  /\belectrical\b/i,
];

/** True when any prohibited-claim pattern matches any description field. */
export function containsProhibitedClaims(text: string): boolean {
  return PROHIBITED_PATTERNS.some((re) => re.test(text));
}

// ---------------------------------------------------------------------------
// Structured-output schema (SDK Schema type shape)
// ---------------------------------------------------------------------------

/** Build the response schema in the SDK's Schema-union shape. */
export function buildDescriptionResponseSchema(): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      observation: { type: "string", description: "Tentative visible observation, <400 chars." },
      tentativeLocation: { type: "string", description: "Tentative visible location, <400 chars." },
      alternativeExplanation: { type: "string", description: "Alternative visible explanation, <400 chars." },
      nextCheck: { type: "string", description: "Simple visual next check, <400 chars." },
      outcome: { type: "string", enum: ["supported", "unclear", "not-supported"] },
    },
    required: ["observation", "tentativeLocation", "alternativeExplanation", "nextCheck", "outcome"],
    propertyOrdering: ["observation", "tentativeLocation", "alternativeExplanation", "nextCheck", "outcome"],
  };
}

// ---------------------------------------------------------------------------
// Defensive response validation
// ---------------------------------------------------------------------------

export interface ValidatedDescription {
  observation: string;
  tentativeLocation: string;
  alternativeExplanation: string;
  nextCheck: string;
  outcome: "supported" | "unclear" | "not-supported";
}

/**
 * Defensively validate a parsed model response:
 * shape, string types, length caps, outcome enum, and prohibited claims.
 * Returns undefined when the response is unusable (caller falls back to the
 * category template — never drops the finding).
 */
export function validateDescriptionResponse(parsed: unknown): ValidatedDescription | undefined {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  const obj = parsed as Record<string, unknown>;
  const field = (k: string): string | undefined => {
    const v = obj[k];
    if (typeof v !== "string") return undefined;
    const s = v.trim();
    if (!s || s.length > DESCRIPTION_FIELD_MAX_CHARS) return undefined;
    return s;
  };
  const observation = field("observation");
  const tentativeLocation = field("tentativeLocation");
  const alternativeExplanation = field("alternativeExplanation");
  const nextCheck = field("nextCheck");
  const outcome = obj["outcome"];
  if (!observation || !tentativeLocation || !alternativeExplanation || !nextCheck) return undefined;
  if (
    outcome !== "supported" &&
    outcome !== "unclear" &&
    outcome !== "not-supported"
  ) {
    return undefined;
  }
  const combined = `${observation} ${tentativeLocation} ${alternativeExplanation} ${nextCheck}`;
  if (containsProhibitedClaims(combined)) return undefined;
  return {
    observation,
    tentativeLocation,
    alternativeExplanation,
    nextCheck,
    outcome,
  };
}

/**
 * Best-effort parse of the model response: accepts an object, a JSON string,
 * or a wrapper shape like {description: {...}} or the SDK GenerateContentResponse.
 * Returns undefined when nothing usable can be extracted.
 */
export function parseDescriptionPayload(raw: unknown): unknown {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  // SDK GenerateContentResponse-like: text getter holds the JSON string.
  const text = obj["text"];
  if (typeof text === "string" && text.trim()) {
    try {
      const inner = JSON.parse(text);
      if (typeof inner === "object" && inner !== null) return inner;
    } catch {
      /* fall through to other shapes */
    }
  }
  // Candidates shape: candidates[0].content.parts[0].text
  const candidates = obj["candidates"];
  if (Array.isArray(candidates) && candidates.length > 0) {
    const c0 = candidates[0] as Record<string, unknown> | undefined;
    const content = c0?.["content"] as Record<string, unknown> | undefined;
    const parts = content?.["parts"];
    if (Array.isArray(parts) && parts.length > 0) {
      const p0 = parts[0] as Record<string, unknown> | undefined;
      if (typeof p0?.["text"] === "string") {
        try {
          const inner = JSON.parse(p0["text"] as string);
          if (typeof inner === "object" && inner !== null) return inner;
        } catch {
          /* fall through */
        }
      }
    }
  }
  // Wrapper shape {description: {...}} from a test double.
  if (typeof obj["description"] === "object" && obj["description"] !== null) {
    return obj["description"];
  }
  // Already-shaped object: assume it IS the description payload.
  return obj;
}

// ---------------------------------------------------------------------------
// Default live provider (installed @google/genai SDK, structured output)
// ---------------------------------------------------------------------------

interface LoadedSdk {
  GoogleGenAI: new (options: { apiKey: string }) => {
    models: {
      generateContent: (params: Record<string, unknown>) => Promise<unknown>;
    };
  };
}

let cachedSdk: LoadedSdk | undefined;
let cachedSdkLoadFailed = false;

async function loadGenaiSdk(): Promise<LoadedSdk | undefined> {
  if (cachedSdk) return cachedSdk;
  if (cachedSdkLoadFailed) return undefined;
  try {
    const mod = await import("@google/genai");
    cachedSdk = { GoogleGenAI: mod.GoogleGenAI as unknown as LoadedSdk["GoogleGenAI"] };
    return cachedSdk;
  } catch {
    cachedSdkLoadFailed = true;
    return undefined;
  }
}

/** Extract the JSON text from the SDK GenerateContentResponse (defensive). */
export function extractTextFromSdkResponse(response: unknown): string | undefined {
  if (typeof response !== "object" || response === null) return undefined;
  const obj = response as Record<string, unknown>;
  if (typeof obj["text"] === "string" && obj["text"].trim()) return obj["text"];
  const candidates = obj["candidates"];
  if (Array.isArray(candidates) && candidates.length > 0) {
    const c0 = candidates[0] as Record<string, unknown> | undefined;
    const content = c0?.["content"] as Record<string, unknown> | undefined;
    const parts = content?.["parts"];
    if (Array.isArray(parts) && parts.length > 0) {
      const p0 = parts[0] as Record<string, unknown> | undefined;
      if (typeof p0?.["text"] === "string" && (p0["text"] as string).trim()) {
        return p0["text"] as string;
      }
    }
  }
  return undefined;
}

/**
 * Default provider: one bounded structured-output generateContent call to the
 * pinned model with the actual inline image. Returns the parsed description
 * object; throws on any failure (caller falls back to the template).
 */
export async function defaultDescriptionProvider(
  input: DescriptionProviderInput,
): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Description model unavailable: GEMINI_API_KEY or GOOGLE_API_KEY is not set in the runtime environment.",
    );
  }
  const sdk = await loadGenaiSdk();
  if (!sdk) {
    throw new Error("Description model unavailable: the @google/genai SDK could not be loaded.");
  }
  const client = new sdk.GoogleGenAI({ apiKey });
  const responseMimeType = "application/json";
  const responseSchema = buildDescriptionResponseSchema();
  const prompt =
    `Category being checked: ${input.category}\n` +
    "Describe ONLY the visible condition in this evidence frame relevant to this category. " +
    "Follow the strict rules you have been given. Return JSON with fields observation, " +
    "tentativeLocation, alternativeExplanation, nextCheck, outcome.";
  const response = await client.models.generateContent({
    model: envDescriptionModel(),
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          { inlineData: { mimeType: input.mimeType, data: input.imageBase64 } },
        ],
      },
    ],
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0,
      responseMimeType,
      responseSchema,
      abortSignal: AbortSignal.timeout(DESCRIPTION_REQUEST_TIMEOUT_MS),
    },
  });
  const text = extractTextFromSdkResponse(response);
  if (!text) {
    throw new Error("Description model returned no text content.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Description model returned text that is not valid JSON.");
  }
}

// ---------------------------------------------------------------------------
// Public seam
// ---------------------------------------------------------------------------

/** Grouping key: exact same frame + exact same category. */
interface EvidenceGroup {
  category: string;
  frameId: string;
  findings: Finding[];
}

/** Group findings by (frameId, category) in first-appearance order. */
export function groupFindingsForDescription(findings: Finding[]): EvidenceGroup[] {
  const groups: EvidenceGroup[] = [];
  const index = new Map<string, EvidenceGroup>();
  for (const f of findings) {
    const key = `${f.frameId}\u0000${f.category}`;
    const existing = index.get(key);
    if (existing) {
      existing.findings.push(f);
    } else {
      const g: EvidenceGroup = { category: f.category, frameId: f.frameId, findings: [f] };
      groups.push(g);
      index.set(key, g);
    }
  }
  return groups;
}

/** Build the inline image part for the provider (actual source frame bytes). */
function providerInputFor(
  group: EvidenceGroup,
  evidence: Map<string, Buffer>,
  mimeType: string,
): DescriptionProviderInput | undefined {
  const bytes = evidence.get(group.frameId);
  if (!bytes || bytes.length === 0) return undefined;
  return {
    category: group.category,
    frameId: group.frameId,
    mimeType,
    imageBase64: bytes.toString("base64"),
  };
}

/** Race a provider call against the finite per-request deadline. */
function withTimeout<T>(p: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`description request timed out after ${timeoutMs} ms`)),
      timeoutMs,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/** Run promise-producing workers with bounded concurrency (≤2). */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<Array<{ ok: true; value: R; index: number } | { ok: false; error: Error; index: number }>> {
  const results: Array<{ ok: true; value: R; index: number } | { ok: false; error: Error; index: number }> = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { ok: true, value: await fn(items[i]!, i), index: i };
      } catch (err) {
        results[i] = { ok: false, error: err instanceof Error ? err : new Error(String(err)), index: i };
      }
    }
  }
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * THE description seam: attach tentative, grounded descriptions to an
 * existing AnalysisResult without altering its findings.
 *
 * Grouping: only exact same (frameId, category) findings share a group —
 * different physical issues are never auto-merged. Groups are described up
 * to MAX_DESCRIPTION_GROUPS; the rest (and every failure) fall back to the
 * category template with an explicit limitation. The output is a NEW result
 * object; the input result and its findings array are never mutated.
 */
export async function describeFindings(
  result: AnalysisResult,
  evidence: Map<string, Buffer>,
  options?: DescriptionOptions,
): Promise<AnalysisResult> {
  const startedAt = Date.now();
  const findings = result.findings;
  const provider = options?.provider ?? defaultDescriptionProvider;
  const cap = MAX_DESCRIPTION_GROUPS;
  const timeoutMs =
    options?.requestTimeoutMs && options.requestTimeoutMs > 0
      ? options.requestTimeoutMs
      : DESCRIPTION_REQUEST_TIMEOUT_MS;

  // Structurally extended limitations (03 may add descriptionLimitations).
  const limitations = {
    ...result.limitations,
    descriptionLimitations: [...(result.limitations.descriptionLimitations ?? [])],
  };

  // Findings carry descriptions as a NEW array of NEW finding objects —
  // the input findings and result are never mutated (no owner state change,
  // no dropping, no reordering).
  const describedFindings: DescribedFinding[] = findings.map((f) => ({ ...f }));
  const usage: DescriptionUsage = {
    groupsTotal: 0,
    groupsDescribed: 0,
    groupsFailed: 0,
    groupsCapped: 0,
    modelCalls: 0,
    totalInputTokens: undefined,
    totalOutputTokens: undefined,
    totalTokens: undefined,
  };

  // Every finding initially gets a template description. Model descriptions
  // overwrite templates only when the validated outcome is usable.
  for (const f of describedFindings) {
    f.description = {
      observation: templateDescriptionFor(f.category),
      tentativeLocation: "the flagged area of the surface shown in the evidence frame",
      alternativeExplanation: "another visible surface condition or lighting effect that can look like this category",
      nextCheck: "examine the area in person in better light to confirm the visible condition",
      outcome: "unclear",
      source: "template",
    };
  }

  const groups = groupFindingsForDescription(findings);
  if (groups.length === 0) {
    // Nothing to describe: no groups, no model calls, no extra limitations.
    if (result.findings.length === 0) {
      limitations.descriptionLimitations!.push(
        "No candidate or closer-look findings were present, so no evidence descriptions were requested.",
      );
    }
    return { ...result, limitations, findings: describedFindings };
  }

  const cappedCount = Math.max(0, groups.length - cap);
  usage.groupsTotal = groups.length;
  usage.groupsCapped = cappedCount;

  const descriptionModel = envDescriptionModel();

  const scheduled = groups.slice(0, cap);

  const frameMime = new Map<string, string>();
  for (const frame of result.frames) frameMime.set(frame.frameId, frame.mimeType);

  const describeGroup = async (
    group: EvidenceGroup,
  ): Promise<{ findingId: string; description: FindingDescription } | { error: Error }> => {
    const mimeType = frameMime.get(group.frameId) ?? "image/jpeg";
    const input = providerInputFor(group, evidence, mimeType);
    if (!input) {
      // Throwing (not returning) lets mapWithConcurrency record the failure.
      throw new Error(`no evidence bytes for frame ${group.frameId}`);
    }
    // One finite attempt per group — no recursive retry loop.
    const raw = await withTimeout(
      Promise.resolve(provider(input)).then((v) => v as unknown),
      timeoutMs,
    );
    const parsed = parseDescriptionPayload(raw);
    const validated = validateDescriptionResponse(parsed);
    if (!validated) {
      throw new Error("description response failed defensive validation (shape/length/outcome or prohibited claims)");
    }
    return {
      findingId: group.findings[0]!.findingId,
      description: {
        observation: validated.observation,
        tentativeLocation: validated.tentativeLocation,
        alternativeExplanation: validated.alternativeExplanation,
        nextCheck: validated.nextCheck,
        outcome: validated.outcome,
        source: "model",
      },
    };
  };

  const outcomes = await mapWithConcurrency(scheduled, MAX_DESCRIPTION_CONCURRENCY, describeGroup);

  let described = 0;
  let failed = 0;
  const failureReasons: string[] = [];
  for (const o of outcomes) {
    const group = scheduled[o.index]!;
    if (o.ok) {
      described++;
      // Every finding in the group gets the same grounded description.
      for (const f of group.findings) {
        const target = describedFindings.find((d) => d.findingId === f.findingId);
        if (target) target.description = { ...(o.value as { description: FindingDescription }).description };
      }
    } else {
      failed++;
      failureReasons.push(`${group.findings[0]!.findingId}: ${o.error.message}`);
    }
  }
  usage.groupsDescribed = described;
  usage.groupsFailed = failed;
  usage.modelCalls = scheduled.length;

  const descriptionLimitations = limitations.descriptionLimitations!;

  if (cappedCount > 0) {
    descriptionLimitations.push(
      `Description cap reached: only ${cap} of ${groups.length} evidence groups received model descriptions; the remaining ${cappedCount} group(s) keep template descriptions and their findings are fully retained (never removed).`,
    );
  }
  if (failed > 0) {
    descriptionLimitations.push(
      `${failed} of ${scheduled.length} scheduled description group(s) failed or were rejected and keep template descriptions; their findings are fully retained. First failure: ${failureReasons[0] ?? "unknown"}`,
    );
  }
  if (scheduled.length > 0 && described === 0 && failed === scheduled.length) {
    descriptionLimitations.push(
      `No model descriptions could be produced in this run (${scheduled.length} attempted). All findings keep template descriptions and remain in the review queue with their classifier routes unchanged.`,
    );
  }

  // Note the model name used (informational; no key material, ever).
  limitations.descriptionLimitations!.push(
    `Descriptions generated with model ${descriptionModel}; ${described} group(s) got model descriptions, ${failed} failed/rejected, ${cappedCount} beyond the ${cap}-group cap. Descriptions are tentative visible observations only — never cause, measurement, severity, compliance or safety conclusions, and never a change to review state.`,
  );

  return {
    ...result,
    limitations,
    findings: describedFindings,
  };
}

/** Re-export for consumers that want the capability marker without types.ts. */
export { CATEGORY_QUESTION_IDS };
