# HDB Checker technical plan

Draft · 5 December 2026 · Companion to [the product spec](HDB-CHECKER-SPEC.md)

This plan applies Matt Pocock’s [codebase-design skill](/home/haojun/.pi/agent/skills/mattpocock/codebase-design/SKILL.md) and the vertical-slice and dependency principles in [to-tickets](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-tickets/SKILL.md). The slices below are a proposed local breakdown, not published tracker tickets or an instruction to start implementation.

## Selected approach

Use Gemini Decision 1 to classify deterministic images extracted from the owner’s recording. Use regular Gemini only to describe candidate evidence. Keep capture, classification and explanation distinguishable in the results.

The principal design question is whether the complete workflow can surface useful visible issues at an acceptable review burden. Neither the model name nor a valid typed response answers that question. The first deliverable is an executable feasibility check, followed by a thin deployed video-to-evidence flow.

### Why images first

Two approaches were considered:

| Approach | Strength | Cost or limitation |
|---|---|---|
| Whole video → category decisions | Fewer application requests; retains motion context | A closed-set category answer alone does not locate individual defects or produce a source frame; localization needs additional work |
| Timestamped frames → category decisions | Exact source evidence; straightforward per-frame quality/coverage accounting | Many requests; misses between samples; loses motion information |

Choose timestamped frames for the visible-surface MVP. This is a design choice, not an assertion that Decision 1 lacks video input. Keep native-video generative analysis as an evaluation baseline. Door operation and other temporal diagnoses remain outside the enabled category set.

## Modules and interfaces

Use Matt Pocock’s **deep module** principle: hide decoding, provider contracts, question evaluation and failure handling behind a small interface. Callers should not orchestrate individual frame calls.

### Inspection analysis module

**Interface:** analyse one bounded video with an inspection/run ID, area label and cancellation signal; return an analysis result with evidence, findings, coverage, limitations and usage metadata.

**Implementation:** validate/decode media, create the frame manifest, classify samples, route probabilities, propose repeat groups, request optional descriptions, validate responses and release temporary files. Questions, thresholds, sampling and request budgets are versioned internal configuration.

**Invariants:** every finding references existing source evidence; frame timestamps are source presentation timestamps; probabilities are validated; a failure never counts as a negative answer; ambiguous evidence survives review; results never change owner review state.

**Error modes:** invalid input before paid processing; unsupported decoder; classifier unavailable; no assessable samples; partial completion; request cancelled. Invalid input returns an actionable error. Valid footage with poor visibility returns an assessment result describing that limit. When some frames succeed, provider failures return partial evidence with unassessed sample ranges.

This is the main **seam**. The CLI evaluation runner and HTTP handler cross the same interface; they should not duplicate analysis logic.

### Classification adapter

**Interface:** evaluate one source image against the versioned question set and return typed answers plus provider usage and failure information.

**Adapters:** a live Decision 1 adapter and a recorded-response adapter for deterministic integration tests. These are real variations, so the seam earns its place. Do not build a generic multi-provider framework.

The live adapter normalizes the current SDK response and validates answer IDs, types, values and completeness. Missing data remains missing. A blocked request is not an empty successful classification. SDK/provider drift stays here.

### Evidence description module

**Interface:** describe a bounded group of candidate source frames and the category to check; return a short observation, tentative location, alternative explanation, next check and supported/unclear/not-supported outcome.

Failure yields a template description and preserves the candidate. This module cannot create new categories, issue safety conclusions or silently delete a classifier finding. It does not have authority to mark owner review complete.

### Inspection review module

**Interface:** apply explicit owner actions to a completed or partial analysis, and produce a report from kept findings.

It owns keep/dismiss, edits, manual findings, merge/split and local restoration. The source analysis is immutable; owner actions are stored separately. Analysis reruns have separate run IDs and cannot overwrite prior corrections without explicit reconciliation.

## Classification questions and routing

Start with four core category questions and one quality question per image. Enable experimental categories only after evaluation supports them.

| Question ID | Type | Intended judgment |
|---|---|---|
| surface_quality | choice | Assessable visible surface, unclear visual evidence, or blocked/no useful surface |
| visible_crack | noul | A visibly irregular crack-like break, considering joints, patterns, shadows and cables as alternatives |
| visible_chip | noul | A visibly broken or missing piece of a finish, considering dirt and reflections |
| peeling_finish | noul | Visible lifted, flaking or blistered paint/finish, considering lighting and texture |
| water_stain_appearance | noul | Visible discoloration consistent with a water stain; no claim about active moisture or cause |

The same image can satisfy several defect questions. Do not use a single exclusive “crack/chip/stain/none” choice for multi-defect scenes. Quality and category questions are evaluated against the image, not sequentially inside the model; code combines their answers.

For each enabled category, use the probability of the positive outcome for routing. The generic winner-confidence field is not a defect score. Preserve the raw answer, question version and routing decision for audits. These details follow the [current contract](https://aistudio.google.com/api-reference/decisions); verify it against live responses before coding assumptions into the application.

Initial bands are development hypotheses from the spec, not tuned settings. On good evidence they produce a candidate, a closer-look item or no positive observation for that sample. On poor, failed or missing evidence they produce an unassessed sample. Quality uncertainty must not be converted into a clean result.

Threshold tuning must consider repeated checks: even a modest frame-level false-positive rate can create many flags across a video. Measure distinct false issues and review items per minute after grouping; do not infer clip-level accuracy from one classification’s score.

## Media and evidence handling

1. Stream the accepted upload into a unique temporary directory. Check bytes and media metadata before model work. Probe and decode with process timeouts, output limits and argument arrays; uploaded names are never shell commands.
2. Sample at the spec’s cadence and resolution. Decode according to actual presentation timestamps, including variable-frame-rate video; do not reconstruct timestamps from assumed frame numbers. Record rotation, dimensions and the exact extraction policy.
3. Give each frame a stable ID, source timestamp, image hash and extraction metadata. Pass a detail-preserving image to classification. Thumbnail resizing is a display concern and must not silently lower model input detail.
4. Process frame calls with bounded concurrency and the shared analysis deadline. Avoid queuing every image as a second base64 copy in memory. Record missing frames and interrupted sample ranges.
5. Initially return each candidate observation separately. Proposed repeat groups must retain their member observations. Grouping all adjacent same-category frames is unsafe when the camera pans across two distinct defects; uncertain associations remain separate until owner review.
6. Describe at most the configured group budget. Retain remaining classifier findings with templates and expose that descriptions were limited; a description cap must not silently truncate detection coverage.
7. Return an evidence package capped initially at 16 MiB. Repeated categories in one frame share its image. If the budget cannot retain all required evidence, return explicit partial results and affected ranges, never findings with missing images presented as complete. Evaluation counts omitted known issues as misses.
8. Clean up temporary media in all exit paths. Source and review persistence live on the owner’s device for this MVP.

Frame sampling cannot establish that every wall or fixture appeared. Show sample-completion counts and time ranges without claiming “95% of your home inspected”.

## Google setup and deployment

- Create or select the intended Google Cloud project with billing enabled. Keep the Gemini Developer API credential on the server using Secret Manager-backed configuration. Check model access and inference billing separately; event Cloud credits are not proof of Developer API credit coverage.
- In Google AI Studio, test the core question set against clear, confusing-negative and blurred images using the [official Decisions API example](https://aistudio.google.com/docs/decisions-api). If the UI does not expose the exact contract, use its API key with the official SDK example locally. AI Studio can scaffold the interface after this spike.
- Pin a working SDK version supporting `decisions.create` and record it with the live contract test. If the SDK lacks support but the account exposes the documented beta endpoint, a small REST adapter is acceptable. If model access itself fails, record the blocker and keep the planned architecture explicit.
- Package the frontend, Node server and FFmpeg/ffprobe in one container. Serve the static app and analysis operation from Cloud Run. Use the runtime port configuration and a separate health check.
- Start with low instance/request concurrency, bounded per-request frame concurrency and finite maximum instances. Set provider quotas where available. Budget alerts help visibility but are not hard spend caps; do not advertise them as enforcement.
- Bound the full request, including upload, extraction, model work and response serialization. A transient retry consumes the same deadline and budget. On deadline, stop scheduling work and return completed evidence as partial if a response is still possible; an infrastructure-disconnected request is restored locally as retryable.
- The basic multipart response supplies phase-neutral waiting UI. If live progress is needed later, add a stream within the same request. Avoid introducing a separate server-memory job-status store that breaks on instance changes.
- Verify original evidence, phone playback and report printing on the deployed URL. Log stage timings and usage without raw media or personal notes.

## Proposed build slices

Each slice is a narrow complete path that can be demonstrated or verified. The dependency graph is a plan; no agents or tracker tickets are dispatched by this document.

### 01 — A real image produces an auditable classification

**Blocked by:** none.

**Delivers:** a minimal developer view or CLI accepts an image, calls real Decision 1 and displays the source image reference, category answers, quality answer, usage and route.

**Done when:** clear damage, a clean image, a grout/shadow negative and blurred footage produce inspectable results; a confident negative is handled correctly; missing or blocked answers stay unassessed; model access, SDK and billing path are recorded. The same interface has a deterministic recorded-response adapter. These examples establish feasibility, not accuracy.

### 02 — An uploaded video produces playable timestamped evidence

**Blocked by:** 01.

**Delivers:** select a short supported video in the browser, run the analysis module and select a finding to jump to its real source moment. Deploy this thin slice to Cloud Run.

**Done when:** the demo phone’s rotated video and a variable-frame-rate test retain correct orientation/timing; source hashes/frame IDs trace evidence; quality and category results appear; a two-issue scene preserves both observations; malformed/oversized/overlong files fail before paid processing. No fabricated timestamp or generative description is needed.

### 03 — Uncertain and incomplete inspections remain actionable

**Blocked by:** 02.

**Delivers:** understandable candidates, closer-look items and unassessed ranges, with optional descriptions grounded in the source evidence.

**Done when:** quota failure, cancellation, budget exhaustion and description failure preserve useful completed work or offer retry; model disagreement remains visible; request counts are bounded; description caps do not remove classifier findings. Clear and poor clips get different empty-result messages. All pending findings still require owner action.

### 04 — An owner can correct and export the inspection

**Blocked by:** 02.

**Delivers:** keep/dismiss/edit, manually add an issue at the selected frame, merge/split repeats, restore locally and export evidence-backed kept findings.

**Done when:** a browser acceptance test completes that journey; refresh restores video and edits; storage exhaustion offers recovery; pending/dismissed items stay out of the kept report; a rerun preserves earlier edits. This slice can use template observations while 03 is unfinished.

### 05 — Detection quality can be measured without test leakage

**Blocked by:** 03 for the completed comparison. Clip collection and annotation can begin immediately; frame-only evaluation can begin after 02.

**Delivers:** a reproducible evaluation runner, independent clip/issue annotations and comparison tables for whole-video Gemini, Decision 1 frames, and the combined workflow. It exercises the same analysis module; dataset work and development-set tuning do not wait for the review/export interface.

**Done when:** the spec’s dataset split, physical-issue matching and metric definitions are implemented; development tuning never reads the sealed holdout; uncertain and failed samples remain counted; raw and owner-corrected results are separate. Record counts, intervals, per-category support, false alarms, review burden, latency and cost. No example outputs are represented as measured results.

### 06 — Freeze the supported capability and rehearse the deployed demo

**Blocked by:** 03, 04 and 05, including the final pipeline evaluation.

**Delivers:** the deployed version exposes only supported categories and accurately states its capture limits.

**Done when:** real model calls work on the demo phone, failure/recovery and exports pass, held-out results meet the proposed gates or the advertised scope is narrowed, and a three-minute demonstration goes from a newly selected clip to evidence and report. A category changed after inspecting holdout failures needs a fresh holdout for a new accuracy claim. Keep a labelled backup recording, processed through the same real path.

## Accuracy assessment and next decision

**Assessment: plausible for conspicuous visible surface conditions; accuracy remains unverified.** This plan is ready to use for implementation with that limitation. A general building-inspection accuracy claim is not ready to share.

Decision 1 fits the fixed questions, but it does not remove the capture and recognition risks in the spec. A second Gemini pass may improve descriptions while adding no detection benefit; comparing the three pipelines tests that rather than assuming it. Agreement between models is not an independent probability multiplier.

Evaluate the quality gate’s false rejections, small defects lost to sampling/resolution, false positives on joints/shadows/reflections, duplicate physical issues and human review burden. Report empty or incomplete results without dropping them from denominators. Use a qualified inspection ground truth before claiming performance against actual building defects rather than visible-image labels.

The first go/no-go is after slice 01: if it cannot distinguish clear positive, confusing-negative and poor-input examples, revise the questions or narrow categories before building the full UI. The next decision follows slice 05: keep Decision 1 as requested, but state honestly whether it outperforms the baseline and which categories work. A model swap alone cannot justify an accuracy promise.

No application implementation, live inference or accuracy experiment was performed while writing this plan. The current artifacts define those checks and their completion conditions.
