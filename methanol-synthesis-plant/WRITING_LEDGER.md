# Methanol Synthesis Writing Orchestration & Decision Ledger

Status: Active protocol (2026-12-23) | Style authority: [WRITING_STYLE.md](./WRITING_STYLE.md) | Structure & pass plan: [CONTENT_OUTLINE.md](./CONTENT_OUTLINE.md) | Parent state: [STATE.md](../STATE.md)

Purpose: Persist all editorial decisions, multi-audience writing rules, and the multi-agent review protocol in Git so every fresh chat session starts with complete alignment and never oscillates or reopens locked decisions.

## 1. Orchestrator's Three Shared Artifacts
Before running any writing pass, the Orchestrator (fresh Neon session or subagent coordinator) maintains and passes three shared inputs to every writer and revisor:
1. **Frozen Fact & Notation Sheet:** Verified numbers, SI units, bases (dry vs. wet, per-pass vs. overall, overall plant $S/C = 0.703$ vs. local reformer $S/C \approx 1.8$, `T-402` $R_{\min} \approx 1.24$), citations (`[1]` to `[23]`), and one consistent Grade AA purity standard. Writers and revisors must never invent or silently alter a number outside this sheet.
2. **Cross-Section Thread Map:** Tracks which pass introduces each first-use anchor and pop-up term, and which upstream/downstream sections each pass connects to.
3. **Append-Only Locked Decisions Ledger (Section 5 below):** Records accepted changes and `Do-Not-Reopen` decisions. No later reviewer may reverse a locked entry unless a factual or unit error is demonstrated.

## 2. The Five Multi-Audience Craft Rules
Do not average 3rd-year students and skeptical ChemE professors into diluted middlebrow prose. Align both audiences around physical causality and separate optional depth spatially:
1. **Lead with physical tension, not equipment specs:** Open with the thermodynamic, kinetic, or operational constraint that explains *why* the unit exists before listing numbers.
2. **3-beat paragraph structure (Claim -> Proof -> Failure Mode):** Governing constraint in plain English -> exact quantitative proof (value, unit, basis) -> real failure mode or operating trade-off.
3. **Causal transitions, never taxonomic ones:** Connect every unit as the physical solution to the problem left behind by the upstream unit.
4. **Physical role first, tag as interactive locator:** Write `the primary steam reformer (R-401)` on first mention and `the primary reformer` thereafter; never leave readers guessing what a bare tag means.
5. **Spatial resolution for vocabulary & plant orientation:** Route unfamiliar plant terms and historical/physical hooks to dotted-underline **term pop-ups** (`python/term_notes.py`), and route spatial orientation to monospace **Dual-View PFD unit tag locators** (Local Zoom + Global Minimap from the inline PFD SVG).

## 3. The 2-Layer Routing Rule (Prevents Student vs. Professor Oscillation)
When reconciling blind reviews, the Revisor applies one hard routing rule:
- **Unfamiliar plant vocabulary or historical/physical hook** -> add or refine a **term pop-up** (`python/term_notes.py`) or a single-clause first-use anchor. Never add an explanatory paragraph to the main body.
- **Missing causal link, unclear physical mechanism, or missing unit/basis** -> fix the **main body** directly (both student reviewers and the skeptical professor align on this).

## 4. Per-Pass 4-Stage Pipeline (1 Revision Round Max)
Execute per pass in [CONTENT_OUTLINE.md](./CONTENT_OUTLINE.md) (1 to 2 coherent sections per commit):

1. **Stage 1: Fresh Neon Writer:** Receives `WRITING_STYLE.md`, the pass goal, Cross-Section Thread Map, Frozen Fact Sheet, Locked Decisions Ledger, and existing source lines. Outputs draft prose + candidate `term_notes.py` entries.
2. **Stage 2: Adaptive Fresh Blind Reviewers (in parallel, no author rationale shown):**
   - **Short passes (Pass 2, Pass 5), 2 Reviewers:**
     1. **3rd-Year ChemE Student:** Gives a 3-sentence "what I understood" summary; splits every stumble into *(a) unfamiliar plant term -> pop-up candidate* vs. *(b) missing causal step -> body fix*.
     2. **Skeptical ChemE Professor (Thermo/Balance + Anti-AI Rigor):** Audits mass/energy balance closure, PFD stream order, units/bases, and thermodynamic accuracy alongside AI cadence, active subjects, bare tags, and `WRITING_STYLE.md` enforcement.
   - **Dense unit-operation passes (Pass 3 Section A, Pass 4 Sections B & C), 3 Reviewers:**
     1. **3rd-Year ChemE Student** (comprehension, slang/jargon, causal jumps, pop-up hooks).
     2. **Process & Thermo Professor** (mass/energy balance closure, PFD stream order, thermo/kinetics accuracy, basis consistency).
     3. **Skeptical Prose Professor** (anti-AI cadence, active subjects, bare tags, `WRITING_STYLE.md` enforcement).
3. **Stage 3: Fresh Neon Revisor:** Receives draft, all 4 blind reviews, Fact Sheet, and Locked Decisions Ledger. Applies edits strictly under the 2-Layer Routing Rule, rejects anything reopening a locked entry, and outputs final pass prose + `term_notes.py` updates + new Ledger entries.
4. **Stage 4: Orchestrator Integration & Deterministic Gate:** Checks cross-section continuity, edits `template.html` / `theory.md` / `python/term_notes.py`, runs `lint_style.py`, `build_page.py`, `verify_page.py`, `test_balance.py`, `test_simulator_reference.py`, `test_explorer_model.py`, and `ux_audit_phase1.py` (`5/5` viewports, `0px` overflow), updates `STATE.md` and this ledger, and commits the pass.
5. **Pass 6: Whole-Document Continuity Pass:** One fresh Neon Continuity Editor reads the complete rendered text end-to-end to verify one unified voice, zero duplicate anchors, cross-tab number consistency, and `lint_style.py --strict` exit 0.

## 5. Append-Only Locked Decisions & Accepted Changes Ledger

| ID | Date | Scope | Locked Decision / Accepted Change | Routing | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| L-01 | 2026-12-23 | Global | Primary prose uses impersonal, active-subject, proof-first engineering voice (zero pronouns, zero em-dashes, zero AI hype words, zero vendor names). | Body + Linter | Do-Not-Reopen |
| L-02 | 2026-12-23 | Global | Strip all internal UI/solver/software-stack jargon (`WebAssembly`, `46-stream studio`, `Boundary Coach`, `RegimeDiagnostic`, `DOF handle`, boot-status chrome) from user-facing copy. | Body (`template.html`) | Do-Not-Reopen |
| L-03 | 2026-12-23 | Global | Resolve student vs. professor tension spatially via the 2-Layer Routing Rule: plant terms/history go to `term_notes.py` pop-ups (`35` to `60` words); causal/basis fixes go to main body. | Body vs. Pop-Up | Do-Not-Reopen |
| L-04 | 2026-12-23 | Global | Never drop bare equipment tags (`R-401`) in prose. Lead with physical unit name (`the primary steam reformer (R-401)`), and make equipment tags interactive Dual-View PFD Locators (Local Zoom + Global Minimap from inline SVG). | Body + UI (`template.html`) | Do-Not-Reopen |
| L-05 | 2026-12-23 | Global | Anchor overall plant $S/C$ (`0.703`) vs. local reformer $S/C$ (`~1.8`), combined reforming, $S_N$, and one unified Grade AA methanol standard on first use. | Body + Fact Sheet | Do-Not-Reopen |
| L-06 | 2026-12-23 | Step 0 | `lint_style.py` wired into `verify_page.py` (0 hard errors; 25 advisory warnings baselined to be driven to 0 by Pass 6). | Tooling (`836654b`) | Locked |
| L-07 | 2026-12-23 | Pass 1 | Describe synthesis pressure as `7.2 MPa copper-catalyzed synthesis` (never "high-pressure", which contradicts ICI low-pressure `Cu/ZnO/Al₂O₃` vs. historic `30 MPa` `ZnO/Cr₂O₃` catalysts). | Body + `term_notes.py` | Do-Not-Reopen |
| L-08 | 2026-12-23 | Pass 1 | Lock metal-dusting window at `450 to 800 °C` in `E-402` (shell-side boiling water keeps tube-wall metal below the window; rapid gas cooling and high-Cr/Ni alloys prevent carbide flaking). | Body + `term_notes.py` | Do-Not-Reopen |
| L-09 | 2026-12-23 | Pass 1 | Qualify design-basis recycle ratio as `mass recycle ratio ~2.9` (`260,000 / 90,000 kg/h`); state `E-401` preheats `38,000 kg/h` compressed natural gas to `380 °C` before mixing with `30,000 kg/h` steam ahead of `R-401`. | Body + `term_notes.py` | Do-Not-Reopen |
| L-10 | 2026-12-23 | Pass 1 | State explicit overhead/bottoms pressures (`T-401`: `160 / 190 kPa`; `T-402`: `130 / 160 kPa`) and label `20,000 kg/h` `V-404`/`P-404` reflux as `drawing-basis reflux` vs. thermodynamic model `R = 1.45`. | Body + `term_notes.py` | Do-Not-Reopen |
| L-11 | 2026-12-23 | Pass 2+ | Use an adaptive blind-review panel: **2 parallel reviewers** (3rd-Year Student + Skeptical ChemE Professor) on short passes (Pass 2, Pass 5) and **3 parallel reviewers** (3rd-Year Student + Process/Thermo Professor + Skeptical Prose Professor) on dense unit passes (Pass 3, Pass 4). | Orchestration | Locked |
| L-12 | 2026-12-23 | Pass 2 | Lock Hess's-law-consistent gas-phase 298 K standard reaction enthalpies ($\Delta H^\circ_{298}$: $\mathrm{CO}$ hydrogenation `-90.7 kJ/mol`, $\mathrm{CO_2}$ hydrogenation `-49.5 kJ/mol`, RWGS `+41.2 kJ/mol`; 2 of 3 stoichiometrically independent), KaTeX reaction equations, and zero raw HTML tags (`<br>`) in `theory.md` (`html: False` Markdown renderer). | Body (`theory.md`) | Do-Not-Reopen |
| L-13 | 2026-12-23 | Pass 2 | Lock $S_N$ presentation (`Eq. (1)` with $n_i$ in `mol` or `kmol/h`, $n_{\mathrm{H_2}} = 2\,n_{\mathrm{CO}} + 3\,n_{\mathrm{CO_2}}$ at $S_N = 2.0$, target `2.0 to 2.1`, parallel SMR overshoot vs. ATR undershoot mechanisms, `0.5 to 5 mol%` dry-basis [6] bridged to `~6 vol%` conventional feed [18]) and compact 3-section summary table (`cooled syngas`, not `dry syngas`; headline boundary balances only). | Body (`theory.md`) | Do-Not-Reopen |
| L-14 | 2026-12-23 | Pass 3 | Lock Section A feed-guard and reforming stoichiometry: `< 0.1 ppmv (100 ppbv)` sulfur as $\mathrm{H_2S}$ via HDS -> chloride guard -> consumable solid sorbent $\mathrm{ZnO}$ (`350 to 380 °C`), SMR/WGS gas-phase $\Delta H^\circ_{298}$ (`+206` / `-41.2 kJ/mol`), distinct coking mitigations (NG split holding local `R-401` $S/C \approx 1.8$ plus adiabatic $\mathrm{C_2+}$ pre-reforming vs. series pure-$\mathrm{CH_4}$ overall-train $S/C = 0.703$), and standalone ATR $\mathrm{O_2}/\text{HC}$ (`0.55 to 0.6`) vs. combined-reforming $\mathrm{O_2}/\mathrm{CH_4}$ (`~0.29`). | Body (`theory.md`) | Do-Not-Reopen |
| L-15 | 2026-12-23 | Pass 3 | Lock Section A ATR, quench, and $\mathrm{CO_2}$-trim physics: refractory lining insulates the `R-402` pressure shell from creep (`> 4.0 MPa`, `950 to 1,050 °C`); $\mathrm{CH_4}$ combustion (`-802 kJ/mol`) and partial oxidation (`-35.7 kJ/mol`) qualified as schematic overall flame reactions alongside $\mathrm{H_2}$/$\mathrm{CO}$ oxidation; uncatalyzed `E-402` freezes gas-phase WGS kinetics below `~750 to 800 °C` (preserving exit syngas composition) while protecting against `450 to 800 °C` metal dusting (`L-08`); `C-403` suction $\mathrm{CO_2}$ trim targets $S_N$ `2.0 to 2.1` under `< 0.1 ppmv` sulfur and `~1 ppbv` chloride limits. | Body (`theory.md`) | Do-Not-Reopen |
