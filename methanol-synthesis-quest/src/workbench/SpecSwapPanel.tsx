// Slice 2 specification swaps, live DOF and Dulmage-Mendelsohn surface
// (mirror of the shell harness Slice 2 block). Swapping a Fixed
// specification with a Calculated variable keeps the Fixed count at
// 114, so DOF stays 0 (776 variables - 662 equations - 114 Fixed).
// Fixing both T-402 purity and reflux ratio over-specifies the T-402
// block: the swap stays visible, a STRUCTURAL_CONFLICT banner offers
// the 1-tap Undo Last Swap button, and Tabs 2 and 4 freeze at their
// Last Valid state until the undo runs.
export const EO_TOTALS = { variables: 776, equations: 662, fixed: 114 } as const;
export function dofText(): string {
  return "DOF: 0 (776 variables - 662 equations - 114 Fixed)";
}
export const UNDO_LABEL = "1-tap Undo Last Swap";
