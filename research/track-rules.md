# JustBuildLah with Gemini 4 for Everyone — Prompt Builders: rules & submission checklist

Research artifact (no code). Every rule below was re-verified directly against the two official sources on
**2026-12-04, 22:26–22:39 SGT**; both were fully accessible, so there were **no access gaps** (see `## Sources`).
Citation tags: **[S]** = event site (participant guide), **[D]** = Prompt Builders (Everest) slide deck; full URLs
inline and at the end. Where the sources disagree, both wordings are shown and the conflict is listed in
§11 Inconsistencies. Verified rules and preparation suggestions are kept strictly separate (§12).

## 1. Event at a glance [S]

- **Date and time:** Saturday **5 December 2026, 8:30 am – 6:30 pm SGT (UTC+8)**. https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/
- **Venue:** Google Singapore, Level 3, 80 Pasir Panjang Rd, Mapletree Business City, Singapore 117371. Max capacity 335. [S]
- **Prompt Builders room:** Everest — enter via the back door; Wi-Fi `ALPHABET-GUEST`. [S, D]
- **Format:** solo or pairs; pick one track at sign-up. [S]
- The deck is the Everest room deck: "Sat 5 Dec 2026 · Everest (Prompt Builders)". [D]

## 2. Exact track [S]

- Track name: **Prompt Builders** — the **novice** track: "For people who have never written code but are keen to learn: creators, founders, domain experts and anyone curious." Everest room.
- **Theme:** "build something practical that solves a real problem in your daily life, work or community."
- (The other track, Technical Developers in Developer Space, is out of scope here.)

## 3. Technology — mandatory vs optional

**Mandatory** [S; D "HACKATHON RULES"]:
1. **Build with Gemini during the event.** Deck wording: "**Gemini 4 + any harnesses**"; site rule: "Built with Gemini … deploy it on Cloud Run."
2. **Deploy on Cloud Run** — "Final projects must be deployed on Cloud Run." [S]
3. **Open source** — "Publish the code behind your demo under an approved licence." [S, D]. No licence list is published; deck notes mark it "pending organiser confirmation". [D speaker notes]

**Optional:**
- **Google Antigravity** — "Available if you want to use it"; FAQ: "Do I have to use Antigravity? **No.**" [S]. The deck's prize slide has a Best-use-of-Antigravity award, so it is encouraged but not required. [D]
- **$50 Google Cloud credits** — provided; claim on-site 10:35 am at https://goo.gle/justbuildlah-credits with your personal Gmail; usable in Antigravity; Flash models recommended to stay in quota. [S]
- **Zero-to-One handbook** (community vibecoding handbook): https://g.dev/ai/build [S, D]

## 4. Build rules (all verified) [S; D]

1. Theme must fit daily life / work / community. [S]
2. **Start from scratch today** — "Build your project from scratch during the event." [S; D: "Start from scratch at the event"] — this forbids bringing pre-built code or assets for the project.
3. Solo or pair (max one partner); one track per person. [S]
4. Deploy on Cloud Run. [S]
5. Publish under an approved (open-source) licence. [S]
6. Only use code, data and assets you have the right to use; follow laws, ethical guidelines and platform policies; "Projects that break the rules may be disqualified." [S]
7. "Keep API keys and private data out of your public repository." [S]
8. Deck fair-play guidance (speaker notes): give the user a chance to review/approve before the app sends, publishes or changes a record; use public or permissioned inputs in demos, or clearly label sample inputs. [D]

## 5. Prohibited ideas (exact wording) [S]

- **Generic starter apps:** "Basic to-do lists, Pomodoro timers, simple habit trackers, weather dashboards or standard note-taking apps."
- **Overdone wrapper concepts:** "Generic chatbots, standard dashboards, simple image analysers, AI mental health advisors, AI job application screeners, AI nutrition coaches and personality analysers."

## 6. Build window [S; D matches]

- 10:45 am morning build sprint → 12:00–1:00 pm lunch → 1:00 pm afternoon build until **3:30 pm**.
- **3:30–4:00 pm deploy & submit; submissions close 4:00 pm SGT.**
- While judging runs 4:00–5:00 pm, Everest hosts the Managed Agents AMA with Philipp Schmid; Developer Space hosts an open mic — the first 8 presenters each get a 3-month Google AI Pro subscription. [S]
- Deck quirk: D's "Time to build!" slide says "10:45am to 4pm"; the site (and D's own schedule) end building at 3:30 pm — treat the site schedule as authoritative.

## 7. Submission checklist — window 3:30–4:00 pm, closes 4:00 pm SGT, 5 Dec 2026 [S]

All three artifacts are required and must open without an access request (checked in a private browser) [S, D]:

- [ ] **Demo video, up to 3 minutes**
- [ ] **Public GitHub repository** (no API keys / private data) [S]
- [ ] **Live Cloud Run project** (deployed URL)
- [ ] Submit via the **Prompt Builders form**: https://gavel-65labs.vercel.app/submit/x6k9hciyrcuazqv8zi3v05zkubrw1lgx — HTTP 200 at retrieval; linked from the site's Submission section as "Prompt Builders form". (Technical Developers form, for contrast: https://gavel-65labs.vercel.app/submit/q1pt8ilcys0qcsrsvc154re8kaz4wqqm)
- Deck speaker notes flag as **pending**: exact form fields, hard video cap, and a verified form QR for the deck ("The original slide QR currently opens the credits page"). [D]

## 8. Judging

**Criteria** — identical wording in both sources; **no weights are published anywhere** (deck notes: "Scoring weights and tie-breakers are pending" [D]) [S, D]:
1. **Use of Gemini and Google services** — "Show which part Gemini handles and how the services support it."
2. **Technical merit** — "Explain a hard part you got working and how you checked it."
3. **Execution** — "Run the core task all the way through on the deployed project."
4. **Wow factor** — "Show the surprising or memorable moment, and why it matters."

**Format:**
- **Prelims 4:00–5:00 pm SGT**, judged from the submitted artifacts (video + repo + live Cloud Run URL); "tracks are judged separately". [S]
- **Finals 5:00–5:45 pm SGT**, one stage, "up to five finalists from each track (up to 10 teams)", "3 minutes to pitch and demo, with **no Q&A**" [S]. **Conflict:** deck slides say "3 minutes to pitch and demo. 2 minutes for judges' questions" and show a "2m Q&A Session" block [D] — see §11.1.

## 9. Prizes & special awards — $6,500 USD pool [S]

| Award | Amount |
| --- | --- |
| First place, novice track (Prompt Builders) | $1,500 USD |
| Runner-up, novice track (Prompt Builders) | $1,000 USD |
| First place, builder track (Technical Developers) | $1,500 USD |
| Runner-up, builder track (Technical Developers) | $1,000 USD |
| Best use of Gemini Audio | $500 USD |
| Best use of Managed Agents | $500 USD |
| Best use of Gemini 4 | $500 USD |

- Non-cash: everyone gets a shirt; completing the survey (https://goo.gle/justbuildlah-survey) gets a cap; first 8 open-mic presenters get a 3-month Google AI Pro subscription. [S]
- Deck-only item: "Top 30" get a 3-month AI Pro (15 per track) — absent from the site; see §11.5. [D]

## 10. Judge roster — 14 unique, with round labels [S; D corroborates]

Overlap between rounds: **Thor Schaeff** and **Gabby Ong** sit both. 8 prelims-only + 2 both + 4 finals-only = **14 unique**.

**Prelims panel, 4:00–5:00 pm (10):**
1. **Ivan Leo** — Developer Experience Engineer, Google DeepMind. (Also gives the 9:25 am Everest talk.) [S]
2. **Thor Schaeff** — Developer Experience Engineer, Google DeepMind. **Also finals.** [S]
3. **Gabby Ong** — Senior DevX Engineer, Google DeepMind. **Also finals.** (Also the 9:50 am Everest talk.) [S]
4. **Kingston Kuan** — Co-founder, Hebbian Robotics. [S]
5. **Heng Hong Lee** — Co-founder, Lightsprint, YC 2026. [S]
6. **Oleg Kurochka** — Senior Product Manager, Airwallex. [S]
7. **Yangshun Tay** — Founder, GreatFrontEnd. [S]
8. **Lai Fong Leong** — Google Developer Expert (deck: "AI and Cloud"). [S; D]
9. **Ryan Foo** — Go-to-Market, Hud AI, YC 2025. [S]
10. **Parantak S** — Research Engineer, Exa (deck spells: "Parantak Singh"). [S; D]

**Finals panel, 5:00–5:45 pm (6):**

11. **Thor Schaeff** — Developer Experience Engineer, Google DeepMind. **Also prelims.** [S]
12. **Gabby Ong** — Senior DevX Engineer, Google DeepMind. **Also prelims.** [S]
13. **Philipp Schmid** — Developer Experience Engineer, Google DeepMind. (Also hosts the 4:00 pm Managed Agents AMA.) [S]
14. **swyx** (deck: "Shawn Wang (swyx)") — Co-founder, AI Engineer; Editor & Co-host, Latent Space. [S; D]
15. **Divya Gehlot** — Google Developer Expert (deck: "Cloud"). [S; D]
16. **Fahim Surani** — APJ Head of Solutions Architecture, Arize AI. [S]

**Panel-to-track mapping is NOT published.** Neither source says which judges sit the Prompt Builders panel specifically; the site says only "tracks are judged separately". Do not infer it. Roster retrieved 2026-12-04 ~22:39 SGT; day-of substitutions possible.

**Not judges** (do not list them as such): Saad Hamid (Regional Lead, Developer Community Programs, Google — keynote only); emcees "Kaspar and Qian Hong"; mentors and organisers. [S]

**Profile URLs:** the site prints none. The deck prints only headshot-source links (not opened for this artifact): Kingston Kuan — https://aventure.vc/people/kingston-kuan; Heng Hong Lee, Yangshun Tay, Ryan Foo — https://ai.engineer/singapore/2026#speakers; Oleg Kurochka — https://x.com/oleg_kurochka; Lai Fong Leong — https://gdg.community.dev/events/details/google-gdg-essex-presents-build-with-ai-hands-on-workshop-agentic-workflows-amp-living-uis/; Parantak Singh — https://www.linkedin.com/in/singh-parantak/ ("portrait supplied by the organizer"); swyx — https://swyx.io/about#headshots; Divya Gehlot — https://gdg.community.dev/events/details/google-gdg-cloud-singapore-presents-google-io-extended-singapore-2024/; Fahim Surani — https://awsugaimlkl.com/events/community-day-2026/; Ivan Leo, Gabby Ong, Thor Schaeff, Philipp Schmid — "original event deck portraits". [D]

## 11. Inconsistencies (slide deck vs site, and deck-internal)

1. **Finals Q&A:** site says 3-minute pitch, "no Q&A" (stated twice) [S]; deck says 3-min pitch **plus 2-min judges' Q&A** on two slides [D]. Unresolved in the sources; plan for 3 minutes and be ready for possible questions.
2. **Special awards:** site lists three $500 awards (Gemini Audio, Managed Agents, Gemini 4) — with the four track prizes this sums exactly to the stated $6,500 pool [S]. The deck's prize slide lists only "Best Use of Antigravity" + "Best Use of Managed Agents" (sums $6,000), while the deck's own award-category slides name Managed Agents, Gemini 4, and Gemini Audio [D]. The site's three-award list is the internally consistent one; the deck's Antigravity award is unconfirmed elsewhere.
3. **Judge name:** site "Parantak S" vs deck "Parantak Singh". [S; D]
4. **GDE specialisations:** site prints plain "Google Developer Expert" for Lai Fong Leong and Divya Gehlot; deck adds "AI and Cloud" and "Cloud". [S; D]
5. **Top-30 AI Pro:** deck grants a 3-month AI Pro to a "Top 30" (15 per track) [D]; the site mentions only the open-mic subscription (first 8) [S].
6. **Build window wording:** deck's "Time to build!" slide says "10:45am to 4pm" [D] vs site build-to-3:30 + 3:30–4:00 submit [S].
7. **Finalist count:** site "up to five finalists from each track (up to 10 teams)" [S]; deck slide shows "5 Finalists" and a speaker note says the live finalist count is pending confirmation [D].
8. **Deck-declared pending items** (speaker notes): exact submission fields, hard video cap, verified submission QR (the deck QR "currently opens the credits page"), scoring weights and tie-breakers, template eligibility and the licence list ("pending organiser confirmation"; the note references January rules https://gemini-hackathon-singapore.vercel.app/slides/11). [D]
9. Minor: deck's Managed Agents slide spells the speaker "Philip Schmid" (elsewhere "Philipp Schmid") [D]; deck has a "Claim gcplab.me Accounts 10:35–10:45" line where the site only mentions goo.gle/justbuildlah-credits [S]; deck also advertises a separate #GeminiPromptMaxxing contest (Nov 1–Dec 27, https://g.dev/ai/promptchallenge) that is not part of this hackathon's judging [D].

## 12. Verified rules vs preparation suggestions

Everything in §1–§11 is a **verified rule or fact** quoted or tightly paraphrased from the two sources above. The suggestions below are **not rules**; none of them involve creating project code or assets before the event, which the start-from-scratch rule (§4.2) forbids:

- Before 5 Dec: have a personal Gmail and GitHub account ready; confirm git and Cloud Run tooling work; skim https://g.dev/ai/build; practise Gemini/Antigravity on throwaway exercises (never the project itself); agree pair roles (who narrates, who drives the demo); shortlist theme-fitting ideas that avoid every §5 item.
- On the day: claim credits at 10:35 am; keep the repo public and key-free; deploy to Cloud Run early enough to test the live URL; record the ≤3-minute video after the core flow works end-to-end; submit between 3:30 and 4:00 pm and re-check all three links in a private browser.

## Sources

Retrieved and checked **2026-12-04, 22:26–22:39 SGT**, from this machine:

- **[S] Event site (participant guide)** — https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ — HTTP 200, single-page guide (all rules, schedule, prizes, judges on one page). `goo.gle/justbuildlah` 302-redirects here (verified).
- **[D] Prompt Builders (Everest) slide deck** — https://docs.google.com/presentation/d/15S2e5EDwmvxk4KKRO8mzZ_z9yDOQ4vgf-xG9-8402jg/edit — retrieved via the deck's plain-text export (HTTP 200, includes speaker notes). (Technical Developers deck, out of scope: https://docs.google.com/presentation/d/1UbEzMFcIBJiaVCo4KZG_sRoJF2peqNOEKW9S0Xw4ttY/edit)
- **Prompt Builders submission form** — https://gavel-65labs.vercel.app/submit/x6k9hciyrcuazqv8zi3v05zkubrw1lgx — HTTP 200 at retrieval; anchor text "Prompt Builders form" on [S].
- **Technical Developers submission form** — https://gavel-65labs.vercel.app/submit/q1pt8ilcys0qcsrsvc154re8kaz4wqqm — HTTP 200 at retrieval; anchor text "Technical Developers form" on [S].
- Links printed in [S]/[D] and cited above: https://goo.gle/justbuildlah-credits · https://g.dev/ai/build · https://goo.gle/justbuildlah-survey · https://goo.gle/justbuildlah-photo · https://g.dev/ai/promptchallenge · https://gemini-hackathon-singapore.vercel.app/slides/11 (January-rules reference inside deck notes) · judge headshot-source URLs listed in §10.
- **Access gaps: none.** Both primary sources and both form URLs were reachable without authentication. Content gaps (not access gaps): no published licence list, no scoring weights, no judge profile URLs on the site, no judge-to-track panel mapping.
- Starting facts were cross-checked against /tmp/scout-event-report.md (retrieved 2026-12-04 ~22:26–22:35 SGT); every material claim in this file was re-verified against [S] and [D] directly.
