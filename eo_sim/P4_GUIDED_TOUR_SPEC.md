# P4 Guided Tour Specification

Base commit: a1aaa5a0b4b7ae4f644a71b65203f4a71c7264c3
Scope: design specification only. No change to eo_physics, eo_core, eo_core.wasm, or methanol-synthesis-plant.
Inputs: eo_sim/objectives.yaml, P3 Mode A digest at /tmp/meo_p3_modea_20261225_r2/digest.json (72 flagged blocks, 7 keyframes), working-memory rubric (K equals 4, dwell formula, layer-scoped conflict resolution).

## 1. Root causes from Track 1

### 1a. Stacked bands bury the process flow diagram
- eo_sim/web/index.html at base carries, in document order before the diagram panel: topbar header (line 14), mode-switch nav (line 19), P17 tab nav (line 41), legend and instruction prose, and a continuation-flag legend (line 131), before section.pfd-panel (line 104 in panel order, visually below stacked prose).
- P3 keyframe s1_baseline and 66 DENSE_PROSE_RUN flags confirm the effect: about 85 percent of the diagram sits below the fold at first paint.
- Root cause: header, navigation, legend, and prose compete as separate full-width bands. No single 1-bar header budget exists, and no fold budget protects the diagram.

### 1b. Model and Calibration drawer expands above the tabs
- eo_sim/web/js/calibration_drawer.js injects a toggle, a badge, and a drawer element into the page flow, with no tab-scope state and no close-on-tab-change rule.
- Root cause: drawer state is global and persistent. Opening the drawer on one tab leaves the drawer expanded on the Simulator tab, and placement in normal flow pushes tab content down instead of overlaying on demand.

### 1c. Popover and overlay defects in ux_crawl
- eo_sim/ux_crawl.py already contains orphan-overlay, cross-pane overlay, and glossary popover lifecycle oracles (lines 360 to 554, 792 to 945, 1141 to 1661), yet three defect classes remain live on the staging page:
  1. T-401 glossary popover clips the top navigation because popover placement lacks viewport clamping near the top edge.
  2. Coach spotlight and glossary popover overlap across panes because home-pane assignment falls back to majority overlap instead of anchor containment.
  3. A closed popover can remain visible as an orphan overlay because close paths cover mouseout and outside click, but not tab change or tour step change.

## 2. Track 2: Open layout and Persona Route Picker

- Landing state: open layout, no modal, no collapsed diagram.
- Region budget: at most 2 primary regions on first paint. Region 1 is the 1-bar header. Region 2 is the diagram panel with an inspector strip.
- Fold budget at 1280 by 720: at least 65 percent of the diagram height sits above the fold. Header height cap is 56 px. Legend, instructions, and prose move into the on-demand drawer or into tour cards.
- Drawer rule: one on-demand drawer, closed by default, opened from the header bar, closed on tab change, closed on tour start, and never persisted across tabs.
- Route Picker: a single control in the header bar lists 6 routes from eo_sim/objectives.yaml: grade-12, hs-teacher, cheme-yr2, cheme-yr4, cheme-prof, skeptical-cheme-prof. Selection sets disclosure layer, word cap, and tour track. Default route is grade-12.
- Route table (from objectives.yaml): grade-12 surface 55 words and 4 novel chunks; hs-teacher surface 55 words and 4 novel chunks; cheme-yr2 intermediate 75 words and 4 novel chunks; cheme-yr4 intermediate 85 words and 4 novel chunks; cheme-prof deep_math 100 words and 4 novel chunks; skeptical-cheme-prof deep_math 100 words and 4 novel chunks.
- Diagram integrity: the ISO 10628-2 process flow diagram stays intact as one SVG. No splitting, no re-drawing, no symbol substitution in P5. Pan and zoom behaviour stays unchanged.

## 3. Track 3: Tour engine and Mode B contract

New file in P5: eo_sim/web/eo_tour.js. Plain script, no build step, no new dependency.

### Beat schema
- id: stable string, unique per route.
- route: one of the 6 route ids in objectives.yaml.
- layer: surface, intermediate, or deep_math.
- anchor: CSS selector or data-tour-anchor value for the highlighted element.
- tab: tab id to activate before the beat, or null.
- action: none, click, pin, sweep, or open_drawer, with a target selector and an optional value.
- card_text: plain text, at or under the route word cap, at or under 4 novel chunks.
- words: integer word count of card_text, computed at build time.
- novel_chunks: integer count of terms above the route tier in objectives.yaml.
- required_dwell_sec: number, computed by the dwell formula in section 3.1.
- checkpoint: optional checkpoint id from objectives.yaml.

### Controls
- Play, Pause, Step Forward, Step Back, Speed with 0.75x, 1.0x, 1.25x, and 1.5x, and Jump as a beat list.
- Keyboard: space toggles Play and Pause when the tour card holds focus. Escape stops playback and closes popovers.
- Reduced motion: playback defaults to Pause when prefers-reduced-motion is set.

### 3.1 Dwell formula and required dwell table
Formula, from the working-memory rubric:
required_dwell_sec equals words divided by (reading_speed_wpm divided by 60), plus novel_chunks multiplied by chunk_processing_sec, plus interaction_orient_sec when a beat changes tab or visual state.
Acceptance rule: actual_dwell_sec must be at least 0.85 times required_dwell_sec for every beat, measured per beat in Mode B capture. Speed settings scale actual dwell, and the 0.85 rule is checked at 1.5x as the worst case; beat required dwell at 1.5x is therefore recorded as required_dwell_sec divided by 1.5 in the capture log, with the unscaled value retained in the beat record.

Worst-case table, computed at the route word cap, 4 novel chunks, and one orientation event per beat:
- grade-12: reading 110 wpm, chunk 3.5 s, orient 2.0 s, required 46.0 s, minimum actual 39.1 s.
- hs-teacher: reading 140 wpm, chunk 3.0 s, orient 1.5 s, required 37.1 s, minimum actual 31.5 s.
- cheme-yr2: reading 160 wpm, chunk 2.5 s, orient 1.5 s, required 39.6 s, minimum actual 33.7 s.
- cheme-yr4: reading 180 wpm, chunk 2.0 s, orient 1.0 s, required 37.3 s, minimum actual 31.7 s.
- cheme-prof: reading 200 wpm, chunk 1.5 s, orient 1.0 s, required 37.0 s, minimum actual 31.4 s.
- skeptical-cheme-prof: reading 190 wpm, chunk 1.5 s, orient 1.0 s, required 38.6 s, minimum actual 32.8 s.
Typical beats run at half the word cap, so typical required dwell is roughly half the table value plus chunk and orientation terms.

### Mode B hooks for cognitive_capture.py
- window.__EO_TOUR__ exposes: start(route), pause(), resume(), step(n), jump(beat_id), setSpeed(x), currentBeat(), beats(route), and state with fields playing, route, beat_id, beat_index, actual_dwell_sec, required_dwell_sec.
- Every beat card carries data-tour-beat with the beat id, data-tour-route, and data-tour-layer.
- Beat change emits a CustomEvent named eo-tour-beat with detail fields beat_id, route, actual_dwell_sec, and required_dwell_sec.
- Capture rule: cognitive_capture.py in Mode B reads window.__EO_TOUR__.state after each event, records actual and required dwell, and flags PACING_TOO_FAST when actual is below 0.85 times required.

## 4. Track 4: Layer-scoped copy and anti-whiplash map

Anti-whiplash invariant: a surface fix never deletes deep_math rigor. Rigor moves into progressive disclosure or into the deep_math tour track.

### Text findings from P3 (6)
- T1 DENSE_PROSE_RUN, 66 of 72 flagged blocks: fix at surface by shortening visible prose and moving dense text behind disclosure. Layer: surface.
- T2 OVERLOAD_CHUNKS, 19 flagged blocks: fix at surface and intermediate by capping novel chunks at 4 per beat and glossing a term at first use. Layer: surface, intermediate.
- T3 Calibration help paragraph, 97 words in one run: split into a 2-line surface summary and a deep_math parameter table. Layer: surface, deep_math.
- T4 Pin-and-swap explanation, 249 words in one run: surface card states the exchange in 2 sentences; intermediate card adds a worked pin of product purity at 0.9995; deep_math card adds structural admissibility. Layer: surface, intermediate, deep_math.
- T5 Fidelity statement appears in at least 3 places with drift: state once only. Canonical text: T-401 is input-output level (specified reflux and boilup ratios; drum and reboiler splits share one composition), and T-402 is a 60-stage NRTL MESH column with feed stage 40 and Murphree vapor efficiency E_MV equals 0.7931. Layer: deep_math, with a 1-line surface pointer.
- T6 Adjoint elasticity stays abstract with no numeric anchor: add one numeric anchor in deep_math, namely a ranked candidate list with elasticity values from the base case, and a 1-sentence intermediate summary. Layer: intermediate, deep_math.

### Layer 2 (intermediate) copy rules
- Fixed inputs: blue value plus pin marker. Calculated outputs: dark value, no pin marker.
- Pin-and-swap: pinning a target releases exactly one admissible input. Degrees of freedom stay at zero.
- Cause and effect: a pinned purity target of 0.9995 on stream 43 raises reflux and reboiler duty on T-402 and lowers methanol loss in bottoms.
- Ranking rule: candidate ranking uses adjoint elasticity magnitude, largest first, after structural admissibility screening.
- Style constraints for Layer 2: 0 personal pronouns, 0 em-dashes, short declarative sentences, every symbol defined at first use with SI units where applicable.

### Visual findings from P3 (3)
- V1 Stacked bands bury the diagram: fix in section 2 fold budget. Layer: surface.
- V2 Drawer expands above tabs and persists on Simulator: fix by on-demand overlay drawer with close-on-tab-change. Layer: surface, intermediate.
- V3 T-401 popover clips top navigation and cross-pane overlay overlap: fix by viewport clamping in section 5. Layer: surface.

Copy hygiene for all layers: 0 em-dashes, 0 supplier names, 0 personal pronouns in Layer 2, symbols defined at first use.

## 5. Track 5: Pre-mortem, 6 to 12 month horizon, and P5 plan

### Pre-mortem failures and guards
- F1 Auto-play advances during a WASM worker solve, then a cancel plus a role equals alert rollback fires mid-beat and the tour card describes a state that no longer exists. Guard: tour playback pauses on solver busy, pauses on any role equals alert event, and resumes only after state settles; a beat action that rolls back ends the beat with a rollback card.
- F2 Popover escapes the viewport on T-401 near the top edge or on narrow viewports. Guard: clamp popover position to the viewport with an 8 px margin on all sides, flip placement below the anchor when top space is under 120 px, and add a ux_crawl assertion for popover rect inside viewport on 5 viewports.
- F3 Diagram collisions or crossings appear after layout change. Guard: pfd_oracle.py must report 0 collisions and 0 crossings on 5 viewports before publish; any non-zero count blocks P5.
- F4 Drawer persistence regresses through a new tab. Guard: a ux_crawl case opens the drawer, switches each tab, and asserts drawer closed on every tab.
- F5 Dwell pacing passes at 1.0x and fails at 1.5x. Guard: Mode B capture runs the full tour at 1.5x and checks the 0.85 rule per beat.
- F6 Route Picker changes layer but not word cap. Guard: a beat audit script checks card_text word count and novel chunk count against objectives.yaml for the active route.

### P5 file-by-file build and gate plan
- eo_sim/web/eo_tour.js: new. Beat data per route, engine, controls, Mode B hooks in section 3.
- eo_sim/web/index.html: edit. Collapse header bands into the 1-bar header, add Route Picker, add tour card mount, keep the diagram SVG unchanged.
- eo_sim/web/css/app.css: edit. Header cap, fold budget, drawer overlay, popover clamping classes.
- eo_sim/web/css/tutorial.css: edit. Tour card, controls, speed menu, jump list.
- eo_sim/web/js/calibration_drawer.js: edit. Overlay placement, close on tab change, close on tour start.
- eo_sim/web/glossary_popovers.js: edit. Viewport clamping and flip placement, close on tab change and on tour step change.
- eo_sim/ux_crawl.py: edit. Add popover-in-viewport, drawer-closed-after-tab-switch, and tour dwell cases.
- eo_sim/tools/pfd_oracle.py: no logic change. Run as a gate only.
- eo_sim/objectives.yaml: no change in P5. Already added by P4.
- Gates, in order: YAML parse of objectives.yaml; beat audit against objectives.yaml; node syntax check on eo_tour.js; pfd_oracle 0 collisions and 0 crossings on 5 viewports; ux_crawl with 0 major findings; Mode B dwell check at 1.5x with actual at least 0.85 times required on every beat; served-bytes verification after publish.
- Stop rule: a failed gate stops P5 at that gate. No publish with a failed gate.

## 6. Decisions locked by P4
- D1 One 1-bar header, at most 2 primary regions, at least 65 percent of the diagram above the fold at 1280 by 720.
- D2 Route Picker drives layer, word cap, chunk cap, and tour track from objectives.yaml as the single source.
- D3 Tour engine is a separate eo_tour.js file with the window.__EO_TOUR__ Mode B contract in section 3.
- D4 T-401 versus T-402 fidelity text appears once, in deep_math, in the canonical form in T5.
- D5 P5 publish requires every gate in section 5 to pass, including the 1.5x dwell check.
