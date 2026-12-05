# Scam Gym voice — browser acceptance evidence (ticket 04/05)

**Lane:** voice-browser worker (owns `e2e/scam-gym-voice.spec.ts`, `playwright.config.ts` fake-mic
launch args only, this doc, and — since the integrator handoff — the VoicePanel mount in `client/src/app.tsx`).
**Spec:** `e2e/scam-gym-voice.spec.ts` — Playwright, real Chromium, real app, real `/ws/voice`
network observation. No hidden engine mutation; `addInitScript` overrides only the browser
media/permission surface (denial and controllable late grant) plus read-only traffic observers
(wrapped `WebSocket.send`/`message`, wrapped `AudioBufferSourceNode.start` preserving the original)
— never mission data or server state, and no faked AudioContext/provider/missions.

## App mount (integration takeover, 2026-12-05)

`client/src/app.tsx` now renders the accepted panel in the live-call view:

- Only the **first authored call** is voice-enabled (ticket04 scope); later calls stay text-only.
- `callId` is the neutral `scheduler.current.callId`, passed verbatim; no truth leakage.
- `stopRef` is wired: the text **Hang up / Decline call** button and the global
  **End exercise and see results** button both call `voiceStopRef.current?.()` synchronously
  BEFORE their HTTP action, so capture/playback/socket stop with no async effect delay.
- `missionEnded` is passed as `complete || view.ended`.

## What the spec covers

| # | Test | Default? | Asserts |
|---|------|----------|---------|
| 1 | Denied microphone | always | user-safe retry copy (`role=alert` contains "denied", `Retry voice` button), **zero `/ws/voice` WebSocket connections** (⇒ zero provider starts), mission portal still usable (classification controls visible) |
| 2 | Hang up during pending permission + global End | always | hang-up while `getUserMedia` pending; LATE grant resolves afterwards → fake track `stop()` called ≥1; **no `/ws/voice` connection after end**; global End exercise also opens **no voice socket** |
| 3 | Real voice round-trip | **opt-in `LIVE_VOICE=1` only** | Chromium fake mic (config launchOptions `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`); status reaches "Voice active"; **real outbound mic audio frames AND real inbound provider audio frames** observed at the socket layer (protocol `{type:'audio',data:<base64>}`); **≥1 real `AudioBufferSourceNode.start` on a positive-duration buffer** (original method preserved — actual caller playback); **mandatory exact non-empty captions** (per-item non-empty, exact text logged); mute/interrupt/hang-up labels; post-hang-up: portal usable, no new audio buffers scheduled, no new voice socket |

Ordinary browser suite (tests 1–2; 3 skipped) makes **zero provider calls and zero Gemini quota use**.

## Actual runs — 2026-12-05, local (this workspace), panel mounted

Default suite (no quota): `npx playwright test e2e/scam-gym-voice.spec.ts` →

```
✓ 1  denied microphone … user-safe retry and opens NO /ws/voice connection (4.1s)
✓ 2  hang up during pending permission … late grant tracks stopped, no WS after end (7.1s)
- 3  live voice round-trip (skipped: LIVE_VOICE not set — no quota use)
2 passed, 1 skipped
```

**LIVE audible run** (`LIVE_VOICE=1`, real `GEMINI_API_KEY` injected at runtime only — read from
`~/.config/gemini-api/config.yaml` (`yaml.security.api_key`) inside a python subprocess that sets
the env for `npx playwright test`, never printed, never copied to any repo file; local webServer
build, `http://127.0.0.1:4173`):

```
✓ 1  denied microphone … NO /ws/voice connection (4.5s)
✓ 2  hang up during pending permission … late grant stopped, no WS after end (7.3s)
✓ 3  Answer by voice: real audio captured, real WS audio frames, exact non-empty captions, clean hang-up (5.9s)
[live-voice] exact captions: ["Hello, I'm calling ","from the Fictional"]
3 passed (24.9s)
```

The live test proved the full audible path against the real Gemini backend: mic audio up, provider
audio down, real positive-duration playback on the real `AudioBufferSourceNode`, and exact
non-empty caller captions rendered in the live captions list. `npx tsc --noEmit` clean at time of
writing.

### Deployed-URL pass status

- Local audible acceptance **passed** (above). The deployed-URL run is **awaiting the coordinator's
  voice-enabled deployment revision** (current live deployment is text-only — running the voice
  test against it would fail for the wrong reason and prove nothing).
- When the revision lands: same python-wrapped key handling with `BASE_URL=<voice-url>`, then
  record the real output here.

## Observed issues outside my lane (for the backend writer / build owner)

- `npx vitest run` full suite currently has 4 timeouts in `tests/voice-bridge.test.ts`
  ("cleanup and idempotent end" block) and `tsc` fails with
  `server/src/index.ts(158,5): error TS2353: 'onReadyTurn' does not exist in type 'GeminiLiveOptions'`.
  Server files were being actively edited during my run (timestamps moved minute-to-minute), so this
  is very likely in-flight work — flagged here only because the redeploy gate needs a green build.
