# 07: Release rehearsal and submission package

**What to build:** The finished game is rehearsed and packaged for submission. A full-mission browser test passes against the live Cloud Run deployment, a real rehearsal establishes voice quality, interruption behaviour, and actual latency (measured against the ≤2s audio-response and ≤10s feedback targets, tuned rather than treated as hard gates), and the three-minute demo script covers a legitimate encounter, a scam encounter, verification, and the result. The public repo gets its licence, the deployment link, and the recorded demo video required by the event brief — three artefacts in before the deadline.

**Blocked by:** 06 (coaching, variation, accessibility — the rehearsal must cover the complete mission including variation and a11y)

**Status:** ready-for-agent

- [ ] Full-mission browser test passes on the live Cloud Run deployment (AC12 evidence)
- [ ] Live rehearsal recorded: voice quality, interruption, and actual latency established; ≤2s audio response and ≤10s feedback targets tuned from playtest evidence (AC10 live, scam-gym.md:169)
- [ ] Three-minute demo script covers a legitimate encounter, a scam encounter, verification, and the result (scam-gym.md:49)
- [ ] Public repo, licence, deployment link, and demo video ready per the event brief (INFORMATION.md:56–64)
- [ ] Submission checklist complete: all three event artefacts submitted before the 4:00 pm close

**Verify:** `npx playwright test`; recorded rehearsal; submission checklist
