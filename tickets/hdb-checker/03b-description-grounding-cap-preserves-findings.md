# 03b: Description grounding — descriptions grounded in source evidence, cap never removes findings

**What to build:** For candidate evidence groups, a regular Gemini model produces short observations grounded in the actual source frames — tentative location, alternative explanation, suggested next check, and a supported/unclear/not-supported outcome. Description is deliberately a separate, parallel slice (scout refinement): it is blocked only by 02 and proceeds alongside 04, while slice 03 hardens only the error/failure shapes. A description cap limits how many groups get model descriptions; findings beyond the cap fall back to template descriptions and are never removed — the cap must not silently truncate detection coverage.

**Blocked by:** 02 (An uploaded video produces playable timestamped evidence)

**Status:** ready-for-agent

- [ ] Descriptions are grounded in the actual candidate source frames and the category being checked; no new categories, no cause/measurement/compliance/severity claims (tech plan: evidence description module; HDB-CHECKER-SPEC.md:111)
- [ ] Each description returns an observation, tentative location, alternative explanation, next check and a supported/unclear/not-supported outcome (tech plan: evidence description module interface)
- [ ] Description failure yields a template description and preserves the candidate; the classifier finding survives (HDB-CHECKER-TECH-PLAN.md:130)
- [ ] The description group cap (ten groups — HDB-CHECKER-SPEC.md:131) never removes classifier findings; retained findings keep template descriptions and the limitation is exposed
- [ ] This module cannot create new categories, issue safety conclusions, silently delete a finding, or mark owner review complete (tech plan: evidence description module)

**Verify:** a run over a clip with more candidate groups than the description cap shows every classifier finding still present — capped ones with template descriptions and a visible limitation — and a forced description failure preserves the candidate with its template
