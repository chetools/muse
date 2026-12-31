// W15 Guided Process Onboarding (Upgrade on W14 4a9a92c0)
// Synced scrolling process guide beside the live ISO 10628-2 PFD, transitioning
// smoothly into Scenario 1 (S1-01) and a teaser of the 20-scenario 3x3 ladder.

const STORAGE_KEY = "meoh_wb_w15_intro_done";

const BEATS = [
  {
    id: 1,
    phase: "process",
    tag: "All Plant",
    pfdView: "fit",
    units: [],
    title: "From Benchtop Chemistry to Chemical Engineering",
    bubble: "In general chemistry you write one reaction in a flask. Making 5,000 metric tons per day safely and profitably is where chemical engineering begins.",
    rxn: "CO + 2 H2 <-> CH3OH   (exothermic, equilibrium-limited)",
    paragraphs: [
      "If you are exploring chemical engineering for the first time, start with a simple contrast. In a chemistry lab, making methanol looks like a single balanced equation on a whiteboard.",
      "At industrial scale (5,000 metric tons per day of commercial methanol), you cannot just mix carbon monoxide and hydrogen in one giant vessel. You have to supply raw materials safely, manage intense reaction heat, recycle unreacted gas, and purify the product to strict commercial specifications. Everything on the right side of your screen is the live Process Flow Diagram (PFD) for that complete plant."
    ]
  },
  {
    id: 2,
    phase: "process",
    tag: "Thermo vs Kinetics",
    pfdView: "secB",
    units: ["R-403", "E-403A", "E-403B"],
    title: "Thermodynamics, Kinetics, and High Pressure",
    bubble: "Hotter reactors run faster, but methanol synthesis is exothermic, so too much heat lowers equilibrium conversion.",
    rxn: "3 mol gas (CO + 2 H2) -> 1 mol gas (CH3OH),  dH < 0",
    paragraphs: [
      "Chemical engineers constantly balance two competing laws of physics: kinetics (how fast molecules react) and thermodynamics (how far the reaction can go before equilibrium stops it).",
      "Because methanol synthesis releases heat, raising temperature speeds up the catalyst but shifts equilibrium backward toward reactants. Because 3 moles of gas collapse into 1 mole of methanol, running the synthesis loop at high pressure pushes equilibrium forward while heat exchangers (E-403A/B) recover and remove reaction heat."
    ]
  },
  {
    id: 3,
    phase: "process",
    tag: "Section A · Feedstock",
    pfdView: "secA",
    units: ["R-401", "R-402"],
    title: "Making Syngas On-Site from Methane",
    bubble: "Plants do not ship or store huge tanks of toxic CO. Section A reforms natural gas and steam right on site.",
    rxn: "CH4 + H2O <-> CO + 3 H2   (Steam Methane Reforming, ~880 C)",
    paragraphs: [
      "Look at Section A on the PFD. Instead of shipping and storing massive, hazardous inventories of carbon monoxide, the plant starts with natural gas (methane) and steam.",
      "Inside the Steam Methane Reformer (R-401) and Autothermal Reformer (R-402), methane is converted in situ into synthesis gas (CO, CO2, and H2) at roughly 880 C, then cooled and compressed to feed the synthesis loop."
    ]
  },
  {
    id: 4,
    phase: "process",
    tag: "Section B · Core Reactor",
    pfdView: "secB",
    units: ["R-403"],
    title: "Start at the Heart of the Plant: Converter R-403",
    bubble: "Rather than reading left to right, start where methanol is actually made. Per-pass conversion in R-403 is only ~23%.",
    rxn: "R-403 base: 250.0 C, single-pass conversion ~23.3%",
    paragraphs: [
      "Experienced process engineers rarely read a PFD strictly left to right. They start at the reactor where the value is created: methanol converter R-403 in Section B.",
      "Even over a copper-zinc-alumina catalyst at 250 C, equilibrium and catalyst temperature limits restrict single-pass conversion to roughly 23%. More than three-quarters of the gas leaves R-403 unreacted."
    ]
  },
  {
    id: 5,
    phase: "process",
    tag: "Section B · Recycle & Purge",
    pfdView: "secB",
    units: ["C-404", "SP-401"],
    traceStream: "recycle",
    title: "Why Build Four Reactors? The Recycle Loop and Purge",
    bubble: "Follow the pointer tracing the recycle loop: instead of building a row of reactors in series, we separate out methanol and send unreacted gas right back to R-403.",
    rxn: "Recycle loop (S-23 -> S-27 -> C-404 -> S-28 -> R-403) + Purge SP-401",
    paragraphs: [
      "Because methanol synthesis is exothermic, we have to balance reaction speed against equilibrium, which leaves per-pass conversion low. After one pass through R-403, most of the synthesis gas is still unreacted.",
      "We could bolt a second, third, and fourth reactor in series, paying for massive vessels each time. Instead, we condense out the liquid methanol and use compressor C-404 to recycle the unreacted gas right back to the front of the same reactor (follow the animated pointer tracing S-23, S-27, and S-28 on the PFD).",
      "Why not recycle 100% of the gas? Trace non-reacting inerts (methane, nitrogen, argon) enter with the fresh feed and would build up until the loop chokes, so purge splitter SP-401 continuously bleeds a small fraction."
    ]
  },
  {
    id: 6,
    phase: "process",
    tag: "Section B · Flash & Scope",
    pfdView: "secB",
    units: ["E-407", "V-402"],
    title: "Flash Separation and Real vs. Simplified Chemistry",
    bubble: "Cooler E-407 and HP Flash V-402 condense crude liquid methanol at ~40 C. Note how we simplify trace commercial side reactions here.",
    rxn: "Commercial trace side products: DME (CH3OCH3), acetone, ethanol",
    paragraphs: [
      "After leaving R-403, the hot effluent is cooled in E-407 and enters high-pressure flash drum V-402 at about 40 C. Light unreacted gases rise to the recycle loop while crude liquid methanol and water drop out the bottom.",
      "Model scope note: real commercial reactors also generate trace amounts of side products such as dimethyl ether (DME), acetone, and higher alcohols including ethanol. Those trace impurities matter heavily in commercial purification, while this simulator intentionally simplifies them so you can focus on core mass, energy, recycle, and separation physics."
    ]
  },
  {
    id: 7,
    phase: "process",
    tag: "Section C · Purification",
    pfdView: "secC",
    units: ["T-401", "T-402"],
    title: "Distillation to Commercial Grade AA Purity",
    bubble: "Low-quality product cannot be sold. Columns T-401 and T-402 purify crude methanol to Grade AA (>= 99.85 wt%) without flooding the trays.",
    rxn: "IMPCA Grade AA spec: >= 99.85 wt% MeOH, <= 0.10 wt% H2O",
    paragraphs: [
      "Crude methanol from the flash drum still contains dissolved light gases and water, which cannot be sold on the commercial market.",
      "In Section C, topping column T-401 strips light ends, and 60-stage NRTL refining column T-402 separates methanol from water to hit IMPCA Grade AA purity (99.92 wt% MeOH at base). Pushing purity too hard spikes reboiler steam cost and drives T-402 toward physical jet flooding."
    ]
  },
  {
    id: 8,
    phase: "workbench",
    tag: "Scenario 1 · Economics",
    pfdView: "secB",
    units: ["R-403"],
    caseId: "S1-01",
    spotlightIds: ["top-margin-val", "status-pill"],
    title: "Now You Are Ready for Scenario 1: Quality and Margin",
    bubble: "We just revealed the live workbench on Scenario 1. Watch the Operating Margin and safety pill: every engineering decision balances purity, profit, and safe limits.",
    paragraphs: [
      "Now the introductory guide steps aside and reveals the live Equation-Oriented workbench on Scenario 1 (Reactor Temperature Trade-Off).",
      "Ultimately, every chemical plant is a commercial process. Off-spec methanol cannot be sold, and exceeding equipment Integrity Operating Windows (IOW) or Safe Operating Limits (SOL) damages catalysts or floods towers. Use the sliders to watch live Operating Margin and safety status respond."
    ]
  },
  {
    id: 9,
    phase: "workbench",
    tag: "20 Scenarios · 3x3 Preview",
    pfdView: "secC",
    units: ["T-402"],
    caseId: "S5-04",
    caseState: { x: 42, y: 0.8, rowIdx: 1, colIdx: 1 },
    spotlightIds: ["btn-open-playbook", "btn-case-label"],
    title: "A Glimpse Ahead: From 1-Variable Curves to 3x3 Arrays",
    bubble: "These 3x3 multi-panel contour maps (S5-04) look intricate right now, and that is the point. Across 20 scenarios, each step pushes just past your comfort zone until these maps feel intuitive.",
    paragraphs: [
      "This preview jumps to a 5-variable capstone case (S5-04, 3x3 contour array) so you can see the kind of coupled design landscape you will eventually navigate.",
      "You are not expected to decode these contour lines yet. Chapters 1 through 5 build one small, earnable step at a time from single-variable trade-offs up to full multi-variable plant optimization."
    ]
  },
  {
    id: 10,
    phase: "workbench",
    tag: "Ready for Scenario 1",
    pfdView: "secB",
    units: ["R-403"],
    caseId: "S1-01",
    spotlightIds: ["btn-tour", "x-slider"],
    title: "Step Into Scenario 1 Guided Tour",
    bubble: "Click Start Scenario 1 to jump straight into Step 1 of Scenario 1's guided tour. You can reopen Process Intro from the top bar anytime.",
    paragraphs: [
      "You are back at Scenario 1 nominal conditions. Clicking Start Scenario 1 hands off directly into Scenario 1's interactive guided tour so you can test your first engineering trade-off right away."
    ]
  }
];

let active = false;
let currentIdx = 0;
let userScrolling = false;
let scrollPauseTimer = null;
let dragOffset = { x: 0, y: 0 };
let isDragging = false;
let dragStart = { x: 0, y: 0 };

function bridge() {
  return window.W9Bridge || null;
}

function shouldSkipOnBoot() {
  try {
    // Drawer URL-sync rewrites the query (dropping intro=1) before this
    // module boots; index.html captured the original search in <head>.
    const params = new URLSearchParams(
      window.__WB_INITIAL_SEARCH ?? window.location.search);
    if (params.get("skip_intro") === "1" || params.get("tour") === "off") return true;
    if (params.get("intro") === "1") return false;
    if (params.get("intro") === "0") return true;
    // Deep link to a specific case (other than the default S1-01) must
    // not be hijacked by the first-visit intro; intro=1 forces it.
    const deepCase = params.get("case");
    if (deepCase && deepCase.toUpperCase() !== "S1-01") return true;
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch (_) {
    return false;
  }
}

function markCompleted() {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch (_) {}
}

function setPfdSection(view) {
  if (!view) return;
  const btn = document.querySelector(`[data-pfd-view="${view}"]`);
  if (btn && !btn.classList.contains("active")) {
    btn.click();
  }
}

let tracerRaf = null;

function clearRecycleTracer() {
  if (tracerRaf !== null) {
    cancelAnimationFrame(tracerRaf);
    tracerRaf = null;
  }
  document.querySelectorAll("#w15-recycle-tracer").forEach(el => el.remove());
}

function startRecycleTracer() {
  clearRecycleTracer();
  const svgs = Array.from(document.querySelectorAll("#pfd-pane svg"));
  let targetSvg = null;
  let segs = [];
  for (const svg of svgs) {
    const rect = svg.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) continue;
    const found = ["s23", "s27", "s28"]
      .map(sid => svg.querySelector(`path.pfd-pipe[data-sid="${sid}"]`))
      .filter(Boolean);
    if (found.length >= 2) {
      targetSvg = svg;
      segs = found;
      break;
    }
  }
  if (!targetSvg || segs.length === 0) return;

  const NS = "http://www.w3.org/2000/svg";
  const g = document.createElementNS(NS, "g");
  g.setAttribute("id", "w15-recycle-tracer");
  g.setAttribute("pointer-events", "none");

  const segMeta = [];
  let totalLen = 0;
  segs.forEach(p => {
    const len = typeof p.getTotalLength === "function" ? p.getTotalLength() : 0;
    if (len <= 0) return;
    const hi = document.createElementNS(NS, "path");
    hi.setAttribute("d", p.getAttribute("d") || "");
    hi.setAttribute("fill", "none");
    hi.setAttribute("stroke", "#1d4ed8");
    hi.setAttribute("stroke-width", "3.2");
    hi.setAttribute("stroke-dasharray", "7 5");
    hi.setAttribute("stroke-linecap", "round");
    hi.setAttribute("opacity", "0.9");
    g.appendChild(hi);
    segMeta.push({ el: p, start: totalLen, len });
    totalLen += len;
  });
  if (totalLen <= 0) return;

  const pointer = document.createElementNS(NS, "g");
  const halo = document.createElementNS(NS, "circle");
  halo.setAttribute("r", "10");
  halo.setAttribute("fill", "rgba(29, 78, 216, 0.16)");
  const arrow = document.createElementNS(NS, "polygon");
  arrow.setAttribute("points", "-7,-5 9,0 -7,5");
  arrow.setAttribute("fill", "#1d4ed8");
  arrow.setAttribute("stroke", "#ffffff");
  arrow.setAttribute("stroke-width", "1.4");
  pointer.appendChild(halo);
  pointer.appendChild(arrow);
  g.appendChild(pointer);
  targetSvg.appendChild(g);

  const periodMs = 3400;
  const t0 = performance.now();
  const step = (now) => {
    if (!active || !g.isConnected) {
      clearRecycleTracer();
      return;
    }
    const dist = (((now - t0) % periodMs) / periodMs) * totalLen;
    let chosen = segMeta[segMeta.length - 1];
    for (const s of segMeta) {
      if (dist >= s.start && dist <= s.start + s.len) {
        chosen = s;
        break;
      }
    }
    const localD = Math.max(0, Math.min(chosen.len, dist - chosen.start));
    const p1 = chosen.el.getPointAtLength(localD);
    const p2 = chosen.el.getPointAtLength(Math.min(chosen.len, localD + 2));
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * (180 / Math.PI);
    pointer.setAttribute("transform", `translate(${p1.x.toFixed(1)}, ${p1.y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
    tracerRaf = requestAnimationFrame(step);
  };
  tracerRaf = requestAnimationFrame(step);
}

function selectCaseById(caseId, caseState) {
  const b = bridge();
  if (!b || !caseId) return;
  const cur = b.getCase ? b.getCase() : null;
  if (!cur || cur.id !== caseId) {
    // Scope to the playbook: the tour bubble also carries data-case-id
    // and clicking it does not switch cases (Beat 10 return bug).
    const caseBtn = document.querySelector(
      `#playbook-drawer [data-case-id="${caseId}"]`);
    if (caseBtn) {
      caseBtn.click();
    } else if (caseId === "S1-01") {
      b.selectCase(0);
    } else if (caseId === "S5-04") {
      b.selectCase(19);
    } else if (caseId === "S5-01") {
      b.selectCase(16);
    }
  }
  if (caseState && b.getState && b.getCase) {
    const st = b.getState();
    const c = b.getCase();
    if (st && c) {
      if (caseState.x !== undefined) st.xVal = caseState.x;
      if (caseState.y !== undefined) st.yVal = caseState.y;
      if (c.colAxis && caseState.colIdx !== undefined) c.colAxis.activeIdx = caseState.colIdx;
      if (c.rowAxis && caseState.rowIdx !== undefined) c.rowAxis.activeIdx = caseState.rowIdx;
      const xEl = document.getElementById("x-slider");
      const yEl = document.getElementById("y-slider");
      if (xEl && caseState.x !== undefined) xEl.value = caseState.x;
      if (yEl && caseState.y !== undefined) yEl.value = caseState.y;
      if (b.renderAll) b.renderAll();
      else if (b.renderLiveValues) b.renderLiveValues();
    }
  }
}

function applyUnitSpotlight(units) {
  document.querySelectorAll("#pfd-pane .pfd-unit.w12-unit-active").forEach(el => {
    el.classList.remove("w12-unit-active");
  });
  if (!units || units.length === 0) {
    document.body.classList.remove("w15-pfd-spotlight");
    return;
  }
  document.body.classList.add("w15-pfd-spotlight");
  units.forEach(uid => {
    document.querySelectorAll(`#pfd-pane .pfd-unit[data-unit="${uid}"]`).forEach(el => {
      el.classList.add("w12-unit-active");
    });
  });
}

function clearUiSpotlights() {
  document.querySelectorAll(".w15-ui-spotlight").forEach(el => {
    el.classList.remove("w15-ui-spotlight");
  });
}

function applyUiSpotlights(ids) {
  clearUiSpotlights();
  if (!ids || !ids.length) return;
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add("w15-ui-spotlight");
  });
}

function buildDom() {
  if (document.getElementById("onboarding-doc-pane")) return;

  const stageBody = document.getElementById("stage-body");
  const plotsPane = document.getElementById("plots-pane");
  if (!stageBody || !plotsPane) return;

  // 1. Left Process Introduction Document Pane
  const docPane = document.createElement("aside");
  docPane.id = "onboarding-doc-pane";
  docPane.setAttribute("aria-label", "Process Introduction Guide");

  const header = document.createElement("div");
  header.className = "w15-doc-header";
  header.innerHTML = `
    <div class="w15-doc-title-group">
      <p class="w15-doc-kicker">Process Introduction · 10-Step Walkthrough</p>
      <h1 class="w15-doc-title">How a Commercial Methanol Plant Works</h1>
    </div>
    <button id="btn-skip-onboarding" type="button">Skip to Scenario 1</button>
  `;
  docPane.appendChild(header);

  const scroller = document.createElement("div");
  scroller.id = "w15-doc-scroll";
  scroller.className = "w15-doc-scroll";

  BEATS.filter(b => b.phase === "process").forEach(beat => {
    const card = document.createElement("article");
    card.className = "w15-beat-card";
    card.dataset.onboardBeat = String(beat.id);
    card.setAttribute("tabindex", "0");

    const meta = document.createElement("div");
    meta.className = "w15-beat-meta";
    const numSpan = document.createElement("span");
    numSpan.className = "w15-beat-num";
    numSpan.textContent = `Step ${beat.id} of ${BEATS.length}`;
    const tagSpan = document.createElement("span");
    tagSpan.className = "w15-beat-tag";
    tagSpan.textContent = beat.tag;
    meta.appendChild(numSpan);
    meta.appendChild(tagSpan);
    card.appendChild(meta);

    const h2 = document.createElement("h2");
    h2.className = "w15-beat-heading";
    h2.textContent = beat.title;
    card.appendChild(h2);

    if (beat.rxn) {
      const rxn = document.createElement("div");
      rxn.className = "w15-rxn-box";
      rxn.textContent = beat.rxn;
      card.appendChild(rxn);
    }

    beat.paragraphs.forEach(pText => {
      const p = document.createElement("p");
      p.className = "w15-beat-body";
      p.textContent = pText;
      card.appendChild(p);
    });

    card.addEventListener("click", () => {
      goToBeat(beat.id - 1, { scrollDoc: false });
    });
    card.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        goToBeat(beat.id - 1, { scrollDoc: false });
      }
    });
    scroller.appendChild(card);
  });

  scroller.addEventListener("wheel", () => {
    userScrolling = true;
    clearTimeout(scrollPauseTimer);
    scrollPauseTimer = setTimeout(() => { userScrolling = false; }, 1200);
  }, { passive: true });

  docPane.appendChild(scroller);
  stageBody.insertBefore(docPane, plotsPane);

  // 2. Floating Synced Bubble
  const bubble = document.createElement("section");
  bubble.id = "onboarding-bubble";
  bubble.setAttribute("role", "dialog");
  bubble.setAttribute("aria-label", "Guided Process Walkthrough");
  bubble.innerHTML = `
    <div class="w15-bubble-head" id="w15-bubble-drag">
      <span class="w15-bubble-step" id="w15-bubble-step">Step 1 / 10</span>
      <span class="w15-bubble-peek">Hold Space or drag to peek</span>
    </div>
    <div class="w15-bubble-content">
      <h3 class="w15-bubble-title" id="w15-bubble-title"></h3>
      <p class="w15-bubble-text" id="w15-bubble-text"></p>
    </div>
    <div class="w15-bubble-foot">
      <button type="button" class="w15-btn" id="w15-btn-skip-bubble">Skip</button>
      <div class="w15-btn-row">
        <button type="button" class="w15-btn" id="w15-btn-prev">Back</button>
        <button type="button" class="w15-btn w15-btn-primary" id="w15-btn-next">Next</button>
      </div>
    </div>
  `;
  document.body.appendChild(bubble);

  // Wire controls
  document.getElementById("btn-skip-onboarding").addEventListener("click", () => finishOnboarding({ startScenarioTour: false }));
  document.getElementById("w15-btn-skip-bubble").addEventListener("click", () => finishOnboarding({ startScenarioTour: false }));
  document.getElementById("w15-btn-prev").addEventListener("click", () => goToBeat(currentIdx - 1));
  document.getElementById("w15-btn-next").addEventListener("click", () => {
    if (currentIdx >= BEATS.length - 1) finishOnboarding({ startScenarioTour: true });
    else goToBeat(currentIdx + 1);
  });

  // Wire W14-style drag-to-peek spring-back on bubble header
  const dragHead = document.getElementById("w15-bubble-drag");
  dragHead.addEventListener("pointerdown", e => {
    isDragging = true;
    dragStart = { x: e.clientX, y: e.clientY };
    bubble.style.transition = "none";
    dragHead.setPointerCapture(e.pointerId);
  });
  dragHead.addEventListener("pointermove", e => {
    if (!isDragging) return;
    dragOffset.x = e.clientX - dragStart.x;
    dragOffset.y = e.clientY - dragStart.y;
    bubble.style.transform = `translate(${dragOffset.x}px, ${dragOffset.y}px)`;
  });
  const springBack = () => {
    if (!isDragging) return;
    isDragging = false;
    dragOffset = { x: 0, y: 0 };
    bubble.style.transition = "transform 0.22s ease, opacity 0.14s ease";
    bubble.style.transform = "translate(0px, 0px)";
  };
  dragHead.addEventListener("pointerup", springBack);
  dragHead.addEventListener("pointercancel", springBack);

  // Wire topbar Process Intro re-entry button
  const introBtn = document.getElementById("btn-process-intro");
  if (introBtn) {
    introBtn.addEventListener("click", () => startOnboarding(0));
  }

  // Keyboard navigation + Space hold-to-peek while onboarding is open
  document.addEventListener("keydown", e => {
    if (!active) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (currentIdx >= BEATS.length - 1) finishOnboarding({ startScenarioTour: true });
      else goToBeat(currentIdx + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goToBeat(currentIdx - 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      finishOnboarding({ startScenarioTour: false });
    } else if (e.code === "Space" && !e.repeat) {
      e.preventDefault();
      bubble.classList.add("w15-peeking");
    }
  });
  document.addEventListener("keyup", e => {
    if (!active) return;
    if (e.code === "Space") {
      bubble.classList.remove("w15-peeking");
    }
  });
}

function goToBeat(idx, opts = { scrollDoc: true }) {
  const clamped = Math.max(0, Math.min(BEATS.length - 1, idx));
  currentIdx = clamped;
  const beat = BEATS[clamped];

  // Toggle left onboarding doc vs live workbench plots/console
  const inProcessDoc = beat.phase === "process";
  document.body.classList.toggle("w15-onboarding-active", inProcessDoc);
  // Dock navigation bar into a dedicated non-overlapping flex footer during Steps 1-7;
  // float over the right PFD area (outside the plot grid) during Steps 8-10.
  const bubbleEl = document.getElementById("onboarding-bubble");
  const docPaneEl = document.getElementById("onboarding-doc-pane");
  if (bubbleEl) {
    bubbleEl.classList.toggle("w15-docked-footer", inProcessDoc);
    bubbleEl.style.transform = "";
    const mainEl = document.querySelector("main") || document.body;
    if (inProcessDoc && docPaneEl && bubbleEl.parentElement !== docPaneEl) {
      docPaneEl.appendChild(bubbleEl);
    } else if (!inProcessDoc && bubbleEl.parentElement !== mainEl) {
      mainEl.appendChild(bubbleEl);
    }
  }

  // Switch case when transitioning to workbench preview beats (Beats 8-10)
  if (!inProcessDoc && beat.caseId) {
    selectCaseById(beat.caseId, beat.caseState);
  }

  // Sync PFD section, unit spotlight, and optional active stream tracer
  if (beat.pfdView) setPfdSection(beat.pfdView);
  applyUnitSpotlight(beat.units);
  applyUiSpotlights(beat.spotlightIds || []);
  if (beat.traceStream === "recycle") {
    setTimeout(() => { if (active && BEATS[currentIdx].traceStream === "recycle") startRecycleTracer(); }, 80);
  } else {
    clearRecycleTracer();
  }

  // Update active card & smooth scroll in document pane
  document.querySelectorAll(".w15-beat-card").forEach(card => {
    const isMatch = Number(card.dataset.onboardBeat) === beat.id;
    card.classList.toggle("active", isMatch);
    if (isMatch && opts.scrollDoc && !userScrolling && inProcessDoc) {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });

  // Update floating bubble content
  const stepEl = document.getElementById("w15-bubble-step");
  const titleEl = document.getElementById("w15-bubble-title");
  const textEl = document.getElementById("w15-bubble-text");
  const prevBtn = document.getElementById("w15-btn-prev");
  const nextBtn = document.getElementById("w15-btn-next");
  if (stepEl) stepEl.textContent = `Step ${beat.id} / ${BEATS.length} · ${beat.tag}`;
  if (titleEl) titleEl.textContent = beat.title;
  if (textEl) textEl.textContent = beat.bubble;
  if (prevBtn) prevBtn.disabled = clamped === 0;
  if (nextBtn) nextBtn.textContent = clamped === BEATS.length - 1 ? "Start Scenario 1" : "Next";
}

function startOnboarding(startIndex = 0) {
  buildDom();
  const b = bridge();
  // One narrator at a time: tell the tour/drawer state machine in
  // drawer-v4.js to defer the tour (and remember an open Guide for
  // restoration) before the intro surfaces open. Intro first, tour
  // after, is the existing hand-off grammar; this makes the boot
  // sequence match it instead of stacking all three (MW-001).
  const st = (b && b.getState && b.getState()) || {};
  window.dispatchEvent(new CustomEvent("w15:intro-start", {
    detail: { guideOpen: !!st.guideOpen, guideTab: st.guideTab || "guide" }
  }));
  if (b && b.closeDrawers) b.closeDrawers();
  active = true;
  const bubble = document.getElementById("onboarding-bubble");
  if (bubble) bubble.classList.add("open");
  goToBeat(startIndex, { scrollDoc: true });
}

function finishOnboarding(opts = { startScenarioTour: true }) {
  const launchTour = opts && opts.startScenarioTour !== false;
  active = false;
  markCompleted();
  clearRecycleTracer();
  document.body.classList.remove("w15-onboarding-active", "w15-pfd-spotlight");
  applyUnitSpotlight([]);
  clearUiSpotlights();
  const bubble = document.getElementById("onboarding-bubble");
  if (bubble) {
    bubble.classList.remove("open", "w15-peeking");
  }
  selectCaseById("S1-01");
  setPfdSection("fit");
  const b = bridge();
  if (b && b.resetBase) b.resetBase();
  // Hand narration back: drawer-v4.js restores a deferred Guide, or
  // resumes a deferred tour at its step. If neither was deferred, the
  // launch below starts the Scenario 1 tour as before. Skipping the
  // intro also lands here, so a tour requested in the URL (tour=1)
  // still appears after Skip, just never alongside the intro.
  window.dispatchEvent(new CustomEvent("w15:intro-finish"));
  if (launchTour) {
    setTimeout(() => {
      const btnTour = document.getElementById("btn-tour");
      if (btnTour && btnTour.getAttribute("aria-pressed") !== "true") {
        btnTour.click();
      }
    }, 120);
  }
}

window.W15Onboarding = {
  start: startOnboarding,
  finish: finishOnboarding,
  goToBeat,
  getBeatCount: () => BEATS.length,
  isActive: () => active
};

function boot() {
  buildDom();
  if (!shouldSkipOnBoot()) {
    startOnboarding(0);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => setTimeout(boot, 60));
} else {
  setTimeout(boot, 60);
}
