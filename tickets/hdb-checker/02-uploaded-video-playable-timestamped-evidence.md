# 02: An uploaded video produces playable timestamped evidence

**What to build:** An owner selects a short supported video (≤60 s, ≤25 MiB) in the browser, the analysis module extracts timestamped frames and classifies them, and selecting a finding jumps the original video to its real source moment. This thin slice is deployed to Cloud Run. Generative description of findings is explicitly out of scope here — findings appear as classifier candidates first; descriptions are a later, separate slice.

**Blocked by:** 01 (A real image produces an auditable classification)

**Status:** implemented and locally verified; Cloud Run deployment verification in progress (project justbuildlah26sin-6694, asia-southeast1)

- [ ] The demo phone's rotated video and a variable-frame-rate test retain correct orientation and true presentation timestamps; no timestamp is reconstructed from assumed frame numbers (HDB-CHECKER-TECH-PLAN.md:122)
- [x] Source hashes and frame IDs trace every piece of evidence back to its source frame
- [x] Quality and category results both appear for the analysed clip, and a two-issue scene preserves both observations separately (independent category/frame observations verified locally)
- [x] Malformed, oversized and overlong files fail with actionable errors before any paid model processing (HDB-CHECKER-TECH-PLAN.md:122)
- [ ] The slice is deployed to Cloud Run and verified from the deployed URL (tech plan: Google setup and deployment)
- [x] No fabricated timestamps and no generative descriptions are produced by this slice

**Verify:** from the deployed Cloud Run URL, upload the demo phone's rotated video and a VFR test clip; selecting a finding seeks the original video to the real source moment, and invalid/oversized/overlong uploads are rejected pre-analysis
