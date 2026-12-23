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
   - Pair every equipment tag with its physical role on first mention in each view (e.g., `Refining column T-402 reflux ratio`, not bare `T-402`).
9. **Curiosity-driven hover/tap term pop-ups:**
   - Keep body prose lean for faculty readers while rewarding 3rd- and 4th-year ChemE students with 25 to 40 concise pop-up notes (`35` to `60` words each) that pair (1) what the term means in this plant with (2) a short physical or historical hook.
   - Maintain all pop-up notes in a single data module (`methanol-synthesis-plant/python/term_notes.py`), injected by `build_page.py` and checked by the prose linter against the same style and anti-AI rules.
   - Apply a subtle dotted underline on the first occurrence per section only, rendered as an accessible `<button type="button" class="term-tip">` supporting desktop hover, iPad/iPhone tap, keyboard focus, `Esc`/outside-tap dismissal, and viewport clamping (`0px` horizontal overflow across all 5 audited viewports).

## Anti-AI Bans (Check Every Draft)

- Zero em-dashes; use periods, colons, or parentheses.
- Zero PR hype or filler words: `crucial`, `robust`, `intricate`, `interplay`, `landscape`, `tapestry`, `pivotal`, `delve`, `showcase`, `underscore`, `highlight`, `ensure`, `notable`, `groundbreaking`, `impressive`, `seamless`.
- Zero trailing participle clauses stacked in a paragraph (e.g., `, ensuring...`, `, highlighting...`).
- Zero negative parallelisms (`not just X, but Y`), decorative lists of three, or meta-signposts (`In this section...`).
- Use `carry` only for physical transport, never for `has` or `includes.`
- Ground every grading word (`significant`, `acceptable`, `typical`) with a number, range, or constraint.
