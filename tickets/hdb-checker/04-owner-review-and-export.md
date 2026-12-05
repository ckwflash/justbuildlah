# 04: An owner can correct and export the inspection

**What to build:** The owner reviews the analysis on their device: keep, dismiss or edit each finding, manually add an issue the model missed at the currently selected frame, merge or split repeat groups, and export a report containing the kept, evidence-backed findings. Review edits persist locally so a refresh restores the video and the edits, and reruns never silently overwrite prior corrections. This slice may use template observations while slice 03b's model descriptions are pending — owner review does not wait on the description slice.

**Blocked by:** 02 (An uploaded video produces playable timestamped evidence)

**Status:** committed `2270ef7`, deployed and verified — 33 browser acceptance checks pass; owner's real recording exports 43 source thumbnails in HTML/JSON and restores them after refresh. See hdb-app/VERIFICATION-04.md and hdb-app/verification/owner-integrated-2026-12-05/README.md. Actual-phone printing remains a demo-device check.

- [ ] A browser acceptance test completes the full journey: upload → review → keep/dismiss/edit → manually add an issue at the selected frame → merge/split repeats → export evidence-backed kept findings (HDB-CHECKER-TECH-PLAN.md:138)
- [ ] Refresh restores the video and all edits from local storage (IndexedDB); storage exhaustion offers an explicit recovery path, including export before leaving (HDB-CHECKER-SPEC.md:134)
- [ ] Pending and dismissed findings stay out of the kept report; pending/dismissed counts appear in the summary without their details (HDB-CHECKER-SPEC.md:140)
- [ ] A rerun creates a new analysis run and preserves earlier owner edits; the source analysis is immutable and owner actions are stored separately (tech plan: inspection review module; HDB-CHECKER-TECH-PLAN.md:138)
- [ ] The report identifies itself as an AI-assisted draft, separates observations from possible causes, and never claims HDB has accepted an issue (HDB-CHECKER-SPEC.md:33-31 journey step 7)
- [ ] An empty kept-findings export produces an inspection summary that states this explicitly and retains limitations — never "defect-free" (HDB-CHECKER-SPEC.md:141)

**Verify:** the scripted browser acceptance test passes end to end, including refresh-restore, storage-exhaustion recovery, rerun-with-edits, and an export whose text and images reflect the kept findings only
