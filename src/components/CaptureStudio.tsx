import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Film,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Upload,
  Youtube,
} from 'lucide-react';
import type { RecipeCard as RecipeData } from '../../shared/types';
import { analyzeVideo, analyzeYouTube } from '../utils/api';
import { formatTimestamp } from '../utils/videoMedia';

type CaptureMode = 'upload' | 'record' | 'youtube';

const PIPELINE_STAGES = [
  'Uploading video & audio track to Gemini 4',
  'Watching hand motions, utensils & pour durations',
  'Listening to dialect/Singlish narration & sizzle cues',
  'Calibrating vague phrases & extracting step keyframes',
] as const;

/** Canonical 11-character YouTube video id alphabet. */
const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/** One-click demo clip so testers can trigger live YouTube calibration. */
const SAMPLE_YOUTUBE_CLIP = {
  youtubeUrl: 'https://www.youtube.com/watch?v=3kNLhGULEo4',
  cookName: 'Chef Eric Teo',
  dishHint: 'Stir Fry Hokkien Curry Mee',
  languageHint: 'Singlish, English',
} as const;

/**
 * Extracts the 11-char video id from the common share shapes:
 * `watch?v=`, `youtu.be/<id>`, `/shorts/<id>` (also `/live/`, `/embed/`).
 */
export function extractYouTubeVideoId(url: string): string | null {
  const trimmed = url.trim();
  if (trimmed === '') return null;
  if (YOUTUBE_ID_PATTERN.test(trimmed)) return trimmed;
  let parsed: URL;
  try {
    parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return YOUTUBE_ID_PATTERN.test(id) ? id : null;
  }
  if (host !== 'youtube.com' && host !== 'm.youtube.com' && host !== 'youtube-nocookie.com') {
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

interface CaptureStudioProps {
  recipes: RecipeData[];
  onRecipeAnalyzed: (recipe: RecipeData) => void;
  onOpenRecipe: (id: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export default function CaptureStudio({
  recipes,
  onRecipeAnalyzed,
  onOpenRecipe,
}: CaptureStudioProps) {
  const [mode, setMode] = useState<CaptureMode>('upload');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Paste-YouTube-URL mode state
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const youtubeVideoId = extractYouTubeVideoId(youtubeUrl);

  // Live recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedDurationSec, setRecordedDurationSec] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const secondsRef = useRef(0);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);

  // Heirloom metadata
  const [cookName, setCookName] = useState('');
  const [dishHint, setDishHint] = useState('');
  const [languageHint, setLanguageHint] = useState('');

  // Analysis state
  const [analyzing, setAnalyzing] = useState(false);
  const [stage, setStage] = useState(0);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const setVideo = useCallback((file: File | null, url: string | null) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = url;
    setVideoFile(file);
    setPreviewUrl(url);
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopStream();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, [stopStream]);

  const handleFile = useCallback(
    (file: File) => {
      setVideo(file, URL.createObjectURL(file));
    },
    [setVideo],
  );

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragActive(false);
      const file = e.dataTransfer.files?.[0];
      if (file && (/^video\//.test(file.type) || /\.(mp4|mov|webm)$/i.test(file.name))) {
        handleFile(file);
      }
    },
    [handleFile],
  );

  const startRecording = useCallback(async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: true,
      });
      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play().catch(() => undefined);
      }
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'video/webm',
        });
        const file = new File([blob], `live-recording-${Date.now()}.webm`, {
          type: blob.type,
        });
        setRecordedDurationSec(secondsRef.current);
        setVideo(file, URL.createObjectURL(blob));
      };
      recorder.start();
      secondsRef.current = 0;
      setRecordSeconds(0);
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        secondsRef.current += 1;
        setRecordSeconds(secondsRef.current);
      }, 1000);
    } catch {
      setCameraError(
        'Camera or microphone access was denied. Allow permissions in your browser, or upload a phone video instead.',
      );
    }
  }, [setVideo]);

  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
    stopStream();
  }, [stopStream]);

  const retake = useCallback(() => {
    setVideo(null, null);
    setRecordSeconds(0);
  }, [setVideo]);

  const handleCalibrate = useCallback(async () => {
    if (!videoFile || analyzing) return;
    setAnalyzing(true);
    setAnalysisError(null);
    setStage(0);
    const stageTimer = window.setInterval(() => {
      setStage((s) => Math.min(s + 1, PIPELINE_STAGES.length - 1));
    }, 2400);
    const form = new FormData();
    form.append('video', videoFile);
    if (cookName.trim()) form.append('cookName', cookName.trim());
    if (dishHint.trim()) form.append('dishHint', dishHint.trim());
    if (languageHint.trim()) form.append('languageHint', languageHint.trim());
    try {
      const recipe = await analyzeVideo(form);
      window.clearInterval(stageTimer);
      onRecipeAnalyzed(recipe);
    } catch (err) {
      window.clearInterval(stageTimer);
      setAnalyzing(false);
      setAnalysisError(
        err instanceof Error
          ? err.message
          : 'Calibration failed. Please try again with a shorter video.',
      );
    }
  }, [videoFile, analyzing, cookName, dishHint, languageHint, onRecipeAnalyzed]);

  const handleCalibrateYouTube = useCallback(async () => {
    if (!youtubeVideoId || analyzing) return;
    setAnalyzing(true);
    setAnalysisError(null);
    setStage(0);
    const stageTimer = window.setInterval(() => {
      setStage((s) => Math.min(s + 1, PIPELINE_STAGES.length - 1));
    }, 2400);
    try {
      const recipe = await analyzeYouTube({
        youtubeUrl: youtubeUrl.trim(),
        ...(cookName.trim() ? { cookName: cookName.trim() } : {}),
        ...(dishHint.trim() ? { dishHint: dishHint.trim() } : {}),
        ...(languageHint.trim() ? { languageHint: languageHint.trim() } : {}),
      });
      window.clearInterval(stageTimer);
      onRecipeAnalyzed(recipe);
    } catch (err) {
      window.clearInterval(stageTimer);
      setAnalyzing(false);
      setAnalysisError(
        err instanceof Error
          ? err.message
          : 'Calibration failed. Try another YouTube link — longer clips calibrate best.',
      );
    }
  }, [
    youtubeVideoId,
    youtubeUrl,
    analyzing,
    cookName,
    dishHint,
    languageHint,
    onRecipeAnalyzed,
  ]);

  const canCalibrate =
    mode === 'youtube' ? Boolean(youtubeVideoId) : Boolean(videoFile);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      {/* Editorial hero */}
      <section className="py-10 text-center sm:py-14">
        <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-terracotta">
         估 · Heirloom Kitchen Archive
        </p>
        <h1 className="font-display mx-auto mt-4 max-w-3xl text-4xl font-semibold leading-tight text-ink sm:text-5xl">
          Preserve how they actually cook —{' '}
          <span className="italic text-terracotta">before the feel is
          forgotten.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-ink-soft sm:text-base">
          Record or upload a short kitchen video. Gemini 4 watches the hands,
          listens to the dialect, and turns “agak-agak one scoop” into a
          calibrated heirloom recipe card.
        </p>
      </section>

      <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        {/* ---------------- Capture & Calibrate Studio ---------------- */}
        <section className="rounded-2xl border border-linen bg-card p-6 shadow-sm sm:p-8">
          <h2 className="font-display text-xl font-semibold text-ink">
            Capture &amp; Calibrate Studio
          </h2>

          {/* Mode toggle */}
          <div className="mt-4 inline-flex rounded-full border border-linen bg-parchment p-1">
            {(
              [
                { id: 'upload', label: 'Upload Phone Video', icon: Upload },
                { id: 'record', label: 'Record Live Camera', icon: Camera },
                { id: 'youtube', label: 'Paste YouTube URL', icon: Youtube },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm transition-colors ${
                  mode === id
                    ? 'bg-ink text-parchment shadow-sm'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                <Icon size={15} aria-hidden />
                {label}
              </button>
            ))}
          </div>

          <div className="mt-6">
            {mode === 'youtube' ? (
              /* -------- Paste YouTube URL mode -------- */
              <div className="space-y-4">
                <label className="block">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-soft">
                    YouTube Link
                  </span>
                  <input
                    type="url"
                    inputMode="url"
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=... or youtube.com/shorts/..."
                    className="mt-1 w-full rounded-lg border border-linen bg-parchment/50 px-3 py-2.5 text-sm text-ink placeholder:text-ink-soft/50 focus:border-jade/50 focus:outline-none"
                  />
                </label>

                {youtubeVideoId ? (
                  <figure className="overflow-hidden rounded-xl border border-linen bg-ink">
                    <img
                      src={`https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`}
                      alt="Thumbnail of the pasted YouTube clip"
                      className="aspect-video w-full object-cover"
                    />
                    <figcaption className="flex items-center justify-between gap-2 bg-card px-3 py-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-soft">
                        <Play size={12} className="text-terracotta" aria-hidden />
                        video id {youtubeVideoId}
                      </span>
                      <button
                        type="button"
                        onClick={() => setYoutubeUrl('')}
                        className="inline-flex items-center gap-1.5 rounded-full border border-linen px-3 py-1 text-[11px] text-ink-soft transition-colors hover:border-terracotta/40 hover:text-terracotta"
                      >
                        <RotateCcw size={12} aria-hidden />
                        Clear
                      </button>
                    </figcaption>
                  </figure>
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-linen bg-parchment/60 px-6 py-12 text-center">
                    <Youtube size={32} className="text-terracotta" aria-hidden />
                    <p className="font-display mt-4 text-lg text-ink">
                      Paste a clip they already filmed
                    </p>
                    <p className="mt-1 max-w-md text-sm text-ink-soft">
                      Works with{' '}
                      <span className="font-mono text-xs">watch?v=</span>,{' '}
                      <span className="font-mono text-xs">youtu.be/</span> and{' '}
                      <span className="font-mono text-xs">/shorts/</span> links —
                      Gemini 4 reads the YouTube stream directly, no download.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setYoutubeUrl(SAMPLE_YOUTUBE_CLIP.youtubeUrl);
                      setCookName(SAMPLE_YOUTUBE_CLIP.cookName);
                      setDishHint(SAMPLE_YOUTUBE_CLIP.dishHint);
                      setLanguageHint(SAMPLE_YOUTUBE_CLIP.languageHint);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-turmeric/40 bg-turmeric/8 px-3.5 py-1.5 text-xs text-turmeric transition-colors hover:bg-turmeric/15"
                  >
                    <Sparkles size={13} aria-hidden />
                    Load Sample SG Cooking Clip
                  </button>
                  {youtubeUrl.trim().length > 0 && !youtubeVideoId && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-soft">
                      <Link2 size={12} aria-hidden />
                      Waiting for a valid YouTube link…
                    </span>
                  )}
                </div>
              </div>
            ) : mode === 'upload' ? (
              /* -------- Upload dropzone -------- */
              previewUrl && videoFile ? (
                <div>
                  <video
                    src={previewUrl}
                    controls
                    className="aspect-video w-full rounded-xl border border-linen bg-ink object-contain"
                  />
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-xs text-ink-soft">
                      {videoFile.name} · {formatBytes(videoFile.size)}
                    </p>
                    <button
                      type="button"
                      onClick={() => setVideo(null, null)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-linen px-3 py-1 text-xs text-ink-soft hover:border-terracotta/40 hover:text-terracotta"
                    >
                      <RotateCcw size={13} aria-hidden />
                      Choose another video
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={onDrop}
                  className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
                    dragActive
                      ? 'border-terracotta bg-terracotta/5'
                      : 'border-linen bg-parchment/60'
                  }`}
                >
                  <Film size={32} className="text-terracotta" aria-hidden />
                  <p className="font-display mt-4 text-lg text-ink">
                    Drag in a kitchen video
                  </p>
                  <p className="mt-1 text-sm text-ink-soft">
                    .mp4, .mov or .webm — 15s to 2 min of them cooking &amp;
                    talking is perfect.
                  </p>
                  <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-full bg-ink px-5 py-2 text-sm text-parchment transition-colors hover:bg-ink/85">
                    <Upload size={15} aria-hidden />
                    Browse files
                    <input
                      type="file"
                      accept=".mp4,.mov,.webm,video/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFile(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              )
            ) : (
              /* -------- Live record mode -------- */
              <div className="space-y-4">
                {previewUrl && videoFile ? (
                  <div>
                    <video
                      src={previewUrl}
                      controls
                      className="aspect-video w-full rounded-xl border border-linen bg-ink object-contain"
                    />
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <p className="font-mono text-xs text-ink-soft">
                        Recording · {formatTimestamp(recordedDurationSec)}
                      </p>
                      <button
                        type="button"
                        onClick={retake}
                        className="inline-flex items-center gap-1.5 rounded-full border border-linen px-3 py-1 text-xs text-ink-soft hover:border-terracotta/40 hover:text-terracotta"
                      >
                        <RotateCcw size={13} aria-hidden />
                        Retake
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="relative overflow-hidden rounded-xl border border-linen bg-ink">
                      <video
                        ref={liveVideoRef}
                        muted
                        playsInline
                        autoPlay
                        className="aspect-video w-full object-cover"
                      />
                      {!recording && (
                        <div className="absolute inset-0 flex items-center justify-center bg-ink/40">
                          <p className="text-sm text-parchment/80">
                            {cameraError
                              ? 'Camera unavailable'
                              : 'Live camera preview'}
                          </p>
                        </div>
                      )}
                      {recording && (
                        <div className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full bg-ink/70 px-3 py-1">
                          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-terracotta" />
                          <span className="font-mono text-sm text-parchment">
                            {formatTimestamp(recordSeconds)}
                          </span>
                        </div>
                      )}
                    </div>
                    {cameraError && (
                      <p className="flex items-start gap-2 rounded-lg border border-turmeric/40 bg-turmeric/10 px-3 py-2 text-sm text-turmeric">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                        {cameraError}
                      </p>
                    )}
                    <div className="flex justify-center">
                      {recording ? (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="inline-flex items-center gap-2 rounded-full bg-terracotta px-6 py-2.5 text-sm font-medium text-[#FFFDF9] transition-colors hover:bg-terracotta/90"
                        >
                          <span className="h-3 w-3 rounded-sm bg-[#FFFDF9]" />
                          Stop Recording
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void startRecording()}
                          className="inline-flex items-center gap-2 rounded-full border border-linen bg-parchment px-6 py-2.5 text-sm text-ink transition-colors hover:border-terracotta/40"
                        >
                          <Camera size={16} aria-hidden />
                          Start Recording
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Heirloom metadata */}
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {(
              [
                {
                  label: "Cook's Name",
                  placeholder: 'Ah Ma / Grandma',
                  value: cookName,
                  set: setCookName,
                },
                {
                  label: 'Dish Hint',
                  placeholder: 'Chai Poh Omelette',
                  value: dishHint,
                  set: setDishHint,
                },
                {
                  label: 'Spoken Languages',
                  placeholder: 'Teochew, Mandarin, Singlish',
                  value: languageHint,
                  set: setLanguageHint,
                },
              ] as const
            ).map((field) => (
              <label key={field.label} className="block">
                <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-soft">
                  {field.label}
                </span>
                <input
                  type="text"
                  value={field.value}
                  onChange={(e) => field.set(e.target.value)}
                  placeholder={field.placeholder}
                  className="mt-1 w-full rounded-lg border border-linen bg-parchment/50 px-3 py-2 text-sm text-ink placeholder:text-ink-soft/50 focus:border-jade/50 focus:outline-none"
                />
              </label>
            ))}
          </div>

          {/* CTA */}
          <button
            type="button"
            disabled={!canCalibrate || analyzing}
            onClick={() =>
              mode === 'youtube'
                ? void handleCalibrateYouTube()
                : void handleCalibrate()
            }
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-terracotta px-6 py-3.5 text-base font-medium text-[#FFFDF9] shadow-sm transition-all hover:bg-terracotta/90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {analyzing ? (
              <Loader2 size={18} className="animate-spin" aria-hidden />
            ) : (
              <Sparkles size={18} aria-hidden />
            )}
            Calibrate with Gemini 4
          </button>

          {/* Pipeline progress panel */}
          {analyzing && (
            <div className="mt-6 rounded-xl border border-jade/25 bg-jade/5 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-jade">
                Multimodal Calibration Pipeline
              </p>
              <ol className="mt-4 space-y-3">
                {PIPELINE_STAGES.map((label, i) => {
                  const done = i < stage;
                  const active = i === stage;
                  return (
                    <li key={label} className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] transition-colors ${
                          done
                            ? 'border-jade bg-jade text-[#FFFDF9]'
                            : active
                              ? 'border-jade text-jade'
                              : 'border-linen text-ink-soft/50'
                        }`}
                      >
                        {done ? '✓' : i + 1}
                      </span>
                      <span
                        className={`text-sm transition-colors ${
                          active
                            ? 'font-medium text-ink'
                            : done
                              ? 'text-jade'
                              : 'text-ink-soft/60'
                        }`}
                      >
                        {label}
                        {active && (
                          <span className="ml-2 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-jade/30 border-t-jade align-middle" />
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {/* Error banner */}
          {analysisError && (
            <div
              role="alert"
              className="mt-6 rounded-xl border border-terracotta/35 bg-terracotta/8 p-4"
            >
              <p className="flex items-start gap-2 text-sm font-medium text-terracotta">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                {analysisError}
              </p>
              <p className="mt-2 text-sm text-ink-soft">
                No GEMINI_API_KEY yet? No problem — explore the built-in
                heirloom samples in the archive on the right!
              </p>
            </div>
          )}
        </section>

        {/* ---------------- Heirloom Recipe Archive ---------------- */}
        <aside>
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-xl font-semibold text-ink">
              Heirloom Recipe Archive
            </h2>
            <span className="font-mono text-xs text-ink-soft">
              {recipes.length} recipes
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            1-click instant demos — click any card to open its living recipe.
          </p>

          <div className="mt-5 space-y-4">
            {recipes.length === 0 && (
              <p className="rounded-xl border border-dashed border-linen bg-parchment/60 p-6 text-center text-sm text-ink-soft">
                Loading the family archive…
              </p>
            )}
            {recipes.map((recipe) => (
              <button
                key={recipe.id}
                type="button"
                onClick={() => onOpenRecipe(recipe.id)}
                className="group block w-full rounded-xl border border-linen bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-terracotta/40 hover:shadow-md"
              >
                <div className="flex gap-4">
                  {recipe.steps[0]?.keyframeUrl ? (
                    <img
                      src={recipe.steps[0].keyframeUrl}
                      alt=""
                      className="h-20 w-28 shrink-0 rounded-lg border border-linen object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-28 shrink-0 items-center justify-center rounded-lg border border-linen bg-parchment">
                      <Film size={22} className="text-ink-soft/40" aria-hidden />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="font-display truncate text-base font-semibold text-ink group-hover:text-terracotta">
                      {recipe.title}
                    </h3>
                    <p className="truncate text-xs text-ink-soft">
                      {recipe.cookName} · {recipe.heritageTag}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {recipe.detectedLanguages.slice(0, 3).map((lang) => (
                        <span
                          key={lang}
                          className="rounded-full border border-jade/25 bg-jade/8 px-2 py-0.5 text-[10px] text-jade"
                        >
                          {lang}
                        </span>
                      ))}
                      <span className="rounded-full border border-turmeric/40 bg-turmeric/10 px-2 py-0.5 font-mono text-[10px] text-turmeric">
                        {recipe.agakMomentsCalibrated} agak-agak calibrated
                      </span>
                      {recipe.isSample && (
                        <span className="rounded-full border border-linen bg-parchment px-2 py-0.5 text-[10px] uppercase tracking-wider text-ink-soft">
                          Sample
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}