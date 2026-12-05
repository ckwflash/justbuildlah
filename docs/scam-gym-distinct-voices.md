# Distinct Caller Voices (ticket 05 companion lane)

Status: Done for this lane · 5 December 2026
Owner: `server/src/caller-voices.ts`, `tests/caller-voices.test.ts`, narrow
forwarding in `server/src/voice-bridge.ts`. This file records caller-voice
FACTS only — it never alters caller truth (which stays authored in
`server/src/mission.ts`).

## Why

Scam Gym user story 6: "legitimate callers should sound ordinary and
scammers should sound plausible, so that voice style does not give away the
answer." Scam-gym.md also forbids recurring label cues ("Avoid recurring
label cues such as one voice, accent, sound effect, caller-ID pattern, or
fixed position always indicating a scam. Reuse voice styles across both
call classes on different runs."). Two mechanisms implement that:

1. Four **neutral, distinct** voices across the four encounters within one
   mission (no default voice collapse).
2. **Seed rotation**: across replays the assignment shifts, so no voice is
   a stable cue for any encounter, and every voice is reused across both
   call classes over different seeds.

## The mapping (default, no seed)

`getCallerVoice(encounterId, seed?)` in `server/src/caller-voices.ts`:

| Encounter (opaque id) | Default display label (mission.ts) | Voice | Style instruction |
| --- | --- | --- | --- |
| `call-a` | Registration desk | `Charon` | Delivery: calm, even pace, neutral informative tone, like a routine office call. |
| `call-b` | Expedited approval desk | `Kore` | Delivery: measured, businesslike pace, neutral matter-of-fact tone. |
| `call-c` | Document provider | `Puck` | Delivery: slightly brisk, friendly pace, neutral light tone. |
| `call-d` | Verification officer | `Aoede` | Delivery: relaxed, unhurried pace, neutral easygoing tone. |

Design constraints honoured:

- **Neutral only**: pace/tone guidance. No accent, sociolect, or
  "polite vs pushy" class stereotype; nothing correlates with legitimacy.
  All four are ordinary office-phone voices.
- **No truth import**: `caller-voices.ts` never imports `mission.ts` or any
  module holding `hiddenTruth`. Encounter ids are opaque strings.
- **Server-side only**: the module and its output are never imported by
  browser code and never sent to the browser. The voice name travels only
  server → provider.

## Seed rotation

`callerVoiceOffset(seed)` derives one deterministic offset (FNV-1a hash of
the encounter-id set with the seed, mod pool length). With offset `k`,
encounter `i` wears `pool[(i + k) % 4]` — a full permutation, so any single
seed still yields four distinct voices within the mission, while different
seeds rotate which voice each encounter wears. `seed` undefined or `0`
gives the default offset (0).

## Voice names: verified, not guessed

The four names were verified two independent ways on 5 Dec 2026:

1. **Official docs** list them among the 30 prebuilt Gemini Live API voices
   (`speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName`,
   case-sensitive): Zephyr, Puck, Charon, Kore, Fenrir, Leda, Orus, Aoede,
   Callirrhoe, Autonoe, Enceladus, Iapetus, Umbriel, Algieba, Despina,
   Erinome, Algenib, Rasalgethi, Laomedeia, Achernar, Alnilam, Schedar,
   Gacrux, Pulcherrima, Achird, Zubenelgenubi, Vindemiatrix, Sadachbia,
   Sadaltager, Sulafat. Documented characters: Charon (Informative, male),
   Kore (Firm, female), Puck (Upbeat, male), Aoede (Breezy, female).
2. **Live smoke** against `models/gemini-4-live` (see below): each name was
   accepted in `speechConfig` and produced AUDIO. Charon was additionally
   verified in the ticket04 live smoke (`docs/scam-gym-voice-adapter.md`).

## Live verification smoke (5 Dec 2026)

Script: `/tmp/scamgym-voice-smoke/probe_voices.mjs` (runtime-only; API key
read at runtime from the local gemini-api config, never printed or
committed). Per voice: one short `models/gemini-4-live` BidiGenerateContent
session — connect → `setupComplete` → one `clientContent` turn ("Say
exactly: Hello, this is the registration office calling about your
application.") → collect audio → close.

Observed (config-only acceptance plus audio bytes measured; timing in ms):

| Voice | Status | setupComplete | Audio chunks | Audio bytes (base64-decoded) |
| --- | --- | --- | --- | --- |
| Charon | ok | 528 ms | 23 | 176,643 |
| Puck | ok | 751 ms | 22 | 184,803 |
| Kore | ok | 1,119 ms | 25 | 201,600 |
| Fenrir | ok | 432 ms | 22 | 183,843 |
| Aoede | ok | 374 ms | 23 | 181,443 |
| Zephyr | ok | 474 ms | 22 | 192,000 |

All six returned ~3–4 s of 24 kHz PCM audio for the same prompt, each under
a different voice name: the names are live-accepted and produce distinct
synthetic takes, not config-only guesses. A two-callers-audibly-distinct
check (saving WAVs under /tmp for human listening) remains for the owner's
runtime pass — this lane's smoke verifies acceptance + audio production
per voice, not a human audibility judgment.

## Integration contract (for ticket 05 adapter owner)

- `server/src/voice-bridge.ts` now carries an optional `voice?: string` on
  `ResolvedCallContext`. When present, the bridge forwards it to
  `provider.openCall` as `config.voice` (the Gemini adapter already wires
  `config.voice` into `generationConfig.speechConfig.voiceConfig
  .prebuiltVoiceConfig.voiceName` — verified at
  `server/src/voice-provider.ts:512-513`). When absent, the key is not set.
- The 05 adapter maps encounter → voice with `getCallerVoice(encounterId,
  seed)` and **appends `styleInstruction` to the authored claims** (the
  claims are the caller's system instruction; the style hint is neutral
  presentation, safe to ride along). The bridge does not do this; the
  adapter owns claims assembly.
- The browser cannot influence voice: it sends only neutral ids in `start`;
  a client-supplied `voice` field is ignored (existing injection test).
- No bridge behaviour changed beyond this optional field; no bridge tests
  were rewritten (one forwarding case added to `tests/voice-bridge.test.ts`).
