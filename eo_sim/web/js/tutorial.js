// Guided Tutorials player. Complete Module 1 to 4 text is split at
// section headings into numbered steps. Each step shows a short
// Layer 1 card first, with the complete section text in a collapsed
// Layer 2 details block. Each step runs a live plant
// action through callbacks supplied by app.js, then places a
// spotlight ring on the affected unit, stream, banner, or plot.
// Glossary terms render through the document.body portal in
// glossary.js, so definitions never clip inside the player panel.
import { TUTORIAL_CARDS } from "./tutorial_cards.js";

const esc = s => String(s).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
          "'": "&#39;" }[c]));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(predicate, timeout = 30000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) return false;
    await wait(80);
  }
  return true;
}
function click(selector) {
  const el = document.querySelector(selector);
  if (el) el.click();
  return el;
}
function setSlider(selector, value) {
  const el = document.querySelector(selector);
  if (!el) return null;
  el.value = String(value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  return el;
}

const ACTIONS = {
  module1: [
    { note: "Live action: Flowsheet mode, stream 43 selected, refining section centered.",
      target: '[data-owner="s43"] .badge-box',
      run: async ctx => { ctx.closeParity(); ctx.cancelSwap();
        ctx.setMode("flowsheet"); ctx.select("s43");
        ctx.fitSection("refining"); } },
    { note: "Live action: stream 43 purity pinned at 0.9986 mol/mol, T-402 reflux released, plant re-solved.",
      target: '[data-owner="t402"]',
      run: async ctx => { ctx.setMode("flowsheet");
        await ctx.pinPurity(0.9986); ctx.select("t402");
        ctx.fitSection("refining"); } },
    { note: "Live action: base case restored, then a pin request for stream 43 purity screens every release candidate.",
      target: "#swap-banner .swap-title",
      run: async ctx => { ctx.cancelSwap(); await ctx.resetBase();
        ctx.setMode("flowsheet");
        await ctx.requestPin("s43.z.CH3OH"); } },
    { note: "Live action: Plotter sweep runs across a pinned input and records a calculated variable at 21 points.",
      target: "#plot-chart",
      run: async ctx => { ctx.cancelSwap(); ctx.setMode("flowsheet");
        ctx.openPlotter(); await ctx.runSweep(); } },
    { note: "Live action: Model and Parity panel opens with system dimensions and verified residuals.",
      target: "#parity-backdrop .modal",
      run: async ctx => { ctx.cancelSwap(); ctx.openParity(); } },
    { note: "Live action: Flowsheet mode, synthesis loop centered, converter R-403 selected.",
      target: '[data-owner="converter"]',
      run: async ctx => { ctx.closeParity(); ctx.setMode("flowsheet");
        ctx.select("converter"); ctx.fitSection("synthesis"); } },
  ],
  module2: [
    { note: "Live action: What-If Studio grade scenario, purity cursor set to 0.9970 mol/mol, adjoint lever panel opens.",
      target: "#s1-chart",
      run: async ctx => { ctx.closeParity(); ctx.cancelSwap();
        ctx.setMode("studio"); ctx.setScenario("grade");
        await waitFor(() => document.querySelector("#s1-purity"));
        setSlider("#s1-purity", 0.997);
        click("[data-s1-tab='tornado']"); } },
    { note: "Live action: purity cursor moves to 0.9990 mol/mol, past the grade knee.",
      target: "#s1-kpis",
      run: async () => { setSlider("#s1-purity", 0.999); } },
    { note: "Live action: 60-stage T-402 profile panel opens at the selected grade.",
      target: "#s1-panel-profile",
      run: async () => { click("[data-s1-tab='profile']"); } },
    { note: "Live action: adjoint lever ranking panel opens for product purity.",
      target: "#s1-panel-tornado",
      run: async () => { click("[data-s1-tab='tornado']"); } },
    { note: "Live action: margin waterfall panel opens across the purity step.",
      target: "#s1-panel-waterfall",
      run: async () => { click("[data-s1-tab='waterfall']"); } },
    { note: "Live action: selected grade applies as a live pin-and-swap solve, then stream 43 opens on the flowsheet.",
      target: '[data-owner="t402"]',
      run: async ctx => { setSlider("#s1-purity", 0.9985);
        click("#s1-inspect");
        await waitFor(() =>
          document.body.dataset.eoMode === "flowsheet");
        ctx.select("t402"); ctx.fitSection("refining"); } },
  ],
  module3: [
    { note: "Live action: feedstock scenario opens, inert-fraction axis selected, live iso-purity grid solves cell by cell.",
      target: "#s2-chart",
      run: async ctx => { ctx.closeParity(); ctx.cancelSwap();
        ctx.setMode("studio"); ctx.setScenario("feedstock");
        await waitFor(() =>
          document.querySelector("[data-s2-axis='inert']"));
        click("[data-s2-axis='inert']"); } },
    { note: "Live action: grid axis switches to plant load factor, live grid restarts with progress shown.",
      target: "#s2-progress",
      run: async () => { click("[data-s2-axis='load']"); } },
    { note: "Live action: disturbance heatmap panel opens for the operating window.",
      target: "#s2-panel-heatmap",
      run: async () => { click("[data-s2-tab='heatmap']"); } },
    { note: "Live action: carbon fate waterfall opens, grid axis returns to feed inert fraction.",
      target: "#s2-panel-waterfall",
      run: async () => { click("[data-s2-tab='waterfall']");
        click("[data-s2-axis='inert']"); } },
  ],
  module4: [
    { note: "Live action: utility and carbon scenario opens, carbon price set to 0 $/t CO2.",
      target: "#s3-chart",
      run: async ctx => { ctx.closeParity(); ctx.cancelSwap();
        ctx.setMode("studio"); ctx.setScenario("utility");
        await waitFor(() => document.querySelector("#s3-carbon"));
        setSlider("#s3-carbon", 0); } },
    { note: "Live action: carbon price moves to 60 $/t CO2, optimum purge ratio rotates.",
      target: "#s3-optimum",
      run: async () => { setSlider("#s3-carbon", 60); } },
    { note: "Live action: natural gas price moves to 300 $/t, margin optimum re-solves across the frontier.",
      target: "#s3-kpis",
      run: async () => { setSlider("#s3-gas", 300); } },
    { note: "Live action: utility price moves to 15 $/GJ, T-402 duty response appears in the lever traces.",
      target: "#s3-spark-duty",
      run: async () => { setSlider("#s3-steam", 15); } },
    { note: "Live action: carbon price moves to 120 $/t CO2, bottleneck lever table stays in view.",
      target: "#s3-bottlenecks",
      run: async () => { setSlider("#s3-carbon", 120); } },
    { note: "Live action: optimum purge ratio applies to the live plant, purge stream opens on the flowsheet.",
      target: '[data-owner="purge-splitter"]',
      run: async ctx => { click("#s3-inspect");
        await waitFor(() =>
          document.body.dataset.eoMode === "flowsheet");
        ctx.select("purge-splitter"); ctx.fitSection("synthesis"); } },
  ],
};

function splitModule(mod) {
  const host = document.createElement("div");
  host.innerHTML = mod.html;
  const steps = [];
  let current = null;
  for (const node of [...host.childNodes]) {
    if (node.nodeType === 1 && node.tagName === "H4") {
      current = { title: node.textContent.trim(), nodes: [node] };
      steps.push(current);
    } else if (current) {
      current.nodes.push(node);
    } else {
      current = { title: mod.title, nodes: [node] };
      steps.push(current);
    }
  }
  // A preamble step with no section heading merges into step 1, so
  // every numbered step carries one section of complete module text.
  if (steps.length > 1 && steps[0].title === mod.title) {
    steps[1].nodes = [...steps[0].nodes, ...steps[1].nodes];
    steps.shift();
  }
  return steps;
}

export function initTutorial({ modules, glossary, ctx }) {
  const player = document.createElement("section");
  player.id = "tutorial-player";
  player.className = "tutorial-player";
  player.hidden = true;
  player.dataset.busy = "0";
  player.dataset.module = modules[0].id;
  player.dataset.step = "0";
  player.setAttribute("aria-label", "Guided Tutorials player");

  const shortTitles = { module1: "1 Pin-and-Swap",
    module2: "2 Purity Wall", module3: "3 Operating Window",
    module4: "4 Carbon Price" };
  const stepsByModule = {};
  let stepsHtml = "";
  for (const mod of modules) {
    const steps = splitModule(mod);
    stepsByModule[mod.id] = steps;
    steps.forEach((step, index) => {
      const body = document.createElement("div");
      step.nodes.forEach(node => body.appendChild(node.cloneNode(true)));
      const action = (ACTIONS[mod.id] || [])[index] || {};
      const card = (TUTORIAL_CARDS[mod.id] || [])[index] || "";
      stepsHtml +=
        '<section class="tutorial-step" data-tutorial-step="' +
        mod.id + ":" + index + '" hidden>' +
        '<div class="tutorial-step-count">Step ' + (index + 1) +
        " of " + steps.length + ": " + esc(step.title) + "</div>" +
        '<p class="tutorial-action-note">' + esc(action.note || "") +
        "</p>" +
        '<div class="tutorial-card guide-body">' + card + "</div>" +
        '<details class="tutorial-layer2">' +
        "<summary>Go Deeper / Show the Math</summary>" +
        '<div class="tutorial-step-body guide-body">' + body.innerHTML +
        "</div></details></section>";
    });
  }
  const terms = Object.keys(glossary).sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()));
  player.innerHTML =
    '<div class="tutorial-head"><div><h2>Guided Tutorials</h2>' +
    '<p>Modules 1 to 4: a short card first, the full text under ' +
    'Go Deeper, and a live plant action at each step.</p></div>' +
    '<button id="tutorial-close" class="btn" type="button">Close</button>' +
    "</div>" +
    '<div class="tutorial-tabs" role="tablist" aria-label="Tutorial module">' +
    modules.map(mod =>
      '<button type="button" data-tutorial-module="' + mod.id + '">' +
      esc(shortTitles[mod.id] || mod.title) + "</button>").join("") +
    "</div>" +
    '<div class="tutorial-progress" aria-hidden="true">' +
    '<span id="tutorial-progress-bar"></span></div>' +
    '<div id="tutorial-steps">' + stepsHtml + "</div>" +
    '<details id="tutorial-glossary-details">' +
    "<summary>Glossary terms (" + terms.length +
    "): definition, plant location, operational significance</summary>" +
    '<div id="tutorial-glossary-index">' +
    terms.map(term =>
      '<button class="gloss tutorial-gloss-term" type="button" ' +
      'data-glossary="' + esc(term) + '">' + esc(term) +
      "</button>").join("") +
    "</div></details>" +
    '<div class="tutorial-controls">' +
    '<button id="tutorial-prev" class="btn" type="button">Previous Step</button>' +
    '<button id="tutorial-run" class="btn" type="button">Run Step</button>' +
    '<button id="tutorial-next" class="btn primary" type="button">Next Step</button>' +
    "</div>";
  document.body.appendChild(player);

  const ring = document.createElement("div");
  ring.id = "tutorial-spotlight";
  ring.className = "tutorial-spotlight";
  ring.hidden = true;
  ring.setAttribute("aria-hidden", "true");
  document.body.appendChild(ring);

  let moduleId = modules[0].id;
  let stepIndex = 0;
  let targetSelector = null;
  let started = false;

  const CLIPPING_OVERFLOW = new Set(["hidden", "auto", "scroll", "clip"]);
  // Visible part of a target: its box intersected with the viewport
  // and every clipping ancestor. An SVG ancestor clips to its own
  // viewport. An HTML ancestor clips per axis only where its
  // computed overflow clips, so a target panned past the PFD pane
  // edge reports only the part still inside the pane.
  function clippedTarget(el) {
    const rect = el.getBoundingClientRect();
    const clip = { left: 0, top: 0, right: window.innerWidth,
                   bottom: window.innerHeight };
    for (let node = el.parentElement; node;
         node = node.parentElement) {
      const isSvg = node.namespaceURI ===
          "http://www.w3.org/2000/svg" &&
        node.tagName.toLowerCase() === "svg";
      let clipX = isSvg, clipY = isSvg;
      if (!isSvg) {
        const style = window.getComputedStyle(node);
        clipX = CLIPPING_OVERFLOW.has(style.overflowX);
        clipY = CLIPPING_OVERFLOW.has(style.overflowY);
      }
      if (!clipX && !clipY) continue;
      const box = node.getBoundingClientRect();
      if (clipX) {
        clip.left = Math.max(clip.left, box.left);
        clip.right = Math.min(clip.right, box.right);
      }
      if (clipY) {
        clip.top = Math.max(clip.top, box.top);
        clip.bottom = Math.min(clip.bottom, box.bottom);
      }
      if (clip.right <= clip.left || clip.bottom <= clip.top) break;
    }
    const visible = {
      left: Math.max(rect.left, clip.left),
      top: Math.max(rect.top, clip.top),
      right: Math.min(rect.right, clip.right),
      bottom: Math.min(rect.bottom, clip.bottom),
    };
    visible.width = Math.max(0, visible.right - visible.left);
    visible.height = Math.max(0, visible.bottom - visible.top);
    const area = rect.width * rect.height;
    return { rect, clip, visible,
             fraction: area > 0
               ? visible.width * visible.height / area : 0 };
  }
  // On step activation, a PFD target that is clipped, or too close
  // to a clip edge for the padded ring, is panned into the visible
  // PFD viewport first. Other targets scroll into view as before.
  function bringTargetIntoView(el) {
    const pfd = el.closest("#pfd");
    if (!pfd) {
      el.scrollIntoView({ block: "center", inline: "center",
                          behavior: "instant" });
      return;
    }
    const pad = 6;
    const before = clippedTarget(el);
    const clean = before.fraction >= 0.999 &&
      before.rect.left - before.clip.left >= pad &&
      before.clip.right - before.rect.right >= pad &&
      before.rect.top - before.clip.top >= pad &&
      before.clip.bottom - before.rect.bottom >= pad;
    if (!clean && ctx.panToOwner) {
      const ownerEl = el.closest("[data-owner]");
      const owner = ownerEl && ownerEl.dataset.owner;
      if (owner) ctx.panToOwner(owner, false);
    }
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (cx < 0 || cx > window.innerWidth ||
        cy < 0 || cy > window.innerHeight) {
      pfd.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }
  function placeRing(scroll) {
    const modalOpen = !!document.querySelector(
      "#parity-backdrop:not([hidden])");
    if ((player.hidden && !modalOpen) || !targetSelector) {
      ring.hidden = true; return;
    }
    const el = document.querySelector(targetSelector);
    if (!el || el.closest("[hidden]")) { ring.hidden = true; return; }
    if (scroll) bringTargetIntoView(el);
    const { clip, visible, fraction } = clippedTarget(el);
    if (visible.width <= 0 || visible.height <= 0 || fraction < 0.5) {
      ring.hidden = true; return;
    }
    if (window.innerWidth < 1280 && !player.hidden &&
        !el.closest("#tutorial-player, #parity-backdrop")) {
      const pr = player.getBoundingClientRect();
      const cx = visible.left + visible.width / 2;
      const cy = visible.top + visible.height / 2;
      if (cx >= pr.left && cx <= pr.right && cy >= pr.top && cy <= pr.bottom) {
        ring.hidden = true; return;   // target behind the sheet
      }
    }
    // Ring geometry follows the FULL target box padded by 6 px,
    // clamped only to the viewport (2 px inset). Clamping the ring
    // to clipping ancestors instead shrank it by the clipped amount
    // on scenario charts and the s43 badge (44-174 px alignment
    // errors in the 44-finding triage): the ring must outline the
    // target the step acted on, not only its clipped sliver. The
    // <50%-visible hide rule above still suppresses the ring when
    // the target is mostly clipped away.
    const pad = 6;
    const full = el.getBoundingClientRect();
    const left = Math.max(2, full.left - pad);
    const top = Math.max(2, full.top - pad);
    const width = Math.min(window.innerWidth - 4, full.width + pad * 2);
    const height = Math.min(window.innerHeight - 4,
                            full.height + pad * 2);
    if (width <= 0 || height <= 0) {
      ring.hidden = true; return;
    }
    ring.style.left = left + "px";
    ring.style.top = top + "px";
    ring.style.width = width + "px";
    ring.style.height = height + "px";
    ring.hidden = false;
  }
  let ringRaf = 0;
  function scheduleRing() {
    if (ringRaf) return;
    ringRaf = requestAnimationFrame(() => {
      ringRaf = 0;
      placeRing(false);
      if (!player.hidden || document.querySelector(
            "#parity-backdrop:not([hidden])")) scheduleRing();
    });
  }
  function refresh() { scheduleRing(); }

  function renderStep() {
    player.dataset.module = moduleId;
    player.dataset.step = String(stepIndex);
    player.querySelectorAll("[data-tutorial-module]").forEach(btn => {
      const active = btn.dataset.tutorialModule === moduleId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    player.querySelectorAll(".tutorial-step").forEach(el => {
      const active = el.dataset.tutorialStep ===
        moduleId + ":" + stepIndex;
      el.hidden = !active;
      el.classList.toggle("active", active);
    });
    const total = stepsByModule[moduleId].length;
    player.querySelector("#tutorial-progress-bar").style.width =
      ((stepIndex + 1) / total * 100) + "%";
    player.scrollTop = 0;
  }

  async function runCurrent() {
    const action = (ACTIONS[moduleId] || [])[stepIndex];
    renderStep();
    if (!action) return;
    player.dataset.busy = "1";
    player.querySelectorAll(".tutorial-controls button, " +
      ".tutorial-tabs button").forEach(btn => { btn.disabled = true; });
    try {
      await action.run(ctx);
      targetSelector = action.target;
      await wait(90);
      placeRing(true);
      await wait(40);
      placeRing(false);
    } catch (error) {
      const note = player.querySelector(
        ".tutorial-step.active .tutorial-action-note");
      if (note) note.textContent += " Action stopped: " +
        String(error && error.message || error);
    } finally {
      player.dataset.busy = "0";
      player.querySelectorAll(".tutorial-controls button, " +
        ".tutorial-tabs button").forEach(btn => { btn.disabled = false; });
    }
  }

  let lastFocused = null;
  function applySheetMode() {
    const sheet = window.innerWidth < 1280;
    player.setAttribute("role", "dialog");
    if (sheet) player.setAttribute("aria-modal", "true");
    else player.removeAttribute("aria-modal");
    return sheet;
  }
  function showPlayer() {
    if (ctx.closeParity) ctx.closeParity(false);
    lastFocused = document.activeElement;
    player.hidden = false;
    document.body.classList.add("coach-open");
    if (applySheetMode()) {
      player.querySelector("#tutorial-close").focus();
    }
    scheduleRing();
  }
  async function open(module) {
    if (module && stepsByModule[module]) {
      moduleId = module;
      stepIndex = 0;
    }
    showPlayer();
    started = true;
    await runCurrent();
  }
  function close() {
    player.hidden = true;
    ring.hidden = true;
    document.body.classList.remove("coach-open");
    if (ctx.hideGlossary) ctx.hideGlossary();
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  player.querySelector("#tutorial-close")
    .addEventListener("click", close);
  player.querySelectorAll("[data-tutorial-module]").forEach(btn => {
    btn.addEventListener("click", async () => {
      moduleId = btn.dataset.tutorialModule;
      stepIndex = 0;
      await runCurrent();
    });
  });
  player.querySelector("#tutorial-run")
    .addEventListener("click", runCurrent);
  player.querySelector("#tutorial-next")
    .addEventListener("click", async () => {
      if (stepIndex < stepsByModule[moduleId].length - 1) {
        stepIndex += 1;
      } else {
        const order = modules.map(mod => mod.id);
        const next = order[order.indexOf(moduleId) + 1];
        if (next) { moduleId = next; stepIndex = 0; }
      }
      await runCurrent();
    });
  player.querySelector("#tutorial-prev")
    .addEventListener("click", async () => {
      if (stepIndex > 0) stepIndex -= 1;
      await runCurrent();
    });
  document.querySelectorAll(
    "#tutorial-launcher-top, #tutorial-launcher-banner")
    .forEach(btn => btn.addEventListener("click", () => {
      if (player.hidden && started) {
        showPlayer();
        renderStep();
        placeRing(true);
        scheduleRing();
      } else {
        open();
      }
    }));
  window.addEventListener("resize", () => { applySheetMode(); scheduleRing(); });
  document.addEventListener("scroll", scheduleRing,
    { passive: true, capture: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleRing);
    window.visualViewport.addEventListener("scroll", scheduleRing);
  }
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(scheduleRing);
    ro.observe(player);
    ro.observe(document.documentElement);
    const pfd = document.querySelector("#pfd");
    if (pfd) ro.observe(pfd);
  }
  // The rAF loop in scheduleRing repositions the ring on every
  // frame while the coach is open. These listeners also schedule
  // a placement directly on PFD pan and zoom gestures, alongside
  // the window resize and capture-phase scroll listeners above.
  const pfdEl = document.querySelector("#pfd");
  if (pfdEl) {
    for (const type of ["wheel", "pointermove", "touchmove"]) {
      pfdEl.addEventListener(type, scheduleRing,
        { passive: true, capture: true });
    }
  }
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !player.hidden) close();
  });
  renderStep();
  return { open, close, runCurrent, refresh };
}
