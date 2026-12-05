# Scam Gym Release Checklist (Ticket 07)

**Status: PARTIALLY VERIFIED.** Items below carry real evidence only where a
run actually happened in this workspace on 2026-12-05; everything still
human-only or not yet run stays `pending`. Do not mark items done without
evidence.

Submission deadline context (INFORMATION.md): all three artefacts — demo video
≤3 min, public GitHub repo with licence, live Cloud Run URL — due by the event
submission close **4:00 pm SGT**; task brief requires the live Cloud Run
deployment **before 16:00 SGT** and a **submission freeze at 15:30 SGT**.
Submit via the Technical Developers track Gavel form (gavel-65labs.vercel.app).

## A. Repo & licence

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| A1 | Public GitHub repository | BLOCKED: administrator action | `gh repo view` confirms ckwflash/justbuildlah is private; current account has WRITE, not ADMIN. Coordinator notified; do not claim public until independently verified. |
| A2 | A licence file exists at repo root with an approved open-source licence | verified locally; commit pending | ISC LICENSE matches package.json. INFORMATION.md asks for an approved licence without restricting it to MIT/Apache. [ISC is OSI approved](https://opensource.org/license/isc). |
| A3 | No API keys or private data in the repo (GEMINI_API_KEY, SoCLaaS key, tokens — check `git log -p` too, not just working tree) | pending | _paste output of key-regex grep over tracked files_ |
| A4 | Deployment link in README and submission form | README verified; form pending | https://scam-gym-455239538411.asia-southeast1.run.app — revision scam-gym-00003-njm, commit ff9659d. Submission form still requires completion. |

## B. Live Cloud Run deployment

**Live URL observed in this lane:** `https://scam-gym-455239538411.asia-southeast1.run.app`
(revision `00002-8qv`, deployed by the owner with GEMINI_API_KEY as a Cloud Run
runtime secret — the key is NOT in the repo and was never needed locally for
the live run).

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| B1 | Final container builds cleanly (`npm run build` + Docker build) | partially verified | `npm run build` clean in this workspace 2026-12-05 (tsc + vite + server bundle, exit 0); Docker build itself remains the owner's deploy step |
| B2 | Deployed to Cloud Run in asia-southeast1 with GEMINI_API_KEY set as runtime secret only | verified (owner deploy) | revision `00002-8qv` responding 2026-12-05; voice tests ran against it with **no local key** — the secret is server-side only |
| B3 | Live URL responds and loads the app | verified | Playwright loaded the live URL and completed full mission flows 2026-12-05 (see B4 output) |
| B4 | Full-mission browser test passes against the LIVE URL (AC12: complete mission path, 360px viewport, keyboard controls, status understandable without colour/sound alone) | partially verified | `BASE_URL=<live-url> LIVE_VOICE=1 npx playwright test e2e/scam-gym-voice.spec.ts` → **3/3 passed (18.1s)**: mic-denial safety + zero voice sockets; hang-up-during-permission cleanup; full live voice round-trip (exact non-empty captions, real audio frames both directions, real AudioBufferSourceNode playback, capture tracks ended at hang-up). These cover the voice path at 360px; the separate text-flow E2E file belongs to the ticket05/06 owner and is not claimed here. |

## C. Rehearsal (before recording)

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| C1 | Live rehearsal run on the deployed app: voice quality audible and intelligible | partially verified (automated) | Automated live run passed against the deployed revision (real Gemini audio down + captions 2026-12-05). **Human listen-through for audibility/intelligibility still required before recording.** |
| C2 | Interruption: learner speech interrupts caller; immediate local silence on Hang up / End exercise | partially verified (automated) | Automated: hang-up ends capture tracks (`__liveTracks()` → 0) and stops new buffer scheduling at the synchronous teardown point, no new voice socket. Human interruption test still required. |
| C3 | Audio response latency measured from learner-stop to caller-audio-start; target ≤2s (measurement, not a hard gate — tune if exceeded) | pending | _measured value(s) + how measured_ |
| C4 | Final feedback (debrief) appears within 10s of End exercise, or deterministic fallback shows | pending | _measured value(s)_ |
| C5 | Full mission path completes live: briefing → legitimate call → independent verification (trusted-directory callback) → scam call → task completion → debrief | pending | _recording + screenshot of final debrief_ |

## D. Demo video (≤3 min)

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| D1 | Script finalised per docs/scam-gym-demo-script.md; reveal visible in first 10s | pending | _script review note_ |
| D2 | Recording made (screen + mic); length ≤3:00 | pending | _file name + duration_ |
| D3 | Gemini's role named accurately: conversational voice caller; correctness authored in mission engine | pending | _script line check_ |
| D4 | No false claims: nothing stated as deployed/rehearsed/measured unless it was | pending | _final watch-through note_ |
| D5 | Fallback: if live provider fails during recording, use pre-captured screen capture (deterministic provider) and label honestly | pending | _decision note either way_ |

## E. Submission (human, by 15:30/16:00 SGT)

| # | Check | Status | Evidence |
|---|-------|--------|----------|
| E1 | All three artefacts uploaded to the Technical Developers Gavel form | pending | _form URL + confirmation screenshot_ |
| E2 | Submitted before 4:00 pm close (target: done by 15:30 freeze) | pending | _confirmation timestamp_ |

## Evidence log (actual runs, 2026-12-05, this workspace)

- Local LIVE audible run (`LIVE_VOICE=1`, key injected at runtime only via a
  python subprocess env from `~/.config/gemini-api/config.yaml`, never printed
  or copied): **3/3 passed (24.9s)**, exact captions observed:
  `["Hello, I'm calling ","from the Fictional"]`.
- Live Cloud Run revision `00002-8qv` (`BASE_URL` above, **no local key**):
  **3/3 passed (18.5s)**, exact captions observed: `["Hello there. ","I'm calling"]`;
  mic-denial and hang-up-cleanup tests also green against the live URL.
- Full unit suite: **338/338 across 17 files, tsc clean** at the time of this
  update (the ticket05 owner's mission-engine change and test alignment landed
  while this lane worked; the earlier AC10 voice-integration failure was fixed
  in that alignment).
- Browser 360px style verification: horizontal overflow 0px at 360×800;
  keyboard Tab shows 3px solid focus outline on interactive controls;
  voice status carried as text in a `role=status` region (non-colour channel);
  panel screenshot at `/tmp/voice-panel-360.png`.

## What remains human-only

- Creating the public repo visibility setting.
- Final rehearsal, video recording and submission remain to be completed; deployment is authorized and managed by the build agent.
- Recording the demo video and narrating it.
- Filling A4's URL after B3, then completing the Gavel form submission.
