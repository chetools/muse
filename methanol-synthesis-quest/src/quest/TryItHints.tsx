import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { tryItYourself } from "./questRunner";
export interface TryItHintsProps {
  pathId: string;
  layer?: "surface" | "intermediate" | "deep_math";
  hintLevel: number;
  onShowMe?: () => void;
  onHint?: (level: number) => void;
  showMeDone?: boolean;
}
// Try It Yourself panel, decoupled from guided playback: the prompt is
// the committed Agent 4 try_it_yourself prompt for the quest. Nudge 1
// appears after 30 s idle and nudge 2 after 60 s cumulative idle
// (HintLadderController owns the timing); the Show Me step is opt-in
// only, shown when the learner presses its button.
export function TryItHints(props: TryItHintsProps) {
  const layer = props.layer ?? "surface";
  const tiy: any = tryItYourself(props.pathId);
  const ladder: any = ((microcopy as any).stuck_hint_ladders.quests ?? {})[props.pathId];
  if (!tiy || !ladder) return null;
  return (
    <section data-testid="try-it-panel" className="msq-try-it">
      <h2>{(microcopy as any).shell_chrome.quest_controls.try_it_yourself}</h2>
      <p data-testid="try-it-prompt">{tiy.prompt}</p>
      <p className="hint-btns"><button type="button" data-testid="hint-btn-1" onClick={() => props.onHint && props.onHint(1)}>Hint 1</button><button type="button" data-testid="hint-btn-2" onClick={() => props.onHint && props.onHint(2)}>Hint 2</button><button type="button" data-testid="hint-btn-3" onClick={() => props.onHint && props.onHint(3)}>Hint 3</button></p>
      {props.hintLevel >= 1 ? <p data-testid="hint-nudge-1">{ladder.nudge_1_orient[layer]}</p> : null}
      {props.hintLevel >= 2 ? <p data-testid="hint-nudge-2">{ladder.nudge_2_limit_clue[layer]}</p> : null}
      {props.hintLevel >= 2 && !props.showMeDone ? <button data-testid="hint-show-me" onClick={props.onShowMe}>{ladder.nudge_3_show_me.button_label}</button> : null}
      {props.showMeDone ? <p data-testid="hint-show-me-prompt">{ladder.nudge_3_show_me.post_animation_prompt[layer]}</p> : null}
    </section>
  );
}
export default TryItHints;
