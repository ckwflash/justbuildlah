# Scam Gym Browser Test Evidence (Ticket 06, browser lane)

**Run date:** 5 Dec 2026, ~13:30 SGT
**Environment: LOCAL ONLY.** These results are from the local build served by
Playwright's webServer (`npm run build && PORT=4173 npm start`, Chromium
headless-shell 159, Playwright 1.65.2). **This is NOT Cloud Run evidence** —
the same spec must be re-run with `BASE_URL=https://<cloud-run-url>` after
deployment and those results recorded separately below.

## Command

```
npx playwright install chromium   # one-time browser download (125.7 MiB)
npx playwright test
```

Note: `@playwright/test` is NOT in package.json yet — the bridge owner adds
the dependency. It was installed with `npm install --no-save @playwright/test`
for this run and `package.json`/`package-lock.json` were restored afterwards.

## Result: 6 passed / 0 failed (14.9 s)

| Test | Result | Screenshot |
|---|---|---|
| 360px layout: no horizontal overflow, banner disclosure visible | ✅ pass | — |
| keyboard: start button reachable and focusable by Tab before use | ✅ pass | — |
| full path: legitimate call answered, verified via directory, classified, scam rejected, portal completed, four-view debrief | ✅ pass | e2e-artifacts/debrief-full-path.png |
| reject all calls but verify independently: mission still succeeds with debrief | ✅ pass | e2e-artifacts/debrief-reject-all.png |
| partial End exercise mid-mission produces final debrief (AC11) | ✅ pass | e2e-artifacts/debrief-partial.png |
| late poll cannot replace or unset the terminal debrief | ✅ pass | e2e-artifacts/debrief-late-poll.png |

No network mocking is used in the primary text flow; the tests drive the real
UI via accessible roles and visible labels only.

## App behaviour observed (for the integrator — not fixed by this lane)

1. **Paying the official fee can auto-complete the mission** before any End
   action; the End-exercise button then disappears and the debrief renders on
   its own. Tests handle both routes (`finishToDebrief`), but this changes the
   demo flow: the presenter may not get to narrate "End exercise" if the fee
   is paid too early.
2. **Ring timing race:** with a 20 s ring timeout (server/src/mission.ts:119),
   an inattentive learner's first call can be missed before they answer; the
   UI shows no persistent "call ringing" affordance beyond the live-call
   panel. Consider a visible ring indicator/timeout countdown.
3. **Missed-call note** ("call(s) were missed...") appears only after the
   live-call block unmounts; confirm it also renders on narrow viewports.
4. **Request-card Approve/Reject buttons disable while `busy`** — rapid
   double-clicks are safe, but a slow server tick can make the card look
   frozen; consider a pending spinner (minor).
5. **Debrief heading names appear twice** (mission briefing checklist +
   debrief checklist) — fine for a11y regions, but selectors must scope to
   `data-testid="debrief-section"`.

## Pending coverage (explicitly not faked)

- **Mic-permission-denied browser test: NOT run** — mic controls (mute/perm)
  are not present in the client markup yet (no mute/mic elements in
  client/src/app.tsx as of this run). Add the denial test after ticket04
  voice integration lands in the UI.
- **Voice flow browser tests: NOT run** — same reason; will extend this spec
  after voice integration.
- **Cloud Run run: NOT done** — no deployment exists at time of writing.
  After deploy: `BASE_URL=https://<url> npx playwright test` and paste the
  summary here as the AC12 live evidence.

## Cloud Run evidence (fill after deployment)

| Check | Status | Evidence |
|---|---|---|
| `BASE_URL=<cloud-run-url> npx playwright test` — full suite | pending | _paste summary_ |
| Screenshots from the live run retained | pending | _paths_ |
