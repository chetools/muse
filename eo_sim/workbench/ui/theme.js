// Canvas plot theme tokens (light/dark), read at draw time so a
// theme toggle + redraw recolors plots without recomputing grids.
export function plotTheme() {
  const dark = typeof document !== "undefined" &&
    document.documentElement.dataset.theme === "dark";
  if (dark) {
    return {
      bg: "#161c26", grid: "#263042", axis: "#5b6b82", label: "#a7b4c6",
      blue: "#5b9dff", contourA: "#93c5fd", contourB: "#a7b4c6",
      labelBg: "rgba(22,28,38,0.92)", labelInkA: "#dbeafe", labelInkB: "#c4d0e0",
      bad: "#f87171", warn: "#fbbf24",
      badBg: "rgba(90,20,20,0.88)", warnBg: "rgba(90,55,8,0.88)",
      badInk: "#fecaca", warnInk: "#fde68a",
      fenceBad: "rgba(248,113,113,0.16)", fenceWarn: "rgba(251,191,36,0.16)",
      empty: "#263042", emptyLine: "#5b6b82",
      cross: "rgba(230,237,247,0.75)", crossBlue: "rgba(91,157,255,0.65)",
      dotRing: "#161c26"
    };
  }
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

