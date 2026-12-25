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
- **Known (use freely):** Terms inside the prerequisites above (gas, liquid, steam, pressure, temperature, molecule, reaction, catalyst-as-helper).
- **Teachable Anchor (Layer 1 allowed; counts toward `novel_terms <= 4`):** `syngas`, `catalyst`, `recycle`, `purge`, `flash drum`, `distillation`, `conversion`. Anchor on first use with a concrete physical picture.
- **Deferred (banned from Layer 1; route to Layer 2 pop-up or Layer 3):** `NRTL`, `MESH`, `Murphree`, `fugacity`, `EOS`, `DOF`, `pin-and-swap`, `Jacobian`, `adjoint`, `elasticity`, `stoichiometric number`, `reboiler`, `boilup`, `reflux`, `IMPCA`, `BLT`, `Dulmage-Mendelsohn`, `Hopcroft-Karp`.

## 3. Reasoning & Math Ceiling (Layer 1)
- One cause -> one effect per beat; qualitative direction plus at most 1 simple ratio or percentage from `FACT_SHEET.yaml` (e.g., "about 3 out of 4 gas molecules loop back" instead of juggling 4 stream mass flows).
- Step through recycle loops sequentially (react -> cool -> separate -> loop back); never assume simultaneous coupled-equation reasoning.
- Never drop bare equipment tags (`R-403`, `T-402`) without their physical name first.

## 4. Truth-Under-Simplification Guard (Professor Checklist)
- Never imply higher temperature always makes more methanol (above ~270 °C, equilibrium yield drops and copper catalyst degrades).
- Never imply distillation is a sharp single boiling-point cut without noting vapor-liquid mixing across stages.
- Never imply the steady-state simulator models real-time startup or shutdown dynamics.
- Every analogy must state its boundary in the same or next sentence.
