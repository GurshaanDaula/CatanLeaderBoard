# Lords of Catan — Design System

**Feeling:** an adventure-game opening that turns into a tabletop. You first *sail* to Catan at dusk, then
the board assembles, then you're looking at the family's standings laid out *as pieces on a board*: hex
tiles, number tokens, wooden roads and settlements. Playful and theatrical, never corporate.

**Direction & references.** The voyage takes its structure from jasmin-karatas.ch: a ship sails up the screen
along a dotted route, islands drift past on both sides, a compass in the HUD names the next stop, small
keyboard-hint chips sit at the bottom, and a dusk sky lights the water. We borrow only that structure.
The colours, type, ship and islands are our own Catan palette. No UXKIN comparison was done (not connected),
so the rest comes from the existing site and the board game's material language (hex tiles, tokens, wood).

## Color

All colors live as CSS variables in `styles.css :root`. Pages use the names, never raw hex.

| Token | Value | Role |
|---|---|---|
| `--sea-900` | `#041a2e` | Page background edge, deepest water |
| `--sea-800` | `#0a3456` | Page background mid |
| `--sea-700` | `#13598a` | Page background top, links on dark |
| `--sea-300` | `#bfe0f5` | Secondary text on dark backgrounds |
| `--dusk-900` | `#140f33` | Voyage sky top |
| `--dusk-700` | `#3a2463` | Voyage sky / water violet |
| `--dusk-500` | `#a8456e` | Voyage horizon rose |
| `--dusk-300` | `#ff8f62` | Voyage horizon coral |
| `--dusk-100` | `#ffd27a` | Sun, sun glitter on water |
| `--parch-100` | `#fbf3dc` | Raised parchment highlight |
| `--parch-200` | `#f6e8c4` | **Surface**: panels, modal, tokens |
| `--parch-300` | `#e8d09a` | Surface shade, dividers |
| `--ink-900` | `#2b1709` | **Text on parchment** (contrast 14:1 on parch-200) |
| `--ink-700` | `#5c3a1c` | Secondary text on parchment (7.6:1) |
| `--wood-500` | `#8a5227` | Secondary buttons, roads |
| `--wood-700` | `#5a3114` | Panel borders |
| `--wood-900` | `#341a08` | Button bevel, outlines |
| `--gold-300/500/700/900` | `#ffe58a` `#f7c843` `#d99a1b` `#8a5a07` | **Primary**: the one action per screen (Log a Game), leader glow, crown |
| `--success` | `#2f7a35` | +points, live sync |
| `--danger` | `#a3261b` | −points, delete, errors |
| `--sand` | `#ecd9a0` | Hex tile borders (like the board's sand rim) |
| Terrain: `--forest --pasture --fields --hills --mountains --desert` | | Illustration only, never UI states |
| Players: `--p-gurshaan #d7362a`, `--p-sahibjot #2b6fd6`, `--p-gurman #f08a1c`, `--p-nirmal #f3efe2` | | Each person's tile, settlement and road marker. Nirmal's white uses dark ink text. |

One primary (gold). No second accent: player colors are identity, not decoration.

## Typography

- **Display:** Cinzel Decorative 900. Brand title, player names, big numbers. The gold-gilded title is a
  deliberate brand mark, used only on the wordmark.
- **Headings & labels:** Cinzel 700/900, uppercase labels with letter-spacing `.2–.4em`.
- **Body:** Alegreya Sans 500/700/800.

| Token | Size / line height | Use |
|---|---|---|
| `--fs-xs` | 12 / 1.3 | Key chips, tiny labels |
| `--fs-sm` | 14 / 1.4 | Chips, stats, history meta |
| `--fs-base` | 16 / 1.5 | Body |
| `--fs-md` | 18 / 1.4 | Captions, buttons |
| `--fs-lg` | 24 / 1.2 | Panel titles |
| `--fs-xl` | 32 / 1.1 | Modal title |
| `--fs-2xl` | 48 / 1 | Wordmark |
| `--fs-display` | clamp(56px, 14vw, 200px) / .95 | Intro + new-leader name |

Inside hex tiles, sizes scale with the tile (`calc(var(--tw) * n)`) so tiles read the same on phone and desktop.

## Spacing

4-based: `--sp-1 4` · `--sp-2 8` · `--sp-3 12` · `--sp-4 16` · `--sp-5 24` · `--sp-6 32` · `--sp-7 48` · `--sp-8 64`.
Content width `--content: 1180px`. Section gap `--sp-7`.

## Shape & depth

- **The hexagon is the shape.** `--hex` clip-path for tiles, avatars, rank badges, dots. Rectangles only for panels.
- Radius: `--r-sm 8` (chips, inputs) · `--r-md 12` (buttons) · `--r-lg 18` (panels) · `--r-pill 999`.
- Shadows: `--shadow-lift` (wooden button bevel + drop) and `--shadow-float` (panels, modal). Nothing else.

## Components

- **Primary button** (gold): one per view, "Log a Game". Hover brighten, active presses 3px, focus ring `--focus`.
- **Secondary button** (wood grain): Cancel, menu, icon buttons.
- **Quiet button**: text-only on parchment (history Delete/Undo).
- **Point tokens** (+ / −): round wooden pieces sitting on a tile's side edges.
- **Hex tile** (player): sand rim, player-color face, number-token disc with the player's wins; rank pips like
  Catan's probability dots (1st = 5 pips … 4th = 2). The leader's number is red, like a 6 or 8.
  The site tracks wins only: no victory points anywhere.
- **Honeycomb**: the four tiles in a 1-2-1 diamond, ordered by rank; tiles glide to their new slot when ranks change.
- **Road to Victory**: a hex-grid island with a wooden road along the hex edges; each player is a settlement
  that travels along it to the finish city.
- **Hall of Records**: 2×2 parchment badges (top shepherd, win streak, longest-road and largest-army counts).
- **Sheep Fields**: full-screen pasture (sky, hills, grass, wooden fence). Each sheep a winner named wanders,
  grazes and baas when tapped; its collar and name tag use the namer's player color. Opened from the green
  "Sheep Fields" button (pasture green is used only for sheep things). "Name a Sheep" is the field's one gold action.
- **Panels**: parchment surface, wood border, `--shadow-float`.
- **Key chips** (`.key`): outlined, used for voyage controls.

## Imagery & icons

- Icons: one inline-SVG set, 2px-stroke-free filled glyphs (dice, sound, gear, crown, star, flame, road, sword).
- Emoji only inside *illustrations and particles* (resource icons on intro tiles, confetti), never as UI icons.
- Illustrations are drawn in code (canvas voyage, SVG board), flat shapes with one highlight and one shade.

## Motion

- Opening: **voyage** (~16s, hold to sail faster, Esc/Skip) → **board assembles** (~7s) → leaderboard deals in.
- Sheep: walk at a grazing pace, stop to graze 2–7s; a new sheep drops in from the sky and baas.
- Rank changes: tiles glide (900ms, overshoot ease), numbers count up, settlements walk the road.
- New leader: full-screen takeover in that player's color, with a light burst (at most ~110 pieces) so slower computers keep up.
- `prefers-reduced-motion`: the voyage is skipped and ambient loops stop.
