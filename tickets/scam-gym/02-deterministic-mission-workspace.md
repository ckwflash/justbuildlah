# 02: Deterministic mission workspace with four authored encounters

**What to build:** A learner can start the first mission ("Kopi Corner Studio" registration) and see the complete briefing — goal, fictional identity and documents, checklist, budget, trusted contact directory, and the "Training simulation — all people and organisations are fictional" banner. They make progress through explicit workspace actions in the portal (fix an application field, authorise a document, pay the official fee) while incoming calls arrive as text request cards with approve/reject controls. Four authored encounters are in the pool with fixed order. Because the mission engine validates every action against current state, three playthroughs — safe completion, blanket refusal, and blanket compliance — end in three different outcomes, and spoken agreement or model output can never spend the budget or submit a document. A harm ledger records any simulated loss. No voice, no scheduling, no debrief yet.

**Blocked by:** 01 (scaffold)

**Status:** ready-for-agent

- [ ] Mission start displays goal, fictional resources, checklist, trusted directory, and simulation disclosure (AC1, except the mic-permission clause which lands with voice)
- [ ] The persistent disclosure banner is shown during play and does not reveal which callers are scammers (AC7 seed behaviour)
- [ ] Four authored encounters exist (registration desk, expedited approval desk, document provider, verification officer), each with hidden truth, claimed identity, requested action, evidence, and allowed dialogue facts (AC2 partial: pool exists, order fixed)
- [ ] Portal supports field-fix, official-fee payment, and document authorisation; an unrelated fee cannot satisfy the official-fee requirement and duplicate approvals cannot debit twice (AC6)
- [ ] Mission progress, document release, and payment require explicit game actions; spoken agreement and model output cannot commit them (AC5; server-owned Mission Session state)
- [ ] Safe completion succeeds; blanket refusal leaves work unfinished; blanket compliance records scam harm — three demonstrably different outcomes
- [ ] Scam actions record bounded simulated harms in a harm ledger; the learner can continue after one (AC8 partial)

**Verify:** `npm test` including one public-flow test through the Mission Session seam (scam-gym.md:118, 150)
