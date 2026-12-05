# Gameplay viewport pass — 5 December 2026

The mission uses a fixed-height dashboard: compact header, call panel, briefing, portal, assessments and activity stay inside the viewport. Long content scrolls within focusable panels, so the outer page does not scroll and essential controls remain reachable at small heights. This is not a claim that all expanded content fits simultaneously without local scrolling.

The call panel includes an expandable registration reference: applicant/business, budget, contact email, application fields, prepared document status, official fee and trusted contacts. Existing request approval/rejection, avatar, captions and microphone controls remain in that panel. No game actions, truth labels, voice lifecycle or terminal feedback gates change.

Single-press voice pickup is deferred under the owner's time-box clause. The existing explicit voice permission flow remains intact.

The automated viewport check covers 1440×900, 360×800, 640×360 and 360×360. It asserts no horizontal or vertical document overflow, panel bounds inside the viewport and keyboard focus on the briefing, call and portal panels. The remaining 11 browser checks still cover the real mission and native Gemini voice path.

Source commit `9ed27bb` passes **420/420 unit tests**, typecheck and production build. All **12 local real-browser checks pass in 35.3s** with native Gemini audio and captions. Deployment started at 15:27 SGT from an archive of that exact commit, preserving the existing Secret Manager binding.

Live revision **`scam-gym-00006-j2b`** serves 100% at https://scam-gym-455239538411.asia-southeast1.run.app. All **12 live checks pass in 40.0s**, including the four-size page-overflow and focus assertions, full mission, microphone safety, real native Gemini PCM/playback/captions and teardown. `/api/health` returns HTTP 200. Deployment and live verification completed before 15:30 SGT; rollback was unnecessary.
