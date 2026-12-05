# Frame visibility: review and exported assessment appendix

**Live verified:** revision `hdb-checker-00002-drj` from committed `2270ef7`
passed the original owner-clip browser run: 43 embedded/hash-matching images,
43 visible thumbnails (2 assessable, 41 unassessed), exact source seeking,
HTML/JSON report images and refresh restoration. See
`verification/owner-integrated-2026-12-05/README.md` and its exported HTML report.

Implemented in `web/frame-gallery.ts`, reused by the review controller and the
HTML/JSON report. Every source-frame manifest entry is shown, even when there
are zero candidate or kept findings. Each card carries its frame ID, source
timestamp and explicit assessment status; green means assessable, amber means
unassessed/incomplete. Text labels accompany the colors. Clicking a card seeks
the original player to its source timestamp.

Images use the classified evidence bytes embedded by ticket 03, or evidence
already collected and saved locally. Refresh restoration registers cached image
bytes for all source frames, not only findings. Missing bytes produce an
explicit “Image unavailable” card; no generated image or replacement source
frame is presented as classified evidence. HTML and JSON exports embed safe
JPEG/PNG/WebP data URLs so they do not depend on a Cloud Run process-local URL.

The report's separate sampled-frame appendix includes assessable and unassessed
frames without including pending/dismissed finding text in the kept-findings
section. A zero-kept report retains the gallery and limitations.

Verification run on 5 December 2026:

- `npx tsc --noEmit -p tsconfig.web.json`: pass.
- `npx vite build`: pass.
- `npx tsx scripts/frame-gallery-check.ts`: pass. Real Chromium checks three
  explicitly synthetic test frames: one assessable, one poor, one with no
  completed assessment/image; correct image/missing counts, different borders
  and text labels, safe-image rejection, printable gallery, and HTML/JSON
  gallery retained with zero kept findings. These are UI checks, not accuracy.

The integrated owner-recording test and deployment must follow the ticket 03/04
combined acceptance checks. The previous deployed ticket 02 owner run returned
404 for evidence URLs; this implementation does not retroactively change that
record. `DEMO-OPENING.md` specifies the honest report-first owner-clip sequence.

The primitive is frame ID + timestamp + assessment + image bytes. No live
streaming, speech, persistence across live sessions or live reports are added
by this change; approved live Phase 1 remains a separate lane.
