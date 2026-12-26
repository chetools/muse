import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(p):
    return json.loads((ROOT / p).read_text())


COPY = load("contracts/copy.locked.json")
MICRO = COPY["microcopy_and_hints"]
AGENT1 = load("src/data/MSQ_Agent1_PFD_Specs_and_DOF.json")
AGENT4 = {"paths_by_tier": COPY["paths_by_tier"]}
SOLB = load("contracts/sol_bindings.locked.json")
GLOSS = load("contracts/glossary.locked.json")
OBJECTIVES_TEXT = (ROOT / "contracts/objectives.locked.yaml").read_text()
SIZING_SRC = (ROOT / "contracts/sizing_engine.locked.js").read_text()
SIZING_JS = "\n".join(l[7:] if l.startswith("export ") else l for l in SIZING_SRC.splitlines())
PFD_SVG = (ROOT / "src/pfd/eo_pfd_verbatim.svg").read_text()
PFD_CSS = (ROOT / "src/pfd/eo_pfd.css").read_text()
DATA = {"micro": MICRO, "agent1": AGENT1, "agent4": AGENT4, "solb": SOLB, "gloss": GLOSS, "objectives": OBJECTIVES_TEXT}

CSS = """
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;font-size:14px;color:#111827;background:#fff}
.msq-shell{height:100dvh;height:100svh;display:flex;flex-direction:column;overflow:hidden}
#workbench-root{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.msq-landing{flex:1;overflow:auto;padding:16px}
.msq-top-bar{height:56px;max-height:56px;flex:0 0 56px;display:flex;align-items:center;gap:12px;padding:0 12px;border-bottom:1px solid #ccc;background:#fff;overflow:hidden}
.msq-tab-strip{height:44px;flex:0 0 44px;display:flex;gap:8px;align-items:center;padding:0 12px;border-bottom:1px solid #e5e7eb;background:#f9fafb;overflow:hidden}
.msq-tab-strip button{height:32px;padding:0 12px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#1f2937;cursor:pointer;font-size:13px;white-space:nowrap}
.msq-tab-strip button[aria-selected="true"]{background:#1d4ed8;color:#fff;border-color:#1d4ed8;font-weight:600}
.msq-quest-bar{max-height:124px;flex:0 1 auto;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;border-top:1px solid #ccc;background:#fff;overflow:hidden}
main.msq-workbench{flex:1;min-height:0;overflow:auto;padding:8px 12px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-content:start}
section[data-testid="pfd-scope-view"]{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:6px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px}
.msq-docked-panel{min-width:0;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;background:#fff}
.msq-docked-panel h2,.msq-docked-panel h3{margin:0 0 6px;font-size:15px}
.msq-docked-panel p{margin:4px 0}
.msq-docked-panel dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:6px 12px;margin:6px 0}
.msq-docked-panel dl>div{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px}
.msq-docked-panel dt{font-weight:600;font-size:12px;color:#374151}
.msq-docked-panel dd{margin:0;font-size:13px}
section[data-testid="msq-tab-safety"]{max-height:280px;overflow:auto}
section[data-testid="pfd-canvas-dock"]{min-width:0;border:1px solid #e2e8f0;border-radius:6px;padding:6px;background:#fff}
svg[data-testid="pfd-root"]{width:100%;height:auto;max-height:280px;display:block}
svg[data-testid="tab2-sweep-plot"],svg[data-testid="stress-s1-01-plot"]{width:100%;max-width:600px;height:auto;display:block;border:1px solid #e5e7eb;border-radius:4px;background:#fff}
.msq-landing-card{display:flex;flex-direction:column;gap:8px}
.msq-landing-card button{height:38px;margin-top:auto}
.quest-gen-hidden{width:1px;height:1px;overflow:hidden;white-space:nowrap;opacity:0}
table[data-testid=tab3-table]{border-collapse:collapse;width:100%;font-size:12px}
table[data-testid=tab3-table] thead th{position:sticky;top:0;background:#f8fafc;border-bottom:1px solid #cbd5e1;z-index:1}
table[data-testid=tab3-table] th,table[data-testid=tab3-table] td{padding:3px 8px;text-align:left;border-bottom:1px solid #f1f5f9}
.msq-viewport-gate{display:none;padding:24px}
@media (max-width:959px){.msq-viewport-gate{display:block}.msq-workbench,.msq-top-bar,.msq-quest-bar,.msq-tab-strip,.msq-landing{display:none}}
@media (max-width:959px) and (orientation:landscape) and (min-width:768px) and (min-aspect-ratio:11/10){.msq-viewport-gate{display:none}.msq-workbench{display:grid}.msq-top-bar,.msq-quest-bar{display:flex}.msq-tab-strip{display:flex}.msq-landing{display:block}}
.msq-landing-cards{display:flex;flex-wrap:wrap;gap:12px}
.msq-landing-card{flex:1 1 200px;border:1px solid #ccc;border-radius:8px;padding:12px}
.msq-clue{position:relative;display:inline-block}
#clue-host{position:sticky;bottom:0;z-index:5;background:#fff;padding:4px 0}
.msq-clue-popover{position:static;display:block;width:260px;max-width:100%;background:#fff;border:1px solid #999;border-radius:6px;padding:8px;margin-top:6px}
.pfd-unit{cursor:pointer}
.pfd-halo{fill:none;stroke-width:6}
.pfd-halo-green{stroke:#16a34a}.pfd-halo-amber{stroke:#d97706}.pfd-halo-red{stroke:#dc2626}
.pfd-stream{stroke:#374151;fill:none;stroke-width:3}
.msq-pill{display:inline-block;border:1px solid #6b7280;border-radius:999px;padding:0 8px;font-size:12px;background:#eef2ff}
:root{--ink:#111111;--muted:#5b6b7d;--blue:#2563eb;--blue-dark:#1d4ed8;--line:#d5dde8;--panel:#fff;--radius:8px;--candidate:#d97706}
.msq-main-row{flex:1;min-height:0;display:flex;gap:10px;padding:8px 12px;overflow:hidden}
.msq-left-col{flex:0 0 60%;min-width:0;display:flex;flex-direction:column;gap:8px;overflow:auto}
.msq-right-col{flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden}
section[data-zone="pfd-stage"]{border:1px solid #d5dde8;border-radius:6px;padding:6px;background:#fbfcfe}
section[data-zone="pfd-stage"] svg.pfd{width:100%;height:auto;max-height:52vh;display:block}
svg.pfd g.unit{cursor:pointer}
svg.pfd g.pfd-faded{opacity:.16}
svg.pfd g.stream.pfd-faded{opacity:.10}
section[data-zone="eo-native-workbench"]{border:1px dashed #9aa7b8;border-radius:6px;padding:8px 12px;margin:0 12px 8px;color:#374151}
.msq-graduation{border:1px solid #E00122;border-radius:6px;padding:8px 12px;background:#fff5f5}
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
const S = { screen: "landing", mode: "guided", tierKey: "grade_12", pathId: "G12-01", beatIdx: 0, scope: "scope_a_one_pass", selectedTag: "R-403", tDrum: T_NOM, phi: 0.036, reflux: 1.55, eoFlood: 72.5, eoState: null, activeTab: "msq-tab-specs", gen: 0, playing: false, autoPaused: false, speed: 1, timer: null, raf: 0, sweepReq: 0, showTryIt: false, hintLevel: 0, idleSec: 0, hintTimer: null, showMeDone: false };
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
function showWorkbench() { S.screen = "workbench"; $("[data-testid=msq-landing]").style.display = "none"; $("#workbench-root").style.display = "flex"; }
function startQuest(key, pathId) { S.tierKey = key; S.pathId = pathId; S.beatIdx = 0; S.mode = "guided"; S.scope = (key === "phd" || key === "year_4") ? "scope_d_full_plant" : key === "year_2" ? "scope_c_synthesis_purification" : "scope_a_one_pass"; showWorkbench(); $("#msq-mode-toggle").textContent = MICRO.shell_chrome.top_bar.mode_guided; const qb = $("[data-testid=msq-quest-bar]"); if (qb) qb.style.display = ""; setTab("msq-tab-specs", true); renderAll(); play(); }
function freeExplore(key) { S.tierKey = key; S.mode = "free"; showWorkbench(); $("#msq-mode-toggle").textContent = MICRO.shell_chrome.top_bar.mode_free; const qb = $("[data-testid=msq-quest-bar]"); if (qb) qb.style.display = "none"; renderAll(); }
// --- PFD (verbatim eo_sim/web 3-band SVG, Phase A shell lock) ---
const MockSolverAdapter = {
  solve(state) { return calc(state.tDrum); },
  hotspot(t) { return hotspot(t); },
  conv(t) { return conv(t); }
};

// --- Phase B: locked sizing engine (contracts/sizing_engine.locked.js) ---
__SIZING_JS__
// Rating Mode: the locked engine at the nominal state fixes the T-402
// equipment (D_c_m, u_flood_m_s); flood is then re-rated as the EO reflux
// ratio moves vapour flow. Nominal EO state (reflux 1.55) reproduces the
// locked SOL-T402-FLOOD nominal of 72.5 %.
const T402_DESIGN = sizeDistillationColumn({ tag: 'T-402' }).result;
const RATING_NOMINAL_REFLUX = 1.55;
function ratingFloodPct(reflux) { return 72.5 * (reflux + 1) / (RATING_NOMINAL_REFLUX + 1); }
function designForReflux(reflux) { const vap = 128 * (reflux + 1) / (RATING_NOMINAL_REFLUX + 1); return sizeDistillationColumn({ tag: 'T-402', vapor_flow_kg_s: vap }).result; }
function haloLevel(v, b) { const over = b.comparator === '>' ? v >= b.red_value : v <= b.red_value; const warn = b.comparator === '>' ? v >= b.amber_value : v <= b.amber_value; return over ? 'red' : warn ? 'amber' : 'green'; }
// RealEOSolverAdapter: live eo_core.wasm dispatch, 80 ms throttle,
// monotonic sequence cancellation (a superseded dispatch returns null).
const RealEOSolverAdapter = {
  ex: null, mem: null, ready: false, seq: 0, lastMs: 0,
  wasmUrls: [window.__MSQ_WASM_URL__, '../eo_sim/web/eo_core.wasm', '../../eo_sim/web/eo_core.wasm', '/eo_sim/web/eo_core.wasm', 'eo_sim/web/eo_core.wasm'].filter(Boolean),
  async init() { if (this.ready) return true; for (const u of this.wasmUrls) { try { const r = await fetch(u); if (!r.ok) continue; const inst = await WebAssembly.instantiate(await r.arrayBuffer(), {}); this.ex = inst.instance.exports; this.mem = this.ex.memory; this.ready = true; return true; } catch (e) { } } return false; },
  call(req) { const pl = new TextEncoder().encode(JSON.stringify(req)); new Uint8Array(this.mem.buffer, this.ex.eo_in_buf_ptr(), pl.length).set(pl); const rc = this.ex.eo_dispatch(pl.length); if (rc !== 0) throw new Error('dispatch rc=' + rc); const o = new Uint8Array(this.mem.buffer, this.ex.eo_out_buf_ptr(), this.ex.eo_out_buf_len()); return JSON.parse(new TextDecoder().decode(o)); },
  async dispatch(req) { const my = ++this.seq; const wait = Math.max(0, 80 - (Date.now() - this.lastMs)); if (wait) await new Promise((r) => setTimeout(r, wait)); if (my !== this.seq) return null; if (!(await this.init())) return null; this.lastMs = Date.now(); const st = this.call(req); return my === this.seq ? st : null; },
  async getState() { return this.dispatch({ cmd: 'get_state' }); },
  async setFixed(varId, value) { return this.dispatch({ cmd: 'set_pinned_value', var_id: varId, value: value }); }
};
function eoOutputs(st) { if (!st || !st.streams) return null; const g = (id) => st.streams.find((s) => s.id === id); const s43 = g('s43'), s18 = g('s18'), s42 = g('s42'); return { purity: s43.z[7], prodF: s43.F, water: s43.z[6], tempK: s43.T, loopF: s18.F, inerts: s18.z[3] + s18.z[4], botF: s42.F, botMeoh: s42.z[7], resid: st.max_residual }; }
function applyEOState(st) { S.eoState = st; S.eoFlood = ratingFloodPct(S.reflux); updateEODom(); }
async function eoSetFixed(varId, value) { const st = await RealEOSolverAdapter.setFixed(varId, value); if (st) applyEOState(st); }
function updateEODom() {
  const out = eoOutputs(S.eoState);
  const set = (id, v) => { const el = document.querySelector('[data-testid="' + id + '"]'); if (el) el.textContent = v; };
  if (out) { set('eo-calc-s43-purity', out.purity.toPrecision(8)); set('eo-calc-s43-flow', out.prodF.toFixed(2)); set('eo-calc-s43-water', out.water.toPrecision(4)); set('eo-calc-s43-temp', out.tempK.toFixed(2)); set('eo-calc-s18-flow', out.loopF.toFixed(2)); set('eo-calc-loop-inerts', out.inerts.toPrecision(5)); set('eo-calc-s42-flow', out.botF.toFixed(2)); set('eo-calc-s42-meoh', out.botMeoh.toPrecision(5)); set('eo-calc-max-residual', out.resid.toExponential(3)); set('eo-solver-status', 'solved'); }
  document.querySelectorAll('.eo-rating-flood').forEach((el) => { el.textContent = S.eoFlood.toFixed(1); });
  const fb = SOLB.bindings.find((b) => b.sol_id === 'SOL-T402-FLOOD');
  const halo = haloLevel(S.eoFlood, fb);
  const he = document.querySelector('[data-testid="eo-sol-halo"]'); if (he) { he.setAttribute('data-halo', halo); he.textContent = 'SOL-T402-FLOOD halo: ' + halo; }
  const svg = document.querySelector('[data-testid="pfd-root"]'); const h2 = svg ? svg.querySelector('[data-testid="pfd-halo-T-402"]') : null; if (h2) h2.setAttribute('class', 'pfd-halo pfd-halo-' + halo);
  const dEl = document.querySelector('[data-testid="tab4-design-d"]'); if (dEl) { const d = designForReflux(S.reflux); dEl.textContent = d.D_c_m; const cEl = document.querySelector('[data-testid="tab4-design-cbm"]'); if (cEl) cEl.textContent = d.C_BM_current_USD; }
  set('eo-output-phi', S.phi); set('eo-output-reflux_ratio', S.reflux);
}
function renderEOPanel(panel) {
  const sec = document.createElement('section'); sec.setAttribute('data-testid', 'eo-try-it');
  const out = eoOutputs(S.eoState);
  const fb = SOLB.bindings.find((b) => b.sol_id === 'SOL-T402-FLOOD');
  const halo = haloLevel(S.eoFlood, fb);
  const fmt = (v, f) => out ? f(v) : '';
  sec.innerHTML = '<h3>Try It Yourself (real EO solver)</h3>'
    + '<p data-testid="eo-solver-status">' + (S.eoState ? 'solved' : 'loading') + '</p>'
    + '<label data-testid="eo-control-phi" style="display:flex;gap:10px;align-items:center;margin:4px 0"><span>phi, purge fraction (dimensionless)</span> <span class="msq-pill">Fixed</span> <input type="range" min="0.02" max="0.06" step="0.001" value="' + S.phi + '" data-testid="eo-fixed-phi"> <output data-testid="eo-output-phi">' + S.phi + '</output></label>'
    + '<label data-testid="eo-control-reflux_ratio" style="display:flex;gap:10px;align-items:center;margin:4px 0"><span>reflux ratio (dimensionless)</span> <span class="msq-pill">Fixed</span> <input type="range" min="1.2" max="2" step="0.01" value="' + S.reflux + '" data-testid="eo-fixed-reflux_ratio"> <output data-testid="eo-output-reflux_ratio">' + S.reflux + '</output></label>'
    + '<dl data-testid="eo-calculated-outputs">'
    + '<div><dt>s43.z.CH3OH (mol frac)</dt><dd data-testid="eo-calc-s43-purity">' + fmt(out && out.purity, (v) => v.toPrecision(8)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>s43.F</dt><dd data-testid="eo-calc-s43-flow">' + fmt(out && out.prodF, (v) => v.toFixed(2)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>s43.z.H2O (mol frac)</dt><dd data-testid="eo-calc-s43-water">' + fmt(out && out.water, (v) => v.toPrecision(4)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>s43.T (K)</dt><dd data-testid="eo-calc-s43-temp">' + fmt(out && out.tempK, (v) => v.toFixed(2)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>s18.F</dt><dd data-testid="eo-calc-s18-flow">' + fmt(out && out.loopF, (v) => v.toFixed(2)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>LOOP.y_inerts (mol frac)</dt><dd data-testid="eo-calc-loop-inerts">' + fmt(out && out.inerts, (v) => v.toPrecision(5)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>s42.F</dt><dd data-testid="eo-calc-s42-flow">' + fmt(out && out.botF, (v) => v.toFixed(2)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>s42.z.CH3OH (mol frac)</dt><dd data-testid="eo-calc-s42-meoh">' + fmt(out && out.botMeoh, (v) => v.toPrecision(5)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '<div><dt>max residual</dt><dd data-testid="eo-calc-max-residual">' + fmt(out && out.resid, (v) => v.toExponential(3)) + '</dd> <span class="msq-pill">Calculated</span></div>'
    + '</dl>'
    + '<p>Rating Mode (Fixed Equipment): T-402 jet flood <span class="eo-rating-flood" data-testid="eo-rating-flood">' + S.eoFlood.toFixed(1) + '</span> %</p>'
    + '<p data-testid="eo-sol-halo" data-halo="' + halo + '">SOL-T402-FLOOD halo: ' + halo + '</p>';
  panel.appendChild(sec);
  const phiEl = sec.querySelector('input[data-testid="eo-fixed-phi"]');
  if (phiEl) phiEl.addEventListener('input', () => { S.phi = Number(phiEl.value); interrupt('SLIDER_DRAG'); eoSetFixed('phi', S.phi); updateEODom(); });
  const rfEl = sec.querySelector('input[data-testid="eo-fixed-reflux_ratio"]');
  if (rfEl) rfEl.addEventListener('input', () => { S.reflux = Number(rfEl.value); S.eoFlood = ratingFloodPct(S.reflux); interrupt('SLIDER_DRAG'); eoSetFixed('reflux_ratio', S.reflux); updateEODom(); });
}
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
let PFD_ANNOTATED = false;
function annotatePFD() {
  const svg = $("[data-testid=pfd-root]"); if (!svg || PFD_ANNOTATED) return;
  PFD_ANNOTATED = true;
  $$("g.unit[data-equipment-tag]", svg).forEach((g) => {
    const tag = g.getAttribute("data-equipment-tag");
    g.setAttribute("data-testid", "pfd-unit-" + tag);
    g.addEventListener("click", () => selectUnit(tag));
  });
  $$("g.stream[data-stream-id]", svg).forEach((g) => {
    g.setAttribute("data-testid", "pfd-stream-" + g.getAttribute("data-stream-id"));
  });
  const r403 = $("g.unit[data-equipment-tag='R-403']", svg);
  if (r403) {
    const x = Number(r403.getAttribute("data-equip-x") || 0), y = Number(r403.getAttribute("data-equip-y") || 0);
    const w = Number(r403.getAttribute("data-equip-w") || 0), h = Number(r403.getAttribute("data-equip-h") || 0);
    const halo = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    halo.setAttribute("data-testid", "pfd-halo-R-403"); halo.setAttribute("class", "pfd-halo pfd-halo-green");
    halo.setAttribute("x", x - 8); halo.setAttribute("y", y - 8); halo.setAttribute("width", w + 16); halo.setAttribute("height", h + 16); halo.setAttribute("rx", 16);
    r403.parentNode.insertBefore(halo, r403);
    const badge = document.createElementNS("http://www.w3.org/2000/svg", "g");
    badge.setAttribute("data-testid", "pfd-badge-R-403");
    badge.innerHTML = "<rect x=\"" + x + "\" y=\"" + (y + h + 12) + "\" width=\"" + w + "\" height=\"34\" rx=\"17\" fill=\"#e5e7eb\"/><text x=\"" + (x + w / 2) + "\" y=\"" + (y + h + 35) + "\" text-anchor=\"middle\" font-size=\"20\" fill=\"#111827\"></text>";
    r403.parentNode.appendChild(badge);
  }
  const t402 = $("g.unit[data-equipment-tag='T-402']", svg);
  if (t402) {
    const x2 = Number(t402.getAttribute("data-equip-x") || 0), y2 = Number(t402.getAttribute("data-equip-y") || 0);
    const w2 = Number(t402.getAttribute("data-equip-w") || 0), h2 = Number(t402.getAttribute("data-equip-h") || 0);
    const halo2 = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    halo2.setAttribute("data-testid", "pfd-halo-T-402"); halo2.setAttribute("class", "pfd-halo pfd-halo-green");
    halo2.setAttribute("x", x2 - 8); halo2.setAttribute("y", y2 - 8); halo2.setAttribute("width", w2 + 16); halo2.setAttribute("height", h2 + 16); halo2.setAttribute("rx", 16);
    t402.parentNode.insertBefore(halo2, t402);
  }
}
function renderPFD() {
  const svg = $("[data-testid=pfd-root]"); if (!svg) return;
  annotatePFD();
  const d = scopeDef(S.scope);
  const activeTags = new Set(d.primary_units_active.concat(d.aux_glyphs_active));
  const activeStreams = new Set(d.active_streams.map((s) => s.toLowerCase().replace("-", "")));
  $$("g.unit[data-equipment-tag]", svg).forEach((g) => {
    g.classList.toggle("pfd-faded", !activeTags.has(g.getAttribute("data-equipment-tag")));
  });
  $$("g.stream[data-stream-id]", svg).forEach((g) => {
    g.classList.toggle("pfd-faded", !activeStreams.has(g.getAttribute("data-stream-id")));
  });
  const c = MockSolverAdapter.solve(S);
  const values = { "R403.T_hotspot": c.hotspot };
  const haloEl = $("[data-testid=pfd-halo-R-403]", svg);
  if (haloEl) { const halo = compositeHalo("R-403", values); haloEl.setAttribute("class", "pfd-halo pfd-halo-" + (halo || "green")); }
  const badgeText = $("[data-testid=pfd-badge-R-403] text", svg);
  if (badgeText) badgeText.textContent = c.hotspot.toFixed(1) + " C";
  const badge = $("[data-testid=pfd-boundary-badge]"); if (badge) badge.textContent = MICRO.shell_chrome.boundary_tear_badges[S.scope];
  const bs = $("[data-testid=pfd-boundary-stream]"); if (bs) bs.textContent = d.boundary_feed_stream;
  const top = $("[data-testid=msq-boundary-badge]"); if (top) top.textContent = MICRO.shell_chrome.boundary_tear_badges[S.scope];
  const grad = $("[data-testid=graduation-prompt]");
  if (grad) { grad.style.display = S.scope === "scope_b_recycle" ? "block" : "none"; grad.textContent = MICRO.graduation_prompt.grade_12_to_year_2; }
  const eo = $("[data-zone=eo-native-workbench]");
  if (eo) eo.setAttribute("data-unlocked", (S.tierKey === "phd" || S.tierKey === "year_4") ? "true" : "false");
}
function selectUnit(tag) { S.selectedTag = tag; interrupt("PFD_SELECT"); renderPFD(); renderTab1(); renderClue(); }
// --- Tab 1 ---
function renderTab1() {
  const panel = $("section.msq-docked-panel[data-testid=msq-tab-specs]"); if (!panel) return;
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
  const c = MockSolverAdapter.solve(S);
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
  renderEOPanel(panel);
}
// --- Tab 2 ---
function renderTab2() {
  const panel = $("section.msq-docked-panel[data-testid=msq-tab-plots]"); if (!panel) return;
  const fence = SOLB.bindings.find((b) => b.sol_id === "SOL-R403-HOTSPOT");
  const X0 = 220, X1 = 280, Y0 = 220, Y1 = 310;
  const px = (t) => ((t - X0) / (X1 - X0)) * 600;
  const py = (v) => 300 - ((v - Y0) / (Y1 - Y0)) * 300;
  let path = "";
  const pts = [];
  for (let i = 0; i < 13; i++) { const t = X0 + (X1 - X0) * i / 12; pts.push(t); path += (i === 0 ? "M" : "L") + px(t).toFixed(1) + "," + py(hotspot(t)).toFixed(1) + " "; }
  const c = MockSolverAdapter.solve(S);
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
  const SX0 = 220, SX1 = 285, SY0 = 220, SY1 = 310, SC0 = 0, SC1 = 30;
  const ML = 52, MR = 52, MT = 18, MB = 40, PW = 600 - ML - MR, PH = 300 - MT - MB;
  const spx = (t) => ML + ((t - SX0) / (SX1 - SX0)) * PW;
  const spy = (v) => MT + PH - ((v - SY0) / (SY1 - SY0)) * PH;
  const scy = (v) => MT + PH - ((v - SC0) / (SC1 - SC0)) * PH;
  let hsPath = "", cvPath = "";
  for (let i = 0; i <= 26; i++) { const t = SX0 + (SX1 - SX0) * i / 26; hsPath += (i === 0 ? "M" : "L") + spx(t).toFixed(1) + "," + spy(hotspot(t)).toFixed(1) + " "; cvPath += (i === 0 ? "M" : "L") + spx(t).toFixed(1) + "," + scy(conv(t)).toFixed(1) + " "; }
  html += "<section data-testid=\"stress-s1-01\"><h3>STRESS-S1-01: R-403 T_drum sweep 220-285 C, conversion turnover, hot-spot fences 270 C / 300 C</h3>";
  html += "<svg data-testid=\"stress-s1-01-plot\" viewBox=\"0 0 600 300\">";
  html += "<line x1=\"" + ML + "\" y1=\"" + (MT + PH) + "\" x2=\"" + (ML + PW) + "\" y2=\"" + (MT + PH) + "\" stroke=\"#6b7280\" stroke-width=\"1\"/>";
  html += "<line x1=\"" + ML + "\" y1=\"" + MT + "\" x2=\"" + ML + "\" y2=\"" + (MT + PH) + "\" stroke=\"#6b7280\" stroke-width=\"1\"/>";
  html += "<line x1=\"" + (ML + PW) + "\" y1=\"" + MT + "\" x2=\"" + (ML + PW) + "\" y2=\"" + (MT + PH) + "\" stroke=\"#059669\" stroke-width=\"1\"/>";
  for (const xt of [220, 235, 250, 265, 285]) {
    const x = spx(xt).toFixed(1);
    html += "<line x1=\"" + x + "\" y1=\"" + (MT + PH) + "\" x2=\"" + x + "\" y2=\"" + (MT + PH + 5) + "\" stroke=\"#6b7280\"/>";
    html += "<text x=\"" + x + "\" y=\"" + (MT + PH + 17) + "\" text-anchor=\"middle\" font-size=\"10\" fill=\"#374151\">" + xt + "</text>";
  }
  for (const yt of [220, 250, 270, 300, 310]) {
    const y = spy(yt).toFixed(1);
    html += "<line x1=\"" + (ML - 5) + "\" y1=\"" + y + "\" x2=\"" + ML + "\" y2=\"" + y + "\" stroke=\"#6b7280\"/>";
    html += "<text x=\"" + (ML - 8) + "\" y=\"" + (Number(y) + 3).toFixed(1) + "\" text-anchor=\"end\" font-size=\"10\" fill=\"#374151\">" + yt + "</text>";
  }
  for (const ct of [0, 10, 20, 30]) {
    const y = scy(ct).toFixed(1);
    html += "<line x1=\"" + (ML + PW) + "\" y1=\"" + y + "\" x2=\"" + (ML + PW + 5) + "\" y2=\"" + y + "\" stroke=\"#059669\"/>";
    html += "<text x=\"" + (ML + PW + 8) + "\" y=\"" + (Number(y) + 3).toFixed(1) + "\" text-anchor=\"start\" font-size=\"10\" fill=\"#059669\">" + ct + "%</text>";
  }
  html += "<text x=\"" + (ML + PW / 2) + "\" y=\"294\" text-anchor=\"middle\" font-size=\"11\" fill=\"#111827\">T_drum (C)</text>";
  html += "<text x=\"14\" y=\"" + (MT + PH / 2) + "\" text-anchor=\"middle\" font-size=\"11\" fill=\"#2563eb\" transform=\"rotate(-90 14 " + (MT + PH / 2) + ")\">T_hotspot (C)</text>";
  html += "<text x=\"586\" y=\"" + (MT + PH / 2) + "\" text-anchor=\"middle\" font-size=\"11\" fill=\"#059669\" transform=\"rotate(90 586 " + (MT + PH / 2) + ")\">X_sp (%)</text>";
  html += "<line data-testid=\"stress-s1-01-fence-amber\" x1=\"" + ML + "\" x2=\"" + (ML + PW) + "\" y1=\"" + spy(270).toFixed(1) + "\" y2=\"" + spy(270).toFixed(1) + "\" stroke=\"#d97706\" stroke-dasharray=\"6 4\"/>";
  html += "<line data-testid=\"stress-s1-01-fence-red\" x1=\"" + ML + "\" x2=\"" + (ML + PW) + "\" y1=\"" + spy(300).toFixed(1) + "\" y2=\"" + spy(300).toFixed(1) + "\" stroke=\"#dc2626\"/>";
  html += "<path data-testid=\"stress-s1-01-hotspot\" d=\"" + hsPath + "\" fill=\"none\" stroke=\"#2563eb\" stroke-width=\"2\"/>";
  html += "<path data-testid=\"stress-s1-01-turnover\" d=\"" + cvPath + "\" fill=\"none\" stroke=\"#059669\" stroke-width=\"2\"/>";
  html += "<text x=\"" + (ML + 6) + "\" y=\"" + (spy(270) - 4).toFixed(1) + "\" font-size=\"10\" fill=\"#b45309\">270 C amber fence</text><text x=\"" + (ML + 6) + "\" y=\"" + (spy(300) - 4).toFixed(1) + "\" font-size=\"10\" fill=\"#b91c1c\">300 C red fence</text>";
  html += "</svg></section>";
  html += "<dl data-testid=\"tab2-calculated-outputs\">" +
    "<div><dt>T_hotspot (C)</dt><dd data-testid=\"tab2-calc-R403.T_hotspot\">" + c.hotspot.toFixed(1) + "</dd></div>" +
    "<div><dt>X_sp (%)</dt><dd data-testid=\"tab2-calc-R403.X_sp\">" + c.x.toFixed(1) + "</dd></div>" +
    "<div><dt>steam_credit (USD/hr)</dt><dd data-testid=\"tab2-calc-steam-credit\">" + c.steam.toFixed(0) + "</dd></div>" +
    "<div><dt>margin (USD/hr)</dt><dd data-testid=\"tab2-calc-margin\">" + c.margin.toFixed(0) + "</dd></div></dl>";
  panel.innerHTML = html;
  const rf2 = document.createElement("p"); rf2.innerHTML = 'Rating Mode (Fixed Equipment): T-402 jet flood <span class="eo-rating-flood" data-testid="tab2-rating-flood">' + S.eoFlood.toFixed(1) + '</span> %'; panel.appendChild(rf2);
  $$("[data-testid=tab2-sweep-point]", panel).forEach((pt) => pt.addEventListener("click", () => { S.tDrum = Number(pt.getAttribute("data-t-drum")); interrupt("PFD_SELECT"); renderTab2(); renderTab1(); renderPFD(); }));
}
// --- Tabs 3/4 ---
function renderTabs34() {
  const meta = pathMeta();
  const t3 = $("section.msq-docked-panel[data-testid=msq-tab-safety]");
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
      t3.innerHTML = "<table data-testid=\"tab3-table\"><thead><tr><th>SOL</th><th>Nominal</th><th>Amber</th><th>Red</th><th>Unit</th><th>Scope</th><th>Limit direction</th></tr></thead><tbody>" + rows + "</tbody></table>" + '<p>Rating Mode (Fixed Equipment): T-402 jet flood <span class="eo-rating-flood" data-testid="tab3-rating-flood">' + S.eoFlood.toFixed(1) + '</span> %</p>';
    }
  }
  const t4 = $("section.msq-docked-panel[data-testid=msq-tab-sizing]");
  if (t4) {
    if (S.mode === "guided" && S.beatIdx < 5) { t4.innerHTML = "<section data-testid=\"tab4-preview-card\"><h2>" + MICRO.shell_chrome.workbench_tabs.tab_4.full + "</h2><p>" + (meta ? meta.title : "") + "</p></section>"; }
    else { const d4 = designForReflux(S.reflux); t4.innerHTML = '<section data-testid="tab4-rating-mode"><div data-testid="sizing-mode">' + MICRO.shell_chrome.sizing_modes.rating_label + '</div><dl><div><dt>D_c_m (Fixed)</dt><dd data-testid="tab4-rating-d">' + T402_DESIGN.D_c_m + '</dd></div><div><dt>jet flood (pct)</dt><dd class="eo-rating-flood" data-testid="tab4-rating-flood">' + S.eoFlood.toFixed(1) + '</dd></div></dl></section><section data-testid="tab4-design-mode"><div data-testid="sizing-mode-design">' + MICRO.shell_chrome.sizing_modes.design_label + '</div><dl><div><dt>D_c_m (Calculated)</dt><dd data-testid="tab4-design-d">' + d4.D_c_m + '</dd></div><div><dt>C_BM_current_USD</dt><dd data-testid="tab4-design-cbm">' + d4.C_BM_current_USD + '</dd></div></dl></section>'; }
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
  $$("[data-testid=msq-workbench-tabs] button").forEach((b) => b.setAttribute("aria-selected", b.getAttribute("data-tab-btn") === id ? "true" : "false"));
  for (const tid of ["msq-tab-specs", "msq-tab-plots", "msq-tab-safety", "msq-tab-sizing"]) { const el = $("section.msq-docked-panel[data-testid=" + tid + "]"); if (el) el.style.display = tid === id ? "block" : "none"; }
}
function renderAll() { renderPFD(); renderTab1(); renderTab2(); renderTabs34(); renderClue(); renderBeat(); renderQuestBar(); renderHints(); }
document.addEventListener("DOMContentLoaded", () => {
  buildLanding();
  $$("[data-testid=pfd-scope-a]").forEach((b) => b.addEventListener("click", () => { S.scope = "scope_a_one_pass"; interrupt("QUEST_SWITCH"); renderPFD(); }));
  $$("[data-testid=pfd-scope-b]").forEach((b) => b.addEventListener("click", () => { S.scope = "scope_b_recycle"; interrupt("QUEST_SWITCH"); renderPFD(); }));
  $$("[data-testid=pfd-show-full]").forEach((b) => b.addEventListener("click", () => { S.scope = "scope_d_full_plant"; interrupt("QUEST_SWITCH"); renderPFD(); }));
  $$("[data-testid=msq-workbench-tabs] button").forEach((b) => b.addEventListener("click", () => setTab(b.getAttribute("data-tab-btn"), false)));
  $("[data-testid=quest-play]").addEventListener("click", play);
  $("[data-testid=quest-pause]").addEventListener("click", () => { S.playing = false; renderQuestBar(); });
  $("[data-testid=quest-back]").addEventListener("click", () => { S.beatIdx = Math.max(0, S.beatIdx - 1); applyBeat(); });
  $("[data-testid=quest-next]").addEventListener("click", () => { const b = beats(); S.beatIdx = Math.min(b.length - 1, S.beatIdx + 1); applyBeat(); });
  $("[data-testid=quest-replay]").addEventListener("click", () => { applyBeat(); });
  $$(".msq-speed-btn").forEach((b) => b.addEventListener("click", () => { S.speed = Number(b.getAttribute("data-speed")); renderQuestBar(); if (S.playing) scheduleBeat(); }));
  $("[data-testid=quest-try-it]").addEventListener("click", () => { S.showTryIt = true; S.idleSec = 0; S.hintLevel = 0; renderHints(); startHintTimer(); });
  $("[data-testid=msq-reset-btn]").addEventListener("click", () => { interrupt("RESET"); S.tDrum = T_NOM; S.beatIdx = 0; S.scope = "scope_a_one_pass"; S.selectedTag = "R-403"; renderAll(); });
  RealEOSolverAdapter.getState().then((st) => { if (st) applyEOState(st); });
  window.__MSQ__ = S;
  window.__MSQ_DWELL__ = dwell;
});
"""

HTML_TEMPLATE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>__TITLE__</title><style>__CSS__</style></head><body><div class="msq-shell">
<div data-zone="viewport-gate" data-testid="msq-viewport-gate" class="msq-viewport-gate"><h1>__GATE_TITLE__</h1><p>__GATE_BODY__</p><p>__GATE_HINT__</p></div>
<section data-zone="landing-grid" data-testid="msq-landing" class="msq-landing"></section>
<div id="workbench-root" style="display:none">
<header data-zone="topbar" data-testid="msq-top-bar" class="msq-top-bar"><div data-testid="msq-tier-switcher"></div><div data-testid="msq-quest-selector"></div><div data-testid="msq-mode-toggle" id="msq-mode-toggle">__MODE_GUIDED__</div><div data-testid="msq-solver-status">__SOLVER_OK__</div><button data-testid="msq-reset-btn">__RESET__</button><div data-testid="msq-boundary-badge">__BADGE_A__</div></header>
<div class="msq-main-row">
<div class="msq-left-col">
<section data-testid="pfd-scope-view">
<div data-testid="pfd-scope-toggle" role="group"><button data-testid="pfd-scope-a">__SCOPE_A_NAME__</button><button data-testid="pfd-scope-b">__SCOPE_B_NAME__</button><button data-testid="pfd-show-full">Show Full Plant</button></div>
<div data-testid="pfd-boundary-badge">__BADGE_A__</div><div data-testid="pfd-boundary-stream">S-18</div><span data-testid="pfd-boundary-fixed" class="msq-pill">Fixed</span>
</section>
<section data-zone="pfd-stage" data-testid="pfd-canvas-dock">__PFD_SVG__</section>
<div id="clue-host" data-zone="clue-popover"></div>
<p data-testid="quest-beat-script" id="quest-beat-script"></p>
<section data-testid="try-it-panel" style="display:none"></section>
<p data-testid="graduation-prompt" class="msq-graduation" style="display:none"></p>
</div>
<main class="msq-right-col" data-zone="workbench">
<nav data-testid="msq-workbench-tabs" class="msq-tab-strip" role="tablist"><button type="button" role="tab" data-tab-btn="msq-tab-specs" data-testid="msq-tab-specs" aria-controls="panel-msq-tab-specs" aria-selected="true">__TAB1__</button><button type="button" role="tab" data-tab-btn="msq-tab-plots" data-testid="msq-tab-plots" aria-controls="panel-msq-tab-plots" aria-selected="false">__TAB2__</button><button type="button" role="tab" data-tab-btn="msq-tab-safety" data-testid="msq-tab-safety" aria-controls="panel-msq-tab-safety" aria-selected="false">__TAB3__</button><button type="button" role="tab" data-tab-btn="msq-tab-sizing" data-testid="msq-tab-sizing" aria-controls="panel-msq-tab-sizing" aria-selected="false">__TAB4__</button></nav>
<section id="panel-msq-tab-specs" data-testid="msq-tab-specs" class="msq-docked-panel" role="tabpanel"></section>
<section id="panel-msq-tab-plots" data-testid="msq-tab-plots" class="msq-docked-panel" role="tabpanel" style="display:none"></section>
<section id="panel-msq-tab-safety" data-testid="msq-tab-safety" class="msq-docked-panel" role="tabpanel" style="display:none"></section>
<section id="panel-msq-tab-sizing" data-testid="msq-tab-sizing" class="msq-docked-panel" role="tabpanel" style="display:none"></section>
</main>
</div>
<section data-zone="eo-native-workbench" data-testid="eo-native-workbench" data-reserved="true" data-unlocked="false" style="display:none"><h2>EO Native Workbench</h2><p>Reserved for the full Methanol EO Explorer. This slot unlocks in 4th-Year and PhD.</p></section>
<footer data-zone="quest-dock" data-testid="msq-quest-bar" class="msq-quest-bar"><button data-testid="quest-play">__PLAY__</button><button data-testid="quest-pause">__PAUSE__</button><button data-testid="quest-back">__BACK__</button><button data-testid="quest-next">__NEXT__</button><button data-testid="quest-replay">__REPLAY__</button><button data-testid="quest-try-it">__TRY_IT__</button><span data-testid="quest-beat-label" id="quest-beat-label"></span><span data-testid="quest-dwell" id="quest-dwell"></span><span data-testid="quest-gen" id="quest-gen" class="quest-gen-hidden" aria-hidden="true">0</span><span class="msq-speed-group"><button class="msq-speed-btn" data-testid="quest-speed-0.75" data-speed="0.75">0.75x</button><button class="msq-speed-btn" data-testid="quest-speed-1" data-speed="1">1x</button><button class="msq-speed-btn" data-testid="quest-speed-1.25" data-speed="1.25">1.25x</button></span></footer>
</div>
</div><script>__JS__</script></body></html>"""


def main():
    out = sys.argv[1]
    micro = MICRO
    scopes = {s["id"]: s for s in AGENT1["flowsheet_scopes"]}
    html = HTML_TEMPLATE
    html = html.replace("__TITLE__", micro["viewport_gate"]["title"])
    html = html.replace("__CSS__", CSS + PFD_CSS)
    pfd_svg = PFD_SVG.replace("<svg ", '<svg data-testid="pfd-root" ', 1)
    html = html.replace("__PFD_SVG__", pfd_svg)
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
    js = js.replace("__SIZING_JS__", SIZING_JS)
    html = html.replace("__JS__", js)
    Path(out).write_text(html)
    print("harness written", out, len(html))


if __name__ == "__main__":
    main()
