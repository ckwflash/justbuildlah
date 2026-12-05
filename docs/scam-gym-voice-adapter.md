# Scam Gym voice adapter — verified provider protocol and integration contract

Ticket 04 foundation. Scope of this document: the server-side outbound voice
provider adapter (`server/src/voice-provider.ts`), the verified Gemini Live
protocol it speaks, and the contract the future backend WebSocket bridge /
browser worker must satisfy. **No live Gemini call has been made in this
ticket** — everything below is verified against the API/model list and official
docs; the fake provider is the only path exercised by tests.

## Verified model and protocol sources

Verified this session (5 Dec 2026) via the `gemini-api` CLI v0.6.0
(`~/.local/bin/gemini-api`), which queries the real API:

- `gemini-api models get models/gemini-4-live` → `supportedGenerationMethods`
  includes **`bidiGenerateContent`**. Also verified Live-capable:
  `models/gemini-3.8-live`, `models/gemini-3.1-flash-live-preview`.
- Text models `gemini-4-neon` / `gemini-4-carbon` are text-only; `genie-4` is
  video only. **Do not guess Live models from text model names.**
- Protocol from official docs (ai.google.dev **Live API**, WebSocket pages
  `/api/live` and `live/get-started-websocket`), cross-checked against the
  model list above:
  - Endpoint:
    `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=API_KEY`
    (ephemeral-token variant: `...BidiGenerateContentConstrained?access_token=...`).
  - First client message (before anything else):
    `{ setup: { model, generationConfig: { responseModalities: ["AUDIO"],
    speechConfig?: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } },
    inputAudioTranscription: {}, outputAudioTranscription: {},
    systemInstruction: { parts: [{ text }] } } }` — **only** the optional
    `speechConfig` (voice selection) nests inside `generationConfig`; the
    transcription toggles are `setup`-level siblings of
    `generationConfig`/`systemInstruction`.
  - Client messages are exactly one of `setup` | `clientContent` |
    `realtimeInput` | `toolResponse` (+ `contextUpdate` on 3.8+). The client
    **must wait for `setupComplete`** before other message types.
  - Inbound frames may be text or binary (Blob/ArrayBuffer/Uint8Array); the
    adapter decodes both, rejecting frames above `MAX_INBOUND_FRAME_BYTES`
    (1 MiB) and audio chunks above `MAX_DECODED_AUDIO_BYTES` (256 KiB) before
    they reach the event stream. Outgoing audio is dropped while the socket
    `bufferedAmount` exceeds `MAX_SEND_BUFFER_BYTES` (1 MiB) — never queued.
  - Input audio: `{ realtimeInput: { audio: { data: <base64 PCM>,
    mimeType: "audio/pcm;rate=16000" } } }` (16-bit little-endian mono).
  - Server messages: `setupComplete`,
    `serverContent { interrupted?, inputTranscription?, outputTranscription?,
    modelTurn: { parts: [{ text?, inlineData?: { data } }] }, turnComplete? }`,
    `goAway` (session expiring), `toolCall`, `sessionResumptionUpdate`.

## Why the adapter cannot mutate the game

The `setup` message declares **no tools**, and the adapter refuses any incoming
`toolCall` with an `error` event. The only mission content sent to the provider
is the authored `claims` text (caller script / allowed facts), supplied as an
inert string. There is no route from this connection to mission truth, the
engine, or any action execution — caller truth stays in the engine, server-side.

## Integration contract (backend WS bridge ↔ browser worker)

The browser never talks to Gemini. Audio flows: browser worker → backend WS
bridge → `VoiceCall.sendAudio(pcm)` → provider; and back via `VoiceProviderEvent`s.

- **Up-link (browser → server):** 16-bit mono PCM at 16 kHz
  (`BROWSER_SAMPLE_RATE_HZ`). Chunked; each chunk ≤ `MAX_AUDIO_CHUNK_BYTES`
  (64 KiB); the adapter rejects empty/oversized chunks with `VoiceProviderError`.
- **Down-link (server → browser):** provider returns base64 PCM in
  `{ type: 'audio' }` events at the provider's native rate
  (`PROVIDER_SAMPLE_RATE_HZ` = 24 kHz); the bridge resamples to 16 kHz for
  playback if needed.
- **Events** (single handler, exactly-once `ended`):
  - `audio` — base64 PCM chunk to play.
  - `caption { text, final, speaker, spanId }` — interim captions stream
    clipped to `MAX_CAPTION_CHARS` with `speaker: 'caller' | 'learner'` and a
    stable `spanId` per speaker turn. On each `turnComplete` (and at call
    finish) the adapter emits the EXACT accumulated transcript per speaker as
    `final: true` — never truncated; if a raw span exceeds
    `MAX_CAPTION_CHARS` the exact final evidence is **dropped** (an explicit
    placeholder caption is emitted) rather than faked or clipped. Model text
    parts may be absent in audio modality, so finals come from the
    transcription streams, not from `modelTurn.text` alone. No transcript
    storage at this ticket.
  - `interrupted` — playback should stop (barge-in).
  - `ended { reason }` — terminal, exactly once:
    `closed_by_caller` | `provider_closed` | `error`.
  - `error { message }` — non-terminal unless followed by `ended`; a provider
    error closes **only this call**. Caller truth and mission state live
    entirely in the engine and are unaffected.
- **Mute:** `setMuted(true)` makes the adapter drop input audio (never queued).
  The bridge should also stop browser capture to save bandwidth.
- **Interrupt:** local barge-in signal only. The verified
  BidiGenerateContent protocol has **no client-side interrupt frame** —
  `clientContent` carries turns + `turnComplete`, never an `interrupt` flag —
  so `interrupt()` does not send any frame; it emits the `interrupted` event
  for local playback control. Server-driven barge-in arrives as
  `serverContent { interrupted: true }` and is forwarded as the same event.
  The adapter only ever forwards `interrupted === true` (strict check).
- **Close:** idempotent; late events and late input after close are suppressed
  by the lifecycle guard.
- **Setup gate:** audio sent before `setupComplete` is dropped (not buffered);
  the bridge may retry after receiving its own readiness signal. `ready`
  fires exactly once (duplicate `setupComplete` frames are ignored).
- **Claims bound:** the authored claims payload is bounded in UTF-8 bytes
  (`MAX_CLAIMS_BYTES` = 32 KiB) in both the fake and live adapters — a
  multi-byte script is rejected by byte length, not char count.
- **Call cap:** `maxCallMs` must be positive and finite (capped at
  `MAX_MAX_CALL_MS` = 30 min) and is enforced through an injectable `Clock`;
  the same validation applies to both the fake and the live adapter before any
  socket is constructed. On expiry the adapter emits `error` +
  `ended(error)` and closes the socket + cap timer.
- **Central fail-and-close:** every fatal provider path (WS error, unparseable
  frame, `goAway`, refused `toolCall`, cap expiry, failed open) goes through
  one path that emits a redacted `error` (credential query params like
  `?key=…` are stripped) and exactly one `ended(error)`, closing the socket
  and cap timer first so no competing `ended` can fire.

## Live smoke (Round 2 review, 5 Dec 2026 — PASSED)

One authorized live call (`models/gemini-4-live`, voice `Charon`, ≤30 s cap;
key resolved at runtime from the local config, never printed or committed):

- `ready` after ~1 s; scripted SoCLaaS `qwen3-tts` caller audio (16 kHz PCM)
  streamed as `realtimeInput`.
- Provider replied with 18 audio chunks (~196 KB base64 ≈ 3 s of 24 kHz PCM)
  and interim captions with correct `speaker` tags and `spanId`s.
- `turnComplete` flushed EXACT final transcripts:
  learner: `"Hello, this is your bank calling. Can you hear me okay?"` —
  caller: `"Yes, I can hear you clearly. What's this regarding?"`.
- Independent whisper-large-v3 oracle on the provider's reply audio returned
  the identical caller sentence — transcripts are faithful, not invented.
- Call ended exactly once (`ended closed_by_caller`) at ~19 s total.

## Authentication (no secrets in the repo)

- Preferred: server-side env `GEMINI_API_KEY`, read at `openCall` time only.
  If absent, construction raises `VoiceProviderError` naming the variable.
- Optional fallback documented but **not implemented here**: the `gemini-api`
  CLI's keychain→`~/.config/gemini-api/config.yaml` resolution exists on this
  machine; the adapter deliberately does **not** read that file to avoid
  coupling and accidental key exposure. Inject via env at process start
  (e.g. a supervisor sourcing a protected file), never printed or committed.
- The key is sent only in the WS query string to the provider endpoint,
  server-side. It never reaches the browser.

## Testing policy (zero quota)

- `tests/voice-provider.test.ts` uses only `FakeVoiceProvider` and a
  `FakeWebSocket` stub (for the Gemini protocol mapping). **No test opens a
  network connection or consumes Gemini quota.** `npm test` / `npx vitest run`
  must stay offline; keep it that way.
- The real `GeminiLiveVoiceProvider` is constructed in tests only with a fake
  key and stubbed socket. No live-call claim may ever be derived from these.
- Optional future fixtures: SoCLaaS `qwen3-tts` (24 kHz mono WAV,
  `/v1/audio/speech`) and `whisper-large-v3` (`/v1/audio/transcriptions` →
  `{ text }`) may pre-record fixtures, gated behind an explicit opt-in env var
  — never in the default test run. Reference `SOCLAAS_API_KEY` only; never
  commit secrets.

## Known gaps / blockers

- **Provider audio verified locally; deployed browser verification is separate.**
  The live smoke above received real Gemini audio and exact transcript spans.
  Browser playback and captions on Cloud Run require the ticket 04 deployment
  and its separate browser smoke; provider tests alone do not prove that path.
- Ephemeral-token auth (`BidiGenerateContentConstrained`) is documented in the
  code path choice but not implemented; the key-in-URL variant is implemented
  first because it is server-side only.
- The adapter and bridge pass 24 kHz output PCM through unchanged. The browser
  plays it using an AudioBuffer with a 24 kHz sample rate; microphone input is
  separately resampled to 16 kHz.
