# Lai Fong Leong

Retrieved: 4 December 2026 (day before the event). All sources are public pages fetched anonymously.

- **Official event role:** judge in the "Prelims, 4:00 to 5:00 pm" panel on the JustBuildLah participant guide, affiliation line "Google Developer Expert." [1] The site does not assign judges to tracks, so whether this person judges Prompt Builders or Technical Developers prelims is unknown. [1]
- **Identity confidence: HIGH** that the event's "Lai Fong Leong" is the Google Developer Expert listed as "Leong Lai Fong" (Kuala Lumpur, Malaysia) in Google's official Expert directory. Name-order variants are common for Malaysian Chinese names (surname *Leong*; given names *Lai Fong*); role, region, and timeline all match. LinkedIn: **not established** (see gaps).

## Identity and public profiles

- **Event listing (role as stated by organizers):** "Lai Fong Leong — Google Developer Expert", prelims judge. [1]
- **Independently verified current role:** Google's official Experts directory lists **"Leong Lai Fong", Kuala Lumpur, Malaysia**, specialization tags "AI - JAX, Google Cloud - Data Cloud, Google Cloud, AI", and headline **"Machine Learning Engineer at GDE"** (self-set affiliation; GDE is a volunteer title, not an employer). Profile: https://me.developers.google.com/u/laifong — https://g.dev/laifong redirects there (verified). [2][3]
- **GDE currency:** "Google Cloud" and "AI" GDE badges dated 20 Oct 2026; "AI - JAX" and "Data Cloud" GDE badges dated 29 May 2026; year badges back to 2023. [3] The event's "GDE" claim is current.
- **LinkedIn:** **not found.** DuckDuckGo, Google, and Mojeek served captcha pages and Bing ignored the quoted name, so no public LinkedIn URL could be captured — a tooling limitation, not evidence of absence. No social link is exposed on the public GDE profile. [3]
- **Probable GitHub (MEDIUM confidence, not cross-verified):** user **https://github.com/LaiFongLeong** (display name "laifongllf", created 2018) [4]. The username matches the event's exact ordering and the repos sit in the Google AI/ML ecosystem (ADK, Tunix, Keras, TensorFlow Lite), consistent with the directory's specializations [5][6]. Nothing links the GDE profile to this account, so GitHub findings below are "probable same person, unconfirmed".

## Evidence of problems and priorities

Four usable entries. None is a statement about hackathon judging, and no organizational challenge below should be read as this person's personal pain.

1. **Reliable background agent execution is engineered as a problem in the probable GitHub account's repository.** — UNCONFIRMED IDENTITY: observed repository features, not confirmed direct judge evidence. Observed, directly on the repo: `adk_async_background_engine` (pushed 6 Jul 2026) is a FastAPI + asyncio system whose README states it "runs multiple long-running agents in the background while keeping the main thread responsive" and includes a "Human-in-the-loop checkpoint for the Coder workflow" (23 quoted words total from this source); it lists lifecycle controls, WebSocket telemetry, and stresses "real ADK runner integration… (no simulation mode)". Access: full README. [5] Inferred problem hypothesis (ours, not the author's statement): the account owner values multi-step Gemini/ADK workflows that are controllable, observable, and human-supervised. Because the GitHub-to-judge link is unconfirmed, this entry is evidence about the repository and only conditionally about the judge.

2. **Teaching AI to beginners is a documented, multi-year activity.** — ORGANIZATION (Google Developer Program badge records; participation, not personal pain statements). The timeline shows Women Techmakers Ambassador (Apr 2023), DevFest 2024 organizer and speaker, "Trainer - Build with AI 2025" (Apr 2025), GDG organizer (Jun 2025), DevFest 2025 organizer, "Build with AI 2026 organizer" (Jul 2026), I/O Extended speaker badges for 2023–2024, and GDG Kuala Lumpur, GDG Cloud KL, and on-campus GDG memberships at two Malaysian universities (Mar 2026). Access: full page. [3] Reading: the public community footprint is running hands-on events for mostly novice developers in Malaysia/Singapore — the Prompt Builders population.

3. **Agent-era emphasis within that teaching.** — DIRECT for badge existence, INFERENCE for emphasis. The profile includes "Gemini Agent Ready" (Apr 2026) and "DevKeynote (Build Agents with Agent Platform)" (May 2026). [3] Inference, labelled: recent public attention is on agent-building workflows (planning, tools, checkpoints), not single-prompt tricks.

4. **A long Google-ML span, from on-device to LLM training.** — UNCONFIRMED IDENTITY (repo existence is directly observed on GitHub, but the account-to-judge link is not); INFERENCE for the narrative. The repo set spans TensorFlow Lite examples and a notebook (2022), Keras/KerasCV forks (2023), and `tunix_llm_post_training` (2026, a 3-file placeholder) alongside the ADK engine. [6] Inference: sustained engagement across the Google AI stack; the recent edge is LLM/agent tooling. A `Talks` repo is empty and no blog posts or talk transcripts were retrievable, so there are **no long-form authored statements** beyond the README. [6]

## Build opportunities

Product ideas below are hypothetical and **inference**; each cites motivating evidence. None presumes knowledge of private judge preferences. All fit the Prompt Builders constraints (novice, ~10:45–15:30 window, Gemini from scratch, Cloud Run, open source, solo/pair) and the event criteria: Gemini/Google services, technical merit, execution, wow factor. [1]

1. **Chore-runner with an approval gate** (inference).
   - Target user: solo operators — freelancers, club admins, parents — with recurring multi-step digital chores ("prepare and send the weekly update to my group").
   - Workflow (input → action → output): user picks a chore → Gemini decomposes it into steps run by a background worker on Cloud Run and streams progress to a live timeline; before any consequential action (e.g., sending) it pauses with an "approve?" summary of what it will do → user edits/approves → finished artifact plus an audit log. Gemini: planning, drafting, the pause-time summary.
   - Motivating evidence: entry 1 — a repository attributed to the judge only at MEDIUM, unconfirmed confidence (see identity section) implements HITL checkpoints, lifecycle controls and telemetry for background agents; if the account is not theirs, this motivation drops to generic agent-engineering practice rather than judge evidence. [5]
   - ~4-hour MVP + demo (60–90 s): one chore template, in-memory state (no DB), background worker + live timeline + approve/edit screen on Cloud Run; start a chore, watch steps tick live, interrupt the agent at the send step, edit one line, approve, show the artifact with its audit trail.
   - Success criterion: 100% of consequential actions gated behind explicit approval, with at least one paused-and-edited step completing end-to-end.
   - Key feasibility risk: Cloud Run background execution (timeouts, instance recycling) — mitigate with a single-instance, in-process worker for the demo.
   - Why not a generic chatbot/dashboard: a stateful, multi-step workflow with human checkpoints and an audit trail — the mechanics, not a chat window, are the product.

2. **Group-chat triage desk for volunteer organizers** (inference).
   - Target user: community/volunteer organizers (event committees, class reps, NGO admins) whose group chats bury decisions and requests.
   - Workflow (input → action → output): paste a raw chat/email thread → Gemini labels each message (needs-reply / info-only / action) and drafts a reply or reminder per action item, each citing the exact message fragment it responds to → organizer approves/edits drafts one by one → send-ready drafts plus an exportable checklist. Gemini: classification and grounded drafting.
   - Motivating evidence: entry 2 — a multi-year record of organizing and training at community events, whose day-to-day context is coordinating volunteers. The jump from "role exists" to "this pain is theirs" is inference and flagged. [3]
   - ~4-hour MVP + demo (60–90 s): paste box → triage table → per-item approve/edit → checklist export on Cloud Run; paste a scripted 20-message thread, triage appears in seconds, approve three drafts, export the checklist.
   - Success criterion: on the scripted thread, ≥90% of planted action items surfaced with a visible source quote, and zero messages sendable without approval.
   - Key feasibility risk: hallucinated action items — every draft must display its grounding quote so misfires are visible.
   - Why not a generic chatbot: an approval-gated triage pipeline over messy real input whose output is workflow artifacts, not conversation.

3. **Spreadsheet repair with a change ledger** (inference).
   - Target user: treasurers, teachers, and small-NGO staff stuck with messy shared spreadsheets (donations, attendance, dues).
   - Workflow (input → action → output): upload a CSV → Gemini profiles the columns, explains concrete defects (malformed dates, duplicates, inconsistent categories) in plain language, and lists fixes as a checkable list → user approves which fixes to apply → cleaned CSV plus a readable change log and before/after summary. Gemini: schema inference, defect explanation, change-log narrative.
   - Motivating evidence: directory specializations "Google Cloud - Data Cloud" and a "Champion Innovator - Data Analytics" badge (Feb 2024). [2][3]
   - ~4-hour MVP + demo (60–90 s): CSV upload, column profile view, fix checklist, before/after diff download on Cloud Run; feed in a deliberately messy sheet, show the defect list, approve five fixes, reveal the clean file with its ledger.
   - Success criterion: 100% of applied changes appear in the change log and nothing is modified without explicit approval on a scripted test sheet.
   - Key feasibility risk: silently destructive fixes — enforce per-fix approval and keep an undoable original copy.
   - Why not a generic dashboard: a transformation pipeline with an approval step and audit ledger; the spreadsheet is the interface, not charts.

## Confidence and gaps

- **Search infrastructure:** DuckDuckGo, Google, and Mojeek served captcha pages and Bing returned unrelated results for the quoted name, so discovery relied on direct fetches of the event site, Google's directory, and GitHub API. LinkedIn could not be located or verified; absence of a captured URL is a limitation, not evidence.
- **Identity:** GDE-directory match is high confidence (name-order variant, role, region, current 2026 badges). [1][2][3] The GitHub account is probable but unconfirmed; weight its evidence accordingly. [4][5][6]
- **No long-form authored content** (blog posts, recorded talks) was found; `Talks` is empty and `tunix_llm_post_training` is a placeholder, so priority evidence rests on one substantive README plus program records. [5][6]
- **Track assignment unknown:** the event does not map individual prelims judges to tracks. [1] Stale-data risk is low: profile retrieved 4 Dec 2026 with badges dated Oct 2026; the event is 5 Dec 2026. [3]
- Some directory badges (GDG memberships in Ahlen, Calabar, Shanghai, San Diego) look like passive accumulation and were not used as evidence.
- **One validation question** (for opportunity 2, asked to an actual organizer-user): "When your group chat piles up before an event, what would a drafted reply need to show you before you would trust sending it?" — it tests both the pain and the approval-gate mechanic in one sentence.

## Sources

1. JustBuildLah participant guide (judges list, prelims panel, judging criteria and format). https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ — retrieved 4 Dec 2026, full page.
2. Google Developer Experts directory, search "Lai Fong". https://me.developers.google.com/communities/experts?q=Lai%20Fong — retrieved 4 Dec 2026, full page (JS-rendered).
3. GDE profile: Leong Lai Fong — headline, location, badge timeline. https://me.developers.google.com/u/laifong (shortlink https://g.dev/laifong redirects here) — retrieved 4 Dec 2026, full page.
4. GitHub user record: LaiFongLeong ("laifongllf", created 27 Jan 2018, 8 public repos). https://api.github.com/users/LaiFongLeong — retrieved 4 Dec 2026, full JSON.
5. README, `adk_async_background_engine` (self-authored description). https://raw.githubusercontent.com/LaiFongLeong/adk_async_background_engine/main/README.md — retrieved 4 Dec 2026, full page; last push 6 Jul 2026 per API.
6. GitHub repository list for LaiFongLeong (Tunix, ADK engine, TFLite/TensorFlowLite, Keras/KerasCV forks, empty `Talks`). https://api.github.com/users/LaiFongLeong/repos — retrieved 4 Dec 2026, full JSON.
