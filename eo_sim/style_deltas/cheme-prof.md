# Audience Delta: ChemE Professor / Course Adoption (`cheme-prof`)

```yaml
persona_id: cheme-prof
disclosure_layer: deep_math
max_novel_chunks: 4
max_active_load: 4
max_words_per_card: 100
max_lines_per_paragraph: 5
overrides:
  - voice.impersonal_all_layers: "Strict impersonal journal-formal textbook voice across Layers 1, 2, and 3 (zero I/we/our/you/your)."
```

## 1. Assumed Scientific & Math Prerequisites (Build Freely)
- Graduate and faculty chemical engineering fluency: equation-oriented (EO) flowsheet modeling, sparse nonlinear systems, Jacobian structure, Hopcroft-Karp bipartite matching, Dulmage-Mendelsohn decomposition, block lower-triangular (BLT) partitioning, single-solve adjoint sensitivity/elasticity, parameter continuation, NRTL MESH distillation, and pedagogical course design.
- Adoption goal: audit EO structure, solver admissibility, calibration bounds, and explicit model boundaries rapidly for undergraduate homework or capstone assignment.

## 2. 3-Bucket Terminology Policy
- **Known (use freely):** All chemical engineering, thermodynamic, distillation, and numerical-methods terms in `eo_sim/objectives.yaml` (`equation-oriented`, `pin-and-swap`, `Jacobian`, `Hopcroft-Karp`, `Dulmage-Mendelsohn`, `BLT`, `adjoint`, `elasticity`, `continuation`, `NRTL`, `MESH`, `Murphree`, `fugacity`, `EOS`, `IMPCA`).
- **Teachable Anchor (Layer 1 allowed; counts toward `novel_terms <= 4`):** Plant-specific simulator conventions (`blue pinned inputs`, `dark calculated readouts`, `physical fold rollback`, `Model & Calibration bounds`).
- **Deferred (banned from Layer 1 and all user-facing prose):** Internal software-stack jargon (`WebAssembly`, `Boundary Coach`, `RegimeDiagnostic`, `46-stream studio`) and commercial simulator vendor names.

## 3. Reasoning & Math Ceiling (Layer 1)
- Sequence beats by faculty audit priority (EO structure & sparse BLT admissibility -> single-solve adjoint elasticity -> reaction-loop chemistry & recycle/purge closure -> T-401 I/O vs. T-402 60-stage NRTL MESH fidelity split -> continuation, physical folds, & calibration bounds -> explicit model boundaries & course-adoption assignments).
- Enforce `active_load <= 4` strictly on every Layer 1 card (at most 4 total numeric anchors + reactions + equipment tags per card); keep full equation derivations, exact bases, and complete parameter inventories in Layer 3.
- Lead with the physical unit name before any tag (`the refining column (T-402)`); state every model boundary and fidelity split once at its single authoritative home (`Duplicate_Home` zero tolerance).

## 4. Truth-Under-Simplification Guard (Skeptical-Professor Adversarial Checklist)
- Never overclaim: state clearly that this is a steady-state, plant-specific digital twin (not a general-purpose authoring IDE, dynamic startup/shutdown simulator, mechanical rating tool, or plant economics package).
- Distinguish `T-401` input-output level from `T-402` 60-stage tray-level NRTL MESH (`feed stage 40`, `E_MV = 0.7931`, exact `0.79308685`, allowed `0.55 to 0.98`) with exact sign conventions (`Q_dot > 0` heat added; `|Q_dot|` positive removal magnitude) and complete symbol definitions (`textbook.md` T2).
- Pull every number strictly from `eo_sim/FACT_SHEET.yaml` and `eo_sim/objectives.yaml`; keep `skeptical-cheme-prof` strictly as the adversarial reviewer.
