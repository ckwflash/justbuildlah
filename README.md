# 🍜 Agak-Agak — Family Recipe Preserver

> *"Agak-agak one scoop lah — the spoon already full, aunty!"*

**Agak-Agak** turns a 15-second to 2-minute phone video of a parent or grandparent cooking into a **calibrated, illustrated, shareable heirloom recipe card** — with the original cook's voice preserved in their own dialect, plus multilingual audio narration in English, Mandarin, Malay, or warm Singlish uncle/auntie style.

Built for **JustBuildLah** with **Gemini 4 Video + Audio + TTS**. 🇸🇬

---

## The Problem

Singapore's hawker centres and kopitiams are vanishing, and with them, a generation of **intangible culinary heritage**. Auntie's char kway teow, Ah Ma's lor bak, Uncle's kopi — the techniques live only in memory, in "agak-agak" (guesswork) gestures that were never written down. When the recipe leaves with the generation, the knowledge leaves with it.

Recording a video isn't enough: raw footage of "a little bit of this,agak-agak that" is useless to anyone who wasn't in the kitchen. The quantities are hidden. The cues are implicit. The voice — the soul of the dish — gets lost.

**Agak-Agak fixes that.** Point Gemini 4 at the video, and it *watches and listens at the same time* to produce a recipe you can actually cook.

## What Makes It Different

### 🎥 Multimodal Calibration Engine
Gemini 4 watches hand motions, utensils, pour duration, pan state, and oil shimmer **while** listening to dialect/Singlish narration and sizzle audio — then reconciles the two into calibrated, measurable steps.

### ⚖️ Spoken-vs-Visual Cross-Check with Mismatch Alerts
Every step captures three layers of evidence:
- **`originalPhrase`** — *"agak-agak one scoop"* (verbatim dialect)
- **`visualEvidence`** — *"porcelain Chinese soup spoon filled to rim, poured twice from 0:14–0:18"*
- **`audioEvidence`** — *"loud rapid crackle as garlic hits hot oil"*

When speech contradicts what's on screen — aunty says "a little bit" while pouring ~3 tablespoons — Agak-Agak flags a **mismatch alert** and shows you the calibrated truth side-by-side.

### 🎞️ Keyframe + Voice-Clip Preservation
- Crisp JPEG **keyframes** extracted at each step (`ffmpeg` server-side, browser Canvas fallback locally)
- **Individual voice clips** per step (`startSec`–`endSec`) with verbatim dialect transcript, phonetic romanization, and English translation — so the original cook's voice is preserved forever

### 🧑‍🍳 Cook-Along Mode
Full-screen, hands-free cooking mode with auto-calibrated countdown timers, step voice clips, sensory cues (*"wait for the oil shimmer"*), and multilingual Gemini Audio narration reading each step aloud.

### 🗣️ Multilingual Dialect Narration
Any step — or the full recipe story — can be narrated by **Gemini Audio TTS** (`responseModalities: ['AUDIO']`) in English, Mandarin, Malay, or authentic Singlish, with automatic PCM→WAV framing and Web Speech fallback.

### 💌 Shareable Living Heirloom Card
Every recipe gets a shareable **`/r/:id` living heirloom card** — editorial layout, "What Grandma Said vs. Calibrated" split toggle, dialect glossary, interactive measurement scaler — plus a beautiful **print view** for the fridge door.

## Architecture

```
Phone video ──▶ Express API (/api/recipes/analyze)
                    │
                    ▼
        Gemini 4 (Files API + strict responseSchema)
        watch + listen → calibrated steps, evidence,
        mismatch alerts, dialect transcripts
                    │
        ┌───────────┴────────────┐
        ▼                        ▼
  ffmpeg keyframes          Gemini TTS narration
  + voice clip slicing      (/api/tts → WAV)
        │
        ▼
  JSON store (data/recipes/) ──▶ React 19 + Vite + Tailwind v4 frontend
                                   /            Capture Studio + Gallery
                                   /r/:id       Living heirloom card
```

- **`server/`** — Express API: analyze, list/get/patch recipes, TTS, grounded "Ask Ah Ma" Q&A. Serves `dist/` in production (Cloud Run `PORT`, default 8080).
- **`server/services/gemini.ts`** — `@google/genai` upload + structured extraction with model auto-fallback (`GEMINI_MODEL` → `gemini-4-hydrogen` → `gemini-4-neon` → `gemini-2.5-flash`).
- **`src/`** — React 19 + Vite + Tailwind CSS v4: Capture Studio (upload / live webcam recorder / 1-click samples), RecipeCard, Cook-Along modal, dialect audio players.
- **`scripts/eval-calibration.ts`** — automated evaluation harness.

### Evaluation Harness

```bash
npm run eval
```

Verifies schema validity, timestamp monotonicity, evidence grounding, and live Gemini calibration against sample kitchen videos.

## Local Quickstart

Requires **Node 22+** and a Google AI Studio API key.

```bash
npm install

# .env
echo "GEMINI_API_KEY=your_key_here" > .env
# optional:
# GEMINI_MODEL=gemini-4-hydrogen
# GEMINI_TTS_MODEL=gemini-2.5-flash-preview-tts

npm run dev
```

Then open http://localhost:5173 — drop in a cooking video (or record one live in the browser), or click a built-in Singaporean sample recipe for an instant demo.

> 💡 `ffmpeg` is optional locally: keyframes and voice clips are captured client-side via HTML5 video + Canvas when the binary isn't present.

## One-Command Cloud Run Deployment

```bash
./scripts/deploy-cloudrun.sh
```

The script validates `gcloud` auth and your active project (with exact fix commands if anything is missing), loads `GEMINI_API_KEY` / `GEMINI_MODEL` / `GEMINI_TTS_MODEL` from `.env` (never printed), builds the multi-stage `Dockerfile` (Node 22 + `ffmpeg`), and deploys to:

| Setting | Default | Override |
|---|---|---|
| Service | `agak-agak` | `SERVICE_NAME=...` |
| Region | `asia-southeast1` | `REGION=...` |
| Resources | 2 GiB RAM, 2 CPU, 300s timeout, max 3 instances | edit script |

When done it prints the live Cloud Run URL and runs a health check against `/api/health`.

## License

MIT © JustBuildLah contributors — see [LICENSE](LICENSE).