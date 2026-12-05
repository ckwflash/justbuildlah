# 03: Call scheduling, classification, and deterministic debrief

**What to build:** The text-mode game becomes the full loop. Incoming calls now ring, queue, and can be missed (only one conversation active at a time). For each call the learner can inspect the portal, call back a trusted-directory contact instead of trusting the caller's own details, and record "Likely legitimate," "Likely scam," or "Unsure" with an optional reason — classification stays separate from approving actions, and "Unsure" can be revised later. Ending the exercise or mission produces a deterministic four-view result (checklist completion, resources and disclosures, classification outcomes, evidence used) computed from the action ledger. The demo: reject every call, then independently verify and complete the work through the portal — the mission still succeeds. Still text-only.

**Blocked by:** 02 (deterministic mission workspace)

**Status:** ready-for-agent

- [ ] Calls ring, queue rather than overlap, and can be missed; a missed legitimate call leaves the pending action and trusted callback route recoverable (AC2 complete, AC4)
- [ ] The learner can classify each call as Likely legitimate / Likely scam / Unsure with optional reason; Unsure is separable from correct labels and revisable before mission end (AC8 classification outcomes)
- [ ] The trusted directory enables callback verification; a caller-supplied number or link is never treated as an independently verified contact (AC4)
- [ ] Rejecting every call but completing verified portal actions still completes the mission (AC4, AC8)
- [ ] Four-view result (checklist, resources/disclosures, classification outcomes, evidence) reports task completion, simulated harms, classifications, and verification behaviour separately; rejecting everything without doing the work cannot earn completion (AC8, AC9 partial — ledger-based, no quotes yet)
- [ ] Server enforces mission cap and per-slice call/schedule caps (AC11 partial)
- [ ] Visible event payloads exclude hidden truth, future scripts, rationales, and answer-revealing identifiers before the debrief (AC7)

**Verify:** `npm test` covering required cases scam-gym.md:154–163 (first eight) plus a payload-visibility test
