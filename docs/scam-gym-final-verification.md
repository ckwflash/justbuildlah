# Game verification — 5 December 2026

Historical verification of revision 00004. The latest revision 00005 is documented in [the final copy and caption pass](scam-gym-copy-caption-pass.md).

Live game: https://scam-gym-455239538411.asia-southeast1.run.app

- Cloud Run project `justbuildlah26sin-6694`, region `asia-southeast1`, revision `scam-gym-00004-2bx`, 100% traffic, deployed at approximately 15:12 SGT.
- Runtime source is the committed `015ae23` snapshot; `cca2a8e` subsequently makes one browser test follow varied caller order. Deployment excludes unrelated workspace files.
- Includes all-four-caller native Gemini voice and captions, distinct voices/portraits, varied scheduling, terminal coaching, PLAY/TUTORIAL, and the dedicated agent's arcade visual layer.
- Runtime key remains a Secret Manager reference (`scam-gym-gemini-api-key:1`); no local key was needed for live browser verification.

## Automated evidence

The committed source archive passes **419/419 unit tests**. The shared working-tree run passes 420, including one unrelated untracked diagnostic test; that diagnostic is excluded from the committed count. Typecheck and production build pass.

Local Playwright: **10 passed / 1 explicitly skipped** (real-provider audio is enabled for the live run).

Live command:

```sh
BASE_URL=https://scam-gym-455239538411.asia-southeast1.run.app LIVE_VOICE=1 \
  npx playwright test e2e/scam-gym-tutorial.spec.ts e2e/scam-gym.spec.ts e2e/scam-gym-voice.spec.ts
```

Result: **11 passed, 0 failed, 0 skipped in 36.9s**. This checks tutorial highlights/cleanup and same-mission handoff, microphone denial with zero voice sockets, late permission cleanup, real PCM upstream/downstream, actual AudioBuffer playback, visible captions, hang-up teardown, all four encounters, mission/debrief, keyboard reachability, 360px overflow, and immutable terminal state. Exact live caption observed: `Hello, this is `.

An additional real-browser coaching check ended a mission without voice, requested coaching, and observed HTTP 200, authored fallback reason `no_transcript`, four explanations, zero invented quotes, and zero horizontal overflow at 360px. The response and UI completed in 364ms.

A second live check waited for an actual FINAL voice-caption span, hung up, ended the mission, and requested coaching. It returned HTTP 200 with four authored explanations in 5,243ms: the optional generator hit its deadline (`generator_timeout`), so the bounded fallback worked. Live generated coaching wording is not claimed as verified.

`GET /api/health` returns 200. The server's `/healthz` route passes local tests; Cloud Run's frontend intercepts that exact public path, so deployment checks use `/api/health`.

## Remaining owner actions

- Repository `ckwflash/justbuildlah` remains private; the available GitHub account has WRITE permission, so an administrator must make the submission repository public.
- Human judgment of voice quality and any event-form submission remain owner actions.
- Owner cancelled demo-video/recording work at 15:05 SGT; no video completion is claimed or required by this work assignment.
