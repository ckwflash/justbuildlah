# Scam Gym Caller Avatar Assets (avatars lane)

**Status: DONE.** Five static portraits generated, reviewed as a set, and
shipped under `client/public/avatars/`. Generation happened ONCE at build-lane
time via the Gemini API image model — there is **no runtime generation**: the
app only ever loads the pre-built WebP files.

## Files (final, shipped)

| File | Size | Source original (NOT in repo) |
|------|------|-------------------------------|
| `client/public/avatars/caller-a.webp` | 24,948 B (~24 KB) | `/tmp/avatar-originals/clerk.png` (1024×1024) |
| `client/public/avatars/caller-b.webp` | 23,138 B (~23 KB) | `/tmp/avatar-originals/approval.png` (1024×1024) |
| `client/public/avatars/caller-c.webp` | 28,108 B (~27 KB) | `/tmp/avatar-originals/docs.png` (1024×1024) |
| `client/public/avatars/caller-d.webp` | 26,094 B (~25 KB) | `/tmp/avatar-originals/verify.png` (1024×1024) |
| `client/public/avatars/caller-neutral.webp` | 12,974 B (~13 KB) | `/tmp/avatar-originals/neutral.png` (1024×1024) |

All finals are 384×384 WebP (yuv420p), decoded clean via ffmpeg, each far
under the 200 KB budget. Conversion pipeline:
`ffmpeg -i <orig>.png -vf scale=384:384:flags=lanczos -c:v libwebp -quality 82 <final>.webp`.

## Generation

- **Tool:** `~/.local/bin/gemini-api image` (gemini-api-cli skill), runtime key
  from `~/.config/gemini-api/config.yaml` — the key was never read, printed or
  copied; it is consumed by the CLI itself.
- **Model:** `gemini-nano-banana-2.1` (CLI default), `--aspect-ratio 1:1
  --image-size 1K` (1024×1024 output).

### Shared style preamble (every prompt)

> Goofy hand-drawn cartoon portrait, head and shoulders, friendly playful
> storybook illustration style, bold ink outlines with colored-pencil shading,
> soft cheerful palette (warm cream, coral, teal, mustard), crisp clean 1:1
> composition centered on a flat pastel background. The character looks
> harmless, silly and plausible at once. Absolutely NO text, NO letters, NO
> logos, NO watermarks, NO badges, no halos, no uniforms of any real bank or
> government agency.

### Per-caller subjects (matched to the fictional registration cast)

- **caller-a — registration clerk:** "A cheerful middle-aged fictional
  registration clerk with enormous round oversize glasses, holding a tiny
  teacup with pinky raised, messy hair with a pencil tucked behind the ear,
  warm smile."
- **caller-b — expedited approval officer:** "A chirpy young fictional approval
  officer with comically large clipboard hugged to the chest and a stopwatch
  dangling from the wrist, cowlick hair, wide eager grin, slight overbite."
- **caller-c — document provider:** "A bouncy fictional document-preparation
  provider wearing an oversized crooked bowtie, surrounded by a flutter of
  paper confetti sheets in the air, mussed curly hair, delighted open-mouth
  smile."
- **caller-d — verification officer:** "A calm friendly fictional verification
  officer wearing an enormously oversized headset over tousled hair, holding an
  oversized magnifying glass up near one big curious eye, gentle patient
  smile."
- **caller-neutral — fallback:** "A neutral friendly placeholder cartoon
  portrait, head and shoulders, of an androgynous person with a kind but
  unremarkable gentle smile, simple round glasses, plain sweater, same playful
  storybook illustration style, bold ink outlines with colored-pencil shading,
  soft cheerful palette, flat pastel background. NO text, NO letters, NO
  watermarks, NO badges."

## Truth-cue review (set-level, done before shipping)

All four cast portraits were reviewed **as a set**: they share one illustration
style and palette and read as **equally friendly and equally goofy** — no
sinister or angelic face, no halos, badges, scam icons or status colours, and
no pose/lighting cue tied to truth. Differentiation is props and identity only.
The images therefore carry **no information about whether a caller is a scam
or legitimate**; the reveal stays in the debrief.

## Component wiring

- `client/src/caller-avatar.tsx` — `CallerAvatar({ encounterId, callerName,
  ringing })` maps the **opaque** scheduler encounter ID through a static
  record (`call-a…call-d` → `/avatars/caller-?.webp`; anything else →
  `caller-neutral.webp`). Alt text is the non-spoiler
  `"Fictional caller portrait"`. `avatarSrcForEncounter()` is exported for tests.
- `client/src/caller-avatar.css` — scoped to `.caller-avatar*` only: circular
  72px frame, cheerful border, and a `caller-avatar-bounce` ring animation when
  `ringing` (data-ringing="true"). `prefers-reduced-motion: reduce` disables
  the animation. No colour-based status disclosure; ringing is also announced
  as text in the panel status region.
- `client/src/voice-panel.tsx` — new **optional** prop `encounterId?: string |
  null`, rendered via `<CallerAvatar encounterId={encounterId} callerName=
  {callerName} ringing={callState === 'ringing'} />` above the caller line.
  All pre-existing testids/aria labels unchanged; no auto-start added.
- The ticket05 App owner passes `currentCall.encounterId` from the scheduler
  view; distinct caller voices land with the same redeploy (05 lane).
