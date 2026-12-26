# Audience Delta: 2nd-Year ChemE Student (`cheme-yr2`)

```yaml
persona_id: cheme-yr2
disclosure_layer: intermediate
max_novel_chunks: 4
max_active_load: 4
max_words_per_card: 75
max_lines_per_paragraph: 5
overrides:
  - voice.impersonal_all_layers: "Strict impersonal textbook voice across Layers 1, 2, and 3 (zero I/we/our/you/your)."
```

## 1. Assumed Scientific & Math Prerequisites (Build Freely)
- Material and Energy Balances (MEB): steady-state species and mass balances, reaction stoichiometry, single-pass vs. overall conversion, recycle and purge balances, sensible and latent enthalpy, basic VLE intuition.
- Calculus and linear algebra basics: solving coupled algebraic balances at fixed specifications.

## 2. 3-Bucket Terminology Policy
- **Known (use freely):** `syngas`, `steady-state`, `recycle`, `purge`, `conversion`, `selectivity`, `stoichiometric`, `enthalpy`, `reformer`, `flash drum`, `distillation`, `kmol/h`, `mass balance`, `energy balance`, `mole fraction`, `partial pressure`, `equilibrium`, `exothermic`, `endothermic`.
- **Teachable Anchor (Layer 1 allowed; counts toward `novel_terms <= 4`):** `degrees of freedom`, `reboiler`, `reflux`, `topping column`, `refining column`. Anchor on first use with a direct operational definition.
- **Deferred (banned from Layer 1; route to Layer 2 pop-up or Layer 3):** `NRTL`, `MESH`, `Murphree`, `fugacity`, `EOS`, `pinch`, `IMPCA`, `pin-and-swap`, `equation-oriented`, `adjoint`, `elasticity`, `Jacobian`, `continuation`, `Dulmage-Mendelsohn`, `Hopcroft-Karp`, `BLT`.

## 3. Reasoning & Math Ceiling (Layer 1)
- Sequence beats in true mass-flow order (plant balance & fixed-vs-calculated causality -> feed desulfurization -> reforming & heat duty -> syngas cooling/knockout -> reactor stoichiometry & heat removal -> flash VLE split -> recycle balance -> purge inert balance -> two-column purification -> live specification propagation).
- Emphasize mass/energy balances, fixed-input (blue pin) vs. calculated-output (dark) causality, and recycle/purge closure; keep `active_load <= 4` (at most 4 total numeric anchors + reactions + equipment tags per Layer 1 card).
- Lead with the physical unit name before any tag (`the methanol converter (R-403)`); never drop bare mystery tags.

## 4. Truth-Under-Simplification Guard (Professor Checklist)
- Distinguish total mass conservation from non-conserved total molar flow across reacting units (`CO + 2 H2 <-> CH3OH` reduces moles 3 to 1; `CH4 + H2O <-> CO + 3 H2` doubles moles 2 to 4).
- Pull every number strictly from `eo_sim/FACT_SHEET.yaml` (never invent reformer temperatures or unverified upstream propagation); keep mass recycle ratio (`~2.9`, `260,000 / 90,000 kg/h`) grounded at its canonical beat.
- State the full model-boundary block once in Layer 3 (`T-401` input-output vs. `T-402` 60-stage NRTL MESH, feed stage 40, `E_MV = 0.7931`; steady-state plant-specific digital twin only).
