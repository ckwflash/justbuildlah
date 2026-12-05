# 04: First live voice encounter on Cloud Run

**What to build:** One of the four encounters — not all four — becomes a real spoken conversation. The learner answers a ringing call, talks by voice through a browser WebSocket to Gemini Live on Cloud Run, and gets captions, mute, interrupt, and hang-up controls. Credentials stay server-side. If the voice provider fails, the call closes and the mission is preserved — the learner can continue in the workspace. The demo: one encounter played end-to-end entirely by voice. This proves the call interface and the no-truth-leak guardrail on a single live path before it is scaled to every encounter.

**Blocked by:** 03 (call scheduling, classification, and deterministic debrief)

**Status:** ready-for-agent

- [ ] One encounter runs as a live voice conversation: browser WS → Gemini Live, with working captions, mute, interruption, and hang up (AC3, AC7 partial — validated once on a real call)
- [ ] Microphone capture requires an explicit action and browser permission (completes AC1)
- [ ] Gemini plays the conversational role within the encounter's allowed facts; it cannot rewrite the mission ledger, truth labels, official directory, or verification outcomes (AC5/AC7 server-owned state)
- [ ] Voice Provider adapter and server-side credentials; no provider secrets reach the browser (AC7)
- [ ] A caller error or provider outage closes the affected call, preserves the mission and completed work, and never flips a legitimate case to scam (AC10 partial)
- [ ] Server enforces bounded call durations and mission cap; End exercise stops voice work (AC11)
- [ ] Deterministic tests use a fake Voice Provider and a controllable clock (scam-gym.md:120, 150); live latency probe recorded as a rehearsal output, not a hard gate

**Verify:** `npm test` with fake Voice Provider + controllable clock; live latency probe against Cloud Run
