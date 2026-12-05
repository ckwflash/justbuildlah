# 06: Freeze the supported capability and rehearse the deployed demo

**What to build:** The deployed version exposes only the categories the evidence supports and accurately states its capture limits, and the live demo is rehearsed end to end. Held-out results are checked against the proposed gates; any category that misses its gate is narrowed or disabled rather than advertised. **Done-when includes the scout's deadline: the demo video is recorded by 1:30 pm**, ahead of the 3:30–4:00 pm deploy-and-submit window and the 4:00 pm submissions close (INFORMATION.md) — so rehearsal, not just code, is the deliverable. A labelled backup recording is kept, processed through the same real analysis path.

**Blocked by:** 03 (Uncertain and incomplete inspections remain actionable), 04 (An owner can correct and export the inspection), 05 (Detection quality can be measured without test leakage — full comparison)

**Status:** ready-for-agent

**Owner demo direction:** Open the recorded video with the distinctive result: an evidence-grounded HDB report generated live from a real recorded clip. Show the source frame/timestamp and the report together immediately, then explain the short clip-to-review-to-report journey. The opening must use the real analysis path, with any edit or time compression labelled; keep the video within three minutes and record it by 13:30 SGT.

**Evaluation dependency:** Ticket 05 currently provides scaffolding only, with no measured real-clip results and unresolved scoring review defects. See [PROGRESS.md](PROGRESS.md); do not use synthetic harness output as held-out evidence or as an accuracy claim during freeze/rehearsal.

- [ ] Real model calls work on the demo phone against the deployed Cloud Run URL, and failure/recovery and exports pass on it (HDB-CHECKER-TECH-PLAN.md:154)
- [ ] Held-out results meet the proposed gates, or the advertised scope is narrowed to match the measured failure (HDB-CHECKER-TECH-PLAN.md:154)
- [ ] A category changed after inspecting holdout failures gets a fresh holdout before any new accuracy claim (HDB-CHECKER-TECH-PLAN.md:154)
- [ ] The three-minute demonstration goes from a newly selected clip to evidence and report (HDB-CHECKER-TECH-PLAN.md:154)
- [ ] The video opens with an evidence-grounded HDB report generated live from a real recorded clip, with its source evidence visible (owner directive)
- [ ] **The demo video is recorded by 1:30 pm** (scout refinement; INFORMATION.md schedule: submissions close 4:00 pm, deploy+submit 3:30–4:00 pm)
- [ ] A labelled backup recording exists and was processed through the same real analysis path, not a mocked one (HDB-CHECKER-TECH-PLAN.md:154)

**Verify:** a fresh run of the three-minute demo on the demo phone produces real findings from the deployed URL; the recorded demo video file exists with a timestamp before 1:30 pm
