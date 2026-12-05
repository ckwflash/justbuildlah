# Final copy and caption pass — 5 December 2026

Source commit: `ec386a6`.

- Shorter briefing, portal, call, debrief, coaching and tutorial copy. Essential action labels, fictional disclosure, trusted-directory facts and testids remain intact.
- All four caller sessions share conversational Singapore English guidance: short turns, light natural fillers, reactions to the learner, and no scripted fact-list monologues. Requested actions, amounts, urgency and portal/code clues are unchanged.
- Caption presentation joins interim deltas into one flowing line per speaker/turn. The provider's final transcript replaces that line exactly; later partials cannot overwrite it. The controller and server's retained transcript evidence are unchanged.
- Removed the visible `interim` jargon. Added a regression proving stable DOM identity across fragments, exact final replacement and speaker separation; live acceptance also checks unique speaker/turn identities.
- Coaching, debrief and harm feedback remain terminal-only. Mid-mission verification responses and neutral action receipts remain game actions, not correctness judgments.

Before deployment: **420/420 unit tests**, typecheck and production build pass. All **11 browser checks pass in 36.3s** against this exact build on an isolated port with real Gemini audio and captions. The natural opening observed was `Hello, is this Avery?`.

The first local browser attempt reused another agent's older preview on port 4173. It is not acceptance evidence; the successful run uses a dedicated server on 4188.

The requested fully no-scroll layout is deferred. Fitting the full mission into a 360px-high viewport would require a separate responsive interaction design; this pass reduces copy without clipping or hiding essential controls.

Deployed as `scam-gym-00005-7gn`, serving 100% at https://scam-gym-455239538411.asia-southeast1.run.app. Deployment started at 15:19 SGT and completed before 15:21, retaining the existing Gemini Secret Manager binding.

The same **11 live browser checks pass in 40.5s**, including native PCM audio, playback, captions and teardown. `/api/health` returns 200. A separate live browser check observed zero coaching controls and zero debrief panels during play, then exactly one Get coaching control after End.

An additional real live streaming check observed **9 caption frames becoming 1 rendered line**, retained the same DOM node through finalization, and matched the final provider transcript exactly. The caller introduced Inkwell Docs and its prepared declaration authorisation request; no per-fragment messages remained.
