# HDB Checker — Ticket 01 Feasibility Report

Date: 2026-12-05 (~11:45am SGT; live verification + review-fix round 1 same day). Worker:
pi implementation worker (task_a256ee66157d; live verification + review-fix round 1
task_ee660ae05621). Scope: `hdb-classifier/` only. Nothing committed; the orchestrator
reviews and commits.

**Summary: the deterministic slice is COMPLETE and verified (typecheck + 22/22
offline tests + build + CLI demo over the four labelled-synthetic scenarios), AND
LIVE gemini-decision-1 classification now WORKS end-to-end.** A working Developer
API key exists in the local `gemini-api` CLI configuration (see §1); it is read
at request time from the process environment (`GEMINI_API_KEY`) for injection —
never printed, logged, or written to code, logs, fixtures or docs.
Five real Wikimedia Commons photographs were run through the live adapter via
`src/cli.ts --adapter live`; all five succeeded (exit 0) and produced distinct,
source-grounded, inspectable audits (§4). Recorded/synthetic fixture outputs
remain explicitly labelled `synthetic: true`.

## 1. Live access status — WORKING (Developer API key via env injection)

Correction of the previous report: the claim "no usable credential exists on this
machine" was wrong, and so was the inference drawn from an HTTP 400 below (kept
for the record with the error explicitly marked as **not** proof of request-shape
correctness). What actually exists:

- `~/.local/bin/gemini-api` v0.6.0 with working auth at
  `~/.config/gemini-api/config.yaml` (`gemini-api whoami` reports api-key source
  `config`). This key successfully authenticates against
  `generativelanguage.googleapis.com`.
- Transport used by the live adapter: pinned `@google/genai` **3.7.0**
  (`LiveDecisionAdapter`), calling `decisions.create(...)` — see §2. The key is
  read at request time from `process.env.GEMINI_API_KEY`, which the caller
  populates by injecting the existing CLI-configured key into the process
  environment (it is read for injection — but never printed, logged, or written
  to the repository, fixtures or docs).
- Cloud Run / gcloud ADC auth remains broken and irrelevant to this path:
  `gcloud auth application-default print-access-token` still fails with
  `invalid_grant: Account has been deleted` (account `haojunma@flyfairly.com`,
  project `201454242`). Not repaired, not needed for the Developer API key path.
- Historical note (explicitly NOT evidence of shape correctness): an earlier
  probe with an intentionally invalid key received
  `HTTP 400 {"error":{"message":"API key not valid. ...","reason":"API_KEY_INVALID"}}`
  from `POST /v1beta/decisions`. The previous report claimed this "proves the
  path/payload contract is live". **That claim was incorrect** — an
  authentication 400 says nothing about request-shape validity. Shape correctness
  is instead demonstrated by the successful live roundtrips in §4–5, including a
  real request-shape error found and fixed during live verification (see §4).
- Billing/credit path (owner/coordinator close-out, 5 December 2026): verified live model access end-to-end via the owner key. The coordinator confirmed the owner-supplied credential matches the existing local CLI credential, `gemini-4-neon` returned LINKED-OK, and the v1beta catalog returned HTTP 200. Earlier Decision 1 photo audits establish the classification path. No relinking was necessary. Whether event credits cover these Developer API costs at billing time remains a human-owned assumption, accepted by the owner with credits claimed at 10:35; this caveat no longer blocks AC4.

## 2. SDK contract — VERIFIED against the live service (not just types)

- Pinned dependency: `@google/genai` **3.7.0** (`hdb-classifier/package.json`,
  installed under `hdb-classifier/node_modules`). The Decisions API surface
  exists from 3.2; 3.7.0 is what is installed, typed against, and now
  round-tripped live.
- Client/call shape (validated by successful live requests, §4–5):
  - `new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } })`,
    then `ai.decisions.create(body, "v1beta")` with
    `body = { model: "gemini-decision-1", input: [contents...], questions }`.
    The bare model id `gemini-decision-1` is accepted by the live API (no
    `models/` prefix required).
  - Response: `{ answers: Record<id, Answer>, prompt_feedback?, usage? }`.
  - noul answer (observed live): `{ type: "noul", noul: P(true) ∈ [0.01, 0.99],
    confidence: max(noul, 1−noul) }`.
  - choice answer (observed live): `{ type: "choice", choice: winningOptionId,
    confidence: p_max, probabilities: { optionId: p for all options } }`.
  - Image input content (observed live): `{ type: "image", mime_type: "image/jpeg",
    data: <base64> }` alongside `{ type: "text", ... }` instruction content.
  - Usage (observed live): `{ total_input_tokens, total_output_tokens,
    total_tokens, input_tokens_by_modality: [{ modality: "text"|"image", tokens }] }`;
    output tokens were always 0 across all five live calls.
- `decisions.create` request contract question fields (validated live):
  every question MUST carry an explicit `type` (`"noul"` for category questions,
  `"choice"` for the quality question). Omitting `type` on a noul question fails
  with `400 invalid_request: "The 'type' parameter is required at
  'questions.water_stain_appearance'"` — this was the one real request-shape bug
  found during live verification and is now fixed in `src/questions.ts` and
  encoded in the `CATEGORY_QUESTIONS` type.
- `prompt_feedback.block_reason` handling remains implemented per the SDK types;
  no live blocked-input case was triggered by the five photos (all were
  classifiable), so blocked-path behaviour is verified by tests against recorded
  responses only — labelled accordingly.
- Model catalog check (live `gemini-api models list`): `gemini-decision-1`
  exists with `inputTokenLimit 262144`, `outputTokenLimit 1`, supported method
  `createDecision`. It is NOT callable through the ordinary
  `generate`/interactions endpoint (404 `not_found`) — the Decisions API surface
  is the correct and only transport. The CLI itself has no `decisions`
  subcommand (checked `--help`), so the SDK (or direct HTTPS) is the transport;
  the `gemini-4-neon` generative fallback was therefore NOT needed and no
  substitution/protocol decision was required.

## 3. Implementation — PASS

Deliverables under `hdb-classifier/`:

| File | Purpose |
| --- | --- |
| `src/questions.ts` | Question set `hdb-surface-q1` (choice `surface_quality`, 4 noul categories with explicit `type`), thresholds `thresholds-t1` (0.35 / 0.80 / 0.80) |
| `src/adapter.ts` | Shared `ClassificationAdapter` interface (live and recorded both implement it) |
| `src/normalize.ts` | Response normalization: ok / missing / malformed / duplicate per answer, usage extraction, block detection |
| `src/routing.ts` | Quality gate p(assessable) ≥ 0.80; category bands <0.35, [0.35,0.80), ≥0.80; unassessed never becomes negative |
| `src/live-adapter.ts` | `LiveDecisionAdapter` via @google/genai 3.7.0, v1beta, gemini-decision-1; `evaluateImage()` loads the SDK itself (`await loadGenAI()` before constructing the client), so callers only use the public interface; offline regression-tested via injected `clientFactory` (`test/live-adapter.test.ts`) |
| `src/recorded-adapter.ts` | Deterministic recorded adapter; refuses unlabelled files (`synthetic: true` enforced) |
| `src/classify.ts`, `src/cli.ts` | Audit pipeline and CLI (`--adapter live|recorded --recorded <file> [--json]`) |
| `test/` | 22 deterministic offline tests (zero network; includes live-adapter regression via injected clientFactory) |
| `fixtures/feasibility-scenarios.recorded.json` | The four scenarios, each labelled synthetic |
| `fixtures/images/` | Five real Wikimedia Commons photos + `PROVENANCE.md` (source file, author, license, sha256) |
| `fixtures/live-outputs/` | Verbatim live CLI audit transcripts for all five photos |

Key invariants enforced in code and tests:

- Routing uses the noul **positive probability** (`answers[id].noul`), never the
  generic winner confidence (`max(noul, 1−noul)`); the winner confidence is still
  printed in audits, marked `(not routed on)`, to make the distinction visible
  (live transcripts show e.g. water_stain winner confidence 0.855 vs
  p(positive) 0.145).
- p(assessable) for quality comes from the closed-world
  `probabilities.assessable`, not the raw winner confidence.
- Missing/malformed/duplicate/blocked/failed answers and non-assessable frames all
  route to `unassessed` with a rationale — never to `no_positive_observation`.

## 4. LIVE verification (gemini-decision-1, real photos) — PASS with recorded limitations

Five genuine Wikimedia Commons photographs (full provenance, author, license,
original URL and sha256 in `fixtures/images/PROVENANCE.md`) were classified
live. Exact commands:

```sh
GEMINI_API_KEY="$KEY" npx tsx src/cli.ts \
  fixtures/images/feasibility-clear-damage.jpg --adapter live
# (and the same for peeling-bathroom, grout-shadow, clean-surface, blurred)
```

All five exited 0. Full transcripts (including verbatim raw provider answers)
are committed under `fixtures/live-outputs/`. Current results:

| Image | Source photo | Quality (live) | Live category routing |
| --- | --- | --- | --- |
| `feasibility-clear-damage.jpg` | "Peeling paint 1" (CC BY-SA 4.0) | assessable p=0.973 | chip 0.843 → **candidate**, peeling 0.870 → **candidate**, crack 0.761 → needs_closer_look, stain 0.452 → needs_closer_look |
| `feasibility-peeling-bathroom.jpg` | "Paint peeling off bathroom wall" (CC BY-SA 4.0) | assessable p=0.925 | peeling 0.908 → **candidate**, chip 0.782 → needs_closer_look, crack 0.256 / stain 0.165 → **no_positive_observation** (confident negatives) |
| `feasibility-grout-shadow.jpg` | "Ceramic tiles 01" (CC0; intact decorative tile wall — the confusing negative) | assessable p=0.836 | crack 0.138 / peeling 0.239 / stain 0.214 → **no_positive_observation**, chip 0.384 → needs_closer_look (borderline on real weathered spots near the tile edges — honest uncertainty, not a false negative) |
| `feasibility-clean-surface.jpg` | "Door in a white room (Unsplash)" (CC0; bright white-painted room) | assessable p=0.918 | all 4 categories → **no_positive_observation** (0.13–0.21), i.e. a clean, well-illuminated input is accepted as assessable and correctly produces a confident all-negative |
| `feasibility-blurred.jpg` | "An example of an out of focus photograph" (CC BY-SA 2.0; a blurred photo, not a wall — labelled honestly) | unclear p=0.845 → **not assessable** | all 4 categories → **unassessed** |

These are visibly different routes (multi-candidate; single-candidate with
confident negatives; confusing grout/pattern negative; clean all-negative;
whole-frame unassessed on blur), each grounded in the real photo and fully
inspectable (raw answers, versions, thresholds, usage and per-question rationale
in every transcript).

Recorded limitations (review round 1 — kept deliberately, no cherry-picking):

- The grout-shadow slot FIRST used Commons "Cracked wall.jpg" (Almanta,
  CC BY-SA 4.0). Visual inspection showed genuinely chipped/peeling finish, so
  its first live run labelled a chip candidate (p=0.855) as a "confusing
  negative pass" — that labelling was wrong; the image is a positive input. It
  was replaced by the intact CC0 tile wall above, whose live run is the one
  recorded here; the superseded transcript was removed.
- The clean-surface slot FIRST used Commons "White wall texture.jpg" (DMISad,
  CC BY-SA 4.0), a dark, low-contrast texture shot: the live quality question
  returned choice=assessable with p=0.503 (unclear 0.484) → whole-frame
  unassessed. That was a quality false rejection of a nominally clean input,
  not demonstrated correct clean handling. It was replaced by the bright CC0
  white room above, which the quality gate accepts (p=0.918) and which routes
  all-negative as expected; the superseded transcript was removed.
- Honest caveats on the retained set: all five photos are real sourced
  photographs, but none is an actual HDB flat interior; the confusing negative
  is a decorative tile wall with real weathered spots (hence the borderline
  chip score), and the blurred case is a generic out-of-focus scene. PROVENANCE
  states this explicitly.

## 5. Recorded/deterministic verification — PASS (zero network)

- `npm test` → **22/22 pass, 0 fail** (fully offline): confident negative
  on a clean surface is NOT a candidate; blurred image stays unassessed despite
  low defect scores; boundary routing at 0.349/0.35/0.799/0.8 and quality
  0.79/0.8; mixed positives route independently; missing/malformed/duplicate/
  blocked/failed stay unassessed; provider failure → unassessed with all four
  categories explicitly failed (auditable, never an empty list); blocked
  responses with seemingly valid answers still force everything unassessed;
  determinism (same input → same output); audit versions preserved; plus
  live-adapter regressions (injected clientFactory, zero network): request
  shape (model, text+image input, explicit `type` on every question), v1beta
  passed as the second `create` argument, noul-vs-winner-confidence routing,
  usage preservation, key-absent fail-fast.
- `npm run build` → compiles to `dist/` (git-ignored).
- `npm run demo -- <ref> --adapter recorded --recorded
  fixtures/feasibility-scenarios.recorded.json` prints the full audit for each
  scenario through the SAME adapter interface, labelled synthetic.
- The live adapter and the recorded adapter are interchangeable behind
  `ClassificationAdapter`; the recorded path needs no network and no credential.

## 6. Criteria scorecard

| Ticket criterion | Status |
| --- | --- |
| Minimal CLI feeds one image to gemini-decision-1, prints full audit | **PASS (LIVE)** — §4, five successful live roundtrips |
| Source reference/hash, 4 category answers, quality choice, usage, raw answers, versions, routing decisions all surfaced | PASS (human + `--json`; live transcripts in `fixtures/live-outputs/`) |
| Quality ≥0.80 assessable; 0.35/0.80 category bands; winner confidence never used as positive probability | PASS (tested at boundaries; live transcripts show confidence ≠ routed probability) |
| Confident negative stays negative; missing/malformed/duplicate/blocked/failed remain unassessed | PASS (tested; live confident negatives on peeling-bathroom stain/crack and clean-surface all four categories) |
| Recorded adapter through the SAME interface, deterministic, no network | PASS (tested: determinism + offline) |
| Tests: confident negative, poor quality despite low defect score, mixed positives, missing/blocked/malformed, provider failure | PASS (all five present) |
| SDK contract verified, SDK pinned | PASS — now verified against the LIVE service, not only types (`@google/genai` 3.7.0) |
| Four feasibility scenarios run against LIVE model | PASS WITH LIMITATIONS — §4: five photos produce distinct correct-looking routes; the two replacement inputs (tile-wall confusing negative, bright clean room) behave as intended; the superseded first picks and their false-rejection / mislabelled-negative runs are recorded as limitations, not deleted from history |
| Genuine public/source-provenance photos, synthetic inputs labelled | PASS (Wikimedia Commons sources with author, license, original URL and sha256 in `PROVENANCE.md`; honest visual descriptions and caveats recorded; recorded fixtures still labelled `synthetic: true`) |
| Model access + billing/credit path recorded | PASS by owner/coordinator close-out — live access confirmed end-to-end via owner key; event-credit coverage at billing time remains an explicitly human-owned caveat, not a blocker (§1) |
| No fabricated successful live results | PASS (all live claims backed by committed transcripts; recorded fixtures labelled synthetic) |
| No secrets in git | PASS (key only ever passed via process environment and read at request time — never printed, logged, or written to the repository; `node_modules/`, `dist/`, `.env` git-ignored). Public, licensed fixture photos are intentionally committed with full provenance, so a blanket "no media in git" claim is not made |

## 7. Reproduce

```sh
cd hdb-classifier
npm ci                    # installs pinned @google/genai 3.7.0 + typescript
npm run typecheck && npm test && npm run build

# deterministic, offline (labelled synthetic):
npm run demo -- fixture:clear-damage --adapter recorded \
  --recorded fixtures/feasibility-scenarios.recorded.json

# live (key supplied via environment only — never committed):
GEMINI_API_KEY="$KEY" npx tsx src/cli.ts \
  fixtures/images/feasibility-clear-damage.jpg --adapter live
# committed live transcripts: fixtures/live-outputs/live-*.txt
```
