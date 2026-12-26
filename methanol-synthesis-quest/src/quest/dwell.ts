// Pacing dwell, from audit/objectives.yaml pacing_contract:
// dwell = max(6.0, t_orient + (word_count / WPM_tier) * 60 + novel_chunks * t_chunk_sec + t_visual_settle)
export type Tier = "grade_12" | "year_2" | "year_4" | "phd";
export const TIER_PACING: Record<Tier, { wpm: number; tOrientSec: number; tChunkSec: number; tVisualSettleSec: number }> = {
  grade_12: { wpm: 150, tOrientSec: 1.5, tChunkSec: 2.5, tVisualSettleSec: 1.8 },
  year_2: { wpm: 175, tOrientSec: 1.2, tChunkSec: 1.8, tVisualSettleSec: 1.5 },
  year_4: { wpm: 200, tOrientSec: 1.0, tChunkSec: 1.0, tVisualSettleSec: 1.2 },
  phd: { wpm: 200, tOrientSec: 1.0, tChunkSec: 1.0, tVisualSettleSec: 1.2 },
};
export const DWELL_FLOOR_SEC = 6.0;
export function dwellSeconds(tier: Tier, wordCount: number, novelChunks: number): number {
  const p = TIER_PACING[tier];
  return Math.max(DWELL_FLOOR_SEC, p.tOrientSec + (wordCount / p.wpm) * 60 + novelChunks * p.tChunkSec + p.tVisualSettleSec);
}
