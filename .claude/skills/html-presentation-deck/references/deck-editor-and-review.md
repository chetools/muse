# HTML Presentation Deck — Edit Mode, Review Protocol & Gotchas

## 1. Pre-Build Plain-Text Script & Multi-Persona Review

### Step A — Pre-Build Plain-Text Script & Continuity Pass
Strip every slide to raw plain text and read Slides 1..N in order as a spoken talk:
1. Confirm terminology matches Slide 1's framing (no legacy labels) and earlier slides do not spoil a later punchline.
2. Give every claim one authoritative home; cut subtitles that restate body copy and bottom bars that repeat cards above.
3. Read aloud mentally; cut slash constructions (`high-payback/effort`), robotic symmetry, and audience-unknown insider details.

### Step B — Multi-Persona Iterative Critique (3–4 Blind Subagents)
Match personas to the target audience (e.g., senior undergraduate student, non-CS domain professor, skeptical AI-voice detector, visual balance reviewer):
1. **Ruthless subtraction:** Target ~60–110 words per content slide; cut throat-clearing slides and bloated subtitles.
2. **Projector critique (`1280x720`):** Flag body `<16px`, labels `<14px`, badge collisions, empty card bottoms, uneven flex stat bars (use `display: grid; grid-template-columns: repeat(N, 1fr);`), and repetitive layouts.
3. **Jargon & credibility audit:** Gloss outside-field jargon plainly, catch claim-vs-scope contradictions, and strip AI visual/prose giveaways.

Apply all valid cuts in a single clean rewrite pass, then re-verify word counts and balance.

## 2. Optional Built-In WYSIWYG Edit Mode (`deck-editor.js`)

Embed or link zero-dependency **`deck-editor.js`** (staged in Drive `Agent-Bridge-Payloads/deck-editor-test/deck-editor.js`):
- Injects an `Edit` button in `#hud` (`E` or `?edit=1`) with capture-phase key isolation so typing `O`, `R`, `F`, or `Space` never triggers viewer shortcuts.
- Provides inline text editing, floating format bar, draggable block palette, slide add/reorder/duplicate/delete, live `720px` overflow detection, `:root` theme controls, and zero-residue `Ctrl+S` / Export clean HTML saving (stripping editor UI and `contenteditable`).

## 3. Common Gotchas

- **Using `zoom` in Scroll View:** Triggers iOS WebKit text explosion; always use `transform: scale()` + negative margins.
- **Putting `flex: 1` on short card grids:** Leaves ugly empty bottom cavities; let cards hug content and center vertically in `.slide-body`.
- **Using `display: flex; gap` on unequal stat bars:** Use equal-track CSS grids (`grid-template-columns: repeat(N, 1fr)`).
- **Relying only on `requestFullscreen()`:** Does nothing on iPhone; always pair with `body.presenter-mode` + PWA meta tags.
- **Missing `min-height: 0` on flex children:** Causes tall images/scroll frames to overflow `720px`.
- **Unfiltered swipe handlers:** Exclude `#hud`, `a`, `button`, and `[data-inner-scroll]`.
