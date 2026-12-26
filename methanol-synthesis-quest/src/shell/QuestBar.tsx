import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { PLAYBACK_SPEEDS } from "../quest/dwell";
export interface QuestBarProps {
  autoPaused?: boolean;
  onResume?: () => void;
  onPlay?: () => void;
  onPause?: () => void;
  onBack?: () => void;
  onNext?: () => void;
  onReplay?: () => void;
  speed?: number;
  onSpeedChange?: (speed: number) => void;
  beatLabel?: string;
  dwellSec?: number;
  generation?: number;
  onTryIt?: () => void;
}
// Flex-docked quest bar: its height is capped at 124 px at 1024x768 by
// shell.css. Resume Guided Play appears only after an interrupt has
// auto-paused playback.
export function QuestBar(props: QuestBarProps) {
  const q: any = (microcopy as any).shell_chrome.quest_controls;
  return (
    <footer data-testid="msq-quest-bar" className="msq-quest-bar">
      <button onClick={props.onPlay}>{q.play}</button>
      <button onClick={props.onPause}>{q.pause}</button>
      <button onClick={props.onBack}>{q.step_back}</button>
      <button onClick={props.onNext}>{q.step_next}</button>
      <button onClick={props.onReplay}>{q.replay_beat}</button>
      {props.autoPaused ? <button data-testid="quest-resume" onClick={props.onResume}>{q.resume_guided}</button> : null}
      <button data-testid="quest-try-it" onClick={props.onTryIt}>{q.try_it_yourself}</button>
      <span data-testid="quest-beat-label">{props.beatLabel ?? ""}</span>
      <span data-testid="quest-dwell">{props.dwellSec !== undefined ? props.dwellSec.toFixed(1) : ""}</span>
      <span data-testid="quest-gen" className="quest-gen-hidden" aria-hidden="true">{props.generation ?? 0}</span>
      <span className="msq-speed-group">
        {PLAYBACK_SPEEDS.map((s) => (
          <button key={s} data-testid={"quest-speed-" + s} aria-pressed={props.speed === s} onClick={() => props.onSpeedChange && props.onSpeedChange(s)}>{s + "x"}</button>
        ))}
      </span>
    </footer>
  );
}
export default QuestBar;
