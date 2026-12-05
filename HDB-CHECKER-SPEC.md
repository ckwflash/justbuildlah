# HDB Checker — video defect detection

Status: draft for review · updated 5 December 2026 · Gemini Decision 1 architecture

## Problem Statement

An HDB homeowner can record a walkthrough of their new flat, but reviewing that footage for building defects is tedious. They may miss a crack, chipped tile, damaged door frame or water stain, and later struggle to describe exactly where it appeared. A recording alone does not give them an actionable defect list.

The product should turn a short video into a list of possible visible issues, each linked to the moment and surface where it appears. The owner can inspect the evidence, correct the description and prepare a report to discuss with their Building Service Centre (BSC) or contractor.

The initial audience is HDB homeowners checking interiors before renovation. The detection workflow can later extend to other buildings; whole-building condition surveys are outside this MVP.

## Solution

**Record or choose a video → extract timestamped frames → classify visible conditions with Gemini Decision 1 → review evidence → export a draft defect report.**

Gemini Decision 1 is the required classification engine. A regular Gemini model can examine candidate evidence and draft descriptions; it does not replace the classifier or silently turn disagreements into negative findings. The companion [technical plan](HDB-CHECKER-TECH-PLAN.md) defines the modules, interfaces and proposed build slices.

This is a video analysis product. A live voice assistant, guided room checklist and acoustic tile inspection are future extensions.

### Main journey

1. The owner opens the mobile website and chooses a room or area label, such as “Living room” or “Corridor outside unit”. A full address is optional and unnecessary for analysis.
2. They select a video from their phone, or open the phone’s camera through the file picker where supported. Guidance recommends good lighting, slow movement and holding the camera still near suspected damage.
3. They preview the clip, see the duration and size, and choose **Analyse video**. The interface explains that footage will be sent to Gemini for processing.
4. The application extracts real frames with source timestamps and sends them to Gemini Decision 1 for quality assessment and separate defect-category checks. The interface shows that analysis is in progress and identifies incomplete results.
5. Results appear beside the video as cards with an issue description, category, timestamp, evidence frame, location hint, observation limits and suggested next check. Selecting a card seeks the original video to that moment.
6. The owner keeps, dismisses or edits each finding. They can add an issue the model missed using the current video frame and timestamp.
7. The owner exports a report containing the findings they kept, with images and timestamps. The report identifies the analysis as an AI-assisted draft and separates observations from possible causes.

Example: a living-room clip produces “Possible chipped skirting, below window, 00:18”. Tapping the card opens that moment. The owner changes the location to “Left of balcony door”, keeps it and exports the evidence. The application makes no claim that HDB has accepted the issue.

### Detection scope

| Category | What the MVP can flag from visible evidence | What needs another check |
|---|---|---|
| Cracks | Clearly visible crack-like lines on walls, ceilings or tiles | Hairline cracks at a distance, width, depth, cause and structural significance |
| Surface damage | Visible chips and peeling or blistering paint | Fine scratches, subtle dents, dirt, reflections and material texture |
| Moisture indicators | Visible water-stain-like discoloration | Active leakage, source, waterproofing and concealed moisture |
| Gaps and finish — experimental | Clearly visible grout or sealant gaps | Precise tolerances and compliance with a construction standard |
| Doors and windows — experimental | Visible surface damage | Closing behaviour, alignment, weather tightness and hardware safety |

A video showing no supported findings produces “No visible issues detected in this clip”, accompanied by coverage limitations. Blurry, dark or incomplete footage produces a request for a clearer recording; it does not become a clean bill of health.

### Expected accuracy

The credible initial use is **finding conspicuous surface problems in a slow, well-lit close-up walkthrough**. Accuracy on ordinary handheld footage is unknown until measured. No HDB defect benchmark or inspection validation was supplied with this project, and the general capabilities documented for Decision 1 do not establish one.

- Fine cracks and scratches may occupy too few pixels after capture, compression or resizing. A classifier cannot recover detail the recording never captured.
- Shadows, grout joints, tile patterns, reflections and dirt can resemble defects. Water-stain appearance alone does not establish an active leak.
- Sampling can miss briefly visible damage. A sharpness check can accept a clear frame of the wrong surface. “Assessable” means useful visual evidence, not complete inspection coverage.
- Model probabilities concern the question and supplied image. They are not measured probabilities that HDB will recognise a defect, and general calibration does not establish calibration on this task.
- Adjacent frames and two Gemini model passes have correlated errors. Agreement is additional evidence to review, not independent certification. Owner review can reduce reported false alarms but does not recover unseen false negatives.
- A frame-level category answer does not locate or count every instance. Two chips in the same frame can produce one chip flag. Instance recall must be measured separately; exact automatic counting is not promised.

Design consequence: ask owners to pause for at least two seconds near each surface, expose unassessed time ranges, retain ambiguous evidence for review, and evaluate the complete clip-to-finding workflow before enabling a category. If results are weak, narrow the visible categories and capture conditions rather than advertise general building inspection.

## User Stories

1. As a homeowner, I want to upload a walkthrough video so that I can find possible defects without examining every frame myself.
2. As a homeowner, I want to capture a new video on my phone where supported so that I can inspect the flat while I am there.
3. As a homeowner, I want short recording instructions so that small visible defects have a better chance of appearing clearly.
4. As a homeowner, I want to preview my video before sending it so that I can choose the right recording.
5. As a homeowner, I want clear file limits and format errors so that I know how to provide an accepted clip.
6. As a homeowner, I want to label the area myself so that the report uses a location I recognise.
7. As a homeowner, I want the model to analyse my video so that results reflect the surfaces and sequence I recorded.
8. As a homeowner, I want visible cracks, chips, damaged finishes and moisture indicators flagged so that I know where to look again.
9. As a homeowner, I want normal variations and uncertain appearances treated cautiously so that I do not receive an inflated defect list.
10. As a homeowner, I want every finding linked to a timestamp so that I can immediately inspect the relevant moment.
11. As a homeowner, I want an evidence image for every finding so that I can understand and share the observation.
12. As a homeowner, I want nearby repeat views of the same issue grouped so that the report does not count it several times.
13. As a homeowner, I want separate issues on the same wall preserved so that distinct defects remain actionable.
14. As a homeowner, I want visible observations separated from possible causes so that I understand what the video establishes.
15. As a homeowner, I want poor visibility and unassessed areas called out so that I know when to record again.
16. As a homeowner, I want to keep or dismiss a finding so that I control what goes into the report.
17. As a homeowner, I want to edit descriptions and locations so that the report matches what I see on site.
18. As a homeowner, I want to add a missed issue from a selected frame so that the report can include my own observations.
19. As a homeowner, I want my review edits saved on this device so that an accidental refresh does not erase them.
20. As a homeowner, I want failures to preserve my selected clip and edits so that retrying does not mean starting again.
21. As a homeowner, I want an export with images and timestamps so that I can discuss the findings with a contractor or BSC.
22. As a homeowner, I want unresolved findings visibly distinguished from reviewed ones so that I do not mistake a draft for a finished inspection.
23. As a homeowner, I want to delete my local inspection so that I control retained footage and evidence.
24. As a homeowner, I want to know where footage is processed so that I can make an informed upload decision.
25. As a builder demonstrating the product, I want a real clip to produce real findings on the deployed site so that I can show the detection capability working.
26. As a homeowner, I want ambiguous and unassessed footage identified separately from negative findings so that a processing failure or uncertain classification cannot suggest that an area passed inspection.
27. As a homeowner, I want the application to tell me when only part of the video was analysed so that I know what to record or retry.

## Implementation Decisions

The user has selected recorded-video defect detection and Gemini Decision 1. The numerical limits and routing thresholds below are proposed implementation defaults; their calibration is part of the build.

### Product boundary and inputs

- One inspection contains one video and one user-supplied area label. Multiple rooms may appear, but model-inferred room names are suggestions until edited by the owner. No automatic floor plan, GPS position or precise physical measurement is implied.
- Initial limits: 60 seconds and 25 MiB per clip. Display these before selection and enforce them on both client and server. Larger or longer recordings receive instructions to make a shorter clip; an in-app video editor is not required.
- Accept MP4 and WebM containers with explicitly tested codecs. Validate actual media metadata and decodability, not just filename or MIME type. Explain unsupported phone formats and offer re-recording/export instructions. MOV/HEVC support is an implementation spike, not a launch promise.
- Phone camera capture through the file picker is progressive enhancement; selecting an existing accepted video is the baseline.
- English interface and report. No account is needed for the hackathon version.

### Analysis and grounding

- Use the documented `gemini-decision-1` model through the Gemini Developer API. Verify account access, installed SDK support and the current response contract in the first spike. The endpoint is beta; model unavailability is an explicit failure, not a hidden switch to a generative model. See the [Decisions API reference](https://aistudio.google.com/api-reference/decisions).
- Extract frames on the server at two frames per second, at most 120 for a 60-second clip. Preserve source presentation timestamps, rotation and aspect ratio. Retain visual detail up to a 1,920-pixel longest edge and evaluate the effect of that cap. Image inputs make classification evidence and timestamps deterministic; native video support is not required for this first implementation.
- Evaluate one frame per request initially, with bounded concurrency. For that shared image ask a quality `choice` question (assessable, unclear, blocked), and independent `noul` questions for each enabled visible category. Independent categories allow a frame to show both a crack and peeling paint. Questions cannot consume each other’s answers; application code applies the quality gate after receiving them. See the [Decisions API guide](https://aistudio.google.com/docs/decisions-api).
- Version a question set with concrete positive and confusing-negative examples in prose. Classify visible appearance only. A frame without the relevant surface cannot supply negative evidence about that surface. Exact construction tolerances and defect severity are not classification questions in this MVP.
- Route using the category’s positive probability (`noul`), not the generic winning-answer `confidence`. High confidence can mean a confident negative. Initial exploratory bands are below 0.35, at least 0.35 but below 0.80, and at least 0.80; these are tunable starting points, not accuracy claims. Initially require at least 0.80 probability for the assessable quality outcome before treating a frame as assessable; otherwise preserve the uncertainty and audit false rejections.
- On an assessable frame, the upper band creates a candidate and the middle band creates “Needs a closer look”. On unclear or blocked footage, preserve an unassessed time range regardless of a low defect score. Missing answers, policy blocks and call errors are also unassessed. Do not average failures into a negative score.
- Use a regular Gemini model only on a bounded number of candidate evidence groups to describe the visible condition, suggest location and follow-up, and return supported, unclear or not-supported evidence assessment. Pin this model after the spike. Supply the actual frames; prohibit cause, measurement, compliance or severity claims without evidence.
- Keep classifier/reviewer disagreements in the review queue. Never multiply their scores, call agreement independent verification, or discard a candidate solely because a second model disagrees. Description failure falls back to a category template and evidence; it cannot erase the candidate.
- Evidence images come from the classified source frames and carry source timestamps. Owners can scrub the original video, replace evidence and edit locations. Exact pixel bounding boxes and automated instance counting remain out of scope.
- Suggest grouping repeat views only when the evidence supports the same physical issue. Preserve separate issue observations by default; owners can merge or split groups. Never merge all findings of one category in a room or suppress later findings because another was dismissed.
- Expose sampled, completed and unassessed counts, frame cadence and unsupported categories. An empty candidate list is not “defect-free”. Partial completion is visibly partial, including when a request/candidate budget is exhausted.
- Store raw scores for evaluation and threshold tuning, not homeowner-facing percentage accuracy. Hollow tiles, concealed defects, structural integrity, electrical safety, door operation and waterproofing performance remain unassessed by this visual workflow.

### State and data contracts

The inspection stores an ID, area label, creation date, source-video metadata, duration, analysis status, classifier/reviewer identifiers, question/schema/threshold versions, frame manifest, completed and unassessed time ranges, limitations and findings. Coverage means processed samples, not percentage of the flat inspected.

Each finding stores a stable ID, category, source-frame IDs, observation, suggested follow-up, user-editable location, primary source timestamp in milliseconds, additional evidence timestamps, evidence images, classification probabilities, evidence assessment (candidate or needs-closer-look), optional reviewer outcome, origin (AI or owner), review state and owner notes. Preserve original model outputs separately from owner edits.

Review states are **pending**, **kept** and **dismissed**. Keeping an item means the owner wants it in the draft report; it is not professional certification. Only an explicit owner action changes a finding to kept.

The analysis flow is **selected → validating → uploading → extracting → classifying → describing → ready or partial**, with explicit **failed** and **cancelled** outcomes. Model evidence assessment and owner review state are separate. Playback and review remain available after completion. A retry creates a versioned analysis run and must not duplicate accepted findings or overwrite owner edits.

### Application architecture

- A TypeScript browser frontend and Node server run as one Cloud Run service. Use a supported Node LTS version, a browser build step, the Google GenAI SDK, and FFmpeg/ffprobe for bounded server-side media decoding. A native app and Live API connection are unnecessary for this flow.
- The browser previews the video, manages review and creates exports. The server validates media, extracts timestamped evidence, calls Decision 1 and the optional description model, and validates results. Long-lived API credentials remain on the server.
- Start with one bounded multipart analysis request and structured response. Stream the uploaded file to temporary storage rather than buffering it several times. Enforce upload, duration, concurrency, provider-call and wall-clock limits; return actionable errors for validation, quota and timeout failures.
- Proposed server interface: an analysis operation accepts the video, inspection ID and area label; it returns validated findings, limitations and analysis metadata. A health operation supports deployment checks. Public video URLs and arbitrary remote-URL ingestion are unnecessary.
- Bound model work to 120 initial frame requests, four simultaneous classifier calls, and ten evidence-description groups. Allow at most one transient retry per call within a 180-second analysis budget; do not restart successful work inside the same run. The request timeout includes upload/extraction allowance. Return partial results with unassessed ranges when a cap is hit. Measure whether a 30-second reference clip can finish within 90 seconds after upload; published short-request model latency is not an end-to-end video guarantee.
- Use IndexedDB for the source blob, evidence and review edits on the current device. Handle unavailable storage or quota exhaustion explicitly and offer export before leaving. Cloud Run temporary files and process memory are not durable user storage.
- Refresh can restore a completed local inspection. Refresh during an active request restores the source and offers retry; background completion across disconnects is outside the MVP. No database, job queue or server WebSocket is needed for the bounded first version.
- Abort browser work on cancellation, stop scheduling frame calls and cancel upstream work where supported. Work already accepted by the provider may still finish. Clean up server temporary media after completion, failure or cancellation. The default classifier uses inline images, with no provider-hosted source video; document the provider’s actual processing/retention policy separately from application deletion.
- Apply per-client limits, finite instance/request concurrency and provider quotas where supported before opening the public demo. Budget alerts alone are not a hard spend cap. Avoid raw footage, keys or full model prompts containing user media in logs.

### Review and report

- Results combine a playable video with numbered finding cards. Mobile layout puts the selected finding immediately below the player. Cards expose timestamps and review actions through keyboard-accessible controls as well as touch.
- Editing, keeping, dismissing and manually adding findings persist locally. Replacement evidence uses the currently selected source-video timestamp.
- Report export includes inspection date, area label, source filename, kept findings, images, timestamps, owner notes and analysis limitations. Pending and dismissed counts appear in the summary; their details are excluded from the kept findings section.
- Provide a print-friendly HTML report with Save as PDF through browser printing, plus a downloadable JSON report containing evidence images and metadata. The source video is not embedded in the report. Printing support is verified on the demo device.
- If no findings are kept, export an inspection summary that states this explicitly and retains limitations. Never label the property defect-free.
- Link to current HDB guidance for the owner’s next step. Checklist categories are editorial product labels; exact HDB or construction-standard clause references require verified provenance and are not generated by the model.

## Testing Decisions

Verification must cover **whether the video detector finds visible issues** as well as whether review and export work. A scripted response can prove the interface works, but cannot prove detection quality.

There is no application or test suite in this workspace yet. Prefer testing through the analysis module’s public interface and the complete browser workflow. Avoid tests that merely mirror helper functions or prompt wording.

### Detection evaluation with real Gemini calls

- First run a small feasibility set: clear damage, a clean surface, confusing grout/shadows, and blurred footage. This confirms access and reveals obvious failure modes; it does not establish accuracy.
- Before enabling a category, collect development and held-out footage from different physical flats or rooms, recorded on more than one phone and in varied light. Never split neighbouring frames or repeated views of the same defect across sets.
- Prototype evaluation floor: 20 clips, at least 30 distinct visible issues across enabled categories and at least eight negative or confusing-negative clips. Reserve at least eight clips and twelve distinct issues for the held-out set. A category needs at least ten held-out positive instances and negative examples before receiving its own quality claim; gather more clips or launch fewer categories to meet that condition.
- Human annotations record actual visible conditions, physical issue identity, visible time intervals, category and evidence images before seeing model output. A second person reviews ambiguous annotations where available; unresolved cases are reported separately. Physical inspection by a qualified inspector is needed before claiming agreement with a professional inspection, rather than visible-image annotations.
- Count a match only when category and physical issue agree, the timestamp lies in the annotated visible interval, and the evidence actually depicts that issue. Allow up to two seconds for interval annotation uncertainty only when the returned frame still visibly supports it. One ground-truth issue matches once; duplicate findings count as false positives.
- Compare the same held-out clips using (A) regular Gemini video analysis, (B) Decision 1 sampled-frame classification, and (C) Decision 1 plus candidate description/review. Freeze questions, sampling and thresholds on development data first. Human-approved results are scored separately from raw AI output so owner corrections cannot conceal model errors.
- Report distinct-issue precision and recall, false positives per minute, duplicate rate, uncertain-review burden, unassessed duration and sampled-frame coverage. Keep poor-input clips in the report. Include a separate capture-inclusive missed-issue count from the physical walkthrough where ground truth is available; unseen issues must not disappear from claims about inspection completeness.
- Proposed demo gates: candidate-only precision at least 80%, combined candidate-plus-uncertain recall at least 75%, at most one false candidate per minute on negative clips, and at most five uncertain issue groups per minute on footage annotated as assessable. Report precision and recall for candidate-only and combined queues, plus the fraction of frames/issues escalated. Poor-input footage is exempt from the review-burden ceiling but stays in the report with unassessed ranges. These are provisional usability gates, not predicted results or production guarantees.
- Publish raw numerators/denominators and 95% uncertainty intervals, by category where supported. With only twelve held-out issues, even detecting ten gives 83% observed recall with a roughly 55–95% Wilson interval: too little evidence to claim reliable general inspection.
- Evaluate threshold changes, frame sampling and input resolution for both missed defects and review burden. A negative quality gate must be audited for discarded true issues. Do not select thresholds or categories using the final held-out results and then report those same clips as an untouched test.
- Every displayed AI finding needs recoverable source evidence; blocked calls and missing category answers must surface as unassessed. No unsupported structural or electrical conclusions may enter the report. Disable weak categories or require clearer capture rather than relabel them as accurate.
- Record model IDs, versions, configuration, latency, request counts and usage-derived cost. Rerun the relevant paid evaluation after material model/question changes. This task updates documents only; no videos or live model evaluations have been run yet.

### Deterministic application checks

- Upload a supported clip, receive fixture findings, select a card, seek to its timestamp, edit its location, keep one finding, dismiss another, add an owner finding and export. Assert that exported text and images reflect those actions.
- Refresh a completed review and verify restored video, evidence and edits. Simulate storage exhaustion and verify an explicit recovery path.
- Exercise invalid files, oversized and overlong clips, undecodable media, provider rejection, quota failure, cancellation, timeout, malformed JSON and out-of-range timestamps. No failure produces a success report or silently erases edits.
- Exercise a high-confidence negative `noul` answer, mixed category outcomes on one frame, unclear input with a low defect score, a missing answer and classifier/reviewer disagreement. Verify the positive probability drives category routing, partial coverage stays visible, and uncertain evidence survives.
- Verify that repeated observations of one issue can be grouped while two separate chips in the same room remain separate. Owner corrections must survive retry.
- Verify that pending and dismissed findings do not enter the kept report and that an empty result retains the assessment limitations.
- Check on the actual demo phone that upload, orientation, playback seeking, evidence capture and export work. At minimum support the tested mobile browser and a current desktop Chrome; document the exact tested devices.

### Acceptance gates

The MVP is ready to demonstrate when a newly selected video produces real Decision 1 classifications on Cloud Run, findings have source-grounded evidence, the held-out evaluation is recorded against the proposed gates, and the owner can review/export without losing edits. Run both classifier and optional reviewer through the real account once. If a category misses the gate, keep the measured failure and narrow the capability claim; changes based on test results require a fresh holdout before a new claim.

## Out of Scope

- Live video streaming, spoken walkthrough guidance, Gemini Live sessions and acoustic hollow-tile classification.
- Certified building inspections, structural diagnoses, concealed-defect detection, electrical tests or measured construction-standard compliance.
- Automated HDB/BSC submission, acceptance guarantees, repair-cost estimates and warranty eligibility decisions.
- Whole-building surveys, facade inspections requiring specialist access, 3D mapping, automatic floor plans or precise defect coordinates.
- Long recordings, multi-video projects, batch processing, video trimming and resumable background analysis jobs.
- Accounts, cloud inspection history, shared links, contractor collaboration and rectification tracking.
- Production-grade accuracy claims, multilingual support and general codec transcoding.

## Further Notes

### Basis and assumptions

This draft uses Coho’s “Handover Hero” research for the problem framing, evidence capture, owner review and reporting. The user’s clarification makes recorded-video inspection with Decision 1 the core workflow. The selected implementation analyses deterministic frames extracted from that video; it supersedes the original direct-video generative pipeline and live/tap-sound blueprint.

The structure follows Matt Pocock’s [to-spec skill](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-spec/SKILL.md). This deliverable stays a local draft, as requested. No tracker issue, publication or implementation is part of this task.

HDB’s published move-in guidance describes a one-year Defects Liability Period from key collection, a 30-day reporting window before renovation, and reporting through the Welcome Kit QR code or project BSC. It also identifies some colour and grout-width variation as normal. Link owners to [the current guidance](https://www.mynicehome.gov.sg/get-settled-in/hdb-move-in-guide/) rather than deriving warranty eligibility from the model.

The [Decision 1 guide](https://aistudio.google.com/docs/decisions-api) and [reference](https://aistudio.google.com/api-reference/decisions) support the classifier contract. [Structured output](https://aistudio.google.com/docs/structured-output) supports optional descriptions; [video understanding](https://aistudio.google.com/docs/video-understanding) supplies the evaluation baseline. None establishes HDB defect accuracy.

The event requirements supplied in this repository call for Gemini, a Cloud Run deployment, a public licensed repository and a demo video of up to three minutes. Do not publish private inspection recordings as part of those deliverables.

### Build order and demo

Use the companion technical plan’s dependency-ordered build slices: real classifier spike, video-to-evidence slice, uncertainty handling, review/export, held-out evaluation and deployed demonstration. Every slice has an observable completion condition. Start with the spike rather than the complete interface.

If time is tight, cut camera-picker enhancement, repeat-view grouping and secondary export polish first. Preserve actual video analysis, timestamps, evidence, owner review and one usable export. A labelled sample recording can be available for judges, but its findings must be generated by the same real analysis path.

### Decisions still to validate during implementation

- Does the event account expose `gemini-decision-1`, and which pinned SDK and description model pass the contract spike? Confirm whether Developer API inference is covered by the available event credits; do not assume Cloud Run credits pay for it.
- Which codecs from the actual demo phone work end to end? Is MOV/HEVC support necessary to avoid an awkward capture flow?
- Do the proposed sampling rate, image resolution, clip limits, latency budget and quality gates hold on representative footage? Are enough independent labelled examples available to enable more than one category?
- Is the first demo indoors only, or should the evaluation also include shared-area footage? Indoors is the default for this draft.
