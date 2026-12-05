# HDB Checker ticket progress

Final owner-directed stop: verified batch submission `hdb-checker-00002-drj` remains live (implementation through `2270ef7`, owner-run verification `4b37f79`, recorded suite51/51 and browser33/33); live Phase1 and05 A/B/C integration are stopped and preserved only in local stash `dfb9e669ed6cc5f1987a1f2c598ae6d8ad1cd34c`, HDB working files are clean, real-data accuracy evaluation and owner demo recording remain undone, and live mode is future work.

This log records acceptance and remaining gates. Passing synthetic tests is not a measured detection result.

Standing owner policy: push the current feature branch after every milestone commit; never push to `main`. Ticket 02 must expose `GET /healthz` returning HTTP 200 for judging checks. Ticket 06's recorded demo must open with an evidence-grounded HDB report generated live from a real recorded clip, while retaining the 13:30 SGT recording deadline.

| Ticket | State | Evidence and remaining work |
| --- | --- | --- |
| 01 | Accepted with feasibility limitations; implementation `5c0907e` | AC1/2/3/5 pass; five saved live Decision 1 image audits, 22 offline tests, typecheck/build. AC4 closed by owner/coordinator verification of end-to-end Developer API access using the owner key; event-credit coverage is a human-owned caveat, not a blocker. |
| 02 | Committed `499b3fe`, deployed; phone validation pending | https://hdb-checker-455239538411.asia-southeast1.run.app serves page200 and accepted `/api/health`200. Real Decision1 smoke, evidence integrity and pre-paid overlong rejection verified. External `/healthz` platform interception accepted by coordinator; actual demo-phone check remains needed. |
| 03 / 03b | Committed and deployed | 03: `3eab9da`, 16 targeted uncertainty checks. 03b: `55ca0fe`, 19 description checks; real description request timed out and templates remain the verified fallback. Recorded-flow combined suite51/51 passes. |
| 04 | Committed `2270ef7`, deployed and browser verified | 33 acceptance checks pass. Genuine owner-clip run shows43 hash-matching frame thumbnails, HTML/JSON export and refresh restoration; actual-phone print remains a device check. |
| 05 | Scaffolding committed separately; partial, not accepted | `hdb-eval/` has 14 passing offline tests, annotation seals, a pipeline interface and saved-prediction report scaffolding. No real clips, live A/B/C pipeline integration or measured comparison exists. Scoring defects listed below were corrected in a reviewed follow-up with 24 passing tests; synthetic tests do not establish detection accuracy. Changes are isolated from ticket 02's in-flight application files. |
| 06 | Blocked on preceding acceptance and human demo work | Do not treat harness examples as held-out results or enable category accuracy claims from them. Recording deadline is 13:30 SGT; submissions close 16:00 SGT. |

## Ticket 05 remaining gates

- Collect consented real clips and independently annotate physical issues before viewing predictions; meet the spec's development/holdout counts and category support floors.
- Integrate pipeline B with the shared ticket 02 `analyseVideo`; implement pipeline A as an actual whole-video Gemini baseline rather than assuming frame analysis supplies it; integrate pipeline C after uncertainty/description workflow support.
- Scoring review defects corrected with targeted regressions (24 tests pass): matching requires a human-audited physical issue key; final holdout scoring excludes development clips; duplicate outcomes count in false positives; candidate/uncertain queues score independently; time denominators use full source duration with clamped, unioned unassessed intervals.
- Verify corrected scoring with targeted cases, then freeze configuration and evaluate real sealed holdout clips. Keep raw AI and owner-corrected reports separate.
- Record actual numerators/denominators, intervals, failed/uncertain samples, latency, usage and known cost. Unknown cost stays unknown.

## Ticket 06 freeze/rehearsal constraints

Owner source clip received and genuinely analysed through the live website:
21.63 seconds, portrait, 43 calls, 2 assessable frames, zero findings, partial.
Saved response/screenshots are under `hdb-app/verification/owner-demo-2026-12-05/`.
Source hash/dimensions pass; follow-up evidence endpoints returned 404, so full
evidence/report verification awaits deployed 03/04. Use the owner's recording
for an honest limited-assessment opening; no positive accuracy instance is
established. Treat it as development material, never unseen holdout data.

Ticket 05 currently supplies **no measured detection numbers**. Freeze and rehearsal must state that classification is experimental until real clips, correct scoring and pipeline integration support a narrower measured claim. Deployment, actual-phone upload/playback/export, a labelled real-path backup recording and the timestamped demo recording remain separate checks; none is proved by offline harness tests.

## Delegation lessons carried forward

Ticket 01 review caught mislabeled negative imagery and a falsely checked billing criterion. Briefs now require visual inspection of negative inputs, public live-adapter regression coverage, and explicit partial criteria. Ticket 05 review shows that green synthetic tests also need adversarial same-time distinct-issue, duplicate and split-isolation cases before scoring can be trusted.
