// Slice 2 plot tiers (mirror of the shell harness Slice 2 block in
// scripts/build_shell_harness.py, which is the built bundle the gates
// and probe_slice2.py exercise). Tier 2: single 2-Var hero contour with
// (X*, Y*) crosshair and a local color bar ("Fitted to this map").
// Tier 3: synchronized 2x2 array with Variable 3 parked as a muted
// nominal pill. Tier 4: synchronized 2x2 array plus a live Variable 3
// Contour Shifter slider; per-panel color endpoints lock while dragging.
// Adjacent tier transitions animate over 760 ms (inside the locked
// 640-880 ms band) in PFD-plot lockstep, and grid rendering progresses
// 5x5 -> 10x10 -> 15x15 off the main thread.
export const SLICE2_TRANSITION_MS = 760;
export const SLICE2_GRID_STAGES = ["5x5", "10x10", "15x15"] as const;
export const PLOT_TIERS = [1, 2, 3, 4] as const;
export function slice2TierLabel(tier: number): string {
  return tier === 2 ? "Tier 2 (2-Var Hero)" : tier === 3 ? "Tier 3 (2-Var Array)" : tier === 4 ? "Tier 4 (3-Var Dynamic)" : "Tier 1 (1-Var)";
}

// Slice 3 (Track A): Tier 5 strategic strip (1x3 x 2x2) and Tier 6
// boardroom/PhD matrix (3x3 x 2x2) share ONE locked global color scale.
export const SLICE3_PLOT_TIERS = [1, 2, 3, 4, 5, 6] as const;
export const TIER6_GLOBAL_SCALE_TEXT = "Global scale: all 9 cases" as const;
export const GLOBAL_COLOR_RANGE = { min: 220, max: 310 } as const;
export function slice3TierLabel(tier: number): string {
  return tier === 5 ? "Tier 5 (4-Var Strategic Strip)" : tier === 6 ? "Tier 6 (5-Var Boardroom / PhD Matrix)" : slice2TierLabel(tier);
}
