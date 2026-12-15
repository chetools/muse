# HTML Presentation Deck — Viewer CSS, JS, Navigation & Verification

## 1. Viewport, iOS WebKit & PWA Fullscreen Setup

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="mobile-web-app-capable" content="yes">
<link rel="manifest" href="manifest.json">
```

```css
html, body {
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
  overscroll-behavior: none;
}
#hud {
  right: calc(16px + env(safe-area-inset-right));
  bottom: calc(12px + env(safe-area-inset-bottom));
}
```

- Minimal `manifest.json`: `{"display":"fullscreen","background_color":"#000000","theme_color":"#000000"}`.
- Re-run `fitDeck()` on `window.resize`, `window.visualViewport.resize`, and `orientationchange` (plus `setTimeout(fitDeck, 150)` for iOS settle delay).

## 2. Mode Scaling Formulas

- **Slide View / Full Presenter Mode:** `#stage` is `100vw x 100dvh`, `#000000` background; `#deck` (`1280x720`, `flex: none`, `transform-origin: center center`) scales by `Math.min(vw / 1280, vh / 720)`. `Full` toggles native fullscreen when supported AND always toggles `body.presenter-mode` (auto-hides `#hud` after 2.5s inactivity; reveals on tap/move/key).
- **Scroll View (`body.scroll-mode`):** Stack slides vertically, scale each `.deck-slide` via `transform: scale(var(--scroll-scale, 1))` with matching negative margins:
  - Portrait (`vh > vw`): `Math.min(1, (vw - 20) / 1280)`
  - Landscape (`vw >= vh`): `Math.min(1, (vw - 24) / 1280, (vh - 24) / 720)`
  - Track `current` via `IntersectionObserver`; scroll `slides[current]` to `block: "center"` on entry.
- **Overview Grid (`body.overview-mode`):** Portrait phones (`vw < 600 && vh > vw`): 2 cols, `16px` pad, `12px` gap; landscape phones (`vw < 960 && vw >= vh`): 3 cols, `16px` pad, `14px` gap; tablets/desktop: `Math.max(3, Math.floor((vw - 56) / 340))` cols, `28px` pad, `20px` gap. Scale thumbnails with `transform-origin: top left` and matching negative margins.

## 3. Unified Keyboard & Touch-Swipe Navigation

- **Swipe detector:** Passive `touchstart`/`touchend`, single-finger, `>= 45px` horizontal, `Math.abs(dx) > Math.abs(dy) * 1.2`. Ignore touches inside `#hud`, `a`, `button`, or `[data-inner-scroll]`.
- **Slide / Full:** Swipe left / `ArrowRight` / `PageDown` / `Space` -> next; swipe right / `ArrowLeft` / `PageUp` / `Shift+Space` -> prev; `Home`/`End` -> first/last.
- **Scroll:** Native vertical scroll; horizontal swipe / `ArrowRight` / `ArrowLeft` smooth-scrolls to `current +/- 1`.
- **Overview:** Arrow keys shift by `+/- 1` or `+/- ovCols`; `Enter`/tap opens slide.
- **Shortcuts:** `O` Overview, `R` Scroll, `F` Full/Presenter, `E` Edit Mode, `Escape` exits Overview/Presenter.

## 4. Subtle Automatic CSS Slide Numbering

```css
#deck { counter-reset: slide-num; }
.deck-slide { counter-increment: slide-num; }
.deck-slide:not([data-id="cover"])::after {
  content: counter(slide-num);
  position: absolute;
  right: 28px;
  bottom: 16px;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: rgba(85, 85, 85, 0.55);
  pointer-events: none;
  z-index: 5;
}
.deck-slide[data-id="closing"]::after {
  color: rgba(255, 255, 255, 0.38);
}
```

## 5. Verification Checklist

Verify at desktop (`1440x900`), iPhone portrait (`390x844`, `375x667`), and iPhone landscape (`844x390`):
- Zero text inflation, overlapping columns, stretched empty card voids, `720px` overflow, or horizontal scrollbars.
- Subtle CSS slide numbers render cleanly on Slides 2..N without overlapping footers or `#hud`.
- Slide counter stays synced across all modes; `Full` auto-hides `#hud`; `manifest.json` + Apple meta tags present.
