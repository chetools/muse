import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
export function QuestBar() { const q: any = (microcopy as any).shell_chrome.quest_controls;
  return (<footer data-testid="msq-quest-bar" className="msq-quest-bar">
    <button>{q.play}</button><button>{q.pause}</button><button>{q.step_back}</button><button>{q.step_next}</button><button>{q.replay_beat}</button></footer>); }
export default QuestBar;
