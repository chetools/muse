# Browser & UX Audit Loop - Viewport Matrix, Chaos & Device Smoke

## 1. Mandatory Viewport & Geometry Matrix

Test every interactive web app (Best Take, BestTake Record, Rust-WASM PFD pages) across these 5 viewport states:

| Profile | Resolution | DPR | Specific Traps Checked |
| --- | --- | --- | --- |
| Desktop | `1440x900` | `1` | PFD fit-to-screen matrix, side-by-side layout balance |
| iPad Landscape | `1024x768` | `2` | Toolbar crowding, split-view/PFD label spacing |
| iPad Portrait | `768x1024` | `2` | Vertical stacking, touch target spacing |
| Phone (Expanded) | `390x844` | `3` | Safe-area insets, pinch-zoom not blocked by broad `touch-action: none` |
| Phone (Chrome-Reduced) | `390x664` | `3` | Bottom Record/Export/zoom controls not clipped by dynamic Safari/Chrome bars |

## 2. Automated DOM & Canvas Geometry Assertions

- **No Horizontal Overflow:** `document.documentElement.scrollWidth <= document.documentElement.clientWidth` in fit-to-screen mode.
- **No Unintended Overlap:** Pairwise `getBoundingClientRect()` check across PFD labels, equipment nodes, and control bars fails on `> 15%` overlap or effective CSS font size `< 10px`.
- **Hit-Target Integrity:** Call `document.elementFromPoint(cx, cy)` on every primary button to confirm no sticky bar or overlay intercepts taps, and verify tap targets are `>= 44x44px`.
- **Mobile Shell Lint:** Reject raw `100vh` on app shells (require `100dvh` with `100svh` fallback) and verify `viewport-fit=cover` + `env(safe-area-inset-bottom)` on fixed bottom bars.
- **Canvas Sanity:** Assert `canvas.width === Math.round(rect.width * devicePixelRatio)` and non-zero pixel variance (catching blank or blurry canvases).
- **Visual Sign-Off:** Capture full-viewport PNGs at all 5 profiles and inspect them visually before marking layout `PASS`.

## 3. Mid-Session Chaos Scenarios

1. **Permission Denial Recovery:** Deny camera/mic permission on first prompt, re-enable it, and confirm clean recovery without page reload deadlock.
2. **Offline/Online Mid-Upload:** Toggle network offline during upload/critique submission, then restore; confirm retryable UI state and zero lost video/draft data.
3. **Hard Reload / Tab Backgrounding:** Reload mid-session (or trigger visibility change); confirm IndexedDB/OPFS drafts and `BT1.` state recover intact.
4. **Mobile Keyboard Compression:** Shrink viewport height by 40% to simulate an open virtual keyboard and verify active inputs/submit buttons stay reachable.

## 4. Real-Device Smoke Checklist (`NEEDS_REAL_DEVICE_SMOKE`)

Required on physical **iOS Safari** and **Android Chrome** whenever WebRTC, QR pairing, dual-camera capture, audio capture, or Cut & Export muxing changes:

- Tap Record / Join directly -> camera and mic activate on first tap without silent gesture-token drop.
- Dual-camera pairing (laptop + phone via QR) sustains both streams for 60 seconds without thermal/memory drop.
- Background the phone tab for 10 seconds and return -> app surfaces clear track-recovery UI instead of freezing.
- Export a cut clip -> playable video/audio with synced audio and intact I-frame seams on both iOS and desktop.
