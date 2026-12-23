# Methanol Site Writing Style

Write all process descriptions and site prose for this methanol synthesis plant website using impersonal, active-subject, proof-first engineering prose (the pacing and structure of a research blog without first- or second-person pronouns).

**Audience:** A skeptical chemical engineering professor who checks physical rigor, units, material/energy balances, and plant realism first, and strongly dislikes traces of AI writing.

## Style Rules

1. **Zero personal pronouns:** Do not use `we`, `our`, `you`, `your`, or `I`.
2. **Active concrete subjects (no dead passive voice):** Make streams, reactors, catalysts, condensers, balances, and constraints the subjects doing active verbs. Never write three or more consecutive actorless passive sentences.
3. **Proof and constraint before plumbing:** Open with the governing thermodynamic, kinetic, or operational constraint before listing equipment specs. Follow mass-flow order (feed conditioning and compression, synthesis loop and purge, condensation/flash, distillation, heat integration).
4. **Progressive zoom-in:** Layer cleanly from headline summary to PFD/stream table to unit-level trade-offs, keeping every number and qualifier consistent across layers.
5. **ChemE notation and source fidelity:** Use proper chemical formulas with subscripts/KaTeX (never word equations). Bundle every number with its basis, SI unit, and denominator (e.g., per-pass vs. overall conversion, dry vs. wet basis). Never invent plant numbers; pull strictly from verified simulation/stream-table data and keep limits inline next to the unit they govern.
6. **Engineering trade-offs:** State real failure modes and design trade-offs directly (e.g., purge ratio vs. inert buildup vs. H2 loss; cooling vs. equilibrium ceiling vs. catalyst sintering; pressure vs. compressor duty vs. conversion).
7. **Plain nominal headings:** Use clear retrieval headings (e.g., `Synthesis Loop and Purge Control`), not catchy magazine titles or hype colons.
8. **First-use clarity and zero internal UI jargon:**
   - Remove internal tool, solver-contract, and software-stack jargon from all user-facing copy in `template.html` and `theory.md`: replace `Boundary Coach`, `exact RegimeDiagnostic contract`, `Solver-truth-only diagnostics`, `Design-Spec Pin & Release (ΔDOF = 0)`, `DOF role`, `DOF handle`, `Cause-and-Effect Topology`, `Matrix Array`, `3D: 0/3`, `precomputed 3x3 studio ready at 0 ms`, `Legacy 5-Input Loop Balance`, `WebAssembly`, `46-stream studio`, and `coupled Python model` with plain process language (`Operating limits`, `Target specification mode`, `Upstream/downstream links`, `5-input loop balance`).
   - Quiet the runtime boot status banner so it does not sit in the landing chrome (show quietly inside `Plant Explorer` or only on load failure).
   - Do not define standard undergraduate ChemE concepts, but anchor methanol-plant-specific terms in one short clause on first use: combined reforming (tubular steam reforming `R-401` followed by oxygen-blown autothermal reforming `R-402`), overall plant $S/C$ (`0.703`) vs. local reformer $S/C$ (`~1.8`), stoichiometric number $S_N = (n_{\mathrm{H_2}} - n_{\mathrm{CO_2}})/(n_{\mathrm{CO}} + n_{\mathrm{CO_2}})$ before citing it as a target or KPI, and one consistent Grade AA methanol purity standard across `template.html` and `theory.md`.
   - Pair every equipment tag with its physical role on first mention in each view, leading with the physical unit name and treating the tag as a secondary locator (e.g., `the primary steam reformer (R-401)` or `Refining column T-402 reflux ratio`; subsequent mentions in the same paragraph use the physical role, never a bare mystery tag).
9. **Multi-audience craft (3rd-year students + skeptical ChemE professor without dilution):**
   - **Lead with physical tension, not equipment catalogs:** Open with the thermodynamic, kinetic, or operational constraint that explains *why* the unit exists before listing specs.
   - **3-beat paragraph structure (Claim -> Proof -> Failure Mode):** State the governing physical constraint in plain English, prove it with verified numbers/units/basis, and close with the real failure mode or trade-off.
   - **Causal transitions, never taxonomic ones:** Connect each unit as the physical solution to the problem left behind by the upstream unit.
   - **Resolve vocabulary gaps spatially, not inline:** Keep main prose crisp at full engineering density; route plant-specific vocabulary and historical/physical hooks to hover/tap term pop-ups rather than bloating body paragraphs.
10. **Two inline interactive affordances (shared accessible pop-up engine):**
   - **Curiosity-driven term pop-ups (25 to 40 terms):** Concise `35`- to `60`-word notes in `methanol-synthesis-plant/python/term_notes.py` (injected by `build_page.py`, linted by `lint_style.py`) pairing plant meaning with a short physical or historical hook. Subtle dotted underline on the first occurrence per section only (`<button type="button" class="term-tip">`).
   - **Dual-view PFD unit tag locators (`R-401`, `T-402`, etc.):** Monospace unit chip (`<button type="button" class="unit-tip">`) opening a two-pane card directly from the already-embedded inline PFD SVG (zero extra image assets): (a) **Local Zoom** cropped tightly around the unit and its immediate inlet/outlet streams with UC-red (`#E00122`) highlight, (b) **Global Minimap** showing the full PFD with a red viewport box and section label, plus a 1-line role/condition caption and `Jump to PFD` link.
   - Both affordances support desktop hover, iPad/iPhone tap, keyboard focus, `Esc`/outside-tap dismissal, and viewport clamping (`0px` horizontal overflow across all 5 audited viewports).

## Anti-AI Bans (Check Every Draft)

- Zero em-dashes; use periods, colons, or parentheses.
- Zero PR hype or filler words: `crucial`, `robust`, `intricate`, `interplay`, `landscape`, `tapestry`, `pivotal`, `delve`, `showcase`, `underscore`, `highlight`, `ensure`, `notable`, `groundbreaking`, `impressive`, `seamless`.
- Zero trailing participle clauses stacked in a paragraph (e.g., `, ensuring...`, `, highlighting...`).
- Zero negative parallelisms (`not just X, but Y`), decorative lists of three, or meta-signposts (`In this section...`).
- Use `carry` only for physical transport, never for `has` or `includes.`
- Ground every grading word (`significant`, `acceptable`, `typical`) with a number, range, or constraint.
