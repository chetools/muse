import { useMemo, useRef, useState } from "react";
import microcopy from "./data/MSQ_UI_Microcopy_and_Hints.json";
import agent4 from "./data/MSQ_Agent4_Learning_Paths_and_Scripts.json";
import { TopBar } from "./shell/TopBar";
import { QuestBar } from "./shell/QuestBar";
import { WorkbenchTabs } from "./shell/WorkbenchTabs";
import { ViewportGate } from "./shell/ViewportGate";
import { LandingChooser } from "./shell/LandingChooser";
import { Clue } from "./shell/Clue";
import { PfdScopeView } from "./pfd/PfdScopeView";
import type { PfdScopeId } from "./pfd/pfdScopes";
import { Tab1Specs } from "./workbench/Tab1Specs";
import { Tab2Plots } from "./workbench/Tab2Plots";
import { Tab3Safety } from "./workbench/Tab3Safety";
import { Tab4Sizing } from "./workbench/Tab4Sizing";
import { calculatedForTDrum, T_DRUM_NOMINAL_C } from "./solver/sweepModel";
import { SolverBridge } from "./solver/solverBridge";
import { RealEOSolverAdapter } from "./solver/realEoSolverAdapter";
import { RealEoPanel } from "./workbench/RealEoPanel";
import { beatDwellSec, HintLadderController, PlaybackController, questBeats } from "./quest/questRunner";
import { TryItHints } from "./quest/TryItHints";
import "./shell/shell.css";
// App shell for Slice 1. Landing shows the 4-card chooser; guided mode
// runs the 6-Beat Quest for the chosen tier (Grade 12 runs G12-01);
// Free Explore opens the workbench directly. Every learner interrupt
// (slider drag, PFD select, tab switch, quest switch, reset) goes
// through PlaybackController.interrupt, which increments the playback
// generation, cancels timers and frames, aborts the sweep through the
// bridge, and auto-pauses until Resume Guided Play is pressed. Tabs 3
// and 4 stay preview cards during the early guided beats.
const TIER_FOR_PATH: Record<string, "grade_12" | "year_2" | "year_4" | "phd"> = { grade_12: "grade_12", year_2: "year_2", year_4: "year_4", phd: "phd" };
export function App() {
  const c: any = microcopy as any;
  const [screen, setScreen] = useState<"landing" | "workbench">("landing");
  const [mode, setMode] = useState<"guided" | "free">("guided");
  const [tierKey, setTierKey] = useState<string>("grade_12");
  const [pathId, setPathId] = useState<string>("G12-01");
  const [beatIdx, setBeatIdx] = useState<number>(0);
  const [scope, setScope] = useState<PfdScopeId>("scope_a_one_pass");
  const [selectedTag, setSelectedTag] = useState<string>("R-403");
  const [tDrum, setTDrum] = useState<number>(T_DRUM_NOMINAL_C);
  const [activeTab, setActiveTab] = useState<string>("msq-tab-specs");
  const [showTryIt, setShowTryIt] = useState<boolean>(false);
  const [hintLevel, setHintLevel] = useState<number>(0);
  const [showMeDone, setShowMeDone] = useState<boolean>(false);
  const [, setTick] = useState<number>(0);
  const controllerRef = useRef<PlaybackController | null>(null);
  const hintsRef = useRef<HintLadderController | null>(null);
  const bridgeRef = useRef<SolverBridge | null>(null);
  const adapterRef = useRef<RealEOSolverAdapter | null>(null);
  if (!adapterRef.current) adapterRef.current = new RealEOSolverAdapter();
  if (!controllerRef.current) {
    const ctl = new PlaybackController();
    ctl.onChange = () => setTick((n) => n + 1);
    ctl.onAbortSweep = () => { if (bridgeRef.current) bridgeRef.current.cancelAll(); };
    controllerRef.current = ctl;
  }
  if (!hintsRef.current) {
    const h = new HintLadderController();
    h.onChange = () => setHintLevel(h.level);
    hintsRef.current = h;
  }
  const ctl = controllerRef.current;
  const tier = TIER_FOR_PATH[tierKey] ?? "grade_12";
  const beats = useMemo(() => questBeats(pathId, tier), [pathId, tier]);
  const beat = beats[Math.min(beatIdx, Math.max(0, beats.length - 1))];
  const calc = calculatedForTDrum(tDrum);
  const interrupt = (kind: string) => { ctl.interrupt(kind); hintsRef.current?.activity(); };
  const startQuest = (key: string, path: string) => {
    setTierKey(key); setPathId(path); setBeatIdx(0); setMode("guided"); setScreen("workbench");
    setScope("scope_a_one_pass"); setActiveTab("msq-tab-specs"); ctl.play();
  };
  const freeExplore = (key: string) => { setTierKey(key); setMode("free"); setScreen("workbench"); };
  const reset = () => { interrupt("RESET"); setTDrum(T_DRUM_NOMINAL_C); setBeatIdx(0); setScope("scope_a_one_pass"); setSelectedTag("R-403"); };
  const tab3Preview = mode === "guided" && beatIdx < 3;
  const tab4Preview = mode === "guided" && beatIdx < 5;
  const pathMeta: any = (agent4 as any).paths_by_tier[tierKey]?.[pathId];
  return (
    <div className="msq-shell">
      <ViewportGate />
      {screen === "landing" ? <LandingChooser onStartQuest={startQuest} onFreeExplore={freeExplore} /> : null}
      {screen === "workbench" ? (
        <div>
          <TopBar mode={mode} solverStatus={c.shell_chrome.top_bar.solver_status.ok.full} boundaryBadge={c.shell_chrome.boundary_tear_badges[scope]} />
          <div onClickCapture={() => ctl.interrupt("TAB_SWITCH")}>
            <WorkbenchTabs active={activeTab} />
          </div>
          <main className="msq-workbench">
            <PfdScopeView scope={scope} selectedTag={selectedTag}
              calculated={{ "R403.T_hotspot": calc.tHotspotC }}
              kpiByTag={{ "R-403": { value: calc.tHotspotC.toFixed(1), unit: "C" } }}
              onScopeChange={(s) => { setScope(s); interrupt("QUEST_SWITCH"); }}
              onSelectUnit={(tag) => { setSelectedTag(tag); interrupt("PFD_SELECT"); }} />
            <Clue tag={selectedTag} />
            {activeTab === "msq-tab-specs" ? <Tab1Specs selectedTag={selectedTag} tDrumC={tDrum} calculated={calc} onTDrumChange={(v) => { setTDrum(v); }} onInterrupt={interrupt} /> : null}
            {activeTab === "msq-tab-specs" ? <RealEoPanel adapter={adapterRef.current} /> : null}
            {activeTab === "msq-tab-plots" ? <Tab2Plots tDrumC={tDrum} calculated={calc} onSelectPoint={(v) => setTDrum(v)} onInterrupt={interrupt} /> : null}
            {activeTab === "msq-tab-safety" ? (tab3Preview
              ? <section data-testid="tab3-preview-card"><h2>{c.shell_chrome.workbench_tabs.tab_3.full}</h2><p>{pathMeta ? pathMeta.title : ""}</p></section>
              : <Tab3Safety />) : null}
            {activeTab === "msq-tab-sizing" ? (tab4Preview
              ? <section data-testid="tab4-preview-card"><h2>{c.shell_chrome.workbench_tabs.tab_4.full}</h2><p>{pathMeta ? pathMeta.title : ""}</p></section>
              : <Tab4Sizing />) : null}
            {beat ? <p data-testid="quest-beat-script">{beat.script}</p> : null}
            {showTryIt ? <TryItHints pathId={pathId} hintLevel={hintLevel} showMeDone={showMeDone} onShowMe={() => { hintsRef.current?.showMe(); const target: any = (microcopy as any).stuck_hint_ladders.quests[pathId]; if (target) setTDrum(target.nudge_3_show_me.animation_target.value); setShowMeDone(true); }} /> : null}
          </main>
          {mode === "guided" ? <QuestBar autoPaused={ctl.autoPaused} generation={ctl.generation} speed={ctl.speed}
            beatLabel={beat ? beat.beatNumber + " / " + beats.length : ""}
            dwellSec={beat ? beatDwellSec(beat, ctl.speed) : undefined}
            onResume={() => ctl.resume()} onPlay={() => ctl.play()} onPause={() => ctl.pause()}
            onBack={() => setBeatIdx(Math.max(0, beatIdx - 1))} onNext={() => setBeatIdx(Math.min(beats.length - 1, beatIdx + 1))}
            onReplay={() => setBeatIdx(beatIdx)} onSpeedChange={(s) => ctl.setSpeed(s)}
            onTryIt={() => { setShowTryIt(true); hintsRef.current?.start(); }} /> : null}
          <button data-testid="msq-reset-btn-2" onClick={reset}>{c.shell_chrome.top_bar.reset_full}</button>
        </div>
      ) : null}
    </div>
  );
}
export default App;
