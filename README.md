# Scam Gym

A browser training game: complete an everyday task while deciding which incoming calls to trust. See `docs/specs/scam-gym.md` for the full specification.

**Demo video:**

[![Scam Gym demo video](https://drive.google.com/thumbnail?id=13KB8RoSW850Av6YhYYiYm0OXNvWjghTh&sz=w1280)](https://drive.google.com/file/d/13KB8RoSW850Av6YhYYiYm0OXNvWjghTh/preview "Click to play")

[Watch the demo on Google Drive](https://drive.google.com/file/d/13KB8RoSW850Av6YhYYiYm0OXNvWjghTh/view?usp=sharing) (if the embed does not play here)

**Live app:** [Play Scam Gym](https://scam-gym-455239538411.asia-southeast1.run.app/) Choose **PLAY** for the game or **TUTORIAL** for a walkthrough of the real mission, then choose **Answer by voice** when a caller rings, and allow microphone access. Four fictional callers have distinct voices and portraits; Gemini Live supplies audio and captions. End the exercise to reveal the four-part debrief and request coaching; reload to play a new caller order.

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
  --project <PROJECT_ID> \
  --update-secrets GEMINI_API_KEY=scam-gym-gemini-api-key:1 \
  --max-instances 1 --concurrency 40 --timeout 600 --no-cpu-throttling
```

Requirements on the project: Cloud Run Admin API, Cloud Build API, and Artifact Registry enabled (Cloud Build is used implicitly by `--source`). The container listens on `PORT` (Cloud Run injects it, default 8080 in the Dockerfile) bound to `0.0.0.0`. Voice requires a server-side Gemini API key supplied through Secret Manager. In-memory missions currently require one instance, and background mission timers require unthrottled CPU.

### Verified deployment

Runtime commit `9ed27bb` is deployed to project `justbuildlah26sin-6694`, region `asia-southeast1`, revision `scam-gym-00006-j2b`. Twelve live Chromium tests pass, including microphone permission handling, native Gemini audio, visible captions, hang-up cleanup, the real-screen tutorial, all-four-caller mission/debrief loop, keyboard access and a 360px viewport. The app and [`/api/health`](https://scam-gym-455239538411.asia-southeast1.run.app/api/health) return HTTP 200. Runtime credentials are supplied through Secret Manager; no key is in the repository.

The server also implements `/healthz`, verified locally. Cloud Run's frontend intercepts that exact public path with a Google-branded 404; use `/api/health` for deployment checks. See the [reported Cloud Run path conflict](https://issuetracker.google.com/issues/554732235).

The clean committed unit suite passes **420 tests**. Typecheck and production build pass; live coaching also returns an authored fallback when no transcript exists. See [final verification](docs/scam-gym-final-verification.md).

The [final copy and caption pass](docs/scam-gym-copy-caption-pass.md) shortens UI/tutorial text, uses conversational caller prompts, and renders one flowing caption line per speech turn.

The [gameplay viewport dashboard](docs/scam-gym-viewport-pass.md) keeps the outer page fixed. Focusable panels scroll locally when needed, including at 360px height; call registration details stay inside the call panel.
