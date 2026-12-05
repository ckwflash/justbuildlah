import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  Languages,
  Lightbulb,
  MessageCircleQuestion,
  Pencil,
  Play,
  Radio,
  Send,
  Sparkles,
  Square,
} from 'lucide-react';
import type {
  AskCookResponse,
  CalibratedIngredient,
  RecipeCard as RecipeData,
  RecipeStep,
} from '../../shared/types';
import { askCook, patchRecipe, requestTTS } from '../utils/api';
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

/** Compact tab labels so the segmented track never overflows a 390px screen. */
const VIEW_MODE_SHORT_LABELS: Record<ViewMode, string> = {
  split: 'Split',
  calibrated: 'Calibrated',
  voices: 'Voices',
};

const SUGGESTED_QUESTIONS = [
  'Can I substitute an ingredient?',
  'How do I know the oil is hot enough?',
  'Why did Ah Ma say that?',
  'How do I know when a step is truly done?',
];

type VoiceLanguage = 'en' | 'zh' | 'ms' | 'singlish';

const VOICE_LANGUAGES: ReadonlyArray<{
  id: VoiceLanguage;
  label: string;
  /** BCP-47 tag used when the browser-voice fallback selects a voice. */
  speechLang: string;
}> = [
  { id: 'en', label: 'EN', speechLang: 'en-SG' },
  { id: 'zh', label: '中文', speechLang: 'zh-CN' },
  { id: 'ms', label: 'Melayu', speechLang: 'ms-MY' },
  { id: 'singlish', label: 'Singlish', speechLang: 'en-SG' },
];

interface RecipeCardViewProps {
  recipe: RecipeData;
  onRecipeUpdated: (recipe: RecipeData) => void;
  onStartCookAlong: (initialStepIndex: number) => void;
}

const confidenceStyles: Record<CalibratedIngredient['confidence'], string> = {
  high: 'bg-[#E7EFEA] text-[#245646]',
  medium: 'bg-[#FBF4E6] text-[#854F0B]',
  low: 'bg-[#EDF1EC] text-[#534942]',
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
  // Source player visibility (mobile only: the sticky rail forces it open).
  const [playerOpen, setPlayerOpen] = useState(true);
  // YouTube embed: seek target + nonce so the iframe remounts per jump.
  const [youtubeSeek, setYoutubeSeek] = useState<{ sec: number; nonce: number }>({
    sec: 0,
    nonce: 0,
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [overrideDraft, setOverrideDraft] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  // Recipe voiceover (Gemini Audio) state
  const [voLanguage, setVoLanguage] = useState<VoiceLanguage>('en');
  const [voPhase, setVoPhase] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [voTranslated, setVoTranslated] = useState<string | null>(null);
  const [voBrowserFallback, setVoBrowserFallback] = useState(false);
  const [voError, setVoError] = useState<string | null>(null);

  // Ask Ah Ma state
  const [askQuestion, setAskQuestion] = useState('');
  const [askState, setAskState] = useState<
    { status: 'idle' } | { status: 'asking' } | { status: 'done'; result: AskCookResponse } | { status: 'error'; message: string }
  >({ status: 'idle' });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<HTMLDivElement | null>(null);
  const voAudioRef = useRef<HTMLAudioElement | null>(null);
  /** Blob-URL cache keyed by language so voiceover replays are instant. */
  const voCacheRef = useRef<Map<string, string>>(new Map());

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
  /* Source detection & sticky-player seeking                           */
  /* ------------------------------------------------------------------ */
  const youtubeVideoId = extractYouTubeId(recipe.youtubeUrl);
  const hasUploadedVideo = Boolean(recipe.videoUrl);
  const hasYouTubeSource =
    Boolean(recipe.youtubeUrl) && !recipe.videoUrl && Boolean(youtubeVideoId);
  const hasAnyVideo = hasUploadedVideo || hasYouTubeSource;

  /** Ingredients whose spoken amount was overridden by what the hands did. */
  const mismatchIngredients = recipe.ingredients.filter(
    (ing) => Boolean(ing.mismatchAlert),
  );

  /** On desktop the rail is sticky, so only mobile needs a scroll reveal. */
  const revealPlayer = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    playerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  /** Every timestamp (ingredient or step) seeks the sticky source player. */
  const jumpToTimestamp = useCallback(
    (sec: number) => {
      const target = Math.max(0, Math.floor(sec));
      setPlayerOpen(true);
      if (hasUploadedVideo) {
        window.requestAnimationFrame(() => {
          const v = videoRef.current;
          if (!v) return;
          v.currentTime = target;
          void v.play().catch(() => undefined);
        });
      } else if (youtubeVideoId) {
        setYoutubeSeek((prev) => ({ sec: target, nonce: prev.nonce + 1 }));
      }
      revealPlayer();
    },
    [hasUploadedVideo, youtubeVideoId, revealPlayer],
  );

  /* ------------------------------------------------------------------ */
  /* Recipe voiceover narration (Gemini Audio + Web Speech fallback)     */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    const cache = voCacheRef.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
      voAudioRef.current?.pause();
      window.speechSynthesis?.cancel();
    };
  }, []);

  // Reset the voiceover transport when another recipe is loaded.
  useEffect(() => {
    voAudioRef.current?.pause();
    window.speechSynthesis?.cancel();
    setVoPhase('idle');
    setVoTranslated(null);
    setVoBrowserFallback(false);
    setVoError(null);
  }, [recipe.id]);

  const buildVoiceoverScript = useCallback(
    (): string => {
      const overrides = mismatchIngredients
        .map(
          (ing) =>
            `When Ah Ma said "${ing.originalPhrase}", the calibrated amount is actually ${ing.calibratedAmount}.`,
        )
        .join(' ');
      return [
        `${recipe.title}, ${recipe.subtitle}.`,
        `Preserved from ${recipe.cookName}, ${recipe.heritageTag}.`,
        recipe.familyStory,
        recipe.calibrationSummary,
        `${recipe.agakMomentsCalibrated} agak-agak moments calibrated by Gemini 4.`,
        overrides,
        `Watch for ${recipe.steps[0]?.sensoryCues.visual ?? 'the colour and steam in the wok'}.`,
      ]
        .filter(Boolean)
        .join(' ');
    },
    // mismatchIngredients derives from recipe.ingredients.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recipe],
  );

  const stopVoiceover = useCallback(() => {
    const el = voAudioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    window.speechSynthesis?.cancel();
    setVoPhase('idle');
    setVoBrowserFallback(false);
  }, []);

  const speakVoiceoverWithBrowser = useCallback(
    (text: string, lang: VoiceLanguage): void => {
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
      if (!synth) {
        setVoError('Audio output is unavailable on this device.');
        setVoPhase('idle');
        return;
      }
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const option =
        VOICE_LANGUAGES.find((l) => l.id === lang) ?? VOICE_LANGUAGES[0];
      const prefix = option.speechLang.split('-')[0];
      utterance.lang = option.speechLang;
      const voice = synth
        .getVoices()
        .find((v) => v.lang.replace('_', '-').startsWith(prefix));
      if (voice) utterance.voice = voice;
      utterance.rate = 0.95;
      utterance.onend = () => setVoPhase('idle');
      utterance.onerror = () => setVoPhase('idle');
      setVoBrowserFallback(true);
      setVoPhase('playing');
      synth.speak(utterance);
    },
    [],
  );

  const playVoiceoverBlob = useCallback(
    (blobUrl: string, translated?: string): void => {
      window.speechSynthesis?.cancel();
      let el = voAudioRef.current;
      if (!el) {
        el = document.createElement('audio');
        voAudioRef.current = el;
      }
      el.onended = () => setVoPhase('idle');
      el.onerror = () => setVoPhase('idle');
      if (translated) setVoTranslated(translated);
      el.src = blobUrl;
      setVoBrowserFallback(false);
      setVoPhase('playing');
      void el.play().catch(() => setVoPhase('idle'));
    },
    [],
  );

  const playVoiceover = useCallback(
    async (lang: VoiceLanguage): Promise<void> => {
      const text = buildVoiceoverScript();
      setVoError(null);

      const cached = voCacheRef.current.get(lang);
      if (cached) {
        playVoiceoverBlob(cached);
        return;
      }

      setVoPhase('loading');
      setVoBrowserFallback(false);
      try {
        const res = await requestTTS({ text, language: lang });
        if ('fallbackToBrowser' in res && res.fallbackToBrowser === true) {
          speakVoiceoverWithBrowser(text, lang);
          return;
        }
        if (!('audioUrl' in res)) throw new Error('Voiceover request failed');
        if (!voCacheRef.current.has(lang)) {
          voCacheRef.current.set(lang, res.audioUrl);
        }
        playVoiceoverBlob(res.audioUrl, res.translatedText);
      } catch {
        // Network / server error → graceful Web Speech fallback.
        speakVoiceoverWithBrowser(text, lang);
      }
    },
    [buildVoiceoverScript, playVoiceoverBlob, speakVoiceoverWithBrowser],
  );

  const toggleVoiceover = useCallback(() => {
    if (voPhase === 'playing') {
      stopVoiceover();
      return;
    }
    void playVoiceover(voLanguage);
  }, [voPhase, voLanguage, playVoiceover, stopVoiceover]);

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

  /* ------------------------------------------------------------------ */
  /* Masthead                                                            */
  /* ------------------------------------------------------------------ */
  const masthead = (
    <header className="pt-10">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-[#FBF0EC] px-3 py-1 text-xs uppercase tracking-[0.14em] text-[#9A3516]">
          {recipe.heritageTag}
        </span>
        {recipe.detectedLanguages.map((lang) => (
          <span
            key={lang}
            className="rounded-full bg-[#EDF1EC] px-3 py-1 text-xs text-[#245646]"
          >
            {lang}
          </span>
        ))}
        {recipe.isSample && (
          <span className="rounded-full bg-[#EDF1EC] px-3 py-1 font-mono text-xs uppercase tracking-wider text-[#534942]">
            Showcase Sample
          </span>
        )}
      </div>

      <h1 className="font-display mt-4 max-w-[24ch] text-balance text-4xl font-semibold leading-tight text-[#1F1915] sm:text-5xl">
        {recipe.title}
      </h1>
      <p className="font-display mt-2 max-w-[68ch] text-pretty text-lg text-[#534942]">
        {recipe.subtitle}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#534942]">
        <span className="min-w-0">
          Preserved from{' '}
          <strong className="font-medium text-[#1F1915]">{recipe.cookName}</strong>
        </span>
        <span className="hidden h-1 w-1 rounded-full bg-linen sm:block" />
        <span className="min-w-0">{recipe.difficulty}</span>
        <span className="hidden h-1 w-1 rounded-full bg-linen sm:block" />
        <span className="min-w-0 font-mono text-xs tabular-nums">
          Serves {Math.max(1, Math.round(recipe.servings * scale))} · prep{' '}
          {recipe.prepTimeMin}m · cook {recipe.cookTimeMin}m
        </span>
      </div>

      {recipe.familyStory && (
        <blockquote className="my-6 max-w-[68ch] border-y border-linen py-4 text-pretty">
          <p className="font-display text-lg leading-relaxed text-[#1F1915]">
            {recipe.familyStory}
          </p>
        </blockquote>
      )}

      {/* Calibration summary — one flat tinted band, no nested card */}
      <div className="max-w-[68ch] rounded-xl bg-[#EDF1EC] px-5 py-4 text-pretty">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#245646] px-3 py-1 font-mono text-xs text-[#FFFFFF]">
          <Sparkles size={12} aria-hidden />
          {recipe.modelUsed}
        </span>
        <p className="mt-2 text-sm leading-relaxed text-[#1F1915]">
          {recipe.calibrationSummary}{' '}
          <strong className="font-mono text-[#245646]">
            {recipe.agakMomentsCalibrated} agak-agak moments calibrated
          </strong>
          .
        </p>
      </div>

      {/* Action & control strip — borderless, no nested pill container */}
      <section className="no-print my-6 flex flex-wrap items-center justify-between gap-4 border-y border-linen py-4">
        <button
          type="button"
          onClick={() => onStartCookAlong(0)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#A83E1D] px-6 py-2.5 text-sm font-medium text-[#FFFFFF] transition-colors hover:bg-[#8F3417]"
        >
          <Sparkles size={15} aria-hidden />
          Start Cook-Along Mode
        </button>

        {/* Servings scaler */}
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs uppercase tracking-[0.14em] text-[#534942]">
            Scale
          </span>
          <div className="inline-flex rounded-full bg-[#EDF1EC] p-1">
            {SCALE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setScale(option)}
                className={`min-h-[32px] rounded-full px-3 font-mono text-xs tabular-nums transition-colors ${
                  scale === option
                    ? 'bg-card text-[#1F1915] shadow-sm'
                    : 'text-[#534942] hover:text-[#1F1915]'
                }`}
              >
                {option}×
              </button>
            ))}
          </div>
        </div>

        {/* View mode switcher */}
        <div className="flex w-full min-w-0 flex-wrap gap-1 rounded-full bg-[#EDF1EC] p-1">
          {(Object.keys(VIEW_MODE_LABELS) as ViewMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              className={`min-h-[32px] flex-1 rounded-full px-3 py-1.5 text-xs transition-colors sm:text-sm ${
                viewMode === mode
                  ? 'bg-card text-[#1F1915] shadow-sm'
                  : 'text-[#534942] hover:text-[#1F1915]'
              }`}
            >
              <span className="sm:hidden">{VIEW_MODE_SHORT_LABELS[mode]}</span>
              <span className="hidden sm:inline">{VIEW_MODE_LABELS[mode]}</span>
            </button>
          ))}
        </div>
      </section>
    </header>
  );

  /* ------------------------------------------------------------------ */
  /* Sticky Source Video & Voiceover Studio (desktop rail)               */
  /* ------------------------------------------------------------------ */
  const videoStudio = hasAnyVideo && (
    <aside className="min-w-0 no-print lg:sticky lg:top-20 lg:col-span-5">
      <div
        ref={playerRef}
        className="overflow-hidden rounded-2xl border border-linen bg-card divide-y divide-linen"
      >
        {/* Player head */}
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <h2 className="font-display min-w-0 text-base font-semibold text-balance text-[#1F1915]">
            Source video &amp; voiceover
          </h2>
          <button
            type="button"
            onClick={() => setPlayerOpen((o) => !o)}
            aria-expanded={playerOpen}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EDF1EC] px-3 py-1.5 text-xs text-[#534942] transition-colors hover:bg-[#DCE2DA] lg:hidden"
          >
            {playerOpen ? 'Hide' : 'Show'}
            <ChevronDown
              size={14}
              className={`transition-transform ${playerOpen ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
        </div>

        {/* Player body — always visible beside the recipe on desktop */}
        <div className={`bg-[#1F1915] ${playerOpen ? 'block' : 'hidden lg:block'}`}>
          {hasUploadedVideo ? (
            <video
              ref={videoRef}
              src={recipe.videoUrl}
              controls
              playsInline
              className="aspect-video w-full bg-[#1F1915] object-contain"
            />
          ) : (
            <iframe
              key={`${youtubeVideoId}-${youtubeSeek.nonce}`}
              src={`https://www.youtube.com/embed/${youtubeVideoId}?start=${youtubeSeek.sec}&autoplay=${youtubeSeek.nonce > 0 ? 1 : 0}&rel=0`}
              title="Source YouTube video"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="aspect-video w-full"
            />
          )}
        </div>

        {/* Visual override jump strip */}
        {mismatchIngredients.length > 0 && (
          <div className="px-4 py-4">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#854F0B]">
              <AlertTriangle size={14} className="shrink-0" aria-hidden />
              Visual overrides · jump the video
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {mismatchIngredients.map((ing) => (
                <button
                  key={ing.id}
                  type="button"
                  onClick={() => jumpToTimestamp(ing.timestampSec)}
                  title={`Seek to ${ing.name}: ${ing.mismatchAlert ?? 'visual override'}`}
                  className="inline-flex min-h-[32px] max-w-full items-center gap-1.5 rounded-full bg-[#FBF4E6] px-3 py-1 text-xs text-[#854F0B] transition-colors hover:bg-[#F5E8DE]"
                >
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatTimestamp(ing.timestampSec)}
                  </span>
                  <span className="truncate">· {ing.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Recipe voiceover bar (Gemini Audio) */}
        <div className="px-4 py-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#534942]">
            <Languages size={14} className="shrink-0 text-[#245646]" aria-hidden />
            Recipe voiceover
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <div
              className="flex flex-wrap gap-1 rounded-full bg-[#EDF1EC] p-1"
              role="radiogroup"
              aria-label="Voiceover language"
            >
              {VOICE_LANGUAGES.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={voLanguage === opt.id}
                  onClick={() => setVoLanguage(opt.id)}
                  className={`min-h-[32px] rounded-full px-2.5 text-xs font-semibold transition-colors ${
                    voLanguage === opt.id
                      ? 'bg-[#245646] text-[#FFFFFF]'
                      : 'text-[#534942] hover:text-[#1F1915]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={toggleVoiceover}
              disabled={voPhase === 'loading'}
              className="ml-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#245646] px-4 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1C4436] disabled:opacity-60"
            >
              {voPhase === 'loading' ? (
                <Radio size={13} className="animate-pulse" aria-hidden />
              ) : voPhase === 'playing' ? (
                <Square size={12} aria-hidden />
              ) : (
                <Play size={13} aria-hidden />
              )}
              {voPhase === 'loading'
                ? 'Synthesizing…'
                : voPhase === 'playing'
                  ? 'Stop voiceover'
                  : 'Play Voiceover'}
            </button>
          </div>

          {voBrowserFallback && voPhase === 'playing' && (
            <span className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-[#FBF4E6] px-2.5 py-1 text-xs font-semibold text-[#854F0B]">
              <Radio size={12} aria-hidden />
              Browser voice fallback
            </span>
          )}
          {voTranslated && (
            <p className="mt-2.5 max-w-[68ch] rounded-lg bg-[#F8FAF7] px-3 py-2 font-display text-xs italic leading-relaxed text-pretty text-[#534942]">
              &ldquo;{voTranslated}&rdquo;
            </p>
          )}
          {voError && (
            <p className="mt-2 text-xs font-medium text-[#9A3516]">{voError}</p>
          )}
          <p className="mt-2 max-w-[68ch] text-pretty text-xs text-[#534942]">
            Narrates the dish, its heirloom story, and every calibrated visual
            override alongside the video.
          </p>
        </div>
      </div>
    </aside>
  );

  /* ------------------------------------------------------------------ */
  /* Calibrated Ingredients Ledger — one unified ceramic ledger          */
  /* ------------------------------------------------------------------ */
  const ledgerSection = (
    <section className="print-avoid-break">
      <h2 className="font-display text-2xl font-semibold text-balance text-[#1F1915]">
        Calibrated Ingredients Ledger
      </h2>
      <p className="mt-1 max-w-[68ch] text-pretty text-sm text-[#534942]">
        Vague spoken amounts, cross-checked against what the hands actually did.
      </p>

      <div className="mt-5 overflow-hidden rounded-2xl border border-linen bg-card divide-y divide-linen">
        {recipe.ingredients.map((ing) => (
          <div key={ing.id} className="p-4 sm:p-5 print-avoid-break">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-52">
                <h3 className="font-display text-lg font-semibold text-balance text-[#1F1915]">
                  {ing.name}
                </h3>
                <p className="mt-0.5 max-w-[68ch] text-pretty text-sm italic text-[#854F0B]">
                  “{ing.originalPhrase}”
                  {ing.originalLanguage && (
                    <span className="ml-1.5 font-mono text-xs not-italic text-[#534942]">
                      {ing.originalLanguage}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-mono text-sm tabular-nums text-[#1F1915]">
                  {displayAmount(ing)}
                </span>
                <button
                  type="button"
                  title="Tweak calibrated amount"
                  onClick={() => {
                    setEditingId(editingId === ing.id ? null : ing.id);
                    setOverrideDraft(ing.userOverrideAmount ?? displayAmount(ing));
                  }}
                  className="no-print rounded-full p-1.5 text-[#534942] transition-colors hover:bg-[#EDF1EC] hover:text-[#245646]"
                >
                  <Pencil size={14} aria-hidden />
                </button>
              </div>
            </div>

            {/* Inline calibration edit — flat tinted band, no nested card */}
            {editingId === ing.id && (
              <div className="no-print mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#FBF4E6] p-3">
                <input
                  type="text"
                  value={overrideDraft}
                  onChange={(e) => setOverrideDraft(e.target.value)}
                  placeholder="e.g. 3 tbsp (45 ml)"
                  className="min-w-0 flex-1 basis-40 rounded-lg bg-card px-3 py-1.5 font-mono text-sm text-[#1F1915] placeholder:text-[#665C54] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#245646]"
                />
                <button
                  type="button"
                  disabled={savingOverride}
                  onClick={() => void saveOverride(ing)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#245646] px-4 py-1.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#1C4436] disabled:opacity-50"
                >
                  <Check size={13} aria-hidden />
                  Save calibration
                </button>
              </div>
            )}

            {/* Visual evidence strip — flat, icon-led, no emoji */}
            <div className="mt-3 flex flex-wrap items-start gap-2">
              <p className="flex min-w-0 flex-1 basis-64 items-start gap-2 rounded-lg bg-[#F8FAF7] px-3 py-2 text-xs leading-relaxed text-[#534942] text-pretty">
                <Eye size={15} className="mt-0.5 shrink-0 text-[#245646]" aria-hidden />
                <span className="min-w-0">{ing.visualEvidence}</span>
              </p>
              {hasAnyVideo && (
                <button
                  type="button"
                  onClick={() => jumpToTimestamp(ing.timestampSec)}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg bg-[#EDF1EC] px-3 py-1 font-mono text-xs tabular-nums text-[#9A3516] transition-colors hover:bg-[#DCE2DA]"
                >
                  <Play size={12} aria-hidden />
                  {formatTimestamp(ing.timestampSec)}
                </button>
              )}
              <span
                className={`inline-flex min-h-[32px] shrink-0 items-center rounded-lg px-3 py-1 text-xs font-medium ${confidenceStyles[ing.confidence]}`}
              >
                {ing.confidence === 'high'
                  ? 'High confidence'
                  : ing.confidence === 'medium'
                    ? 'Medium confidence'
                    : 'Low confidence'}
              </span>
            </div>

            {/* Spoken-vs-Visual mismatch callout — flat amber band */}
            {ing.mismatchAlert && (
              <div className="mt-3 rounded-lg bg-[#FBF4E6] px-4 py-3">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#854F0B]">
                  <AlertTriangle size={15} className="shrink-0" aria-hidden />
                  Visual Override Detected
                </p>
                <p className="mt-1.5 max-w-[68ch] text-pretty text-sm leading-relaxed text-[#1F1915]">
                  {ing.mismatchAlert}{' '}
                  <span className="text-[#534942]">
                    Gemini 4 trusted the hands and pan over the words. The
                    calibrated amount reflects what was actually poured.
                  </span>
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );

  /* ------------------------------------------------------------------ */
  /* Step-by-Step Illustrated Timeline                                   */
  /* ------------------------------------------------------------------ */
  const timelineSection = (
    <section className="mt-12">
      <h2 className="font-display text-2xl font-semibold text-balance text-[#1F1915]">
        Step-by-Step Illustrated Timeline
      </h2>

      <div className="mt-5 space-y-6">
        {recipe.steps.map((step, index) => {
          const keyframe = keyframeFor(step);
          return (
            <div
              key={step.stepNumber}
              id={`step-${step.stepNumber}`}
              className="overflow-hidden rounded-2xl border border-linen bg-card print-avoid-break"
            >
              {/* Step header */}
              <div className="flex flex-wrap items-center gap-3 border-b border-linen px-4 py-4 sm:px-5">
                <span className="font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1F1915] text-base text-[#FFFFFF] tabular-nums">
                  {step.stepNumber}
                </span>
                <div className="min-w-0 flex-1 basis-52">
                  <h3 className="font-display text-lg font-semibold text-balance text-[#1F1915]">
                    {step.title}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {hasAnyVideo ? (
                      <button
                        type="button"
                        title="Jump the source clip to this moment"
                        onClick={() => jumpToTimestamp(step.startSec)}
                        className="inline-flex min-h-[28px] items-center gap-1.5 rounded-lg bg-[#EDF1EC] px-2.5 py-0.5 font-mono text-xs tabular-nums text-[#534942] transition-colors hover:bg-[#DCE2DA] hover:text-[#1F1915]"
                      >
                        <Play size={11} aria-hidden />
                        {formatTimestamp(step.startSec)} – {formatTimestamp(step.endSec)}
                      </button>
                    ) : (
                      <span className="rounded-lg bg-[#EDF1EC] px-2.5 py-0.5 font-mono text-xs tabular-nums text-[#534942]">
                        {formatTimestamp(step.startSec)} – {formatTimestamp(step.endSec)}
                      </span>
                    )}
                    <span className="rounded-lg bg-[#FBF0EC] px-2.5 py-0.5 font-mono text-xs text-[#9A3516]">
                      heat: {step.heatLevel}
                    </span>
                    <span className="rounded-lg bg-[#EDF1EC] px-2.5 py-0.5 font-mono text-xs tabular-nums text-[#245646]">
                      {step.durationSec}s
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onStartCookAlong(index)}
                  className="no-print inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#FBF0EC] px-4 py-1.5 text-xs font-medium text-[#9A3516] transition-colors hover:bg-[#F5E8DE]"
                >
                  Cook from this step
                </button>
              </div>

              <div className="p-4 sm:p-5">
                {/* Keyframe snapshot */}
                {keyframe && (
                  <figure className="mb-5">
                    <div className="overflow-hidden rounded-xl bg-[#F8FAF7]">
                      <img
                        src={keyframe}
                        alt={`Keyframe for step ${step.stepNumber}: ${step.title}`}
                        className="aspect-video w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
                      />
                    </div>
                    <figcaption className="mt-1.5 font-mono text-xs tabular-nums text-[#534942]">
                      Archival snapshot · {formatTimestamp(step.keyframeSec)}
                    </figcaption>
                  </figure>
                )}

                {/* YouTube fallback still for steps without an extracted keyframe */}
                {!keyframe && hasYouTubeSource && youtubeVideoId && (
                  <figure className="mb-5">
                    <div className="relative overflow-hidden rounded-xl bg-[#F8FAF7]">
                      <img
                        src={youTubeThumbnail(youtubeVideoId)}
                        alt={`Source clip still for step ${step.stepNumber}: ${step.title}`}
                        className="aspect-video w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => jumpToTimestamp(step.keyframeSec)}
                        className="no-print absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[#1F1915]/85 px-3 py-1.5 font-mono text-xs tabular-nums text-[#FFFFFF] backdrop-blur-sm transition-colors hover:bg-[#A83E1D]"
                      >
                        <Play size={12} aria-hidden />
                        {formatTimestamp(step.keyframeSec)} · Watch at this moment
                      </button>
                    </div>
                    <figcaption className="mt-1.5 font-mono text-xs tabular-nums text-[#534942]">
                      From the source YouTube clip ·{' '}
                      {formatTimestamp(step.keyframeSec)}
                    </figcaption>
                  </figure>
                )}

                {viewMode === 'calibrated' && (
                  <div>
                    <p className="max-w-[62ch] text-pretty text-sm leading-relaxed text-[#1F1915]">
                      {step.calibratedInstruction}
                    </p>
                    <p className="mt-2 max-w-[68ch] text-pretty text-xs leading-relaxed text-[#534942]">
                      <span className="font-semibold text-[#245646]">Why</span>:{' '}
                      {step.calibrationReasoning}
                    </p>
                    <SensoryCueChips step={step} />
                  </div>
                )}

                {viewMode === 'voices' && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#854F0B]">
                      Original voice · {formatTimestamp(step.startSec)}
                    </p>
                    <p className="font-display mt-2 max-w-[68ch] text-pretty text-lg leading-relaxed text-[#1F1915]">
                      “{step.originalQuote}”
                    </p>
                    {step.phoneticQuote && (
                      <p className="mt-2 max-w-[68ch] font-mono text-sm text-pretty text-[#534942]">
                        {step.phoneticQuote}
                      </p>
                    )}
                    <p className="mt-2 max-w-[68ch] text-pretty text-sm leading-relaxed text-[#534942]">
                      {step.englishTranslation}
                    </p>
                    <div className="mt-3 min-w-0">
                      <DialectAudioPlayer
                        step={step}
                        videoUrl={recipe.videoUrl}
                        cookName={recipe.cookName}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Split view: hairline-divided columns, never nested cards */}
              {viewMode === 'split' && (
                <div className="grid grid-cols-1 divide-y divide-linen border-t border-linen md:grid-cols-2 md:divide-x md:divide-y-0">
                  {/* Left: what the cook said */}
                  <div className="min-w-0 bg-[#F8FAF7] p-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#854F0B]">
                      What {cookFirstName} said
                    </p>
                    <p className="font-display mt-2 max-w-[68ch] text-pretty text-base leading-relaxed text-[#1F1915]">
                      “{step.originalQuote}”
                    </p>
                    {step.phoneticQuote && (
                      <p className="mt-2 max-w-[68ch] font-mono text-xs text-pretty text-[#534942]">
                        {step.phoneticQuote}
                      </p>
                    )}
                    <p className="mt-2 max-w-[68ch] text-pretty text-sm leading-relaxed text-[#534942]">
                      {step.englishTranslation}
                    </p>
                    <div className="mt-3 min-w-0">
                      <DialectAudioPlayer
                        step={step}
                        videoUrl={recipe.videoUrl}
                        cookName={recipe.cookName}
                      />
                    </div>
                  </div>
                  {/* Right: calibrated */}
                  <div className="min-w-0 bg-card p-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#245646]">
                      Gemini 4 Calibrated Step
                    </p>
                    <p className="mt-2 max-w-[62ch] text-pretty text-sm leading-relaxed text-[#1F1915]">
                      {step.calibratedInstruction}
                    </p>
                    <p className="mt-2 max-w-[62ch] text-pretty text-xs leading-relaxed text-[#534942]">
                      <span className="font-semibold text-[#245646]">Why</span>:{' '}
                      {step.calibrationReasoning}
                    </p>
                    <SensoryCueChips step={step} />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );

  /* ------------------------------------------------------------------ */
  /* Glossary, Secret Tips & Ask Ah Ma                                   */
  /* ------------------------------------------------------------------ */
  const referenceSection = (
    <>
      <section className="mt-12 grid gap-6 md:grid-cols-2">
        <div className="print-avoid-break rounded-2xl border border-linen bg-card p-6">
          <h3 className="font-display flex items-center gap-2 text-lg font-semibold text-balance text-[#1F1915]">
            <BookOpen size={18} className="shrink-0 text-[#245646]" aria-hidden />
            Dialect &amp; Kitchen Glossary
          </h3>
          <dl className="mt-4 divide-y divide-linen/70">
            {recipe.dialectGlossary.map((term) => (
              <div key={term.term} className="py-3 first:pt-0 last:pb-0">
                <dt className="flex flex-wrap items-baseline gap-2">
                  <span className="font-display text-base font-semibold text-[#1F1915]">
                    {term.term}
                  </span>
                  <span className="rounded-full bg-[#EDF1EC] px-2 py-0.5 text-xs text-[#245646]">
                    {term.language}
                  </span>
                  <span className="font-mono text-xs text-[#534942]">
                    lit. “{term.literalMeaning}”
                  </span>
                </dt>
                <dd className="mt-1 max-w-[68ch] text-pretty text-sm leading-relaxed text-[#534942]">
                  {term.cookingMeaning}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="print-avoid-break rounded-2xl bg-[#FBF4E6] p-6">
          <h3 className="font-display flex items-center gap-2 text-lg font-semibold text-balance text-[#1F1915]">
            <Lightbulb size={18} className="shrink-0 text-[#854F0B]" aria-hidden />
            Secret Family Tips
          </h3>
          <ol className="mt-4 divide-y divide-[#EBDFC6]">
            {recipe.secretTips.map((tip, i) => (
              <li
                key={i}
                className="flex gap-3 py-2.5 text-sm leading-relaxed text-[#1F1915] first:pt-0 last:pb-0"
              >
                <span className="font-display shrink-0 text-base font-semibold tabular-nums text-[#854F0B]">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="min-w-0 text-pretty">{tip}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="no-print mt-12 rounded-2xl border border-linen bg-card p-6 sm:p-8">
        <h3 className="font-display flex items-center gap-2 text-xl font-semibold text-balance text-[#1F1915]">
          <MessageCircleQuestion size={20} className="shrink-0 text-[#A83E1D]" aria-hidden />
          Ask Ah Ma / Kitchen Helper
        </h3>
        <p className="mt-1 max-w-[68ch] text-pretty text-sm text-[#534942]">
          Grounded answers from the original video, dialect narration, and
          calibrated evidence.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void submitQuestion(q)}
              className="rounded-full bg-[#EDF1EC] px-3.5 py-1.5 text-xs text-[#534942] transition-colors hover:bg-[#DCE2DA] hover:text-[#1F1915]"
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
            className="min-w-0 flex-1 rounded-full bg-[#F8FAF7] px-4 py-2.5 text-sm text-[#1F1915] placeholder:text-[#665C54] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#245646]"
          />
          <button
            type="submit"
            disabled={askState.status === 'asking' || askQuestion.trim().length === 0}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-[#A83E1D] px-5 py-2.5 text-sm font-medium text-[#FFFFFF] transition-colors hover:bg-[#8F3417] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send size={14} aria-hidden />
            Ask
          </button>
        </form>

        {askState.status === 'asking' && (
          <p className="mt-4 flex items-center gap-2 text-sm text-[#534942]">
            <span className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[#DCE2DA] border-t-[#A83E1D]" />
            Consulting the archive…
          </p>
        )}
        {askState.status === 'error' && (
          <p className="mt-4 max-w-[68ch] rounded-lg bg-[#FBF0EC] px-4 py-3 text-pretty text-sm text-[#9A3516]">
            {askState.message}
          </p>
        )}
        {askState.status === 'done' && (
          <div className="mt-4 max-w-[68ch] rounded-xl bg-[#EDF1EC] px-5 py-4 text-pretty">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#245646]">
              Kitchen Helper answers
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[#1F1915]">
              {askState.result.answer}
            </p>
            {askState.result.referencedSteps.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#534942]">From step</span>
                {askState.result.referencedSteps.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => scrollToStep(n)}
                    className="rounded-full bg-card px-3 py-1 font-mono text-xs tabular-nums text-[#245646] transition-colors hover:bg-[#DCE2DA]"
                  >
                    Step {n}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );

  /* ------------------------------------------------------------------ */
  /* Layout: sticky two-column studio when a source video exists          */
  /* ------------------------------------------------------------------ */
  return (
    <article
      className={
        hasAnyVideo
          ? 'mx-auto max-w-7xl px-4 pb-20 sm:px-6'
          : 'mx-auto max-w-4xl px-4 pb-20 sm:px-6'
      }
    >
      {masthead}

      {hasAnyVideo ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:items-start lg:gap-8">
          {videoStudio}
          <div className="mt-10 min-w-0 space-y-0 lg:col-span-7 lg:mt-0">
            {ledgerSection}
            {timelineSection}
            {referenceSection}
          </div>
        </div>
      ) : (
        <div className="mt-8 min-w-0">
          {ledgerSection}
          {timelineSection}
          {referenceSection}
        </div>
      )}
    </article>
  );
}

/* -------------------------------------------------------------------- */
/* Sensory cues — one flat hairline list, never nested cards             */
/* -------------------------------------------------------------------- */
function SensoryCueChips({ step }: { step: RecipeStep }) {
  const cues = [
    { label: 'See', value: step.sensoryCues.visual, icon: Eye },
    { label: 'Hear', value: step.sensoryCues.audio, icon: Radio },
    {
      label: 'Aroma & texture',
      value: step.sensoryCues.aromaOrTexture,
      icon: Lightbulb,
    },
  ];
  return (
    <div className="mt-4 divide-y divide-linen/70 border-t border-linen/70 pt-1">
      {cues.map(({ label, value, icon: Icon }) => (
        <div key={label} className="flex items-start gap-2.5 py-2.5">
          <Icon size={15} className="mt-0.5 shrink-0 text-[#245646]" aria-hidden />
          <div className="min-w-0">
            <span className="block font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[#245646]">
              {label}
            </span>
            <p className="mt-0.5 max-w-[62ch] text-pretty text-xs leading-relaxed text-[#1F1915]">
              {value}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}