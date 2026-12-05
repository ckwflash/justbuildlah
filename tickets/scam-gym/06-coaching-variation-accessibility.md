# 06: Transcript-grounded coaching, schedule variation, and accessibility

**What to build:** The debrief becomes genuinely educational and the game becomes replayable. Coaching text is generated from the learner's actual records and retained transcript evidence — explaining why a legitimate action was safe, why a scam action was unsafe, and what to try next — with every quotation validated against a retained final transcript span and an authored fallback when generation fails or a transcript is missing. On replay, encounter order and details vary within valid mission dependencies, so the learner practises judgment instead of memorising a sequence, and no recurring cue (voice, accent, sound, caller-ID pattern, fixed position) ever signals scam. The whole app is accessible: full function at a 360px viewport, complete keyboard controls, and status that is understandable without colour or sound alone. A Playwright browser test covers the flow.

**Blocked by:** 03 (scheduling/classification/debrief — coaching consumes the ledger and classification records) and 05 (all-voice lifecycle — variation and a11y must cover the final app, not a moving target)

**Status:** ready-for-agent

- [ ] Optional coaching request turns records + retained transcripts into concise coaching; it never determines correctness (AC9)
- [ ] Any quotation exactly matches a retained final transcript span; missing or failed generation falls back to authored case explanations, and results stay correct from the action ledger (AC9)
- [ ] Coaching explains why a legitimate action was safe, why a scam action was unsafe, and a useful next action (AC9)
- [ ] Dependency-aware schedule variation on replay: different valid schedules preserve task dependencies, include both call classes, and never allow simultaneous audio (AC2 — order unknowable)
- [ ] No recurring label cues: voice styles are reused across both classes on different runs (AC7)
- [ ] Deployed app supports the complete mission at 360px viewport and with keyboard controls; status is understandable without colour or sound alone (AC12)
- [ ] Playwright browser test covers briefing → legitimate call → independent verification → scam call → task completion → debrief

**Verify:** `npm test` + `npx playwright test`; required cases scam-gym.md:163–165 (schedule-variation property test, missing-transcript/failed-coaching fallback tests)
