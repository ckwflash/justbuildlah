# 05: All-voice encounters and lifecycle hardening

**What to build:** Every encounter is now spoken. The proven call interface from the first live encounter is applied to the remaining three, with audio queueing so a second incoming call waits instead of overlapping, permission-denied retry that does not start a voice session, and retry-encounter behaviour on provider error. End exercise becomes fully hardened: idempotent, always available, takes priority over pending calls and model callbacks, stops capture and playback immediately, and produces exactly one final result that late events cannot alter or restart. The demo: a complete mission where all four encounters play by voice, including a hang-up mid-call and an End exercise under pressure.

**Blocked by:** 04 (first live voice encounter)

**Status:** ready-for-agent

- [ ] All four encounters run through the same live voice call interface (AC3 full, AC10 full)
- [ ] Additional incoming calls queue rather than overlap audio; only one conversation is active at a time (AC3, AC11)
- [ ] A denied microphone permission offers retry without starting a voice session (AC3)
- [ ] Hang up ends the current call; End exercise ends the whole mission (AC3)
- [ ] End exercise is idempotent, stops capture and playback immediately, closes voice work, and produces one final result; late events cannot restart capture or alter it (AC7, AC11)
- [ ] A caller error or provider outage never turns a legitimate case into a scam or erases completed work; the learner can retry the encounter or end with a partial result (AC10)
- [ ] Browser disconnection ends server voice work; the current tab can show a partial result from already-received events (AC10/AC11 adjacent)

**Verify:** `npm test` covering lifecycle cases (scam-gym.md:165) plus interruption, late-callback, and disconnection tests
