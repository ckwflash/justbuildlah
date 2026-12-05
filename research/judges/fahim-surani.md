# Fahim Surani

- **Retrieved:** 2026-12-04 (all sources accessed this date unless noted)
- **Official event role:** Finals judge, 5:00–5:45 pm slot, JustBuildLah with Gemini 4 for Everyone (5 Dec 2026, Google Singapore). The event site lists him as "Fahim Surani — APJ Head of Solutions Architecture, Arize AI." ([1])
- **Identity confidence:** HIGH. The event-listed name and role match an independently verified, currently active Arize APJ solutions-architecture leader with a public LinkedIn profile, a linked GitHub account, and two 2026 public talks under the same title (see below).

## Identity and public profiles

**LinkedIn (exact URL):** https://www.linkedin.com/in/fahim-surani/ (canonical: au.linkedin.com/in/fahim-surani). Verified two ways: the Arize team page links this slug as his "social profile" [2], and the logged-out profile itself resolves with og:title "Fahim S. - Arize AI", worksFor "Arize AI", Greater Sydney Area, education Monash University (2009–2011), languages English/Spanish/Hindi/Urdu, ~2,895 followers [3]. The profile's own headline is masked for logged-out viewers: "A Solutions Architect with a demonstrated history of working in the telecommunications…" [3].

**GitHub:** https://github.com/FSurani (account since 2013; 3–4 public repos). Identity link to the LinkedIn profile is first-hand: his 2026-02-23 LinkedIn post links his own repo `FSurani/eval-restaurant-agent-strands` via an lnkd.in redirect [4][6].

**Company bio:** The Arize about/team page currently lists "Fahim Surani — Senior Solutions Architect" with headshot [2]. A third-party 2026 talk bio states he "leads the Solutions Architecture function for APJ at Arize AI," calls out "nearly two decades of experience as a software developer, AI engineer, and architect across industries including telecommunications, gaming, financial services, and cloud technology," and says he was previously "a Senior Solutions Architect at AWS" [7]. His own Nov 2026 post confirms he runs Arize APJ field work ("What a November for Arize APJ!! 10 workshops. 9 cities. 7 countries.") [4].

**Role-title conflict (minor):** the event says "APJ Head of Solutions Architecture, Arize AI" [1]; the Arize team page says "Senior Solutions Architect" (page modified 2026-12-01) [2]; the Sep 2026 talk listing says "Fahim S. (APJ Head of Solutions Architecture, Arize)" [5]. The "APJ Head of Solutions Architecture" title is therefore corroborated by a second, independent 2026 source; the team-page title may simply be the org-chart label. Wayback shows he was *not* on arize.com/about/ in a 2026-08-22 snapshot but is listed by 2026-12-01 [2][12] — consistent with a 2026 move to Arize (inference, not stated). Prior role at AWS is stated in the talk bio [7], not on his accessible profile.

**Namesake flag:** a YouTube channel "Learn Math with Fahim Surani" (@fahimkhan-suranii, 475 subscribers, grade-school math tutoring) surfaced in search; content and name form ("Fahim Khan Surani") suggest a different person. Discoverability-level evidence only; excluded from the dossier. [11]

## Evidence of problems and priorities

1. **Agents skip tool calls and answer from "memory" instead of checking the source of truth.** He ran a controlled test (three models × 20 runs) on a restaurant-booking agent with a 5-item menu and a dietary API; the only vegan item was counterintuitively the Chocolate Lava Cake. "They failed because they skipped checking items they assumed weren't vegan based on their names" — correct answers only 10–35% of the time; one model made zero API calls in 80% of runs and another hallucinated non-existent menu items. DIRECT — his own writeup and post. [4][6]

2. **The gap between "demo agent" and "production agent" is the core industry pain he works on.** His Sep 2026 talk is literally titled "How to Get Your Agents to Production: Or Die Trying — 10 commandments for shipping agents that survive," described as distilling "countless agents die on the road to prod" lessons. His stated focus: "agent evaluation, observability, and helping teams move AI systems from experimentation into production." DIRECT (his talk + event-organized bio). [5]

3. **What production agents need, per his workshop agenda: reliable evals tied to ROI, guardrails and AI security, cost measurement.** His Nov 2026 post summarizing a 9-city APJ workshop tour (500+ builders, with AWS, Google Cloud, Dynatrace, Kong, Red Hat partners) lists the recurring topics: "Building evals and agents reliable enough to deliver real ROI… Guardrails and AI security… Tokenomics and how to reliably cut and measure costs." DIRECT. [4]

4. **Prefer single "expert" agents over multi-agent swarms; swarms burn money and lose accuracy.** He amplified research that self-organizing LLM teams "consistently fail to match their expert agent's performance," commenting that "scaling agent swarms often destroys value increasing your compute costs." DIRECT (his statement) + the paper itself is ORGANIZATION-independent third-party research he endorsed. [4][10]

5. **RAG and evals are still mostly done wrong; security-scanning and gating AI artifacts belongs in CI.** "Even today, very few organizations get RAG right, even fewer understand the importance of proper evals" (Jan 2026, praising a production RAG deployment) — DIRECT. Separately, his `arize-skills-ci-gate` repo implements CI gates for AI-authored skills with evaluators for trigger accuracy, output correctness, LLM-rubric quality, token efficiency, plus a local security scan for prompt-injection/secrets; "The plumbing is deliberately small — the interesting engineering is the evaluators." DIRECT (his repo). [8][9]

His teaching material (a Singapore workshop repo) encodes the workflow he evangelizes: build a tool-using support agent → trace it → offline-eval against a golden dataset → compare models in an experiment → watch live traces; the agent does "real retrieval over a small policy knowledge base and escalates hard or high-risk requests to a human — the most common enterprise customer-support pattern." DIRECT. [7]

## Build opportunities

These are my inferences from the evidence above — no claim is made that the judge wants or prefers them.

**1. "Show your receipts" — a task assistant that must verify every claim against a live API and print a verification card.**
- *Target user:* anyone where ground truth lives in a system the user can't see and intuition is actively wrong — e.g., a hawker-centre/food-court allergen-and-dietary checker, clinic slot booker, or lab-result explainer.
- *Workflow:* user states a goal in natural language ("book me any table with a vegan option, Fri 7pm") → Gemini is forced, via function-calling schema, to call the ground-truth API for *every* candidate item → output: the answer plus a "verification card" listing each item, the exact API call, and the returned value; any item not checked is labelled UNVERIFIED and re-checked.
- *Evidence:* finding 1 — models skip tool calls (10–35% correct in his test) [4][6].
- *Gemini contribution:* structured function calling + JSON-schema output; a second Gemini pass judges whether the card is complete.
- *~4h MVP:* one mock API on Cloud Run (5 items, one counterintuitive), enforced tool loop, verification card, 20-run sweep script.
- *Demo moment:* the counterintuitive case — a naive chatbot confidently answers from the item name; this agent shows the API receipt proving it right.
- *Success criterion:* 100% per-item API-check rate across a 20-prompt sweep, printed live.
- *Key risk:* keeping enforced tool-calling reliable during a live 3-minute demo (mitigate with retries and a cached fallback trace).
- *Why not generic:* the product is the anti-shortcut harness and its visible receipts — an evaluation-flavoured workflow, not a chat wrapper.

**2. Escalation-ready request triage for a small organisation, with cited policy and a human inbox.**
- *Target user:* a small org that runs on requests — residents' committee maintenance desk, school admin, clinic front desk.
- *Workflow:* user submits a request (text/photo) → Gemini retrieves from a small policy KB and returns a structured triage: auto-resolve (with the exact policy chunk quoted) OR escalate (urgency + reason + draft human reply into an email/Telegram inbox) → a second Gemini pass checks the quote actually supports the resolution.
- *Evidence:* finding 2 and the workshop pattern — "escalates hard or high-risk requests to a human" is "the most common enterprise customer-support pattern" he teaches [7]; guardrails/security topics [4].
- *Gemini contribution:* retrieval + structured triage output + refusal/escalation behaviour; citation-support check.
- *~4h MVP:* 10–20 hand-written policy docs, triage agent, escalation inbox on Cloud Run, request log.
- *Demo moment:* a request that *looks* routine but contains a hidden risk — the agent declines to answer and escalates with reasons instead of hallucinating a policy.
- *Success criterion:* 0 un-escalated high-risk cases in a scripted 15-request set; 100% of auto-resolutions carry a verifiable citation.
- *Key risk:* writing the scripted case set takes discipline; keep it small and hand-labelled.
- *Why not generic:* the differentiator is escalation-with-evidence and the verification pass — a production pattern, not a FAQ bot.

**3. "Golden set in an afternoon" — an agent that stress-tests another Gemini app and gates its deploy.**
- *Target user:* hackathon builders and small teams shipping an LLM feature who have no test set.
- *Workflow:* point it at your app (prompt + tool schema) → it drafts ~10 adversarial cases including counterintuitive ones (à la the vegan lava cake) → runs them against your app → prints a pass/fail scorecard and blocks a Cloud Run deploy when a threshold fails.
- *Evidence:* finding 5 (CI gating with evaluators) [8]; the "cold start problem before a golden dataset exists" named as an open challenge at his 4 Dec Singapore event [9]; his 20-run sweep methodology [6].
- *Gemini contribution:* Gemini drafts adversarial cases and acts as rubric judge where checks can't be deterministic.
- *~4h MVP:* case generator, runner, scorecard, one gate script wired to a demo app's deploy.
- *Demo moment:* generate cases live for another team's prompt; the gate catches a deliberately broken variant.
- *Success criterion:* gate blocks the broken prompt variant and passes the fixed one, deterministically.
- *Key risk:* LLM-judged checks can be flaky — bias toward deterministic assertions; the demo must not hang.
- *Why not generic:* it is a test-harness generator with a deploy gate, not a chatbot or an analytics dashboard.

## Confidence and gaps

- **Access:** All cited pages were fetched logged-out (public). Google, Bing and DuckDuckGo all served bot challenges from this network, so discovery relied on first-party pages, his own embedded posts, and link-following; named search snippets were not available. LinkedIn's full About/experience sections and older posts are masked logged-out, so prior employers beyond AWS and pre-2026 history are unverified.
- **Stale/ambiguous profile bits:** the event title vs the Arize team-page title differ ("APJ Head of Solutions Architecture" vs "Senior Solutions Architect"); both are first-party-ish and current within days of retrieval. Treat the event listing as the operative judge role.
- **Track assignment unknown:** the event site assigns no prelim judges to tracks; he is listed only in the finals (5:00–5:45 pm) panel [1]. No source assigns him to Prompt Builders specifically.
- **Missing direct statements:** no personal blog/newsletter under his name was found; his "10 commandments" talk content is not published online (only the title and framing). His exact join date at Arize is unstated (between Feb and Sep 2026 by inference from post content and talk bio [4][7]; not on the Aug 2026 team-page snapshot [12]).
- **Validate with one question to a potential user:** "When your agent answers from memory instead of calling your API, how do you catch it today?" (tests whether finding 1 [6] resonates outside his lab setup).

## Sources

1. JustBuildLah event site — judges, "Finals, 5:00 to 5:45 pm": https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ (full page, retrieved 2026-12-04; event 5 Dec 2026)
2. Arize about/team page — team listing + LinkedIn link: https://arize.com/about/ (full page, retrieved 2026-12-04; `article:modified_time` 2026-12-01)
3. LinkedIn public profile (logged-out): https://www.linkedin.com/in/fahim-surani/ (partial page: meta description + LD-JSON; About/experience masked, retrieved 2026-12-04)
4. LinkedIn posts by him (text embedded in [3], full post URLs): 2026-11-30 https://www.linkedin.com/posts/fahim-surani_what-a-november-for-arize-apj-10-activity-7532967902837317632-EJ63 ; 2026-02-23 activity-7431510632002252800-MKYD ; 2026-02-12 activity-7427524347340288000-YtNx ; 2026-01-28 activity-7422299382533955584-QAHf (full text of each, retrieved 2026-12-04)
5. Lorong AI × Arize talk listing (16 Sep 2026, One-North Singapore): https://luma.com/f8ryx6w9 (full page incl. speaker bio, retrieved 2026-12-04)
6. GitHub — FSurani/eval-restaurant-agent-strands, FINDING.md + README: https://github.com/FSurani/eval-restaurant-agent-strands/blob/main/FINDING.md (full file, retrieved 2026-12-04; test run referenced in his 2026-02-23 post)
7. GitHub — FSurani/arize-singapore-workshop-2026 README: https://github.com/FSurani/arize-singapore-workshop-2026 (full file, retrieved 2026-12-04; repo push dates not captured — GitHub API rate-limited)
8. GitHub — FSurani/arize-skills-ci-gate README: https://github.com/FSurani/arize-skills-ci-gate (full file, retrieved 2026-12-04; creation date unknown)
9. Google DeepMind x Arize: From models to production (4 Dec 2026, Singapore; Singtel/Trust Bank; decision models, benchmarking, cold-start golden datasets): https://luma.com/arizeai-deepmind-models-to-production-singapore (full page, retrieved 2026-12-04) — also the bit.ly target shared in his 2026-11-30 post [4]
10. arXiv 2602.01011v3, "Multi-Agent Teams Hold Experts Back" (2026), linked in his 2026-02-12 post: https://arxiv.org/abs/2602.01011 (abstract page, retrieved 2026-12-04)
11. YouTube search result — namesake channel (discoverability-level only): https://www.youtube.com/@fahimkhan-suranii (search page snippet, retrieved 2026-12-04)
12. Wayback Machine snapshot of https://arize.com/about/ (2026-08-22) — no Fahim listing: http://web.archive.org/web/20260822150911/https://arize.com/about/ (retrieved 2026-12-04)

[1]: https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/
[2]: https://arize.com/about/
[3]: https://www.linkedin.com/in/fahim-surani/
[4]: https://www.linkedin.com/posts/fahim-surani_what-a-november-for-arize-apj-10-activity-7532967902837317632-EJ63
[5]: https://luma.com/f8ryx6w9
[6]: https://github.com/FSurani/eval-restaurant-agent-strands/blob/main/FINDING.md
[7]: https://github.com/FSurani/arize-singapore-workshop-2026
[8]: https://github.com/FSurani/arize-skills-ci-gate
[9]: https://luma.com/arizeai-deepmind-models-to-production-singapore
[10]: https://arxiv.org/abs/2602.01011
[11]: https://www.youtube.com/@fahimkhan-suranii
[12]: http://web.archive.org/web/20260822150911/https://arize.com/about/
