# Audience Delta: High School Chemistry Teacher (`hs-teacher`)

```yaml
persona_id: hs-teacher
base_delta: grade-12
disclosure_layer: surface
max_novel_chunks: 4
max_active_load: 4
max_words_per_card: 55
max_lines_per_paragraph: 5
overrides:
  - voice.layer1_peer_voice: "Direct teacher-facing imperative and peer voice (you/your) is allowed in Layer 1 tour cards only; Layer 3 stays strictly impersonal."
```

## 1. Assumed Scientific & Math Prerequisites (Build Freely)
- Undergraduate chemistry / AP Chemistry teaching fluency: stoichiometry, Le Chatelier's principle, enthalpy signs, catalysis, vapor-liquid equilibrium intuition, and live projector demo pacing.
- Classroom goal: run a 10-minute live flowsheet demo for Grade 11/12 students without burying the PFD or lecturing from jargon.

## 2. 3-Bucket Terminology Policy
- **Known (use freely):** All `grade-12` Known terms plus AP Chemistry teaching vocabulary (`endothermic`, `exothermic`, `equilibrium`, `le chatelier`, `stoichiometry`, `vapor pressure`, `mole fraction`).
- **Teachable Anchor (Layer 1 allowed; counts toward `novel_terms <= 4`):** `syngas`, `catalyst`, `recycle`, `purge`, `flash drum`, `distillation`, `conversion`, `steady-state`. Frame each for live 30-second student talk-over.
- **Deferred (banned from Layer 1; route to Layer 2 pop-up or Layer 3):** `NRTL`, `MESH`, `Murphree`, `fugacity`, `EOS`, `DOF`, `pin-and-swap`, `Jacobian`, `adjoint`, `elasticity`, `stoichiometric number`, `reboiler`, `boilup`, `reflux`, `IMPCA`, `BLT`, `Dulmage-Mendelsohn`, `Hopcroft-Karp`, `startup transients`.

## 3. Reasoning & Math Ceiling (Layer 1)
- Thin classroom overlay on `grade-12` in identical true mass-flow order (feed -> reforming -> cooling -> reactor -> flash -> recycle -> purge -> distillation -> live pin demo).
- Each Layer 1 card (`<= 55` words) pairs 1 plain physical mechanism with 1 30-second classroom hook or `Pause:` talk-over cue so the teacher can click, pause, and poll students.
- Route structured `Pause & Talk-Over` prompts and `Misconception Watch` callouts into Layer 2 pop-ups (`35 to 60` words each); never drop bare equipment tags (`R-403`, `T-402`) in Layer 1.

## 4. Truth-Under-Simplification Guard (Professor Checklist)
- Preserve every `grade-12` physics guard: `continuous plant` (not `sealed`), `mass` (not bare `flow`) for conservation across reacting units, CO2 water formation grounded in the reactor beat, H2/CO too volatile to liquefy at 40 °C, stacked trays enriching methanol-rich vapor to >99.8%.
- Misconception callouts must correct real student errors (e.g., "hotter always increases yield", "catalysts shift equilibrium", "purge vents to air", "boiling gives pure methanol in one step") without introducing college-level jargon into Layer 1.
- Keep Layer 3 strictly impersonal and identical in numeric fidelity to `FACT_SHEET.yaml` (steady-state only, T-401 I/O vs. T-402 60-stage NRTL MESH).
