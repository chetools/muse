import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import agent4 from "../data/MSQ_Agent4_Learning_Paths_and_Scripts.json";
import { countChunks, countWords, dwellSecondsAtSpeed, Tier } from "./dwell";
export interface QuestBeat { id: string; tier: Tier; wordCount: number; novelChunks: number; script: string; beatNumber: number; beatName: string; workbenchTab: string; }
export function beatDwellSec(beat: QuestBeat, speed: number = 1): number { return dwellSecondsAtSpeed(beat.tier, beat.wordCount, beat.novelChunks, speed); }
export function hintLadder(beatId: string): unknown { const ladders: any = (microcopy as any).stuck_hint_ladders; return ladders ? ladders[beatId] ?? null : null; }
export const questControls: any = (microcopy as any).shell_chrome.quest_controls;
export function questBeats(pathId: string, tier: Tier): QuestBeat[] {
  const tiers: any = (agent4 as any).paths_by_tier;
  for (const key of Object.keys(tiers)) {
    const path = tiers[key][pathId];
    if (path) return (path.beats as any[]).map((b) => ({ id: pathId + "-B" + b.beat_number, tier, wordCount: countWords(b.script), novelChunks: countChunks(b.script), script: resolveTokens(b.script), beatNumber: b.beat_number, beatName: b.beat_name, workbenchTab: b.workbench_tab }));
  }
  return [];
}
export function resolveTokens(s: string): string { return s.replace(/\[(unit|sol|stream|eq):([^\]]+)\]/g, "$2"); }
export function tryItYourself(pathId: string): any {
  const tiers: any = (agent4 as any).paths_by_tier;
  for (const key of Object.keys(tiers)) { const path = tiers[key][pathId]; if (path) return path.try_it_yourself; }
  return null;
}
// Monotonic playback generation. Every learner interrupt (slider drag,
// PFD select, tab switch, quest switch, reset) increments the
// generation, cancels pending timers and animation frames, aborts any
// in-flight sweep through the registered abort hook, and auto-pauses
// guided play until Resume Guided Play is pressed.
export const INTERRUPT_KINDS: string[] = ["SLIDER_DRAG", "PFD_SELECT", "TAB_SWITCH", "QUEST_SWITCH", "RESET"];
export class PlaybackController {
  generation = 0;
  playing = false;
  autoPaused = false;
  speed = 1;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private frames: number[] = [];
  onAbortSweep: (() => void) | null = null;
  onChange: (() => void) | null = null;
  private emit(): void { if (this.onChange) this.onChange(); }
  schedule(fn: () => void, delayMs: number): void {
    const gen = this.generation;
    const startedAt = performance.now();
    const fire = () => {
      if (gen !== this.generation || !this.playing || this.autoPaused) return;
      const elapsedMs = performance.now() - startedAt;
      if (elapsedMs < delayMs - 20) { const t2 = setTimeout(fire, delayMs - elapsedMs); this.timers.push(t2); return; }
      fn();
    };
    const t = setTimeout(fire, delayMs);
    this.timers.push(t);
  }
  scheduleFrame(fn: () => void): void {
    const gen = this.generation;
    const id = requestAnimationFrame(() => { if (gen === this.generation && this.playing && !this.autoPaused) fn(); });
    this.frames.push(id);
  }
  private cancelPending(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    for (const f of this.frames) cancelAnimationFrame(f);
    this.frames = [];
    if (this.onAbortSweep) this.onAbortSweep();
  }
  play(): void { this.playing = true; this.autoPaused = false; this.emit(); }
  pause(): void { this.playing = false; this.emit(); }
  interrupt(kind: string): number {
    if (!INTERRUPT_KINDS.includes(kind)) return this.generation;
    this.generation += 1;
    this.cancelPending();
    if (this.playing) { this.playing = false; this.autoPaused = true; }
    this.emit();
    return this.generation;
  }
  resume(): void { if (this.autoPaused) { this.autoPaused = false; this.playing = true; } this.emit(); }
  setSpeed(speed: number): void { this.speed = speed; this.emit(); }
}
// Decoupled Try It Yourself hint ladder: nudge 1 after 30 s idle,
// nudge 2 after 60 s cumulative idle, nudge 3 (Show Me) is opt-in only
// and is never auto-shown. Timing values come from the committed
// stuck_hint_ladders.timing block.
export class HintLadderController {
  level = 0;
  private idleSec = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  onChange: (() => void) | null = null;
  readonly nudge1Sec: number = ((microcopy as any).stuck_hint_ladders.timing.nudge_1_idle_sec as number) ?? 30;
  readonly nudge2Sec: number = ((microcopy as any).stuck_hint_ladders.timing.nudge_2_cumulative_idle_sec as number) ?? 60;
  start(): void {
    this.stop();
    this.timer = setInterval(() => {
      this.idleSec += 1;
      const next = this.idleSec >= this.nudge2Sec ? 2 : this.idleSec >= this.nudge1Sec ? 1 : 0;
      if (next !== this.level) { this.level = next; if (this.onChange) this.onChange(); }
    }, 1000);
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  activity(): void { this.idleSec = 0; if (this.level !== 0) { this.level = 0; if (this.onChange) this.onChange(); } }
  showMe(): number { this.level = 3; if (this.onChange) this.onChange(); return this.level; }
}
