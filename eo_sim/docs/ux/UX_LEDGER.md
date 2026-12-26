# UX Ledger: Grade 12 UX Lock (P28)

Base: chetools/muse main @ 57670bb. Branch: feat/p28-grade12-ux-lock.
WASM: eo_sim/web/eo_core.wasm sha256 ff93073a (verified at base, unchanged by P28).

| ID | Item | Status |
|---|---|---|
| UX-001 | Collapse route picker and duplicate persona switches into one readable header selector; no truncation at 1366x768 or 1440x900; unified pill/button styling | CLOSED |
| UX-002 | Every Rung 1-4 card carries one working primary launch CTA (Start Rung 1 to Start Rung 4); no "scroll to launcher cards below" copy; Layer 2 disclosures hidden on Overview cards | CLOSED |
| UX-003 | Rungs visited counter tracks real per-rung visits (fresh session reads 0 of 4, card checkmarks on visit) | CLOSED |
| UX-004 | Story 1 launch pans/zooms the PFD so the R-403 bounding box is centered and visible, sections A and C dimmed to opacity 0.25, and the right inspector shows a 3-metric Grade 12 R-403 summary card (never Stream 43) | CLOSED |
| UX-005 | Grade 12 subtraction: when the persona is grade-12, hide the 114 pins / 662 equations counter, the Progressive view Step 1-4 bar, Rung 4, Sandbox, Hover Hints, the Overlays row, the duplicate persona pill bar inside the simulator, slider Pinned buttons, inspector per-variable Pin buttons, Mole Fraction tabs, the summation line, and the top Symbols pin legend bar (legend moves to a corner "?" button). One quiet Full Plant (Advanced) link remains | CLOSED |
| UX-006 | PFD canvas height at least 60% of viewport at 1440x900 and at least 58% at 1366x768 on Story 1 load | CLOSED |
| UX-007 | Story 1 anti-spoiler state machine and unit match: prompt and slider both read degrees C (K); the slider auto-solves live on input; before a drag of at least 5 degrees C only a compact 2-line prompt plus slider is visible; after the drag, a live Base-vs-Now numeric delta, a 2-sentence Le Chatelier takeaway, a Next 2-minute question button, and a Back to Overview button appear | CLOSED |

Status changes to CLOSED only when eo_sim/tests/ux_kill_switches.py passes the
item at both 1440x900 and 1366x768 with zero console errors.
| UX-008 | Scroll to top on Overview to Simulator story or rung launch (window.scrollY is 0 on launch) | CLOSED |
| UX-009 | Preserve the R-403 zoomed PFD viewBox across slider drag re-solves (release only on Fit to view or story exit) | CLOSED |
| UX-010 | Temperature slider sits directly below the story prompt inside the story card; no duplicate readout strips; question-mark legend button has zero overlap with the Full Plant link | CLOSED |
