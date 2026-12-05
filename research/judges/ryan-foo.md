# Ryan Foo

**Retrieved:** 4 December 2026. **Official event role:** Prelims judge (4:00–5:00 pm), JustBuildLah with Gemini 4 for Everyone, 5 December 2026, Google Singapore (Level 3, 80 Pasir Panjang Rd); listed as "Ryan Foo Go-to-Market, Hud AI, YC 2025" [1]. The event does not map prelims judges to tracks.
**Identity confidence: low-to-medium.** HUD as a YC 2025 (W25) company is verified; the specific person Ryan Foo at HUD could not be resolved to an exact public profile, so this dossier researches the company's public priorities rather than a possibly-wrong individual. No verified personal LinkedIn URL is claimed here.

## Identity and public profiles

- **Event listing (only first-party statement about the person):** "Ryan Foo Go-to-Market, Hud AI, YC 2025" in the prelims judges list; no profile links for any judge [1].
- **The company, independently verified:** HUD is the YC W25 startup behind hud.ai, "the platform for building RL environments and evals", and DataVendor, "the data marketplace, where AI labs buy training and evaluation data from the companies and people who create it" (LinkedIn bio; 3,053 followers) [2][4] — matching the event's "Hud AI, YC 2025".
- **Company profiles:** hud.ai (site, /careers, /blog) [3]; LinkedIn [4]; X @hud_evals [5]; GitHub org hud-evals [3].
- **Ryan Foo is not a listed founder.** YC names Jay Ram (Founder/CEO), Lorenss Martinsons (Co-CEO), Parth Patel (Founder/CTO) [2]; the listed "Go-to-Market" role is consistent with staff employment.
- **LinkedIn resolution — unresolved.** No engine or directory surfaced a profile linking any "Ryan Foo" to HUD (checked Google via Startpage, DDG, Bing, Brave, Qwant, Yandex, Mojeek, ZoomInfo's public directory). Two Singapore same-name profiles exist, documented as *unverified candidates only*:
  - **linkedin.com/in/ryfo** — page title/meta "Ryan Foo - KPay Group", NUS, Singapore (snippet-level access) [11]; a public post of 12 Sep 2023 reads "I'm excited to announce that I have joined Carta as a Go-To-Market Strategy Intern!" [12]. Profile type (Singapore, GTM track) fits the stated role, but no public page connects it to HUD, and the displayed employer (KPay) conflicts with the event listing. Not confirmed.
  - **linkedin.com/in/ryanmyfoo** — "game designer, software engineer, researcher, investor and writer", Sonzai Labs, Yale-NUS [13]; he *liked* a HUD DataVendor post, but his history does not match a GTM role. Not confirmed.
- **Conflict:** the event listing vs. the closest candidate's displayed employer (KPay) cannot be reconciled from public data as of retrieval, so findings below are attributed to HUD, not to Ryan Foo personally.

## Evidence of problems and priorities

No authored public statement by Ryan Foo was found, so **no evidence is DIRECT**. Findings are ORGANIZATION-class (HUD first-party) plus flagged inference; they are not his personal pain points.

1. **ORGANIZATION — The AI data market is wasteful.** "about 90% of what labs buy today never makes it into a model" (Series A announcement, 30 Jun 2026: $16M led by Standard Capital; 1.3M+ task runs, 50+ businesses on platform) [6]. Who experiences it: AI labs and data vendors. Access: full page.
2. **ORGANIZATION — Buyers and sellers lack QA capacity.** Frontier labs built internal tooling for checking tasks; "Most teams buying or building data don't have the same capacity", so "Good QA is important for vendors to ensure their samples will be accepted, and for buyers to avoid wasted compute" (recap of co-founder Parth Patel's SGLang Summit 2026 talk, 30 Nov 2026) [7]. DataVendor operationalises this: listings are screened so "the listing text doesn't contain credentials or personal information, such as emails or phone numbers", then earn a "DV quality certified" badge; 4,000+ vendors and 50,000+ assets pre-beta [8]. Access: full pages.
3. **ORGANIZATION — Frontier models fail at judgment under uncertainty.** Top-MC (with Toptal, 30 Nov 2026) scored nine frontier models; none exceeded 58% overall, and the recurring failure was "recommendations with greater confidence than the findings justified". Gemini 3.8 Flash ranked lowest (31.3%) [9] — dated evidence about an older Gemini, but notable for a Gemini hackathon. Access: full page.
4. **ORGANIZATION — Authoring and pricing good tasks is hard.** "A good frontier task sells for anywhere from about $400 to $10,000 or more", and must teach a missing skill, look like real work, and be hard "because the work is hard" without reward hacking [7]. Sellers need help meeting buyers' bars. Access: full page.
5. **INFERENCE — A Singapore-focused GTM motion is being built.** HUD lists 13 open GTM roles, heavily Singapore-based (SDR – Singapore, Outbound AE – Singapore, GTM Associate – Singapore, Customer Operations Lead, BD Lead, GTM Lead Commercial Partnerships, CMO, Marketing & Events Lead) [3][10]. A GTM person at HUD in Singapore plausibly works on APAC vendor onboarding and outbound. Inference about the role's shape, not personal priorities.

## Build opportunities

All ideas are hypothetical (inference), motivated by HUD's published priorities; suitable for Prompt Builders (novice, Gemini from scratch, Cloud Run, open source). No claim about private judge preferences.

1. **"Rubric-to-Eval": turn a work task into a graded mini-benchmark.**
   - *Target user:* professionals who repeat a judgment task (e.g., triaging refund requests, reviewing supplier quotes).
   - *Input → action → output:* user pastes a task description plus one good and one flawed sample → Gemini generates a task spec, a weighted scoring rubric as strict JSON, and a judge prompt → the app grades a submitted sample via Gemini-as-judge, scoring math in code → scorecard with pass/fail, per-criterion reasons, disagreement flag → Cloud Run, open source.
   - *Evidence:* HUD's core loop, "Encode your expertise into environments to train and evaluate models" [3]; Top-MC's rubric-evaluated memos [9]. *Gemini contribution:* schema-constrained rubric generation and structured judge output (JSON mode).
   - *~4-hour MVP:* one Cloud Run service, form UI, two Gemini calls, local JSON storage. *Demo moment:* paste a refund-triage SOP, show the rubric, grade two pre-planted samples live with visible verdicts.
   - *Success criterion:* the judge separates 2 good from 2 subtly flawed planted samples with ≥80% rubric agreement, live.
   - *Why more than a chatbot:* fixed pipeline producing structured artifacts (rubric JSON, scorecard) with deterministic scoring in code. *Feasibility risk:* verbose/drifting rubrics; mitigate with response schemas and few-shot examples.

2. **"Listing Prep QA": pre-flight checker for datasets or document archives being prepared to sell or license.**
   - *Target user:* SMEs/individuals with archives (support chats, ops logs, codebases) considering selling data or using it safely with AI.
   - *Input → action → output:* user pastes a small sample → Gemini flags PII/credentials (emails, phones, API keys), infers schema and domain tags, drafts an honest listing description plus QC checks and license questions → readiness report (risk list, redacted preview) → Cloud Run, open source.
   - *Evidence:* DataVendor's mandatory "credentials or personal information" screening and certification badge; 50,000+ assets [8]; HUD hires a "Research Engineer, Privacy and Anonymization" [3]. *Gemini contribution:* high-recall PII/credential detection on messy text, schema inference, listing drafting.
   - *~4-hour MVP:* paste-text-only; pair Gemini flags with exact regex checks so emails/phones are code-verified. *Demo moment:* paste 30 fake support-chat rows → PII highlighted with severity, plus a generated buyer-ready listing and quality-evidence summary.
   - *Success criterion:* catches ≥90% of 10 planted PII items with zero false positives on a clean control sample.
   - *Why more than a simple analyser:* multi-stage pipeline (detect → redact → draft → certify-style report) mixing model judgment with deterministic checks. *Feasibility risk:* PII false negatives; keep scope to text with a regex backstop.

3. **"Confidence Calibrator": overclaim critic for recommendation memos.**
   - *Target user:* analysts, students, consultants writing recommendations from incomplete evidence.
   - *Input → action → output:* paste a short memo plus supporting notes → Gemini extracts claims, scores each claim's evidence support, flags overconfident wording → claim table (claim / evidence / verdict) and a rewritten hedged memo.
   - *Evidence:* Top-MC's recurring failure — "recommendations with greater confidence than the findings justified" [9]. *Gemini contribution:* structured claim extraction and evidence-support classification.
   - *~4-hour MVP:* single Cloud Run endpoint, fixed claim-extraction prompt, rendered claim table. *Demo moment:* before/after on one memo; three planted overclaims caught, grounded claims unflagged.
   - *Success criterion:* flags ≥3 of 4 planted overclaims, no flags on grounded claims.
   - *Why more than a chatbot:* structured claim-level audit with a fixed rubric and table output. *Feasibility risk:* model self-agreement bias; use separate generation and critique calls.

## Confidence and gaps

- **No direct statements.** Nothing authored by Ryan Foo was found; every problem above is HUD-organizational and should not be attributed to him.
- **Identity gap.** The judge's exact LinkedIn URL is unknown; both same-name candidates are unverified [11][13], and the strongest candidate's profile still shows KPay Group [11].
- **Access limitations.** Most search engines (Google, DDG, Bing, Brave, Qwant, Yandex, Mojeek, Ecosia, Startpage) served bot-challenges or stale results from this network; LinkedIn activity/people tabs are login-walled. Absence of evidence is partly an access artifact; a logged-in LinkedIn search (out of scope here) would likely resolve identity quickly.
- **Staleness.** in/ryfo's displayed employer may lag an employment change; hud.ai was intermittently rate-limited during retrieval, though all cited pages were read in full.
- **One validation question** (for a potential user, not the judge): "If you had years of client work on your drives, what would most stop you from licensing it to an AI lab — privacy, pricing, or the effort of preparing it?" — tests the seller problem behind Build #2.

## Sources

Retrieved 4 December 2026 unless noted; "full" = whole page read, "snippet" = search-result or meta snippet only.

1. JustBuildLah participant guide — judges, date/venue, format. https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ — full.
2. Y Combinator — HUD company page (W25, founders, description). https://www.ycombinator.com/companies/hud — full (reader proxy).
3. HUD website — homepage and careers. https://www.hud.ai/ · https://www.hud.ai/careers — full.
4. LinkedIn — HUD company page. https://www.linkedin.com/company/hud-evals/ — public page, full.
5. X — @hud_evals. https://x.com/hud_evals — public profile, full.
6. HUD blog — "Announcing HUD's $16M Series A", 30 Jun 2026. https://www.hud.ai/blog/announcing-16m-series-a — full.
7. HUD blog — "RL Environments and the State of the Data Market", 30 Nov 2026. https://www.hud.ai/blog/rl-environments-and-the-state-of-the-data-market — full.
8. HUD blog — "DataVendor is now in public beta", 11 Nov 2026 (launch 22 Oct 2026). https://www.hud.ai/blog/datavendor-public-beta — full.
9. HUD/Toptal — "Top-MC Benchmark Released…", 30 Nov 2026. https://www.hud.ai/blog/top-mc-press-release — full.
10. Work at a Startup — HUD jobs incl. Singapore GTM roles. https://www.workatastartup.com/companies/hud — full.
11. LinkedIn — Ryan Foo, KPay Group/NUS — snippet; candidate identity NOT confirmed. https://sg.linkedin.com/in/ryfo
12. LinkedIn post — Ryan Foo, Carta GTM Strategy Intern, 12 Sep 2023. https://www.linkedin.com/posts/ryfo_carta-equityforall-createmoreowners-activity-7107232390636339200-0hvz — full.
13. LinkedIn — Ryan Foo, Yale-NUS/Sonzai Labs — full; candidate identity NOT confirmed. https://sg.linkedin.com/in/ryanmyfoo
