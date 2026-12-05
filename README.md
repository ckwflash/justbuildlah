# Scam Gym

A browser training game: complete an everyday task while deciding which incoming calls to trust. See `docs/specs/scam-gym.md` for the full specification.

**Status: ticket 01 — deployable skeleton.** TypeScript + React client served by a Node server from a single container. No gameplay yet.

## Stack decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Package manager | **npm** (lockfile `package-lock.json` committed) | Pre-existing lockfile in repo; npm is universally available in CI and Cloud Build. |
| Test runner | **Vitest 4** | Vite-native: shares the client's transform pipeline and config, TypeScript-first with no extra transpile setup, jsdom environment built in. |
| Client build | **Vite 8** + `@vitejs/plugin-react` | Matches the existing `vite` devDependency already locked in the repo. |
| Server | Node `node:http` (no framework yet), bundled with **esbuild** to a single ESM file | Zero runtime dependencies for the skeleton; framework (e.g. Express/ws for ticket 04) can be added later. |
| TypeScript | Strict mode, `tsc --noEmit` via `npm run typecheck` | Catches drift across client/server/tests. |

Runtime requirement: **Node.js 24** (the base image is `node:24-slim`; `npm start` runs the esbuild bundle). Dev/test has been verified on Node 24.23.0 with npm 10.8.2.

## Layout

```
client/          React app (entry: client/index.html, client/src/main.tsx)
server/          Node server; serves dist/client with SPA fallback + /api/health
tests/           Vitest suites (client shell, server HTTP behaviour)
dist/            Build output (client: vite, server: esbuild bundle)
Dockerfile       Single-container build (multi-stage, node:24-slim)
```

## Commands

```sh
npm install         # install dependencies
npm run dev         # Vite dev server (proxies /api to :8080)
npm run dev:server  # watch-mode Node server on PORT (default 8080)
npm test            # run all Vitest suites once — no prior build needed:
                    #   the server suite injects a throwaway dist/client fixture
                    #   (tests/fixtures/client-fixture.ts) via DIST_CLIENT_DIR
npm run typecheck   # strict tsc --noEmit
npm run build       # build client (dist/client) + server bundle (dist/server)
npm start           # node dist/server/index.js — honours PORT and HOST (default 0.0.0.0:8080)
```

The server serves the built client from `dist/client`, falls back to `index.html` for SPA routes, and exposes `GET /api/health`. The static root can be overridden with `DIST_CLIENT_DIR` (used by tests, and by any deployment that pre-builds the client elsewhere).

## Deployment (Cloud Run)

Single container, Source-based deploy with Cloud Build:

```sh
gcloud run deploy scam-gym \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --project <PROJECT_ID>
```

Requirements on the project: Cloud Run Admin API, Cloud Build API, and Artifact Registry enabled (Cloud Build is used implicitly by `--source`). The container listens on `PORT` (Cloud Run injects it, default 8080 in the Dockerfile) bound to `0.0.0.0`. No secrets are required at this stage.

### Status / blocker

The placeholder deployment has **not** been created: the only gcloud credentials available on this machine fail token refresh with `invalid_grant: Account has been deleted`, so no authenticated GCP API call is possible (`gcloud projects list` and `gcloud auth application-default print-access-token` both fail with that error). Recovery requires a valid authenticated account (`gcloud auth login` or an equivalent credential) and a project with Cloud Run, Cloud Build, and Artifact Registry enabled; the command above is then the complete deploy step.
