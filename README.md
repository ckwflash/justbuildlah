# JioSync 🇸🇬

**Telegram Group Trip Consensus & Constraint Solver — built with Gemini 4 + Google Cloud Run.**

Entry for **JustBuildLah with Gemini 4 for Everyone** (Google × 65labs, 5 Dec 2026, Singapore) — Technical Developers track. Targets: **Best use of Gemini 4**, **Best use of Gemini Audio**.

> *"Jio"* (Singlish): to invite someone. JioSync syncs the jio.

---

## The problem — and who it's for

Group trip planning in Singapore doesn't happen in a spreadsheet. It happens in a Telegram group:

- 9:04 am — screenshot of a Batam hotel deal
- 11:30 am — 42-second voice note about budget ("I thought we said $350?!")
- 9:41 pm — *"actually I can't do the 18th liao, dinner that day"*
- Day 4 — still no dates, no budget, and the hotel deal expired

**JioSync is for the friend who organises** — the one stuck scrolling 200 messages to figure out who agreed to what. Paste the chat (or add a bot to the group), and JioSync turns the chaos into **one dated, budgeted, conflict-checked plan** — where every fact links back to the exact message that said it, and every dispute becomes a Telegram poll instead of a 60-message flame war.

**Output:** trip dates everyone can make · total + per-person budget · a conflict list with receipts · compromise options grounded in real prices · an **audio briefing** you can play on the MRT home.

---

## Architecture

```
Telegram Desktop export (result.json) ─┐
Live @BotFather bot (webhook)          ├─►  Gemini 4 — Multimodal State Extractor
Voice notes 🎤 (transcribed)           │    chat → ExtractedTripState
Screenshots 📸 (prices, itineraries)  ─┘    every constraint carries a citation
                                                        │
                                                        ▼
                          shared/solver.ts — Deterministic Constraint Solver
                          & Conflict Detector  (no LLM, fully reproducible)
                                                        │
                                                        ▼
                          Gemini 4 + Google Search — Grounded Mediator
                          compromise drafts · Telegram polls · Audio Briefing 🔊
```

```mermaid
flowchart LR
    subgraph IN["Telegram inputs"]
        A1["Chat export<br/>result.json"]
        A2["Live @BotFather bot<br/>webhook"]
        A3["Voice notes 🎤"]
        A4["Screenshots 📸<br/>prices, itineraries"]
    end

    subgraph EX["Gemini 4"]
        B["Multimodal State Extractor<br/>ExtractedTripState<br/>+ per-constraint citations<br/>+ override ledger"]
    end

    C["Deterministic Constraint Solver<br/>& Conflict Detector<br/>shared/solver.ts · zero deps"]

    subgraph MED["Gemini 4 + Google Search"]
        D1["Grounded Mediator<br/>compromise drafts & polls"]
        D2["Audio Briefing 🔊<br/>Gemini audio"]
    end

    OUT["SolvedConsensus<br/>dates · budget · conflicts · readiness<br/>Telegram replies + web dashboard"]

    IN --> EX --> C --> MED --> OUT
```

The single Express server (one Cloud Run service) serves both the React dashboard and the API/webhook. Same shapes cross every boundary — see `shared/types.ts`.

**Why split LLM from solver?** Gemini is excellent at *reading* messy human chat and unreliable at *deciding*. So Gemini only extracts; all planning math — date-window intersection, budget aggregation, supersession ("later message wins"), conflict detection, readiness scoring — is deterministic TypeScript. Same transcript in, same plan out, every time.

---

## The hard part + how we checked it

**The hard part:** extracting *mutable* constraints from how humans actually talk — Singlish, typos, voice notes, screenshots, retractions and out-votes — and producing a plan a group will *trust*. An LLM that silently invents a budget is worse than no tool at all.

**How we checked it:**

1. **Deterministic solver (`shared/solver.ts`)** — the decision core is a zero-dependency, pure-TypeScript module. No model calls, no temperature, no nondeterminism. Gemini proposes; the solver disposes.
2. **Provenance citations** — every extracted constraint carries a citation to the exact source message (sender + timestamp + quote). "Who said $400?" is one click, not an argument.
3. **Override tracking** — `ExtractedTripState.overrides` records every supersession: what changed, when, and which message did it. The audit trail answers *"why is the 19th gone?"* — because of *this* message, said *then*.
4. **6-scenario automated eval (`npm run eval`)** — scripted group chats run through extractor + solver, with expected outcomes asserted:

| # | Scenario | Asserted |
|---|----------|----------|
| 1 | Clean consensus | Dates + budget resolved, zero conflicts, readiness 100% |
| 2 | Date conflict | Two clashing date windows flagged, both cited |
| 3 | Budget overrun | Per-person cap breached; overshoot quantified |
| 4 | Retraction / supersession | Later message overrides earlier plan; override ledger updated |
| 5 | Voice + screenshot input | Voice transcript and image-extracted prices folded into state |
| 6 | Missing quorum | Unresolved constraints listed instead of a fake consensus |

The suite exits non-zero on any drift, so a prompt tweak that quietly breaks planning gets caught before it ships. Extraction degrades gracefully: with no `GEMINI_API_KEY`, a deterministic local parser keeps the solver working end-to-end.

---

## Telegram bot integration

**Option A — import a real group chat (zero bot setup):**
Telegram Desktop → open the group → ⋮ → **Export chat history** → *Machine-readable JSON* → upload `result.json` in the JioSync dashboard.

**Option B — live `@BotFather` bot:**
1. Message [@BotFather](https://t.me/BotFather) → `/newbot` → copy the token.
2. Deploy (below). The deploy script prints the exact command — then run it:
   ```
   https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=<SERVICE_URL>/api/telegram/webhook
   ```
   Expect `{"ok":true}`. If you set `TELEGRAM_WEBHOOK_SECRET`, append `&secret_token=<same value>`; JioSync verifies Telegram's `X-Telegram-Bot-Api-Secret-Token` header.
3. Add the bot to your trip group and use:

| Command | What it does |
|---------|--------------|
| `/jiosync` | Paste chat lines, a voice note, or a screenshot → re-extract and resolve the plan |
| `/status` | Current consensus: dates, budget, readiness score |
| `/conflicts` | Open conflicts, each with message citations |
| `/poll` | Turn the top conflict into a native Telegram poll |
| `/compromise` | Search-grounded compromise options (real dates/prices) |

---

## Local development

Requires **Node ≥ 22**. A Gemini key is optional (the deterministic fallback parser keeps everything else working).

```bash
cp .env.example .env        # add GEMINI_API_KEY, optionally TELEGRAM_* — .env is gitignored
npm install
npm run dev                 # Express API + Vite client (http://localhost:5174)
npm run eval                # 6-scenario solver eval suite — must stay green
npm run build               # client (Vite) + server (esbuild) bundles
npm start                   # run the production build locally
```

## One-command Cloud Run deploy

```bash
./scripts/deploy-cloudrun.sh
```

Builds from source (Cloud Build → `Dockerfile`) and deploys to Cloud Run in **`asia-southeast1`** (Singapore — same region as your users and your judges). Flags: `--project`, `--region`, `--service`. The script:

- verifies `gcloud`, authentication, and the project ID
- enables the required APIs (idempotent)
- forwards `GEMINI_API_KEY`, `GEMINI_MODEL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` from your shell or `.env` — **without ever printing their values**
- prints the live **service URL**, a health check, and the exact **`setWebhook` command** for your bot

Runs comfortably within the event's $50 per-person Google Cloud credits.

## Privacy & security

- API keys live in your shell or `.env` (gitignored) — never in the repo; Telegram sessions persisted by the server are gitignored too.
- The demo service is `--allow-unauthenticated` for judging convenience; add IAM or a webhook secret check before handling real group data.
- For production, move secrets from env vars to Google Secret Manager.

## License

[MIT](LICENSE) — © 2026 JioSync contributors.
