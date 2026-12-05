# HDB Checker — Live Mode Spec

**Owner decision, 5 December 2026 at 14:26 SGT: STOP HDB work and focus on Scam Gym. Live mode is documented future work, not part of the HDB submission.** The serving submission is batch revision `hdb-checker-00002-drj`; the Phase 1 implementation/review lane was stopped without deployment. Any implementation estimates, approval checkpoints and same-day shipping plans below are historical and superseded by this decision.

Draft for decision · 5 December 2026 · extends [HDB-CHECKER-SPEC.md](../HDB-CHECKER-SPEC.md) (branch `haojun-mah/butterflyfish`)
Live deployment: https://hdb-checker-455239538411.asia-southeast1.run.app (commit `f893673`, `hdb-app/`)

**Owner ask:** walk through a flat with the phone; the app streams video, inspects frames in real time, and speaks issues out loud as they are found.

**Build freeze: 15:30 today.** Phase 1 below is scoped to ship before then by reusing the deployed adapters (~80% reuse). Everything else is post-hackathon.

---

## 1. Gap analysis: batch pipeline vs live mode

### What exists today (deployed, working)

| Capability | Where | Reusable for live? |
|---|---|---|
| Upload-batch analysis: `POST /api/analysis` (multipart, 25 MiB / 60 s caps) | `hdb-app/src/server.ts` | No — single bounded request, wrong shape |
| ffprobe validation + ffmpeg frame extraction at 2 fps (`SAMPLE_FPS=2`, `MAX_FRAMES=120`) | `hdb-app/src/analysis.ts:146,224` (`probeVideo`, `extractFrames`) | No (server-side, needs a whole file) — Phase 1 samples on the client instead |
| Decision-1 classification adapter: `DECISION_MODEL = "gemini-decision-1"`, per-image evaluate, typed answers, usage metadata | `hdb-classifier/src/live-adapter.ts`, seam `hdb-classifier/src/adapter.ts` | **Yes, directly** — this is the core reuse |
| Question set + probability routing (`noul` bands ≥0.80 candidate / 0.35–0.80 closer-look; quality gate) | `hdb-classifier/src/{questions,routing}.ts` | **Yes, directly** |
| Evidence description model (`DEFAULT_DESCRIPTION_MODEL = "gemini-4-neon"`) | `hdb-app/src/descriptions.ts` | Optional later; skip in Phase 1 (candidates speak from category templates) |
| Process-local evidence store (`frameStore`, `/api/frame/:frameId`) | `hdb-app/src/server.ts` | Partially — same pattern for live-session state |
| Review UI, IndexedDB store, report export | `hdb-app/web/` | Untouched; live session can hand off into it post-hackathon |

### What must change for live mode

| New piece | Why it doesn't exist today |
|---|---|
| **Client capture loop** — `getUserMedia` + `<video>` + `canvas.drawImage` → JPEG blob, sampled at 1 fps on the phone | Today capture is a file pick; no camera path exists |
| **Chunk/frame ingest endpoint** — `POST /api/live/frame` (one JPEG per call, session ID + client timestamp) | Today's only ingest is a whole-file multipart |
| **Live session state machine** — `idle → capturing → analysing → (quota_paused) → closed`; per-session frame counter, findings list, dedup/cooldown memory | Today's state is one analysis run, start-to-finish |
| **Findings event stream** — `GET /api/live/events/:sessionId` (SSE; text/event-stream works on Cloud Run with `X-Accel-Buffering: no` and heartbeats) | Today's response is a single JSON body |
| **Voice announcer** — turns a routed finding into a short spoken callout | Entirely new (§3) |
| **Dedup/cooldown** — suppress re-announcing the same category within ~8 s / same category+approximate location within ~20 s | Batch mode groups after the fact; live must decide per-frame |

Not needed for Phase 1: WebSocket video relay, server-side extraction of streamed chunks, session persistence across refresh, MediaRecorder chunk upload. (MediaRecorder chunks would still need server-side ffmpeg to decode — that is Phase 2+; per-frame JPEG needs nothing new.)

---

## 2. Model / quota strategy

### Measured baseline (owner clip, live Cloud Run run, 5 Dec — `hdb-app/VERIFICATION.md`)

- 21.6 s clip → 43 Decision-1 calls (2 fps) → **91,031 input tokens** ≈ **2,117 tokens/call** (image + question set), 10.8 s server processing.
- Extrapolated to live at **1 fps**: ≈ 2.1k tokens/s of footage → **~128k tokens per 1-minute walkthrough, ~640k tokens per 5-minute walkthrough**.
- Live cadence must therefore be **1 fps sampled (every 2nd frame of the 2 fps habit), strictly sequential, 1 in-flight call** — not the batch's 4-way concurrency.

### Model choice

**Phase 1: `gemini-decision-1` per-frame, exactly as deployed.** One model, one adapter, zero new prompt/routing work. Its calibrated bands and quality gate are the product's accuracy story; swapping models breaks every documented threshold.

**Phase 2 (optional triage tier): `gemini-3.5-flash` (or `gemini-3.8-flash` — both confirmed present in the account's 50-model list) as a cheap pre-screen on smaller client-side JPEGs (≤512 px), with `gemini-decision-1` confirmation on hits.** Only adopt this if Decision-1 quota or latency becomes the bottleneck; it introduces a second threshold surface that must be evaluated before it can make claims.

Deliberately rejected: `gemini-4-live` / Live API native-video streaming — verified Live-capable (`docs/scam-gym-voice-adapter.md`) but it bypasses the Decision-1 question contract entirely; no probability routing, no recorded-response adapter. Post-hackathon evaluation topic only.

### Staying in free tier

- Hard session bounds (server-enforced): **max 240 frames/session** (≈4 min at 1 fps, ≈508k tokens), max 60 s without a frame before the session auto-closes.
- Sequential calls, one concurrent; if call latency > 2 s, skip frames rather than queue (drop-oldest).
- **Quota exhaustion handling:** on 429/RESOURCE_EXHAUSTED → SSE event `quota_paused`, voice announces "Checking paused to save quota — keep walking, I'll resume"; automatic resume with exponential backoff (15 s → 30 s → 60 s); after 3 failures the session degrades to 0.2 fps (1 frame/5 s); after 5 the session closes into `partial` state with an honest unassessed-range summary (same "partial ≠ defect-free" rule as the batch spec).
- Never average failures into negatives; a failed frame is an unassessed sample, exactly as in the batch contract.

---

## 3. Voice mode design

### Options

| Option | Latency | New deps | Risk today |
|---|---|---|---|
| **A. Browser `speechSynthesis`** | instant, on-device | zero | voice quality varies by phone; iOS needs a user-gesture unlock (start button already exists) |
| **B. Server TTS via SoCLaaS** — `POST https://soclaas-api.comp.nus.edu.sg/v1/audio/speech`, model `qwen3-tts`, voices `aiden, dylan, eric, ono_anna, ryan, serena, sohee, uncle_fu, vivian`; returns 24 kHz mono WAV (`docs/soclaas-voice-findings.md`) | ~1–2 s + transfer | server route + `<audio>` playback; WAV fine on all target browsers | internal NUS endpoint, no SLA; adds a network hop per callout |
| **C. Gemini TTS** (`gemini-3.8-flash-tts`) or Live native audio | ~1–2 s | new SDK path | burns the same quota as inspection; wrong budget slot |

### Recommendation

**A (SpeechSynthesis) for the 15:30 freeze; B (SoCLaaS `qwen3-tts`) as the documented fallback if A proves unintelligible on the demo phone; C post-hackathon.**

Fallback ordering: `speechSynthesis` → if `speechSynthesis` unavailable or the owner mutes quality complaints, server `/api/tts` proxy → SoCLaaS `qwen3-tts` (voice `serena`) → silent captions-only (callout text still shown on screen as a toast — speech is an enhancement, never load-bearing).

### Callout format (both engines)

Short, templated, severity-first — generated **before** any TTS, from the routing decision, never from a generative model:

> "{Category}. {Location hint}. {High / worth a closer look}."

e.g. "Possible chip. Lower wall, left of the door. Worth a closer look." High-band (≥0.80) findings say "Possible {category}"; middle-band say "Something to check — possible {category}." Minimum 4 s between announcements; new high-severity findings may interrupt a playing middle-severity one; queue at most 2 pending callouts, drop the rest to text-only. Keep every callout in the session log so the post-walkthrough review list matches what was said.

---

## 4. Phased plan

### Phase 1 — shippable by 15:30 today (effort ~2–3 h, risk LOW)

Brutally small; reuses the deployed Decision-1 adapter, question set, routing and Cloud Run service unchanged.

1. **Client sampler** (~45 min): `getUserMedia` → hidden `<video>` → 1 fps `setInterval` draw to canvas → JPEG (≤768 px long edge) → `POST /api/live/frame {sessionId, tsMs}`. Start/stop buttons. (~80 lines in `hdb-app/web/`.)
2. **Server live endpoint** (~45 min): `POST /api/live/frame` → existing `ClassificationAdapter.evaluateImage` → routing → append to in-memory session (same `frameStore` pattern). `POST /api/live/session` to open, cooldown/dedup map per session.
3. **SSE findings stream** (~30 min): `GET /api/live/events/:sessionId`; events: `finding`, `heartbeat` (every 15 s), `quota_paused`, `session_closed`.
4. **Voice announcer** (~30 min): on `finding`, template callout (§3) → `speechSynthesis.speak()`, with the 4 s cooldown and interrupt rules.
5. **Quota guard** (~15 min): 240-frame cap, 429 backoff per §2.

Out of Phase 1 on purpose: evidence images per live finding (re-add a capture-the-frame-at-hit as a stretch), dedup across walks, persistence, report integration.

### Phase 2 — post-hackathon (each item effort / risk)

| Item | Effort | Risk |
|---|---|---|
| Dedup + repeat-view grouping across a walk (same physical issue spoken once) | M | M — grouping was already flagged unsafe in batch spec |
| Flash triage tier + Decision-1 confirm (§2) | M | M — second threshold surface; needs evaluation before claims |
| MediaRecorder chunked upload + server-side ffmpeg incremental extraction | M | M — VFR timestamps, temp-file lifecycle |
| WebSocket video relay replacing per-frame POST | M | M — Cloud Run instance lifetime, reconnects |
| SoCLaaS / Gemini TTS server voice, voice selection | S | L |
| Hand off live findings into the existing review UI + report export | M | L |
| Evaluation pass: live-mode FP/min and missed-issue rate vs the batch gates in the spec's Testing Decisions | L | — required before any accuracy claim |

---

## 5. Spec delta — edit instructions for HDB-CHECKER-SPEC.md (branch `haojun-mah/butterflyfish`)

Written as edits, not performed. All section names refer to that document.

**E1 — Solution section:** after the sentence "A live voice assistant, guided room checklist and acoustic tile inspection are future extensions.", replace "A live voice assistant" onward with: "A guided room checklist and acoustic tile inspection remain future extensions. A **live mode** (walkthrough streaming with real-time inspection and spoken callouts) is specified in [docs/hdb-live-spec.md](hdb-live-spec.md) and phased behind the batch flow."

**E2 — Out of Scope section:** remove "Live video streaming, spoken walkthrough guidance, Gemini Live sessions" from the first bullet; it becomes "Gemini Live sessions (native streaming; the Decision-1 live mode in docs/hdb-live-spec.md does not use the Live API)". Add one bullet: "Live-mode session persistence across page reloads, multi-walk history and live-mode accuracy claims (Phase 1 ships without them)."

**E3 — Main journey:** add after journey step 7: "8. *Live mode (phased).* The owner taps **Start live check**, grants camera access, and walks the flat. The phone samples one frame per second, the server classifies each frame with the same Decision-1 question set, and the phone speaks a short callout for each candidate ('Possible chip. Lower wall. Worth a closer look.'). Spoken callouts are also shown as text. Ending the check shows a summary of spoken findings and unassessed time, and never a defect-free claim. Live findings enter the same review flow as batch findings before any export."

**E4 — Analysis and grounding (Implementation Decisions):** add a "Live analysis" subsection: "Live mode samples at 1 fps on the client and calls the same versioned question set through the same classification adapter, sequentially, one in-flight call. Session bounds: 240 frames, auto-close after 60 s of silence. A quota failure pauses with an announcement, degrades to 0.2 fps, then closes as partial — a failed frame is an unassessed sample, never a negative. Announcements are template-generated from the routing decision; no generative model may author speech, severity or location claims. Cooldown rules (≥4 s between callouts, suppress repeats per §3 of the live spec) govern speech, while every routed finding is still recorded to the session log."

**E5 — State and data contracts:** in the analysis-flow sentence, add a parallel live-session flow: "**idle → capturing → analysing → (quota_paused) → closed**, with terminal states `complete` and `partial`. A live session stores: session ID, start/end time, sampled frame count, per-frame routing outcomes, spoken-callout log, and unassessed ranges. Live findings carry `origin: "live"` until explicitly reviewed; only owner review moves them to kept."

**E6 — Testing Decisions → Deterministic application checks:** add bullets: "Exercise a live session against the recorded-response adapter: a candidate frame produces one SSE finding and one spoken callout; two same-category frames 3 s apart produce two log entries but one callout; quota exhaustion produces quota_paused then a partial close, never silence-as-negative."; and "Verify on the demo phone that SpeechSynthesis is unlocked by the start tap and that callout text is readable with sound off."

**E7 — Acceptance gates:** add: "The live MVP is demonstrable when a phone walkthrough on the deployed Cloud Run service produces at least one real Decision-1 call per sampled frame, at least one spoken callout on seeded damage footage, honest unassessed accounting on quota pause, and no spoken or displayed defect-free claim."

**E8 — Module map (companion HDB-CHECKER-TECH-PLAN.md, "Modules and interfaces"):** add three modules at the same seam level as the classification adapter:

- **Live session module** — interface: open/close a session, ingest one frame (ID + client timestamp), return current findings and coverage; owns the state machine, session bounds and cooldown/dedup memory. Invariant: it never mutates the batch analysis path and never converts failure into a negative.
- **Streaming adapter seam** — the existing `ClassificationAdapter` interface is reused as-is; the live path proves the seam by crossing it per-frame instead of per-batch. No new provider abstraction.
- **Voice announcer module** — interface: one routed finding in, at most one callout out (text always, speech best-effort). Owns templating, cooldown, interrupt and engine fallback (SpeechSynthesis → SoCLaaS `qwen3-tts` → captions). It has no authority over findings, review state or reports.

---

*Decision needed by ~14:00 to hit 15:30: approve Phase 1 scope as-is (no per-finding evidence images, SpeechSynthesis only).*
