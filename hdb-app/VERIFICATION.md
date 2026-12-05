# hdb-app — Ticket 02 verification: uploaded video → playable timestamped evidence

## Current integrated deployment

Revision `hdb-checker-00002-drj`, built from committed `2270ef7`, is live at
https://hdb-checker-455239538411.asia-southeast1.run.app . `/api/health` returns200.
Recorded-flow suite passes51/51; ticket04 browser acceptance passes33/33.
The owner's original recording was genuinely reanalysed on this revision:
43 real calls, zero findings, partial quality assessment. All43 embedded source
images match their hashes, appear in the review, survive refresh and export in
HTML/JSON with clear assessable/unassessed labels. The earlier evidence404 gap
is resolved for the integrated embedded-image flow. See
`verification/owner-integrated-2026-12-05/README.md` and
`owner-draft-report.html` in that directory for the actual report artifact.

Historical ticket02-only results below remain as the original audit record;
their missing-owner-clip and evidence-delivery gaps are superseded above.

## Owner phone recording: actual live browser check, 5 December 2026

The owner clip is now available and was uploaded through the deployed site in
desktop Chromium. See [the full owner-run record](verification/owner-demo-2026-12-05/README.md)
and its saved actual response/browser assertions/screenshots. HTTP 200, partial,
43 real Decision 1 calls, 91,031 input tokens, 10.8 seconds server processing,
2/43 assessable frames, 164 unassessed category answers, **zero findings**. Source
hash and 720×1280 portrait dimensions match. This closes the missing owner-source
clip check, but is not an actual-phone browser/export test or an accuracy result.

**Owner-run gap:** three follow-up source evidence endpoints returned 404 because
ticket 02 stores evidence in process memory. Evidence hash/header validation did
not pass for this run. Ticket 03 embedded evidence must be deployed and rechecked.
Ticket 04 report/export is also not yet deployed, so the requested real report
opening and full ticket 06 acceptance remain pending. No findings are fabricated.

App: isolated TS Node server + browser frontend under `hdb-app/` (own package.json).
It consumes the shared classifier (`../hdb-classifier/src`) through the
`ClassificationAdapter` seam — `evaluateImage` → `runClassification` → `routeImage` —
with no modification to that directory.

## What the slice does

Browser selects an MP4/WebM clip (client pre-checks ≤60 s, ≤25 MiB) → POST
`/api/analysis` (**busboy streaming multipart**: file bytes piped to disk in
bounded chunks, never fully buffered; 25 MiB cap enforced on the file stream with
early abort; bounded part/field counts and field sizes) → ffprobe validation
(container, duration, rotation display matrix) → ffmpeg frame extraction at 2 fps
from **actual presentation timestamps** (`select` + `showinfo` PTS parsing;
`prev_selected_t` gaps; `-autorotate 0` plus explicit `transpose` derived from the
probe; scale uses a `min(iw/ih, 1920)` clamp with
`force_original_aspect_ratio=decrease`, so it is a pure shrink cap — small sources
are never upscaled) → per-frame + per-category classification through the shared
analysis seam with a stable `AnalysisResult` (schema `hdb-analysis-v1`) → browser
renders quality and category assessment, findings per category and frame, coverage,
limitations and an empty-result explanation; clicking a finding row seeks the player
to the finding's **true source timestamp**. All ffmpeg/ffprobe invocations use
argument arrays (no shell), finite timeouts and output caps; temp dirs are removed
on every exit path.

## Commands and results

All commands run in `hdb-app/` on this machine (node v24.23.0, ffmpeg/ffprobe 6.1.1).

| Check | Command | Result |
|---|---|---|
| Server typecheck | `npx tsc --noEmit` | PASS |
| Web typecheck | `npx tsc --noEmit -p tsconfig.web.json` | PASS |
| Full build (server + browser bundle) | `npm run build` (`tsc` + postbuild flatten + `vite build`) | PASS — `dist/src/*.js`, `dist/public/` |
| Unit + integration tests | `npm test` | **16/16 pass** (9 analysis, 7 server incl. `/healthz`) |
| Orientation pixel check | `npm run verify:orientation` | **PASS for 90° and −90°** — explicit-transpose extraction compared against ffmpeg's own autorotate ground truth per pixel (mean abs RGB diff 3.40 at 64×64, lanczos resampling noise) |
| Docker image build | `docker build -t hdb-app-ticket02 .` | PASS (node:24-slim + ffmpeg; classifier sources staged to the path the compiled imports resolve to) |
| Container serving | `/api/health`, `/healthz`, `/`, overlong upload | PASS — health 200 on both endpoints, static bundle 200, 61 s clip rejected **413 `too_long`** inside the container |
| Browser automated check | `npm run browser-check` (server on :8199, playwright-core + preinstalled Chromium) | **11/11 pass** |

`/healthz` alias and its HTTP test were added by the orchestrator's direct patch
(owner requirement); preserved and included in the suite above.

## Deterministic fixture evidence (real ffmpeg/ffprobe)

Fixtures generated by `npm run fixtures` (`scripts/make-fixtures.ts`) and verified
with ffprobe against actual files:

- `fixtures/videos/rotated-90.mp4` and `rotated-neg90.mp4` — real Display Matrix
  side data (`rotation: 90` / `-90`, coded 640×480). Both verified **at the pixel
  level** against ffmpeg's default autorotate reference
  (`scripts/verify-orientation.ts`): same orientation, mean abs RGB diff 3.40 —
  so the transpose mapping is correct for both signs, not just dimensionally.
  Extracted frames stay at the native rotated size 480×640 (no upscaling).
- `fixtures/videos/vfr-variable.mp4` — variable-frame-rate clip (irregular still
  durations 1.2/0.7/2.1/0.5/1.6/0.9/1.3/0.6 s). The timestamp test compares every
  returned PTS against the file's actual frame list from `ffprobe -show_frames`:
  every sample timestamp matches a real frame PTS (±1 ms rounding). Monotonicity
  and ~500 ms schedule spacing are also asserted.
- `fixtures/videos/overlong-61s.mp4` — real 61 s clip (cheap solid colour).
  Rejected with code `too_long` at module level AND over HTTP (413), with **zero
  model calls** (counting adapters); rejection message cites the 60 s limit.
- Determinism: two consecutive analyses of the same fixture produce identical
  source sha256 and identical per-frame sha256 values (asserted in tests).
- Pre-paid validation: `analyseVideo` on a >60 s or undecodable input performs
  **zero model calls**; upload rejects happen before any ffprobe/ffmpeg/model work.
- sha256 IDs: `metadata.sourceSha256` is the sha256 of the uploaded file bytes
  (streaming hash); each frame's ID embeds the first 12 hex chars of the extracted
  JPEG's sha256; `/api/frame/:frameId` echoes `x-frame-sha256` and
  `x-frame-timestamp-ms` headers (exact match asserted).
- Two independent categories on one frame: the test adapter routes
  `visible_crack` p=0.9 (candidate) and `visible_chip` p=0.6 (needs_closer_look);
  tests assert each frame carries both findings as separate rows with correct
  routes/p-values, and that sub-threshold categories produce none.

## Bounds enforced

- Upload: busboy streaming parse (pinned `busboy@1.6.0`); 25 MiB cap on the file
  stream with early abort (413 `too_large`), MP4/WebM only (415), ≤16 fields /
  ≤10 parts / 4 KiB per field (400 `too_many_parts`), duration ≤60 s verified by
  ffprobe with **no slack** (>60.0 s rejected; 413 `too_long`), undecodable files
  415 `undecodable` — all before any model processing.
- Model: ≤120 calls (`MAX_MODEL_CALLS`), ≤4 simultaneous (`MAX_CONCURRENT_MODEL_CALLS`),
  180 s wall-clock budget (`ANALYSIS_BUDGET_MS`), per-frame extraction timeout 20 s,
  per-frame bytes cap 4 MiB, ffprobe timeout 10 s.
- Cleanup: per-analysis temp dir (`os.tmpdir()/hdb-analysis-<id>`) removed in
  `finally` on success, failure and cancellation (asserted by a temp-dir test);
  upload temp dirs likewise in the server's `finally`.
- Processes: argument arrays only (`spawn` with `shell: false`), SIGKILL on timeout,
  stdout/stderr byte caps.
- Key handling: the default runtime adapter is `LiveDecisionAdapter`, which reads
  `GEMINI_API_KEY`/`GOOGLE_API_KEY` from the environment only. No key is ever read,
  printed or copied into the repo; no key was present during verification, and the
  adapter correctly returned failed-status answers that the pipeline records as
  **unassessed, never as negatives**.

## Cloud Run deployment and real-model verification

Deployed 5 December 2026 from pushed commit `499b3fe`, project `justbuildlah26sin-6694`, region `asia-southeast1`, revision `hdb-checker-00001-v2k`.

- Public URL: https://hdb-checker-455239538411.asia-southeast1.run.app
- Canonical URL: https://hdb-checker-73l5y3lskq-as.a.run.app
- Root page: HTTP 200. Judging health endpoint `/api/health`: HTTP 200 with status ok.
- Exact external `/healthz`: Google Frontend HTTP 404 before the container, despite the local route/test returning 200. Cloud Run reserves this path; coordinator explicitly accepted `/api/health` for judging. See https://issuetracker.google.com/issues/554732235 . This is an accepted platform limitation, not a claimed successful `/healthz` check.
- Live smoke: an explicitly derived 0.6-second MP4 of the public clean-room fixture (not a real recorded HDB walkthrough) returned HTTP 200, complete, two real Decision 1 calls, 4218 input tokens, two assessable frames, no call errors, 3710 ms analysis time. This proves deployment/inference connectivity, not accuracy.
- Returned evidence endpoint: HTTP 200, image SHA256 equals returned manifest SHA256, timestamp response header equals source timestamp.
- Real generated 61-second clip: HTTP 413, too_long, zero model calls.
- Owner key injected through runtime environment from a temporary mode-0600 file outside the repository; file deleted after deploy. Credential was not placed in image, source or logs.
- Container dependency correction: `/hdb-classifier/node_modules` links to installed `/app/node_modules`, allowing the shared live adapter to import the SDK at runtime.
- Actual demo-phone clip is still unavailable; phone-specific codec, playback and recording verification remain human work.

## Browser automated check

Tooling available on this machine (playwright-core installed ad hoc, preinstalled
Chromium at `~/.cache/ms-playwright/chromium-1217`). `npm run browser-check`
(harness script `scripts/browser-check.ts`; requires the server running, then
drives the real UI) verifies 11 assertions:

page title, limits hint from `/api/limits`, client-side rejection of an
unsupported file type before upload, end-to-end fixture upload → result section,
coverage line with true fps, source sha256 rendered, player using the uploaded
object URL, per-frame quality rows, findings/empty-note presence, click-to-seek
landing the player on the clicked row's true timestamp, fixture within 25 MiB.

## Acceptance scorecard (honest)

| Acceptance item | Status | Evidence / gap |
|---|---|---|
| Browser video selection with client limits (≤60 s, ≤25 MiB, MP4/WebM) | MET | web/main.ts pre-checks; browser-check verifies the rejection path in a real Chromium |
| Bounded server upload (streaming, 25 MiB, part/field bounds) | MET | busboy 1.6.0 streaming parse; caps enforced on the file stream; too_large/too_many_parts tests |
| ffprobe validation before model work | MET | probe + duration/type checks precede extraction; zero model calls on rejection (tests) |
| ffmpeg extraction from actual PTS, rotation/aspect, ≤1920 edge | MET | showinfo PTS parsing; pixel-level orientation verification vs autorotate for 90°/−90°; min-clamp scale (no upscaling); VFR PTS ground-truth test |
| Source + frame SHA256 and stable IDs | MET | sourceSha256 + frameId embedding frame sha256; header echo asserted |
| Shared analysis module (evaluateImage → runClassification → routing) | MET | src/analysis.ts uses only the classifier seam; adapter injectable; no classifier edits |
| Separate findings per category and frame | MET | two-category test per frame; findingId `fd-<frame>-<category>` |
| Playable video + findings seek true timestamp | MET | browser-check click-to-seek assertion in real Chromium |
| Quality/category assessment + empty-result limits shown | MET | status/coverage/limitations/empty-note rendering verified in browser-check |
| No generative descriptions | MET | result text is fixed semantic strings from routing/coverage only |
| Reject malformed/oversized/overlong pre-model | MET | 415/413 tests incl. real 61 s fixture, zero model calls |
| Temp cleanup / no shell / output+time bounds / stream limits | MET | finally-cleanup test, spawn arg arrays, SIGKILL timeouts, byte caps |
| Model limits: ≤120 calls, ≤4 concurrent, finite timeout | MET | constants enforced in analyseVideo; call-count test |
| Stable exported `analyseVideo` + types for 03/03b/04/05 | MET | src/analysis.ts + src/types.ts (`hdb-analysis-v1`) |
| Deterministic tests with injectable adapter | MET | 16/16 via injected adapters; no key needed |
| Default runtime real classifier via env key only | MET | LiveDecisionAdapter env-only; no key in repo |
| Docker image serving own static+server, ffmpeg, health, PORT | MET | builds and runs; /api/health + /healthz + static + 413 verified in container |
| Cloud Run deployment | MET | Live URLs and revision above; page and accepted judging endpoint /api/health return200; external /healthz reserved-path limitation accepted by coordinator |
| Live Gemini call demonstration | MET for connectivity only | Deployed smoke completed two actual Decision1 calls; derived public-photo clip explicitly labelled, no real-flat accuracy claim |
| Real demo phone clip end-to-end | NOT DONE | clip absent on this machine — human validation required with an owner-provided recording |
| Uncompressed >25 MiB HTTP rejection at full 25 MiB scale | PARTIAL | cap logic tested at small scale and enforced on the stream; no 26 MiB fixture was generated (cheap to add if review wants it) |

## Files

- `src/types.ts` — stable contract: `ANALYSIS_SCHEMA_VERSION = "hdb-analysis-v1"`,
  limits constants, `AnalysisResult`, `AnalyseVideoInput`, `ExtractedFrame`,
  `Finding`, `FrameAssessment`, `UnassessedRecord`, plus re-exports of the
  classifier seam types. Consumed by tickets 03/03b/04/05.
- `src/analysis.ts` — deep module: `analyseVideo(input, adapter, options?)`,
  `probeVideo`, `extractFrames`, `sha256File`, `runProcess` (bounded child
  processes), `ProbeError`. Adapter injectable; `onFrameExtracted` hook for
  evidence staging.
- `src/server.ts` — busboy streaming multipart upload, `/healthz`, `/api/health`,
  `/api/limits`, `/api/frame/:frameId`, static serving; adapter injectable via
  `createServer({ adapter })` for tests.
- `src/adapter-factory.ts` — `buildDefaultAdapter()` (env-key live adapter),
  `RecordedResponseAdapter` re-export.
- `web/` — browser frontend (client pre-checks, findings table with true
  timestamps, quality table, coverage/limitations/empty-result notes).
- `test/` — 16 tests; `scripts/` — fixtures, orientation verification, browser
  check, postbuild.
- `Dockerfile` — node:24-slim + ffmpeg, serves static + server, `PORT` env,
  container healthcheck on `/api/health`.

Nothing outside `hdb-app/` was modified; nothing committed or pushed (per task
instructions; commit handled by the coordinator).
