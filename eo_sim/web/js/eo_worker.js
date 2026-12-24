// Grid solver worker for Scenario 2. Holds its own kernel instance
// and walks the 7x7 operating-window grid in snake order, changing
// one specification at a time from the previous converged cell so
// each cell needs one continuation solve. Cells stream back to the
// page as they converge; a cell that fails or runs long is reported
// as an excluded cell and the walk resets to the iso-purity base.
let kernel = null;

async function init() {
  if (kernel) return kernel;
  const response = await fetch(new URL("../eo_core.wasm", import.meta.url));
  if (!response.ok) throw new Error("kernel fetch failed");
  const bytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  kernel = instance.exports;
  return kernel;
}

async function call(request) {
  const ex = await init();
  const payload = new TextEncoder().encode(JSON.stringify(request));
  new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(),
    payload.length).set(payload);
  const t0 = performance.now();
  const rc = ex.eo_dispatch(payload.length);
  const ms = performance.now() - t0;
  if (rc !== 0) return { ok: false, error: "dispatch failed", ms };
  const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(),
    ex.eo_out_buf_len());
  const response = JSON.parse(new TextDecoder().decode(out));
  response._ms = ms;
  return response;
}

const BASE_F = { "s01.F": 2342.4886729114332,
                 "s07.F": 687.5257822168331,
                 "s14.F": 272.6684011406628 };

function metrics(state) {
  const stream = id => state.streams.find(s => s.id === id);
  const variable = id => state.variables.find(v => v.id === id).value;
  const feedC = stream("s01").comp[3] + stream("s14").comp[2];
  const purgeC = [1, 2, 3, 7].reduce(
    (sum, i) => sum + stream("s26").comp[i], 0);
  let vMax = 0;
  for (const v of state.variables) {
    if (/^t402\.stage\d+\.V$/.test(v.id)) vMax = Math.max(vMax, v.value);
  }
  const xB = stream("s42").z[7];
  const dhBot = xB * 35200 + (1 - xB) * 40650;
  let vStrip = 0;
  for (const v of state.variables) {
    if (v.id === "t402.stage60.V") vStrip = v.value;
  }
  return {
    converged: !!state.converged,
    residual: state.max_residual,
    reflux_ratio: variable("reflux_ratio"),
    recycle_kmol_h: stream("s27").F,
    loop_inert_frac: stream("s19").z[3] + stream("s19").z[4],
    purge_carbon_pct_feed: 100 * purgeC / feedC,
    y_c_pct: 100 * stream("s43").comp[7] / feedC,
    q_reb_t402_MW: vStrip * dhBot * 1.02 / 3.6e6,
    v_int_t402_kmol_h: vMax,
    product_t_h: stream("s43").comp[7] * 32.04186 / 1000 +
      stream("s43").comp[6] * 18.01528 / 1000,
  };
}

async function isoPurityBase() {
  await call({ cmd: "reset_base" });
  return call({ cmd: "commit_swap", pin_var_id: "s43.z.CH3OH",
                unpin_var_id: "reflux_ratio", value: 0.9985 });
}

async function runGrid(job) {
  const { axis, xs, ys } = job;
  let state = await isoPurityBase();
  let current = { x: axis === "inert" ? 0.015 : 100, psi: 0.036 };
  let done = 0;
  const total = xs.length * ys.length;
  // Walk rows outward from the base purge ratio so every step is
  // small: upward rows first, then reset and downward rows.
  const basePsi = 0.036;
  const up = ys.filter(y => y >= basePsi - 1e-12)
    .sort((a, b) => a - b);
  const down = ys.filter(y => y < basePsi - 1e-12)
    .sort((a, b) => b - a);
  const groups = [up, down].filter(g => g.length);
  for (let g = 0; g < groups.length; g++) {
    if (g > 0) {
      state = await isoPurityBase();
      current = { x: axis === "inert" ? 0.015 : 100, psi: basePsi };
    }
    for (let j = 0; j < groups[g].length; j++) {
      const row = j % 2 === 0 ? xs : xs.slice().reverse();
      for (const x of row) {
        const psi = groups[g][j];
      const t0 = performance.now();
      try {
        if (axis === "inert") {
          if (Math.abs(x - current.x) > 1e-12) {
            state = await call({ cmd: "set_pinned_value",
              var_id: "s01.z.N2", value: x });
            state = await call({ cmd: "set_pinned_value",
              var_id: "s01.z.CH4", value: 1 - x });
          }
        } else if (Math.abs(x - current.x) > 1e-9) {
          const load = x / 100;
          for (const id of Object.keys(BASE_F)) {
            state = await call({ cmd: "set_pinned_value", var_id: id,
              value: BASE_F[id] * load });
          }
        }
        if (Math.abs(psi - current.psi) > 1e-12) {
          state = await call({ cmd: "set_pinned_value",
            var_id: "phi", value: psi });
        }
      } catch (error) {
        state = { ok: false, converged: false,
                  error: String(error && error.message || error) };
      }
      const elapsed = performance.now() - t0;
      const ok = !!(state && state.ok !== false && state.converged);
      const cell = ok ? metrics(state) : {
        converged: false,
        residual: state && state.max_residual !== undefined
          ? state.max_residual : 1,
        reflux_ratio: 0, recycle_kmol_h: 0, loop_inert_frac: 0,
        purge_carbon_pct_feed: 0, y_c_pct: 0, q_reb_t402_MW: 0,
        v_int_t402_kmol_h: 0, product_t_h: 0,
      };
      cell.axis = axis;
      cell.x = x;
      cell.psi_purge = psi;
      cell.solve_ms = elapsed;
      cell.timed_out = elapsed > 2000;
      postMessage({ type: "cell", cell });
      done += 1;
        if (ok && !cell.timed_out) {
          current = { x, psi };
        } else {
          state = await isoPurityBase();
          current = { x: axis === "inert" ? 0.015 : 100, psi: 0.036 };
        }
      }
    }
  }
  postMessage({ type: "done", axis, cells: done, total });
}

onmessage = async event => {
  const job = event.data || {};
  if (job.type === "grid") {
    try {
      await runGrid(job);
    } catch (error) {
      postMessage({ type: "error",
        error: String(error && error.message || error) });
    }
  }
};
