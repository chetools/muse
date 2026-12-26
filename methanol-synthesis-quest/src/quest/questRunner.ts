import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { dwellSeconds, Tier } from "./dwell";
export interface QuestBeat { id: string; tier: Tier; wordCount: number; novelChunks: number; }
export function beatDwellSec(beat: QuestBeat): number { return dwellSeconds(beat.tier, beat.wordCount, beat.novelChunks); }
export function hintLadder(beatId: string): unknown { const ladders: any = (microcopy as any).stuck_hint_ladders; return ladders ? ladders[beatId] ?? null : null; }
export const questControls: any = (microcopy as any).shell_chrome.quest_controls;
