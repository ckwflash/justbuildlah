# Scam Gym implementation log

## Ticket 01 — scaffold and deployable skeleton

Implemented by a pi worker configured with `soclaas/x-test-1`, with one review fix round. The React/TypeScript client and Node server build into one container. npm and Vitest are recorded in README and dependencies are locked.

Acceptance review:

- Single-container client/server: local Docker build and HTTP app shell, JavaScript asset, and health endpoint pass; Cloud Run portion remains blocked.
- `npm test`: passes all six tests after a clean install without existing build output; build and typecheck pass.
- Live Cloud Run URL returning 200: blocked, no deployment URL exists. Available credentials fail with `invalid_grant: Account has been deleted`; a human must supply valid GCP authentication and an enabled project.

Loop improvement: the first HTTP tests depended on ignored build output and the first UI smoke test did not render the app. Future delegation briefs must require verification from a clean checkout, rendered UI assertions, and HTTP verification of referenced assets, with Docker/upload secret exclusions established before deployment. Separate local implementation evidence from live-provider evidence and never infer a live pass from a local one.

Next: restore valid GCP credentials, deploy and verify ticket 01; ticket 02 is the deterministic mission workspace. No code was pushed.

## Ticket 02 — deterministic mission workspace

All seven ticket criteria pass locally: full fictional briefing and persistent disclosure; four authored encounters with hidden truth; explicit server-owned field, document, payment and request actions; prerequisite and duplicate-debit validation; distinct safe/refusal/compliance flows; and bounded internal harm records. The public view exposes neutral receipts during play and reveals harms only at completion. Required work remains accessible through the portal after rejecting calls.

Evidence: worker reports 44 tests passing, including HTTP session isolation, real-engine rendered UI flows, pre-result payload visibility, and immutable completed results; build and typecheck pass. One acceptance-review fix round corrected hidden-answer identifiers, early correctness feedback, session reset, inaccessible first call, and late-result mutation. One provider 503 resolved on the single permitted xtest1 retry, so no fallback model was used.

Loop improvement: future briefs must require multi-session isolation, real initial-state UI flows, opaque identifiers, neutral action acknowledgments, and terminal-state immutability as explicit regression cases. Two initial plan-only turns also showed that implementation briefs need an explicit instruction to write files and finish with worker_done. Ticket 03 scheduler and results modules are being implemented concurrently in separate owned files; integration and commits remain serialized. Cloud Run authentication is still blocked.

## Ticket 03 — text mission loop milestone

Implemented queued ringing/answer/hang-up/missed calls, server-driven clock and caps, independent trusted callback facts, revisable classifications with optional reasons, action-time verification history, and four separate deterministic result views. `/healthz` returns 200. Final validation reported 263 offline tests passing, typecheck and build clean; six real Chromium text-flow tests also pass locally. The UI suite now has 14 deterministic tests after correcting polling races and inaccurate assumptions about when the next queued call rings.

Remaining acceptance limitation: paying the official fee can end a mission before all four scheduled calls have been offered. The four-encounter standard playthrough works, but early portal completion needs lifecycle hardening before claiming AC2 for every completed mission. This milestone is being deployed while voice work continues.

Loop improvement: keep one package-file owner; restoring package snapshots in another lane erased a concurrent dependency addition. Stop slow plan-only lanes before transferring file ownership, require a real edit first, and use faithful browser/audio contracts in tests. SoCLaaS service failures required guarded stops and approved fallback models; restored service enabled completion. GCP authentication is now available; live deployment verification follows this commit.

## Ticket 01 deployment verification

Deployed an archive of accepted commit `4c71af3` (excluding unfinished working-tree voice changes) to `https://scam-gym-455239538411.asia-southeast1.run.app`, revision `scam-gym-00001-4gs`, project `justbuildlah26sin-6694`, region `asia-southeast1`. App shell, JavaScript asset, and `/api/health` all return 200. Ticket 01's three acceptance criteria are now satisfied. Exact public `/healthz` is intercepted with a Google-branded 404, matching the known Cloud Run reserved-path conflict; its local server test passes. Do not infer a broken app from that frontend response.

Live browser verification: `BASE_URL=https://scam-gym-455239538411.asia-southeast1.run.app npx playwright test` passed all six Chromium tests in 28 seconds: 360px disclosure/overflow, keyboard start, legitimate call and independent callback through scam rejection and completed four-view debrief, reject-all with independent work, partial End exercise, and terminal debrief stability after late polls. This is deployed text-flow evidence; browser voice rehearsal remains pending.

## Ticket 04 — first live voice encounter

The first registration-desk encounter now uses an explicit-permission browser AudioWorklet, bounded backend WebSocket bridge, and Gemini Live native audio/transcription. The caller starts with an authored opening direction after provider readiness. The browser shows captions and supports mute, interruption and synchronous hang-up/End cleanup. Credentials remain server-side; missing credentials preserve text play with a neutral voice error. Server-side session validation supplies authored claims and never accepts scripts or game actions from the browser/provider.

Validation: 312 offline tests pass, typecheck and build pass. Local real-browser voice verification passes all three tests: permission denial opens no socket; ending during pending permission stops late tracks; the authorized real Gemini call sends microphone audio, receives audio, schedules positive-duration playback buffers, and renders actual captions. Provider, bridge, controller, panel and HTTP/WS integration have dedicated regression coverage. Deployed browser voice verification follows this commit.

Loop improvement: faithful Web Audio tests caught a fake playback implementation; real browser assertions must require received audio, actual playback scheduling and nonempty captions rather than merely reaching "active". Use edit-first, bounded briefs when a worker repeatedly plans, and transfer file ownership only after a confirmed guarded stop. Bridge review added fatal schema guards, per-mission cleanup, exact final transcript retention and synchronous-provider-event handling.

Pending later scope: all four voice encounters, retry/recovery hardening, early-completion encounter coverage, integrated coaching/variation, and final rehearsal/submission. Live credentials use `GEMINI_API_KEY` bound from Secret Manager `scam-gym-gemini-api-key:1`; no key is stored in this repository. The live path uses Gemini only; SoCLaaS is a test-fixture source.

### Live voice verification

Commit `f263d3a` deployed as `scam-gym-00002-8qv` with the Secret Manager binding confirmed. All three real Chromium voice tests pass against Cloud Run in 18.5 seconds: denied permission opens no voice socket; ending during pending permission stops late tracks; real microphone PCM reaches Gemini, native audio returns and is scheduled for playback, captions render, and hang-up leaves zero live capture tracks with no audio scheduled after synchronous teardown. The test records its playback baseline at the hang-up event, rather than before an asynchronous click while audio is still legitimately streaming.

## Ticket 05 — all callers, lifecycle, and owner-requested cast

All four encounters now use canonical authored claims through the same voice interface. Provider failure preserves mission work and requeues the same caller with a fresh call ID; stale callbacks cannot end a different caller. Standard completion waits until all four callers have been offered and the live queue is finished, while End exercise and the mission cap remain immediate and preserve truthful checklist outcomes. This closes the early-completion AC2 gap noted at ticket 03.

Voice caps use the session's injected absolute clock when compared with the scheduler's absolute deadline. The epoch-based regression catches the incorrect comparison with relative elapsed time. Idle voice work is bounded independently of browser polling. Worker validation reports the combined suite passing (363 tests), build passing, and ordinary browser checks passing; unfinished coaching files are excluded from this deployment.

Owner changes: four distinct Gemini native voices per mission, with assignments rotated from a server-owned random mission ID across replays; and four static goofy portraits plus a neutral fallback. The portraits use equally friendly styling with props-only differentiation, no answer cues, and neutral filenames. They are 384px WebP files, 13–28 KB each, generated with `gemini-nano-banana-2.1` through the explicitly authorized CLI fallback. Ring decoration respects reduced motion; names, captions, focus controls and test IDs remain accessible.

Loop improvement: review real epoch timestamps as well as zero-based fake clocks, verify distinct native voice configs with actual provider output, and inspect portraits together for classification cues. The next deployment carries both owner changes with ticket 05, preserving the already verified audible revision until ready.

Ticket 05 is deployed as revision `scam-gym-00003-njm`, serving `ff9659d`. `LIVE_VOICE=1 BASE_URL=https://scam-gym-455239538411.asia-southeast1.run.app npx playwright test` passes all nine tests in 32 seconds, including actual Gemini audio/visible captions and hang-up cleanup. The four native voice configurations were separately provider-smoke-tested. A two-caller live recording is being prepared as rehearsal evidence.

Release blocker: `gh repo view ckwflash/justbuildlah --json isPrivate,viewerPermission` reports `isPrivate: true`, `viewerPermission: WRITE`. The public-repository submission criterion requires an administrator; this was escalated to the coordinator. A licence file cannot resolve repository visibility.

## Ticket 06 — optional coaching, replay variation, accessibility

Mission scheduling now consumes seeded topological variation, keeping all four authored encounters and single-call scheduling. Voice assignments use the same server-owned replay seed. The terminal-only coaching route and explicit Get coaching panel use deterministic debrief facts plus retained final transcript spans. Quotes must exactly match retained evidence; missing transcripts, invalid generated quotes, provider errors or deadlines yield authored explanations without invented quotations. The optional Gemini text adapter does not judge correctness.

Review caught two important mapping errors: bridge call IDs such as `call-1` must not be filtered against authored IDs such as `call-a`, and unclassified calls must not become learner-selected Unsure classifications. Regression coverage now uses actual bridge ID shapes. Response bodies, transcript spans, cache count and retention are bounded. The route rejects non-terminal requests before any model work.

Validation at review: typecheck passes; the working tree has 419 passing tests with one failure isolated to the separate, uncommitted tutorial test's accidental second mount. The ticket 06 commit is verified independently of that lane. Responsive styles and reduced-motion caller portraits were already verified at 360px in the deployed ticket 05 build. Final combined browser checks follow the functional tutorial mount and design-branch merge.

Owner cancelled demo-video work at 15:05; partial local recording artifacts are not a remaining delivery requirement. Priority is the live game, Tutorial/Play functionality, optional ready visual merge, and the final green deployment before 15:30 freeze.
