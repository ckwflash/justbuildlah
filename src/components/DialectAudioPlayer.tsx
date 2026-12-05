/**
 * DialectAudioPlayer — "Best Use of Gemini Audio" centerpiece.
 *
 * Plays the ORIGINAL cook's voice for each recipe step (extracted clip, or a
 * live [startSec, endSec] segment of the attached video), and offers an
 * instant multilingual Gemini Audio readout (EN / 中文 / Melayu / Singlish)
 * with per-step language caching and a seamless browser-voice fallback.
 *
 * Rendered as a FLAT audio strip: it sits inside recipe/step containers, so it
 * adds no bordered card of its own (single elevation layer rule).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { Languages, Pause, Play, Radio, Square, Waves } from 'lucide-react';
import type { RecipeStep } from '../../shared/types';
import { formatTimestamp } from '../utils/videoMedia';

export interface DialectAudioPlayerProps {
  step: RecipeStep;
  videoUrl?: string;
  cookName: string;
  compact?: boolean;
}

type ReadoutLanguage = 'en' | 'zh' | 'ms' | 'singlish';

interface LanguageOption {
  id: ReadoutLanguage;
  label: string;
  /** BCP-47 tag used when selecting a Web Speech voice for fallback. */
  speechLang: string;
}

const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { id: 'en', label: 'EN', speechLang: 'en-SG' },
  { id: 'zh', label: '中文', speechLang: 'zh-CN' },
  { id: 'ms', label: 'Melayu', speechLang: 'ms-MY' },
  { id: 'singlish', label: 'Singlish', speechLang: 'en-SG' },
];

type TtsPhase = 'idle' | 'loading' | 'playing';

/** M:SS with a non-padded minute for the intimate `0:12 – 0:28` readout. */
function shortTime(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function DialectAudioPlayer(props: DialectAudioPlayerProps): JSX.Element {
  const { step, videoUrl, cookName, compact = false } = props;

  const clipAudioRef = useRef<HTMLAudioElement | null>(null);
  const segmentVideoRef = useRef<HTMLVideoElement | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  /** Blob-URL cache keyed by `${stepNumber}:${language}` so replays are instant. */
  const ttsCacheRef = useRef<Map<string, string>>(new Map());

  const [clipPlaying, setClipPlaying] = useState(false);
  const [clipTime, setClipTime] = useState(0);
  const [clipDuration, setClipDuration] = useState(0);

  const [segPlaying, setSegPlaying] = useState(false);
  const [segTime, setSegTime] = useState(step.startSec);

  const [language, setLanguage] = useState<ReadoutLanguage>('en');
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>('idle');
  const [browserFallback, setBrowserFallback] = useState(false);
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const hasClip = Boolean(step.voiceClipUrl);
  const hasVideoSegment = !hasClip && Boolean(videoUrl);

  /* ---------------------------- cleanup ---------------------------- */

  useEffect(() => {
    const cache = ttsCacheRef.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
      window.speechSynthesis?.cancel();
    };
  }, []);

  // Reset all transport state when the step changes.
  useEffect(() => {
    clipAudioRef.current?.pause();
    segmentVideoRef.current?.pause();
    ttsAudioRef.current?.pause();
    window.speechSynthesis?.cancel();
    setClipPlaying(false);
    setClipTime(0);
    setClipDuration(0);
    setSegPlaying(false);
    setSegTime(step.startSec);
    setTtsPhase('idle');
    setBrowserFallback(false);
    setTranslatedText(null);
    setTtsError(null);
  }, [step.stepNumber, step.startSec]);

  /* --------------------- original voice clip ----------------------- */

  const toggleClip = useCallback((): void => {
    const el = clipAudioRef.current;
    if (!el) return;
    if (clipPlaying) {
      el.pause();
      setClipPlaying(false);
    } else {
      void el.play().then(() => setClipPlaying(true)).catch(() => setClipPlaying(false));
    }
  }, [clipPlaying]);

  /* ------------------- video segment [start,end] -------------------- */

  useEffect(() => {
    const el = segmentVideoRef.current;
    if (!el || !hasVideoSegment) return;

    const onLoadedMetadata = (): void => {
      try {
        el.currentTime = step.startSec + 0.01;
      } catch {
        // seek before metadata ready — ignore
      }
    };
    const onTimeUpdate = (): void => {
      setSegTime(el.currentTime);
      if (el.currentTime >= step.endSec - 0.05) {
        el.pause();
        setSegPlaying(false);
      }
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('timeupdate', onTimeUpdate);
    return () => {
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('timeupdate', onTimeUpdate);
    };
  }, [hasVideoSegment, step.startSec, step.endSec, videoUrl]);

  const toggleSegment = useCallback((): void => {
    const el = segmentVideoRef.current;
    if (!el) return;
    if (segPlaying) {
      el.pause();
      setSegPlaying(false);
    } else {
      if (el.currentTime < step.startSec || el.currentTime >= step.endSec - 0.05) {
        el.currentTime = step.startSec + 0.01;
      }
      void el.play().then(() => setSegPlaying(true)).catch(() => setSegPlaying(false));
    }
  }, [segPlaying, step.startSec, step.endSec]);

  /* --------------- Gemini multilingual audio readout ---------------- */

  const speakWithBrowser = useCallback(
    (text: string, lang: ReadoutLanguage): void => {
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
      if (!synth) {
        setTtsError('Audio output is unavailable on this device.');
        setTtsPhase('idle');
        return;
      }
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const option = LANGUAGE_OPTIONS.find((l) => l.id === lang) ?? LANGUAGE_OPTIONS[0];
      utterance.lang = option.speechLang;
      const prefix = option.speechLang.split('-')[0];
      const voice = synth.getVoices().find((v) => v.lang.replace('_', '-').startsWith(prefix));
      if (voice) utterance.voice = voice;
      utterance.rate = 0.95;
      utterance.onend = () => setTtsPhase('idle');
      utterance.onerror = () => setTtsPhase('idle');
      setBrowserFallback(true);
      setTtsPhase('playing');
      synth.speak(utterance);
    },
    [],
  );

  const playCachedTts = useCallback(
    (blobUrl: string, text: string, lang: ReadoutLanguage): void => {
      window.speechSynthesis?.cancel();
      let el = ttsAudioRef.current;
      if (!el) {
        el = document.createElement('audio');
        ttsAudioRef.current = el;
      }
      el.onended = () => setTtsPhase('idle');
      el.onerror = () => {
        setTtsPhase('idle');
        speakWithBrowser(text, lang);
      };
      el.src = blobUrl;
      setBrowserFallback(false);
      setTtsPhase('playing');
      void el.play().catch(() => speakWithBrowser(text, lang));
    },
    [speakWithBrowser],
  );

  const handleReadout = useCallback(async (): Promise<void> => {
    // Toggle: stop whatever is currently speaking.
    if (ttsPhase === 'playing') {
      ttsAudioRef.current?.pause();
      if (ttsAudioRef.current) ttsAudioRef.current.currentTime = 0;
      window.speechSynthesis?.cancel();
      setTtsPhase('idle');
      setBrowserFallback(false);
      return;
    }

    const text =
      `${step.title}. ${step.calibratedInstruction} ` +
      `Listen and look for: ${step.sensoryCues.visual}. ${step.sensoryCues.audio}.`;
    const cacheKey = `${step.stepNumber}:${language}`;

    setTtsError(null);

    const cached = ttsCacheRef.current.get(cacheKey);
    if (cached) {
      playCachedTts(cached, text, language);
      return;
    }

    setTtsPhase('loading');
    setBrowserFallback(false);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language }),
      });

      const header = res.headers.get('X-Translated-Text');
      if (header) {
        try {
          setTranslatedText(decodeURIComponent(header));
        } catch {
          setTranslatedText(header);
        }
      }

      const contentType = res.headers.get('Content-Type') ?? '';
      if (res.status === 503 || contentType.includes('application/json')) {
        const payload = (await res.json().catch(() => ({}))) as { fallbackToBrowser?: boolean };
        if (res.status === 503 || payload.fallbackToBrowser === true) {
          speakWithBrowser(text, language);
          return;
        }
        throw new Error('TTS request failed');
      }
      if (!res.ok) throw new Error(`TTS request failed (${res.status})`);

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      ttsCacheRef.current.set(cacheKey, blobUrl);
      playCachedTts(blobUrl, text, language);
    } catch {
      // Network / server error → graceful Web Speech fallback.
      speakWithBrowser(text, language);
    }
  }, [ttsPhase, step, language, playCachedTts, speakWithBrowser]);

  /* ------------------------------ render ---------------------------- */

  // Flat strip: no card border, no inner bordered boxes. `compact` only
  // tightens the vertical rhythm for the tightest split-view columns.
  const pad = compact ? 'mt-3 pt-3' : 'mt-4 pt-4';
  const segSpan = Math.max(0.1, step.endSec - step.startSec);
  const segProgress = Math.min(100, Math.max(0, ((segTime - step.startSec) / segSpan) * 100));
  const clipProgress = clipDuration > 0 ? Math.min(100, (clipTime / clipDuration) * 100) : 0;

  return (
    <div className={`border-t border-linen ${pad} space-y-3`} data-testid="dialect-audio-player">
      {/* ---- Original voice clip / video segment ---- */}
      <div className="flex items-center gap-3">
        {hasClip ? (
          <>
            <audio
              ref={clipAudioRef}
              src={step.voiceClipUrl}
              preload="metadata"
              onTimeUpdate={(e) => setClipTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setClipDuration(e.currentTarget.duration || 0)}
              onEnded={() => setClipPlaying(false)}
              onPlay={() => setClipPlaying(true)}
              onPause={() => setClipPlaying(false)}
            />
            <button
              type="button"
              onClick={toggleClip}
              aria-label={clipPlaying ? 'Pause original voice clip' : 'Play original voice clip'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#245646] text-[#FFFFFF] transition hover:bg-[#1C4436]"
            >
              {clipPlaying ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 truncate text-xs font-semibold text-[#1F1915]">
                  <Waves size={14} className="shrink-0 text-[#245646]" />
                  {cookName}&rsquo;s original voice
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums text-[#534942]">
                  {shortTime(step.startSec)} &ndash; {shortTime(step.endSec)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[#DCE2DA]">
                <div
                  className="h-full rounded-full bg-[#245646] transition-[width] duration-150"
                  style={{ width: `${clipProgress}%` }}
                />
              </div>
            </div>
          </>
        ) : hasVideoSegment ? (
          <>
            {/* Hidden video source — we only need its audio track for the segment. */}
            <video
              ref={segmentVideoRef}
              src={videoUrl}
              preload="auto"
              playsInline
              className="hidden"
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={toggleSegment}
              aria-label={segPlaying ? 'Pause step voice' : 'Play step voice from video'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#245646] text-[#FFFFFF] transition hover:bg-[#1C4436]"
            >
              {segPlaying ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 truncate text-xs font-semibold text-[#1F1915]">
                  <Waves size={14} className="shrink-0 text-[#245646]" />
                  Voice from {cookName}&rsquo;s video
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums text-[#534942]">
                  {shortTime(segTime)} / {shortTime(step.endSec)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[#DCE2DA]">
                <div
                  className="h-full rounded-full bg-[#245646] transition-[width] duration-150"
                  style={{ width: `${segProgress}%` }}
                />
              </div>
            </div>
          </>
        ) : (
          // Quiet flat band instead of a bordered archival-voice box.
          <div className="flex w-full items-start gap-2.5 rounded-lg bg-[#EDF1EC] px-3 py-2">
            <Radio size={15} className="mt-0.5 shrink-0 text-[#854F0B]" />
            <p className="min-w-0 max-w-[68ch] text-pretty text-xs leading-snug text-[#534942]">
              <span className="font-semibold text-[#854F0B]">Archival voice note.</span>{' '}
              The original voice clip attaches when you upload a video. Try the
              multilingual readout below.
            </p>
          </div>
        )}
      </div>

      {/* ---- Gemini multilingual audio readout ---- */}
      <div className="border-t border-linen pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-[#534942]">
            <Languages size={13} className="text-[#245646]" aria-hidden />
            Gemini readout
          </span>
          <div
            className="flex flex-wrap gap-1 rounded-full bg-[#EDF1EC] p-1"
            role="radiogroup"
            aria-label="Readout language"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={language === opt.id}
                onClick={() => setLanguage(opt.id)}
                className={`min-h-[32px] rounded-full px-2.5 text-xs font-semibold transition ${
                  language === opt.id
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
            onClick={() => void handleReadout()}
            disabled={ttsPhase === 'loading'}
            className={`ml-auto flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition disabled:opacity-60 ${
              ttsPhase === 'playing'
                ? 'bg-[#A83E1D] text-[#FFFFFF] hover:bg-[#8F3417]'
                : 'bg-[#245646] text-[#FFFFFF] hover:bg-[#1C4436]'
            }`}
          >
            {ttsPhase === 'loading' ? (
              <Radio size={13} className="animate-pulse" />
            ) : ttsPhase === 'playing' ? (
              <Square size={12} />
            ) : (
              <Play size={13} />
            )}
            {ttsPhase === 'loading'
              ? 'Synthesizing…'
              : ttsPhase === 'playing'
                ? 'Stop'
                : `Hear in ${LANGUAGE_OPTIONS.find((l) => l.id === language)?.label ?? 'EN'}`}
          </button>
        </div>

        {browserFallback && ttsPhase === 'playing' && (
          <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#FBF4E6] px-2.5 py-1 text-xs font-semibold text-[#854F0B]">
            <Radio size={12} />
            Browser Voice Fallback
          </span>
        )}
        {translatedText && (
          <p className="mt-2 max-w-[68ch] rounded-lg bg-[#F8FAF7] px-3 py-2 font-display text-xs italic leading-relaxed text-pretty text-[#534942]">
            &ldquo;{translatedText}&rdquo;
          </p>
        )}
        {ttsError && (
          <p className="max-w-[68ch] text-pretty text-xs font-medium text-[#9A3516]">{ttsError}</p>
        )}
        <p className="max-w-[68ch] text-pretty text-xs text-[#534942]">
          Calibrated narration for step {step.stepNumber} ({formatTimestamp(step.durationSec)}{' '}
          calibrated step), narrated by Gemini Audio in{' '}
          {LANGUAGE_OPTIONS.find((l) => l.id === language)?.label}.
        </p>
      </div>
    </div>
  );
}