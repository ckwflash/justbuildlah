# Oleg Kurochka

Retrieved: 2026-12-04 (UTC). **Official event role:** the JustBuildLah with Gemini 4 site lists him as a prelims judge (4:00–5:00 pm), "Oleg Kurochka Senior Product Manager, Airwallex" [1]. No profile links and no judge–track mapping are published. **Identity confidence: high** — the event-listed name and role match self-authored LinkedIn and X profiles, with no conflicting candidates found.

## Identity and public profiles

- **LinkedIn:** `https://sg.linkedin.com/in/olegkurochka`. The profile body sits behind LinkedIn's anonymous authwall; the self-authored "About" is known from a search-index snippet: "I am a Senior Product Manager at Airwallex, overseeing the Ecosystem team", citing 2x YoY growth at YouBiz (YouTrip's B2B product) and a 20% ops-cost cut via internal automation [2]. His public posts under the same handle render without login and were read in full [3][4][5][6].
- **X:** `https://x.com/oleg_kurochka` — bio "Early stage start ups and product. Product Manager (Ecosystem) at @Airwallex", Singapore, 288 posts; full page anonymously accessible [7]. Minor conflict: X says "Product Manager", LinkedIn and the event say "Senior" — the X bio is likely unupdated; either way the role is self-verified beyond the event listing.
- **Medium:** `https://medium.com/@olegkurochka` (HTTP 403 to anonymous fetch; snippets only): bio mentions supply chains and product management; article titles include moving "from law into tech & early-stage startups" and a Flexport/supply-chain essay [8].
- **Career corroboration (snippet-level, third-party):** ZoomInfo lists him in Singapore, PM at YouTrip, "Previously … Product Manager at Portcast", with stints at Entrepreneur First, LSE, and law firms [9]; me.sh repeats the arc [10]; a 2022 Portcast job posting names him with the headline "Product @ Airwallex (Ecosystem)" [11]. A GitHub account `github.com/ukurochka` ("Kurochka Oleg") exists but has zero repos and no activity since 2017 — **plausible but unverified** [12]. Same-name personal accounts (Instagram, Facebook, a Singapore BJJ listing) were noted for identity only, not as work evidence.
- **Career timeline (from post dates, Sources 3–6, 11, 13):** law background (LSE) → Entrepreneur First (2018) [13] → Portcast PM, supply-chain AI (2022) [11] → YouTrip/YouBiz B2B PM [2][9] → Airwallex Ecosystem Product Team, ≈ 2025-09-10 [3].

## Evidence of problems and priorities

Access levels: "full" = read anonymously in full; "snippet" = search snippet only. Post dates are page `Published Time` where present, else estimated from activity-ID timestamps (noted).

1. **Billing/finance stacks are fragmented for globally-scaling founders.** Who: founders and operators of fast-growing global businesses. His framing: "you open 7 tabs: old billing tool, payment processor, 3 bank accounts, tax portal, and spreadsheets (that have spreadsheets)"; the post adds usage-based pricing causing chaos and FX fees eating margins (paraphrase), ending with Airwallex Billing as the fix. **DIRECT**, LinkedIn, 2026-05-28, full [4].
2. **Accounting software is built for accountants, not the business.** Who: SMB founders forced to fit the business to the tool. After "the last 12 months connecting AWX to 20+ accounting products": "Most of them were built for accountants. They bring the rules and the habits." He also amplifies T:0 (AI-native finance, since acquired by Airwallex [14]) on the theme that businesses shouldn't wait for month-end to know where they stand (paraphrase). **DIRECT** + **ORGANIZATION** (t0.ai: "The numbers arrived in a PDF, already weeks out of date"), X profile, 2026-12-04, full; t0.ai, 2026-09-01, full [7][14].
3. **Reconciliation runs on manual exports and spreadsheets — slow, error-prone.** Who: finance teams reconciling multi-currency transactions into local books. His announcement: "We just released direct Airwallex x Pennylane integration to help customers streamline their accounting reconciliation processes"; Airwallex's copy says teams "had to rely on manual exports and spreadsheets" and now get transactions "automatically reconciled and categorised, saving you hours each week"; an X post on the Dynamics 365 integration ends "No more CSVs. No more custom scripts." **DIRECT** + **ORGANIZATION**, LinkedIn ≈ 2025-12-16, full [5]; Airwallex pages, full [15]; X, full [7].
4. **Month-end latency: decisions on stale numbers.** Who: startup founders making spend/hiring calls without current financials; core pitch of T:0, which he promoted on his own profile ("clean context from day zero" theme, paraphrase). His amplification: **DIRECT**; the essay: **ORGANIZATION** [7][14].
5. **Earlier priorities: supply-chain exceptions and ops automation.** Who (then): logistics companies. As Portcast PM: "utilise AI to predict ETAs and manage exceptions across your supply chain" (2022, snippet) [11]; the 20% YouBiz automation claim [2]. **DIRECT**, snippet access; background, not current pain.

Findings 1–3 are strong, recent, and directly authored; 4–5 are supporting context.

## Build opportunities

All ideas are **INFERENCE — hypothetical products motivated by cited evidence**. No claim that the judge wants them or that any idea wins. They fit the novice track: solo/pair, ~10:45–15:30 window, Gemini from scratch, Cloud Run, open-source, 3-minute demo.

### Idea 1 — "Close-lite": an always-on mini financial close for tiny teams
- **Target user:** freelancers/small SMBs (2–10 people) paid in 2+ currencies, no accountant on call.
- **Workflow:** Input: 2–3 bank-statement CSVs plus invoice PDFs/screenshots. Action: Gemini extracts line items, normalizes currencies, categorizes, and cross-matches payments to invoices; a rules layer (not the model) flags duplicates, unmatched rows, and hidden fee lines, each flag showing its source evidence. Output: a one-page plain-language "where the money stands" brief plus an exportable punch-list of unreconciled items.
- **Motivating evidence:** #2 (tools built for accountants) [7]; #3 ("No more CSVs") [7][15]; #4 (don't wait for month-end) [14].
- **Gemini contribution:** multimodal extraction from PDFs/screenshots, structured-JSON categorization with confidence, and a written explanation per flag. The deterministic matching/flagging layer makes it more than a chatbot or simple image analyser — image understanding is only the intake valve.
- **~4-hour MVP:** Cloud Run app; CSV parser + Gemini structured output; ~10 seeded docs with 3 planted problems; HTML brief; open-source repo with the seed set.
- **Demo moment (60–90 s):** drop in one messy folder → the brief appears with two flags, each explained ("Invoice #231 appears twice; this payment carries a 2.9% FX line the invoice didn't show").
- **Success criterion:** ≥ 90% of planted discrepancies flagged with a correct explanation on the seeded set.
- **Key risk:** hallucinated matches — mitigate by showing source evidence per claim and letting the rules engine, not the model, decide flags.

### Idea 2 — "Fee leaks": FX/fee leakage auditor for cross-border freelancers
- **Target user:** Singapore freelancers/small exporters invoicing foreign clients.
- **Workflow:** Input: a payments CSV or forwarded payment-confirmation emails. Action: Gemini extracts amount/currency/rail per payment; the app compares each to the mid-market rate (public FX API) and estimates spread+fee loss per client. Output: ranked leakage table plus one suggested change per client (e.g., "invoice in SGD").
- **Motivating evidence:** #1 (FX fees eating margins) [4]; his YouTrip multi-currency background [2][9]; Airwallex FX framing [15].
- **Gemini contribution:** extraction from unstructured payment confirmations plus written, specific remediation notes. More than a dashboard: it quantifies a named loss from messy documents and prescribes an action.
- **~4-hour MVP:** single Cloud Run service, CSV paste-in, Gemini extraction to JSON, one public FX endpoint, ranked HTML report.
- **Demo moment:** paste a fake year of mixed-currency payments → the top offender highlighted with the exact dollar figure lost and the invoice-currency fix.
- **Success criterion:** detects 100% of seeded hidden fee lines, each estimated within ±5% of ground truth.
- **Key risk:** fee-model simplification; FX-API availability at the venue — cache rates at build time.

### Idea 3 (weaker) — shipment-delay explainer for small importers
- **Target user:** hobby/small importers. **Workflow:** pasted carrier status emails → Gemini normalizes a timeline, separates known facts from boilerplate, drafts the customer update → timeline + ready-to-send message + exception list. **Motivating evidence:** #5 [11] — older, snippet-level, and without live carrier APIs "prediction" collapses into summarization. **Success criterion:** 8/10 pasted emails mapped to the correct timeline. **Key risk:** modest wow factor. Ideas 1–2 better match his current, evidenced priorities.

## Confidence and gaps

- **LinkedIn profile body** not accessible anonymously (authwall): "About" exists only as a snippet of unknown crawl date; full experience list unverified [2]. **Medium** 403 to anonymous fetches; bio and titles only [8]. **ZoomInfo** captcha-walled and stale (still lists YouTrip) [9]. **X** shows only recent posts [7]. **No public talks, podcasts, or panels found**; priorities are inferred from his writing only.
- **Track assignment unknown:** the event publishes prelims/finals rosters but no judge–track mapping; nothing here claims he reviews the Prompt Builders track.
- Same-name noise (an inactive Ukrainian GitHub account, an Igor Kurochka on Medium) was deliberately not conflated.
- **One validation question** for a potential Idea-1 user: "Walk me through the last time you matched your bank exports to your invoices — which step took longest, and what broke?"

## Sources

1. JustBuildLah event site — judges list (full, accessed 2026-12-04): https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/
2. LinkedIn profile "About" via search snippet (snippet only; authwall direct; crawl date unknown): https://sg.linkedin.com/in/olegkurochka
3. LinkedIn post — joining Airwallex Ecosystem team (full guest page; date ≈ 2025-09-10 from activity-ID timestamp; page shows "1y"): https://www.linkedin.com/posts/olegkurochka_airwallex-lifeatairwallex-fintech-activity-7371355036527833088-JKgL
4. LinkedIn post — AWX Billing / 7-tab billing fragmentation (full page, Published 2026-05-28): https://www.linkedin.com/posts/olegkurochka_be-a-founder-with-global-ambitions-product-activity-7465811031257395203-1F-N
5. LinkedIn post — Airwallex × Pennylane integration (full page; ≈ 2025-12-16 from activity-ID timestamp): https://www.linkedin.com/posts/olegkurochka_airwallex-x-pennylane-activity-7406682048381227008-rJNO
6. LinkedIn post — commentary on Airwallex's $100M→$1B ARR story (full page, Published 2025-12-08; company storytelling share, used for tone only): https://www.linkedin.com/posts/olegkurochka_airwallex-fintech-hypergrowth-activity-7403943969044557824-mYbd
7. X profile @oleg_kurochka (full page, accessed 2026-12-04; post dates not shown): https://x.com/oleg_kurochka
8. Medium profile + article titles (snippets only; direct access 403): https://medium.com/@olegkurochka
9. ZoomInfo profile (snippet only; captcha direct; stale — lists YouTrip): https://www.zoominfo.com/p/Oleg-Kurochka/2731397011
10. me.sh aggregator profile (snippet only): https://me.sh/profile/oleg-kurochka
11. Portcast-era LinkedIn posts (snippets; ≈ 2022 from activity-ID timestamps) and Portcast job posting naming him: https://www.linkedin.com/posts/olegkurochka_ai-supplychain-portcast-activity-6905135124912971776-6U4p ; https://sg.linkedin.com/jobs/view/senior-frontend-engineer-at-portcast-2557437077
12. GitHub account (full API data, accessed 2026-12-04; same-name, unverified): https://github.com/ukurochka
13. LinkedIn post re: Entrepreneur First (snippet; ≈ 2018-10 from activity-ID timestamp): https://www.linkedin.com/posts/olegkurochka_entrepreneur-first-the-company-builder-backed-activity-6457483381298032640-7ANN
14. t0.ai blog "T:0 has Arrived" (full page, Published 2026-09-01; ORGANIZATION; states T:0's acquisition by Airwallex): https://t0.ai/blog/t0-has-arrived
15. Airwallex Billing launch blog (full page, Published 2026-05-27) and Airwallex × Pennylane integration page (full, accessed 2026-12-04) — ORGANIZATION: https://www.airwallex.com/global/blog/introducing-airwallex-billing-flexible-billing-solutions ; https://www.airwallex.com/en-eu/integrations/pennylane

Search note: DuckDuckGo, Google, Bing, Brave, and Mojeek all served bot challenges to direct fetches from this network; results came via an anonymous reader proxy (r.jina.ai) plus the GitHub public API. Search snippets are labelled snippet-level wherever used.
