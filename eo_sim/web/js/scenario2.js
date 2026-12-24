// Scenario 2: Feedstock Drift and Turndown.
// The operating window is a live 7x7 grid of iso-purity solves from
// js/eo_worker.js, rendered progressively as cells converge.
// Constraint zones hatch cells where loop inert content or purge
// carbon loss crosses the stated operating limits, and cells that
// fail to converge. Waterfall and heatmap panels read the verified
// checkpoints in data/grounding.json.
const esc = s => String(s).replace(/[&<>"]/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (v, d = 2) => Number(v).toLocaleString("en-US",
  { minimumFractionDigits: d, maximumFractionDigits: d });

// Plain-English lever names: internal variable ids never render.
const LEVER_LABELS = {
  reflux_ratio: "T-402 reflux ratio (R)",
  sc_ratio: "Steam-to-carbon ratio",
  phi: "Recycle purge fraction",
  psi_purge: "Loop purge ratio",
  t_atr: "ATR outlet temperature T",
  w_wash: "Wash-water make-up flow",
  t401_reflux_ratio: "T-401 reflux ratio",
  t401_boilup_ratio: "T-401 boilup ratio",
};
function leverLabel(id) {
  if (LEVER_LABELS[id]) return LEVER_LABELS[id];
  const s = String(id).match(/^s0?(\d+)\.(.+)$/);
  if (s) return "Stream " + s[1] + " " + s[2].replace(/_/g, " ");
  return String(id).replace(/_/g, " ");
}
function groupLabelText(g) {
  return g === "unit_lever" ? "Unit lever"
    : g === "stream_input" ? "Stream feed input"
    : g === "model_parameter" ? "Model parameter" : String(g).replace(/_/g, " ");
}

const INERT_XS = [0.015, 0.025, 0.035, 0.045, 0.055, 0.065, 0.075];
const LOAD_XS = [60, 70, 80, 90, 100, 105, 110];
const PSI_YS = [0.012, 0.024, 0.036, 0.048, 0.060, 0.072, 0.084];
const LOOP_INERT_LIMIT = 0.10;
const PURGE_CARBON_LIMIT = 28.0;

export function mountScenario2(root, ctx) {
  const data = ctx.grounding.scenario2;
  let axis = "inert";
  let cells = new Map();
  let worker = null;
  let selected = null;
  root.innerHTML = `
    <div class="scenario-grid">
      <section class="scenario-main">
        <h3>Feedstock Drift and Turndown</h3>
        <p>Product purity stays pinned at 0.9985 mol/mol while feed
          inert content or plant load moves against the loop purge
          ratio. Columns show feed inert mole fraction,
          y inert,feed (mol/mol), or plant load factor (percent of
          base feed rate). Rows show loop purge ratio, psi purge
          (dimensionless). Each cell number and colour read carbon
          yield, Y C (percent of feed carbon to product). Each cell
          is a live converged solve; hatching marks the
          <button class="gloss" type="button"
            data-glossary="iso-purity operating window">operating
            window</button> boundary.</p>
        <div class="controls">
          <div class="tab-row" role="tablist" aria-label="Grid axis">
            <button type="button" data-s2-axis="inert" class="active">
              Feed inert fraction</button>
            <button type="button" data-s2-axis="load">
              Plant load factor</button>
          </div>
          <button id="s2-inspect" class="btn primary" type="button">
            Inspect This State on PFD</button>
        </div>
        <div id="s2-chart" class="plot-box" data-grid-complete="0"></div>
        <div id="s2-kpis" class="kpi-strip"></div>
        <p class="note" id="s2-status" aria-live="polite"></p>
        <progress id="s2-progress" max="49" value="0"
          aria-label="Grid solve progress"></progress>
        <p class="note">Hatched cells cross illustrative operating
          limits: loop inert fraction ${LOOP_INERT_LIMIT} mol/mol
          or purge carbon loss ${PURGE_CARBON_LIMIT}% of feed
          carbon, or fail to converge. No equipment rating is
          defined in the solver model. Cell colour reads carbon
          yield Y C (%).</p>
      </section>
      <section class="scenario-side">
        <div class="tab-row" role="tablist"
          aria-label="Scenario 2 detail">
          <button type="button" data-s2-tab="waterfall"
            class="active">Carbon Fate</button>
          <button type="button" data-s2-tab="heatmap">
            Disturbance Heatmap</button>
        </div>
        <div id="s2-panel-waterfall" class="plot-box side"></div>
        <div id="s2-panel-heatmap" class="plot-box side" hidden></div>
      </section>
    </div>`;
  const chart = root.querySelector("#s2-chart");
  const status = root.querySelector("#s2-status");
  const xs = () => axis === "inert" ? INERT_XS : LOAD_XS;
  const key = (x, psi) => x.toFixed(4) + "|" + psi.toFixed(4);
  function excluded(cell) {
    return !cell.converged ||
      cell.loop_inert_frac > LOOP_INERT_LIMIT ||
      cell.purge_carbon_pct_feed > PURGE_CARBON_LIMIT;
  }
  function colour(yieldPct) {
    const t = Math.max(0, Math.min(1, (yieldPct - 55) / 35));
    const r = Math.round(215 - 160 * t);
    const g = Math.round(120 + 80 * t);
    const b = Math.round(90 + 40 * (1 - t));
    return `rgb(${r},${g},${b})`;
  }
  function renderGrid() {
    const W = 640, H = 580, m = { l: 70, r: 24, t: 64, b: 74 };
    const gridW = W - m.l - m.r, gridH = H - m.t - m.b;
    const cw = gridW / 7, ch = gridH / 7;
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
      `aria-label="Iso-purity operating window grid">` +
      `<defs><pattern id="s2-hatch" width="7" height="7" ` +
      `patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
      `<rect width="7" height="7" fill="rgba(255,255,255,0.25)"/>` +
      `<line x1="0" y1="0" x2="0" y2="7" stroke="#7a1f1f" ` +
      `stroke-width="2"/></pattern></defs>` +
      `<text class="chart-title" x="${W / 2}" y="20">Iso-purity ` +
      `window at 0.9985 mol/mol: carbon yield (%)</text>`;
    xs().forEach((x, i) => {
      const cx = m.l + (i + 0.5) * cw;
      svg += `<line class="tick-mark" x1="${cx}" y1="${H - m.b}" ` +
        `x2="${cx}" y2="${H - m.b + 6}"/>` +
        `<text class="axis column-label" x="${cx}" ` +
        `y="${H - m.b + 24}">` +
        `${axis === "inert" ? x.toFixed(3) : x + "%"}</text>`;
    });
    PSI_YS.forEach((psi, j) => {
      const y = m.t + (6 - j) * ch;
      svg += `<text class="axis right" x="${m.l - 8}" ` +
        `y="${y + ch / 2 + 4}">${psi.toFixed(3)}</text>`;
      xs().forEach((x, i) => {
        const cell = cells.get(key(x, psi));
        const cx = m.l + i * cw;
        if (!cell) {
          svg += `<rect class="s2-cell pending" x="${cx + 1}" ` +
            `y="${y + 1}" width="${cw - 2}" height="${ch - 2}"/>`;
          return;
        }
        const isSel = selected && selected.x === x &&
          selected.psi_purge === psi;
        svg += `<g class="s2-cell${excluded(cell) ? " excluded" : ""}` +
          `${isSel ? " selected" : ""}" data-x="${x}" ` +
          `data-psi="${psi}">` +
          `<rect x="${cx + 1}" y="${y + 1}" width="${cw - 2}" ` +
          `height="${ch - 2}" fill="` +
          `${cell.converged ? colour(cell.y_c_pct) : "#c9c9c9"}"/>` +
          (excluded(cell)
            ? `<rect x="${cx + 1}" y="${y + 1}" width="${cw - 2}" ` +
              `height="${ch - 2}" fill="url(#s2-hatch)"/>` : "") +
          `<text class="cell-value" x="${cx + cw / 2}" ` +
          `y="${y + ch / 2 + 4}">` +
          `${cell.converged ? fmt(cell.y_c_pct, 0) : "no solve"}` +
          `</text><title>` +
          `${axis === "inert" ? "y inert,feed " + x.toFixed(3) +
            " mol/mol" : "load " + x + "%"}, purge ratio ` +
          `${psi.toFixed(3)}: ` +
          (cell.converged
            ? `carbon yield ${fmt(cell.y_c_pct, 1)}%, loop inert ` +
              `${fmt(cell.loop_inert_frac, 3)} mol/mol, purge carbon ` +
              `${fmt(cell.purge_carbon_pct_feed, 1)}% of feed carbon, ` +
              `reflux ${fmt(cell.reflux_ratio, 3)}`
            : "did not converge") +
          `</title></g>`;
      });
    });
    svg += `<text class="axis-title center" x="${W / 2}" ` +
      `y="${H - 14}">` +
      (axis === "inert"
        ? "Column: feed inert mole fraction, y inert,feed (mol/mol)"
        : "Column: plant load factor (percent of base feed rate)") +
      `</text><text class="axis-title" x="${m.l}" y="${m.t - 12}">` +
      `Row: loop purge ratio, psi purge (dimensionless)</text></svg>`;
    chart.innerHTML = svg;
    chart.querySelectorAll(".s2-cell[data-x]").forEach(el => {
      el.addEventListener("click", () => {
        selected = cells.get(key(Number(el.dataset.x),
          Number(el.dataset.psi)));
        renderGrid();
        renderKpis();
      });
    });
  }
  function renderKpis() {
    const cell = selected;
    const kpis = root.querySelector("#s2-kpis");
    if (!cell || !cell.converged) {
      kpis.innerHTML = `<div class="kpi"><span class="kpi-value">` +
        `${cells.size} / 49</span><span class="kpi-label">cells ` +
        `solved</span></div>`;
      return;
    }
    kpis.innerHTML = [
      ["Carbon yield Y C (%)", fmt(cell.y_c_pct, 1)],
      ["Loop inert (mol/mol)", fmt(cell.loop_inert_frac, 3)],
      ["Purge carbon (% feed C)", fmt(cell.purge_carbon_pct_feed, 1)],
      ["Q reb,T402 (MW)", fmt(cell.q_reb_t402_MW, 1)],
      ["Product (t/h)", fmt(cell.product_t_h, 1)],
    ].map(([label, value]) =>
      `<div class="kpi"><span class="kpi-value">${value}</span>` +
      `<span class="kpi-label">${label}</span></div>`).join("");
  }
  function runGrid() {
    cells = new Map();
    selected = null;
    chart.dataset.gridComplete = "0";
    renderGrid();
    renderKpis();
    status.textContent = "Solving the 7x7 grid in the background.";
    if (worker) worker.terminate();
    worker = new Worker(new URL("./eo_worker.js", import.meta.url),
      { type: "module" });
    worker.onmessage = event => {
      const msg = event.data || {};
      if (msg.type === "cell" && msg.cell.axis === axis) {
        cells.set(key(msg.cell.x, msg.cell.psi_purge), msg.cell);
        renderGrid();
        renderKpis();
        status.textContent = "Solved " + cells.size +
          " of 49 cells.";
        const bar = root.querySelector("#s2-progress");
        if (bar) bar.value = cells.size;
      } else if (msg.type === "done" && msg.axis === axis) {
        chart.dataset.gridComplete = "1";
        const barDone = root.querySelector("#s2-progress");
        if (barDone) barDone.remove();
        status.textContent = "Grid complete: " + cells.size +
          " cells, " +
          Array.from(cells.values()).filter(excluded).length +
          " inside hatched constraint zones.";
        const baseCell = cells.get(key(axis === "inert" ? 0.015 : 100,
          0.036));
        if (baseCell && !selected) {
          selected = baseCell;
          renderGrid();
          renderKpis();
        }
      } else if (msg.type === "error") {
        status.textContent = "Grid solver stopped: " + msg.error;
      }
    };
    worker.onerror = event => {
      status.textContent = "Grid solver stopped: " +
        (event.message || "worker error");
    };
    worker.postMessage({ type: "grid", axis, xs: xs(), ys: PSI_YS });
  }
  function waterfallSvg() {
    const rows = data.inert_levels;
    const W = 640, rowH = 46, H = rows.length * rowH + 100;
    const barX = 178, valueW = 92;
    const maxTotal = Math.max(...rows.map(r =>
      r.y_c_pct + r.purge_carbon_pct_feed));
    const scale = (W - barX - valueW - 12) / maxTotal;
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
      `aria-label="Carbon fate across inert levels">` +
      `<text class="chart-title" x="${W / 2}" y="18">Carbon fate: ` +
      `product yield against purge loss (%)</text>`;
    rows.forEach((r, i) => {
      const y = 38 + i * rowH;
      const prodW = r.y_c_pct * scale;
      const purgeW = r.purge_carbon_pct_feed * scale;
      svg += `<text class="bar-label" x="12" y="${y + 16}">` +
        `y ${r.y_inert_feed.toFixed(3)}, purge ` +
        `${r.psi_purge.toFixed(3)}</text>` +
        `<rect class="bar pos" x="${barX}" y="${y}" width="${prodW}" ` +
        `height="18"/>` +
        `<rect class="bar neg" x="${barX + prodW}" y="${y}" ` +
        `width="${purgeW}" height="18"/>` +
        `<text class="bar-value" x="${barX + prodW + purgeW + 6}" ` +
        `y="${y + 15}">${fmt(r.y_c_pct, 1)} / ` +
        `${fmt(r.purge_carbon_pct_feed, 1)}</text>`;
    });
    svg += `<text class="axis start" x="12" y="${H - 58}">Green: ` +
      `carbon to product. Red: carbon to purge. Remainder leaves in` +
      `</text><text class="axis start" x="12" y="${H - 38}">light ` +
      `ends and aqueous bottoms. y is feed inert mole fraction ` +
      `(mol/mol);</text><text class="axis start" x="12" ` +
      `y="${H - 18}">purge is loop purge ratio (dimensionless).</text>` +
      `</svg>`;
    return svg;
  }
  function heatmapSvg() {
    const targets = data.heatmap;
    const levers = [];
    for (const t of targets) {
      for (const c of t.candidates) {
        if (!levers.includes(c.var_id)) levers.push(c.var_id);
      }
    }
    const shown = levers.slice(0, 8);
    const W = 640, labelW = 178, cellH = 40;
    const cellW = (W - labelW - 12) / targets.length;
    const H = shown.length * cellH + 96;
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
      `aria-label="Adjoint disturbance rejection heatmap">` +
      `<text class="chart-title" x="${W / 2}" y="18">Adjoint ` +
      `elasticity S (dimensionless), target by lever</text>`;
    targets.forEach((t, j) => {
      svg += `<text class="axis" x="${labelW + j * cellW + cellW / 2}" ` +
        `y="42">${esc(leverLabel(t.target))}</text>`;
    });
    shown.forEach((lever, i) => {
      const y = 52 + i * cellH;
      svg += `<text class="bar-label" x="12" y="${y + 24}">` +
        `${esc(leverLabel(lever))}</text>`;
      targets.forEach((t, j) => {
        const cand = t.candidates.find(c => c.var_id === lever);
        const value = cand ? cand.elasticity : 0;
        const intensity = Math.min(1, Math.abs(value) * 6);
        svg += `<rect x="${labelW + j * cellW + 2}" y="${y + 2}" ` +
          `width="${cellW - 4}" height="${cellH - 4}" ` +
          `fill="rgba(20,86,200,${0.08 + 0.85 * intensity})"/>` +
          `<text class="cell-value ${intensity > 0.45 ? "light" : ""}" ` +
          `x="${labelW + j * cellW + cellW / 2}" y="${y + 25}">` +
          `${value ? value.toExponential(1) : "-"}</text>`;
      });
    });
    svg += `<text class="axis start" x="12" y="${H - 16}">Darker ` +
      `cells move the target more across the lever span.</text></svg>`;
    return svg;
  }
  root.querySelector("#s2-panel-waterfall").innerHTML =
    waterfallSvg();
  root.querySelector("#s2-panel-heatmap").innerHTML = heatmapSvg();
  root.querySelectorAll("[data-s2-axis]").forEach(btn => {
    btn.addEventListener("click", () => {
      axis = btn.dataset.s2Axis;
      root.querySelectorAll("[data-s2-axis]").forEach(b =>
        b.classList.toggle("active", b === btn));
      runGrid();
    });
  });
  root.querySelectorAll("[data-s2-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      root.querySelectorAll("[data-s2-tab]").forEach(b =>
        b.classList.toggle("active", b === btn));
      for (const tab of ["waterfall", "heatmap"]) {
        root.querySelector("#s2-panel-" + tab).hidden =
          tab !== btn.dataset.s2Tab;
      }
    });
  });
  root.querySelector("#s2-inspect").addEventListener("click",
    async () => {
      await ctx.pinPurity(0.9985);
      if (selected) {
        if (axis === "inert") {
          await ctx.setPinned("s01.z.N2", selected.x);
          await ctx.setPinned("s01.z.CH4", 1 - selected.x);
        } else {
          const baseVars = {};
          for (const v of ctx.grounding.base.variables) {
            baseVars[v.id] = v.value;
          }
          const f = selected.x / 100;
          await ctx.setPinned("s01.F", baseVars["s01.F"] * f);
          await ctx.setPinned("s07.F", baseVars["s07.F"] * f);
          await ctx.setPinned("s14.F", baseVars["s14.F"] * f);
        }
        await ctx.setPinned("phi", selected.psi_purge);
      }
      ctx.setMode("flowsheet");
      ctx.select("s26");
    });
  runGrid();
  return { render: renderGrid };
}
