# Ticket 01 — A real image produces an auditable classification

**Status:** implemented (deterministic path verified; live path blocked on credentials — see `FEASIBILITY.md`)

A minimal CLI feeds one real image to the live Gemini Decision 1 classifier
(`gemini-decision-1` through the Decisions API) and prints an inspectable,
auditable result: source image reference/hash, all four independent `noul`
category answers, the `surface_quality` choice answer, provider usage, raw
provider answers, question/schema/threshold versions and the routing decision
per category.

## Layout

```
hdb-classifier/
  src/
    questions.ts        versioned question set (1 choice + 4 noul), schema + thresholds
    adapter.ts          ClassificationAdapter interface + AnswerStatus classification
    routing.ts          positive-probability routing (never the winner confidence)
    normalize.ts        response validation/normalization shared by both adapters
    live-adapter.ts     live Decisions API adapter (@google/genai, decisions.create)
    recorded-adapter.ts deterministic recorded-response adapter (no network)
    classify.ts         runClassification(): route one image through an adapter
    cli.ts              `hdb-classifier <image> [--adapter live|recorded] [--json]`
    index.ts            public entry point
  test/
    fixtures.ts         recorded provider responses (labelled synthetic)
    classify.test.ts    deterministic offline tests (node:test + tsx)
  fixtures/
    *.json              example audit outputs from the recorded adapter (clearly synthetic)
  FEASIBILITY.md        live access / SDK / billing status, per-scenario results
  package.json          pinned SDK: @google/genai 3.7.0
```

## Commands

```sh
cd hdb-classifier
npm ci                      # or npm install (installs pinned @google/genai 3.7.0)
npm run typecheck
npm test                    # offline, no network
npm run build

# Offline demo against the recorded adapter (no network, labelled synthetic):
npm run demo -- test/fixtures/clear-damage.jpg

# Live call (needs GEMINI_API_KEY with Decisions API access; see FEASIBILITY.md):
node dist/cli.js path/to/photo.jpg --adapter live
#   env: GEMINI_API_KEY=... (key never printed)
```

CLI output includes: image path + sha256, question/schema/threshold versions,
each category answer with `pPositive` vs winner `confidence`, the quality gate
result, the routing decision (`candidate` / `needs_closer_look` /
`no_positive_observation` / `unassessed`), raw provider answers, and provider
usage (token counts) when present.

## Semantics

- Routing uses each category's positive probability (`noul`), never the generic
  winner `confidence` (which is `max(noul, 1 - noul)`).
- Quality gate: `assessable` requires `p >= QUALITY_ASSESSABLE_MIN` (0.80).
  `unclear`/`blocked`/failed quality answers leave the sample unassessed.
- Bands: `< 0.35` → `no_positive_observation`, `[0.35, 0.80)` →
  `needs_closer_look`, `>= 0.80` → `candidate` (only on assessable frames).
- Missing, malformed, duplicate, blocked or failed answers are `unassessed`
  and never become negatives.
