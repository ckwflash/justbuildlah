# 03: Uncertain and incomplete inspections remain actionable (error shapes only)

**What to build:** When an inspection is uncertain or only partially completes, the result still leaves the owner something usable: quota failures, cancellations, budget exhaustion and description failures preserve completed evidence with unassessed sample ranges clearly actionable, rather than discarding work or presenting failure as a clean result. **Error shapes only** in this slice — the optional evidence descriptions referenced by the tech plan are deliberately carved out into a separate parallel slice (03b), so this slice's scope is failure, cancellation, partial-completion and uncertainty handling.

**Blocked by:** 02 (An uploaded video produces playable timestamped evidence)

**Status:** implemented with 16 targeted checks passing; combined recorded-flow checks and redeployment pending. See hdb-app/VERIFICATION-03.md; restoration/report integration is verified separately by ticket 04.

- [ ] Quota failure, cancellation, budget exhaustion and description failure each preserve useful completed work or offer retry; partial completion returns completed evidence with explicit unassessed ranges (HDB-CHECKER-TECH-PLAN.md:130)
- [ ] An infrastructure-disconnected request is restorable locally as retryable without redoing the accepted work (tech plan: bounded request/deadline)
- [ ] A failure never counts as a negative answer; a request budget hit returns partial results with affected ranges, never findings presented as complete (tech plan: inspection analysis invariants)
- [ ] Model disagreement remains visible and uncertain evidence survives review instead of being dropped (HDB-CHECKER-TECH-PLAN.md:130)
- [ ] Request counts stay bounded (≤120 frame requests, four simultaneous classifier calls, one transient retry per call within the 180-second analysis budget — HDB-CHECKER-SPEC.md:131)
- [ ] Clear and poor clips get different empty-result messages; an empty candidate list is never "defect-free" (HDB-CHECKER-TECH-PLAN.md:130)
- [ ] All pending findings still require explicit owner action (HDB-CHECKER-TECH-PLAN.md:130)

**Verify:** simulated quota failure, cancellation and budget-exhaustion runs each return partial results with actionable unassessed ranges; a clear clip and a poor clip produce visibly different empty-result messages
