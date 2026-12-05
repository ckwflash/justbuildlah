# Build shortlist — five ranked ideas for the Prompt Builders track

Synthesised 2026-12-04 (SGT) from the 14 judge dossiers in [judges/](judges/) and the verified rules in [track-rules.md](track-rules.md). Constraints: Gemini 4 built from scratch during the event (10:45–15:30, submit 15:30–16:00), mandatory Cloud Run, open-source repo, solo/pair, practical daily-life/work/community problem; banned categories per [track-rules.md](track-rules.md) §5. **These are evidence-informed ideas, not guarantees of winning and not customer validation.**

## The recommendation

**#1 — "Rulebook": check a receipt, bill, quote, or letter against an editable plain-language policy, and issue a verdict card that cites the exact clause it applied.**

Honest reason: it is the only idea resting on the strongest evidence from **five-plus judges across three separate themes** — skipped verification (Ivan Leo, Philipp Schmid, swyx, Fahim Surani), evidence-first adjudication with human sign-off (Heng Hong Lee, Fahim Surani, Divya Gehlot), and manual document/ledger pain (Oleg Kurochka, Ivan Leo) — while staying in the track's "your work or daily life" brief rather than drifting into devtools. Its hardest parts each have a published template: schema-validated Gemini output and a stateless Cloud Run deploy are literally the subject of Divya Gehlot's own Cloud Run lab, and the receipt-against-policy workflow is a documented chapter of Ivan Leo's Manus workshop. The demo — a verdict flipping live when one policy line is edited — is memorable and honest. Accepted caveats: no judge asked for this product; photo extraction is the riskiest assumption (mitigated below).

Evidence classes: **DIRECT** = the judge's own first-person statement; **ORGANIZATION** = first-party company/product/community material; **INFERENCE** = our reading, flagged.

## Recurring problem themes (the evidence behind the shortlist)

1. **Verification is skipped, and everything else waits on it.** Ivan Leo: "I kept putting off evaluations because they seemed too complex to get right," arguing for trivial assertions first ([write-stupid-evals](https://ivanleo.com/blog/write-stupid-evals), DIRECT). Philipp Schmid: engineers test agents with the wrong tools — evals and pass^k, not unit tests ([post](https://www.philschmid.de/why-engineers-struggle-building-agents), DIRECT). swyx: keep small golden datasets and quantify what matters ([transcript](https://www.latent.space/p/chroma), DIRECT). Fahim Surani's controlled test found agents "skipped checking items they assumed weren't vegan based on their names" — 10–35% correct across three models ([FINDING.md](https://github.com/FSurani/eval-restaurant-agent-strands/blob/main/FINDING.md), DIRECT). Gabby Ong frames credible systems as generation plus an explicit verifier ([talk](https://www.youtube.com/watch?v=zQMKfzTMRM0), DIRECT); Kingston Kuan watched metrics improve while the behaviour he cared about regressed ([blog](https://hebbianrobotics.com/blog/autoresearch-on-robotics-training-data/), DIRECT). Mix: mostly DIRECT.
2. **Show the evidence; gate the action.** Heng Hong Lee: a QA agent "reports what passed, what failed and what couldn't be tested, with evidence" and should not fix what it finds ([QA article](https://www.linkedin.com/pulse/qa-agent-era-heng-hong-lee-y483e), DIRECT). Fahim Surani teaches escalation-with-citations and human inboxes ([workshop repo](https://github.com/FSurani/arize-singapore-workshop-2026), DIRECT). swyx: explicit confirmation before side effects, plus a receipt of everything done ([Cognition post](https://swyx.io/cognition), DIRECT). Divya Gehlot's demo gates low-confidence extractions behind human confirmation ([lab](https://github.com/DivyaGe/justbuildlah-gemini-planner), DIRECT); Lai Fong Leong (ORGANIZATION, unconfirmed GitHub) and Oleg Kurochka (DIRECT) add the treasurer/reconciliation variants. Mix: DIRECT-heavy.
3. **Structured workflows beat open-ended chat.** swyx's Singapore keynote: "Playbooks beat open-ended chat." ([slides](https://docs.google.com/presentation/d/1ZXUXPHR8Dfn9tUcxFhq1X1MS3KwG22nmnZeyF-nNs0k/export/txt), DIRECT). Heng Hong Lee: repeated chat jobs deserve purpose-built UI ([article](https://www.linkedin.com/pulse/chat-supposed-kill-ui-now-heng-hong-lee-6gmce), DIRECT). Gabby Ong: brittle "Frankenstein" glue fails ~40% of 10-step workflows; maturity is governed, verifiable pipelines ([talk](https://www.youtube.com/watch?v=zQMKfzTMRM0), DIRECT). Thor Schaeff's sample agent answers "with an interface instead of a paragraph" ([repo](https://github.com/thorwebdev), DIRECT). Mix: DIRECT.
4. **Money and documents run on tabs, exports, and spreadsheets.** Oleg Kurochka on founders: "you open 7 tabs … and spreadsheets (that have spreadsheets)" ([post](https://www.linkedin.com/posts/olegkurochka_be-a-founder-with-global-ambitions-product-activity-7465811031257395203-1F-N), DIRECT); accounting tools are "built for accountants" and reconciliation runs on manual CSV exports (DIRECT + ORGANIZATION). Thor Schaeff sketched a voice expense-splitter for a hackathon ([Bluesky](https://bsky.app/profile/thorweb.dev/post/3llddso65cs2u), DIRECT). Ivan Leo's workshop teaches a receipt-checked-against-policy workflow ([talk page](https://ai.engineer/talks/xz0-brt56L8-building-intelligent-research-agents-with-manus), DIRECT). Mix: DIRECT.
5. **Community and small-team coordination loses what happens in chats, posters, and front desks.** Parantak S co-authored research where structuring social data was "verified manually" ([DISMISS](https://arxiv.org/abs/2203.09193), ORGANIZATION). Thor Schaeff builds ambient capture for help desks ([repo](https://github.com/thorwebdev/gemini-decision-audio-xray), DIRECT). Lai Fong Leong's record of training novice community builders ([GDE profile](https://me.developers.google.com/u/laifong), ORGANIZATION) and Divya Gehlot's community-education footprint (ORGANIZATION) describe the population. Mix: ORGANIZATION-heavy — weakest theme, flagged.
6. **Demos die on production reality: deploy, secrets, churn, latency, noise.** Divya Gehlot's pre-event lab exists because deployment is the failure point (DIRECT); Fahim Surani's talk series is the demo-to-production gap (DIRECT); Gabby Ong's PRs patch integrations newer models break ([merged Haystack PR](https://github.com/deepset-ai/haystack-core-integrations/pull/3959), DIRECT artifact; a second fix attempt remains unmerged — noted); Philipp Schmid documents leaking sandbox secrets (DIRECT); swyx's smart-speaker post (DIRECT) and Thor's latency-budgeted audio app (DIRECT) show real conditions breaking interfaces. Mix: DIRECT.

**Portfolio note — why the list is not five devtools.** The most prolific judge writing is engineer-facing, but the track is for people who never coded, and prolific writing is not proof that devtools win novice tracks. The five ideas are two everyday/work tools, two community tools, one practice tool. A devtool swap-in exists: Divya Gehlot's red-team "prompt fire-drill" pre-flight gate (evidence: her [AgentOps lab](https://github.com/DivyaGe/devfest2026-agentops), DIRECT) can replace #5 with the same build shape.

## Comparison table (our decision aid — **not** the official judging weights, which are unpublished)

| # | Idea | Target user & problem | Evidence strength | Novice feasibility | Demo value | Implementation risk |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Rulebook** | Volunteer treasurer / small team checking receipts, quotes, warranty letters against written rules they half-remember | **Strong** — 5+ judges, DIRECT core (themes 1, 2, 4) | Good — one page, two call types, published deploy template | High — verdict flips live on a policy edit | Moderate — photo extraction quality; quote-or-abstain guardrail |
| 2 | **Say It, Split It** | Friends/flatmates/groups settling shared costs from voice notes | **Strong** for the interaction (judge's own hackathon sketch, DIRECT) + clerical ledger theme | High — one call + arithmetic in code | High — speak the line, per-person pages update | Low-moderate — noisy audio; typed fallback |
| 3 | **Triage Desk** | Organisers buried in chat/email exports | Moderate — ORG core + adjacent DIRECT | High — text in, JSON out, approval UI | Medium-high — messy export → prioritised worklist | Low-moderate — over-merging distinct items |
| 4 | **Poster-to-Calendar** | Residents capturing neighbourhood events from paper posters | Moderate — authored-lab evidence (DIRECT artifacts), community framing | Highest — one vision call + `.ics` file | Medium-high — crumpled poster → calendar entry | Moderate — closest to the "simple image analyser" ban; the workflow loop must carry it |
| 5 | **Rehearsal Room** | Anyone rehearsing a timed 3-minute pitch | Moderate — practice philosophy (DIRECT) + event's own format | High — text-only, timer + rubric | High — the tool demos itself on the team's pitch | Moderate — reads as chatbot unless rubric artifacts lead |

## The five ideas

### 1. Rulebook (recommended)

- **Input → Gemini-assisted action → output.** Phone photo/PDF of a receipt, bill, quote, or letter **plus** a short plain-language policy file ("claims over $80 need an itemised receipt"; "no alcohol"). Gemini extracts the document into a schema-validated record the user confirms on screen; a second call adjudicates **rule by rule**, returning PASS/FAIL/UNSURE with a verbatim quote of the clause applied; code verifies every quote literally appears in the policy text or the verdict auto-downgrades to UNSURE; a final call writes a one-line "why". Output: a per-document verdict card with citations and a next step.
- **Why it exceeds the banned categories.** Not a chatbot (no conversation; a fixed extract→adjudicate→cite pipeline), not a dashboard (the artifact is a per-document verdict card, not charts), not an image analyser (vision is only the intake valve; the product is rule-grounded adjudication with a human confirmation gate).
- **Direct sources.** [Manus workshop — receipt vs policy](https://ai.engineer/talks/xz0-brt56L8-building-intelligent-research-agents-with-manus) · [write-stupid-evals](https://ivanleo.com/blog/write-stupid-evals) · [FINDING.md](https://github.com/FSurani/eval-restaurant-agent-strands/blob/main/FINDING.md) · [QA article](https://www.linkedin.com/pulse/qa-agent-era-heng-hong-lee-y483e) · [Oleg's 7-tabs post](https://www.linkedin.com/posts/olegkurochka_be-a-founder-with-global-ambitions-product-activity-7465811031257395203-1F-N) · [Cloud Run lab](https://github.com/DivyaGe/justbuildlah-gemini-planner). All re-verified live 2026-12-04 (Sources).
- **Smallest ~4-hour build + cuts.** One Cloud Run page: upload → schema extraction → confirm screen → rules loop over one policy (3 rules) → verdict card. **Cut:** one document type (receipts), no accounts, no database (session state in browser), no batch folders, single preset policy.
- **Gemini & services.** Multimodal extraction under `response_schema`; per-rule adjudication with structured output; plain-language "why" — Gemini does the judgement, quote-verification is code. Cloud Run (mandatory) + Gemini API + Secret Manager, nothing else.
- **Fixture (assembled at the event).** Six synthetic receipts and one policy built from scratch during the window: two clean claims, one violating an obscure rule ($92 dinner missing itemisation), one near-duplicate, one partially legible (UNSURE path), one ambiguous — clearly labelled sample inputs.
- **Pass/fail check.** Self-test page shows 6/6 verdicts correct with correct clause citations and the ambiguous document abstaining (UNSURE).
- **Demo moment (60–90 s).** Run the violating receipt: the flag appears with the quoted clause; edit one policy line live; re-run; the verdict flips; point at the UNSURE abstention as the honesty feature.
- **Risk & fallback.** Extraction errors on crumpled receipts → the confirmation screen is mandatory before rules run and the demo set is pre-seeded; if live capture misbehaves, switch to file upload of the fixture.
- **Validation question.** "Show me the last receipt, bill, or letter you disputed — what rule did it break, and how did you find out?"
- **Financial scoping note.** Clerical data processing only: extraction, matching, and policy checks, every output traceable to a source line and clause. No prices, investments, or financial recommendations.

### 2. Say It, Split It

- **Input → action → output.** A voice note or typed line ("taxi $24.50, Ana paid, five of us") → Gemini returns schema-validated JSON (amount, currency, payer, participants, item assignment) → the app computes fair shares in code, shows a confirm screen, then writes the entry to a per-person ledger page; optional receipt-photo reconciliation.
- **Why not banned.** The deliverable is a transactional ledger with validated extraction and an approval step; the hard part is reliable entity extraction plus fair-split logic, not conversation.
- **Direct sources.** Thor Schaeff's own hackathon plan with the line "20 dollar taxi split between angelo, louis, luke, paul, and I" ([Bluesky](https://bsky.app/profile/thorweb.dev/post/3llddso65cs2u), re-verified live); Kingston Kuan daily-drives custom-dictionary dictation ([post](https://kingstonkuan.com/blog/nemotron-voice-dictation/), re-verified live); Oleg Kurochka's spreadsheet fragmentation ([post](https://www.linkedin.com/posts/olegkurochka_be-a-founder-with-global-ambitions-product-activity-7465811031257395203-1F-N), re-verified live).
- **~4-hour build + cuts.** One page, browser recorder (or typed box), one Gemini call, shares math in JS, localStorage ledger, per-person share view. **Cut:** no payments integration, no auth, no receipt OCR in the core path, single shared session.
- **Gemini & services.** One speech→JSON call with a strict schema; Cloud Run + Gemini API only.
- **Fixture.** Ten scripted spoken/typed lines recorded at the event (English plus one Mandarin-mixed line), with hand-computed expected splits as ground truth.
- **Pass/fail check.** Correct split on ≥8/10 scripted lines including the mixed-language one; 100% of writes preceded by the confirm step.
- **Demo moment.** Speak the taxi line verbatim; per-person pages appear and update; then say one correction ("Ana didn't come") and the split recalculates.
- **Risk & fallback.** Hall noise breaks live mic → typed input fallback (the UI leads with both).
- **Validation question.** "How does your group settle shared costs today, and what usually starts the argument?"
- **Financial scoping note.** Arithmetic and record-keeping with a visible audit line per entry; no payment handling, no financial advice.

### 3. Triage Desk

- **Input → action → output.** Paste (or upload) a community chat/email export → Gemini labels each message needs-reply / decision / info-only / action and drafts one reply or reminder per action item, each citing the exact message fragment it responds to → organiser approves/edits drafts one by one → send-ready drafts plus an exportable checklist (CSV/markdown).
- **Why not banned.** A grounded extraction→dedupe→prioritise→draft pipeline whose output is workflow artifacts, not conversation or charts.
- **Direct sources.** swyx's playbook principle ([slides](https://docs.google.com/presentation/d/1ZXUXPHR8Dfn9tUcxFhq1X1MS3KwG22nmnZeyF-nNs0k/export/txt), re-verified live); Parantak S's DISMISS database, where annotation was "verified manually" ([arXiv](https://arxiv.org/abs/2203.09193), re-verified live, ORGANIZATION); Thor Schaeff's community-desk capture pattern ([repo](https://github.com/thorwebdev/gemini-decision-audio-xray), repo verified, DIRECT artifact); Lai Fong Leong's novice-organiser teaching footprint ([GDE profile](https://me.developers.google.com/u/laifong), dossier-verified, ORGANIZATION).
- **~4-hour build + cuts.** Paste box → JSON triage table → per-item approve/edit → checklist export on Cloud Run. **Cut:** no chat-platform integration (paste only), one thread type, exact-match merge only, no auto-send.
- **Gemini & services.** Structured extraction with grounded quotes; classification confidence gating the drafts; Cloud Run + Gemini API only.
- **Fixture.** A synthetic 30-message residents'-committee thread written at the event, with 8 hand-labelled ground-truth action items and one planted duplicate.
- **Pass/fail check.** ≥7/8 planted items surfaced with a visible source quote; zero messages sendable without explicit approval.
- **Demo moment.** Dump the messy thread; the prioritised worklist appears beside the raw text; approve two drafts; export the checklist.
- **Risk & fallback.** Over-merging distinct complaints → keep human un-merge in the UI; if extraction is slow on 30 messages, chunk to 10 for the demo.
- **Validation question.** "When your group chat piles up before an event, what gets lost first — requests, decisions, or offers to help?"

### 4. Poster-to-Calendar

- **Input → action → output.** Photograph a neighbourhood event poster → Gemini vision extracts a schema-validated event card (title, date/time, venue, cost, contact) with per-field confidence → low-confidence fields are flagged for human correction → the app emits a downloadable `.ics` calendar file and a shareable text block.
- **Why not banned.** "Simple image analysers" describe an image; this runs a validated extraction → human confirmation → deterministic artifact loop. The confirmation gate and the `.ics`/share output are the product; a description is not.
- **Direct sources.** Divya Gehlot's schema-validated-output lab and Cloud Run rules (`/healthz`, stateless, Secret Manager) ([repo](https://github.com/DivyaGe/justbuildlah-gemini-planner), re-verified live) and her guardrail pattern ([AgentOps lab](https://github.com/DivyaGe/devfest2026-agentops), README verified in subdirectory, DIRECT artifact).
- **~4-hour build + cuts.** FastAPI page per her lab: `POST /api/extract`, Pydantic schema, `.ics` generation, static frontend, Cloud Run deploy. **Cut:** single photo per pass, no albums, no geocoding, no reminders service, English + one mixed-language poster.
- **Gemini & services.** One multimodal call under `response_schema`; Cloud Run + Gemini API only.
- **Fixture.** Six synthetic posters designed at the event (clean, crumpled, low-contrast, handwritten, one ambiguous date like "next Sat"), plus `.ics` ground truth.
- **Pass/fail check.** ≥5/6 posters yield a calendar entry whose date/venue survive human check unedited; every field shows its confidence stamp.
- **Demo moment.** Photograph a crumpled poster live; the card appears; the wrong date is caught by the confirm gate; tap → the calendar file opens.
- **Risk & fallback.** Venue lighting and stylised posters → file-upload fallback with the fixture; manual field correction is a feature, not a failure.
- **Validation question.** "When you last heard about a neighbourhood event, how did the details reach you, and what did you do to avoid missing it?"

### 5. Rehearsal Room

- **Input → action → output.** Paste a project summary + demo script → a hard 3-minute timer starts; Gemini plays two judge personas with distinct follow-up styles and scores the pitch on a public rubric (problem, demo flow, technical merit, wow) with per-segment timestamps → a scored transcript, overrun flags, and the three most likely judge questions.
- **Why not banned.** A timed, rubric-scored practice instrument with a persistent transcript artifact — not open-ended chat (the timer and rubric structure everything), not a job screener (candidate-side rehearsal, stated explicitly).
- **Direct sources.** Yangshun Tay's structured-practice philosophy ([Tech Interview Handbook](https://www.techinterviewhandbook.org), re-verified live, DIRECT); the event's own 3-minute format ([track-rules.md](track-rules.md) §8); swyx's structured-over-open-ended principle ([slides](https://docs.google.com/presentation/d/1ZXUXPHR8Dfn9tUcxFhq1X1MS3KwG22nmnZeyF-nNs0k/export/txt), re-verified live).
- **~4-hour build + cuts.** Text-only page: timer, persona prompts, rubric JSON, transcript render on Cloud Run. **Cut:** no voice (text input), two personas not three, fixed rubric, one pitch template.
- **Gemini & services.** Persona simulation + rubric scoring with structured output; Cloud Run + Gemini API only.
- **Fixture.** The team's own pitch text plus one deliberately bad sample pitch written at the event.
- **Pass/fail check.** A 3-minute run always yields a scored transcript with per-section timings and ≥3 follow-ups; the bad pitch scores visibly lower on named rubric lines.
- **Demo moment.** Run our own pitch live in the last minute of the demo — the tool judges itself.
- **Risk & fallback.** Perceived as a chatbot → lead the demo with the timer, the rubric card, and the scored artifact, never a chat window.
- **Validation question.** "How did you rehearse your last presentation, and what would have made the feedback usable in ten minutes?"

## Deep dive: Rulebook in the build window (top idea)

**Time-boxed schedule, 10:45–15:30** (site schedule is authoritative; 15:30–16:00 is submit per [track-rules.md](track-rules.md) §6–7):

| Time | Block | Exit condition |
| --- | --- | --- |
| 10:45–11:15 | Scaffold + **deploy walking skeleton first** (single page + `/healthz` on Cloud Run), repo public, licence file, no keys | Live URL opens |
| 11:15–12:00 | Extraction: upload → `response_schema` record → confirm screen | One receipt extracted and confirmed |
| 12:00–13:00 | Lunch (protect it; the schedule is tight) | — |
| 13:00–13:45 | Rules loop: 3 seeded rules, PASS/FAIL/UNSURE + quote-or-abstain check in code | Verdict card renders with citation |
| 13:45–14:30 | Seed the 7-doc fixture; run the self-test page; policy-edit-and-rerun path | 6/6 verdicts + 1 abstention pass |
| 14:30–15:00 | Polish verdict-card UI; dry-run the demo script twice; record the ≤3-min video from the rehearsed run | Video recorded |
| 15:00–15:30 | **Reserve:** redeploy, run the 3 failure cases against the live URL, private-browser check of repo + URL + video, submit | Submitted before 16:00 |

**Three-minute pitch storyboard** (site: 3 minutes, no Q&A; deck conflicts — plan 3 minutes, be ready for questions; do not bank on any special award): 0:00–0:20 hook — a crumpled receipt and the treasurer's sentence: "I think this breaks a rule, but I don't remember which." 0:20–0:50 who and what: small teams and volunteers checking claims, quotes, and letters against rules someone wrote down once. 0:50–2:10 live demo: clean receipt passes with the clause quoted; the $92 receipt trips the itemisation rule with its citation; edit the policy line; the verdict flips; show the UNSURE abstention. 2:10–2:35 under the hood: one schema-validated extraction call, one adjudication call per rule, quotes verified by code, stateless Cloud Run with Secret Manager — grounded verdicts that refuse to invent citations. 2:35–3:00 honesty close: sample inputs labelled, self-test on screen (6/6 + 1 abstention), every output traceable to a document and a clause.

**Minimal architecture.** Single-page frontend → one stateless Cloud Run FastAPI service → Gemini API (extraction call with `response_schema`; adjudication call per rule with structured output) → deterministic quote-verification and flag logic in code → session state client-side (stateless per Divya Gehlot's rules) → verdict card render. Google services: Cloud Run, Gemini API, Secret Manager. Nothing else.

**Three failure cases / checks.** (1) Glared or crumpled photo mis-extracts → confirm screen shows every field; check: a wrong amount is correctable and re-runs in under 30 s. (2) The model invents a clause → the code check requires the quote to appear in the policy text; check: a planted hallucinated citation auto-downgrades to UNSURE 100% of the time. (3) Genuinely ambiguous document → check: the seeded ambiguous doc never returns PASS/FAIL without human approval.

**Submission checklist (15:30–16:00).** Video ≤3 min plays; public repo — no keys, licence file, README with the labelled fixture; live Cloud Run URL opens in a private browser; submit via the Prompt Builders form; re-check all three links.

**Single riskiest assumption.** That phone-photo extraction of real receipts is reliable enough for a novice team within the window. Fallback: the demo runs on the seeded fixture, the confirmation gate makes correction a feature, and the core rule loop with quote-or-abstain does not depend on extraction being perfect.

## Honest limits

Every idea here is **evidence-informed, not validated**: no judge asked for any of these products, none was tested with real users, and the published criteria carry no verified weights ([track-rules.md](track-rules.md) §8). Finals Q&A differs between site (none) and deck (2 minutes) — plan 3 minutes. Special-award descriptions conflict between site and deck; do not build for them. Judge interests are not scoring predictions.

## Coordinator summary

- **Top 3 ideas:** 1) **Rulebook** — document-vs-policy adjudicator with cited verdicts and a human gate (sources: [Manus workshop](https://ai.engineer/talks/xz0-brt56L8-building-intelligent-research-agents-with-manus), [FINDING.md](https://github.com/FSurani/eval-restaurant-agent-strands/blob/main/FINDING.md), [QA article](https://www.linkedin.com/pulse/qa-agent-era-heng-hong-lee-y483e), [Cloud Run lab](https://github.com/DivyaGe/justbuildlah-gemini-planner)). 2) **Say It, Split It** — voice-note shared-cost ledger ([Splitwise post](https://bsky.app/profile/thorweb.dev/post/3llddso65cs2u), [dictation post](https://kingstonkuan.com/blog/nemotron-voice-dictation/)). 3) **Triage Desk** — grounded chat-export triage with approvals ([slides](https://docs.google.com/presentation/d/1ZXUXPHR8Dfn9tUcxFhq1X1MS3KwG22nmnZeyF-nNs0k/export/txt), [DISMISS](https://arxiv.org/abs/2203.09193)).
- **Strongest motivating citations:** all eight links re-fetched live 2026-12-04 ~23:40–23:55 SGT (HTTP 200, content spot-checked); receipts below.
- **Confidence limits:** themes 1–2 and 4 are DIRECT-heavy; theme 5 and the community evidence are ORGANIZATION-heavy. Ryan Foo's and Gabby Ong's LinkedIn are unresolved; Lai Fong Leong's GitHub is unconfirmed; track-panel assignment is unknown for all judges; no user validation exists for any idea.

## Sources

**Re-verified live, 2026-12-04 ~23:40–23:55 SGT (UTC+8), unauthenticated fetches from this machine.** Access level: full page unless noted.

1. Event site — HTTP 200. https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/
2. Ivan Leo, "Write Stupid Evals" — HTTP 200; quote "I kept putting off evaluations because they seemed too complex to get right" confirmed verbatim. https://ivanleo.com/blog/write-stupid-evals
3. Ivan Leo Manus workshop page — HTTP 200; "receipt workflow backed by Notion policies" confirmed in page description metadata. https://ai.engineer/talks/xz0-brt56L8-building-intelligent-research-agents-with-manus
4. Fahim Surani, eval-restaurant-agent-strands FINDING.md — HTTP 200 (raw); vegan Chocolate Lava Cake, "skipped checking items they assumed weren't vegan", 10–35% correct across 3 models × 20 runs confirmed. https://github.com/FSurani/eval-restaurant-agent-strands/blob/main/FINDING.md
5. Thor Schaeff Bluesky post (Splitwise 2.0 hackathon plan) — HTTP 200 via Bluesky public API; voice-note expense flow and the "20 dollar taxi" line confirmed. https://bsky.app/profile/thorweb.dev/post/3llddso65cs2u
6. Oleg Kurochka LinkedIn post (billing fragmentation) — HTTP 200 logged-out; "7 tabs" and "spreadsheets (that have spreadsheets)" confirmed. https://www.linkedin.com/posts/olegkurochka_be-a-founder-with-global-ambitions-product-activity-7465811031257395203-1F-N
7. Heng Hong Lee, "QA in the Agent Era" — HTTP 200 logged-out; "reports what passed, what failed and what couldn't be tested, with evidence" and the no-fixing adjudicator stance confirmed. https://www.linkedin.com/pulse/qa-agent-era-heng-hong-lee-y483e
8. Divya Gehlot, justbuildlah-gemini-planner README — HTTP 200 (raw); `/healthz`, Secret Manager, FastAPI, schema-validated plan endpoint confirmed. https://github.com/DivyaGe/justbuildlah-gemini-planner
9. Divya Gehlot, devfest2026-agentops README — HTTP 200 (raw, at `secure-customer-service-agent/README.md`); "lacks runtime guardrails and relies on over-privileged IAM permissions", Model Armor, red-team suite confirmed. https://github.com/DivyaGe/devfest2026-agentops
10. Thor Schaeff, gemini-decision-audio-xray — repo confirmed via GitHub API (pushed 2026-11-12); README content not re-parsed, repo-level verification only. https://github.com/thorwebdev/gemini-decision-audio-xray
11. Parantak S (co-author), DISMISS (ICWSM 2022) — HTTP 200; "verified manually" and snowball sampling confirmed in the abstract. https://arxiv.org/abs/2203.09193
12. Gabby Ong — Haystack PR #3959 HTTP 200 (page); hermes-agent PR #119277 confirmed via GitHub API as **closed unmerged** — her integration-lag evidence stands on the merged Haystack PR plus authored-but-unmerged fixes. https://github.com/deepset-ai/haystack-core-integrations/pull/3959
13. swyx, AIE Singapore keynote slide-text export — HTTP 200; "Playbooks beat open-ended chat." confirmed. https://docs.google.com/presentation/d/1ZXUXPHR8Dfn9tUcxFhq1X1MS3KwG22nmnZeyF-nNs0k/export/txt
14. Tech Interview Handbook — HTTP 200 (page); homepage claims (scattered prep, "minimum you need to know") per dossier of 2026-12-04; page re-fetched but text not re-parsed. https://www.techinterviewhandbook.org
15. Kingston Kuan, dictation post — HTTP 200 after trailing-slash redirect; content per dossier of 2026-12-04; page re-fetched. https://kingstonkuan.com/blog/nemotron-voice-dictation/
16. Gabby Ong talk watch page — HTTP 200; transcript not re-pulled this session (machine-caption source; short quotes only, per dossier). https://www.youtube.com/watch?v=zQMKfzTMRM0

**Evidence downgrades applied:** PR #119277 unmerged (item 12); item 10 is repo-level only; items 14–16 are page-level re-fetches whose text was not re-parsed (content as of the 2026-12-04 dossiers). Lai Fong Leong's GDE profile (https://me.developers.google.com/u/laifong) is JS-rendered and was not re-fetched this session — dossier-verified 2026-12-04 only.

**Dossiers (all under [judges/](judges/)):** [ivan-leo.md](judges/ivan-leo.md) · [thor-schaeff.md](judges/thor-schaeff.md) · [gabby-ong.md](judges/gabby-ong.md) · [kingston-kuan.md](judges/kingston-kuan.md) · [heng-hong-lee.md](judges/heng-hong-lee.md) · [oleg-kurochka.md](judges/oleg-kurochka.md) · [yangshun-tay.md](judges/yangshun-tay.md) · [lai-fong-leong.md](judges/lai-fong-leong.md) · [ryan-foo.md](judges/ryan-foo.md) · [parantak-s.md](judges/parantak-s.md) · [philipp-schmid.md](judges/philipp-schmid.md) · [swyx.md](judges/swyx.md) · [divya-gehlot.md](judges/divya-gehlot.md) · [fahim-surani.md](judges/fahim-surani.md) · Rules: [track-rules.md](track-rules.md)
