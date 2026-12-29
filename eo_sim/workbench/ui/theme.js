// Canvas plot theme tokens (light-only canonical theme), read at
// draw time so plots recolor without recomputing grids.
export function plotTheme() {
  return {
    bg: "#ffffff", grid: "#edf2f7", axis: "#94a3b8", label: "#475569",
    blue: "#1456c8", contourA: "#1e3a8a", contourB: "#475569",
    labelBg: "rgba(255,255,255,0.92)", labelInkA: "#0f2966", labelInkB: "#334155",
    bad: "#dc2626", warn: "#d97706",
    badBg: "rgba(251,236,236,0.96)", warnBg: "rgba(253,240,224,0.96)",
    badInk: "#991b1b", warnInk: "#92400e",
    fenceBad: "rgba(220,38,38,0.13)", fenceWarn: "rgba(245,158,11,0.13)",
    empty: "#e2e8f0", emptyLine: "#64748b",
    cross: "rgba(15,23,42,0.72)", crossBlue: "rgba(20,86,200,0.55)",
    dotRing: "#ffffff"
  };
}

