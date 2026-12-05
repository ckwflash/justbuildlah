# 01: Project scaffold and deployable skeleton

**What to build:** A visitor can open the scam-gym web app at a live Cloud Run URL and see the application shell load: a TypeScript + React client served by a Node server from a single container. The repo has a working `npm test` harness (package manager and test runner chosen and locked in), so every later ticket can add tests from its first commit. No gameplay yet — this is the deployable tracer bullet the rest of the mission grows inside.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] TypeScript + React client and Node server build and run as a single-container Cloud Run deployment (spec: stack decision, scam-gym.md:116)
- [x] `npm test` harness runs and passes, with the package manager and test runner decision recorded
- [x] A placeholder deployment is live: the Cloud Run URL returns HTTP 200 and serves the app shell

**Verify:** `npm test`; live Cloud Run URL returns 200

Verified 5 December 2026: commit `4c71af3`, revision `scam-gym-00001-4gs`, https://scam-gym-455239538411.asia-southeast1.run.app returns 200 with its referenced JavaScript asset; `/api/health` returns 200 JSON. Local full validation at the milestone: 263 tests pass, typecheck and build pass. `/healthz` is locally tested but intercepted by the Cloud Run frontend; use `/api/health` publicly.
