# Advanced Mode Cleanup & Live Audit Handoff (v2.1.2)

- **Target repo / worktree:** `~/workspace/wt-eo-redesign` (`feat/eo-redesign`)
- **Target version label:** `v2.1.2` (update `#build-version` in `eo_sim/workbench/index.html` line 1878, keeping the 7-char Git SHA alongside it)
- **Scope:** Only the **remaining unfixed items** plus a full **live browser audit** using standard `meta-planning-harness` + `browser-ux-audit-loop`. Previously completed items from `EO_CORRECTIONS_V5.md` are excluded here (only smoke-checked during the live audit).

---

## Part 1: Remaining Code Fixes Before Running the Audit

### 1. Set Masthead Version Label to `v2.1.2`
- **File:** `eo_sim/workbench/index.html` (line 1878, `#build-version`)
- **Action:** Change the dotted version label to **`v2.1.2`** next to the 7-char commit SHA and `About & Build`. Do not bump it again unless explicitly instructed.

### 2. Remove `KEY OPERATING LEVERS` and `KEY CALCULATED VARIABLES` Buckets
- **File:** `eo_sim/workbench/eo-studio.js` (lines 40, 60, 2234, 2273)
- **Problem:** Pulling `KEY_SPECIFIED_IDS` / `KEY_CALCULATED_IDS` out into a separate top section belongs only to Guided Mode. In Advanced Mode, it splits up streams and units (for example, pulling `s07.F` out of `STREAM S-07` so it sits stranded under `KEY OPERATING LEVERS (1)` while the rest of `S-07` sits underneath `STREAM S-07 (9)`).
- **Action:** Remove both `KEY OPERATING LEVERS` and `KEY CALCULATED VARIABLES` groupings in Advanced Mode. Every variable is simply **Specified** or **Calculated** inside its own unit / stream / stage group.

### 3. Remove Both Redundant Bottom Column Docks (`#eo-left-dock` and `#eo-right-dock`)
- **File:** `eo_sim/workbench/eo-studio.js` (lines 1461, 1490, 2508–2509, and associated CSS in `styles/eo-studio.css`)
- **Problem:** The bottom docks showing `"RELEASE SPECIFIED (LEFT)"`, `"Select a specified var..."`, `"SPECIFY CALCULATED (RIGHT)"`, `"Active: ..."`, and duplicate `Undo` / `Revert to Base` buttons duplicate the **Applied Changes** strip (which already owns `Undo Last` and `Revert to Base`) and waste vertical space.
- **Action:** Remove both `#eo-left-dock` and `#eo-right-dock` so both variable lists extend cleanly to the bottom of the column.

### 4. Smoke-Check Just-Applied PFD Highlight Fix
- **File:** `eo_sim/workbench/eo-studio.js` (already patched locally; verify live after reload/deploy)
- Confirm on entry to Advanced Mode:
  - **Zero** blue `.highlighted` glow on `R-403` (Guided Mode still highlights `R-403` as normal).
  - Clicking any unit or stream on the PFD highlights that exact unit/stream in teal (`.eo-pfd-hover`).
  - Clicking `×` on the entity filter chip clears the PFD highlight immediately.

---

## Part 2: Recommended Audit Framework (`meta-planning-harness` + `browser-ux-audit-loop`)

Use **both together** (standard `meta-planning-harness` protocol wrapping `browser-ux-audit-loop`):
- **`browser-ux-audit-loop`** executes the live browser verification: blind exhaustive surface crawl, 4 universal DOM invariants, console/network check, `1280×720` and `1440×900` screenshots, and Cold-Reader UI-string gate.
- **`meta-planning-harness`** keeps the audit disciplined and honest: standard verification loop, deterministic reducer, blind sign-off, and coverage-honest exit report.

### Tailored Critique Personas for Advanced Mode

Run the standard `meta-planning-harness` critique with these **two explicit lenses** (everything else in the harness stays standard):

1. **Experienced Plant Operator / Process Engineer**
   - Can I immediately read all three PFD sections and understand which unit/stream is selected?
   - Are variables grouped cleanly by unit, stream, and column stage (zero split streams, zero arbitrary "Key" buckets, all 60 `T-402` stages reachable)?
   - Are `IOW` / `SOL` limits and on-demand `Equations` accurate and clear?
   - Is swap history + undo/revert clear, safe (`DOF = 0`), and free of jargon (`No breakpoint`, `OUT`/`IN`, `M` vs `Calculated`)?
   - Are default base-scenario plots informative (no flat/blank zero-contour grids)?

2. **Senior UI/UX Expert**
   - Zero redundant/duplicate controls (no leftover bottom docks, duplicate `Undo`/`Revert`, `P1–P4` dropdowns, `Edit` links, or dev buttons).
   - Zero visual defects across `1280×720` and `1440×900` (equal 3×3 tile dimensions, clean non-overlapping tick labels, zero vertical/horizontal clipping, zero stale highlight glows).
   - Consistent direct manipulation everywhere: **inline click-to-edit numeric stops** (non-negotiable invariant in `preference-kernel/SKILL.md`), drag-and-drop onto `X` / `Y` / `Slice` (Specified-only guard) and plots, left-click drag from anywhere inside floating pop-ups, and working vertical/horizontal resizable splitters.
   - Clean Cold-Reader scan of every visible label, button, badge, and tooltip.

---

## Paste-Ready Prompt for New Chat Session

```text
Read eo_sim/docs/inverse-breakpoint/EO_AUDIT_AND_FIX_V2.1.2.md in ~/workspace/wt-eo-redesign (branch feat/eo-redesign).

1. Check git status first (keep existing uncommitted work intact).
2. Implement Part 1 completely:
   - Set the masthead version label (#build-version) to v2.1.2 next to the 7-char Git SHA.
   - Remove the KEY OPERATING LEVERS / KEY CALCULATED VARIABLES buckets (KEY_SPECIFIED_IDS / KEY_CALCULATED_IDS) in Advanced Mode so every variable stays cleanly inside its own unit/stream/stage group (no split streams like s07.F pulled out of STREAM S-07).
   - Remove both redundant bottom column docks (#eo-left-dock and #eo-right-dock) and their duplicate Undo / Revert to Base buttons (Applied Changes already owns those).
   - Confirm the just-applied PFD highlight fix works live (zero .highlighted glow on R-403 on entry to Advanced Mode; clicking any other unit/stream highlights it in teal and clearing the filter chip clears the glow).
3. Run a full live audit using standard meta-planning-harness + browser-ux-audit-loop (1280x720 and 1440x900 screenshots, DOM invariants, console/network errors, Cold-Reader UI-string gate).
   - Critique strictly through two personas: (a) Experienced Plant Operator / Process Engineer, and (b) Senior UI/UX Expert.
   - Look for any sibling redundant chrome, stale glows, split/missing data, flat plots, unequal grid tiles, or tick overlaps.
   - Fix all P0/P1 findings directly, re-verify live, and report a coverage-honest exit summary with a clickable preview URL.
```
