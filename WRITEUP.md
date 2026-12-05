# How we built this — plain-language write-up

## The big picture

The spec was broken into **7 tickets**, published to the build agents via the issue-comms protocol:

- Scam gym: `tickets/scam-gym/` — posted to [issue #3](https://github.com/ckwflash/justbuildlah/issues/3#issuecomment-7431107194)

## The core idea: vertical slices, not layers

A normal build plan goes layer by layer: database first, then API, then UI, then tests. That's risky — nothing works until everything works, and at a hackathon with a 4:00 pm hard deadline that's fatal.

Instead, every ticket is a **tracer bullet**: a thin but *complete* path through the whole stack that actually works when it's done. Ticket 01 isn't "set up the database" — it's "a stranger can open a live Cloud Run URL and see the app shell, with a passing test harness." Ugly, but real and deployed. Every ticket after that makes the *same demo* a little more capable, never a side-branch that doesn't run.

Two payoffs: (1) you always have something to show — if the clock wins, the last finished slice is still a demo; (2) testing is baked in from ticket 01, not bolted on at the end.

## Key technical decisions

**The Mission Session is the single seam.** The whole game state (objective, checklist, call schedule, truth labels, harm ledger) lives behind one interface owned by the server. That one decision buys three things: the game is deterministic in tests (no real AI calls needed for tickets 02–03), the model can't rewrite the rules (it only *plays* within them), and the hardest risk — live voice via Gemini Live — is deferred to ticket 04, after everything else already works. Text-first: the first playable version uses text "request cards" instead of voice. Voice is a swap-in later, not a rewrite.

**Honest scope as a feature.** The debrief only claims what the game can actually measure. Coaching is grounded in the session transcript, and the harm ledger reflects exactly what the player agreed to, nothing invented. "It tells you what actually happened" reads as engineering maturity, not weakness.

## The order and why

**Linear spine, 01→07:** scaffold → deterministic text game → scheduling/classification/debrief → first live voice call → all voice + hardening → coaching + polish → rehearse and submit. Voice arrives mid-chain because everything the voice layer plugs into is already tested and stable.

## Deadline discipline

The 4:00 pm submission close (public repo + live deployment) is baked into the tickets, not left to hope: ticket 07 is a pure rehearsal and submission slice, leaving the final window for deployment, not production.

## What happens next

The tickets became the build plan — each one sized to fit a single worker's context window, handed to agents one at a time, with every lesson from a finished ticket written into the next one's brief.
