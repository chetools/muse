# Audience Delta: Grade 12 High School Student (`grade-12`)

```yaml
persona_id: grade-12
disclosure_layer: surface
max_novel_chunks: 4
max_active_load: 4
max_words_per_card: 55
max_lines_per_paragraph: 5
overrides:
  - voice.layer1_peer_voice: "Direct peer voice (you/your) is allowed in Layer 1 tour cards only; Layer 3 stays strictly impersonal."
```

## 1. Assumed Scientific & Math Prerequisites (Build Freely)
- Algebra: ratios, percentages, reading a 2D line graph.
- High-school / AP chemistry: atoms and molecules, conservation of mass, balanced chemical equations, exothermic vs. endothermic heat, basic Le Chatelier intuition, gas vs. liquid phase change.

## 2. 3-Bucket Terminology Policy
- **Known (use freely):** Terms inside the prerequisites above (gas, liquid, steam, pressure, temperature, molecule, mass, reaction).
- **Teachable Anchor (Layer 1 allowed; counts toward `novel_terms <= 4`):** `syngas`, `catalyst`, `recycle`, `purge`, `flash drum`, `distillation`, `conversion`. Anchor on first use with a direct physical explanation (no forced similes).
- **Deferred (banned from Layer 1; route to Layer 2 pop-up or Layer 3):** `NRTL`, `MESH`, `Murphree`, `fugacity`, `EOS`, `DOF`, `pin-and-swap`, `Jacobian`, `adjoint`, `elasticity`, `stoichiometric number`, `reboiler`, `boilup`, `reflux`, `IMPCA`, `BLT`, `Dulmage-Mendelsohn`, `Hopcroft-Karp`, `startup transients`.

## 3. Reasoning & Math Ceiling (Layer 1)
- Sequence beats in true mass-flow order (feed -> reforming -> cooling -> reactor -> flash -> recycle -> purge -> distillation). Bridge everyday names to formulas (`natural gas, mostly methane (CH4)`) and note incomplete conversion before referencing unreacted carryover.
- One mechanism and one cause -> effect per beat; at most 1 simple ratio or percentage from `FACT_SHEET.yaml` ("roughly 3 out of 4 gas molecules").
- Omit unexplained forward ratio-tuning claims unless the same beat states the target ratio. Never drop bare equipment tags (`R-403`, `T-402`).

## 4. Truth-Under-Simplification Guard (Professor Checklist)
- Say `continuous plant` (never `sealed`) and `mass` (never bare `flow`) for conservation across reacting units.
- Note CO2 forms methanol and water alongside `CO + 2 H2 <-> CH3OH` so downstream water is physically grounded; describe H2/CO as far too volatile to liquefy at 40 °C (not "above condensation temperature").
- Explain that boiling produces methanol-rich vapor (not pure methanol) so stacked trays enrich it step by step to >99.8%; state that coolers chill gas before the flash drum and purge lines draw gas out (never "vent to air").
- Never imply hotter always gives higher yield (>270 °C hurts equilibrium and copper catalyst) or that the steady-state model covers startups, shutdowns, or cost estimates.
