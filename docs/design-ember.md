# Ember: the look of Chronicle

The player asked for the whole app to change from "Paper" to a dark world of big rounded tiles with an orange
accent, after a reference screenshot of a phone dashboard: a charcoal page, dark tiles, light grey tiles, one
orange tile, and a pill at the top that opens the assistant. This file is that direction, made ours. It replaces
the "Visual system (Paper)" section of CLAUDE.md. Tokens live in `src/theme/tokens.css`.

**Subject.** One person's real life, run as a game, with Claude as the assistant he talks to all day.
**Audience.** The player, on his phone first (390x844) and his laptop second (1280x800).
**The home screen's one job.** Show where today stands at a glance, and let him talk.

## Colour

One dark world, by choice. There is no light theme.

| token | hex | role |
| --- | --- | --- |
| `coal` | #222326 | the page |
| `slate` | #2f3136 | a dark tile |
| `slate-2` | #3c3f45 | raised things on dark: pills, inputs, the nav bar, tracks of controls |
| `line` | #4b4e55 | hairlines between rows, empty bar tracks, dashed empties |
| `chalk` | #f3f1ec | text on dark |
| `ash` | #a2a5ad | secondary text on dark; `ash-2` #b0b3ba is secondary text on `slate-2` |
| `bone` | #e3e0d9 | a light tile; `bone-ink` #1f2023 is its text, `bone-mute` #5c5e65 its secondary text |
| `ember` | #ff8a1f | the accent; `ember-ink` #241404 is its text; `ember-deep` #e96c0c for pressed |
| `good` / `bad` | #5fd38a / #ff7066 | meaning only: a delta up, a miss, a warning, an error |
| `body` `skin` `mind` `work` `dopa` | #ff7a93 #4fd1c5 #a996ff #62a8ff #b8e04f | the five pillars |

Rules:

- Ember is spent in one place per screen: one ember tile (the thing that matters now) and at most one ember
  button. On an ember tile the button is dark (`bg-ember-ink text-ember`). Never white text on ember.
- At most two bone tiles in one viewport. Bone is for what is read or glanced at: the letter, the level, a figure.
- A pillar colour always sits next to the pillar's name (a dot, a bar fill, a ring). It is never the only signal,
  and it is never used for anything that is not that pillar.
- `good` and `bad` always come with a sign or a word ("+2", "-1", "missed"). Not decoration.
- Text contrast is at least 4.5:1. On `slate-2` (pills, inputs, menus, chips) secondary text is `ash-2` (5.0:1), not `ash`
  (4.3:1), and `bad` text does not sit on `slate-2` at all (3.9:1): put an error on coal or slate (4.8:1 and up).

The old names (`paper`, `paper-2`, `faint`, `mid`, `ink`, `red`, `walnut`, `bar-*`, `font-pixel`) still work: they
point at the new palette, so every screen is already in the new world. `ink` is now light, so `bg-ink text-paper`
reads as a light pill with dark text. New code uses the new names; move a screen off the old ones when you touch it.

## Type

- `font-display` (Bricolage Grotesque, variable weight 200-800 and width 75-100): tile titles and figures.
- `font-ui` (Onest, variable): everything else in the interface. The body default.
- `font-serif` (Newsreader): only the morning letter (`.letter`) and long free-text inputs.
- Scale, in px: 12 meta, 13 secondary, 15 body, 17 tile title (display, 600), 22 lead line (display, 600),
  34 figure, 56 hero figure. Figures use the `.figure` class (display face, width 85%, tight, tabular).
  A unit follows its figure in 13px secondary text ("7.5 h").
- Sentence case everywhere. No all-caps labels, no small label sitting above a heading for decoration, no
  monospace for data.
- Running text stays under about 65 characters a line.

## Shape

- Tiles: `rounded-tile` (28px), filled, no border, no shadow. Classes `tile`, `tile-bone`, `tile-ember` carry the
  fill and the text colour. Padding 16px on phone, 20px on desktop. Gap between tiles 12px.
- Inside a tile: `rounded-inner` (16px) for nested blocks and fields, `rounded-chip` (10px) for small tags,
  fully round for pills, buttons and bars. A hairline (`line`, or 12% bone-ink on bone) only between rows.
- Tiles come in sizes, because they are not equal: 1x1 for one fact, 2x1 for a strip, 2x2 for the thing with detail.
  Do not make every block the same card.
- Hit targets are at least 44px. Focus is a 2px ember outline.

## The home screen

Phone, top to bottom:

```
[ (orb) Ask Claude                    ] (J) (...)     the talk pill, the player's initial, more
[ Now: what is on, what is next ] [ Level, big ]      slate 1x1, bone 1x1
[ Today: the week strip and today's routines     ]    ember 2x1, the one ember tile
[ Pillars: five bars ] [ Numbers: sleep, weight ]     bone or slate
[ Promises and quests ] [ What Claude knows      ]    slate
```

Tapping the pill, or talking, brings up the conversation over the tiles: the orb on a stage at the top, the talk
under it, the composer pinned at the bottom. On desktop the tiles sit on the left and the conversation is a
standing column on the right, the way a chat sits beside a document.

Every tile opens the screen that owns its detail. A tile shows real data or an invitation ("Tell Claude how you
slept"), never a blank.

## The orb

The one memorable thing. A round ember body that is always somewhere on screen: 28px in the talk pill, 120 to
160px on the stage. It pops up (scale 0.6 to 1 with a soft overshoot) when the microphone opens or an answer starts.

- idle: slow breathing, about 4s.
- armed (waiting for "Hey Claude"): a thin dashed ring turning slowly.
- listening: rings rippling outward.
- thinking: a bright arc orbiting the body.
- speaking: the body pulsing.

It may use a radial gradient and a glow; nothing else in the app does. With reduced motion each state is a still
with a different ring.

## Motion

- Motion answers an action: a press (scale 0.98, 120ms), a sheet opening (220ms, `ease-out-soft`), a figure
  counting to its new value when Claude files something (about 400ms), the tile that changed ringing ember once.
- One load sequence on the home screen: tiles settle with a 40ms stagger, once. They start visible; nothing
  rests at opacity 0.
- No hover effects on every card, no entrance animation on every section.
- `prefers-reduced-motion` turns all of it off (the base layer already does).

## The conversation

It should feel like talking to Claude in a chat.

- The player's lines sit on the right in a bone bubble. Claude's replies are plain text on the page, full width,
  15px with 1.55 line height, with simple markdown rendered (bold, lists, short headings).
- Under a reply, what was kept: small chips naming the shelf and the thing ("Today's log", "Sleep 7.5 h").
- Changes waiting for a yes: a slate tile with numbered rows, "Apply all" and "Drop".
- The composer never locks. While an answer is being written it shows Stop, and typing or talking cuts in.
- The assistant is called Claude in the interface.

## Navigation

- Phone: a floating bar, inset 12px, `slate-2`, fully round, six items; the active one is a chalk pill with dark
  icon and label, the others are ash icons. `Page` pads for it.
- Desktop: a left rail of round icon buttons with labels.
- Other screens get a compact top row (back where it applies, the title in display 22, the meta in ash) instead of
  a band. `useShellBar(title, meta)` keeps working.

## Components (old to new)

| old | new |
| --- | --- |
| `SectionHeader` + `Section` | a tile with a 17px display title, a muted note on the right, content under it |
| `Button` walnut | ember pill, 44px high; `outline` becomes a `slate-2` pill; `text` stays text, chalk underlined |
| `Bar` / `StatRow` | round bars, 6px for pillars and 4px for sub-stats; pillar fill is the pillar colour |
| `Chip` | pill, `slate-2`; selected is chalk with dark text |
| inputs | `slate-2`, `rounded-inner`, no border, 44px high; placeholder in ash |
| ink top band, ink bottom nav | see Navigation |
| pixel icons | line icons, 24px grid, 1.75px stroke, round caps and joins |
| `PixelSprite` | kept only where the art is the content (map regions, the campfire, the sun); integer scales still |

## Words

Direct, warm, numbers over adjectives. Sentence case. No exclamation marks, no emoji. A control says what
happens ("Apply all", "Start fresh"). An empty tile invites the next thing to say or do. Errors say what went
wrong and what to do.

## Do not

Drop shadows. Borders around tiles. Gradient washes on tiles. The same card everywhere. All-caps labels. Meta
strings joined with middle dots in new UI. An arrow glyph appended to links. White text on ember. A pillar colour
on its own.
