// Scenario 1: Grade Switching and the Purity Wall.
// Hero chart and KPIs read the verified checkpoints in
// data/grounding.json; the purity slider interpolates between
// checkpoints for display, and Inspect applies the selected purity
// as a live pin-and-swap solve on the flowsheet.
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

function interp(points, x, key) {
  if (x <= points[0].purity_mol_mol) return points[0][key];
  for (let i = 1; i < points.length; i++) {
    if (x <= points[i].purity_mol_mol) {
      const a = points[i - 1], b = points[i];
      const t = (x - a.purity_mol_mol) /
        (b.purity_mol_mol - a.purity_mol_mol);
      return a[key] + t * (b[key] - a[key]);
    }
  }
  return points[points.length - 1][key];
}

function heroSvg(points, ceilings, selected) {
  const W = 640, H = 560, m = { l: 64, r: 64, t: 62, b: 74 };
  const xs = points.map(p => p.purity_mol_mol);
  const x0 = Math.min(...xs) - 0.0002, x1 = Math.max(...xs) + 0.0002;
  const qMax = Math.max(ceilings.q_reb_t402_MW,
    ...points.map(p => p.q_reb_t402_MW)) * 1.06;
  const qMin = Math.min(...points.map(p => p.q_reb_t402_MW)) * 0.92;
  const margins = points.map(p => p.margin_partial_usd_t);
  const mMin = Math.min(...margins) - 25, mMax = Math.max(...margins) + 25;
  const X = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r);
  const Yq = v => H - m.b - (v - qMin) / (qMax - qMin) * (H - m.t - m.b);
  const Ym = v => H - m.b - (v - mMin) / (mMax - mMin) * (H - m.t - m.b);
  const line = (key, Y) => points.map((p, i) =>
    (i ? "L" : "M") + X(p.purity_mol_mol).toFixed(1) + "," +
    Y(p[key]).toFixed(1)).join(" ");
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="Purity against reboiler duty and partial margin">`;
  svg += `<text class="chart-title" x="${W / 2}" y="20">` +
    `Product purity, reboiler duty, and partial margin</text>`;
  const gradeShort = { "IMPCA Grade AA": "Grade AA" };
  points.forEach((p, i) => {
    const stagger = i % 2 ? 16 : 0;
    svg += `<line class="grid" x1="${X(p.purity_mol_mol)}" ` +
      `y1="${m.t}" x2="${X(p.purity_mol_mol)}" y2="${H - m.b}"/>` +
      `<text class="axis" x="${X(p.purity_mol_mol)}" ` +
      `y="${H - m.b + 18 + stagger}">` +
      `${(p.purity_mol_mol * 100).toFixed(2)}%</text>`;
    // Label a grade only where it first appears. Consecutive
    // checkpoints in one grade (99.85% and 99.90% are both
    // Grade AA) would otherwise repeat and crowd the axis.
    if (i === 0 || points[i - 1].grade !== p.grade) {
      svg += `<text class="axis grade" x="${X(p.purity_mol_mol)}" ` +
        `y="${H - m.b + 36 + stagger}">` +
        `${esc(gradeShort[p.grade] || p.grade)}</text>`;
    }
  });
  svg += `<line class="ceiling" x1="${m.l}" ` +
    `y1="${Yq(ceilings.q_reb_t402_MW)}" x2="${W - m.r}" ` +
    `y2="${Yq(ceilings.q_reb_t402_MW)}"/>` +
    `<text class="ceiling-label" x="${W - m.r}" ` +
    `y="${Yq(ceilings.q_reb_t402_MW) - 6}">Reboiler rating ` +
    `${fmt(ceilings.q_reb_t402_MW, 0)} MW (illustrative)</text>`;
  svg += `<path class="series-duty" d="${line("q_reb_t402_MW", Yq)}"/>`;
  svg += `<path class="series-margin" ` +
    `d="${line("margin_partial_usd_t", Ym)}"/>`;
  for (const p of points) {
    svg += `<circle class="pt-duty" cx="${X(p.purity_mol_mol)}" ` +
      `cy="${Yq(p.q_reb_t402_MW)}" r="5"><title>` +
      `${p.purity_mol_mol.toFixed(4)} mol/mol: duty ` +
      `${fmt(p.q_reb_t402_MW)} MW, reflux ${fmt(p.reflux_ratio, 3)}` +
      `</title></circle>`;
    svg += `<circle class="pt-margin" cx="${X(p.purity_mol_mol)}" ` +
      `cy="${Ym(p.margin_partial_usd_t)}" r="5"><title>` +
      `${p.purity_mol_mol.toFixed(4)} mol/mol: partial margin ` +
      `${fmt(p.margin_partial_usd_t)} $/t</title></circle>`;
  }
  const selQ = interp(points, selected, "q_reb_t402_MW");
  svg += `<line class="cursor" x1="${X(selected)}" y1="${m.t}" ` +
    `x2="${X(selected)}" y2="${H - m.b}"/>` +
    `<circle class="cursor-pt" cx="${X(selected)}" cy="${Yq(selQ)}" ` +
    `r="7"/>`;
  svg += `<text class="axis-title" x="${m.l}" y="${m.t - 8}">` +
    `Q reb,T402 (MW)</text>` +
    `<text class="axis-title right" x="${W - m.r}" y="${m.t - 8}">` +
    `Partial margin ($/t)</text>`;
  svg += `<text class="axis-title" x="${W / 2}" y="${H - 4}">` +
    `x CH3OH,prod (mol/mol, stream 43)</text></svg>`;
  return svg;
}

function profileSvg(checkpoint) {
  const prof = checkpoint.profile;
  const W = 560, H = 500, m = { l: 58, r: 18, t: 58, b: 46 };
  const X = stage => m.l + (stage - 1) / 59 * (W - m.l - m.r);
  const Y = x => H - m.b - x * (H - m.t - m.b);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="T-402 stage composition profile">` +
    `<text class="chart-title" x="${W / 2}" y="18">T-402 liquid ` +
    `methanol profile at ${checkpoint.purity_mol_mol.toFixed(4)} ` +
    `mol/mol</text>`;
  svg += `<path class="series-profile" d="` + prof.map((s, i) =>
    (i ? "L" : "M") + X(s.stage).toFixed(1) + "," +
    Y(s.x_meoh_mol_mol).toFixed(1)).join(" ") + `"/>`;
  for (const s of prof) {
    svg += `<circle class="pt-profile" cx="${X(s.stage)}" ` +
      `cy="${Y(s.x_meoh_mol_mol)}" r="3.5"><title>Stage ${s.stage}: ` +
      `x ${s.x_meoh_mol_mol.toFixed(4)} mol/mol, ` +
      `${fmt(s.T_K, 1)} K, V ${fmt(s.V_kmol_h, 0)} kmol/h</title></circle>`;
  }
  svg += `<line class="feed-line" x1="${X(40)}" y1="${m.t}" ` +
    `x2="${X(40)}" y2="${H - m.b}"/>` +
    `<text class="axis" x="${X(40)}" y="${H - m.b + 18}">feed 40</text>` +
    `<text class="axis" x="${X(1)}" y="${H - m.b + 18}">1</text>` +
    `<text class="axis" x="${X(60)}" y="${H - m.b + 18}">60</text>` +
    `<text class="axis-title" x="${W / 2}" y="${H - 4}">Stage ` +
    `(1 condenser, 60 reboiler)</text>` +
    `<text class="axis-title" x="${m.l}" y="${m.t - 8}">` +
    `x CH3OH (mol/mol)</text></svg>`;
  return svg;
}

function tornadoSvg(tornado) {
  const rows = tornado.slice(0, 8);
  const W = 560, rowH = 44, H = rows.length * rowH + 70;
  const max = Math.max(...rows.map(r => r.elasticity));
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="Adjoint lever ranking for T-402 boilup">` +
    `<text class="chart-title" x="${W / 2}" y="18">Levers on T-402 ` +
    `boilup, adjoint elasticity S (dimensionless)</text>`;
  rows.forEach((r, i) => {
    const y = 40 + i * rowH;
    const w = Math.max(2, r.elasticity / max * 300);
    svg += `<text class="bar-label" x="8" y="${y + 16}">` +
      `${esc(leverLabel(r.var_id))}</text>` +
      `<rect class="bar ${r.group === "unit_lever" ? "unit" : "stream"}" ` +
      `x="190" y="${y}" width="${w}" height="20"/>` +
      `<text class="bar-value" x="${196 + w}" y="${y + 16}">` +
      `${r.elasticity.toExponential(2)}</text>`;
  });
  svg += `<text class="axis" x="190" y="${H - 8}">Unit levers rank ` +
    `before stream feed inputs at equal elasticity.</text></svg>`;
  return svg;
}

function waterfallSvg(points, selected) {
  const base = points.find(p =>
    Math.abs(p.purity_mol_mol - 0.9985) < 1e-9) || points[2];
  const price = interp(points, selected, "price_usd_t");
  const margin = interp(points, selected, "margin_partial_usd_t");
  const steam = interp(points, selected, "steam_t_per_t") * 14;
  const cw = Math.abs(interp(points, selected, "q_cond_t402_MW")) *
    1000 * 0.0025 /
    interp(points, selected, "product_t_h");
  const rows = [
    ["Product price", price, "pos"],
    ["Steam cost", -steam, "neg"],
    ["Cooling water", -cw, "neg"],
    ["Partial margin", margin, "total"],
    ["Grade AA margin", base.margin_partial_usd_t, "base"],
  ];
  const W = 560, rowH = 52, H = rows.length * rowH + 70;
  const max = Math.max(...rows.map(r => Math.abs(r[1]))) * 1.15;
  const X0 = 190, scale = 300 / max;
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
    `aria-label="Partial margin waterfall">` +
    `<text class="chart-title" x="${W / 2}" y="18">Partial margin ` +
    `at ${selected.toFixed(4)} mol/mol ($/t product)</text>`;
  rows.forEach((r, i) => {
    const y = 40 + i * rowH;
    const w = Math.abs(r[1]) * scale;
    const x = r[1] >= 0 ? X0 : X0 - w;
    svg += `<text class="bar-label" x="8" y="${y + 18}">${r[0]}</text>` +
      `<rect class="bar ${r[2]}" x="${x}" y="${y}" width="${w}" ` +
      `height="22"/>` +
      `<text class="bar-value" x="${X0 + Math.max(w, 0) + 6}" ` +
      `y="${y + 18}">${fmt(r[1])}</text>`;
  });
  svg += `<text class="axis" x="${X0}" y="${H - 8}">Steam at 14 $/t; ` +
    `feed and fixed costs sit outside the partial margin.</text></svg>`;
  return svg;
}

export function mountScenario1(root, ctx) {
  const data = ctx.grounding.scenario1;
  const ceilings = ctx.grounding.meta.basis.ceilings;
  const points = data.checkpoints;
  const base = points.find(p =>
    Math.abs(p.purity_mol_mol - 0.9985) < 1e-9) || points[2];
  let selected = 0.9985;
  root.innerHTML = `
    <div class="scenario-grid">
      <section class="scenario-main">
        <h3>Grade Switching and the Purity Wall</h3>
        <p>Pinning
          <button class="gloss" type="button"
            data-glossary="purity wall">product purity</button>
          in stream 43 and releasing T-402 reflux prices each grade
          in duty. The
          <button class="gloss" type="button"
            data-glossary="IMPCA Grade AA">IMPCA Grade AA</button>
          price step sits at 0.99822 mol/mol on the binary
          methanol-water basis.</p>
        <div id="s1-chart" class="plot-box"></div>
        <div class="controls">
          <label>Product purity x CH3OH,prod (mol/mol)
            <input id="s1-purity" type="range" min="0.995"
              max="0.9995" step="0.0001" value="0.9985">
          </label>
          <span id="s1-purity-value" class="control-value"></span>
          <button id="s1-inspect" class="btn primary" type="button">
            Inspect This State on PFD</button>
        </div>
        <div id="s1-kpis" class="kpi-strip"></div>
        <p class="note">Checkpoints are converged solves at residual
          below 1e-8. The slider interpolates between checkpoints;
          Inspect applies the selected purity as a live solve.
          Rating ceilings are illustrative assumptions, stated in
          the chart.</p>
      </section>
      <section class="scenario-side">
        <div class="tab-row" role="tablist" aria-label="Scenario 1 detail">
          <button type="button" data-s1-tab="profile" class="active">
            60-Stage Profile</button>
          <button type="button" data-s1-tab="tornado">
            Adjoint Levers</button>
          <button type="button" data-s1-tab="waterfall">
            Margin Waterfall</button>
        </div>
        <div id="s1-panel-profile" class="plot-box side"></div>
        <div id="s1-panel-tornado" class="plot-box side" hidden></div>
        <div id="s1-panel-waterfall" class="plot-box side" hidden></div>
      </section>
    </div>`;
  const chart = root.querySelector("#s1-chart");
  const kpis = root.querySelector("#s1-kpis");
  const slider = root.querySelector("#s1-purity");
  const sliderValue = root.querySelector("#s1-purity-value");
  const nearest = () => points.reduce((a, b) =>
    Math.abs(b.purity_mol_mol - selected) <
    Math.abs(a.purity_mol_mol - selected) ? b : a);
  function render() {
    chart.innerHTML = heroSvg(points, ceilings, selected);
    const reflux = interp(points, selected, "reflux_ratio");
    const duty = interp(points, selected, "q_reb_t402_MW");
    const vint = interp(points, selected, "v_int_t402_kmol_h");
    const margin = interp(points, selected, "margin_partial_usd_t");
    const delta = (v, b, d = 2) =>
      (v - b >= 0 ? "+" : "") + fmt(v - b, d) + " vs Grade AA";
    sliderValue.textContent = selected.toFixed(4) + " mol/mol";
    kpis.innerHTML = [
      ["R T402 (dimensionless)", fmt(reflux, 3),
        delta(reflux, base.reflux_ratio, 3)],
      ["Q reb,T402 (MW)", fmt(duty), delta(duty, base.q_reb_t402_MW)],
      ["V int,T402 (kmol/h)", fmt(vint, 0),
        delta(vint, base.v_int_t402_kmol_h, 0)],
      ["Partial margin ($/t)", fmt(margin),
        delta(margin, base.margin_partial_usd_t)],
    ].map(([label, value, sub]) =>
      `<div class="kpi"><span class="kpi-value">${value}</span>` +
      `<span class="kpi-label">${label}</span>` +
      `<span class="kpi-delta">${sub}</span></div>`).join("");
    root.querySelector("#s1-panel-profile").innerHTML =
      profileSvg(nearest());
    root.querySelector("#s1-panel-waterfall").innerHTML =
      waterfallSvg(points, selected);
  }
  root.querySelector("#s1-panel-tornado").innerHTML =
    tornadoSvg(data.tornado);
  slider.addEventListener("input", () => {
    selected = Number(slider.value);
    render();
  });
  root.querySelectorAll("[data-s1-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      root.querySelectorAll("[data-s1-tab]").forEach(b =>
        b.classList.toggle("active", b === btn));
      for (const tab of ["profile", "tornado", "waterfall"]) {
        root.querySelector("#s1-panel-" + tab).hidden =
          tab !== btn.dataset.s1Tab;
      }
    });
  });
  root.querySelector("#s1-inspect").addEventListener("click",
    async () => {
      await ctx.pinPurity(selected);
      ctx.setMode("flowsheet");
      ctx.select("s43");
    });
  render();
  return { render };
}
