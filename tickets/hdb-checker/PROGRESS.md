# HDB Checker ticket progress

This log records acceptance and remaining gates. Passing synthetic tests is not a measured detection result.

Standing owner policy: push the current feature branch after every milestone commit; never push to `main`. Ticket 02 must expose `GET /healthz` returning HTTP 200 for judging checks. Ticket 06's recorded demo must open with an evidence-grounded HDB report generated live from a real recorded clip, while retaining the 13:30 SGT recording deadline.

| Ticket | State | Evidence and remaining work |
| --- | --- | --- |
| 01 | Accepted with feasibility limitations; implementation `5c0907e` | AC1/2/3/5 pass; five saved live Decision 1 image audits, 22 offline tests, typecheck/build. AC4 closed by owner/coordinator verification of end-to-end Developer API access using the owner key; event-credit coverage is a human-owned caveat, not a blocker. |
| 02 | Committed `499b3fe`, deployed; phone validation pending | https://hdb-checker-455239538411.asia-southeast1.run.app serves page200 and accepted `/api/health`200. Real Decision1 smoke, evidence integrity and pre-paid overlong rejection verified. External `/healthz` platform interception accepted by coordinator; actual demo-phone check remains needed. |
| 03 / 03b | Not accepted | Partial-result handling and grounded descriptions still need implementation/integration after 02. |
| 04 | Not accepted | Owner review, persistence and export remain required. |
| 05 | Scaffolding committed separately; partial, not accepted | `hdb-eval/` has 14 passing offline tests, annotation seals, a pipeline interface and saved-prediction report scaffolding. No real clips, live A/B/C pipeline integration or measured comparison exists. Review found scoring defects listed below; synthetic tests do not establish scoring correctness. Changes are isolated from ticket 02's in-flight application files. |
| 06 | Blocked on preceding acceptance and human demo work | Do not treat harness examples as held-out results or enable category accuracy claims from them. Recording deadline is 13:30 SGT; submissions close 16:00 SGT. |

## Ticket 05 remaining gates

- Collect consented real clips and independently annotate physical issues before viewing predictions; meet the spec's development/holdout counts and category support floors.
- Integrate pipeline B with the shared ticket 02 `analyseVideo`; implement pipeline A as an actual whole-video Gemini baseline rather than assuming frame analysis supplies it; integrate pipeline C after uncertainty/description workflow support.
- Correct the reviewed scoring defects before running or citing measured comparisons: matching currently uses category/time without checking prediction physical issue identity; final holdout evaluation loads both splits for leakage checking and then scores development clips too; duplicate outcomes are omitted from `MatchResult.falsePositives`; candidate and combined queues share matching, allowing an uncertain prediction to consume a match before a candidate; clip duration is taken from assessed duration when present, distorting per-minute denominators.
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
