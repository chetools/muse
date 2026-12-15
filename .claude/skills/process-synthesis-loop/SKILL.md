---
name: process-synthesis-loop
description: Anti-bias conceptual process synthesis, route ranking, Class 4/5 TEA, equipment sizing, regional feedstock flip tests, Wave 2 rigorous NRTL/Pinch closure, and capstone design critique for bulk chemical manufacturing.
---
# Process Synthesis Loop

Clean-room, tool-verified conceptual design workflow for ranking bulk chemical routes (10 to 1,000+ kt/yr), running Wave 2 rigorous NRTL/Pinch closure, and coaching ChemE capstone teams so rankings emerge from physics and locked commodity prices rather than memorized textbook history.

## Operating Modes

- **Synthesis / Benchmark Mode (Default):** 3-wave anti-bias funnel -> mass/energy balances, Class 4/5 CAPEX/MSP, Monte Carlo rank stability, regional flip test, Wave 2 NRTL/Pinch closure, and Value-of-Information (VoI) list.
- **Capstone Coach / Critique Mode:** Runs adversarial rubric against a student team's PFD, stream table, or TEA workbook (flagging unpurged inerts, pinched splits, metallurgy/solids omissions, catalog pricing, and unmarketable co-products) without handing over a turnkey design.

## Reference Files and Scripts (MUST Load Before Executing Matching Phase)

- **MUST read `references/anti-bias-and-rubric.md` before Phase 1:** Clean-room subagent prompt firewall, Route Engineering Sheet JSON schema, property provenance tiers, co-product rules, Capstone Coach rubric, and sizing/costing gotchas.
- **Use `scripts/capcost_tea_lib.py` in Phase 2 (Wave 1 TEA):** Deterministic route-blind Turton/CAPCOST sizing, FUG+Souders-Brown columns, and 20-year DCF / 7-year MACRS MSP solver.
- **Use `scripts/wave2_thermo_pinch_lib.py` in Wave 2:** Graduated SI-unit seam validator, NRTL isothermal flash, bounded Wegstein tear-stream solver, and Linnhoff Problem Table Pinch HEN oracle.

## Five Anti-Bias Firewalls (Never Bypass)

1. **Lock Price Deck First:** Save one global `commodity_price_deck.json` (`[low, base, high]` public bulk commodity/utility/waste bands; never lab catalog prices like Sigma-Aldrich) *before* reading route details or costing.
2. **Zero LLM Arithmetic:** Route subagents output only typed JSON engineering sheets (never CAPEX, OPEX, or MSP). Cost every route identically via `scripts/capcost_tea_lib.py`.
3. **Clean-Room Literature:** Forbid subagents from scraping or quoting published production costs (`$/t`) or commercial route rankings; restrict to reaction chemistry, kinetics, phase behavior, metallurgy, and commodity prices.
4. **Symmetric Battery Limits:** Evaluate captive intermediates consistently (full ISBL CAPEX + feedstock, or explicit merchant sub-case). Co-products exceeding 10% of global merchant demand require inside-battery-limits upgrading (e.g., TBA->MTBE) or a documented distress discount.
5. **Blind-Then-Unblind Validation:** Lock and report Ranks 1..N and MC rank probabilities *before* comparing against commercial reality. On divergence, diagnose the missing physical/economic term rather than tuning inputs.

## Token-Efficiency and Loop-Composition Hygiene (Always Enforce)

- **Sandbox-First, ChemCAD-Parity-Last:** Run iterative flash, recycle, and Pinch HEN debugging locally in Python (`scripts/wave2_thermo_pinch_lib.py`) in 1-turn batches; invoke ChemCAD NXT on Muse strictly as a single-shot T0 parity oracle after local convergence.
- **Collapsed 1-Turn Genesis for New Wave 2 Seams:** When crossing a new multi-boundary runtime (e.g., Muse/ChemCAD or Rust-WASM), run `system-genesis-loop` Stages 0 to 2 in a single combined probe + skeleton + chaos script instead of multi-turn chatty handoffs. Bypass Genesis for pure single-runtime Python runs.
- **Zero Speculative Subagents:** Never fan out subagents during deterministic scripting or Genesis. Reserve `discovery-loop` (preferring the Mini 2-lens tier) strictly for an `UNPRIMED` Commercial Pre-Mortem (Wave 1), two-strike convergence walls (Wave 2), or an `UNPRIMED` HAZOP audit (Wave 3), respecting `max_depth: 1, max_handoffs: 1`.
- **Compact JSON Stdout and Wave Session Splits:** Print only 10 to 20 lines of JSON summary to stdout (never dump raw stream tables or long scripts into chat), and start Wave 2 or Wave 3 in a fresh session with a compact JSON handoff when transcript length grows large.

## Workflow Phases

- **Phase 0 (Scope and Price Deck):** Pin target chemical, capacity, operating hours (default 8,000 h/yr), region (default USGC), CEPCI year, WACC (10%), life (20 yr), and hard stops. Lock `commodity_price_deck.json`.
- **Phase 1 (Clean-Room Research, Wave 1):** Load `references/anti-bias-and-rubric.md`. Fan out parallel clean-room subagents: (a) Reaction/Process Spec lens, (b) Thermodynamics/Separation lens (props tagged with provenance tier), and optionally (c) `UNPRIMED` Commercial Pre-Mortem lens. Enforce **Gate 1 (EP1 / Stoichiometry Screen)** to eliminate structurally negative gross margins.
- **Phase 2 (Route-Blind Sizing and TEA, Wave 1):** Run `scripts/capcost_tea_lib.py` identically across all routes (uniform 1.85x P&ID completeness factor; explicit AACE Class 4/5 `+/-30 to 50%` label). Verify corrosion/solids metallurgy (`Ti`, `Hastelloy`, `FRP_Brick`, `Duplex`) and solvent-column heat integration.
- **Phase 3 (Uncertainty, Regional Flip and VoI, Wave 1):** Run 2,000-trial correlated Monte Carlo (price bands, yields, Class 4 CAPEX `-25%/+30%`, and estimated alphas near `1.1 to 1.4`), run a **Regional Flip Test** (USGC vs. NWE vs. East Asia) with fixed physics, unblind against ground truth or student work, and rank the top 2 to 4 **VoI** unknowns.
- **Phase 4 (Rigorous Closure, Pinch HEN and Safety, Waves 2 and 3):** For the winning route(s), run `scripts/wave2_thermo_pinch_lib.py` locally (NRTL/UNIFAC VLE, bounded Wegstein tear closure, Linnhoff Problem Table Pinch HEN), verify T0 parity in ChemCAD/WASM once converged, and close Wave 3 with plantwide control, adversarial HAZOP, and Scope 1 to 3 LCA carbon-price flip analysis.
