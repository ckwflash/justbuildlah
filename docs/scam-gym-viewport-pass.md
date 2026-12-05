# Gameplay viewport pass — 5 December 2026

The mission uses a fixed-height dashboard: compact header, call panel, briefing, portal, assessments and activity stay inside the viewport. Long content scrolls within focusable panels, so the outer page does not scroll and essential controls remain reachable at small heights. This is not a claim that all expanded content fits simultaneously without local scrolling.

The call panel includes an expandable registration reference: applicant/business, budget, contact email, application fields, prepared document status, official fee and trusted contacts. Existing request approval/rejection, avatar, captions and microphone controls remain in that panel. No game actions, truth labels, voice lifecycle or terminal feedback gates change.

Single-press voice pickup is deferred under the owner's time-box clause. The existing explicit voice permission flow remains intact.

The automated viewport check covers 1440×900, 360×800, 640×360 and 360×360. It asserts no horizontal or vertical document overflow, panel bounds inside the viewport and keyboard focus on the briefing, call and portal panels. The remaining 11 browser checks still cover the real mission and native Gemini voice path.
