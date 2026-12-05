# hdb-app — Ticket 03b verification: grounded descriptions, cap never removes findings

Scope of this slice (owned files only):
- `hdb-app/src/descriptions.ts` — new description module (public seam: `describeFindings`)
- `hdb-app/test/descriptions.test.ts` — deterministic test suite (injected provider; no network)
- `hdb-app/VERIFICATION-03b.md` — this file

No shared files were modified by this slice except one reconciled optional field in
`hdb-app/src/types.ts` (`AnalysisLimitations.descriptionLimitations?: string[]`), which
ticket 03 owns and had already extended mid-run; the field is additive/optional and
compiles clean with 03's in-flight types. Ticket 03's `analysis.ts` / `server.ts` /
`live/` changes are not mine.

## What the module does

`describeFindings(result: AnalysisResult, evidence: Map<string, Buffer>, options?: DescriptionOptions)`
attaches a tentative, visible-observation-only description to every existing finding:

- **Grouping**: findings are grouped only by exact `(frameId, category)` — different
  physical issues are never auto-merged. Group repeats share one provider call.
- **Grounding**: each scheduled group's provider input carries the ACTUAL source frame
  bytes (`imageBase64` round-trips exactly the evidence-map payload), the category, the
  frame id and the frame MIME type. The default provider sends one `generateContent`
  call with the inline image plus a constrained JSON `responseSchema`
  (`observation / tentativeLocation / alternativeExplanation / nextCheck / outcome`
  enum `supported|unclear|not-supported`) to the pinned model `gemini-4-neon`
  (`HDB_DESCRIPTION_MODEL` runtime override; API key from `GEMINI_API_KEY` /
  `GOOGLE_API_KEY` runtime env only — never printed, logged or copied).
- **Prohibited claims**: the prompt forbids cause / measurement / severity / compliance
  / safety conclusions AND the defensive validator (`validateDescriptionResponse`)
  rejects any response whose fields match prohibited-claim patterns, wrong shape,
  over-length fields (>400 chars) or an out-of-enum outcome. Rejected/malformed/failed
  responses fall back to the category template.
- **Cap**: at most `MAX_DESCRIPTION_GROUPS = 10` groups get model descriptions per run
  (`MAX_DESCRIPTION_CONCURRENCY = 2`, finite `DESCRIPTION_REQUEST_TIMEOUT_MS = 30 000`
  per request, injectable `requestTimeoutMs` for tests, one attempt — no retry loop).
  Beyond-cap groups keep template descriptions; a visible
  `limitations.descriptionLimitations` entry states the cap and counts.
- **Never removes findings**: the output is a NEW result object; every original finding
  is retained in original order with unchanged `route`, `category`, `frameId`,
  `timestampMs`, `pPositive`. A `not-supported` model outcome is recorded verbatim and
  changes nothing about the finding's route or presence — reviewer/classifier
  disagreement stays in the review queue beside the classifier route. Owner review
  state is never touched (it does not live in the analysis result).
- **Total failure**: if every scheduled description fails, all findings keep template
  descriptions and an explicit "No model descriptions could be produced" limitation is
  pushed. Findings are never dropped, reordered or merged in any path.

Ticket 03's server will call this once after `analyseVideo` and before the response;
server.ts was NOT modified by this slice.

## Commands and results (this machine, node v24.23.0)

Run from `hdb-app/`.

| Check | Command | Result |
|---|---|---|
| Description tests | `npx tsx --test test/descriptions.test.ts` | **19/19 pass** |
| Standalone typecheck of the module | `npx tsc --noEmit src/descriptions.ts --ignoreConfig` | PASS (0 errors) |
| hdb-app project typecheck | `npx tsc --noEmit` | 0 errors in `src/descriptions.ts`, `test/descriptions.test.ts`, `src/types.ts`; remaining 6 errors are all in `live/server.ts` (another worker's in-flight file, not this slice) |
| Combined suite | `npx tsx --test test/descriptions.test.ts test/analysis.test.ts test/server.test.ts` | 35/35 pass (when run without other workers' concurrent test processes; see note below) |

Note on combined runs: `test/analysis.test.ts` and the ticket-03 `uncertainty.test.ts`
assert that NO `hdb-analysis-*` directory exists in the SHARED `/tmp` and that abort
scheduling stops at exact call counts. When several ticket workers run tests
concurrently on this machine (observed during this session), those assertions count
OTHER workers' temp dirs and fail spuriously. In isolation, or in a combined run
without concurrent workers, they pass. This is a test-isolation limitation of the
existing ticket-02/03 tests, not a defect in the description module.

## Test coverage (test/descriptions.test.ts, all deterministic)

- well-formed payload accepted; malformed shapes / over-length / bad enum / empty
  fields rejected; prohibited cause / measurement / severity / compliance / safety
  wordings each rejected by the validator;
- prohibited-claims detector flags risky wording and passes clean wording;
- payload parsing accepts object, JSON string, SDK `{text}`, SDK
  `candidates[0].content.parts[0].text`, `{description:{...}}` wrappers;
- public `describeFindings`: every finding retained in order with exact sources
  (`model` / `template`); provider received the actual evidence bytes (base64 equality)
  for each exact `(frameId, category)` group; input result never mutated;
- same-frame same-category repeats share one group and one call; different categories
  on one frame are separate groups (no auto-merge of distinct physical issues);
- cap: 14 groups → exactly 10 model calls, 4 template, every finding retained, visible
  cap limitation (`MAX_DESCRIPTION_GROUPS` asserted = 10);
- provider error → template + failure limitation; timeout (never-resolving provider
  with injected 50 ms deadline) → template; malformed → template; prohibited claims →
  template; total failure → all templates + "No model descriptions could be produced";
- `not-supported` outcome stays visible, finding retained, route unchanged;
- missing evidence bytes → no provider call, template fallback;
- empty findings → no calls, honest "no findings" limitation, nothing fabricated;
- peak concurrency measured ≤ 2;
- response schema is a constrained JSON schema with the required outcome enum;
- category templates exist for all four enabled categories, stay tentative and contain
  no prohibited claims (validated against the same detector).

## Live model verification — original worker status and host follow-up

Host follow-up on 5 December 2026: the orchestrator injected the owner-verified
CLI-config credential into a child process and called the real default provider
once with the sourced clear-damage photograph. The existing 30-second abort
fired after 30,711 ms. Saved result: `verification/description-live-smoke.json`.
Successful live description output/grounding remains unverified; template
fallback preserves findings. This timeout does not block integration, per the
coordinator's explicit instruction. The historical worker account below explains
why its own tests made no live call.

No live Gemini description call was made from this slice, for these reasons:

1. **No API key in this environment.** `GEMINI_API_KEY` and `GOOGLE_API_KEY` are both
   unset in the runtime where the tests and this verification ran. The default
   provider therefore throws a clear "key not set" error and the caller falls back to
   template descriptions by design.
2. **Paid-call policy.** The brief prohibits bulk paid calls; a live smoke was allowed
   only via the runtime if a key was present. It was not, so none was attempted.

Consequently, the following remain UNVERIFIED against the real service and are
implementation limits, not verified behaviour:

- actual response contract of `gemini-4-neon` through `@google/genai` 3.7.0
  `models.generateContent` with `responseMimeType: "application/json"` +
  `responseSchema` (the request shape follows the installed SDK's typed
  `GenerateContentParameters`; the response parsing handles both `response.text` and
  `candidates[0].content.parts[0].text`, but no real response has been observed);
- real-model grounding quality, latency distribution and output compliance with the
  prohibited-claim rules on actual HDB footage;
- whether `gemini-4-neon` is the correct/available pinned model name in the owner's
  project (it is the brief's default; `HDB_DESCRIPTION_MODEL` can override without a
  code change).

Recommended before the demo: one live smoke with the owner key through the public
`describeFindings` seam on a real extracted frame, asserting a `source:"model"`
description appears and the outcome enum is honoured.

## Integration notes for ticket 03

- `describeFindings` is synchronous-safe to call once after `analyseVideo`: it needs
  the `AnalysisResult` plus a `Map<frameId, Buffer>` of the actual evidence bytes
  (the server already stages these for `/api/frame/:id`).
- The result's `limitations.descriptionLimitations: string[]` carries the cap / failure
  / model-name / scope limitations; the UI should surface them next to the existing
  analysis limitations.
- Failure semantics: the function itself only rejects on programming errors (bad
  input); every per-group model failure is contained and template-backed, so the
  server response is never lost to a description outage.
