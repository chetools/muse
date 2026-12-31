import assert from 'node:assert/strict';
import { solve1DBreakpoint, LIMIT_PRESETS, computeFeasibleTable, solveTargetState, normalizeAxesMask, createFeasibleCache } from '../solver/breakpoint-solver.js';
import { CASES_V4 } from '../data/cases-v4.js';
import { evalVar, maskAt, setSolvMode } from '../solver-adapter.js';

function getCaseById(id) {
  const c = CASES_V4.find(x => x.id === id);
  assert.ok(c, `Missing case ${id}`);
  return c;
}

function axisValParams(c, role, axisVal) {
  const x = role === 'x' ? axisVal : c.x.base;
  const y = role === 'y' ? axisVal : (c.y ? c.y.base : 3.6);
  const sl = role === 'slice' ? axisVal : (c.slice ? c.slice.base : 2.05);
  const colV = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx ?? 1] : null;
  const rowV = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx ?? 1] : null;
  return { x, y, sl, colV, rowV };
}

function makeEvalFn(c, varId, role) {
  const v = { id: varId };
  return (axisVal) => {
    const { x, y, sl, colV, rowV } = axisValParams(c, role, axisVal);
    return evalVar(v, x, y, sl, colV, rowV, c);
  };
}

function makeMaskFn(c, role) {
  return (axisVal) => {
    const { x, y, colV, rowV } = axisValParams(c, role, axisVal);
    return !!maskAt(c, x, y, colV, rowV);
  };
}

let passed = 0;
let checkedRoots = 0;

function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

// 1. Monotonic roots: S1-02 phi -> inerts = 20 (IOW) and 24 (SOL)
check('S1-02 phi -> inerts IOW (20) & SOL (24)', () => {
  const c = getCaseById('S1-02');
  const f = makeEvalFn(c, 'inerts', 'x');
  for (const target of [20, 24]) {
    const res = solve1DBreakpoint(f, c.x.min, c.x.max, target, {
      step: c.x.step,
      current: c.x.base,
    });
    assert.equal(res.status, 'FOUND', `Expected FOUND for inerts=${target}, got ${res.status}`);
    assert.equal(res.roots.length, 1);
    const r = res.roots[0];
    const actual = f(r.x);
    assert.ok(Math.abs(actual - target) <= 0.05, `Residual too large for inerts=${target}: actual=${actual}`);
    checkedRoots++;
  }
});

// 2. Non-monotonic multi-root: S1-01 T_R403 -> conv below peak
check('S1-01 T_R403 -> conv / margin multi-root sorted nearest-first', () => {
  const c = getCaseById('S1-01');
  const f = makeEvalFn(c, 'conv', 'x');
  const peak = f(c.x.base);
  const target = peak - 1.5;
  const res = solve1DBreakpoint(f, c.x.min, c.x.max, target, {
    step: c.x.step,
    current: c.x.min + 2,
  });
  assert.equal(res.status, 'MULTI', `Expected MULTI for conv=${target.toFixed(2)}, got ${res.status} (${res.roots.length} roots)`);
  assert.ok(res.roots.length >= 2);
  const d0 = Math.abs(res.roots[0].x - (c.x.min + 2));
  const d1 = Math.abs(res.roots[1].x - (c.x.min + 2));
  assert.ok(d0 <= d1, 'Roots must be sorted nearest-first from current');
  for (const r of res.roots) {
    assert.ok(Math.abs(f(r.x) - target) <= 0.05, `Multi-root residual too large: ${f(r.x)} vs ${target}`);
    checkedRoots++;
  }
});

// 3. NO_CROSSING
check('NO_CROSSING returns finite yMin/yMax and empty roots', () => {
  const c = getCaseById('S1-01');
  const f = makeEvalFn(c, 'hotspot', 'x');
  for (const target of [999, -50]) {
    const res = solve1DBreakpoint(f, c.x.min, c.x.max, target, {
      step: c.x.step,
      current: c.x.base,
    });
    assert.equal(res.status, 'NO_CROSSING');
    assert.equal(res.roots.length, 0);
    assert.ok(Number.isFinite(res.yMin) && Number.isFinite(res.yMax));
    assert.ok(res.yMax >= res.yMin);
  }
});

// 4. INSENSITIVE (synthetic constant + real insensitive pair)
check('INSENSITIVE on constant function and real flat KPI/axis', () => {
  const syn = solve1DBreakpoint(() => 42.0, 0, 10, 50.0, { step: 0.5, current: 5 });
  assert.equal(syn.status, 'INSENSITIVE');
  assert.equal(syn.roots.length, 0);

  // S1-01 T_R403 does not move water purity (h2o)
  const c = getCaseById('S1-01');
  const f = makeEvalFn(c, 'h2o', 'x');
  const res = solve1DBreakpoint(f, c.x.min, c.x.max, 0.25, { step: c.x.step, current: c.x.base });
  assert.ok(res.status === 'INSENSITIVE' || res.status === 'NO_CROSSING', `Unexpected status ${res.status}`);
});

// 5. MASKED: S2-03 & S5-04 Mode C / Mode B
check('MASKED on S2-03 partial mask and S5-04 Mode C full mask', () => {
  const s203 = getCaseById('S2-03');
  const m203 = makeMaskFn(s203, 'y');
  const f203 = makeEvalFn(s203, 'inerts', 'y');
  const r203 = solve1DBreakpoint(f203, s203.y.min, s203.y.max, 14.0, {
    step: s203.y.step,
    current: s203.y.base,
    maskFn: m203,
  });
  assert.equal(r203.hadMasked, true, 'Expected S2-03 y-sweep to detect masked flash region');
  for (const r of r203.roots) {
    assert.equal(m203(r.x), false, `Root ${r.x} landed inside S2-03 masked region`);
  }

  const s504 = getCaseById('S5-04');
  setSolvMode('C');
  const m504c = makeMaskFn(s504, 'x');
  const f504c = makeEvalFn(s504, 'flood', 'x');
  const r504c = solve1DBreakpoint(f504c, s504.x.min, s504.x.max, 6.0, {
    step: s504.x.step,
    current: s504.x.base,
    maskFn: m504c,
  });
  assert.equal(r504c.status, 'MASKED', `Expected S5-04 Mode C to return MASKED, got ${r504c.status}`);
  setSolvMode('A');
});

// 6. Exhaustive sweep across all 20 scenarios x active axes x LIMIT_PRESETS (+ mid-range target)
check('All 20 scenarios x active axes x LIMIT_PRESETS residual check', () => {
  assert.equal(CASES_V4.length, 20, `Expected 20 cases, got ${CASES_V4.length}`);
  setSolvMode('A');
  const presetIds = Object.keys(LIMIT_PRESETS);

  for (const c of CASES_V4) {
    const roles = ['x'];
    if (c.y) roles.push('y');
    if (c.slice) roles.push('slice');

    for (const role of roles) {
      const axis = c[role];
      const maskFn = makeMaskFn(c, role);
      for (const varId of presetIds) {
        const f = makeEvalFn(c, varId, role);
        const targets = LIMIT_PRESETS[varId].map(p => p.val);

        // Add a guaranteed mid-range reachable target (avoiding S5-04 flood logK confusion with %)
        const lo = f(axis.min);
        const hi = f(axis.max);
        if (Number.isFinite(lo) && Number.isFinite(hi) && Math.abs(hi - lo) > 1e-3) {
          targets.push(0.5 * (lo + hi));
        }

        for (const target of targets) {
          const res = solve1DBreakpoint(f, axis.min, axis.max, target, {
            samples: 96,
            step: axis.step,
            current: axis.base,
            maskFn,
          });
          assert.ok(
            ['FOUND', 'MULTI', 'NO_CROSSING', 'INSENSITIVE', 'MASKED'].includes(res.status),
            `Invalid status ${res.status}`
          );
          if (res.status === 'FOUND' || res.status === 'MULTI') {
            const tol = Math.max(1e-3, 5e-4 * Math.max(Math.abs(target), Math.abs(res.yMax - res.yMin)));
            for (const r of res.roots) {
              assert.equal(maskFn(r.x), false, `${c.id}.${role}.${varId} root ${r.x} is masked`);
              const actual = f(r.x);
              assert.ok(
                Math.abs(actual - target) <= tol,
                `${c.id}.${role}.${varId} target=${target}: actual=${actual}, err=${Math.abs(actual - target)}, tol=${tol}`
              );
              checkedRoots++;
            }
          }
        }
      }
    }
  }
});

// 7. Two-value feasible table & multi-axis target solver (S1-03, S2-01, S3-01)
check('computeFeasibleTable + solveTargetState on S1-03, S2-01, S3-01', () => {
  const vars = [
    { id: 'margin' }, { id: 'hotspot' }, { id: 'conv' }, { id: 'inerts' },
    { id: 'flood' }, { id: 'h2o' }, { id: 'steam' }, { id: 'comp' },
    { id: 'surge' }, { id: 'purge' },
  ];
  const makeEval = (c) => (v) => (x, y, sl) => {
    const colV = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx ?? 1] : null;
    const rowV = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx ?? 1] : null;
    return evalVar(v, x, y, sl, colV, rowV, c);
  };
  const makeMask = (c) => (x, y) => {
    const colV = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx ?? 1] : null;
    const rowV = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx ?? 1] : null;
    return !!maskAt(c, x, y, colV, rowV);
  };

  // S1-03: surge must be insensitive at 18.5%; steam, h2o, margin, flood must be sensitive
  const s103 = getCaseById('S1-03');
  const t103 = computeFeasibleTable(vars, s103, makeEval(s103), makeMask(s103), {
    current: { x: s103.x.base, y: 3.6, s: 2.05 }, freezeSlice: true,
  });
  assert.equal(t103.surge.isSensitive, false, `Expected S1-03 surge insensitive, got min=${t103.surge.feasibleMin} max=${t103.surge.feasibleMax}`);
  assert.ok(Math.abs(t103.surge.feasibleMin - 18.5) < 0.05);
  for (const id of ['steam', 'h2o', 'margin', 'flood']) {
    assert.equal(t103[id].isSensitive, true, `Expected S1-03 ${id} sensitive`);
  }

  // S2-01 (2-Var): auto 2D target solve finds valid state near target
  const s201 = getCaseById('S2-01');
  const t201 = computeFeasibleTable(vars, s201, makeEval(s201), makeMask(s201), {
    current: { x: s201.x.base, y: s201.y.base, s: 2.05 }, freezeSlice: true,
  });
  assert.equal(t201.inerts.isSensitive, true);
  const midInerts = 0.5 * (t201.inerts.feasibleMin + t201.inerts.feasibleMax);
  const sol201 = solveTargetState(midInerts, s201, makeEval(s201)({ id: 'inerts' }), makeMask(s201), {
    role: 'auto', fromState: { x: s201.x.base, y: s201.y.base, s: 2.05 }, freezeSlice: true,
  });
  assert.equal(sol201.ok, true);
  assert.ok(Math.abs(sol201.actualVal - midInerts) <= 0.1, `S2-01 auto residual too large: ${sol201.actualVal} vs ${midInerts}`);
  checkedRoots++;

  // S3-01 (3-Var): changing Slice updates feasible bounds when frozen
  const s301 = getCaseById('S3-01');
  const t301Lo = computeFeasibleTable(vars, s301, makeEval(s301), makeMask(s301), {
    current: { x: s301.x.base, y: s301.y.base, s: s301.slice.min }, freezeSlice: true,
  });
  const t301Hi = computeFeasibleTable(vars, s301, makeEval(s301), makeMask(s301), {
    current: { x: s301.x.base, y: s301.y.base, s: s301.slice.max }, freezeSlice: true,
  });
  const changed = vars.some(v =>
    Math.abs(t301Lo[v.id].feasibleMax - t301Hi[v.id].feasibleMax) > 1e-3 ||
    Math.abs(t301Lo[v.id].feasibleMin - t301Hi[v.id].feasibleMin) > 1e-3
  );
  assert.equal(changed, true, 'Expected S3-01 feasible bounds to shift when Slice changes');
});


// 8. Explicit axes mask & feasible cache (S2-01, S3-01)
check('Axes-masked computeFeasibleTable, solveTargetState, and cache hit/miss', () => {
  const vars = [
    { id: 'margin' }, { id: 'hotspot' }, { id: 'conv' }, { id: 'inerts' },
    { id: 'flood' }, { id: 'h2o' }, { id: 'steam' }, { id: 'comp' },
    { id: 'surge' }, { id: 'purge' },
  ];
  const makeEval = (c) => (v) => (x, y, sl) => {
    const colV = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx ?? 1] : null;
    const rowV = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx ?? 1] : null;
    return evalVar(v, x, y, sl, colV, rowV, c);
  };
  const makeMask = (c) => (x, y) => {
    const colV = c.colAxis ? c.colAxis.stops[c.colAxis.activeIdx ?? 1] : null;
    const rowV = c.rowAxis ? c.rowAxis.stops[c.rowAxis.activeIdx ?? 1] : null;
    return !!maskAt(c, x, y, colV, rowV);
  };

  // S2-01: test {x}, {y}, and {x,y} masks
  const s201 = getCaseById('S2-01');
  const from201 = { x: s201.x.base, y: s201.y.base, s: 2.05 };
  for (const axes of [
    { x: true, y: false, s: false },
    { x: false, y: true, s: false },
    { x: true, y: true, s: false },
  ]) {
    const tbl = computeFeasibleTable(vars, s201, makeEval(s201), makeMask(s201), {
      current: from201, axes,
    });
    const pick = vars.find(v => tbl[v.id].isSensitive);
    assert.ok(pick, `Expected at least one sensitive KPI for S2-01 mask ${JSON.stringify(axes)}`);
    const b = tbl[pick.id];
    const target = 0.5 * (b.feasibleMin + b.feasibleMax);
    const sol = solveTargetState(target, s201, makeEval(s201)(pick), makeMask(s201), {
      fromState: from201, axes,
    });
    assert.equal(sol.ok, true, `Expected S2-01 solve ok for ${pick.id} mask ${JSON.stringify(axes)}`);
    if (!axes.x) assert.equal(sol.x, from201.x, 'Fixed X must not move');
    if (!axes.y) assert.equal(sol.y, from201.y, 'Fixed Y must not move');
    if (!axes.s) assert.equal(sol.s, from201.s, 'Fixed S must not move');
    assert.ok(Math.abs(sol.actualVal - target) <= Math.max(0.25, b.tol * 5),
      `S2-01 masked residual too large for ${pick.id}: ${sol.actualVal} vs ${target}`);
    checkedRoots++;
  }

  // S3-01: all 7 non-empty subsets of {x, y, s}
  const s301 = getCaseById('S3-01');
  const from301 = { x: s301.x.base, y: s301.y.base, s: s301.slice.base };
  const subsets = [
    { x: true,  y: false, s: false },
    { x: false, y: true,  s: false },
    { x: false, y: false, s: true  },
    { x: true,  y: true,  s: false },
    { x: true,  y: false, s: true  },
    { x: false, y: true,  s: true  },
    { x: true,  y: true,  s: true  },
  ];
  const tables301 = {};
  for (const axes of subsets) {
    const mask = normalizeAxesMask(s301, axes);
    const tbl = computeFeasibleTable(vars, s301, makeEval(s301), makeMask(s301), {
      current: from301, axes,
    });
    tables301[mask.key] = tbl;
    assert.ok(Number.isFinite(tbl.margin.feasibleMin) && Number.isFinite(tbl.margin.feasibleMax));
    assert.ok(tbl.margin.feasibleMax >= tbl.margin.feasibleMin);
    const pick = vars.find(v => tbl[v.id].isSensitive);
    if (pick) {
      const b = tbl[pick.id];
      const target = 0.5 * (b.feasibleMin + b.feasibleMax);
      const sol = solveTargetState(target, s301, makeEval(s301)(pick), makeMask(s301), {
        fromState: from301, axes,
      });
      assert.equal(sol.ok, true, `Expected S3-01 solve ok for ${mask.key}/${pick.id}`);
      if (!axes.x) assert.equal(sol.x, from301.x, `S3-01 ${mask.key}: fixed X moved`);
      if (!axes.y) assert.equal(sol.y, from301.y, `S3-01 ${mask.key}: fixed Y moved`);
      if (!axes.s) assert.equal(sol.s, from301.s, `S3-01 ${mask.key}: fixed S moved`);
      checkedRoots++;
    }
  }
  // 3D span should be >= 2D (X,Y) span (with tiny grid-discretization allowance)
  for (const id of ['margin', 'hotspot', 'conv', 'inerts']) {
    const spanXY = tables301.xy[id].feasibleMax - tables301.xy[id].feasibleMin;
    const spanXYS = tables301.xys[id].feasibleMax - tables301.xys[id].feasibleMin;
    assert.ok(spanXYS + 0.5 >= spanXY, `Expected S3-01 ${id} 3D span (${spanXYS}) >= 2D span (${spanXY})`);
  }

  // Cache hit when varying axes move, miss when fixed axis moves
  const cache = createFeasibleCache(16);
  const mXY = normalizeAxesMask(s301, { x: true, y: true, s: false });
  let calls = 0;
  const k1 = cache.makeKey('S3-01', null, null, mXY, { x: s301.x.min, y: s301.y.min, s: 2.00 });
  const k2 = cache.makeKey('S3-01', null, null, mXY, { x: s301.x.max, y: s301.y.max, s: 2.00 });
  const k3 = cache.makeKey('S3-01', null, null, mXY, { x: s301.x.max, y: s301.y.max, s: 2.15 });
  assert.equal(k1, k2, 'Varying X/Y must produce identical cache key');
  assert.notEqual(k2, k3, 'Changing fixed S must produce a different cache key');
  cache.getOrCompute(k1, () => { calls++; return tables301.xy; });
  cache.getOrCompute(k2, () => { calls++; return tables301.xy; });
  assert.equal(calls, 1, 'Expected cache hit on k2');
  cache.getOrCompute(k3, () => { calls++; return tables301.xy; });
  assert.equal(calls, 2, 'Expected cache miss on k3');
});

console.log(`\nALL ${passed} TEST GROUPS PASSED (${checkedRoots} verified roots across 20 scenarios).`);
