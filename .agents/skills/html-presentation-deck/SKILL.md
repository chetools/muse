---
name: html-presentation-deck
description: Build or convert responsive 1280x720 HTML/CSS/JS slide decks for desktop, iPad, iPhone, and HDMI projectors with human-touch seminar styling, multi-view navigation, and optional Edit Mode.
---
# HTML Presentation Deck

Build or convert slide decks into self-contained HTML/CSS/JS presentations that render identically across desktop, iPad, iPhone (portrait and landscape), and HDMI classroom projectors, with human-authored seminar aesthetics, subtle automatic slide numbering, unified keyboard/touch navigation, and optional in-browser WYSIWYG editing.

## Reference Files (Load Only When Needed via `get_skill_resources`)

- `references/viewer-css-js.md`: Canonical CSS/JS snippets for Slide View, Full Presenter Mode (iOS PWA metadata + safe-area `#hud`), Scroll View, Overview Grid, touch-swipe navigation, subtle CSS slide numbering, and verification checklist.
- `references/deck-editor-and-review.md`: Built-in WYSIWYG `deck-editor.js` integration, Pre-Build Plain-Text Script Pass, Multi-Persona Critique protocol, and layout anti-patterns/gotchas.

## Non-Negotiable Core Invariants

1. **Fixed `1280x720` Geometric Scaling (Never Reflow, Never CSS `zoom`):** Lay out every slide on a fixed `1280x720` (16:9) canvas with `box-sizing: border-box`, `overflow: hidden` on `.deck-slide`, `-webkit-text-size-adjust: 100%`, and `transform: scale(...)` computed from `window.visualViewport`. Never use CSS `zoom` (triggers iOS WebKit text explosion).
2. **Viewing Modes:** Default to **Scroll View** (`body.scroll-mode`), with toggles for Slide View, Overview Grid (`O`), Full/Presenter Mode (`F`, black `#000` `#stage` + auto-hiding `#hud`), and optional Edit Mode (`E`).
3. **Projector Readability & Spacing:** Keep body/table text `>=16px` (`16.5-18px` ideal), labels/code `>=14px`, generous padding (`40-44px 76px` light; `68-72px 88px` dark), `min-height: 0` on flex children holding media/scroll frames, and never put `flex: 1` on short card grids (prevents empty card cavities). Never include speaker notes. Never run headless Chromium screenshots in sandbox—provide the HTML directly.
4. **Human-Touch Seminar Design:** Vary layouts across slides (Large Figure + Quiet Editorial Notes, Academic Hairline Table, Editorial Two-Column Split, Plain Numbered List, Raw Artifact + Explanation, Minimal Framed Schematic). Avoid SaaS card-and-pill overload, mechanical symmetry, TED-talk triads, coaching clichés, em-dash splices, gerund headings (prefer direct active/imperative verbs; break balanced colon titles right after `:`), and audience-unknown insider details.
5. **Pre-Build Plain-Text Pass & Multi-Persona Review:** Always run a plain-text continuity/subtraction pass before finalizing HTML (~60–110 words/content slide), and for consequential decks run a blind 3–4 persona critique (load `references/deck-editor-and-review.md`).
