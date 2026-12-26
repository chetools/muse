# PLOT_AND_EO_PARITY_CONTRACT — Methanol Synthesis Quest (v1.2.0)

Status: LOCKED (Non-Negotiable Brainstorming Core: 5-Fixed-Variable / 6-Tier Plot Matrix, Bidirectional Collapse/Unfold, PFD-Plot Lockstep & Full Original EO Parity)
Effective: 2026-12-26
Authoritative Sources: `MSQ_Master_Scenario_Playbook_StandardTerms.md` (Parts 1–5, 20 Scenarios `S1-01..S5-04`), `Master Spec S8` (Items 5–10, 14–20), `contracts/sizing_engine.locked.js`, `contracts/sol_bindings.locked.json`, `Methanol EO P24 & P25 Approved Copy`.

## 1. Universal 5-Fixed-Variable / 6-Tier Nested Plot Architecture (PASS/FAIL)
Sweeping 1 to 5 Fixed (Specified) variables generates live sensitivity plots of Calculated (Free) variables (parametric X-vs-Y only — zero dead-time wall-clock X-axis):
- **2 Outer Discrete Fixed Variables (`3x3` outer matrix: Low / Mid / High rows x columns)**
- **Variable 3 (Live Contour Shifter):** 1 continuous slider docked beneath the grid morphing all active contour maps and safety fences in unison
- **Inner `X` and `Y` Continuous Fixed Variables** plotted inside synchronized `2x2` multi-output maps (up to 36 mini-plots in Tier 6)

Exact 6-Tier Ladder:
1. **Tier 1 (`1-Var`, `S1-01..S1-03`):** 1D Sensitivity Curve + **9-Output Plant-Wide Calculated Readout Strip** below (`Gross Margin $/hr`, `Single-Pass Conv %`, `Hot-Spot C`, `Purge Loss $/hr`, `R-403 Steam Credit`, `C-404 Power MW`, `T-402 Steam $/hr`, `Loop Inerts mol%`, `Catalyst Life / Spec`).
2. **Tier 2 (`2-Var` Hero):** Focused single contour map with `(X*, Y*)` crosshair, direct inline safety fence tags, and local color-bar toggle (`"Fitted to this map"`).
3. **Tier 3 (`2-Var` Array, `S2-01..S2-05`):** Synchronized `2x2` multi-output array with Variable 3 parked as a muted nominal pill badge.
4. **Tier 4 (`3-Var` Dynamic, `S3-01..S3-05`):** Synchronized `2x2` array + live **Variable 3 Contour Shifter** slider below; per-panel color endpoints lock while dragging.
5. **Tier 5 (`4-Var` Strategic Strip, `S4-01..S4-03`):** `1x3 x 2x2` (1 Outer Discrete Low/Mid/High strip x `2x2` inner maps + Variable 3 slider) on **one locked shared global color bar**.
6. **Tier 6 (`5-Var` Boardroom / PhD Matrix, `S5-01..S5-04`):** `3x3 x 2x2` (2 Outer Discrete variables x `2x2` inner maps + Variable 3 slider controlling all 9 cells in unison) strictly locked to **one shared global color scale** (`"Global scale: all 9 cases"`, local scale forbidden at Tier 6).

## 2. Bidirectional Collapse (`6 -> 1`) & Unfold (`1 -> 6`) Choreography (PASS/FAIL)
- Every adjacent tier transition (`6<->5`, `5<->4`, `4<->3`, `3<->2`, `2<->1`) animates smoothly (`640–880 ms`, soft settle, zero teleporting, one new dimension per click):
  - **Operating-Point Continuity:** Active `(X*, Y*, Var3*)` crosshair stays preserved across all 6 tiers (projecting to a vertical 1D slice marker at Tier 1 and echoing across sibling cells at Tiers 3–6).
  - **Color-Bar Honesty:** Never re-range color silently; lock shared global scale at Tiers 5–6, lock per-panel range while dragging Variable 3 at Tier 4, and show an explicit `"Local Scale / Fitted to this map"` badge whenever unlocked at Tiers 2–3.
  - **Always-On Safety & Money Anchors:** Red solid fences (300 C sintering, 10% C-404 surge), amber dashed fences (270 C warning, 80–85% T-402 flood, SN 2.00, 99.85 wt% Grade AA), and upper-right tabular-numeral `$/hr` margin badge persist across every tier.

## 3. PFD-Plot Alternation & Lockstep Mirroring (PASS/FAIL)
- The left-hand PFD and right-hand 6-tier plot stage alternate in lockstep through the **6-Beat cadence** (`Process Basics -> Fixed vs. Calculated -> Parametric Sweep -> Safety & Limits -> Commercial Relevance -> Sizing & Economics`).
- Clicking any point on any sensitivity curve or contour map snaps the left-hand PFD to that exact operating state.
- Collapsing/unfolding the plot tier mirrors the PFD in the same `600–900 ms` beat (Tiers 6–5 full commercial boundary -> Tiers 4–3 synthesis loop & separation -> Tier 2 focused hero unit -> Tier 1 compact one-pass flowsheet).

## 4. Full Uncompromised Original Methanol EO Explorer Parity (`4th-Year` & `PhD`) (PASS/FAIL)
- A learner progressing from `Grade 12 -> 2nd-Year -> 4th-Year -> PhD` MUST graduate into the **complete, uncompromised power of the original `eo_sim/web/` Methanol EO Explorer** inside `[data-zone="eo-native-workbench"]` (plus 1-click Full EO Mode on the same live state):
  - Direct click-to-Fix / Free (`Specification Swap`) on any of the **114 base Fixed specifications** across all **776 variables / 662 equations**.
  - Full 46-stream & 31-unit property tables, live DOF counter, and Dulmage-Mendelsohn structural conflict decomposition (`STRUCTURAL_CONFLICT`, `ILL_CONDITIONED` $\kappa(J) \ge 10^7$, `TURNING_POINT_FOLD` with pseudo-arclength continuation).
  - Rigorous T-402 60-stage NRTL MESH column controls (including adjustable discrete stage count `(N, N_feed)` section-wise warm start, real-VLE non-blocking advisory sidecar, slack restoration, McCabe-Thiele inset, and T-401 condenser/light-gas bounds per `P25 Approved Copy`).
  - Thermo model / EOS / BIP audit controls, FEHE pinch diagnostics, and live `contracts/sizing_engine.locked.js` Turton CAPCOST + equation trace (`Design Mode` vs. `Rating Mode`, Rating Mode monotonicity & NaN/domain guards, damped Newton + bisection `calcIRR`, `scale_extrapolation_warning` above `A_max`) wired as a live TAC objective function at `PhD` tier.
