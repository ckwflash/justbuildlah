# Agak-Agak — Family Recipe Preserver Architecture

## Product Goal
Turn a 15s–2min phone video of a parent or grandparent cooking and talking (Mandarin, Hokkien, Cantonese, Teochew, Malay, Singlish, or English) into a **calibrated, illustrated, shareable heirloom recipe card** with original voice clips and multilingual audio narration.

## Core Technical Differentiators (Gemini 4 Video + Audio)
1. **Multimodal Calibration Engine**: Gemini 4 watches hand motions, utensils, pour duration, pan state, and oil shimmer while listening to dialect/Singlish narration and sizzle audio.
2. **Spoken-vs-Visual Cross-Check**: Explicitly extracts `originalPhrase` ("agak-agak one scoop") AND `visualEvidence` ("porcelain Chinese soup spoon filled to rim, poured twice from 0:14–0:18") AND `audioEvidence` ("loud rapid crackle as garlic hits hot oil") and flags `mismatchAlert` when speech contradicts the visual action (e.g., says "a little bit" while pouring ~3 tbsp).
3. **Dual Keyframe & Voice-Clip Extraction**:
   - **Server-side (`ffmpeg` when present in Cloud Run container)**: extracts crisp JPEG keyframes at each step's `keyframeSec` and individual MP3/WAV voice clips (`startSec`–`endSec`) saved per recipe so shared `/r/:id` cards work everywhere.
   - **Client-side fallback (`HTML5 <video>` + `<canvas>`)**: when running locally without `ffmpeg`, the browser automatically captures keyframes from the video URL and plays exact `[startSec, endSec]` segments from the attached video/audio track!
4. **Best Use of Gemini Audio**:
   - Preserves original cook's voice clips per step with verbatim dialect transcript + phonetic romanization + English translation.
   - **Multilingual Audio Readout (`/api/tts`)**: Uses Gemini Audio TTS (`responseModalities: ['AUDIO']`) to narrate any step or full recipe story in English, Mandarin, Malay, or warm Singlish uncle/auntie style (with automatic PCM→WAV header wrapping and Web Speech fallback).

## Directory Structure
- `shared/types.ts` — Shared TypeScript interfaces between frontend and backend
- `server/`
  - `index.ts` — Express server serving `/api/*`, `/uploads/*`, `/samples/*`, and Vite `dist/` in production (Cloud Run `PORT` env var, default `8080`)
  - `routes/recipes.ts` — REST endpoints:
    - `GET /api/health` — status, configured Gemini model, API key presence, ffmpeg availability
    - `GET /api/recipes` — list saved + built-in sample recipes
    - `GET /api/recipes/:id` — get single recipe by ID (for shareable `/r/:id` URLs)
    - `POST /api/recipes/analyze` — multipart video upload (`video`, optional `cookName`, `dishHint`, `languageHint`) → Gemini 4 structured extraction + optional ffmpeg keyframe/voice slicing → persists and returns `RecipeCard`
    - `PATCH /api/recipes/:id` — save user calibration overrides / heirloom notes
    - `POST /api/tts` — Gemini Audio TTS readout (`{ text, language, voiceName }`) returning `audio/wav`
    - `POST /api/recipes/:id/ask` — "Ask Ah Ma / Kitchen Helper" grounded Q&A about the recipe & video
  - `services/gemini.ts` — `@google/genai` Files API upload, file ACTIVE polling, Gemini 4 `generateContent` with strict `responseSchema`, model auto-fallback (`GEMINI_MODEL` env -> `gemini-4-hydrogen` -> `gemini-4-neon` -> `gemini-2.5-flash`)
  - `services/tts.ts` — Gemini TTS with PCM-to-WAV framing
  - `services/media.ts` — `ffmpeg` helper (gracefully degrades if `ffmpeg` binary is missing)
  - `services/storage.ts` — JSON file store under `data/recipes/` + built-in sample recipes seeded automatically
  - `data/sampleRecipes.ts` — Rich authentic Singaporean heirloom sample recipes for 1-click live demo
- `src/` — Vite + React 19 + TypeScript + Tailwind CSS v4 frontend
  - `App.tsx` — Routes: `/` (Capture Studio + Gallery), `/r/:id` (Living Shareable Recipe Card)
  - `components/Header.tsx` — Editorial masthead + print/share actions
  - `components/CaptureStudio.tsx` — Drag-and-drop video upload, live browser webcam/mobile recorder (`MediaRecorder`), 1-click sample demos, animated multimodal analysis progress
  - `components/RecipeCard.tsx` — Heirloom recipe layout, "What Grandma Said vs. Calibrated" split toggle, visual/audio evidence badges, mismatch callouts, interactive measurement scaler & calibration editor, dialect glossary, print stylesheet
  - `components/CookAlongModal.tsx` — Full-screen hands-free Cook-Along mode with auto-calibrated countdown timers, step voice clips, sensory cues, and multilingual Gemini Audio narration
  - `components/DialectAudioPlayer.tsx` — Waveform-styled voice clip player for original `[startSec, endSec]` clips & Gemini TTS audio
  - `utils/videoMedia.ts` — Browser Canvas keyframe capture + HTML5 video segment playback helper
- `scripts/`
  - `eval-calibration.ts` — Automated evaluation harness verifying schema validity, timestamp monotonicity, evidence grounding, and live Gemini calibration
  - `deploy-cloudrun.sh` — One-command Cloud Run build & deploy script
- `Dockerfile` — Multi-stage Node 22 + `ffmpeg` container for Google Cloud Run (`PORT=8080`)
