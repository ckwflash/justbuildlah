import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  Lightbulb,
  MessageCircleQuestion,
  Pencil,
  Play,
  Quote,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  AskCookResponse,
  CalibratedIngredient,
  RecipeCard as RecipeData,
  RecipeStep,
} from '../../shared/types';
import { askCook, patchRecipe } from '../utils/api';
import { DialectAudioPlayer } from './DialectAudioPlayer';
import {
  extractKeyframesFromVideo,
  formatTimestamp,
  scaleAmount,
} from '../utils/videoMedia';

type ViewMode = 'split' | 'calibrated' | 'voices';

const SCALE_OPTIONS = [0.5, 1, 2, 3] as const;

const VIEW_MODE_LABELS: Record<ViewMode, string> = {
  split: 'What Grandma Said vs. Calibrated',
  calibrated: 'Calibrated Kitchen View',
  voices: 'Original Voices & Quotes',
};

const SUGGESTED_QUESTIONS = [
  'Can I substitute an ingredient?',
  'How do I know the oil is hot enough?',
  'Why did Ah Ma say that?',
  'How do I know when a step is truly done?',
];

interface RecipeCardViewProps {
  recipe: RecipeData;
  onRecipeUpdated: (recipe: RecipeData) => void;
  onStartCookAlong: (initialStepIndex: number) => void;
}

const confidenceStyles: Record<CalibratedIngredient['confidence'], string> = {
  high: 'border-jade/30 bg-jade/8 text-jade',
  medium: 'border-turmeric/40 bg-turmeric/10 text-turmeric',
  low: 'border-linen bg-parchment text-ink-soft',
};

/** Canonical 11-character YouTube video id alphabet. */
const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/**
 * Tiny helper: pulls the 11-char video id out of a YouTube URL
 * (`watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `/embed/`), else null.
 */
export function extractYouTubeId(url?: string): string | null {
  const raw = url?.trim();
  if (!raw) return null;
  if (YOUTUBE_ID_PATTERN.test(raw)) return raw;
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return YOUTUBE_ID_PATTERN.test(id) ? id : null;
  }
  if (!host.endsWith('youtube.com') && !host.endsWith('youtube-nocookie.com')) {
    return null;
  }
  const queryId = parsed.searchParams.get('v');
  if (queryId && YOUTUBE_ID_PATTERN.test(queryId)) return queryId;
  const segments = parsed.pathname.split('/').filter(Boolean);
  const marker = segments.findIndex(
    (s) => s === 'shorts' || s === 'live' || s === 'embed',
  );
  if (marker >= 0) {
    const id = segments[marker + 1] ?? '';
    return YOUTUBE_ID_PATTERN.test(id) ? id : null;
  }
  return null;
}

/** High-quality 16:9 still for a YouTube video id. */
function youTubeThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export default function RecipeCard({
  recipe,
  onRecipeUpdated,
  onStartCookAlong,
}: RecipeCardViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [scale, setScale] = useState<number>(1);
  const [extractedKeyframes, setExtractedKeyframes] = useState<
    Record<number, string>
  >({});
  const [videoOpen, setVideoOpen] = useState(false);
  // Source YouTube embed: seek target + nonce so the iframe remounts per jump.
  const [youtubeOpen, setYoutubeOpen] = useState(false);
  const [youtubeSeek, setYoutubeSeek] = useState<{ sec: number; nonce: number }>({
    sec: 0,
    nonce: 0,
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [overrideDraft, setOverrideDraft] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  // Ask Ah Ma state
  const [askQuestion, setAskQuestion] = useState('');
  const [askState, setAskState] = useState<
    { status: 'idle' } | { status: 'asking' } | { status: 'done'; result: AskCookResponse } | { status: 'error'; message: string }
  >({ status: 'idle' });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeEmbedRef = useRef<HTMLDivElement | null>(null);
  const cookFirstName =
    recipe.cookName.split(/[(\uFF08]/)[0]?.trim() || recipe.cookName;

  /* ------------------------------------------------------------------ */
  /* Client-side keyframe auto-extraction                               */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    if (!recipe.videoUrl) return;
    const missing = recipe.steps
      .filter((s) => !s.keyframeUrl)
      .map((s) => s.keyframeSec);
    if (missing.length === 0) return;
    let cancelled = false;
    extractKeyframesFromVideo(recipe.videoUrl, missing)
      .then((map) => {
        if (!cancelled) setExtractedKeyframes(map);
      })
      .catch(() => {
        // Keyframes stay absent gracefully — the card still reads cleanly.
      });
    return () => {
      cancelled = true;
    };
    // Re-run only when a different video/recipe is loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe.id, recipe.videoUrl]);

  /* ------------------------------------------------------------------ */
  /* Video mini-player jump                                              */
  /* ------------------------------------------------------------------ */
  const jumpToVideo = useCallback((sec: number) => {
    setVideoOpen(true);
    window.requestAnimationFrame(() => {
      const v = videoRef.current;
      if (!v) return;
      v.currentTime = sec;
      void v.play().catch(() => undefined);
    });
  }, []);

  /* ------------------------------------------------------------------ */
  /* Source YouTube embed (used when the recipe has no uploaded videoUrl) */
  /* ------------------------------------------------------------------ */
  const youtubeVideoId = extractYouTubeId(recipe.youtubeUrl);
  const hasYouTubeSource =
    Boolean(recipe.youtubeUrl) && !recipe.videoUrl && Boolean(youtubeVideoId);

  /** Jumps the embedded YouTube player to `sec` and scrolls it into view. */
  const jumpToYouTube = useCallback((sec: number) => {
    const target = Math.max(0, Math.floor(sec));
    setYoutubeOpen(true);
    setYoutubeSeek((prev) => ({ sec: target, nonce: prev.nonce + 1 }));
    window.requestAnimationFrame(() => {
      youtubeEmbedRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  }, []);

  /** Timestamp pills jump to whichever source clip we actually have. */
  const jumpToTimestamp = useCallback(
    (sec: number) => {
      if (recipe.videoUrl) jumpToVideo(sec);
      else jumpToYouTube(sec);
    },
    [recipe.videoUrl, jumpToVideo, jumpToYouTube],
  );

  /* ------------------------------------------------------------------ */
  /* Ingredient calibration override (PATCH /api/recipes/:id)            */
  /* ------------------------------------------------------------------ */
  const saveOverride = useCallback(
    async (ingredient: CalibratedIngredient) => {
      setSavingOverride(true);
      try {
        const updatedIngredients = recipe.ingredients.map((ing) =>
          ing.id === ingredient.id
            ? { ...ing, userOverrideAmount: overrideDraft.trim() || undefined }
            : ing,
        );
        const updated = await patchRecipe(recipe.id, {
          ingredients: updatedIngredients,
        });
        onRecipeUpdated(updated);
        setEditingId(null);
      } catch {
        // Keep the editor open so the user can retry.
      } finally {
        setSavingOverride(false);
      }
    },
    [recipe.id, recipe.ingredients, overrideDraft, onRecipeUpdated],
  );

  /* ------------------------------------------------------------------ */
  /* Ask Ah Ma / Kitchen Helper                                          */
  /* ------------------------------------------------------------------ */
  const submitQuestion = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || askState.status === 'asking') return;
      setAskQuestion(trimmed);
      setAskState({ status: 'asking' });
      try {
        const result = await askCook(recipe.id, trimmed);
        setAskState({ status: 'done', result });
      } catch (err) {
        setAskState({
          status: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'The kitchen helper is dozing off. Try again.',
        });
      }
    },
    [recipe.id, askState.status],
  );

  const scrollToStep = useCallback((stepNumber: number) => {
    document
      .getElementById(`step-${stepNumber}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const keyframeFor = (step: RecipeStep): string | undefined =>
    step.keyframeUrl ?? extractedKeyframes[step.stepNumber];

  const displayAmount = (ing: CalibratedIngredient): string =>
    ing.userOverrideAmount ??
    scaleAmount(ing.numericAmount, ing.unit, scale, ing.calibratedAmount);

  return (
    <article className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
      {/* ------------------- Heirloom Masthead ------------------- */}
      <header className="pt-10">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-terracotta/35 bg-terracotta/8 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-terracotta">
            {recipe.heritageTag}
          </span>
          {recipe.detectedLanguages.map((lang) => (
            <span
              key={lang}
              className="rounded-full border border-jade/25 bg-jade/8 px-3 py-1 text-[11px] text-jade"
            >
              {lang}
            </span>
          ))}
          {recipe.isSample && (
            <span className="rounded-full border border-linen bg-parchment px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-soft">
              Showcase Sample
            </span>
          )}
        </div>

        <h1 className="font-display mt-4 text-4xl font-semibold leading-tight text-ink sm:text-5xl">
          {recipe.title}
        </h1>
        <p className="font-display mt-2 text-lg italic text-ink-soft">
          {recipe.subtitle}
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-soft">
          <span>
            Preserved from{' '}
            <strong className="font-medium text-ink">{recipe.cookName}</strong>
          </span>
          <span className="hidden h-1 w-1 rounded-full bg-linen sm:block" />
          <span>{recipe.difficulty}</span>
          <span className="hidden h-1 w-1 rounded-full bg-linen sm:block" />
          <span className="font-mono text-xs">
            Serves {Math.max(1, Math.round(recipe.servings * scale))} · prep{' '}
            {recipe.prepTimeMin}m · cook {recipe.cookTimeMin}m
          </span>
        </div>

        {recipe.familyStory && (
          <blockquote className="mt-6 rounded-xl border-l-2 border-terracotta/50 bg-card px-5 py-4">
            <Quote size={16} className="text-terracotta/60" aria-hidden />
            <p className="font-display mt-2 text-base italic leading-relaxed text-ink">
              {recipe.familyStory}
            </p>
          </blockquote>
        )}

        {/* Calibration summary card */}
        <div className="mt-6 flex flex-wrap items-center gap-4 rounded-xl border border-jade/25 bg-jade/5 px-5 py-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-jade px-3 py-1 font-mono text-[11px] text-[#FFFDF9]">
            <Sparkles size={12} aria-hidden />
            {recipe.modelUsed}
          </span>
          <p className="flex-1 text-sm leading-relaxed text-ink">
            {recipe.calibrationSummary}{' '}
            <strong className="font-mono text-jade">
              {recipe.agakMomentsCalibrated} agak-agak moments calibrated
            </strong>
            .
          </p>
        </div>
      </header>

      {/* ------------------- Primary Action Strip ------------------- */}
      <section className="no-print mt-8 space-y-4 rounded-2xl border border-linen bg-card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onStartCookAlong(0)}
            className="inline-flex items-center gap-2 rounded-full bg-terracotta px-6 py-2.5 text-sm font-medium text-[#FFFDF9] shadow-sm transition-colors hover:bg-terracotta/90"
          >
            <Sparkles size={15} aria-hidden />
            Start Cook-Along Mode
          </button>

          {/* Servings scaler */}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[11px] uppercase tracking-[0.14em] text-ink-soft">
              Scale
            </span>
            <div className="inline-flex rounded-full border border-linen bg-parchment p-1">
              {SCALE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setScale(option)}
                  className={`rounded-full px-3 py-1 font-mono text-xs transition-colors ${
                    scale === option
                      ? 'bg-ink text-parchment'
                      : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {option}×
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* View mode switcher */}
        <div className="flex flex-wrap gap-1 rounded-xl border border-linen bg-parchment p-1">
          {(Object.keys(VIEW_MODE_LABELS) as ViewMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              className={`flex-1 rounded-lg px-3 py-2 text-xs transition-colors sm:text-sm ${
                viewMode === mode
                  ? 'bg-card text-ink shadow-sm'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              {VIEW_MODE_LABELS[mode]}
            </button>
          ))}
        </div>
      </section>

      {/* ------------------- Attached Source Video Drawer ------------------- */}
      {recipe.videoUrl && (
        <section className="no-print mt-6">
          <button
            type="button"
            onClick={() => setVideoOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-xl border border-linen bg-card px-5 py-3 text-sm text-ink transition-colors hover:border-terracotta/40"
          >
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-terracotta" />
              Source kitchen video
              {recipe.videoDurationSec !== undefined && (
                <span className="font-mono text-xs text-ink-soft">
                  {formatTimestamp(recipe.videoDurationSec)}
                </span>
              )}
            </span>
            <ChevronDown
              size={16}
              className={`text-ink-soft transition-transform ${videoOpen ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
          <div
            className={`overflow-hidden transition-[max-height] duration-300 ${
              videoOpen ? 'max-h-[640px]' : 'max-h-0'
            }`}
          >
            <video
              ref={videoRef}
              src={recipe.videoUrl}
              controls
              playsInline
              className="mt-3 aspect-video w-full rounded-xl border border-linen bg-ink object-contain"
            />
          </div>
        </section>
      )}

      {/* ------------------- Source YouTube Video Embed ------------------- */}
      {hasYouTubeSource && youtubeVideoId && (
        <section className="no-print mt-6">
          <button
            type="button"
            onClick={() => setYoutubeOpen((o) => !o)}
            className="flex w-full items-center justify-between rounded-xl border border-linen bg-card px-5 py-3 text-sm text-ink transition-colors hover:border-terracotta/40"
          >
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-terracotta" />
              Source YouTube Video
              {recipe.videoDurationSec !== undefined && (
                <span className="font-mono text-xs text-ink-soft">
                  {formatTimestamp(recipe.videoDurationSec)}
                </span>
              )}
            </span>
            <ChevronDown
              size={16}
              className={`text-ink-soft transition-transform ${youtubeOpen ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
          <div
            ref={youtubeEmbedRef}
            className={`overflow-hidden transition-[max-height] duration-300 ${
              youtubeOpen ? 'max-h-[640px]' : 'max-h-0'
            }`}
          >
            <div className="mt-3 overflow-hidden rounded-xl border border-linen bg-ink">
              <iframe
                key={`${youtubeVideoId}-${youtubeSeek.nonce}`}
                src={`https://www.youtube.com/embed/${youtubeVideoId}?start=${youtubeSeek.sec}&autoplay=${youtubeSeek.nonce > 0 ? 1 : 0}&rel=0`}
                title="Source YouTube video"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="aspect-video w-full"
              />
            </div>
          </div>
        </section>
      )}

      {/* ------------------- Calibrated Ingredients Ledger ------------------- */}
      <section className="print-avoid-break mt-10">
        <h2 className="font-display text-2xl font-semibold text-ink">
          Calibrated Ingredients Ledger
        </h2>
        <p className="mt-1 text-sm text-ink-soft">
          Vague spoken amounts, cross-checked against what the hands actually
          did.
        </p>

        <div className="mt-5 space-y-4">
          {recipe.ingredients.map((ing) => (
            <div
              key={ing.id}
              className="print-avoid-break rounded-xl border border-linen bg-card p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-lg font-semibold text-ink">
                    {ing.name}
                  </h3>
                  <p className="mt-0.5 text-sm italic text-turmeric">
                    “{ing.originalPhrase}”
                    {ing.originalLanguage && (
                      <span className="ml-1.5 font-mono text-[11px] not-italic text-ink-soft">
                        · {ing.originalLanguage}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm text-ink">
                    {displayAmount(ing)}
                  </span>
                  <button
                    type="button"
                    title="Tweak calibrated amount"
                    onClick={() => {
                      setEditingId(editingId === ing.id ? null : ing.id);
                      setOverrideDraft(ing.userOverrideAmount ?? displayAmount(ing));
                    }}
                    className="no-print rounded-full border border-linen p-1.5 text-ink-soft transition-colors hover:border-turmeric/50 hover:text-turmeric"
                  >
                    <Pencil size={13} aria-hidden />
                  </button>
                </div>
              </div>

              {/* Inline calibration edit */}
              {editingId === ing.id && (
                <div className="no-print mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-turmeric/30 bg-turmeric/8 p-3">
                  <input
                    type="text"
                    value={overrideDraft}
                    onChange={(e) => setOverrideDraft(e.target.value)}
                    placeholder="e.g. 3 tbsp (45 ml)"
                    className="flex-1 rounded-md border border-linen bg-card px-3 py-1.5 font-mono text-sm text-ink focus:border-jade/50 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingOverride}
                    onClick={() => void saveOverride(ing)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-jade px-4 py-1.5 text-xs text-[#FFFDF9] disabled:opacity-50"
                  >
                    <Check size={13} aria-hidden />
                    Save calibration
                  </button>
                </div>
              )}

              {/* Evidence row */}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="max-w-full flex-1 basis-64 rounded-lg bg-parchment/70 px-3 py-1.5 text-ink-soft">
                  👁 {ing.visualEvidence}
                </span>
                {(recipe.videoUrl || hasYouTubeSource) && (
                  <button
                    type="button"
                    onClick={() => jumpToTimestamp(ing.timestampSec)}
                    className="rounded-full border border-linen px-3 py-1 font-mono text-[11px] text-terracotta transition-colors hover:border-terracotta/50 hover:bg-terracotta/5"
                  >
                    ▶ {formatTimestamp(ing.timestampSec)}
                  </button>
                )}
                <span
                  className={`rounded-full border px-3 py-1 text-[11px] ${confidenceStyles[ing.confidence]}`}
                >
                  {ing.confidence === 'high'
                    ? 'High confidence'
                    : ing.confidence === 'medium'
                      ? 'Medium confidence'
                      : 'Low confidence'}
                </span>
              </div>

              {/* Spoken-vs-Visual mismatch callout */}
              {ing.mismatchAlert && (
                <div className="mt-3 rounded-lg border border-turmeric/50 bg-turmeric/12 px-4 py-3">
                  <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-turmeric">
                    <AlertTriangle size={14} aria-hidden />
                    Visual Override Detected
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink">
                    {ing.mismatchAlert}{' '}
                    <span className="text-ink-soft">
                      Gemini 4 trusted the hands and pan over the words — the
                      calibrated amount on the right reflects what was
                      actually poured.
                    </span>
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ------------------- Step-by-Step Illustrated Timeline ------------------- */}
      <section className="mt-12">
        <h2 className="font-display text-2xl font-semibold text-ink">
          Step-by-Step Illustrated Timeline
        </h2>

        <div className="mt-5 space-y-6">
          {recipe.steps.map((step, index) => {
            const keyframe = keyframeFor(step);
            return (
              <div
                key={step.stepNumber}
                id={`step-${step.stepNumber}`}
                className="print-avoid-break overflow-hidden rounded-2xl border border-linen bg-card shadow-sm"
              >
                {/* Step header */}
                <div className="flex flex-wrap items-center gap-3 border-b border-linen px-5 py-4">
                  <span className="font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-base text-parchment">
                    {step.stepNumber}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-lg font-semibold text-ink">
                      {step.title}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {(recipe.videoUrl || hasYouTubeSource) ? (
                        <button
                          type="button"
                          title="Jump the source clip to this moment"
                          onClick={() => jumpToTimestamp(step.startSec)}
                          className="rounded-full border border-linen bg-parchment px-2.5 py-0.5 font-mono text-[11px] text-ink-soft transition-colors hover:border-terracotta/50 hover:text-terracotta"
                        >
                          ▶ {formatTimestamp(step.startSec)} – {formatTimestamp(step.endSec)}
                        </button>
                      ) : (
                        <span className="rounded-full border border-linen bg-parchment px-2.5 py-0.5 font-mono text-[11px] text-ink-soft">
                          {formatTimestamp(step.startSec)} – {formatTimestamp(step.endSec)}
                        </span>
                      )}
                      <span className="rounded-full border border-terracotta/30 bg-terracotta/8 px-2.5 py-0.5 font-mono text-[11px] text-terracotta">
                        heat: {step.heatLevel}
                      </span>
                      <span className="rounded-full border border-jade/25 bg-jade/8 px-2.5 py-0.5 font-mono text-[11px] text-jade">
                        {step.durationSec}s
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartCookAlong(index)}
                    className="no-print inline-flex items-center gap-1.5 rounded-full border border-terracotta/40 px-4 py-1.5 text-xs text-terracotta transition-colors hover:bg-terracotta/8"
                  >
                    Cook from this step
                  </button>
                </div>

                <div className="p-5">
                  {/* Keyframe snapshot */}
                  {keyframe && (
                    <figure className="mb-5">
                      <div className="overflow-hidden rounded-xl border border-linen">
                        <img
                          src={keyframe}
                          alt={`Keyframe for step ${step.stepNumber}: ${step.title}`}
                          className="aspect-video w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
                        />
                      </div>
                      <figcaption className="mt-1.5 font-mono text-[11px] text-ink-soft">
                        Archival snapshot · {formatTimestamp(step.keyframeSec)}
                      </figcaption>
                    </figure>
                  )}

                  {/* YouTube fallback still for steps without an extracted keyframe */}
                  {!keyframe && hasYouTubeSource && youtubeVideoId && (
                    <figure className="mb-5">
                      <div className="relative overflow-hidden rounded-xl border border-linen">
                        <img
                          src={youTubeThumbnail(youtubeVideoId)}
                          alt={`Source clip still for step ${step.stepNumber}: ${step.title}`}
                          className="aspect-video w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => jumpToYouTube(step.keyframeSec)}
                          className="no-print absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-ink/80 px-3 py-1.5 font-mono text-[11px] text-[#FFFDF9] backdrop-blur-sm transition-colors hover:bg-terracotta"
                        >
                          <Play size={12} aria-hidden />
                          {formatTimestamp(step.keyframeSec)} · Watch at this moment
                        </button>
                      </div>
                      <figcaption className="mt-1.5 font-mono text-[11px] text-ink-soft">
                        From the source YouTube clip ·{' '}
                        {formatTimestamp(step.keyframeSec)}
                      </figcaption>
                    </figure>
                  )}

                  {viewMode === 'split' && (
                    <div className="grid gap-4 md:grid-cols-2">
                      {/* Left: what the cook said */}
                      <div className="rounded-xl border border-turmeric/25 bg-parchment/80 p-4">
                        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-turmeric">
                          What {cookFirstName} said
                        </p>
                        <p className="font-display mt-2 text-base italic leading-relaxed text-ink">
                          “{step.originalQuote}”
                        </p>
                        {step.phoneticQuote && (
                          <p className="mt-2 font-mono text-xs text-ink-soft">
                            {step.phoneticQuote}
                          </p>
                        )}
                        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                          {step.englishTranslation}
                        </p>
                        <div className="mt-3">
                          <DialectAudioPlayer
                            step={step}
                            videoUrl={recipe.videoUrl}
                            cookName={recipe.cookName}
                          />
                        </div>
                      </div>
                      {/* Right: calibrated */}
                      <div className="rounded-xl border border-jade/20 bg-jade/4 p-4">
                        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-jade">
                          Gemini 4 Calibrated Step
                        </p>
                        <p className="mt-2 text-sm leading-relaxed text-ink">
                          {step.calibratedInstruction}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                          <span className="font-medium text-jade">
                            Why:
                          </span>{' '}
                          {step.calibrationReasoning}
                        </p>
                        <SensoryCueChips step={step} />
                      </div>
                    </div>
                  )}

                  {viewMode === 'calibrated' && (
                    <div>
                      <p className="text-sm leading-relaxed text-ink">
                        {step.calibratedInstruction}
                      </p>
                      <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                        <span className="font-medium text-jade">Why:</span>{' '}
                        {step.calibrationReasoning}
                      </p>
                      <SensoryCueChips step={step} />
                    </div>
                  )}

                  {viewMode === 'voices' && (
                    <div className="rounded-xl border border-turmeric/25 bg-parchment/80 p-4">
                      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-turmeric">
                        Original voice · {formatTimestamp(step.startSec)}
                      </p>
                      <p className="font-display mt-2 text-lg italic leading-relaxed text-ink">
                        “{step.originalQuote}”
                      </p>
                      {step.phoneticQuote && (
                        <p className="mt-2 font-mono text-sm text-ink-soft">
                          {step.phoneticQuote}
                        </p>
                      )}
                      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                        {step.englishTranslation}
                      </p>
                      <div className="mt-3">
                        <DialectAudioPlayer
                          step={step}
                          videoUrl={recipe.videoUrl}
                          cookName={recipe.cookName}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ------------------- Glossary & Secret Tips ------------------- */}
      <section className="mt-12 grid gap-6 md:grid-cols-2">
        <div className="print-avoid-break rounded-2xl border border-linen bg-card p-6">
          <h3 className="font-display flex items-center gap-2 text-lg font-semibold text-ink">
            <BookOpen size={18} className="text-jade" aria-hidden />
            Dialect &amp; Kitchen Glossary
          </h3>
          <dl className="mt-4 space-y-4">
            {recipe.dialectGlossary.map((term) => (
              <div key={term.term} className="border-b border-linen/60 pb-3 last:border-0 last:pb-0">
                <dt className="flex flex-wrap items-baseline gap-2">
                  <span className="font-display text-base font-semibold text-ink">
                    {term.term}
                  </span>
                  <span className="rounded-full border border-jade/25 bg-jade/8 px-2 py-0.5 text-[10px] text-jade">
                    {term.language}
                  </span>
                  <span className="font-mono text-[11px] text-ink-soft">
                    lit. “{term.literalMeaning}”
                  </span>
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-ink-soft">
                  {term.cookingMeaning}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="print-avoid-break rounded-2xl border border-turmeric/30 bg-turmeric/6 p-6">
          <h3 className="font-display flex items-center gap-2 text-lg font-semibold text-ink">
            <Lightbulb size={18} className="text-turmeric" aria-hidden />
            Secret Family Tips
          </h3>
          <ul className="mt-4 space-y-3">
            {recipe.secretTips.map((tip, i) => (
              <li key={i} className="flex gap-3 text-sm leading-relaxed text-ink">
                <span className="font-display shrink-0 text-lg text-turmeric">
                  {String(i + 1).padStart(2, '0')}
                </span>
                {tip}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ------------------- Ask Ah Ma / Kitchen Helper ------------------- */}
      <section className="no-print mt-12 rounded-2xl border border-linen bg-card p-6 sm:p-8">
        <h3 className="font-display flex items-center gap-2 text-xl font-semibold text-ink">
          <MessageCircleQuestion size={20} className="text-terracotta" aria-hidden />
          Ask Ah Ma / Kitchen Helper
        </h3>
        <p className="mt-1 text-sm text-ink-soft">
          Grounded answers from the original video, dialect narration, and
          calibrated evidence.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void submitQuestion(q)}
              className="rounded-full border border-linen bg-parchment px-3.5 py-1.5 text-xs text-ink-soft transition-colors hover:border-terracotta/40 hover:text-terracotta"
            >
              {q}
            </button>
          ))}
        </div>

        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(askQuestion);
          }}
        >
          <input
            type="text"
            value={askQuestion}
            onChange={(e) => setAskQuestion(e.target.value)}
            placeholder="Ask anything about this recipe…"
            className="flex-1 rounded-full border border-linen bg-parchment/60 px-4 py-2.5 text-sm text-ink placeholder:text-ink-soft/50 focus:border-jade/50 focus:outline-none"
          />
          <button
            type="submit"
            disabled={askState.status === 'asking' || askQuestion.trim().length === 0}
            className="inline-flex items-center gap-2 rounded-full bg-terracotta px-5 py-2.5 text-sm text-[#FFFDF9] transition-colors hover:bg-terracotta/90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send size={14} aria-hidden />
            Ask
          </button>
        </form>

        {askState.status === 'asking' && (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-terracotta/25 border-t-terracotta" />
            Consulting the archive…
          </p>
        )}
        {askState.status === 'error' && (
          <p className="mt-4 rounded-lg border border-terracotta/30 bg-terracotta/8 px-4 py-3 text-sm text-terracotta">
            {askState.message}
          </p>
        )}
        {askState.status === 'done' && (
          <div className="mt-4 rounded-xl border border-jade/25 bg-jade/5 px-5 py-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-jade">
              Kitchen Helper answers
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink">
              {askState.result.answer}
            </p>
            {askState.result.referencedSteps.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-ink-soft">From step</span>
                {askState.result.referencedSteps.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => scrollToStep(n)}
                    className="rounded-full border border-jade/30 bg-card px-3 py-1 font-mono text-[11px] text-jade transition-colors hover:bg-jade/10"
                  >
                    Step {n}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </article>
  );
}

/* -------------------------------------------------------------------- */
/* Sensory cue chips (See / Hear / Aroma-Texture)                        */
/* -------------------------------------------------------------------- */
function SensoryCueChips({ step }: { step: RecipeStep }) {
  const cues = [
    { label: 'See', value: step.sensoryCues.visual, icon: Eye },
    { label: 'Hear', value: step.sensoryCues.audio, icon: Sparkles },
    {
      label: 'Aroma / Texture',
      value: step.sensoryCues.aromaOrTexture,
      icon: Lightbulb,
    },
  ];
  return (
    <div className="mt-4 space-y-2">
      {cues.map(({ label, value, icon: Icon }) => (
        <div
          key={label}
          className="flex items-start gap-2.5 rounded-lg bg-card/80 px-3 py-2"
        >
          <Icon size={14} className="mt-0.5 shrink-0 text-jade" aria-hidden />
          <p className="text-xs leading-relaxed text-ink">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-jade">
              {label}
            </span>{' '}
            — {value}
          </p>
        </div>
      ))}
    </div>
  );
}