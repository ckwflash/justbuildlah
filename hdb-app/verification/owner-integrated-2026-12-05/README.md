# Owner clip: integrated live browser verification

5 December 2026, approximately 14:24 SGT. Source commit `2270ef7`, Cloud Run
revision `hdb-checker-00002-drj`.

Live site: https://hdb-checker-455239538411.asia-southeast1.run.app
Judging health endpoint: `/api/health` returned HTTP 200.

The owner's original `owner-demo-clip.mp4` was uploaded in real Chromium through
the deployed website. No response was mocked. The response was HTTP 200,
**partial**, with 43 real Decision 1 calls, 91,031 input tokens, 12,561 ms server
processing and 14,680 ms browser round trip. Source SHA256 matches the original.
There were zero candidate findings, 2 assessable frames and 41 unassessable
frames (164 unassessed category answers). No accuracy or all-clear claim follows.

## Verified end to end

- All **43 source JPEGs are embedded** in the analysis result; every JPEG's
  SHA256 matches its returned source-frame manifest entry.
- Review shows **43 images**, with **2 green assessable** and **41 amber
  unassessed** cards, each labelled in text and timestamped.
- Clicking the 3.056-second frame seeks the source player to exactly 3.056 s.
- HTML export creates the AI-assisted draft with **43 embedded frame images**,
  distinct assessment labels and explicit zero-kept/limited-assessment text.
- JSON export contains 43 sampled frames with embedded images, zero kept
  findings, and retained limitations.
- Refresh restores the video Blob and all 43 thumbnail images from local state.
- No browser page errors occurred.

The old ticket 02 process-local evidence-URL failure is resolved for this flow:
the review and reports use embedded bytes and do not require those URLs.

## Artifacts

- `owner-draft-report.html`: actual self-contained exported report (2.8 MiB).
  Open locally in a browser; its 43 source images are embedded.
- `browser-check.json`: actual counts, per-frame hash checks, seeking/export and
  refresh assertions.
- `analysis-audit.json`: actual response with duplicate image strings omitted;
  frame hashes and original embedded-image lengths remain. Full images are in
  the report, and all hashes were checked before export.
- `report-opening.png` and `review-thumbnails.png`: actual deployed UI/report
  screenshots suitable for planning the owner's report-first demo opening.

The application's report opens in a local `about:blank` popup and downloads on
the owner's device. There is no permanent public report URL or cloud report
history in this MVP. The file above is the reviewable report artifact.

The owner must still record the demonstration and verify actual-phone camera,
speech and print behaviour where applicable. No recording timestamp before
13:30 is claimed by this verification. The clip has been model-exposed and is
development-only until independently annotated; it is not untouched holdout.
