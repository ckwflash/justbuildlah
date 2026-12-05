# Ivan Leo

Retrieval date: 2026-12-04 (Asia/Singapore). Official event role ([1]): **prelims judge** (4:00–5:00 pm) and speaker for **Talk 1: "Antigravity and Gemini 4 for Builders"** (9:25 am, Everest room, **Prompt Builders** track) at JustBuildLah with Gemini 4 for Everyone, 5 December 2026, Google Singapore.
Identity confidence: **HIGH** — role, Gemini focus, name, and Singapore base all match across the event site and independent sources; no conflicting evidence found.

## Identity and public profiles

- **LinkedIn: https://www.linkedin.com/in/ivanleo** — exact URL from the speaker card in the official AI Engineer talk description (Oct 2026) [9]. The page itself could not be read: unauthenticated fetches return HTTP 999 (login wall) and the Wayback capture of 2026-10-27 is a redirect stub [12]. URL is sourced; contents were not verified.
- **Personal site: https://ivanleo.com** — first-person bio: works on Developer Experience at Google DeepMind making "it easy to build on Gemini" and on "evaluating autonomous agents"; previously built "general-purpose action engines for knowledge work at Manus (acquired by Meta)" and worked on the Instructor library [2].
- **GitHub: https://github.com/ivanleomk** — name "Ivan Leo", location Singapore, bio "core contributor to the instructor and kura package" [8]. Notable repos: `indomee` (RAG metrics + bootstrapping/t-tests), `aie-workshop-2026-singapore` ("Prompt to Production: Building Agents with Gemini", May 2026), `Antigravity-Demo` (agent pipeline ending in a Cloud Run deploy, Sep 2026) [8]. Minor conflict: the profile's `company` field says "567-labs"; given the first-person DeepMind bio and 2026 talks, this looks stale rather than contradictory.
- **X/Twitter: https://x.com/ivanleomk** (linked from [2] and [9]).
- **Independently verified current role:** "Developer Experience Engineer, Google DeepMind" is confirmed by his own bio [2], the AI Engineer World's Fair 2026 talk description (published 2026-10-03) [9], and a Vanishing Gradients workshop title (2026-03-28) [10]. Arc: Manus (to Meta acquisition) → Google DeepMind; earlier Instructor/Kura open source [2][8][9][10]. No deepmind.google staff page or credited Google docs page was found in checks on 2026-12-04.

## Evidence of problems and priorities

E1–E5 are his authored statements (DIRECT). Claims describing his company's/teams' work rather than personal pain are marked ORGANIZATION. Idea motivation below is INFERENCE.

**E1 — Developers postpone evaluation until it feels overwhelming.** Teams building LLM apps skip evals because frameworks look complex; he argues for trivial assertions first. Who: LLM app developers, solo builders to product teams. Quote: "I kept putting off evaluations because they seemed too complex to get right." [3] https://ivanleo.com/blog/write-stupid-evals (2024-11-26). Access: full page. Classification: DIRECT.

**E2 — Teams mistake random chance for improvement.** When comparing retrieval methods or prompt changes, people rarely test whether the delta is real; he wrote `indomee` (bootstrapping + paired t-tests) to make that check easy [4]. Who: teams benchmarking RAG/LLM changes. Quote: "A step that's often missed when benchmarking retrieval methods is determining if any performance difference is due to random chance." [4] https://ivanleo.com/blog/report-error-bars (2024-12-04). Access: full page. Classification: DIRECT.

**E3 — Production agent failures trace to mismanaging context vs capabilities.** His mental model splits agent needs into context (what it knows: date, user, history) and capabilities (what it can do: search, files, code); starving or flooding either yields "mysteriously bad decisions." His video description: "The hard part is everything around it" [11]. Who: anyone operating agents beyond toy RAG, including the non-coders he addressed at a Singapore community event. Recap quote: "Most production failures, Ivan said, trace back to mismanaging this split." [11] https://www.sq-collective.com/post/building-agents-from-first-principles (~2026-03-15) and https://youtube.com/watch?v=wh17gXP85DU (2026-03-14). Access: full page + video description. Classification: DIRECT (talk statement recorded by the organizer).

**E4 — Shipping is not the finish line; demos need real-world verification.** At Manus he verified payment flows with "real charges on my personal credit card" and rebuilt a file-upload flow because "Seven seconds of staring at a spinner. It felt broken."; a same-day live prototype beat any plan [5]. Who: product engineers, and the non-technical teammates/users who hit unpolished seams. https://ivanleo.com/blog/three-lessons-manus (2025-12-22). Access: full page. Classification: DIRECT.

**E5 — AI adopters chase grand projects, break, and quit.** In his newest essay, adopters "look for massive, world-changing use cases on day one" and conclude models aren't ready when these break; his own winning pattern was a nightly Gemini calendar review that "was just Gemini updating a bunch of markdown files", plus encoding "deterministic verifiers" and friction logs into team workflows [6]. Who: individuals and teams adopting AI (his term: "token anxiety"). https://ivanleo.com/blog/value-maxxing (2026-09-01). Access: full page. Classification: DIRECT.

Supporting priorities: in his Oct 2026 DeepMind talk he framed developer pain as "Models became agents, and the APIs didn't keep up", with server-side state ending "hand-managing thought signatures" and a proxy using credentials "without giving it the secret" [9][9a] (ORGANIZATION as Gemini API design; DIRECT as his statement). A June 2026 benchmark of his found grep beat SQLite FTS for agent retrieval (29.6% cheaper, 33.8% fewer steps) — measure, don't assume [7]. His workshop repo teaches the event's own stack: Gemini API, sandboxing, tracing, Cloud Run [8].

## Build opportunities

All three are INFERENCE: hypothetical products motivated by cited evidence, not requests he has made.

**O1 — "Demo proof harness": an agent that verifies your demo claims before prelims.** Target: hackathon teams. Flow: demo claims in a Google Sheet ("email to x triggers a Cloud Run job returning Y") → a Gemini agent executes each claim against the live app with small tools (HTTP fetch, screenshot, output compare), using structured outputs and per-claim assertions (E1) → a public evidence page with pass/fail, screenshots, timestamps. Evidence: E4's real-charge verification, E1/E2's objective checks, his Cloud Run pipeline [8]. Gemini's role: claim interpretation, orchestration, cited verdicts; check logic stays deterministic. ~4h MVP: sheet → agent loop with 3 tools → evidence page on the same Cloud Run service. Demo moment: flip a "sabotage" toggle breaking one feature, re-run, and the page catches and cites the failing claim. Success criterion: verifies 5 seeded claims and flags the sabotaged one live. Risk: browser automation flakiness — keep checks to HTTP/screenshots; unexecutable claims return UNVERIFIED, never guessed. Why not generic: an assertion/eval harness with deterministic verifiers, not a chatbot, dashboard, or image analyser.

**O2 — "Clause-checker": receipts, bills, and letters adjudicated against an editable rulebook.** Target: solo builders, small teams, residents/volunteers checking documents against written rules (expense, warranty, building, grant). Flow: photo/PDF plus a plain-language policy file → Gemini extracts the structured claim, evaluates rule-by-rule, and must quote the exact clause applied → a verdict card (pass/fail, citation, next step) with the policy versioned so users edit and re-run. Evidence: closing chapters of his Manus workshop, "Investigate a receipt against editable company policy" and "Find a repeatable task before building its integration" [13]; E1's assertion habit; E4's evidence-first ownership. Gemini's role: multimodal extraction, clause matching, explanation; guardrail: a cited clause must literally appear in the policy or the verdict abstains. ~4h MVP: upload → extraction → rules loop over one policy → verdict page with seeded test docs. Demo moment: run a receipt violating one obscure clause, show the quoted citation, then edit the policy and re-run to flip the verdict live. Success criterion: flags the seeded violation with correct citation in 6/6 test docs and abstains on the ambiguous one. Risk: ambiguous policies invite confident wrong citations — mitigated by quote-or-abstain. Why not generic: rule-grounded adjudication with verifiable citations, not an image description or chat.

**O3 — "Context report card": a diagnostic that grades a Gemini agent's context window.** Target: builders whose Gemini agents make mysteriously bad decisions (E3). Flow: a recorded session log (JSONL) → Gemini classifies each block as context vs capability use, flags missing date/user state, redundant context, token waste, proposes edits → a scored report card plus before/after replay on a 10-case scripted eval set (E1/E2 style). Evidence: E3, E5. Gemini's role: structured failure classification and rewrite suggestions; scoring is fixed assertions. ~4h MVP: parser → structured analysis → replay harness → one-page report. Demo moment: a broken run where the agent forgets the date, the card naming that defect, one fix, replay score rises. Success criterion: identifies the injected failure mode in ≥8/10 scripted cases. Risk: realistic session logs are hard to source quickly; synthetic ones must be labelled as such. Why not generic: a measurable diagnostic for a named failure class, not a chat interface or analytics dashboard.

## Confidence and gaps

- LinkedIn contents unverified (login wall; stub capture) — URL sourced from [9] only.
- Role verified by triangulation, not a Google first-party staff page [2][9][10].
- Stale profile signal: GitHub `company: 567-labs` [8].
- Search engines (Google, Bing, DuckDuckGo HTML/lite, curl and headless browser) all bot-walled this IP on 2026-12-04; findings rest on direct site fetches, YouTube metadata, GitHub, Wayback, and HN's Algolia API. A YouTube auto-caption transcript fetch returned empty; quotes come from full pages and official video descriptions.
- Track assignment unknown: the event lists prelims judges without tracks [1]; he does speak in the Prompt Builders room (Everest) at 9:25 am.
- No direct statements about this hackathon or its entrants were found; ideas above are inferred from his dated public work.
- One question to validate O2 with a potential user: "Show me the last receipt, bill, or letter you disputed — what rule did it break, and how did you find out?"

## Sources

1. JustBuildLah with Gemini 4 for Everyone — official event site (schedule, judges). https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ — retrieved 2026-12-04, full page.
2. Ivan Leo — personal site bio and essay index. https://ivanleo.com/ — retrieved 2026-12-04, full page.
3. "Write Stupid Evals", 2024-11-26. https://ivanleo.com/blog/write-stupid-evals — retrieved 2026-12-04, full page.
4. "Are your eval improvements just pure chance?", 2024-12-04. https://ivanleo.com/blog/report-error-bars — retrieved 2026-12-04, full page.
5. "Three Lessons I've Learned at Manus", 2025-12-22. https://ivanleo.com/blog/three-lessons-manus — retrieved 2026-12-04, full page.
6. "Value Maxxing", 2026-09-01. https://ivanleo.com/blog/value-maxxing — retrieved 2026-12-04, full page.
7. "How Simple Grep Beats Naive SQL", 2026-06-03. https://ivanleo.com/blog/grep-beats-sqlite-fts — retrieved 2026-12-04, full page.
8. GitHub profile ivanleomk + READMEs of `indomee`, `aie-workshop-2026-singapore`, `Antigravity-Demo`. https://github.com/ivanleomk — retrieved 2026-12-04, full pages.
9. "An Interaction Is All You Need — Ivan Leo, Google DeepMind", AI Engineer, 2026-10-03 (speaker card with LinkedIn/X/GitHub/site). https://youtube.com/watch?v=8aVbXXvJUY4 — retrieved 2026-12-04, full description.
9a. Same talk's edited transcript on AI Engineer. https://ai.engineer/talks/8aVbXXvJUY4-an-interaction-is-all-you-need — retrieved 2026-12-04, full page.
10. "Build Your Own Deep Research Agent with Ivan Leo (Google DeepMind)", Vanishing Gradients, 2026-03-28. https://youtube.com/watch?v=LUfqQgz1-Os — retrieved 2026-12-04, full description.
11. "Building Agents from First Principles" — SQ Collective recap (~2026-03-15) of his 2026-03-12 talk, plus video (2026-03-14). https://www.sq-collective.com/post/building-agents-from-first-principles and https://youtube.com/watch?v=wh17gXP85DU — retrieved 2026-12-04, full pages.
12. Wayback capture of https://www.linkedin.com/in/ivanleo, 2026-10-27 (stub). https://web.archive.org/web/20261027195256/https://www.linkedin.com/in/ivanleo — retrieved 2026-12-04.
13. "Building Intelligent Research Agents with Manus", AI Engineer talk article (AI Engineer Code 2025; video 2025-12-29). https://ai.engineer/talks/xz0-brt56L8-building-intelligent-research-agents-with-manus — retrieved 2026-12-04, full page.
