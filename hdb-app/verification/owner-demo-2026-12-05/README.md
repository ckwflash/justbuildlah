# Owner phone clip: live deployment verification

Run date: 5 December 2026, approximately 13:18–13:21 SGT.
Deployment: https://hdb-checker-455239538411.asia-southeast1.run.app
Revision tested: ticket 02 deployment `hdb-checker-00001-v2k`.

The owner supplied `fixtures/owner-demo-clip.mp4` for this verification and demo.
Original bytes: 7,642,061 (7.29 MiB); duration 21.631646 seconds; portrait
720×1280, H.264 + AAC. SHA256:
`b5a0e08256060de1b307f2e9a1fcdbbfff80973df2b971b66b75f124a5537daf`.
The single fixture is below 10 MiB and is committed directly without LFS.

## Genuine live browser run

Desktop Chromium uploaded the owner's original recording through the deployed
website. No API request was mocked during this run. The server returned HTTP 200
and **partial**, with 43 actual Decision 1 calls, 91,031 input tokens, 10,833 ms
server analysis time, and approximately 11.4 seconds browser round trip.

- 44 samples planned, 43 extracted and classified; 2 assessable, 41 unassessable.
- 164 unassessed category answers; **zero findings**. There are no kept findings.
- 43 quality rows rendered, no browser page errors, original source SHA256 matches.
- Original portrait dimensions are preserved; the source has no rotation metadata.
- `analysis.json` is the complete actual response; `browser-check.json` records
  browser assertions and follow-up evidence checks. Screenshots show the results.

This is limited evidence, not an all-clear. A representative frame shows interior
panelling, a door frame and an exit sign; no definite visible defect was identified
in the inspected source frame. No positive instance or detection accuracy claim
is inferred from the recording or model outputs.

## Unresolved evidence-delivery failure

Three follow-up live `/api/frame/:frameId` requests (0, 3.056 and 21.292 seconds)
returned **404**. The deployed ticket 02 evidence store is process-local and
cannot guarantee retrieval across instances/restarts. Hash/header verification
therefore **did not pass** for this owner run. Ticket 03's embedded evidence
package is required, followed by another live verification after deployment.

Click-to-seek was checked separately by replaying the saved genuine response
into the live UI without a second paid analysis: requested 3.056 seconds, player
landed at 3.082311 seconds. This replay tests rendering/seeking only; it is not
another live classification run and does not repair the evidence endpoint failure.

## Demo opening and evaluation use

Use this exact original recording for ticket 06. Open with the real report next
to source evidence and say: “This recording produced no candidate findings;
most sampled frames could not be assessed, so it needs a clearer capture.” Do
not invent a defect to create a more dramatic opening. Keep the incomplete
assessment prominent in the exported AI-assisted draft.

Ticket 04 report/export was not deployed during this run. The requested live
report opening remains pending integration/deployment of tickets 03/04 and
owner recording. This run does not establish actual-phone browser interaction,
printing, export, or a completed demo recording before 13:30.

The clip is eligible as consented **development poor-input/negative-review
material**, subject to independent human annotation. Model outputs have already
been seen, so it must not enter a previously unseen sealed holdout. No confirmed
positive issue was found to flag for measured positive-instance accuracy.
