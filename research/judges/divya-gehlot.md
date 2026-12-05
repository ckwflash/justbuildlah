# Divya Gehlot

- **Retrieval date:** 4 December 2026 (all URLs fetched this date).
- **Official event role:** JustBuildLah with Gemini 4 for Everyone, Sat 5 Dec 2026, Google Singapore. Listed on the **finals judging panel (5:00–5:45 pm)** as "Google Developer Expert" [1]. Also scheduled for the 10:00 am session "How to deploy On Cloud?: Divya Gehlot, Google Developer Expert (Technical Developers, Developer Space)"; finals judges "review your submissions" during prelims [1]. The site does not assign judges to individual tracks.
- **Identity confidence: HIGH.** The event-listed GDE matches a consistent cross-source identity: Singapore-based GDE (Cloud / Data & Analytics), analytics lead, BigDataX co-founder, per her Sessionize profile [2], organiser-channel video descriptions (2020, 2021, 2022, 2026) [3][4][5][6], and her GitHub, whose `justbuildlah-gemini-planner` repo was created 4 Dec 2026 — the day before this event — and is a Cloud Run deployment lab [7].

## Identity and public profiles

- **LinkedIn: https://www.linkedin.com/in/divyagehlot/** — exact URL from the "Links" section of her own Sessionize profile [2]. Contents unknown: the page redirects to LinkedIn's authwall when opened logged-out (attempted 4 Dec 2026); no logged-in access was used. Existence of the URL is evidenced; its contents are not.
- **Sessionize (full page): https://sessionize.com/divya-gehlot** — tagline "Google Developer Expert ( Google Cloud )"; bio: analytics platform roadmap/strategy lead, "Co-founder and Head of curriculum at BigDataX", hands-on facilitator in "Big Data and Cloud computing since 2018", GDE on "GCP Data & Analytics (Singapore' first woman GDE😊)", "Women Techmaker Ambassador" and "GDG cloud chapter organiser" [2]. Self-described and undated; the "first woman GDE" claim is not independently verified.
- **GitHub: https://github.com/DivyaGe** — 12 repos; active ones are Google-ecosystem teaching material: `justbuildlah-gemini-planner` (4 Dec 2026) [7], `devfest2026-agentops` (22 Nov 2026) [8], plus Google Cloud Next '25 and BuildWithAI 2025 workshop repos [9][10]. Disambiguation: `Divya-Gehlot` (empty) and `divyagehlot31` (web-dev student with to-do apps) are different people [11][12].
- **Organiser-published titles:** "Solutions Lead at Johnson & Johnson", "Google Developer Expert on GCP Data & Analytics" (24 Nov 2020) [3]; "Divya Gehlot Mishra", "Analytics Development Lead (Data and Analytics), Google Developers Expert, Women Tech Maker Ambassador" (21 Aug 2022) [4]; "Analytics Development Lead @ Johnson & Johnson Pte. Ltd." (23 Jul 2021) [5]; "Google Developer Expert - Cloud & Data and Analytics Development Lead" (3 Oct 2026) [6].
- **Event-listed role vs verified current role:** GDE status is corroborated by [2][6]; her **current employer is NOT verified** — the J&J titles date to 2020–2021 [3][5], the 2026 blurb omits a company [6], and LinkedIn was unreadable. No personal site or blog was found. DuckDuckGo/Bing/Google/Brave/Mojeek/Startpage searches were all bot-blocked from this network; discovery used direct site fetches, YouTube metadata, GitHub API, and Sessionize.

## Evidence of problems and priorities

Problem/workflow, audience, evidence, classification, access. No organisational challenge is equated with personal pain; entries 1–2 are materials she authored.

1. **Deployment is the failure point she teaches around.** Two days before the hackathon she published a lab whose sole purpose is getting a Gemini app correctly deployed to Cloud Run from scratch (API key, Secret Manager, Dockerfile, deploy) [7]. Her authored "Cloud Run Deployment Rules": "Keep the app stateless; do not rely on local container disk across restarts." and "Include a /healthz route returning HTTP 200.", plus "never hardcode keys" [7]. Audience: hackathon/workshop builders. DIRECT (authored rules). 4 Dec 2026. Full page.
2. **Brittle unstructured model output is a problem she engineers against.** Her event demo app forces `response_mime_type="application/json"` with a Pydantic `response_schema=PlanOutput` on `/api/plan` — teaching schema-validated Gemini output instead of parsing free text [7]. Audience: novices whose demos break on malformed responses. DIRECT (authored code). 4 Dec 2026. Full page.
3. **AI agents ship without runtime guardrails or least-privilege access.** Her DevFest 2026 workshop "AgentOps: Operationalize AI Agents on Google Cloud" frames a live agent that "currently lacks runtime guardrails and relies on over-privileged IAM permissions", then teaches Model Armor callbacks, Agent Identity IAM, BigQuery MCP scoping, Cloud Trace, and an automated red-team suite [8]. Audience: developers taking agents to production. DIRECT (authored README; the underlying codelab is Google's). Nov 2026. Full page.
4. **Enterprise agent-building is her current speaking theme.** The GDG Medan blurb for her 3 Oct 2026 talk "AI That Acts: Beyond Generative AI" promises "Real challenges in building AI agents in the enterprise" and lessons from real-world implementations [6]. Organiser-written, not her verbatim words; video content unread. ORGANIZATION. 3 Oct 2026. Full description.
5. **Practical, community-scale data/AI education is her standing priority.** BigDataX co-run since 2018 [2]; her demo prompt asks Gemini for "a practical, high-impact 3-step execution plan" [7]. INFERENCE from DIRECT sources [2][7]. If only the strong findings are wanted: items 1–3 are the load-bearing ones.

## Build opportunities

All ideas are my inferences motivated by cited evidence; none are stated judge preferences or claims about what wins.

1. **Poster-to-calendar community event capture.**
   - **Target user:** residents/community organisers who meet neighbourhood events as paper posters or forwarded photos, not links.
   - **Workflow:** photograph a poster → Gemini vision with structured output (`response_schema`, pattern per [7]) extracts a validated event card (title, date/time, venue, cost, contact) → confidence-gated confirmation screen flags low-confidence fields for human correction (guardrail pattern per [8]) → app emits a downloadable `.ics` file and shareable text.
   - **Evidence:** structured-output lab [7]; guard/red-team theme [8]; practical daily-life framing [7].
   - **Gemini contribution:** multimodal extraction from messy posters under schema constraint — not free-form chat.
   - **~4h MVP:** FastAPI (per her lab [7]) with `POST /api/extract`, Pydantic schema, `.ics` generation, static frontend, Cloud Run deploy following her published path [7].
   - **Demo moment (60–90s):** photograph a crumpled HDB poster live; the parsed card appears, one wrong date is caught by the human-confirm gate, tap → calendar file opens.
   - **Success criterion:** ≥8 of 10 varied posters yield a calendar event whose date/venue survive human check unedited.
   - **Feasibility risk:** stylised/low-light posters degrade extraction; the confirmation gate mitigates. More than a simple image analyser: output is schema-validated, confidence-gated, and drives a deterministic usable artifact.

2. **Household utility-bill usage twin.**
   - **Target user:** households trying to explain electricity/water bill swings without spreadsheets.
   - **Workflow:** photograph a bill → Gemini extracts usage, tariff, period into a schema-validated JSON record [7] kept client-side so the app stays stateless (her rule [7]) → code computes month-over-month deltas → Gemini writes a plain-language explanation plus one action under a "do not invent numbers — use the ledger" constraint.
   - **Evidence:** data-analytics background [2][3][5]; stateless-Cloud-Run and structured-output rules [7].
   - **Gemini contribution:** vision extraction of inconsistent bill layouts plus grounded explanation; arithmetic stays deterministic.
   - **~4h MVP:** FastAPI + Pydantic ledger, localStorage persistence, one vision call per photo, Cloud Run via her lab [7].
   - **Demo moment:** photograph two months of bills live; app reports "+23% kWh, ≈$18, likely cause: aircon" and one action, with numbers visibly sourced from the ledger.
   - **Success criterion:** extraction matches printed totals on 8 of 10 real bill photos; explanations never cite a number absent from the ledger.
   - **Feasibility risk:** bill-format variety and glare; allow manual correction. More than an image analyser: extraction feeds a persistent computed ledger and a grounded explanation.

3. **Prompt fire-drill: a pre-flight gate for builders' own apps.**
   - **Target user:** hackathon teams about to ship a Gemini feature with no guardrails — including this event's participants.
   - **Workflow:** paste a system prompt + sample input → Gemini classifies risks (PII, injection-prone wording, over-broad tool requests) under a strict `response_schema` [7] → app returns a hardened rewrite, a Model-Armor-category guard checklist (injection, sensitive data, harmful content, malicious URLs [8]), and canned adversarial inputs to re-run post-deploy.
   - **Evidence:** her red-team suite and guard callbacks [8]; "operationalize" framing [8]. Resonating with a judge is inference, not a stated preference.
   - **Gemini contribution:** schema-constrained risk classification and hardened-prompt rewriting, with deterministic pattern checks as a second layer.
   - **~4h MVP:** FastAPI `POST /api/audit`, Pydantic risk-report schema, copyable hardened prompt, Cloud Run per her lab [7].
   - **Demo moment:** paste an injected prompt live; the gate blocks it, shows the hardened version, and a "0 tokens spent on the attack" counter mirrors her lab's blocked-attack metric [8].
   - **Success criterion:** blocks 9 of 10 canned injection/PII probes while passing 8 of 8 benign prompts.
   - **Feasibility risk:** model-based classification can false-positive; deterministic layer plus curated probes keep the demo honest. Not a generic chatbot: it is a linter/gate with a measurable block rate.

## Confidence and gaps

- **Search engines broadly unavailable:** DuckDuckGo (HTML + browser), Google, Bing, Brave, Mojeek, Startpage, Yandex and public SearXNG instances all served CAPTCHAs/429s from this network on 4 Dec 2026; the official GDE directory page served no readable data [13]. Findings rest on direct fetches (event site, GitHub, raw files, YouTube metadata, Sessionize); relevant material may be missing.
- **LinkedIn contents unknown** — URL evidenced by [2]; page authwalled.
- **Current employer/role unverified for 2026** [3][5][6]; Sessionize bio undated and possibly stale.
- **No first-person 2026 quotes:** the Medan session page is a premiere listing [6]; her strongest direct statements are the authored repos [7][8].
- **"Singapore's first woman GDE"** is self-stated only [2].
- **Track assignment unknown:** the site lists prelims and finals panels but never maps judges to tracks [1].
- **Recommended validation question** (one, to a potential user such as a community organiser): "When you last organised or joined a neighbourhood event, how did the details reach you, and what did you personally do to avoid missing it?" — tests whether poster-capture (Idea 1) addresses recurring friction.

## Sources

1. JustBuildLah official event site — schedule, session title, finals judges, judging format. https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ — fetched 4 Dec 2026; full page.
2. Divya Gehlot speaker profile @ Sessionize — tagline, bio, LinkedIn link. https://sessionize.com/divya-gehlot — fetched 4 Dec 2026; full page (browser-rendered).
3. "In the Cloud: How To Become A Cloud Engineer", Google Developers Space, streamed 24 Nov 2020 — description: J&J Solutions Lead, GDE GCP Data & Analytics, BigDataX. https://www.youtube.com/watch?v=8l5Z2oZdAS0 — fetched 4 Dec 2026; full description.
4. "Why Data Analytics is Crucial For Your Business | La Kopi @ Developers Space", Google Developers Space, 21 Aug 2022 — description: "Divya Gehlot Mishra", Analytics Development Lead, GDE, WTM Ambassador. https://www.youtube.com/watch?v=XFu_F2GXXD0 — fetched 4 Dec 2026; full description.
5. "Google I/O Extended 2021 | GDG Cloud KL", 23 Jul 2021 — description: Analytics Development Lead @ Johnson & Johnson; Vertex AI session. https://www.youtube.com/watch?v=Sv_PRWP4QoQ — fetched 4 Dec 2026; full description.
6. "Road to DevFest Medan 2026: AI That Acts — Beyond Generative AI", GDG Medan, premiered 3 Oct 2026 — description: GDE - Cloud & Data and Analytics Development Lead. https://www.youtube.com/watch?v=oq1s5H4zuX8 — fetched 4 Dec 2026; full description.
7. DivyaGe/justbuildlah-gemini-planner (created 4 Dec 2026) — README lab guide; `justbuildlah-demo/main.py` (`response_schema=PlanOutput`); `GEMINI.md`/`CLAUDE.md` deployment rules. https://github.com/DivyaGe/justbuildlah-gemini-planner — fetched 4 Dec 2026; full files.
8. DivyaGe/devfest2026-agentops (created 22 Nov 2026) — "Operation ShieldWall" README; `agent/guards/model_armor_guard.py`; `scripts/red_team_tests.py`. https://github.com/DivyaGe/devfest2026-agentops — fetched 4 Dec 2026; full files.
9. DivyaGe/GoogleCloudNextWorkshop25 (GitHub). https://github.com/DivyaGe/GoogleCloudNextWorkshop25 — metadata fetched 4 Dec 2026.
10. DivyaGe/BuildWithAIWorkshop (GitHub). https://github.com/DivyaGe/BuildWithAIWorkshop — metadata fetched 4 Dec 2026.
11. Divya-Gehlot (GitHub, empty profile) — disambiguation only, 4 Dec 2026. https://github.com/Divya-Gehlot
12. divyagehlot31 (GitHub, unrelated student profile) — disambiguation only, 4 Dec 2026. https://github.com/divyagehlot31
13. Google Developer Experts directory — fetched 4 Dec 2026; data not readable without the app runtime. https://developers.google.com/community/experts/directory
