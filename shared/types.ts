export type CalibrationConfidence = 'high' | 'medium' | 'low';

export interface CalibratedIngredient {
  id: string;
  name: string;
  /** Exact vague phrase spoken by the cook, e.g. "agak-agak one scoop" or "sikit garam" */
  originalPhrase: string;
  /** Original language/dialect detected for this phrase */
  originalLanguage?: string;
  /** Calibrated metric/standard quantity, e.g. "2 tbsp (30 ml)" */
  calibratedAmount: string;
  /** Numeric value for servings scaling, e.g. 2 */
  numericAmount?: number;
  /** Unit for scaling, e.g. "tbsp", "g", "ml", "cloves" */
  unit?: string;
  /** How Gemini visually calibrated this from the video frames */
  visualEvidence: string;
  /** Timestamp in seconds where ingredient is added/measured */
  timestampSec: number;
  /** Confidence level based on visual + audio clarity */
  confidence: CalibrationConfidence;
  /** True when spoken amount significantly differs from visual pour/scoop */
  mismatchAlert?: string | null;
  /** Optional user-edited override note */
  userOverrideAmount?: string;
}

export interface SensoryCues {
  visual: string;
  audio: string;
  aromaOrTexture: string;
}

export interface RecipeStep {
  stepNumber: number;
  title: string;
  startSec: number;
  endSec: number;
  /** Peak action moment for extracting the step's keyframe illustration */
  keyframeSec: number;
  /** Verbatim quote in Mandarin/dialect/Singlish/English */
  originalQuote: string;
  /** Phonetic reading / pinyin / romanization if non-English */
  phoneticQuote?: string;
  /** Natural English translation of what the cook said */
  englishTranslation: string;
  /** Precise, reproducible cooking instruction with calibrated time/heat */
  calibratedInstruction: string;
  /** Heat level calibrated from flame/sizzle/steam */
  heatLevel: 'low' | 'medium-low' | 'medium' | 'medium-high' | 'high' | 'off';
  /** Calibrated duration in seconds (for Cook-Along countdown timer) */
  durationSec: number;
  /** Visual/audio/aroma cues that replace "until fragrant" or "until done" */
  sensoryCues: SensoryCues;
  /** Evidence explaining how Gemini calibrated the timing & heat */
  calibrationReasoning: string;
  /** URL to extracted keyframe image (server ffmpeg or client data URL) */
  keyframeUrl?: string;
  /** URL to extracted voice clip audio (server ffmpeg) */
  voiceClipUrl?: string;
}

export interface DialectGlossaryTerm {
  term: string;
  language: string;
  literalMeaning: string;
  cookingMeaning: string;
}

export interface RecipeCard {
  id: string;
  title: string;
  subtitle: string;
  /** Who taught the recipe, e.g. "Ah Ma (Grandma Mei Ling)" */
  cookName: string;
  /** Cultural/regional heritage tag, e.g. "Teochew-Singaporean Home Cooking" */
  heritageTag: string;
  /** Short emotional heirloom story extracted from tone/context */
  familyStory: string;
  /** Languages & dialects detected in the audio track */
  detectedLanguages: string[];
  servings: number;
  prepTimeMin: number;
  cookTimeMin: number;
  difficulty: 'Everyday' | 'Weekend Classic' | 'Heirloom Mastery';
  /** Overall summary of spoken vs visual calibrations performed */
  calibrationSummary: string;
  /** Count of vague "agak-agak" moments converted to concrete measurements */
  agakMomentsCalibrated: number;
  /** Key cooking wisdom / secret tips from the cook */
  secretTips: string[];
  ingredients: CalibratedIngredient[];
  steps: RecipeStep[];
  dialectGlossary: DialectGlossaryTerm[];
  /** Attached source video URL for inline playback & voice-clip slicing */
  videoUrl?: string;
  /** Optional source YouTube URL when calibrated directly via Gemini YouTube ingestion */
  youtubeUrl?: string;
  /** Video duration in seconds */
  videoDurationSec?: number;
  /** Which Gemini model produced this calibration */
  modelUsed: string;
  /** ISO timestamp */
  createdAt: string;
  /** True for pre-loaded showcase recipes */
  isSample?: boolean;
}

export interface HealthResponse {
  ok: boolean;
  hasGeminiApiKey: boolean;
  configuredModel: string;
  hasFfmpeg: boolean;
  recipeCount: number;
}

export interface TTSRequest {
  text: string;
  language: 'en' | 'zh' | 'ms' | 'singlish';
  voiceName?: string;
}

export interface AskCookRequest {
  question: string;
}

export interface AskCookResponse {
  answer: string;
  referencedSteps: number[];
}
