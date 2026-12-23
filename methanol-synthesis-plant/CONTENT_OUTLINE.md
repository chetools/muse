# Methanol Synthesis Content and Writing Outline

Status: Active working outline (2026-12-23) | Style authority: [WRITING_STYLE.md](./WRITING_STYLE.md) | Parent state: [STATE.md](../STATE.md)

Primary workstream: improve site writing and user interactivity so the page reads as an educational chemical engineering reference rather than a software showcase. Equivalent Python code, Rust MESH solver listings, equations, and calibration data remain complete in supporting layers.

## 1. Header and Chrome

- **Title:** `Methanol Synthesis and Purification (PFD-104)`
- **Subtitle:** State the chemical process and plant basis only, removing runtime and software-stack labels.
  - Draft target: `Combined-reforming plant producing 65,000 kg/h of refined methanol (design basis, PFD-104).`
- **Boot / runtime indicator:** Remove `Python runtime: loading (precomputed 3x3 studio ready at 0 ms)` from prominent landing chrome. Replace with a quiet status indicator or display it only inside `Plant Explorer` or on load failure.
- **Landing copy cleanup:** Remove internal UI and software-stack jargon across user-facing copy in `template.html` and `theory.md`: replace `Boundary Coach`, `exact RegimeDiagnostic contract`, `Solver-truth-only diagnostics`, `Design-Spec Pin & Release (ΔDOF = 0)`, `DOF role / DOF handle`, `Cause-and-Effect Topology`, `Matrix Array`, `3D: 0/3`, `precomputed 3x3 studio ready at 0 ms`, `Legacy 5-Input Loop Balance`, `WebAssembly`, `46-stream studio`, and `coupled Python model` with plain process language (`Operating limits`, `Target specification mode`, `Upstream/downstream links`, `5-input loop balance`).
- **First-use plant anchoring:** Do not define standard undergraduate ChemE terms, but anchor methanol-plant terms in one short clause on first use: combined reforming (`R-401` tubular steam reformer followed by `R-402` oxygen-blown autothermal reformer), overall plant $S/C$ (`0.703`) vs. local reformer $S/C$ (`~1.8`), stoichiometric number $S_N = (n_{\mathrm{H_2}} - n_{\mathrm{CO_2}})/(n_{\mathrm{CO}} + n_{\mathrm{CO_2}})$ before KPI/target use, and one consistent Grade AA purity standard across `template.html` and `theory.md` (reconciling current IMPCA Grade AA vs. O-M-232K Grade AA split). Pair every equipment tag with its physical role on first mention in each view (e.g., `Refining column T-402 reflux ratio`).

## 2. Site Architecture: Four Progressive Zoom Layers

All 7 tabs stay in place, ordered from plant overview to interactive experiments to reproducibility:

| Layer | Tab | Educational Role | Software / Implementation Visibility |
| :--- | :--- | :--- | :--- |
| 1. Map and Flow Narrative | `PFD` *(landing)* | Plant purpose, governing reactions and limits, interactive PFD-104, equipment index, and mass-flow narrative. | No runtime jargon. Hover/tap label states `Design basis vs. calculated state`. |
| 2. Interactive Experiments | `Plant Explorer` | Parameter manipulation, $N_{\mathrm{DOF}} = 8$ forward vs. design-spec modes, presets, and trade-off sweeps. | Compact control rail and stream/unit inspector. Solver internals move to a collapsible `Model basis` link. |
| 3. Quantitative Basis | `Theory & Calibration` | Loop balance equations, $N_{\mathrm{DOF}}$ derivation, equilibrium/kinetics limits, NRTL column model, and reference calibration tables. | Full mathematical disclosure and basis differences with parity numbers against offline reference runs. |
| 4. Plant Realism | `Economics` | Energy consumption, capital/production cost drivers, and purity-spec impact ($w_{\mathrm{MeOH}} \ge 99.85\text{ wt\%}$) on margin. | Cost model equations and assumptions sit beside outputs. |
| 4. Plant Realism | `Safety` | Toxicity, $\mathrm{H_2}$/pressure hazards, reforming hazards, emissions, catalyst poisons, product grades, codes, and envelope indices. | Limits appear inline next to the units governed (`R-401`, `R-402`, `R-403`, `T-401`, `T-402`). |
| 5. Reproducibility | `Code` | Full Python balance/explorer listings, Rust MESH solver listing, reference test scripts, and paired runnable notebooks. | Complete technical detail framed as reproducible calculation listings. |
| 5. Provenance | `References` | Numbered primary literature, standards, and design-basis citations. | Plain bibliography with source dates and scope notes. |

## 3. `PFD` Landing Tab Outline (Mass-Flow Order, Constraint Before Plumbing)

### Above Fig. 1 (40 to 60 words)
1. One sentence stating the core synthesis constraint: methanol formation from $\mathrm{CO}$, $\mathrm{CO_2}$, and $\mathrm{H_2}$ reduces gas moles, so equilibrium favors high pressure and low temperature while catalyst kinetics require elevated temperature.
2. One sentence stating the three-section layout (Section A: syngas generation; Section B: compression and synthesis loop; Section C: two-column purification) and the design-basis product rate (`65,000 kg/h` refined methanol).
3. One plain interaction cue: `Hover or tap any numbered stream diamond (1 to 46) to compare design-basis labels against calculated states; red-ringed diamonds mark adjustable operating inputs.`

### Fig. 1 (PFD-104) and Equipment Index
- Plain caption explaining left-to-right flow order and diamond/ring meanings.

### Below Fig. 1 (Plain Nominal Headings)
Each section opens with the governing constraint, states verified design-basis values with units and basis, and closes with real trade-offs or failure modes:

1. **Synthesis Reactions and Stoichiometric Number:** KaTeX equations for $\mathrm{CO}$ hydrogenation, $\mathrm{CO_2}$ hydrogenation, and RWGS with $\Delta H^\circ$ values in kJ/mol; $S_N = (n_{\mathrm{H_2}} - n_{\mathrm{CO_2}})/(n_{\mathrm{CO}} + n_{\mathrm{CO_2}})$ target range (`2.0` to `2.1`) and excess-$\mathrm{H_2}$ vs. carbon-oxide-excess trade-off; compact table summarizing Sections A, B, and C (replacing the current ~300-word run-on paragraph in `theory.md` line 26).
2. **Feed Desulfurisation:** Poisoning constraint (`< 0.1 ppmv` sulfur as $\mathrm{H_2S}$), hydrogenation + ZnO guard bed, chloride guard requirement.
3. **Steam Reforming (R-401):** Endothermic equilibrium, tube wall temperature/creep limit, $S/C$ vs. carbon formation and reformer size.
4. **Autothermal Reforming (R-402):** Internal combustion heat supply, burner soot prevention, $\mathrm{O_2}$/ASU capital trade-off.
5. **Heat Recovery, Condensation, and $\mathrm{CO_2}$ Addition (E-402, E-403, V-401):** Metal dusting window (`450 to 800 °C`), condensate knockout, $\mathrm{CO_2}$ trim vs. water formation and catalyst deactivation.
6. **Compression and Synthesis Loop (C-403, R-403, V-402, C-404):** Per-pass equilibrium ceiling vs. recycle ratio (`~2.9` design basis), converter heat-removal options, purge rate vs. inert accumulation vs. $\mathrm{H_2}$ loss, sintering/poisoning limits.
7. **Two-Column Purification (VLV-401, T-401, T-402):** Light-ends stripping in `T-401`, ethanol/fusel-oil draw and Grade AA purity in `T-402`, reflux ratio vs. reboiler duty and the binary $R_{\min}$ caveat.

## 4. `Plant Explorer` Interactivity and Hover/Tap Glossary Outline

### `Plant Explorer`
- Default view uses plain physical labels grouped by section (`A`, `B`, `C`): natural gas feed, $S/C$, oxygen feed, $\mathrm{CO_2}$ make-up, converter $P$ and $T$, purge fraction, and refining column `T-402` reflux ratio.
- Optional collapsible guided study strip with 3 to 4 concrete engineering prompts tied to presets/sliders (e.g., effect of purge fraction on inert buildup and $\mathrm{H_2}$ loss; effect of dropping $R_{\mathrm{T\text{-}402}}$ below $R_{\min} \approx 1.24$).
- Basis transparency link pointing directly to `Theory & Calibration` for the two differences between static PFD labels and the coupled model (`R-403` equilibrium/kinetic approach and `T-402` binary NRTL reflux).

### Inline Interactive Affordances (Term Pop-Ups + Dual-View PFD Unit Locators)
- **Curiosity-driven term pop-ups (25 to 40 terms):** Concise `35`- to `60`-word notes in `methanol-synthesis-plant/python/term_notes.py` (injected by `build_page.py`, linted by `lint_style.py`) pairing plant meaning with a short history or physical hook. Starter list: `syngas`, `fusel oil`, `metal dusting`, `stoichiometric number / module`, `combined reforming`, `autothermal reforming`, `Boudouard coking`, `sulfur/chloride guard beds`, `methane slip`, `approach to equilibrium`, `quench vs. tube-cooled vs. boiling-water converters`, `light ends`, `Grade AA methanol`, `saturator water`, `compressor surge`, `carbonyl methanation`, and `ICI low-pressure copper catalyst`. Subtle dotted underline on first occurrence per section only (`<button type="button" class="term-tip">`).
- **Dual-view PFD unit tag locators (`R-401`, `C-403`, `T-402`, etc.):** Monospace chip (`<button type="button" class="unit-tip">`) on equipment tags opening a two-pane preview card driven directly from the already-embedded inline PFD SVG (zero extra image files): top pane **Local Zoom** around the unit and its immediate streams highlighted in `#E00122`, bottom strip **Global Minimap** of the full PFD with a red locator box and section label, plus a 1-line operating role/condition and `Jump to PFD` link.
- **Shared UX guardrails:** Desktop hover, iPad/iPhone tap, keyboard focus, `Esc`/outside-tap dismissal, and viewport clamping so `0px` horizontal overflow holds across all 5 audited viewports (`1440x900` down to `390x664`).

## 5. Iterative Pass Plan and Section Status

| Pass | Scope | Status | Notes |
| :--- | :--- | :--- | :--- |
| Step 0 | Style/outline update + deterministic prose linter (`lint_style.py` wired into `verify_page.py`) | Done | `lint_style.py` wired into `verify_page.py` (0 hard errors, 25 advisory warnings baselined: 12 word equations, 1 meta-signpost, 12 internal-jargon flags). |
| Pass 1 | Header, chrome cleanup, `PFD` 40- to 60-word intro (`template.html`), term pop-up glossary + Dual-View PFD unit tag locators (`python/term_notes.py` + `build_page.py` + `template.html`) | Done | 4-stage blind-reviewed pass complete: 28 glossary notes (`94` first-per-section pop-ups) + 28 Dual-View Local+Global SVG unit locators (`83` inline + 28 index); `lint_style.py` 0 errors / 21 advisory warnings; desktop + mobile popover and 5/5 UX audit PASS (`0px` overflow). |
| Pass 2 | `PFD` Process Overview and Synthesis Reactions (`theory.md` lines 1 to 26) | Done | Adaptive 2-reviewer blind pass complete (`L-11`..`L-13`): Hess's-law-consistent 298 K gas-phase KaTeX reactions, $S_N$ rearrangement + parallel SMR/ATR causes, compact 3-section summary table wrapped in `.table-wrap`; `lint_style.py` 0 errors / 16 warnings; 5/5 UX audit PASS (`0px` overflow). |
| Pass 3 | Section A unit narratives (`theory.md`: desulfurisation, `R-401`, `R-402`, `E-402`/`E-403`/`V-401`, $\mathrm{CO_2}$ addition) | Done | Adaptive 3-reviewer blind pass complete (`L-14`..`L-15`): `0` remaining `theory.md` linter warnings (`8` total warnings left, all in `Plant Explorer` `template.html`); `ux_audit_phase1.py` 5/5 PASS. |
| Pass 4 | Sections B & C unit narratives (`theory.md`: synthesis loop, crude methanol separation, `T-401`, `T-402`, loop behaviour) | Done | Adaptive 3-reviewer blind pass complete (`L-16`..`L-17`): vapor-phase `R-403`, $\Delta T_{\mathrm{app}}$ sign, `VLV-401`->`T-401` continuity, `T-402` fusel-oil split & NRTL `145 kPa` pinch, unified Grade AA; `ux_audit_phase1.py` 5/5 PASS. |
| Pass 5 | `Plant Explorer` copy cleanup, A/B/C grouping, collapsible 3- to 4-prompt study strip, `Model basis` link (`template.html`) | Done | Adaptive 2-reviewer blind pass complete (`L-18`): `lint_style.py --strict` `0` errors / `0` warnings; collapsible 4-prompt study strip + `Model basis` jump wired; 5/5 UX audit PASS. |
| Pass 6 | Cross-tab audit (`Theory & Calibration`, `Economics`, `Safety`, `Code`, `References`) | Done | Whole-document continuity pass complete (`L-19`): aligned `term_notes.py`, unified Grade AA in `Safety -> Product grades`, updated stale tab names, removed Economics meta-diary notes, expanded bare tags; `lint_style.py --strict` `0` errors / `0` warnings; full gate + 5/5 UX audit PASS. |

## 6. Consistency, Workflow, and Anti-Rot Rules

- **Single prose copy:** Full site text lives only in Git (`template.html`, `theory.md`). The Drive Child Doc holds outline, priorities, targeted feedback, and short replacement snippets rather than a duplicate full draft.
- **Separate concerns:** `WRITING_STYLE.md` (voice rules), verified Python/reference data (numbers and units), `CONTENT_OUTLINE.md` (structure and status), and `template.html` / `theory.md` (prose).
- **Section-scoped sessions:** Work one tab or 1 to 2 sections per chat to prevent context rot; commit before rotating.
- **Deterministic linting:** Run automated checks for `WRITING_STYLE.md` bans on every rebuild.
- **Model pairing note:** Use Gemini Neon (`High` or `Extra`) for prose drafting, restructuring, and ChemE rigor checks; use Gemini Helium (or Orchestrator) for applying approved edits, builds, and verification runs.

## 7. Decisions and Reversals Log

| Date | Decision | Rejected Alternative | Reason |
| :--- | :--- | :--- | :--- |
| 2026-12-23 | Keep Git `STATE.md` as SSoT + Drive `Program State` split mirror (Part 1 Git, Part 2 Web Notes) + dedicated Child Doc for outline/writing. | Putting full outline or duplicated prose inside `STATE.md`. | Prevents `STATE.md` bloat and avoids silent overwrites between Antigravity and Gemini Web. |
| 2026-12-23 | Frame landing experience as an educational ChemE reference; move Python/Rust/WASM internals to `Code` and `Theory & Calibration`. | Showcasing WebAssembly, Python runtime loading, and studio tech on the landing screen. | Primary purpose is student and faculty education, keeping all technical depth accessible without hype. |
| 2026-12-23 | Lock `WRITING_STYLE.md` (impersonal, active-subject, proof-first, zero pronouns, zero em-dashes, strict anti-AI bans). | Generic explanatory prose or first/second-person walkthrough tone. | Matches target audience of a skeptical chemical engineering professor. |
| 2026-12-23 | Strip internal UI jargon, anchor methanol-plant terms on first use, and add 25 to 40 curiosity-driven hover/tap term pop-ups (`python/term_notes.py`). | Bloating body text with student definitions or leaving internal solver/UI labels exposed. | Keeps primary prose crisp for faculty while rewarding 3rd/4th-year student curiosity on desktop and mobile. |
| 2026-12-23 | Lead with physical unit names in prose (never bare tags) and make equipment tags interactive Dual-View PFD Locators (Local Zoom + Global Minimap from inline SVG). | Bare tag references (`R-401`) or a permanently pinned PFD sidebar. | Readers below the PFD immediately see local connections and global plant position without losing reading space or breaking mobile layouts. |
| 2026-12-23 | Orchestrate Passes 1 to 6 via a Neon Orchestrator with 1 Writer -> 4 parallel blind Reviewers -> 1 Revisor (max 1 revision round) governed by `WRITING_LEDGER.md` and the 2-Layer Routing Rule. | Single-pass solo edits or unconstrained multi-round reviewer debates. | Eliminates student-vs-professor oscillation, preserves one unified voice, and prevents number/basis drift across sessions. |
