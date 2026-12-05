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
