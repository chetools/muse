# Audience Delta: 4th-Year ChemE Capstone Student (`cheme-yr4`)

```yaml
persona_id: cheme-yr4
disclosure_layer: intermediate
max_novel_chunks: 4
max_active_load: 4
max_words_per_card: 85
max_lines_per_paragraph: 5
overrides:
  - voice.impersonal_all_layers: "Strict impersonal textbook voice across Layers 1, 2, and 3 (zero I/we/our/you/your)."
```

## 1. Assumed Scientific & Math Prerequisites (Build Freely)
- Senior chemical engineering curriculum: material/energy balances, chemical reaction kinetics and equilibrium, phase equilibrium (VLE, activity-coefficient models such as NRTL), multistage distillation (MESH equations, Murphree tray efficiency, reflux/boilup energy tradeoffs), heat integration, and degrees-of-freedom analysis.
- Capstone design focus: inverse specification ("pin-and-swap"), sensitivity ranking, operating-envelope limits, and separation vs. energy tradeoffs.

## 2. 3-Bucket Terminology Policy
- **Known (use freely):** All `cheme-yr2` Known terms plus `reflux`, `boilup`, `reboiler`, `degrees of freedom`, `DOF`, `NRTL`, `MESH`, `Murphree`, `fugacity`, `EOS`, `pinch`, `topping column`, `refining column`, `IMPCA`, `catalyst deactivation`, `partial oxidation`, `heat duty`.
- **Teachable Anchor (Layer 1 allowed; counts toward `novel_terms <= 4`):** `pin-and-swap`, `equation-oriented`, `adjoint`, `elasticity`, `continuation`. Anchor each operationally at first use.
- **Deferred (banned from Layer 1; route to Layer 2 pop-up or Layer 3):** `Jacobian`, `Dulmage-Mendelsohn`, `Hopcroft-Karp`, `BLT`.

## 3. Reasoning & Math Ceiling (Layer 1)
- Sequence beats in true mass-flow and design-tradeoff order (EO architecture & pin-and-swap DOF -> feed sulfur & reforming duty tradeoff -> syngas heat recovery & compression -> converter equilibrium/kinetics window -> flash VLE & recycle/purge tradeoff -> T-401 I/O vs. T-402 60-stage NRTL MESH -> live pin-and-swap purity/energy tradeoff -> physical folds & scope).
- Enforce `active_load <= 4` strictly to eliminate numeric clutter from earlier drafts: at most 4 total numeric anchors + reactions + equipment tags per Layer 1 card; route full parameter inventories to Layer 3.
- Lead with the physical unit name before any tag (`the refining column (T-402)`).

## 4. Truth-Under-Simplification Guard (Professor Checklist)
- State the `T-401` input-output vs. `T-402` 60-stage tray-level NRTL MESH (`feed stage 40`, `E_MV = 0.7931`, allowed `0.55 to 0.98`) fidelity split explicitly and accurately without overclaiming dynamic transients, mechanical sizing, or plant economics.
- Explain why structural admissibility forbids releasing an uncoupled lever (over-specifying one block while leaving the released block under-specified) and ground sensitivity ranking in a concrete dimensionless elasticity meaning.
- Pull every number strictly from `eo_sim/FACT_SHEET.yaml`; keep the full model-boundary block at one authoritative Layer 3 home.
