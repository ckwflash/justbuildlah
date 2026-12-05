# Scam Gym release checklist

Verified on 5 December 2026 before the 15:30 SGT freeze. The owner cancelled video work at 15:05; this checklist covers the live game.

| Check | Status | Evidence |
| --- | --- | --- |
| Live game | Verified | https://scam-gym-455239538411.asia-southeast1.run.app — revision `scam-gym-00006-j2b`, runtime commit `9ed27bb` |
| Production build and typecheck | Passed | Node 24, Vite client and bundled server |
| Committed unit tests | Passed | 420/420 from an archive of committed source |
| Live browser acceptance | Passed | 12/12 in 40.0s; real Gemini audio/captions, cleanup, tutorial, all four callers, debrief, keyboard and 360px |
| Coaching without transcript | Verified | HTTP 200, authored fallback, 4 explanations, no quotes, 364ms |
| Coaching after final voice span | Fallback verified | HTTP 200, generator deadline fallback, 4 explanations, no quotes, 5,243ms; generated wording not claimed |
| Runtime credentials | Configured | Secret Manager reference only; live tests require no local key |
| Known credential-pattern history scan | No matches | Scam Gym client/server/tests/package history, known Google/OpenAI credential formats; not an exhaustive secret audit |
| Root licence | Committed | ISC, commit `01882e4`, matches package.json |
| Public GitHub repository | Administrator action needed | Repository remains private; available account has WRITE permission |
| Health | Verified | `/api/health` returns 200; `/healthz` implemented/tested locally but intercepted by Cloud Run frontend |
| Event form submission | Owner action | No form submission claimed |
| Demo video | Cancelled by owner | No recording work remains in this assignment |

See [final verification](scam-gym-final-verification.md) for commands, limits and observed evidence. Human listening judgment and public repository administration remain with the owner.

Latest pass: [copy and flowing captions](scam-gym-copy-caption-pass.md). The [viewport dashboard](scam-gym-viewport-pass.md) has no outer-page scroll; focusable panels scroll locally to keep controls readable and reachable.
