# Parantak S

Retrieved: 2026-12-04 (all searches and page fetches on this date, UTC).
Official event role: prelims judge (4:00–5:00 pm), listed as "Parantak S Research Engineer, Exa" on the JustBuildLah with Gemini 4 judges page [1]. The page pools prelims judges and does not assign individuals to the Prompt Builders vs Technical Developers tracks.
Identity confidence: **medium-high** — event role and employer corroborated by a public LinkedIn snippet; a pre-Exa research track (2020–2023) linked by rare-name evidence, with no single source stating the link; inferences marked.

## Identity and public profiles

**Role.** Event-listed: "Research Engineer, Exa" [1]. Independently, a DuckDuckGo-indexed LinkedIn snippet titled "Parantak S. - Exa" shows "Experience: Exa · Education: Birla Institute of Technology and Science, Pilani · Location: Singapore" [2]. They agree. The LinkedIn body is authwalled, so the snippet is discoverability-level evidence only.

**Exact LinkedIn URL:** `https://sg.linkedin.com/in/singh-parantak` (canonical `https://www.linkedin.com/in/singh-parantak`) [2]. No personal site, X/Twitter, or blog posts by him surfaced on 2026-12-04.

**GitHub:**
- `https://github.com/parantak` — display name "Parantak Singh", location "Vasco Da Game, Goa" [sic], 2020-era repos; his `decepticonlp` copy relates to the BITS Goa SforAiDl lab [3].
- `https://github.com/parantak-exa` — joined May 2026, empty profile; the handle couples the name to Exa [4].
- Commits under "Parantak Singh" in `SforAiDl/decepticonlp`, May 2020 (contributor; e-mail deliberately omitted) [5].

**Research corpus (likely same person; medium-high, chain-inferred):**
- ACL Anthology author page "Parantak Singh" — LESA, EACL 2021, claim detection [6].
- A*STAR CFAR publications list — "Learning to Learn: How to Continuously Teach Humans and Machines", ICCV 2023, Parantak Singh first author among CFAR/NUS/Harvard co-authors [7][8].
- Semantic Scholar (id 2047396769) — 7 papers, 69 citations, h-index 4: LESA (EACL 2021), DESYR (CIKM 2021), DISMISS (ICWSM 2022) [9], "Investigating Depression Semantics on Reddit" (ICONIP 2021), Learning to Learn (ICCV). Caution: same-name merging is possible; the 2023 "Multilingual Models for Checkworthy Social Media Posts Detection" in that record has a Bosch/TU-Darmstadt author group and **cannot be confirmed as the same person**.
- Google Scholar (`CcX6k-EAAAAJ`) — self-set affiliation "Machine Learning Engineer, ByteDance" [10]; likely stale versus the Exa role.
- ZoomInfo result "Parantak Singh - A*STAR" [11] — snippet only, anonymous access denied. OpenReview `~Parantak_Singh1` exists but is captcha-walled [12].

**Why medium-high:** "Parantak S." is rare; LinkedIn education (BITS Pilani) matches the Goa GitHub identity (BITS Pilani's Goa campus is at Vasco Da Gama) [2][3]; Singapore residence matches the CFAR/ByteDance-SG timeline and Exa's first Asia office [13]; `parantak-exa` joined May 2026, matching Exa's Singapore hiring window [4]. **Conflicts:** two LinkedIn profiles share the name [2]; Scholar/ZoomInfo affiliations (ByteDance, A*STAR) predate Exa; the Bosch-group paper may be a different author. The dossier stops at verified facts rather than researching the wrong person.

## Evidence of problems and priorities

No first-person (DIRECT) statements by the judge were found publicly on 2026-12-04 — no posts, interviews, or talks surfaced. Entries below are co-authored published work and first-party team material, classified ORGANIZATION. Co-authorship evidences problems he chose to work on; it does not establish today's personal pain points.

1. **Claims are hard to detect reliably in noisy online text.** LESA (EACL 2021) frames claim detection in argument mining, citing syntax/context divergence across distributions and "unavailability of labeled unstructured text for experimentation"; it builds a "source-independent generalized model" [6]. Who: teams doing verification work. Date: 2021. Access: full page (PDF blocked this session). Classification: ORGANIZATION.
2. **Structured data extraction from social text is manual and slow.** DISMISS (ICWSM 2022) builds a database of influential Indian Twitter accounts, "snowballed" through friend networks and "verified manually" via iterative annotation [9]. Who: social-computing researchers; any team structuring messy social text. Date: 2022. Access: full page (arXiv). Classification: ORGANIZATION.
3. **Task order (curriculum) changes outcomes for human and machine learners; forgetting is the enemy.** The ICCV 2023 paper targets "maximizing knowledge transfer from earlier to later tasks, while also minimizing forgetting of learned tasks", finds "curriculum consistently influences learning outcomes" for humans and machines, and proposes a Curriculum Designer algorithm [7][8]. Who: learners, educators, ML practitioners. Date: ICCV 2023. Access: full page (CVF + CFAR). Classification: ORGANIZATION (first-author paper).
4. **Language models need robustness monitoring, not just training.** DecepticoNLP (BITS Goa SforAiDl lab) is "Robustness Monitoring and Adversarial Debugging of NLP models"; he contributed code in May 2020 [3][5]. Who: ML engineers shipping language features. Date: 2020. Access: full page. Classification: ORGANIZATION (student-lab project; contributor).
5. **Search quality for AI agents must be measured, and extraction token-efficient.** Exa (current employer) grades results by passing "each (query, result) pair to an LLM grader, which independently evaluates the relevance and quality" [14], and its March 2026 Singapore office is "focused on core engineering for our retrieval stack" [13]. Who: developers building retrieval-augmented apps. Dates: May 2025 / Mar 2026. Access: full pages. Classification: ORGANIZATION — the employer's agenda, **not** the judge's personal statements; it suggests the professional lens he brings, nothing stronger.

## Build opportunities

All ideas are **INFERENCE** — hypothetical products motivated by cited evidence; no claim about what wins or what the judge prefers. Banned categories avoided; the corpus's depression-semantics paper exists, but mental-health tooling is off the table.

1. **Forward Check — claim-level verifier for group-chat forwards.** Target user: people checking dubious forwards before resharing. Input → action → output: paste message text or screenshot → (a) Gemini extracts atomic checkable claims as structured JSON; (b) grounded web search (Gemini + Google Search grounding, or Exa's search API) fetches 2–4 sources per claim; (c) Gemini grades each claim against its sources, mirroring Exa's (query, result) LLM grading [14] → per-claim cards: supported / contradicted / unverifiable, with citations and one-line reasons. Evidence: E1 [6], E5 [14]. Gemini contribution: claim splitting, evidence adjudication, verdict explanations. ~4-hour MVP: single-page app on Cloud Run; paste + upload; fixed 20-claim test set with pre-labelled ground truth. Demo moment (60–90 s): paste a real viral forward, watch claims split out, one card flips to "contradicted" with a visible citation, one honestly lands "unverifiable". Success criterion: ≥ 80 % of the 20 claims get correct, cited verdicts in ≤ 60 s end-to-end. Key risk: hyper-local claims yield thin evidence — mitigated by making "unverifiable" first-class and requiring quoted evidence. More than a generic chatbot or image analyser: it is a multi-stage extraction → retrieval → graded-adjudication pipeline with structured per-claim output; OCR is incidental, not the product.
2. **Triage-in-a-Paste — community chatter to prioritized issue list.** Target user: admins of resident networks, clubs, volunteer groups buried in chat exports and survey text. Input → action → output: paste/upload a chat or survey export → Gemini extracts actionable issues (issue, place/who, urgency, requested action) via structured output, merges near-duplicates by embedding similarity, clusters them, drafts one reply per cluster → prioritized list with counts, per-cluster drafts, CSV export. Evidence: E2 (manual annotation is the bottleneck) [9]; E3's human-teaches-machine split [7]. Gemini contribution: structured extraction, clustering rationale, reply drafting. ~4-hour MVP: paste box + JSON schema + table view on Cloud Run; seed a 30-item synthetic log with 8 ground-truth issues. Demo moment: dump a 200-line messy export; a clean prioritized board appears with duplicates merged in under 30 s, side-by-side with the raw text. Success criterion: ≥ 90 % of the 8 seeded issues recovered and correctly clustered, zero invented issues. Key risk: over-merging distinct complaints — keep human-in-the-loop un-merge. More than a dashboard: it is extraction → dedupe → cluster → prioritize over raw text, replacing manual labeling work DISMISS documents; the board is only the output artifact.
3. **Pathfinder — prerequisite-aware study sequencer.** Target user: self-studiers who cannot tell what to learn next. Input → action → output: paste a topic list or syllabus plus a 5-question placement quiz → Gemini builds a prerequisite graph (structured JSON), topologically orders it, inserts spaced-review slots (echoing "minimizing forgetting" [7]), generates micro-quizzes per node → an ordered path with a daily set that reorders after each attempt. Evidence: E3 — task order shapes outcomes for humans and machines; the paper proposes an algorithmic Curriculum Designer [7][8]. Gemini contribution: graph construction, quiz generation, re-planning from quiz results. ~4-hour MVP: one curated 20-topic subject (e.g., Python basics), quiz loop, Cloud Run. Demo moment: fail two quiz questions live; the path reshuffles, inserting a review node, with the triggering prerequisite edge highlighted. Success criterion: generated ordering matches an expert-ordered 20-topic list ≥ 80 %; every seeded wrong answer triggers a correct reshuffle. Key risk: graph quality varies by subject — scope the MVP to one curated subject. More than a study chatbot: it is constraint satisfaction and scheduling (topological order + spaced review driven by quiz evidence), not a flashcard list.

## Confidence and gaps

- **LinkedIn is snippet-level only** — the profile body is authwalled; no logged-in access was used [2].
- **No DIRECT statements** — all problem evidence is co-authored or employer material; "judge cares about X" beyond that is unsupported.
- **Same-name conflation risk** — two LinkedIn profiles share the name [2]; Semantic Scholar may merge authors [9]; the Bosch-group 2023 paper is unconfirmed; ZoomInfo denied access, OpenReview is captcha-walled [11][12]; GitHub search was rate-limited mid-session.
- **Track assignment unknown** — the event page does not map prelims judges to tracks [1].
- **Stale affiliations** — Scholar's "ByteDance" [10] and ZoomInfo's "A*STAR" [11] predate the Exa role.
- **One validation question** (for a target user of idea 1): "Think of the last message you almost forwarded in a group chat — what did you do to check it, and where did you give up?"

## Sources

All accessed 2026-12-04.

1. JustBuildLah with Gemini 4 — judges page (prelims pool). https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ — full page; no judge profile links.
2. LinkedIn profile "Parantak S. - Exa" — https://sg.linkedin.com/in/singh-parantak — DuckDuckGo-indexed snippet (discoverability-level; direct access authwalled).
3. GitHub profile `parantak` — https://github.com/parantak — full page.
4. GitHub profile `parantak-exa` — https://github.com/parantak-exa — full page; empty account.
5. Commits by Parantak Singh in `SforAiDl/decepticonlp`, May 2020 — https://github.com/SforAiDl/decepticonlp/commits?author=parantak — via GitHub REST read.
6. ACL Anthology author page: Parantak Singh (LESA, EACL 2021) — https://aclanthology.org/people/parantak-singh/ — full page; PDF errored this session.
7. CVF Open Access: "Learning to Learn", ICCV 2023 — https://openaccess.thecvf.com/content/ICCV2023/html/Singh_Learning_to_Learn_How_to_Continuously_Teach_Humans_and_Machines_ICCV_2023_paper.html — full page.
8. A*STAR CFAR publications list (entry 54, ICCV 2023) — https://www.a-star.edu.sg/cfar/research/publications — full page.
9. DISMISS, ICWSM 2022 — https://arxiv.org/abs/2203.09193 — full page.
10. Google Scholar profile, Parantak Singh — https://scholar.google.com/citations?user=CcX6k-EAAAAJ&hl=en — full page; affiliation may be stale.
11. ZoomInfo entry "Parantak Singh - A*STAR" — https://www.zoominfo.com/p/Parantak-Singh/11321731727 — snippet only; anonymous access denied.
12. OpenReview profile — https://openreview.net/profile?id=~Parantak_Singh1 — captcha-walled; title-only.
13. Exa blog: "Exa Lands in Singapore", Mar 2026 — https://exa.ai/blog/exa-singapore — full page.
14. Exa blog: "How we do evals at Exa", May 2025 — https://exa.ai/blog/evals-at-exa — full page.
