import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
// Hover and touch clues: text comes only from the committed microcopy
// hover_clues. Surface clues are capped at max_clue_words (20) words;
// the popover opens after a 350 ms hover delay on fine pointers.
export const CLUE_DELAY_MS = 350;
export const MAX_CLUE_WORDS: number = ((microcopy as any).max_clue_words as number) ?? 20;
export type ClueLayer = "surface" | "intermediate" | "deep_math";
export function clueText(kind: "units" | "controls" | "sol_lines", id: string, layer: ClueLayer = "surface"): string | null {
  const all: any = (microcopy as any).hover_clues;
  const entry = all && all[kind] ? all[kind][id] : null;
  if (!entry) return null;
  const text: string = entry[layer] ?? entry.surface ?? "";
  if (layer === "surface" && text.trim().split(/\s+/).filter(Boolean).length > MAX_CLUE_WORDS) return null;
  return text;
}
export function unitClue(tag: string, layer: ClueLayer = "surface"): string | null { return clueText("units", tag, layer); }
