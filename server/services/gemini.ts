/**
 * Gemini 4 Video + Audio multimodal calibration engine.
 *
 * Watches hand motions, utensils, pour speeds, flame height and steam while
 * simultaneously listening to dialect / Singlish narration AND cooking acoustics
 * (sizzle, crackle, bubbling, wok clatter), converting every vague
 * "agak-agak" phrase into concrete calibrated measurements — and cross-checks
 * what the cook SAYS against what their hands ACTUALLY DO.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI, Type, type GenerateContentResponse, type Part, type Schema } from '@google/genai';
import type {
  AskCookResponse,
  CalibratedIngredient,
  RecipeCard,
  RecipeStep,
} from '../../shared/types';

const MAX_UPLOAD_BYTES_INLINE = 18 * 1024 * 1024; // Files API friendly fallback threshold
const POLL_INTERVAL_MS = 1500;
const POLL_TIMEOUT_MS = 60_000;

let cachedClient: GoogleGenAI | null = null;

export function getConfiguredModel(): string {
  return process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
}

export function hasGeminiApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
}

function getClient(): GoogleGenAI {
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return cachedClient;
}

/** Deduplicated model fallback chain. */
export function getModelChain(): string[] {
  return Array.from(
    new Set([getConfiguredModel(), 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-2.5-flash'])
  );
}

function isModelNotFoundError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    status === 404 ||
    /404/.test(msg) ||
    /model.*(not found|not supported|unsupported|does not exist|not exist)/i.test(msg) ||
    /NOT_FOUND/i.test(msg)
  );
}

/**
 * Run a generateContent call with automatic model fallback.
 * Returns the result plus the model that actually succeeded.
 */
async function generateWithFallback<T>(
  makeCall: (model: string) => Promise<T>
): Promise<{ result: T; model: string }> {
  const chain = getModelChain();
  let lastErr: unknown;
  for (const model of chain) {
    try {
      const result = await makeCall(model);
      if (model !== getConfiguredModel()) {
        console.log(`[gemini] fallback engaged — "${model}" succeeded (configured "${getConfiguredModel()}" failed)`);
      } else {
        console.log(`[gemini] using configured model "${model}"`);
      }
      return { result, model };
    } catch (err) {
      if (isModelNotFoundError(err)) {
        console.warn(`[gemini] model "${model}" not available (${(err as Error).message}), trying next...`);
        lastErr = err;
        continue;
      }
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All Gemini models in fallback chain failed');
}

function extractText(res: GenerateContentResponse): string {
  const parts: Part[] = res.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Structured JSON schema matching RecipeCard content fields
// ---------------------------------------------------------------------------

const recipeResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Dish name, English, evocative but concise' },
    subtitle: { type: Type.STRING, description: 'One-line poetic subtitle' },
    cookName: { type: Type.STRING, description: 'Who is cooking / teaching, e.g. "Ah Ma (Grandma Mei Ling)". Use cookName hint if provided.' },
    heritageTag: { type: Type.STRING, description: 'Cultural/regional heritage tag, e.g. "Teochew-Singaporean Home Cooking"' },
    familyStory: { type: Type.STRING, description: 'Short warm heirloom story inferred from tone, setting and narration' },
    detectedLanguages: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Languages/dialects detected, e.g. ["Hokkien","Singlish","Mandarin"]' },
    servings: { type: Type.NUMBER },
    prepTimeMin: { type: Type.NUMBER },
    cookTimeMin: { type: Type.NUMBER },
    difficulty: { type: Type.STRING, enum: ['Everyday', 'Weekend Classic', 'Heirloom Mastery'] },
    calibrationSummary: { type: Type.STRING, description: 'Summary of spoken vs visual calibrations performed' },
    agakMomentsCalibrated: { type: Type.NUMBER, description: 'Count of vague agak-agak moments converted to concrete measurements' },
    secretTips: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Key cooking wisdom / secret tips from the cook, verbatim where possible" },
    ingredients: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          name: { type: Type.STRING },
          originalPhrase: { type: Type.STRING, description: 'Exact vague phrase spoken by the cook, e.g. "agak-agak one scoop", "sikit garam", "一点点酱油"' },
          originalLanguage: { type: Type.STRING },
          calibratedAmount: { type: Type.STRING, description: 'Calibrated metric quantity, e.g. "2 tbsp (30 ml)"' },
          numericAmount: { type: Type.NUMBER },
          unit: { type: Type.STRING, description: 'e.g. tbsp, g, ml, cloves' },
          visualEvidence: { type: Type.STRING, description: 'How Gemini visually calibrated this: utensil, fill level, pour duration, timestamps' },
          timestampSec: { type: Type.NUMBER },
          confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          mismatchAlert: { type: Type.STRING, description: 'EXACT discrepancy explanation when the spoken amount contradicts the visual pour/scoop; empty string when consistent' },
        },
        required: ['id', 'name', 'originalPhrase', 'calibratedAmount', 'visualEvidence', 'timestampSec', 'confidence'],
      },
    },
    steps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          startSec: { type: Type.NUMBER },
          endSec: { type: Type.NUMBER },
          keyframeSec: { type: Type.NUMBER, description: 'Peak action moment within [startSec, endSec]' },
          originalQuote: { type: Type.STRING, description: 'Verbatim quote in Mandarin/dialect/Singlish/English' },
          phoneticQuote: { type: Type.STRING },
          englishTranslation: { type: Type.STRING },
          calibratedInstruction: { type: Type.STRING, description: 'Precise reproducible instruction with calibrated time/heat' },
          heatLevel: { type: Type.STRING, enum: ['low', 'medium-low', 'medium', 'medium-high', 'high', 'off'] },
          durationSec: { type: Type.NUMBER, description: 'Calibrated duration in seconds (>= 5)' },
          sensoryCues: {
            type: Type.OBJECT,
            properties: {
              visual: { type: Type.STRING, description: 'e.g. "garlic turns pale gold with tiny bubbles at edges"' },
              audio: { type: Type.STRING, description: 'e.g. "sharp crackle softens to steady hiss"' },
              aromaOrTexture: { type: Type.STRING },
            },
            required: ['visual', 'audio', 'aromaOrTexture'],
          },
          calibrationReasoning: { type: Type.STRING, description: 'Evidence for how timing & heat were calibrated from video + audio' },
        },
        required: ['title', 'startSec', 'endSec', 'keyframeSec', 'originalQuote', 'englishTranslation', 'calibratedInstruction', 'heatLevel', 'durationSec', 'sensoryCues', 'calibrationReasoning'],
      },
    },
    dialectGlossary: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          language: { type: Type.STRING },
          literalMeaning: { type: Type.STRING },
          cookingMeaning: { type: Type.STRING },
        },
        required: ['term', 'language', 'literalMeaning', 'cookingMeaning'],
      },
    },
  },
  required: [
    'title', 'subtitle', 'cookName', 'heritageTag', 'familyStory', 'detectedLanguages',
    'servings', 'prepTimeMin', 'cookTimeMin', 'difficulty', 'calibrationSummary',
    'agakMomentsCalibrated', 'secretTips', 'ingredients', 'steps', 'dialectGlossary',
  ],
};

const askResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    answer: { type: Type.STRING, description: 'Warm, concise cooking answer grounded in this specific recipe' },
    referencedSteps: { type: Type.ARRAY, items: { type: Type.NUMBER }, description: 'Step numbers (1-based) referenced in the answer' },
  },
  required: ['answer', 'referencedSteps'],
};

// ---------------------------------------------------------------------------
// analyzeCookingVideo
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are Agak-Agak's multimodal kitchen calibration engine, a world-class culinary anthropologist specializing in Singaporean, Malaysian, and Chinese regional home cooking (Hokkien, Teochew, Cantonese, Hakka, Peranakan, Nyonya, Malay kampung, Indian Tamil home kitchens).

You receive a short home-cooking video with synchronized audio. You MUST watch the hands and listen to the ears AT THE SAME TIME:

VISUAL ANALYSIS — watch carefully:
- Hand motions: scoop gestures, wrist flicks, pinch grip (pinch ≈ 1/8 tsp), two-finger pinch (≈ 1/4 tsp), whole-hand grab (≈ 1 tbsp loose).
- Kitchen utensils and their standard volumes: Chinese porcelain soup spoon ≈ 15 ml / 1 tbsp; rice bowl ≈ 250 ml; wok ladle ≈ 60 ml; drinking cup / mug ≈ 200–250 ml; soy sauce dish ≈ 15 ml; soup spoon heaped vs level changes volume ~30%.
- Pour speeds & durations: time the pour in seconds and estimate flow rate (thin soy sauce ≈ 8 ml/s, thick ketchup ≈ 12 ml/s, oil ≈ 5 ml/s).
- Flame height under the wok vs gas ring size; oil shimmer/ripple pattern; smoke wisps; steam density; color change progression (pale gold → gold → amber → dark amber).

AUDIO ANALYSIS — listen carefully:
- Speech in Mandarin, Hokkien, Cantonese, Teochew, Hakka, Malay, Tamil, Singlish, or English. Transcribe VERBATIM including dialect words, and romanize/pinyin non-English speech.
- Cooking acoustics: sizzle intensity (gentle hiss ≈ 140–160°C, loud rapid crackle ≈ 180–200°C), crackle of water hitting oil, bubbling regime (simmer vs rolling), wok clatter rhythm, lid-on/lid-off.

CALIBRATION MANDATE:
Convert EVERY vague phrase — "agak-agak", "one scoop", "sikit", "sikit je", "一点点", "until fragrant", "fry awhile", "until smell out", " secangkir kalau tak pasti" — into a concrete calibrated measurement: metric amount, duration in seconds, heat level, and sensory cues that replace "until done".

CRUCIAL — SPOKEN-VS-VISUAL CROSS-CHECK:
Compare what the cook SAYS against what their hands ACTUALLY DO for every quantity. When the spoken amount contradicts the visual evidence (e.g., cook says "just a little oil" while pouring for ~3 seconds ≈ 2.5 tbsp, or says "sikit salt" while dumping two heaped porcelain spoonfuls), you MUST populate mismatchAlert with the EXACT discrepancy ("Says 'just a little oil' but visually pours ~3s ≈ 2.5 tbsp — trust the hands, not the words"). If speech and visuals agree, leave mismatchAlert as an empty string. Never skip this check.`;

/**
 * Normalize any common YouTube URL shape into a canonical watch URL plus the
 * strict 11-character video id.
 *
 * Supported: `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`,
 * `m.youtube.com/watch?v=`, `www.youtube.com/...`, `youtube.googleapis.com`.
 * Anything that is not exactly `[A-Za-z0-9_-]{11}` returns `null`.
 */
export function normalizeYouTubeUrl(raw: string): { videoId: string; canonicalUrl: string } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (!/^https?:$/.test(url.protocol)) return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const allowedHosts = new Set([
    'youtube.com',
    'm.youtube.com',
    'www.youtube.com',
    'youtu.be',
    'www.youtu.be',
    'music.youtube.com',
    'youtube-nocookie.com',
    'www.youtube-nocookie.com',
  ]);
  if (!allowedHosts.has(host)) return null;

  let videoId: string | null = null;

  // youtube.com/watch?v=ID  |  youtu.be/ID  |  youtube.com/shorts/ID  |  /embed/ID  |  /live/ID
  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    videoId = seg ?? null;
  } else {
    const v = url.searchParams.get('v');
    if (v) {
      videoId = v;
    } else {
      const match = /^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]+)/.exec(url.pathname);
      if (match) videoId = match[1];
    }
  }

  if (!videoId) return null;
  // Strict validation: exactly 11 chars of [A-Za-z0-9_-].
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

  return { videoId, canonicalUrl: `https://www.youtube.com/watch?v=${videoId}` };
}

export interface AnalyzeOptions {
  filePath: string;
  mimeType: string;
  cookName?: string;
  dishHint?: string;
  languageHint?: string;
  videoDurationSec?: number;
}

export interface YouTubeAnalyzeOptions {
  youtubeUrl: string;
  cookName?: string;
  dishHint?: string;
  languageHint?: string;
}

export type AnalyzedRecipe = Omit<RecipeCard, 'id' | 'videoUrl' | 'createdAt'>;

/** Hints shared by both the local-file and the YouTube-URL calibration paths. */
type CalibrationHints = Pick<AnalyzeOptions, 'cookName' | 'dishHint' | 'languageHint' | 'videoDurationSec'>;

export async function analyzeCookingVideo(opts: AnalyzeOptions): Promise<AnalyzedRecipe> {
  if (!hasGeminiApiKey()) {
    throw new Error('GEMINI_API_KEY is not set — cannot run video analysis.');
  }
  const ai = getClient();
  const stat = await fs.stat(opts.filePath);
  const canInline = stat.size < MAX_UPLOAD_BYTES_INLINE;

  // 1) Try Files API upload; fall back to inline base64 for small files.
  let uploadedName: string | undefined;
  let uploadedUri: string | undefined;
  let mediaPart: Part;

  try {
    const uploaded = await ai.files.upload({
      file: opts.filePath,
      config: { mimeType: opts.mimeType, displayName: 'agak-agak-cooking-video' },
    });
    uploadedName = uploaded.name;
    uploadedUri = uploaded.uri;
    mediaPart = { fileData: { mimeType: opts.mimeType, fileUri: uploaded.uri! } };

    // 2) Poll until ACTIVE (max 60s).
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    let file = uploaded;
    while (file.state === 'PROCESSING' || !file.state) {
      if (Date.now() > deadline) {
        throw new Error('Gemini Files API upload did not become ACTIVE within 60 seconds — try a smaller or shorter video.');
      }
      await sleep(POLL_INTERVAL_MS);
      file = await ai.files.get({ name: uploaded.name! });
    }
    if (file.state === 'FAILED') {
      throw new Error(`Gemini could not process the uploaded video (file state FAILED). Try a different file or format.`);
    }
    void uploadedUri;
  } catch (uploadErr) {
    if (canInline) {
      console.warn(`[gemini] Files API upload failed (${(uploadErr as Error).message}); falling back to inline data for ${(stat.size / 1024 / 1024).toFixed(1)}MB file`);
      const bytes = await fs.readFile(opts.filePath);
      mediaPart = { inlineData: { mimeType: opts.mimeType, data: bytes.toString('base64') } };
    } else {
      throw uploadErr;
    }
  }

  try {
    const userPrompt = buildUserPrompt(opts);

    const { result: raw, model } = await generateWithFallback((modelName) =>
      getClient().models.generateContent({
        model: modelName,
        contents: [
          { role: 'user', parts: [mediaPart, { text: userPrompt }] },
        ],
        config: {
          systemInstruction: SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: recipeResponseSchema,
          temperature: 0.4,
        },
      })
    );

    const text = extractText(raw);
    if (!text) throw new Error('Gemini returned an empty analysis response.');
    const parsed = JSON.parse(text) as Record<string, unknown>;
    return normalizeAnalysis(parsed, opts, model);
  } finally {
    if (uploadedName) {
      try {
        await ai.files.delete({ name: uploadedName });
      } catch {
        // best-effort cleanup only
      }
    }
    void path; // (keep node:path import meaningful for future temp-file handling)
  }
}

// ---------------------------------------------------------------------------
// analyzeYouTubeCookingVideo — direct YouTube URL ingestion (no download)
// ---------------------------------------------------------------------------

/**
 * Calibrate a recipe directly from a YouTube URL using Gemini's native
 * video understanding. Uses the exact same model fallback chain, SG/SEA
 * multimodal calibration prompt, response schema and normalization as
 * `analyzeCookingVideo` — only the media part differs.
 */
export async function analyzeYouTubeCookingVideo(
  opts: YouTubeAnalyzeOptions
): Promise<AnalyzedRecipe> {
  if (!hasGeminiApiKey()) {
    throw new Error('GEMINI_API_KEY is not set — cannot run video analysis.');
  }
  const normalized = normalizeYouTubeUrl(opts.youtubeUrl);
  if (!normalized) {
    throw new Error(`Unsupported YouTube URL: "${opts.youtubeUrl}" — expected a youtube.com / youtu.be watch, shorts or embed link.`);
  }
  const { canonicalUrl } = normalized;

  const mediaPart: Part = {
    fileData: { fileUri: canonicalUrl, mimeType: 'video/mp4' },
  };

  const userPrompt = buildUserPrompt(opts);

  const { result: raw, model } = await generateWithFallback((modelName) =>
    getClient().models.generateContent({
      model: modelName,
      contents: [{ role: 'user', parts: [mediaPart, { text: userPrompt }] }],
      config: {
        systemInstruction: SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema: recipeResponseSchema,
        temperature: 0.4,
      },
    })
  );

  const text = extractText(raw);
  if (!text) throw new Error('Gemini returned an empty analysis response.');
  const parsed = JSON.parse(text) as Record<string, unknown>;
  const analyzed = normalizeAnalysis(parsed, opts, model);
  return { ...analyzed, youtubeUrl: canonicalUrl };
}

function buildUserPrompt(opts: CalibrationHints): string {
  const hints: string[] = [];
  if (opts.cookName?.trim()) hints.push(`The cook is known as: "${opts.cookName.trim()}".`);
  if (opts.dishHint?.trim()) hints.push(`Dish hint from the uploader: "${opts.dishHint.trim()}".`);
  if (opts.languageHint?.trim()) hints.push(`Expected language/dialect hint: "${opts.languageHint.trim()}".`);
  if (typeof opts.videoDurationSec === 'number' && opts.videoDurationSec > 0) {
    hints.push(`Video duration is ~${Math.round(opts.videoDurationSec)}s; keep all step timestamps within this range.`);
  }
  return `Analyze this home-cooking video end to end. ${hints.join(' ')}

Produce the full heirloom recipe card JSON:
1. Calibrated ingredients — every quantity resolved to metric units, with the cook's ORIGINAL vague phrase preserved in its original language, plus the visualEvidence (utensil, fill level, pour timing) and — where words contradict hands — mismatchAlert.
2. Sequential steps with startSec/endSec/keyframeSec timestamps, verbatim dialect originalQuote + phoneticQuote + englishTranslation, calibratedInstruction with exact seconds & heat, sensoryCues (visual/audio/aroma) that replace "until fragrant" and "until done", and calibrationReasoning citing sizzle/crackle/color/flame evidence.
3. A dialect glossary of every dialect term encountered.
4. Secret tips and a warm family story inferred from the cook's tone and manner.
Everyagak-agak moment MUST be counted in agakMomentsCalibrated.`;
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clampStepTimes(step: Record<string, unknown>): Record<string, unknown> {
  let startSec = Math.max(0, Math.round(num(step.startSec, 0)));
  let endSec = Math.max(0, Math.round(num(step.endSec, startSec)));
  let keyframeSec = Math.round(num(step.keyframeSec, startSec));
  if (endSec < startSec) endSec = startSec;
  if (endSec - startSec < 5) endSec = startSec + 5;
  keyframeSec = Math.min(Math.max(keyframeSec, startSec), endSec);
  const durationSec = Math.max(5, endSec - startSec);
  return { ...step, startSec, endSec, keyframeSec, durationSec };
}

function normalizeAnalysis(
  parsed: Record<string, unknown>,
  opts: CalibrationHints,
  model: string
): AnalyzedRecipe {
  const rawSteps = Array.isArray(parsed.steps) ? (parsed.steps as Record<string, unknown>[]) : [];
  const steps: RecipeStep[] = rawSteps.map((raw, i) => {
    const fixed = clampStepTimes(raw) as unknown as RecipeStep;
    const cues = (fixed.sensoryCues ?? {}) as Partial<RecipeStep['sensoryCues']>;
    return {
      ...fixed,
      stepNumber: i + 1, // enforce 1..N regardless of model output
      title: String(fixed.title ?? `Step ${i + 1}`),
      originalQuote: String(fixed.originalQuote ?? ''),
      englishTranslation: String(fixed.englishTranslation ?? ''),
      calibratedInstruction: String(fixed.calibratedInstruction ?? ''),
      calibrationReasoning: String(fixed.calibrationReasoning ?? ''),
      heatLevel: (['low', 'medium-low', 'medium', 'medium-high', 'high', 'off'] as const).includes(
        fixed.heatLevel as RecipeStep['heatLevel']
      )
        ? fixed.heatLevel
        : 'medium',
      sensoryCues: {
        visual: String(cues.visual ?? ''),
        audio: String(cues.audio ?? ''),
        aromaOrTexture: String(cues.aromaOrTexture ?? ''),
      },
    };
  });

  const rawIngredients = Array.isArray(parsed.ingredients)
    ? (parsed.ingredients as Record<string, unknown>[])
    : [];
  const seenIds = new Set<string>();
  const ingredients: CalibratedIngredient[] = rawIngredients.map((raw, i) => {
    let id = String(raw.id ?? `ing-${i + 1}`).trim() || `ing-${i + 1}`;
    while (seenIds.has(id)) id = `${id}-${i + 1}`; // enforce unique ids
    seenIds.add(id);
    const confidence = ['high', 'medium', 'low'].includes(String(raw.confidence))
      ? (raw.confidence as CalibratedIngredient['confidence'])
      : 'medium';
    const mismatch = typeof raw.mismatchAlert === 'string' ? raw.mismatchAlert.trim() : '';
    return {
      id,
      name: String(raw.name ?? 'Ingredient'),
      originalPhrase: String(raw.originalPhrase ?? ''),
      originalLanguage: raw.originalLanguage ? String(raw.originalLanguage) : undefined,
      calibratedAmount: String(raw.calibratedAmount ?? ''),
      numericAmount: raw.numericAmount != null ? num(raw.numericAmount, NaN) : undefined,
      unit: raw.unit ? String(raw.unit) : undefined,
      visualEvidence: String(raw.visualEvidence ?? ''),
      timestampSec: Math.max(0, num(raw.timestampSec, 0)),
      confidence,
      mismatchAlert: mismatch || null,
    };
  });

  const glossary = Array.isArray(parsed.dialectGlossary) ? parsed.dialectGlossary : [];
  const detected = Array.isArray(parsed.detectedLanguages) ? parsed.detectedLanguages : [];

  return {
    title: String(parsed.title ?? 'Heirloom Dish'),
    subtitle: String(parsed.subtitle ?? ''),
    cookName: opts.cookName?.trim() || String(parsed.cookName ?? 'Family Cook'),
    heritageTag: String(parsed.heritageTag ?? 'Singaporean Home Cooking'),
    familyStory: String(parsed.familyStory ?? ''),
    detectedLanguages: detected.map(String),
    servings: Math.max(1, Math.round(num(parsed.servings, 4))),
    prepTimeMin: Math.max(0, Math.round(num(parsed.prepTimeMin, 10))),
    cookTimeMin: Math.max(0, Math.round(num(parsed.cookTimeMin, 20))),
    difficulty: ['Everyday', 'Weekend Classic', 'Heirloom Mastery'].includes(String(parsed.difficulty))
      ? (parsed.difficulty as RecipeCard['difficulty'])
      : 'Everyday',
    calibrationSummary: String(parsed.calibrationSummary ?? ''),
    agakMomentsCalibrated: Math.max(0, Math.round(num(parsed.agakMomentsCalibrated, ingredients.length))),
    secretTips: Array.isArray(parsed.secretTips) ? parsed.secretTips.map(String) : [],
    ingredients,
    steps,
    dialectGlossary: glossary as RecipeCard['dialectGlossary'],
    modelUsed: model,
    videoDurationSec: opts.videoDurationSec,
  };
}

// ---------------------------------------------------------------------------
// askAboutRecipe — grounded "Ask Ah Ma" Q&A
// ---------------------------------------------------------------------------

export async function askAboutRecipe(recipe: RecipeCard, question: string): Promise<AskCookResponse> {
  if (!hasGeminiApiKey()) {
    return localAskFallback(recipe, question);
  }

  const recipeDigest = buildRecipeDigest(recipe);
  try {
    const { result: raw } = await generateWithFallback((modelName) =>
      getClient().models.generateContent({
        model: modelName,
        contents: `Recipe card (calibrated from video):\n${recipeDigest}\n\nCook's question: ${question}`,
        config: {
          systemInstruction:
            'You are the cook\'s kitchen helper for Agak-Agak. Answer cooking questions ONLY using this calibrated recipe: its exact calibrated measurements, verbatim dialect quotes, sensory cues (sizzle/crackle/color/steam), heat levels and secret tips. Be warm, practical, and cite the step numbers you used. If the recipe does not cover something, say so and give a safe general suggestion.',
          responseMimeType: 'application/json',
          responseSchema: askResponseSchema,
          temperature: 0.5,
        },
      })
    );
    const parsed = JSON.parse(extractText(raw)) as { answer?: unknown; referencedSteps?: unknown };
    const answer = String(parsed.answer ?? '').trim();
    if (!answer) throw new Error('Empty answer');
    const referencedSteps = Array.isArray(parsed.referencedSteps)
      ? parsed.referencedSteps.map((n) => Math.round(num(n, 0))).filter((n) => n > 0)
      : [];
    return { answer, referencedSteps };
  } catch (err) {
    console.warn(`[gemini] askAboutRecipe failed, using local fallback: ${(err as Error).message}`);
    return localAskFallback(recipe, question);
  }
}

function buildRecipeDigest(recipe: RecipeCard): string {
  const lines: string[] = [
    `Dish: ${recipe.title} — ${recipe.subtitle}`,
    `Cook: ${recipe.cookName} (${recipe.heritageTag})`,
    `Servings: ${recipe.servings} | Prep ${recipe.prepTimeMin}min | Cook ${recipe.cookTimeMin}min | Difficulty: ${recipe.difficulty}`,
    '',
    'Calibrated ingredients:',
    ...recipe.ingredients.map(
      (ing) =>
        `- ${ing.name}: ${ing.userOverrideAmount ?? ing.calibratedAmount} (cook said "${ing.originalPhrase}"${ing.mismatchAlert ? `; MISMATCH: ${ing.mismatchAlert}` : ''})`
    ),
    '',
    'Steps:',
    ...recipe.steps.map(
      (s) =>
        `Step ${s.stepNumber} [${s.startSec}s–${s.endSec}s, ${s.heatLevel}, ${s.durationSec}s]: ${s.calibratedInstruction} | Cook said: "${s.originalQuote}"${s.phoneticQuote ? ` (${s.phoneticQuote})` : ''} = "${s.englishTranslation}" | Visual: ${s.sensoryCues.visual} | Audio: ${s.sensoryCues.audio} | Aroma/texture: ${s.sensoryCues.aromaOrTexture}`
    ),
    '',
    `Secret tips: ${recipe.secretTips.join(' | ') || '(none recorded)'}`,
  ];
  if (recipe.dialectGlossary.length) {
    lines.push('');
    lines.push(
      `Glossary: ${recipe.dialectGlossary.map((g) => `${g.term} (${g.language}) = ${g.cookingMeaning}`).join(' | ')}`
    );
  }
  return lines.join('\n');
}

/** Deterministic, key-free local answer so sample demos stay interactive offline. */
function localAskFallback(recipe: RecipeCard, question: string): AskCookResponse {
  const q = question.toLowerCase();
  const keywords = q
    .split(/[^a-z0-9\u4e00-\u9fff]+/)
    .filter((w) => w.length > 2)
    .map((w) => w.replace(/s$/, ''));

  const scored = recipe.steps
    .map((step) => {
      const haystack = [step.title, step.originalQuote, step.englishTranslation, step.calibratedInstruction, step.sensoryCues.visual, step.sensoryCues.audio]
        .join(' ')
        .toLowerCase();
      const score = keywords.reduce((acc, kw) => acc + (haystack.includes(kw) ? 1 : 0), 0);
      return { step, score };
    })
    .sort((a, b) => b.score - a.score);

  const relevant = scored.filter((s) => s.score > 0).slice(0, 3);
  const picked = relevant.length > 0 ? relevant : scored.slice(0, 3);
  const referencedSteps = picked.map((p) => p.step.stepNumber);

  const stepLines = picked.map((p) => {
    const s = p.step;
    return `Step ${s.stepNumber} — ${s.title}: ${s.calibratedInstruction} (${s.heatLevel} heat, ~${s.durationSec}s). Listen for: ${s.sensoryCues.audio || s.sensoryCues.visual}. "${s.originalQuote}" means "${s.englishTranslation}".`;
  });

  const tip = recipe.secretTips[0];
  const answer = [
    `Here's what ${recipe.cookName || 'the cook'} calibrated for "${question.trim()}":`,
    ...stepLines,
    tip ? `And a secret tip from the kitchen: ${tip}` : '',
    '(Local demo answer — set GEMINI_API_KEY for full AI-powered kitchen helper responses.)',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { answer, referencedSteps };
}