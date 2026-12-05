# 05: Detection quality can be measured without test leakage

**What to build:** Detection quality is measured on real held-out footage through a reproducible evaluation runner that exercises the same analysis module as the product. Per the scout's refinement, the harness opens **two parallel entry points**: clip collection and annotation can begin immediately (before any other slice), and frame-only evaluation starts after 02 delivers the analysis module; the full three-pipeline comparison (whole-video Gemini vs Decision 1 frames vs the combined workflow) completes after 03. Dataset work and development-set tuning do not wait for the review/export interface.

**Blocked by:** 02 (An uploaded video produces playable timestamped evidence) — for the frame-only evaluation; the full comparison additionally needs 03. Clip collection and annotation have no blockers and can start immediately.

**Status:** partial scaffolding implemented in `hdb-eval/`, not accepted — real clips and A/B/C pipeline integration remain blocked; scoring review defects and the ticket 06 dependency are tracked in [PROGRESS.md](PROGRESS.md)

- [ ] Clip collection and independent clip/issue annotation start immediately, with annotations recorded before model output is seen (scout refinement; HDB-CHECKER-SPEC.md:159)
- [ ] Frame-only evaluation of Decision 1 runs through the analysis module after 02; the full whole-video/frames/combined comparison runs after 03 (HDB-CHECKER-TECH-PLAN.md:140, 144)
- [ ] The spec's dataset split (development vs sealed holdout, ≥8 reserved holdout clips, ≥12 holdout issues), physical-issue matching and metric definitions are implemented (HDB-CHECKER-SPEC.md:156-157)
- [ ] Development tuning never reads the sealed holdout; raw AI results and owner-corrected results are scored separately (HDB-CHECKER-TECH-PLAN.md:146)
- [ ] Uncertain and failed samples remain counted in denominators; poor-input clips stay in the report (HDB-CHECKER-TECH-PLAN.md:146)
- [ ] Recorded metrics include counts, intervals, per-category support, false alarms, review burden, latency and cost (HDB-CHECKER-TECH-PLAN.md:146)
- [ ] No example outputs are represented as measured results (HDB-CHECKER-TECH-PLAN.md:146)

**Verify:** rerunning the evaluation runner on the same clips reproduces the same tables with raw numerators/denominators visible, and the run log shows the holdout set untouched during development tuning
