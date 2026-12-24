// Scenario 3: Utility and Carbon-Price Volatility.
// The Pareto points are converged iso-purity solves from
// data/grounding.json. Price sliders recompute net margin from the
// stored energy, yield, feed, and emission terms in the browser, so
// the economic tangent and optimum move without a new solve.
// Inspect applies the optimum purge ratio as a live solve.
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

export function mountScenario3(root, ctx) {
  const data = ctx.grounding.scenario3;
  const regimes = ctx.grounding.meta.basis.price_regimes;
  const points = data.pareto.filter(p => p.lever === "psi_purge")
    .slice().sort((a, b) => a.psi_purge - b.psi_purge);
  const allPoints = data.pareto;
  const prices = {
    gas: regimes.A.natural_gas_usd_t,
    utility: regimes.A.utility_usd_GJ,
    carbon: regimes.A.carbon_usd_tCO2,
  };
  // Margin reconstruction from stored terms. Feed cost at the regime
  // gas price is recovered from the stored Regime A margin:
  // margin_A = product - feed_A - E_spec*utility_A - emit*carbon_A.
  function margin(point) {
    const feedA = regimes.A.product_usd_t - point.margin_A_usd_t -
      point.e_spec_GJ_t * regimes.A.utility_usd_GJ -
      point.emit_tCO2_per_t * regimes.A.carbon_usd_tCO2;
    const gasShare = point.ng_t_per_t !== undefined
      ? point.ng_t_per_t
      : feedA / regimes.A.natural_gas_usd_t;
    const feed = feedA + gasShare *
      (prices.gas - regimes.A.natural_gas_usd_t);
    return regimes.A.product_usd_t - feed -
      point.e_spec_GJ_t * prices.utility -
      point.emit_tCO2_per_t * prices.carbon;
  }
  function optimum() {
    return points.reduce((a, b) => margin(b) > margin(a) ? b : a);
  }
  root.innerHTML = `
    <div class="scenario-grid">
      <section class="scenario-main">
        <h3>Utility and Carbon-Price Volatility</h3>
        <p>At pinned
          <button class="gloss" type="button"
            data-glossary="IMPCA Grade AA">IMPCA Grade AA</button>
          purity, the loop purge ratio trades specific energy
          against carbon yield. Price sliders rotate the economic
          tangent across the same converged frontier points.</p>
        <div id="s3-chart" class="plot-box"></div>
        <div class="controls sliders">
          <label>Natural gas ($/t)
            <input id="s3-gas" type="range" min="100" max="450"
              step="5" value="${prices.gas}">
            <span class="control-value" id="s3-gas-value"></span>
          </label>
          <label>Utility price ($/GJ)
            <input id="s3-steam" type="range" min="0" max="30"
              step="0.5" value="${prices.utility}">
            <span class="control-value" id="s3-steam-value"></span>
          </label>
          <label>Carbon price ($/t CO2)
            <input id="s3-carbon" type="range" min="0" max="120"
              step="1" value="${prices.carbon}">
            <span class="control-value" id="s3-carbon-value"></span>
          </label>
          <button id="s3-inspect" class="btn primary" type="button">
            Inspect This State on PFD</button>
        </div>
        <div id="s3-kpis" class="kpi-strip"></div>
        <p id="s3-optimum" class="optimum-line" aria-live="polite"></p>
        <p class="note">Frontier points are converged solves at
          residual below 1e-8, product purity pinned at 0.9985
          mol/mol. Regime A: ${esc(regimes.A.label)}. Regime B:
          ${esc(regimes.B.label)}. Sliders start at Regime A.</p>
      </section>
      <section class="scenario-side">
        <h4>Lever paths across the frontier</h4>
        <div class="s3-spark" id="s3-spark-purge"></div>
        <div class="s3-spark" id="s3-spark-reflux"></div>
        <div class="s3-spark" id="s3-spark-duty"></div>
        <h4>Plant-wide bottleneck levers</h4>
        <div id="s3-bottlenecks"></div>
      </section>
    </div>`;
  const chart = root.querySelector("#s3-chart");
  function chartSvg() {
    const W = 640, H = 560, m = { l: 66, r: 26, t: 62, b: 56 };
    const xs = allPoints.map(p => p.e_spec_GJ_t);
    const ys = allPoints.map(p => p.y_c_pct);
    const x0 = Math.min(...xs) * 0.985, x1 = Math.max(...xs) * 1.015;
    const y0 = Math.min(...ys) - 1.2, y1 = Math.max(...ys) + 1.2;
    const X = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r);
    const Y = v => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
    const opt = optimum();
    // Iso-margin tangent through the optimum: margin constant gives
    // dY/dE from the local frontier slope priced by utility and
    // carbon terms; drawn as the supporting line at the optimum.
    const idx = points.indexOf(opt);
    const prev = points[Math.max(0, idx - 1)];
    const next = points[Math.min(points.length - 1, idx + 1)];
    const de = next.e_spec_GJ_t - prev.e_spec_GJ_t;
    const slope = (next.y_c_pct - prev.y_c_pct) /
      (Math.abs(de) < 1e-9 ? 1e-9 : de);
    const tx0 = x0, tx1 = x1;
    const ty0 = opt.y_c_pct + slope * (tx0 - opt.e_spec_GJ_t);
    const ty1 = opt.y_c_pct + slope * (tx1 - opt.e_spec_GJ_t);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
      `aria-label="Specific energy against carbon yield frontier">` +
      `<text class="chart-title" x="${W / 2}" y="20">Iso-spec ` +
      `frontier at 0.9985 mol/mol</text>`;
    svg += `<line class="tangent" x1="${X(tx0)}" y1="${Y(ty0)}" ` +
      `x2="${X(tx1)}" y2="${Y(ty1)}"/>`;
    svg += `<path class="series-frontier" d="` + points.map((p, i) =>
      (i ? "L" : "M") + X(p.e_spec_GJ_t).toFixed(1) + "," +
      Y(p.y_c_pct).toFixed(1)).join(" ") + `"/>`;
    for (const p of allPoints) {
      const isOpt = p === opt;
      const alt = p.lever !== "psi_purge";
      svg += `<circle class="${isOpt ? "pt-optimum" :
        alt ? "pt-alt" : "pt-frontier"}" ` +
        `cx="${X(p.e_spec_GJ_t)}" cy="${Y(p.y_c_pct)}" ` +
        `r="${isOpt ? 8 : 5}"><title>purge ratio ` +
        `${p.psi_purge.toFixed(3)}: E spec ${fmt(p.e_spec_GJ_t)} GJ/t, ` +
        `carbon yield ${fmt(p.y_c_pct, 1)}%, margin ` +
        `${fmt(margin(p))} $/t</title></circle>`;
      svg += `<text class="axis" x="${X(p.e_spec_GJ_t)}" ` +
        `y="${Y(p.y_c_pct) - 12}">${alt ?
          "sc " + p.sc_ratio.toFixed(3) :
          p.psi_purge.toFixed(3)}</text>`;
    }
    svg += `<text class="axis-title" x="${m.l}" y="${m.t - 10}">` +
      `Y C, carbon yield (%)</text>` +
      `<text class="axis-title" x="${W / 2}" y="${H - 6}">` +
      `E spec (GJ/t CH3OH)</text>` +
      `<text class="axis" x="${X(opt.e_spec_GJ_t)}" ` +
      `y="${Y(opt.y_c_pct) + 26}">optimum purge ` +
      `${opt.psi_purge.toFixed(3)}</text></svg>`;
    return svg;
  }
  function spark(el, key, label, unit, digits) {
    const W = 520, H = 150, m = { l: 54, r: 16, t: 26, b: 30 };
    const xs = points.map(p => p.psi_purge);
    const ys = points.map(p => p[key]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = (y1 - y0) * 0.15 || 1;
    const X = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r);
    const Y = v => H - m.b - (v - y0 + pad) /
      (y1 - y0 + 2 * pad) * (H - m.t - m.b);
    const opt = optimum();
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" ` +
      `aria-label="${esc(label)} across purge ratio">` +
      `<text class="chart-title small" x="${W / 2}" y="16">` +
      `${esc(label)} (${unit})</text>` +
      `<path class="series-spark" d="` + points.map((p, i) =>
        (i ? "L" : "M") + X(p.psi_purge).toFixed(1) + "," +
        Y(p[key]).toFixed(1)).join(" ") + `"/>` +
      `<circle class="pt-optimum" cx="${X(opt.psi_purge)}" ` +
      `cy="${Y(opt[key])}" r="6"/>` +
      `<text class="axis" x="${X(opt.psi_purge)}" ` +
      `y="${Y(opt[key]) - 12}">${fmt(opt[key], digits)}</text>` +
      `<text class="axis" x="${X(x0)}" y="${H - 8}">purge ` +
      `${x0.toFixed(3)}</text>` +
      `<text class="axis" x="${X(x1)}" y="${H - 8}">` +
      `${x1.toFixed(3)}</text></svg>`;
  }
  function render() {
    chart.innerHTML = chartSvg();
    const opt = optimum();
    root.querySelector("#s3-gas-value").textContent =
      fmt(prices.gas, 0) + " $/t";
    root.querySelector("#s3-steam-value").textContent =
      fmt(prices.utility, 1) + " $/GJ";
    root.querySelector("#s3-carbon-value").textContent =
      fmt(prices.carbon, 0) + " $/t CO2";
    root.querySelector("#s3-kpis").innerHTML = [
      ["Optimum purge ratio (dimensionless)", fmt(opt.psi_purge, 3)],
      ["E spec (GJ/t CH3OH)", fmt(opt.e_spec_GJ_t)],
      ["Y C (%)", fmt(opt.y_c_pct, 1)],
      ["M net ($/t CH3OH)", fmt(margin(opt))],
    ].map(([label, value]) =>
      `<div class="kpi"><span class="kpi-value">${value}</span>` +
      `<span class="kpi-label">${label}</span></div>`).join("");
    root.querySelector("#s3-optimum").textContent =
      "Optimum at purge ratio " + opt.psi_purge.toFixed(3) +
      ", net margin " + fmt(margin(opt)) + " $/t CH3OH at gas " +
      fmt(prices.gas, 0) + " $/t, utility " + fmt(prices.utility, 1) +
      " $/GJ, carbon " + fmt(prices.carbon, 0) + " $/t CO2.";
    spark(root.querySelector("#s3-spark-purge"), "psi_purge",
      "Loop purge ratio", "dimensionless", 3);
    spark(root.querySelector("#s3-spark-reflux"), "reflux_ratio",
      "T-402 reflux ratio", "dimensionless", 3);
    spark(root.querySelector("#s3-spark-duty"), "q_reb_t402_MW",
      "T-402 reboiler duty", "MW", 1);
  }
  root.querySelector("#s3-bottlenecks").innerHTML =
    `<table class="mini-table"><thead><tr><th>Lever</th>` +
    `<th>Group</th><th>S (dimensionless)</th></tr></thead><tbody>` +
    data.bottlenecks_top5.map(b =>
      `<tr><td>${esc(leverLabel(b.var_id))}</td><td>${esc(groupLabelText(b.group))}</td>` +
      `<td>${b.elasticity.toExponential(2)}</td></tr>`).join("") +
    `</tbody></table><p class="note">Adjoint elasticity for product ` +
    `rate, unit levers first.</p>`;
  const bind = (id, key) => {
    root.querySelector(id).addEventListener("input", event => {
      prices[key] = Number(event.target.value);
      render();
    });
  };
  bind("#s3-gas", "gas");
  bind("#s3-steam", "utility");
  bind("#s3-carbon", "carbon");
  root.querySelector("#s3-inspect").addEventListener("click",
    async () => {
      await ctx.pinPurity(0.9985);
      await ctx.setPinned("phi", optimum().psi_purge);
      ctx.setMode("flowsheet");
      ctx.select("s26");
    });
  render();
  return { render };
}
