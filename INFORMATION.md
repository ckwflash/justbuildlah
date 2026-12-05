# JustBuildLah with Gemini 4 for Everyone — Event Requirements

Source: https://justbuildlah-gemini4-507050402994.asia-southeast1.run.app/ (participant guide, fetched 2026-12-05)

Organised by **Google** and **65labs**.

## Basics

| | |
|---|---|
| **Date & time** | Saturday 5 December 2026, 8:30 am – 6:30 pm SGT |
| **Venue** | Google Singapore, Level 3, 80 Pasir Panjang Rd, Mapletree Business City, Singapore 117371 (enter via Blk 80 Level 2 lobby) |
| **Format** | Solo or pairs, two tracks: **Prompt Builders** (Everest room) and **Technical Developers** (Developer Space) |
| **Sign up** | Approval-based; spots confirmed by email |
| **Max capacity** | 335 |

## Credits & accounts

- **$50 Google Cloud credits** per person, usable in Antigravity; claim on-site at **10:35 am** via goo.gle/justbuildlah-credits
- Sign in with your **personal Gmail** to claim
- Flash models recommended to stay within quota
- Antigravity is optional — you only need to build with Gemini and deploy to Cloud Run
- Handbook: g.dev/ai/build ("Zero to One")

## Rules

1. Build **from scratch during the event**, using **Gemini**
2. **Deploy the final project on Cloud Run** (mandatory)
3. **Open source** the code behind your demo under an approved licence
4. Respect rights/policies; keep **API keys and private data out of the public repo**
5. Theme: *build something practical that solves a real problem in your daily life, work or community*

### Avoid (disqualification / poor reception risk)

- Generic starter apps: to-do lists, Pomodoro timers, simple habit trackers, weather dashboards, standard note apps
- Overdone wrappers: generic chatbots, standard dashboards, simple image analysers, AI mental health advisors, AI job-screeners, AI nutrition coaches, personality analysers

## Schedule

| Time | What |
|---|---|
| 8:30 | Doors + registration (8:30–10:00, separate lines per track) |
| 9:00 | Opening keynote (Saad Hamid; streamed Everest → Developer Space) |
| 9:25 | Talk 1: Antigravity and Gemini 4 for Builders (Ivan Leo / Thor Schaeff) |
| 9:50 | Talk 2: Step-by-step Google Antigravity (Gabby Ong) / "How to deploy On Cloud?" (Divya Gehlot) |
| 10:35 | **Claim Cloud credits (together)** |
| 10:45–12:00 | Morning build sprint |
| 12:00–1:00 | Lunch (Engagement Space + Developer Space) |
| 1:00–3:30 | Afternoon build sprint |
| 3:30–4:00 | **Deploy + submit — submissions close 4:00 pm** |
| 4:00–5:00 | Judging (prelims) + Managed Agents AMA (Everest) / 3-min open-mic demos (Developer Space; first 8 presenters get 3-month Google AI Pro) |
| 5:00–5:45 | Finals: up to 5 finalists per track (10 teams) on one stage, 3 min each, no Q&A |
| 5:45–6:00 | Prize giving |
| 6:00–6:30 | Closing, networking, group photo (swag last call 6:15 pm) |

## Submission (all three required, by 4:00 pm)

1. **Demo video** up to 3 minutes
2. **Public GitHub repository**
3. **Live Cloud Run deployment**

Use your track's own submission form (both are Gavel forms on gavel-65labs.vercel.app) so the project lands in the right judging pool.

Demo video tip: first 10 seconds = who it's for + what they get, with input/result on screen; then show one workflow, point out the step Gemini handles; end on what the user can now do.

## Prizes — $6,500 USD pool

| Prize | Amount |
|---|---|
| 1st, novice track (Prompt Builders) | $1,500 |
| Runner-up, novice track | $1,000 |
| 1st, builder track (Technical Developers) | $1,500 |
| Runner-up, builder track | $1,000 |
| Best use of Gemini Audio | $500 |
| Best use of Managed Agents | $500 |
| Best use of Gemini 4 | $500 |

Plus: everyone gets a shirt; survey completion → cap; open-mic presenters → 3-month Google AI Pro (first 8).

## Judging

- **Criteria:** use of Gemini & Google services · technical merit (a hard part you got working + how you checked it) · execution (core task runs end-to-end on the deployed project) · wow factor
- **Prelims 4:00–5:00 pm** from the three submission artefacts; tracks judged separately
- **Finals 5:00–5:45 pm:** 3-minute pitch + demo, no Q&A
- Prelims judges: Ivan Leo, Thor Schaeff, Gabby Ong, Kingston Kuan (Hebbian Robotics), Heng Hong Lee (Lightsprint, YC 2026), Oleg Kurochka (Airwallex), Yangshun Tay (GreatFrontEnd), Lai Fong Leong (GDE), Ryan Foo (Hud AI, YC 2025), Parantak S (Exa)
- Finals judges: Thor Schaeff, Gabby Ong, Philipp Schmid, swyx (AI Engineer / Latent Space), Divya Gehlot (GDE), Fahim Surani (Arize AI)

## Logistics

- **Wi-Fi:** Everest → `ALPHABET-GUEST` · Developer Space → `GOOGLE-GUEST`
- **Build spaces:** Everest, Developer Space, Google Arium, Engagement Space, Himalaya, Batur
- **Food:** lunch + refreshments provided (Engagement Space, Developer Space)
- **Bring:** your own water bottle (water station in Developer Space, no cups)
- **Swag:** shirt for everyone; + cap if you complete the survey. Collect from 5:00 pm at Level 2 registration counter, show badge, last call 6:15 pm. Lines by size: XS/S · M · L/XL · 2XL–4XL
- **Vibecoding booth** (Engagement Space): custom LinkedIn NFC tag; Builder's Confessional
- **Photography:** event is photographed/filmed for promotion; attending = consent. Photo album: goo.gle/justbuildlah-photo

## Known page issues (from our 3-agent audit)

- No sign-up CTA anywhere (dropped `.team-register` block in CSS)
- "How to deploy On Cloud?" — broken talk title (should be "Deploy on Cloud Run?")
- Survey promised but never linked
- See the subagent audit reports for full detail
