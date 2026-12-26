import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(p):
    return json.loads((ROOT / p).read_text())


MICRO = load("src/data/MSQ_UI_Microcopy_and_Hints.json")
AGENT1 = load("src/data/MSQ_Agent1_PFD_Specs_and_DOF.json")
AGENT4 = load("src/data/MSQ_Agent4_Learning_Paths_and_Scripts.json")
SOLB = load("src/data/sol_bindings.json")
DATA = {"micro": MICRO, "agent1": AGENT1, "agent4": AGENT4, "solb": SOLB}

CSS = """
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}
.msq-shell{min-height:100dvh;display:flex;flex-direction:column}
.msq-top-bar{height:56px;max-height:56px;flex:0 0 56px;display:flex;align-items:center;gap:12px;padding:0 12px;border-bottom:1px solid #ccc}
.msq-tab-strip{height:44px;flex:0 0 44px;display:flex;gap:8px;align-items:center}
.msq-quest-bar{max-height:124px;flex:0 1 auto;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;border-top:1px solid #ccc;overflow:hidden}
main{flex:1;overflow:auto;padding:8px 12px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-content:start}
.msq-docked-panel{min-width:0}
.msq-landing-card{display:flex;flex-direction:column;gap:8px}
.msq-landing-card button{height:38px;margin-top:auto}
.quest-gen-hidden{width:1px;height:1px;overflow:hidden;white-space:nowrap;opacity:0}
table[data-testid=tab3-table]{border-collapse:collapse}
table[data-testid=tab3-table] th,table[data-testid=tab3-table] td{padding:2px 8px;text-align:left}
.msq-viewport-gate{display:none;padding:24px}
@media (max-width:959px){.msq-viewport-gate{display:block}.msq-workbench,.msq-top-bar,.msq-quest-bar,.msq-tab-strip,.msq-landing{display:none}}
@media (max-width:959px) and (orientation:landscape) and (min-width:768px) and (min-aspect-ratio:11/10){.msq-viewport-gate{display:none}.msq-workbench{display:block}.msq-top-bar,.msq-quest-bar{display:flex}.msq-tab-strip{display:flex}.msq-landing{display:block}}
.msq-landing-cards{display:flex;flex-wrap:wrap;gap:12px}
.msq-landing-card{flex:1 1 200px;border:1px solid #ccc;border-radius:8px;padding:12px}
.msq-clue{position:relative;display:inline-block}
.msq-clue-popover{position:static;display:block;width:260px;max-width:100%;background:#fff;border:1px solid #999;border-radius:6px;padding:8px;margin-top:6px}
.pfd-unit{cursor:pointer}
.pfd-halo{fill:none;stroke-width:6}
.pfd-halo-green{stroke:#16a34a}.pfd-halo-amber{stroke:#d97706}.pfd-halo-red{stroke:#dc2626}
.pfd-stream{stroke:#374151;fill:none;stroke-width:3}
.msq-pill{display:inline-block;border:1px solid #6b7280;border-radius:999px;padding:0 8px;font-size:12px;background:#eef2ff}
"""

JS = r"""
const DATA = __DATA__;
const MICRO = DATA.micro, AGENT1 = DATA.agent1, AGENT4 = DATA.agent4, SOLB = DATA.solb;
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
// --- anchored Calculated model (Agent 1 nominals) ---
const T_NOM = 250.4, HOT_OFF = 11.6;
function hotspot(t) { return t + HOT_OFF; }
function conv(t) { const k = 1 / (1 + Math.exp(-(t - 232) / 10)); const eq = 1 - 0.012 * Math.max(0, t - 255); const kNom = 1 / (1 + Math.exp(-(T_NOM - 232) / 10)); return 24 * (k / kNom) * eq; }
function calc(t) { const x = conv(t); return { tDrum: t, hotspot: hotspot(t), x: x, steam: 1650 * x / 24, purge: 113, margin: 53500 * x / 24 }; }
// --- dwell (audit/objectives.yaml pacing_contract) ---
const PACING = { grade_12: [150, 1.5, 2.5, 1.8], year_2: [175, 1.2, 1.8, 1.5], year_4: [200, 1.0, 1.0, 1.2], phd: [200, 1.0, 1.0, 1.2] };
function words(t) { return t.trim().split(/\s+/).filter(Boolean).length; }
function chunks(t) { return Math.max(1, Math.ceil(words(t) / 12)); }
function dwell(tier, w, ch, speed) { const p = PACING[tier]; const base = Math.max(6.0, p[1] + (w / p[0]) * 60 + ch * p[2] + p[3]); return Math.max(6.0, base / speed); }
// --- state ---
const S = { screen: "landing", mode: "guided", tierKey: "grade_12", pathId: "G12-01", beatIdx: 0, scope: "scope_a_one_pass", selectedTag: "R-403", tDrum: T_NOM, activeTab: "msq-tab-specs", gen: 0, playing: false, autoPaused: false, speed: 1, timer: null, raf: 0, sweepReq: 0, showTryIt: false, hintLevel: 0, idleSec: 0, hintTimer: null, showMeDone: false };
function beats() { const tiers = AGENT4.paths_by_tier; for (const k of Object.keys(tiers)) { if (tiers[k][S.pathId]) return tiers[k][S.pathId].beats; } return []; }
function beat() { const b = beats(); return b[Math.min(S.beatIdx, b.length - 1)]; }
function pathMeta() { const tiers = AGENT4.paths_by_tier; for (const k of Object.keys(tiers)) { if (tiers[k][S.pathId]) return tiers[k][S.pathId]; } return null; }
function abortSweep() { S.sweepReq += 1; }
function cancelPending() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; } abortSweep(); }
function interrupt(kind) {
  S.gen += 1; cancelPending();
  if (S.playing) { S.playing = false; S.autoPaused = true; }
  S.idleSec = 0; if (S.hintLevel !== 0) { S.hintLevel = 0; renderHints(); }
  renderQuestBar();
}
function scheduleBeat() {
  cancelPending();
  const b = beat(); if (!b) return;
  const d = dwell(S.tierKey, words(b.script), chunks(b.script), S.speed);
  const gen = S.gen;
  S.timer = setTimeout(() => { if (gen === S.gen && S.playing && !S.autoPaused) { nextBeat(); } }, d * 1000);
}
function play() { S.playing = true; S.autoPaused = false; renderQuestBar(); scheduleBeat(); }
function nextBeat() { const b = beats(); if (S.beatIdx < b.length - 1) { S.beatIdx += 1; applyBeat(); if (S.playing) scheduleBeat(); } else { S.playing = false; renderQuestBar(); } }
function applyBeat() {
  const b = beat(); if (!b) return;
  const m = /Tab (\d)/.exec(b.workbench_tab); if (m) setTab("msq-tab-" + ["specs", "plots", "safety", "sizing"][Number(m[1]) - 1], true);
  renderBeat(); renderQuestBar(); renderTabs34();
}
function resolveTokens(s) { return s.replace(/\[(unit|sol|stream|eq):([^\]]+)\]/g, "$2"); }
function renderBeat() { const b = beat(); const el = $("#quest-beat-script"); if (el && b) el.textContent = resolveTokens(b.script); const bl = $("#quest-beat-label"); if (bl && b) bl.textContent = b.beat_number + " / " + beats().length; }
function renderQuestBar() {
  const bar = $("[data-testid=msq-quest-bar]"); if (!bar) return;
  const b = beat();
  $("#quest-gen").textContent = String(S.gen);
  $("#quest-dwell").textContent = b ? dwell(S.tierKey, words(b.script), chunks(b.script), S.speed).toFixed(1) : "";
  bar.setAttribute("data-playback-gen", String(S.gen));
  bar.setAttribute("data-auto-paused", S.autoPaused ? "true" : "false");
  const resume = $("[data-testid=quest-resume]");
  if (S.autoPaused) { if (!resume) { const btn = document.createElement("button"); btn.setAttribute("data-testid", "quest-resume"); btn.textContent = MICRO.shell_chrome.quest_controls.resume_guided; btn.addEventListener("click", () => { S.autoPaused = false; S.playing = true; renderQuestBar(); scheduleBeat(); }); bar.insertBefore(btn, bar.children[5] || null); } }
  else if (resume) { resume.remove(); }
  $$(".msq-speed-btn").forEach((btn) => btn.setAttribute("aria-pressed", Number(btn.getAttribute("data-speed")) === S.speed ? "true" : "false"));
}
// --- landing ---
function buildLanding() {
  const L = MICRO.landing_chooser;
  const wrap = $("[data-testid=msq-landing]");
  wrap.innerHTML = "";
  const h = document.createElement("h1"); h.textContent = L.headline; wrap.appendChild(h);
  const p = document.createElement("p"); p.textContent = L.subheadline; wrap.appendChild(p);
  const cards = document.createElement("div"); cards.className = "msq-landing-cards"; wrap.appendChild(cards);
  for (const key of ["grade_12", "year_2", "year_4", "phd"]) {
    const t = L.tiers[key];
    const card = document.createElement("article"); card.setAttribute("data-testid", "landing-tier-" + key); card.className = "msq-landing-card";
    const h2 = document.createElement("h2"); h2.textContent = t.title; card.appendChild(h2);
    const hook = document.createElement("p"); hook.textContent = t.hook; card.appendChild(hook);
    const badge = document.createElement("p"); badge.textContent = t.scope_badge; card.appendChild(badge);
    if (key !== "grade_12") { const s2 = document.createElement("p"); s2.setAttribute("data-testid", "landing-slice2-badge"); s2.textContent = "Slice 2 Preview"; card.appendChild(s2); }
    const b1 = document.createElement("button"); b1.setAttribute("data-testid", "landing-start-quest"); b1.textContent = L.actions.guided;
    b1.addEventListener("click", () => startQuest(key, t.start_quest)); card.appendChild(b1);
    const b2 = document.createElement("button"); b2.setAttribute("data-testid", "landing-free-explore"); b2.textContent = L.actions.free_explore;
    b2.addEventListener("click", () => freeExplore(key)); card.appendChild(b2);
    cards.appendChild(card);
  }
}
function showWorkbench() { S.screen = "workbench"; $("[data-testid=msq-landing]").style.display = "none"; $("#workbench-root").style.display = "block"; }
function startQuest(key, pathId) { S.tierKey = key; S.pathId = pathId; S.beatIdx = 0; S.mode = "guided"; S.scope = "scope_a_one_pass"; showWorkbench(); $("#msq-mode-toggle").textContent = MICRO.shell_chrome.top_bar.mode_guided; const qb = $("[data-testid=msq-quest-bar]"); if (qb) qb.style.display = ""; setTab("msq-tab-specs", true); renderAll(); play(); }
function freeExplore(key) { S.tierKey = key; S.mode = "free"; showWorkbench(); $("#msq-mode-toggle").textContent = MICRO.shell_chrome.top_bar.mode_free; const qb = $("[data-testid=msq-quest-bar]"); if (qb) qb.style.display = "none"; renderAll(); }
// --- PFD ---
const POS = { "MX-402": [60, 60], "R-403": [250, 60], "E-403B": [440, 60], "V-402": [630, 60], "E-407": [630, 200], "E-403A": [250, 200], "SP-401": [820, 60], "C-404": [820, 200] };
const STREAM_PATHS = { s17: "M10,105 L60,105", s18: "M130,105 L250,105", s19: "M330,105 L440,105", s20: "M510,105 L630,105", s21: "M665,150 L665,200", s22: "M700,245 L770,245", s23: "M665,60 L665,20", s24: "M760,105 L900,105", s26: "M890,60 L890,20", s27: "M890,130 L890,200", s28: "M820,245 L130,245 L130,130" };
const STREAM_LABELS = { s21: [678, 178], s22: [706, 238], s23: [672, 34] };
const V402_PORTS = { s21: [665, 150], s23: [665, 60] };
function scopeDef(id) { return AGENT1.flowsheet_scopes.find((s) => s.id === id); }
function compositeHalo(tag, values) {
  let worst = "green", seen = false;
  for (const b of SOLB.bindings) {
    if (!b.unit_tags.includes(tag)) continue;
    const v = values[b.variable_id]; if (typeof v !== "number") continue;
    seen = true;
    const over = b.comparator === ">" ? v >= b.red_value : v <= b.red_value;
    const warn = b.comparator === ">" ? v >= b.amber_value : v <= b.amber_value;
    if (over) return "red"; if (warn) worst = "amber";
  }
  return seen ? worst : null;
}
function renderPFD() {
  const svg = $("[data-testid=pfd-root]"); if (!svg) return;
  const d = scopeDef(S.scope);
  const tags = d.primary_units_active.concat(d.aux_glyphs_active);
  const c = calc(S.tDrum);
  const values = { "R403.T_hotspot": c.hotspot };
  let html = "";
  for (const sid of d.active_streams) { const key = sid.toLowerCase().replace("-", ""); if (STREAM_PATHS[key]) { html += "<path data-testid=\"pfd-stream-" + key + "\" class=\"pfd-stream\" d=\"" + STREAM_PATHS[key] + "\"/>"; if (STREAM_LABELS[key]) html += "<text data-testid=\"pfd-stream-label-" + key + "\" x=\"" + STREAM_LABELS[key][0] + "\" y=\"" + STREAM_LABELS[key][1] + "\">" + sid + "</text>"; } }
  for (const key of Object.keys(V402_PORTS)) { const pt = V402_PORTS[key]; html += "<circle data-testid=\"pfd-port-V-402-" + key + "\" cx=\"" + pt[0] + "\" cy=\"" + pt[1] + "\" r=\"4\" fill=\"#111827\"/><text data-testid=\"pfd-port-label-V-402-" + key + "\" x=\"" + (pt[0] + 8) + "\" y=\"" + (pt[1] - 6) + "\">V-402 outlet " + key.toUpperCase().replace("S", "S-") + "</text>"; }
  for (const tag of tags) {
    const pos = POS[tag]; if (!pos) continue;
    const halo = compositeHalo(tag, values);
    html += "<g data-testid=\"pfd-unit-" + tag + "\" class=\"pfd-unit\" data-tag=\"" + tag + "\">";
    if (halo) html += "<rect data-testid=\"pfd-halo-" + tag + "\" class=\"pfd-halo pfd-halo-" + halo + "\" x=\"" + (pos[0] - 6) + "\" y=\"" + (pos[1] - 6) + "\" width=\"82\" height=\"102\" rx=\"14\"/>";
    html += "<rect x=\"" + pos[0] + "\" y=\"" + pos[1] + "\" width=\"70\" height=\"90\" rx=\"10\" fill=\"none\" stroke=\"currentColor\"/>";
    html += "<text x=\"" + (pos[0] + 35) + "\" y=\"" + (pos[1] + 50) + "\" text-anchor=\"middle\">" + tag + "</text>";
    if (tag === "R-403") html += "<g data-testid=\"pfd-badge-R-403\"><rect x=\"" + pos[0] + "\" y=\"" + (pos[1] + 60) + "\" width=\"70\" height=\"28\" rx=\"14\" fill=\"#e5e7eb\"/><text x=\"" + (pos[0] + 35) + "\" y=\"" + (pos[1] + 79) + "\" text-anchor=\"middle\">" + c.hotspot.toFixed(1) + " C</text></g>";
    html += "</g>";
  }
  svg.innerHTML = html;
  $$(".pfd-unit", svg).forEach((g) => g.addEventListener("click", () => selectUnit(g.getAttribute("data-tag"))));
  const badge = $("[data-testid=pfd-boundary-badge]"); if (badge) badge.textContent = MICRO.shell_chrome.boundary_tear_badges[S.scope];
  const bs = $("[data-testid=pfd-boundary-stream]"); if (bs) bs.textContent = d.boundary_feed_stream;
  const top = $("[data-testid=msq-boundary-badge]"); if (top) top.textContent = MICRO.shell_chrome.boundary_tear_badges[S.scope];
}
function selectUnit(tag) { S.selectedTag = tag; interrupt("PFD_SELECT"); renderPFD(); renderTab1(); renderClue(); }
// --- Tab 1 ---
function renderTab1() {
  const panel = $("[data-testid=msq-tab-specs]"); if (!panel) return;
  const meta = pathMeta();
  const banner = meta ? meta.commercial_banner : [];
  let html = "<div data-testid=\"tab1-commercial-banner\">" + banner.map((l) => "<p>" + l + "</p>").join("") + "</div>";
  html += "<p data-testid=\"tab1-sensitivity-banner\">" + MICRO.universal_sensitivity_banner.surface + "</p>";
  const d = scopeDef("scope_a_one_pass");
  const tags = d.primary_units_active.concat(d.aux_glyphs_active);
  const tag = tags.includes(S.selectedTag) ? S.selectedTag : "R-403";
  html += "<div data-testid=\"tab1-unit-filter\" data-selected-unit=\"" + tag + "\">" + tags.join(", ") + "</div><h2>" + tag + "</h2>";
  const unit = AGENT1.units[tag];
  html += "<div data-testid=\"tab1-fixed-specs\">";
  for (const spec of unit.fixed_specs) {
    const unlocked = spec.id === "R403.T_drum";
    const val = unlocked ? S.tDrum : spec.nominal;
    html += "<label data-testid=\"tab1-control-" + spec.id + "\" data-locked=\"" + (unlocked ? "false" : "true") + "\" style=\"display:flex;gap:10px;align-items:center;margin:4px 0\"><span>" + spec.symbol + " (" + spec.units + ")</span> <span data-testid=\"tab1-pill-" + spec.id + "\" class=\"msq-pill\">Fixed</span> " +
      "<input type=\"range\" min=\"" + spec.range[0] + "\" max=\"" + spec.range[1] + "\" step=\"0.1\" value=\"" + val + "\"" + (unlocked ? "" : " disabled") + " data-spec=\"" + spec.id + "\"> <output data-testid=\"tab1-output-" + spec.id + "\">" + val + " " + spec.units + "</output></label>";
  }
  html += "</div>";
  const c = calc(S.tDrum);
  html += "<dl data-testid=\"tab1-calculated-outputs\">";
  for (const v of unit.calculated_vars) {
    let val = v.nominal;
    if (v.id === "R403.T_hotspot") val = c.hotspot.toFixed(1);
    if (v.id === "R403.X_sp") val = c.x.toFixed(1);
    html += "<div><dt>" + v.symbol + " (" + v.units + ")</dt><dd data-testid=\"tab1-calc-" + v.id + "\">" + val + "</dd> <span class=\"msq-pill\">Calculated</span></div>";
  }
  html += "<div><dt>steam_credit (USD/hr)</dt><dd data-testid=\"tab1-calc-steam-credit\">" + c.steam.toFixed(0) + "</dd></div>";
  html += "<div><dt>margin (USD/hr)</dt><dd data-testid=\"tab1-calc-margin\">" + c.margin.toFixed(0) + "</dd></div></dl>";
  html += "<p data-testid=\"tab1-margin-basis\">Margin basis: solver margin field at the current state; steam credit is a separate Calculated readout and is not added to margin. <span class=\"msq-pill\">Calculated</span></p>";
  html += "<p data-testid=\"tab1-steady-state-caption\">Steady-state readout: drum pressure P_drum is in bara (abs).</p>";
  panel.innerHTML = html;
  const slider = $("input[data-spec=R403\\.T_drum]", panel);
  if (slider) slider.addEventListener("input", () => { S.tDrum = Number(slider.value); interrupt("SLIDER_DRAG"); renderTab1(); renderTab2(); renderPFD(); });
}
// --- Tab 2 ---
function renderTab2() {
  const panel = $("[data-testid=msq-tab-plots]"); if (!panel) return;
  const fence = SOLB.bindings.find((b) => b.sol_id === "SOL-R403-HOTSPOT");
  const X0 = 220, X1 = 280, Y0 = 220, Y1 = 310;
  const px = (t) => ((t - X0) / (X1 - X0)) * 600;
  const py = (v) => 300 - ((v - Y0) / (Y1 - Y0)) * 300;
  let path = "";
  const pts = [];
  for (let i = 0; i < 13; i++) { const t = X0 + (X1 - X0) * i / 12; pts.push(t); path += (i === 0 ? "M" : "L") + px(t).toFixed(1) + "," + py(hotspot(t)).toFixed(1) + " "; }
  const c = calc(S.tDrum);
  let html = "<div data-testid=\"plot-contour-overlay\" style=\"position:relative\">";
  html += "<svg data-testid=\"tab2-sweep-plot\" viewBox=\"0 0 600 300\">";
  html += "<line data-testid=\"sol-amber-SOL-R403-HOTSPOT\" x1=\"0\" x2=\"600\" y1=\"" + py(fence.amber_value) + "\" y2=\"" + py(fence.amber_value) + "\" stroke=\"#d97706\" stroke-dasharray=\"6 4\"/>";
  html += "<line data-testid=\"sol-red-SOL-R403-HOTSPOT\" x1=\"0\" x2=\"600\" y1=\"" + py(fence.red_value) + "\" y2=\"" + py(fence.red_value) + "\" stroke=\"#dc2626\"/>";
  html += "<path d=\"" + path + "\" fill=\"none\" stroke=\"#2563eb\" stroke-width=\"2\"/>";
  for (const t of pts) html += "<circle data-testid=\"tab2-sweep-point\" data-t-drum=\"" + t + "\" cx=\"" + px(t) + "\" cy=\"" + py(hotspot(t)) + "\" r=\"7\" fill=\"#2563eb\"/>";
  html += "<circle data-testid=\"tab2-selected-point\" cx=\"" + px(S.tDrum) + "\" cy=\"" + py(c.hotspot) + "\" r=\"9\" fill=\"none\" stroke=\"#111827\" stroke-width=\"2\"/>";
  html += "</svg></div>";
  // STRESS-S1-01: R-403 sweep extended to T_drum 285 C. Hot-spot line is
  // fenced at 270 C (amber, dashed) and 300 C (red, solid); the Calculated
  // conversion curve turns over (kinetics rise, equilibrium falls) inside
  // the plotted range, peaking before 285 C.
  const SX0 = 220, SX1 = 285, SY0 = 220, SY1 = 310;
  const spx = (t) => ((t - SX0) / (SX1 - SX0)) * 600;
  const spy = (v) => 300 - ((v - SY0) / (SY1 - SY0)) * 300;
  const scy = (v) => 300 - ((v - 10) / 20) * 300;
  let hsPath = "", cvPath = "";
  for (let i = 0; i <= 26; i++) { const t = SX0 + (SX1 - SX0) * i / 26; hsPath += (i === 0 ? "M" : "L") + spx(t).toFixed(1) + "," + spy(hotspot(t)).toFixed(1) + " "; cvPath += (i === 0 ? "M" : "L") + spx(t).toFixed(1) + "," + scy(conv(t)).toFixed(1) + " "; }
  html += "<section data-testid=\"stress-s1-01\"><h3>STRESS-S1-01: R-403 T_drum sweep 220-285 C, conversion turnover, hot-spot fences 270 C / 300 C</h3>";
  html += "<svg data-testid=\"stress-s1-01-plot\" viewBox=\"0 0 600 300\">";
  html += "<line data-testid=\"stress-s1-01-fence-amber\" x1=\"0\" x2=\"600\" y1=\"" + spy(270) + "\" y2=\"" + spy(270) + "\" stroke=\"#d97706\" stroke-dasharray=\"6 4\"/>";
  html += "<line data-testid=\"stress-s1-01-fence-red\" x1=\"0\" x2=\"600\" y1=\"" + spy(300) + "\" y2=\"" + spy(300) + "\" stroke=\"#dc2626\"/>";
  html += "<path data-testid=\"stress-s1-01-hotspot\" d=\"" + hsPath + "\" fill=\"none\" stroke=\"#2563eb\" stroke-width=\"2\"/>";
  html += "<path data-testid=\"stress-s1-01-turnover\" d=\"" + cvPath + "\" fill=\"none\" stroke=\"#059669\" stroke-width=\"2\"/>";
  html += "<text x=\"6\" y=\"" + (spy(270) - 4) + "\">270 C amber fence</text><text x=\"6\" y=\"" + (spy(300) - 4) + "\">300 C red fence</text>";
  html += "</svg></section>";
  html += "<dl data-testid=\"tab2-calculated-outputs\">" +
    "<div><dt>T_hotspot (C)</dt><dd data-testid=\"tab2-calc-R403.T_hotspot\">" + c.hotspot.toFixed(1) + "</dd></div>" +
    "<div><dt>X_sp (%)</dt><dd data-testid=\"tab2-calc-R403.X_sp\">" + c.x.toFixed(1) + "</dd></div>" +
    "<div><dt>steam_credit (USD/hr)</dt><dd data-testid=\"tab2-calc-steam-credit\">" + c.steam.toFixed(0) + "</dd></div>" +
    "<div><dt>margin (USD/hr)</dt><dd data-testid=\"tab2-calc-margin\">" + c.margin.toFixed(0) + "</dd></div></dl>";
  panel.innerHTML = html;
  $$("[data-testid=tab2-sweep-point]", panel).forEach((pt) => pt.addEventListener("click", () => { S.tDrum = Number(pt.getAttribute("data-t-drum")); interrupt("PFD_SELECT"); renderTab2(); renderTab1(); renderPFD(); }));
}
// --- Tabs 3/4 ---
function renderTabs34() {
  const meta = pathMeta();
  const t3 = $("[data-testid=msq-tab-safety]");
  if (t3) {
    if (S.mode === "guided" && S.beatIdx < 3) { t3.innerHTML = "<section data-testid=\"tab3-preview-card\"><h2>" + MICRO.shell_chrome.workbench_tabs.tab_3.full + "</h2><p>" + (meta ? meta.title : "") + "</p></section>"; }
    else {
      const scopeTags = scopeDef(S.scope).primary_units_active.concat(scopeDef(S.scope).aux_glyphs_active);
      let rows = "";
      for (const b of SOLB.bindings) {
        const active = b.unit_tags.some((tg) => scopeTags.includes(tg));
        const dirn = b.sol_id === "SOL-T402-WEEP" ? "rising 35 < 50 < 65 %" : (b.comparator === ">" ? "rising (amber at " + b.amber_value + ", red at " + b.red_value + ")" : "falling (amber at " + b.amber_value + ", red at " + b.red_value + ")");
        rows += "<tr data-testid=\"safety-sol-" + b.sol_id + "\" data-limit-direction=\"" + dirn + "\"><td>" + b.sol_id + "</td><td>" + b.nominal_value + "</td><td>" + b.amber_value + "</td><td>" + b.red_value + "</td><td>" + b.units + "</td><td><span data-testid=\"safety-scope-badge-" + b.sol_id + "\">" + (active ? "Active scope" : "Other scope (preview)") + "</span></td><td>" + dirn + "</td></tr>";
      }
      t3.innerHTML = "<table data-testid=\"tab3-table\"><thead><tr><th>SOL</th><th>Nominal</th><th>Amber</th><th>Red</th><th>Unit</th><th>Scope</th><th>Limit direction</th></tr></thead><tbody>" + rows + "</tbody></table>";
    }
  }
  const t4 = $("[data-testid=msq-tab-sizing]");
  if (t4) {
    if (S.mode === "guided" && S.beatIdx < 5) { t4.innerHTML = "<section data-testid=\"tab4-preview-card\"><h2>" + MICRO.shell_chrome.workbench_tabs.tab_4.full + "</h2><p>" + (meta ? meta.title : "") + "</p></section>"; }
    else { t4.innerHTML = "<section data-testid=\"tab4-slice2-preview-card\"><p data-testid=\"landing-slice2-badge\">Slice 2 Preview</p><div data-testid=\"sizing-mode\">" + MICRO.shell_chrome.sizing_modes.design_label + "</div><p>Design Mode sizing arrives in Slice 2; Slice 1 keeps Rating Mode results.</p></section>"; }
  }
}
// --- clues ---
function renderClue() {
  const host = $("#clue-host"); if (!host) return;
  const entry = (MICRO.hover_clues.units || {})[S.selectedTag];
  host.innerHTML = "";
  if (!entry) return;
  const text = entry.surface;
  if (text.trim().split(/\s+/).filter(Boolean).length > MICRO.max_clue_words) return;
  const span = document.createElement("span"); span.className = "msq-clue"; span.setAttribute("data-testid", "clue-" + S.selectedTag);
  const btn = document.createElement("button"); btn.type = "button"; btn.setAttribute("data-testid", "clue-button-" + S.selectedTag); btn.setAttribute("aria-label", "Clue for " + S.selectedTag); btn.setAttribute("title", "Clue for " + S.selectedTag); btn.textContent = "? Clue";
  const pop = document.createElement("span"); pop.className = "msq-clue-popover"; pop.setAttribute("role", "tooltip"); pop.setAttribute("data-testid", "clue-popover"); pop.textContent = text; pop.style.display = "none";
  span.appendChild(btn); span.appendChild(pop); host.appendChild(span);
  let timer = null;
  const show = () => { pop.style.display = "block"; };
  const hide = () => { pop.style.display = "none"; };
  span.addEventListener("mouseenter", () => { if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) { timer = setTimeout(show, 350); } });
  span.addEventListener("mouseleave", () => { if (timer) clearTimeout(timer); hide(); });
  btn.addEventListener("click", () => { if (pop.style.display === "none") show(); else hide(); });
  if (!window.__msqClueDismiss) {
    window.__msqClueDismiss = true;
    const dismissAll = () => $$(".msq-clue-popover").forEach((p) => { p.style.display = "none"; });
    window.addEventListener("scroll", dismissAll, true);
    window.addEventListener("resize", dismissAll);
    window.addEventListener("keydown", (e) => { if (e.key === "Escape") dismissAll(); });
    document.addEventListener("pointerdown", (e) => { if (!e.target.closest || !e.target.closest(".msq-clue")) dismissAll(); });
  }
}
// --- hints ---
function renderHints() {
  const panel = $("[data-testid=try-it-panel]"); if (!panel) return;
  if (!S.showTryIt) { panel.style.display = "none"; return; }
  panel.style.display = "block";
  const meta = pathMeta(); if (!meta) return;
  const ladder = MICRO.stuck_hint_ladders.quests[S.pathId]; if (!ladder) return;
  let html = "<h2>" + MICRO.shell_chrome.quest_controls.try_it_yourself + "</h2><p data-testid=\"try-it-prompt\">" + meta.try_it_yourself.prompt + "</p>";
  if (S.hintLevel >= 1) html += "<p data-testid=\"hint-nudge-1\">" + ladder.nudge_1_orient.surface + "</p>";
  if (S.hintLevel >= 2) html += "<p data-testid=\"hint-nudge-2\">" + ladder.nudge_2_limit_clue.surface + "</p>";
  if (S.hintLevel >= 2 && !S.showMeDone) html += "<button data-testid=\"hint-show-me\">" + ladder.nudge_3_show_me.button_label + "</button>";
  if (S.showMeDone) html += "<p data-testid=\"hint-show-me-prompt\">" + ladder.nudge_3_show_me.post_animation_prompt.surface + "</p>";
  panel.innerHTML = html;
  const sm = $("[data-testid=hint-show-me]", panel);
  if (sm) sm.addEventListener("click", () => { S.showMeDone = true; S.tDrum = ladder.nudge_3_show_me.animation_target.value; renderHints(); renderTab1(); renderTab2(); renderPFD(); });
}
function startHintTimer() {
  if (S.hintTimer) clearInterval(S.hintTimer);
  const tickMs = window.__MSQ_HINT_TICK_MS__ || 1000;
  S.hintTimer = setInterval(() => {
    if (!S.showTryIt) return;
    S.idleSec += 1;
    const next = S.idleSec >= 60 ? 2 : S.idleSec >= 30 ? 1 : 0;
    if (next !== S.hintLevel) { S.hintLevel = next; renderHints(); }
  }, tickMs);
}
// --- tabs / shell wiring ---
function setTab(id, silent) {
  S.activeTab = id;
  if (!silent) interrupt("TAB_SWITCH");
  $$("[data-testid=msq-workbench-tabs] button").forEach((b) => b.setAttribute("aria-selected", b.getAttribute("data-testid") === id ? "true" : "false"));
  for (const tid of ["msq-tab-specs", "msq-tab-plots", "msq-tab-safety", "msq-tab-sizing"]) { const el = $("[data-testid=" + tid + "]"); if (el) el.style.display = tid === id ? "block" : "none"; }
}
function renderAll() { renderPFD(); renderTab1(); renderTab2(); renderTabs34(); renderClue(); renderBeat(); renderQuestBar(); renderHints(); }
document.addEventListener("DOMContentLoaded", () => {
  buildLanding();
  $$("[data-testid=pfd-scope-a]").forEach((b) => b.addEventListener("click", () => { S.scope = "scope_a_one_pass"; interrupt("QUEST_SWITCH"); renderPFD(); }));
  $$("[data-testid=pfd-scope-b]").forEach((b) => b.addEventListener("click", () => { S.scope = "scope_b_recycle"; interrupt("QUEST_SWITCH"); renderPFD(); }));
  $$("[data-testid=msq-workbench-tabs] button").forEach((b) => b.addEventListener("click", () => setTab(b.getAttribute("data-testid"), false)));
  $("[data-testid=quest-play]").addEventListener("click", play);
  $("[data-testid=quest-pause]").addEventListener("click", () => { S.playing = false; renderQuestBar(); });
  $("[data-testid=quest-back]").addEventListener("click", () => { S.beatIdx = Math.max(0, S.beatIdx - 1); applyBeat(); });
  $("[data-testid=quest-next]").addEventListener("click", () => { const b = beats(); S.beatIdx = Math.min(b.length - 1, S.beatIdx + 1); applyBeat(); });
  $("[data-testid=quest-replay]").addEventListener("click", () => { applyBeat(); });
  $$(".msq-speed-btn").forEach((b) => b.addEventListener("click", () => { S.speed = Number(b.getAttribute("data-speed")); renderQuestBar(); if (S.playing) scheduleBeat(); }));
  $("[data-testid=quest-try-it]").addEventListener("click", () => { S.showTryIt = true; S.idleSec = 0; S.hintLevel = 0; renderHints(); startHintTimer(); });
  $("[data-testid=msq-reset-btn]").addEventListener("click", () => { interrupt("RESET"); S.tDrum = T_NOM; S.beatIdx = 0; S.scope = "scope_a_one_pass"; S.selectedTag = "R-403"; renderAll(); });
  window.__MSQ__ = S;
  window.__MSQ_DWELL__ = dwell;
});
"""

HTML_TEMPLATE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title><style>__CSS__</style></head><body><div class="msq-shell">
<div data-testid="msq-viewport-gate" class="msq-viewport-gate"><h1>__GATE_TITLE__</h1><p>__GATE_BODY__</p><p>__GATE_HINT__</p></div>
<section data-testid="msq-landing" class="msq-landing"></section>
<div id="workbench-root" style="display:none">
<header data-testid="msq-top-bar" class="msq-top-bar"><div data-testid="msq-tier-switcher"></div><div data-testid="msq-quest-selector"></div><div data-testid="msq-mode-toggle" id="msq-mode-toggle">__MODE_GUIDED__</div><div data-testid="msq-solver-status">__SOLVER_OK__</div><button data-testid="msq-reset-btn">__RESET__</button><div data-testid="msq-boundary-badge">__BADGE_A__</div></header>
<nav data-testid="msq-workbench-tabs" class="msq-tab-strip"><button data-testid="msq-tab-specs">__TAB1__</button><button data-testid="msq-tab-plots">__TAB2__</button><button data-testid="msq-tab-safety">__TAB3__</button><button data-testid="msq-tab-sizing">__TAB4__</button></nav>
<main class="msq-workbench">
<section data-testid="pfd-scope-view">
<div data-testid="pfd-scope-toggle" role="group"><button data-testid="pfd-scope-a">__SCOPE_A_NAME__</button><button data-testid="pfd-scope-b">__SCOPE_B_NAME__</button></div>
<div data-testid="pfd-boundary-badge">__BADGE_A__</div><div data-testid="pfd-boundary-stream">S-18</div><span data-testid="pfd-boundary-fixed" class="msq-pill">Fixed</span>
</section>
<section data-testid="msq-tab-specs" class="msq-docked-panel"></section>
<section data-testid="msq-tab-plots" class="msq-docked-panel" style="display:none"></section>
<section data-testid="msq-tab-safety" class="msq-docked-panel" style="display:none"></section>
<section data-testid="msq-tab-sizing" class="msq-docked-panel" style="display:none"></section>
<section data-testid="pfd-canvas-dock"><svg data-testid="pfd-root" viewBox="0 0 1000 320" role="img"></svg></section>
<div id="clue-host"></div>
<p data-testid="quest-beat-script" id="quest-beat-script"></p>
<section data-testid="try-it-panel" style="display:none"></section>
</main>
<footer data-testid="msq-quest-bar" class="msq-quest-bar"><button data-testid="quest-play">__PLAY__</button><button data-testid="quest-pause">__PAUSE__</button><button data-testid="quest-back">__BACK__</button><button data-testid="quest-next">__NEXT__</button><button data-testid="quest-replay">__REPLAY__</button><button data-testid="quest-try-it">__TRY_IT__</button><span data-testid="quest-beat-label" id="quest-beat-label"></span><span data-testid="quest-dwell" id="quest-dwell"></span><span data-testid="quest-gen" id="quest-gen" class="quest-gen-hidden" aria-hidden="true">0</span><span class="msq-speed-group"><button class="msq-speed-btn" data-testid="quest-speed-0.75" data-speed="0.75">0.75x</button><button class="msq-speed-btn" data-testid="quest-speed-1" data-speed="1">1x</button><button class="msq-speed-btn" data-testid="quest-speed-1.25" data-speed="1.25">1.25x</button></span></footer>
</div>
</div><script>__JS__</script></body></html>"""


def main():
    out = sys.argv[1]
    micro = MICRO
    scopes = {s["id"]: s for s in AGENT1["flowsheet_scopes"]}
    html = HTML_TEMPLATE
    html = html.replace("__TITLE__", micro["viewport_gate"]["title"])
    html = html.replace("__CSS__", CSS)
    html = html.replace("__GATE_TITLE__", micro["viewport_gate"]["title"])
    html = html.replace("__GATE_BODY__", micro["viewport_gate"]["body"])
    html = html.replace("__GATE_HINT__", micro["viewport_gate"]["hint"])
    html = html.replace("__MODE_GUIDED__", micro["shell_chrome"]["top_bar"]["mode_guided"])
    html = html.replace("__SOLVER_OK__", micro["shell_chrome"]["top_bar"]["solver_status"]["ok"]["full"])
    html = html.replace("__RESET__", micro["shell_chrome"]["top_bar"]["reset_full"])
    html = html.replace("__BADGE_A__", micro["shell_chrome"]["boundary_tear_badges"]["scope_a_one_pass"])
    tabs = micro["shell_chrome"]["workbench_tabs"]
    html = html.replace("__TAB1__", tabs["tab_1"]["full"])
    html = html.replace("__TAB2__", tabs["tab_2"]["full"])
    html = html.replace("__TAB3__", tabs["tab_3"]["full"])
    html = html.replace("__TAB4__", tabs["tab_4"]["full"])
    html = html.replace("__SCOPE_A_NAME__", scopes["scope_a_one_pass"]["name"])
    html = html.replace("__SCOPE_B_NAME__", scopes["scope_b_recycle"]["name"])
    qc = micro["shell_chrome"]["quest_controls"]
    html = html.replace("__PLAY__", qc["play"])
    html = html.replace("__PAUSE__", qc["pause"])
    html = html.replace("__BACK__", qc["step_back"])
    html = html.replace("__NEXT__", qc["step_next"])
    html = html.replace("__REPLAY__", qc["replay_beat"])
    html = html.replace("__TRY_IT__", qc["try_it_yourself"])
    js = JS.replace("__DATA__", json.dumps(DATA))
    html = html.replace("__JS__", js)
    Path(out).write_text(html)
    print("harness written", out, len(html))


if __name__ == "__main__":
    main()
