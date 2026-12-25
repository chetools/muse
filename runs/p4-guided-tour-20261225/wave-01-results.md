# P4 Wave 1 Results

Base commit: a1aaa5a0b4b7ae4f644a71b65203f4a71c7264c3
Note on base: origin main tip at capture time was 37ad4ed5, one docs commit ahead of a1aaa5a0. P4 used a1aaa5a0 as the authorised base, so the branch diff contains only the 3 scoped files.
Inputs checked on nvidia4060: whoami chetools, hostname nvidia4060, origin main fetched, digest.json present (72 flagged blocks, 7 keyframes), objectives.yaml present (143 lines, 6 routes), working-memory rubric present.

## Track 1: DOM and Popover Triage
- Finding A: index.html stacks topbar, mode-switch, P17 tabs, legend, and prose bands before the diagram panel. Effect: about 85 percent of the diagram below the fold. Evidence: index.html lines 14, 19, 41, 104, 131 at base; P3 keyframe s1_baseline.
- Finding B: calibration_drawer.js injects a persistent in-flow drawer with global state and no close-on-tab-change rule. Effect: drawer expands above tabs and persists on Simulator.
- Finding C1: T-401 popover clips top navigation. Cause: no viewport clamping for popovers near the top edge.
- Finding C2: coach spotlight and glossary popover overlap across panes. Cause: home-pane fallback uses majority overlap instead of anchor containment. Evidence: ux_crawl.py cross-pane oracle, lines 792 to 945 at base.
- Finding C3: closed popover can persist as an orphan overlay after tab or tour step change. Cause: close paths cover mouseout and outside click only. Evidence: ux_crawl.py orphan oracle, lines 360 to 554 at base.

## Track 2: Unprimed Layout and Route Picker
- Layout: 1-bar header capped at 56 px, at most 2 primary regions, at least 65 percent of the diagram above the fold at 1280 by 720, on-demand drawer closed by default.
- Route Picker: 6 routes from objectives.yaml (grade-12, hs-teacher, cheme-yr2, cheme-yr4, cheme-prof, skeptical-cheme-prof), each with layer, word cap (55, 55, 75, 85, 100, 100), and a 4 novel chunk cap.
- Diagram: ISO 10628-2 SVG intact, no split, no re-draw, pan and zoom unchanged.

## Track 3: Tour Engine and Mode B Contract
- Beat schema fields: id, route, layer, anchor, tab, action, card_text, words, novel_chunks, required_dwell_sec, checkpoint.
- Controls: Play, Pause, Step Forward, Step Back, Speed 0.75x to 1.5x, Jump list, Escape stop.
- Mode B hooks: window.__EO_TOUR__ with start, pause, resume, step, jump, setSpeed, currentBeat, beats, state; data-tour-beat, data-tour-route, data-tour-layer on every card; eo-tour-beat CustomEvent with dwell fields.
- Dwell: formula and worst-case table in the specification, section 3.1. Acceptance: actual at least 0.85 times required per beat, checked at 1.5x.

## Track 4: Layer-Scoped Copy and Anti-Whiplash
- Text findings T1 to T6 mapped to surface, intermediate, and deep_math in the specification, section 4. Highlights: 66 DENSE_PROSE_RUN flags, 19 OVERLOAD_CHUNKS flags, 249-word pin-and-swap run, fidelity text stated once for T-401 input-output versus T-402 60-stage NRTL MESH, and one numeric adjoint anchor.
- Visual findings V1 to V3 mapped in the specification, section 4.
- Hygiene verified for P4 files: 0 em-dashes, 0 supplier names, Layer 2 rules include 0 personal pronouns.

## Track 5: Pre-Mortem and P5 Plan
- Pre-mortem F1 to F6 in the specification, section 5: WASM worker cancel plus role equals alert rollback during auto-play, popover clamping, pfd_oracle 0 collisions and 0 crossings on 5 viewports, drawer persistence, 1.5x dwell failure, route cap mismatch.
- P5 plan: 8 files listed file by file in the specification, section 5, with 7 gates in order and a stop rule on any failed gate.

## Wave 2 outcome
- Files added: eo_sim/objectives.yaml, eo_sim/P4_GUIDED_TOUR_SPEC.md, runs/p4-guided-tour-20261225/wave-01-results.md.
- No other files in the branch diff.
