# Agak-Agak — Design System (`DESIGN.md`)

## Visual World & Aesthetic Direction
**Peranakan Celadon-Porcelain & Claypot Kitchen Journal.**
Inspired by Singaporean heirloom porcelain plates, kopitiam ceramic tiles, and hand-annotated family recipe ledgers — calm, tactile, high-contrast, and built to be read at arm's length next to a hot wok.

## Color Tokens
| Token | Value | Role & Contrast |
|---|---|---|
| `--bg-parchment` | `#F4F6F3` | Celadon-porcelain page ground |
| `--bg-card` | `#FFFFFF` | Pure ceramic recipe surface |
| `--bg-subtle` | `#EDF1EC` | Quiet celadon band for secondary columns & strips |
| `--border-linen` | `#DCE2DA` | Hairline structural rules (`1px`) |
| `--ink-primary` | `#1F1915` | Deep espresso ink (16.1:1 on `#FFFFFF`) |
| `--ink-secondary` | `#534942` | Roasted nutmeg metadata & captions (7.8:1 on `#FFFFFF`) |
| `--accent-terracotta` | `#A83E1D` | Claypot vermilion primary CTA & heritage accent (5.9:1 on `#FFFFFF`) |
| `--accent-terracotta-ink` | `#9A3516` | High-contrast terracotta text on tinted chips (5.8:1 on `#FBF0EC`) |
| `--accent-jade` | `#245646` | Peranakan jade — verified calibrations, Gemini 4 badge, audio (8.2:1 on `#FFFFFF`) |
| `--accent-turmeric` | `#C98A2C` | Decorative border/icon highlight only (never small body text) |
| `--accent-turmeric-ink` | `#854F0B` | Caramelized soy/turmeric ink for spoken phrases & mismatch alerts (6.3:1 on `#FFFFFF`, 5.6:1 on `#FBF4E6`) |

## Typography
- **Display**: `Fraunces` (upright roman — no decorative italic display headlines; `text-balance`)
- **Interface & Body**: `Source Sans 3` (weights 400–600; 14–16px body, `max-w-[68ch] text-pretty`)
- **Measurements & Timestamps**: `JetBrains Mono` (`font-variant-numeric: tabular-nums`)
- **Legibility Floor**: Strict **12px (`text-xs`) minimum** for all UI text, chips, timestamps, and labels. Zero 10px/11px text.

## Structural & Craft Rules
1. **Single elevation layer (Zero nested cards)**: Never place a bordered card inside another bordered card. Use `1px` hairline dividers (`divide-y`, `md:divide-x`) and subtle background bands (`#F8FAF7`, `#FBF4E6`) inside containers.
2. **No kickers/eyebrows above headings**: Let the heading carry its own weight.
3. **No one-sided accent bars (`border-l-*`) on rounded boxes**: Use editorial top/bottom rules (`border-y`) or full borders.
4. **No emoji icons**: Use consistent `lucide-react` stroke icons (`14–18px`) everywhere.
5. **Browser surfaces**: Palette-themed `::selection`, `caret-color`, `:focus-visible` ring (`#245646`), `text-underline-offset`, custom scrollbars, and respectful `prefers-reduced-motion`.
6. **Responsive Mobile (390px+)**: Zero horizontal overflow, `min-w-0` on grid/flex children, compact mobile tab labels, touch-friendly controls.
