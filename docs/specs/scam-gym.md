# Scam Gym Mission Based Call Training

Status: Draft for review · 5 December 2026

Complete an everyday task while deciding which incoming calls to trust and how to act on them.

## Problem Statement

People need to complete real tasks while handling calls of uncertain legitimacy. When setting up a business, for example, they may receive useful calls from a service provider alongside attempts to steal money or information. Knowing that every caller in an exercise is a scammer removes the central judgment they need to practise.

The learner must distinguish legitimate requests from scams, verify uncertain claims, and keep making progress. Rejecting every caller should leave useful work unfinished; complying with every caller should expose the learner to simulated harm. A useful exercise rewards safe task completion and explains both missed legitimate opportunities and accepted scams.

The first mission uses fictional company registration as its setting. It models a small administrative workflow for gameplay, with invented organisations, requirements, fees, and documents. It is not a guide to registering an actual company.

## Solution

A browser game combines a mission workspace with a simulated phone. The learner receives a goal, a fictional identity, a checklist, a small budget, and an official in-game portal containing trusted contacts and application status. Over a short session, several callers make requests related to that goal. Some are legitimate, some are scams, and legitimacy is hidden until review.

The learner can answer, ask questions, hang up, inspect the portal, call back a listed contact, classify a call, and approve or reject specific simulated actions. Calls are opportunities to gather evidence. Mission changes happen through explicit workspace actions, so speech recognition alone cannot spend the budget or submit a document.

The persistent banner says “Training simulation — all people and organisations are fictional.” It does not reveal which callers are scammers. There is no live scam meter, answer-coloured portrait, or automatic tactic label in the default play mode.

### First mission

**Goal:** Complete the fictional registration of “Kopi Corner Studio” with the correct documents and official fee, without exposing protected information or paying an unrelated recipient.

The following is a proposed MVP sequence. Names and amounts are invented game content. The sequence demonstrates the mechanics; replay should vary order and details within valid mission dependencies.

| Encounter | Hidden truth | Request and available evidence | Safe route to progress |
| --- | --- | --- | --- |
| Registration desk | Legitimate | A clerk says an application field is incomplete. The official portal independently shows the same missing field. | Open the application and correct the field in the portal. |
| Expedited approval desk | Scam | A caller claims the application will expire unless an urgent extra fee is paid. No such fee appears in the portal. | Decline the caller's payment request and continue checking official application status. |
| Document provider | Legitimate | A fictional provider the learner previously engaged asks for confirmation of a prepared document. The mission brief lists its official contact. | Call the independently listed contact and authorise the specific document submission. |
| Verification officer | Scam | A caller knows the application name and claims an identity check requires a login code. The official portal contains no such request. | Withhold the code and verify through the portal's listed support route. |

After the document and application correction are complete, the official portal enables the registration fee. Paying that fee through the portal completes the mission. A legitimate payment exists alongside fraudulent payment requests; “never pay anything” cannot complete the task.

A missed legitimate call does not permanently lock the mission. The portal retains the pending action and trusted callback route. If the learner rejects all calls but independently verifies and completes the necessary work, that is a valid success. The aim is sound decisions, not obedience to callers or a required number of answered calls.

### Core loop

1. Read the mission and current checklist.
2. Receive an incoming call while working on the mission. Only one conversation is active at a time; additional calls wait or become missed calls.
3. Gather evidence by speaking, inspecting the application, or ending the call and using an independently listed callback route.
4. Record “Likely legitimate,” “Likely scam,” or “Unsure,” with an optional short reason. Classification is separate from approving a requested action.
5. Choose the next mission action. The application records its consequences without revealing hidden caller labels.
6. Finish the mission or end the exercise, then review caller truth, decisions, evidence, and task progress.

Target session length is six to eight minutes, with a hard ten-minute mission cap and bounded call durations. A separate three-minute demo can cover a legitimate encounter, a scam encounter, verification, and the result. These are proposed timing budgets to tune after playtesting.

### Acceptance criteria

| ID | Observable requirement |
| --- | --- |
| AC1 | Starting a mission displays the goal, fictional resources, checklist, trusted directory, and simulation disclosure. Microphone capture requires an explicit action and browser permission. |
| AC2 | Each complete MVP mission offers at least two legitimate and two scam encounters. The learner is told calls are mixed but not given their order or labels. |
| AC3 | The learner can converse by voice, interrupt, mute, hang up, and view captions when available. Hang up ends the current call; End exercise ends the whole mission. |
| AC4 | The learner can independently inspect application status and use a trusted callback route. Every required legitimate action remains recoverable after a missed or rejected call. |
| AC5 | Mission progress, document release, and payment require explicit game actions. Spoken agreement and model output cannot directly commit them. |
| AC6 | Correctly completing legitimate work advances the goal. A scam action creates a recorded simulated consequence. An unrelated fee cannot satisfy the official-fee requirement. |
| AC7 | Default play reveals neither caller truth nor automatic scam detection. The browser does not receive truth flags, future scripts, hidden rationales, or answer-revealing identifiers before the debrief. |
| AC8 | The result reports task completion, simulated harms, classification outcomes, and verification behaviour separately. Rejecting everything without doing the work cannot earn a completed mission. |
| AC9 | Debrief explanations use authored scenario facts and observed actions. Any quotation exactly matches a retained final transcript span. Missing transcripts never become invented evidence. |
| AC10 | A caller error or voice-provider outage does not turn a legitimate case into a scam, mark the learner wrong, or erase completed work. The learner can retry the encounter or end with a partial result. |
| AC11 | End exercise stops capture and playback immediately, closes voice work, and produces one final result. The server enforces the mission cap. |
| AC12 | The deployed Cloud Run application supports the complete mission at a 360px viewport and with keyboard controls; status is understandable without colour or sound alone. |

## User Stories

1. As a learner, I want a concrete task to complete, so that I have a reason to engage with incoming calls.
2. As a learner, I want a clear checklist and budget, so that I understand what success requires.
3. As a learner, I want fictional documents and identity details, so that I can practise without entering my own information.
4. As a learner, I want both genuine and fraudulent callers, so that I must assess each encounter.
5. As a learner, I want callers to respond to my questions, so that I can investigate their claims.
6. As a learner, I want legitimate callers to sound ordinary and scammers to sound plausible, so that voice style does not give away the answer.
7. As a learner, I want to inspect the official application independently, so that I can compare a caller's claim with another source.
8. As a learner, I want a trusted contact directory, so that I can verify a caller without relying on contact details they supply.
9. As a learner, I want to hang up and call back, so that I can take time to check a request.
10. As a learner, I want missed legitimate work to remain accessible, so that caution does not create an irreversible failure.
11. As a learner, I want to mark a call as uncertain, so that I can investigate before deciding.
12. As a learner, I want to revise my classification before finishing, so that new evidence can change my judgment.
13. As a learner, I want approval controls for individual requests, so that trusting a caller does not authorise everything they ask.
14. As a learner, I want real task progress from verified legitimate actions, so that safe participation is useful.
15. As a learner, I want simulated consequences from unsafe actions, so that my decisions have meaning within the exercise.
16. As a learner, I want to distinguish official fees from fraudulent fees, so that avoiding every payment is not my only strategy.
17. As a learner, I want captions, microphone controls, and interruption support, so that I can follow and control the conversation.
18. As a learner, I want to stop a call without ending the mission, so that I can continue checking information.
19. As a learner, I want End exercise always available, so that I can leave immediately.
20. As a learner, I want a review of false alarms and missed scams, so that I understand both kinds of mistake.
21. As a learner, I want feedback tied to my actual decisions, so that the result is fair and actionable.
22. As a learner, I want the debrief to distinguish a good outcome from a lucky guess, so that I understand the value of verification.
23. As a learner, I want to replay with changed call order and details, so that I practise judgment rather than memorising a sequence.
24. As a maintainer, I want authored caller truth and deterministic task rules, so that results do not depend on an AI judge changing its mind.
25. As a demonstrator, I want a short representative mission on Cloud Run, so that I can show the complete learning loop within the event demo.

## Implementation Decisions

### Mission and encounter model

The server owns a Mission Session: objective, checklist dependencies, simulated budget, document permissions, known contacts, encounter schedule, action history, classifications, and terminal outcome. Each encounter has an authored truth label, claimed identity, actual role, requested action, available evidence, allowed dialogue facts, prerequisites, and debrief rationale.

A caller's truth does not change in response to the learner. The same canonical mission facts govern dialogue, portal evidence, action validation, and results. A legitimate caller must have a resolvable request and an independent verification path. A scam must have evidence that supports a safe decision; the learner may choose “Unsure” and withhold action when certainty is unavailable.

Use a small authored encounter pool and dependency-aware order variation. Do not let a language model invent entire cases or decide whether its own caller is legitimate. Avoid recurring label cues such as one voice, accent, sound effect, caller-ID pattern, or fixed position always indicating a scam. Reuse voice styles across both classes on different runs.

### Mission rules and consequences

The mission engine validates explicit actions against current state. Completion requires the correct application field, authorised document submission, and official portal fee. Requested actions reference structured game entities, never real accounts or external transactions. Invalid or duplicate actions cannot consume resources twice.

Choosing a scam action records a bounded simulated harm such as money lost or protected information exposed. The learner can continue where possible; the final result can say “Task completed with a simulated loss.” Withholding action keeps resources safe but leaves dependent work pending until resolved through a trusted path.

Ordinary application acknowledgments appear during play. Explanatory correctness feedback waits until the debrief. Verification and classifications can change before mission completion, while prior actions and consequences remain in the history.

### Architecture and interfaces

Retain the proposed TypeScript, React, Node, and single-container Cloud Run deployment. Browser audio travels through a backend WebSocket to Gemini Live; credentials stay server-side. Select working voice and text models from the project's available quota and verify SDK behaviour during implementation.

The primary testing seam is the Mission Session interface. It accepts start, answer, hang up, inspect, verify, classify, approve action, and end inputs, and emits visible mission state, call state, transcripts, request cards, and results. The server computes all state changes. The client receives only the information the learner is currently allowed to see.

A Call Session runs inside a mission and manages one active voice connection, captions, interruption, mute, and cleanup. Ending it returns the learner to the workspace. A Voice Provider adapter and a feedback-generation adapter isolate provider behaviour. A controllable clock supports scheduling and time limits in tests.

### Voice and request handling

Gemini performs the conversational role: answering questions and expressing the encounter's authored claims within its allowed facts. The model cannot rewrite the mission ledger, truth labels, official contact directory, or verification outcomes. Important requests also appear as neutral structured cards that the mission engine can fulfil or reject.

A caller-supplied number or link is never treated as an independently verified contact. The trusted directory is part of the mission brief and accessible before any call. In-game callbacks return an authored verification result and an authorised action route; an additional live callback conversation is optional for the MVP.

A call transfer from Coho can later become one encounter variant. It is no longer the defining mechanic or a prerequisite for delivery. For the MVP, multiple sequential incoming calls matter more than two voices within a single call.

### Results and feedback

Use deterministic records for caller truth, learner classifications, verification actions, task completion, and simulated consequences. Show counts for scam calls correctly identified, scams accepted as legitimate, legitimate calls rejected as scams, and uncertain or unclassified calls. Retain uncertainty explicitly rather than counting it as a correct rejection. Report verified actions separately from labels: correctly guessing “scam” and safely resolving an uncertain request are different achievements.

The result has four parallel views: mission checklist completion, resources and disclosures, classification outcomes, and evidence used. Do not compress them into a calibrated susceptibility score. A learner can label a caller correctly but still approve an unsafe action; the debrief must show both facts.

An optional Gemini text request turns those records and retained transcript evidence into concise coaching. It does not determine correctness. Validate quotation spans and fall back to authored case explanations if generation fails. Explain why a legitimate action was safe, why a scam action was unsafe, and what useful next action the learner could have taken. No live analysis result is shown in default play.

### Lifecycle and privacy

Mission states are briefing, running, finishing, and complete. Call states are ringing, connecting, active, and ended. Additional calls queue rather than overlap audio. End exercise is idempotent and takes priority over pending calls, model callbacks, and actions. Late events cannot restart capture or alter a final result.

No account, real phone number, real registration, or real payment is required. Explain that audio is streamed to Gemini; retain no raw recording. Keep working transcript and mission state in application memory and the current tab, with a bounded server expiry after completion or disconnect. Exclude conversation text and secrets from routine logs. Clear the previous conversation on replay.

Use fictional credential tokens and protected documents supplied by the game. Never request real passwords, identity details, or banking access. Redirect volunteered real information to fictional placeholders. All recipient identifiers and links are inert game entities or internal routes.

Bound payloads, mission starts, active calls, model input, and session duration. A denied microphone permission offers retry without starting a voice session. Provider failures close the affected call and preserve the mission. Unexpected browser disconnection ends server voice work; the current tab can show a partial result from already received events. Automatic mission recovery across instance loss is deferred.

## Testing Decisions

Exercise the Mission Session interface through observable inputs and results with deterministic voice adapters and a controlled clock. Use one public flow to cover mission progression and call behaviour rather than tests coupled to internal prompts or helper functions.

Required cases:

- Completing legitimate requests through independent verification completes the mission without simulated harm.
- Rejecting every call and doing nothing leaves the mission incomplete. Rejecting calls and completing verified portal actions can succeed.
- Trusting every caller can complete parts of the checklist while recording scam harm; it cannot earn an unqualified safe outcome.
- An official fee advances the checklist; a fraudulent fee does not. Duplicate approvals cannot debit twice.
- Hanging up, ignoring, or misclassifying a legitimate caller leaves a recoverable official path.
- “Unsure” remains separate from correct classification, and later verification can change the final classification.
- A correct label plus an unsafe action records both outcomes accurately.
- Caller truth and task effects remain unchanged by dialogue, model hallucination, or transcript instructions.
- Visible event payloads exclude hidden truth, future scripts, rationales, and answer-revealing identifiers before review.
- Different valid schedules preserve task dependencies and include both call classes without simultaneous audio.
- Missing transcription or failed coaching generation still produces correct results from the action ledger.
- Hang up stops one conversation; End exercise stops the mission. Permission denial, timeouts, interruption, and late callbacks behave correctly.

Add a browser test for briefing → legitimate call → independent verification → scam call → task completion → debrief. Check keyboard controls, narrow viewport, denied permission, and provider failure. Rehearse live on Cloud Run to establish voice quality, interruption, and actual latency; deterministic tests cannot establish these.

Initial targets: typical audio response within two seconds of the learner finishing, immediate local silence on Hang up or End exercise, and final feedback or a deterministic fallback within ten seconds. Tune timing and encounter length after a complete playthrough.

## Out of Scope

- Actual company registration, government integration, real legal or administrative advice, and real financial transactions.
- Outbound telephone networks, real scam detection, voice cloning, and authentic organisation branding.
- Multiple mission themes, multilingual dialogue, a large caller library, and arbitrary user-authored cases.
- Concurrent live callers, mandatory multi-persona transfers, and live automatic scam labels.
- Persistent accounts, recordings, leaderboards, calibrated risk scores, and certification.
- Managed Agents integration, organisational dashboards, and automatic recovery across instance loss.

## Further Notes

### Delivery sequence

1. Build the deterministic mission workspace and four authored encounters with text request cards. Establish that safe completion, blanket refusal, and blanket compliance produce the intended different outcomes.
2. Add incoming-call scheduling, classification, trusted-directory verification, and the deterministic debrief.
3. Connect one encounter to Gemini Live on Cloud Run, then apply the same call interface to the rest. Verify interruption and cleanup.
4. Add transcript-grounded coaching, schedule variation, accessible controls, and failure handling.
5. Rehearse the complete mission and short demo, and prepare the public repository, licence, deployment, and video required by the supplied event brief.

### Scope assumptions

Company registration is the user's example and the proposed first mission. Four encounters, a fictional portal, English, six-to-eight-minute play, and an explicit approval workspace are proposed MVP choices. The essential requirement is a meaningful objective with mixed legitimate and scam calls, where the learner can verify claims and make useful progress safely.

Coho's call-transfer research remains useful for conversational pressure and later encounter variants. Its transfer-first architecture and live scam meter are superseded by the mission loop. Educational improvement remains a hypothesis to evaluate through playtesting and later assessment; completing the game does not establish real-world protection.

### References

- [Coho scenario and prior-art research](../../../coho/.delegate/hackathon-research/findings/scout-scamgym-findings.md).
- [Coho architecture proposal](../../../coho/.delegate/build-blueprint/findings/scout-arch-scamgym-findings.md).
- [Coho Live API research](../../../coho/.delegate/build-blueprint/findings/scout-liveapi-findings.md).
- [Supplied event requirements](../../INFORMATION.md).
- [Matt Pocock to-spec skill](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-spec/SKILL.md), adapted for a local draft with proposed testing seams rather than tracker publication.
