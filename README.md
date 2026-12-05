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

1. **Deterministic solver (`shared/solver.ts`)** — the decision core is a zero-dependency, pure-TypeScript module. No model calls, no temperature, no nondeterminism. Gemini proposes; the solver disposes. (Extraction runs at `temperature: 0.15` with `thinkingConfig: { thinkingLevel: 'low' }` — a cheap reading pass. That temperature does **not** pin determinism; the solver does, and every number the plan rests on is decided there.)
2. **Provenance citations** — every extracted constraint carries a citation to the exact source message (sender + timestamp + quote). Quotes are snapped to whole words at both ends, so evidence never opens or closes mid-word, and every quote is an exact substring of its message. "Who said $400?" is one click, not an argument.
3. **Override tracking** — `ExtractedTripState.overrides` records every supersession: what changed, when, and which message did it. The audit trail answers *"why is the 19th gone?"* — because of *this* message, said *then*.
4. **9-case automated eval (`npm run eval`)** — scripted chats run through the real extractor + solver, with expected outcomes asserted (`scripts/eval-solver.ts` is the source of truth; the ids below are its case ids verbatim):

| # | Case id | Stage | Asserted |
|---|---------|-------|----------|
| 1 | `telegram/json-export-parse` | extract | Telegram `result.json` (entity arrays, voice/photo media, service skip) and plain-text paste logs parse to deterministic ids and timestamps |
| 2 | `dates/override-superseded-unlocks-window` | solve | A superseded `unavailable` constraint stops blocking the window; the grid shows the new availability and carries the new citation |
| 3 | `budget/binding-hard-cap-flags-expensive-dest` | solve | Lowest hard cap binds the group; expensive destinations raise `BUDGET_EXCEEDED` with exact per-person shortfalls, the cheap one fits everyone |
| 4 | `dietary/halal-veto-flags-non-halal-dest` | solve | A hard halal rule raises a `DIETARY_GAP` blocker against a non-halal destination, and ranking demotes it |
| 5 | `dates/zero-full-attendance-surfaces-clash` | solve | When no window fits everyone, the max-attendance window ranks first **and** a `DATE_CLASH` blocker cites the blocking messages |
| 6 | `pace-and-split/multi-conflict-detection` | solve | `PACE_MISMATCH` + `SPLIT_DESTINATION` fire together, `topDestination` nulls out, readiness takes the penalty |
| 7 | `citations/zero-mid-word-chops` | extract | All 3 bundled sample chats: 0 citations start mid-word, 0 end mid-word, 100% resolve to real `messageId`s and are exact substrings |
| 8 | `extractor/malformed-and-member-departure` | extract | Inverted "Apr 20 to 17" normalises, a 4-month chat clamps to the 45-day grid ceiling, `-$300`/NaN budgets never become caps, and a mid-chat dropout supersedes cleanly into the override ledger |
| 9 | `extractor/voice-screenshot-and-contradiction` | extract | A `result.json` with a voice-note transcript + flight-screenshot caption: the later date/budget contradiction is tracked (`previousMaxSgd` 700 → 900) with citation provenance intact |

The suite exits non-zero on any drift, so a prompt tweak that quietly breaks planning gets caught before it ships. Extraction degrades gracefully: with no `GEMINI_API_KEY`, a deterministic local parser keeps the solver working end-to-end (the eval hides any developer key so it never becomes a network test).

**Model chain** (`GEMINI_MODEL_CHAIN`): `gemini-4-hydrogen` → `gemini-4-neon` → `gemini-3.5-flash-lite`. Override the first entry with `GEMINI_MODEL`. The retired `gemini-2.5-*` tier is gone — it shut down on 1 Dec 2026 — and extraction sends `thinkingConfig: { thinkingLevel: 'low' }` (never the deprecated `thinkingBudget`, which Gemini 3.5+ models reject).

---

## Telegram bot integration

**Option A — import a real group chat (zero bot setup):**
Telegram Desktop → open the group → ⋮ → **Export chat history** → *Machine-readable JSON* → upload `result.json` in the JioSync dashboard.

**Option B — live `@BotFather` bot:**
1. Message [@BotFather](https://t.me/BotFather) → `/newbot` → copy the token.
2. Set `TELEGRAM_WEBHOOK_SECRET` to a long random string — **required** once a bot token exists (see the auth rules below).
3. Deploy (below). The deploy script prints the exact command — then run it:
   ```
   https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=<SERVICE_URL>/api/telegram/webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>
   ```
   Expect `{"ok":true}`. Telegram echoes the secret back on every update as `X-Telegram-Bot-Api-Secret-Token`; JioSync compares it in constant time.
4. Add the bot to your trip group and use:

| Command | What it does |
|---------|--------------|
| `/jiosync` | Paste chat lines, a voice note, or a screenshot → re-extract and resolve the plan |
| `/status` | Current consensus: dates, budget, readiness score |
| `/conflicts` | Open conflicts, each with message citations |
| `/poll` | Turn the top conflict into a native Telegram poll |
| `/compromise` | Search-grounded compromise options (real dates/prices) |

### Webhook & outbound-send auth

| Route | Gate |
|-------|------|
| `GET /healthz` | none — trivial `200 {"ok":true}` liveness probe (no store init, no I/O) |
| `GET /api/health` | none — richer report (model chain, engine, session count, data dir) |
| `POST /api/telegram/webhook` | `X-Telegram-Bot-Api-Secret-Token` must match `TELEGRAM_WEBHOOK_SECRET` → **401** missing, **403** wrong. A live `TELEGRAM_BOT_TOKEN` **without** a configured secret is refused (403) rather than left open. A configured secret is enforced even in keyless simulation mode. |
| `POST /api/telegram/broadcast` | requires **both** an explicit `{ "confirm": true }` in the JSON body (**400** without it, even in simulation mode) **and** the secret header (**401** missing / **403** wrong or unconfigured) |
| `POST /api/sessions/:id/telegram/poll` | pushes to a real group only when `TELEGRAM_BOT_TOKEN` is set — then it needs the secret header **and** `confirm: true`. Keyless simulation stays open so the dashboard's demo button keeps working. |

Example operator broadcast:

```bash
curl -X POST "$SERVICE_URL/api/telegram/broadcast" \
  -H "content-type: application/json" \
  -H "X-Telegram-Bot-Api-Secret-Token: $TELEGRAM_WEBHOOK_SECRET" \
  -d '{"chatId":"-100xxxxxxxx","text":"Itinerary locked 🎉","confirm":true}'
```

---

## Local development

Requires **Node ≥ 22**. A Gemini key is optional (the deterministic fallback parser keeps everything else working).

```bash
cp .env.example .env        # add GEMINI_API_KEY, optionally TELEGRAM_* — .env is gitignored
npm install
npm run dev                 # Express API + Vite client (http://localhost:5174)
npm run eval                # 9-case solver + extractor eval suite — must stay green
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

The image is multi-stage and ends as the unprivileged `node` user; `/app/data/sessions` is created and chowned **before** `USER node`, and the container exports both `JIOSYNC_DATA_DIR` and its `DATA_DIR` fallback so the session mirror lands on the mounted volume.

Runs comfortably within the event's $50 per-person Google Cloud credits.

## Privacy & security

- API keys live in your shell or `.env` (gitignored) — never in the repo; Telegram sessions persisted by the server are gitignored too.
- Webhook and outbound bot routes are secret-gated as documented above; `GET /healthz` and `GET /api/health` are the only unauthenticated reads, and both are read-only.
- The demo service is `--allow-unauthenticated` for judging convenience, which is why the destructive routes carry their own secret + `confirm` gates; add Cloud Run IAM for anything handling real group data.
- For production, move secrets from env vars to Google Secret Manager.

## License

[MIT](LICENSE) — © 2026 JioSync contributors.
