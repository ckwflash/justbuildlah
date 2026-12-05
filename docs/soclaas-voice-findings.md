# SoCLaaS voice-tool findings for scam-gym voice testing (tickets 04–05)

Exploration only — no repo files modified. All smoke tests in /tmp.

## TL;DR

**YES — SoCLaaS provides both TTS and STT (Whisper), both work end-to-end today, and they are ideal as the deterministic voice-testing layer for scam-gym tickets 04–05.** Gemini Live (and Gemini `tts`/`transcribe` via `gemini-api`) should be reserved for the real demo / final-quality checks.

## What SoCLaaS exposes

SoCLaaS = OpenAI-compatible API at `https://soclaas-api.comp.nus.edu.sg/v1`, key in `~/.soclaas.env` (`SOCLAAS_API_KEY`; consumed by pi via `~/.pi/agent/models.json`). No `soclaas` CLI exists; no voice-related env vars, MCP servers (orca mcp list → none), or local whisper/tts binaries (only `/usr/bin/ffmpeg`).

Voice-relevant models from `GET /v1/models` (full list also includes LLMs, `bge-m3`, `qwen3-embedding`, `qwen3-reranker`):

| Model | Role | Endpoint |
|---|---|---|
| `qwen3-tts` | Text-to-speech | `POST /v1/audio/speech` |
| `whisper-large-v3` | Speech-to-text | `POST /v1/audio/transcriptions` |
| `qwen3-asr-diarize` | STT + speaker diarization | `POST /v1/audio/transcriptions` |

The pi agent models (`x-test-1..4`, qwen/gpt-oss/llama etc.) are **text(-and-image)-only** — a pi sub-agent gets no speech tools natively; the speech capability lives in the SoCLaaS HTTP API, callable from shell/pytest via curl.

## Exact working commands

Auth (bash): `source ~/.soclaas.env` then `Authorization: Bearer $SOCLAAS_API_KEY`.

### TTS (`qwen3-tts`)
```sh
curl -s https://soclaas-api.comp.nus.edu.sg/v1/audio/speech \
  -H "Authorization: Bearer $SOCLAAS_API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"qwen3-tts","input":"Hello, this is a test of the scam gym voice pipeline.","voice":"Serena"}' \
  -o /tmp/tts-test.wav
```
- Output: **24 kHz mono 16-bit PCM WAV** (184 KB for a 3.8 s line; request header says content arrives as RIFF WAV regardless of `response_format` — passing `response_format:"wav"` is unnecessary).
- **Voices (exact, validated by 400-error):** `aiden, dylan, eric, ono_anna, ryan, serena, sohee, uncle_fu, vivian`. OpenAI names like `Chelsie`/`alloy` are rejected.
- Bad voice → HTTP 400 `{"error":{"message":"Invalid voice 'chelsie'. Supported: aiden, dylan, ..."}}`.
- Tested a full scam-caller script (~10 s audio, 749 KB WAV) with `voice:"Eric"` — clean result.

### STT (`whisper-large-v3`)
```sh
curl -s https://soclaas-api.comp.nus.edu.sg/v1/audio/transcriptions \
  -H "Authorization: Bearer $SOCLAAS_API_KEY" \
  -F file=@/tmp/tts-test.wav -F model=whisper-large-v3 -F language=en
# → {"text":"Hello, this is a test of the ScamGym voice pipeline."}
```
- Plain mode returns `{"text": "..."}` (OpenAI Whisper API shape). `-F response_format=verbose_json` adds `language`, `duration` (3.84 s), `segments` (with timestamps). `-F response_format=text` should also work (whisper standard).
- Round-trip fidelity on the TTS output: **near-perfect** (returned "ScamGym" capitalized; we sent "scam gym").

### Diarizing STT (`qwen3-asr-diarize`)
```sh
... -F model=qwen3-asr-diarize -F response_format=diarized_json
```
- `response_format` must be one of `['diarized_json','json','text']` (verbose_json is rejected).
- Returns segments with `speaker` labels (`"speaker":"A"`) — useful if scam-gym later plays multi-turn caller audio.
- Slightly less accurate than whisper on our clip ("Scam Jim" vs "ScamGym").

## Full smoke-test round trip (both directions, done)

1. TTS: `qwen3-tts`, voice `Serena` → `/tmp/tts-test.wav` (3.8 s WAV).
2. STT: `whisper-large-v3` → transcript matched the input text.
3. Longer scam-line TTS (`Eric`) → `/tmp/tts-scam-line.wav` (10 s) → whisper transcript matched verbatim, including "Can you confirm your OTP code for me, please?"

Artifacts: `/tmp/tts-test.wav`, `/tmp/tts-scam-line.wav`, `/tmp/tts-script.txt`.

## Quotas / limits

- No quota, rate-limit, or usage headers surfaced on any response (200s or 400s). Could not determine pricing/quota from the API surface; it appears to be an internal university-hosted endpoint (soclaas-api.comp.nus.edu.sg), consistent with the free internal pool pi already uses for x-test models. Treat as effectively unmetered for test-scale usage, but no explicit guarantee was found.
- `gemini-api whoami` shows a separately-billed Gemini key in `~/.config/gemini-api/config.yaml` — **not touched** per task constraints.

## Side finding: gemini-api CLI also has voice tools (quota'd)

`~/.local/bin/gemini-api` (auth via config.yaml key, NOT the SoCLaaS key) offers:
- `gemini-api tts "text" --voice Puck --out out.wav` → default model `gemini-3.8-flash-tts`, 24 kHz WAV, voices incl. Kore/Puck/Zephyr, `--multi-speaker "Alice=Kore,Bob=Puck"`, `--style`, custom `voice_<id>` via `voices create`.
- `gemini-api transcribe -i audio.wav --format srt` → default `gemini-3.5-transcribe` (30 m cap), timestamps/speakers.
- `gemini-api voices list|create|get|delete` for designed voices.

These consume real Gemini API quota — use only if SoCLaaS TTS quality/voice variety proves insufficient for a specific scripted line, or for the live demo itself.

## Recommendation for scam-gym tickets 04–05 testing

1. **Use SoCLaaS `qwen3-tts` as the voice injector**: synthesize scripted caller audio (legit + scam lines from docs/specs/scam-gym.md) into WAV at test setup; 9 distinct voices is enough to give each scripted caller persona a fixed voice (deterministic per-test). `ffmpeg` is available locally for resampling/trimming if the backend expects a specific format (e.g. 16 kHz PCM for a WS stream).
2. **Use SoCLaaS `whisper-large-v3` as the voice oracle**: transcribe the agent/Gemini-side audio that comes back and assert on transcripts (`{"text": ...}`), with `verbose_json` when per-word timing matters. `qwen3-asr-diarize` is available if multi-speaker turns ever need labels.
3. **Reserve Gemini for the real demo only.** Cheap deterministic tests never need to hit Gemini Live; optionally one smoke assertion of SoCLaaS-TTS→backend→SoCLaaS-whisper round-trip per CI run costs zero Gemini quota.
4. Practical pattern for pytest: small helper module wrapping the two curl calls (or `httpx` posts) with `SOCLAAS_API_KEY` loaded from `~/.soclaas.env` in CI env, fixtures writing WAVs to `tmp_path`.

Caveat: verify audio-format requirements of the scam-gym backend WebSocket (sample rate/codec) before writing the fixtures; SoCLaaS output is 24 kHz mono WAV and `ffmpeg` can convert to anything.
