// Pure ES module (zero DOM, Node-importable): 1D/2D/3D surrogate limit & target finder.
// Keyed by VARIABLES[].id in eo_sim/workbench/index.html.

export const LIMIT_PRESETS = {
  margin:  [{ label: 'Break-even', val: 0, kind: 'warn' }],
  hotspot: [{ label: 'IOW', val: 270, kind: 'warn' }, { label: 'SOL', val: 300, kind: 'danger' }],
  inerts:  [{ label: 'IOW', val: 20, kind: 'warn' }, { label: 'SOL', val: 24, kind: 'danger' }],
  flood:   [{ label: 'IOW', val: 80, kind: 'warn' }, { label: 'SOL', val: 85, kind: 'danger' }],
  h2o:     [{ label: 'Hairline', val: 0.095, kind: 'warn' }, { label: 'IMPCA SOL', val: 0.100, kind: 'danger' }],
  surge:   [{ label: 'IOW low', val: 12, kind: 'warn' }, { label: 'SOL low', val: 10, kind: 'danger' }],
};

export const KPI_SENSITIVITY_TOL = {
  h2o: 5e-4,
  steam: 1.0,
  purge: 1.0,
  logK: 5e-3,
  default: 0.05,
};

function snapToStep(x, min, max, step) {
  if (!Number.isFinite(step) || step <= 0) return x;
  const raw = min + Math.round((x - min) / step) * step;
  const clamped = Math.min(max, Math.max(min, raw));
  return Number(clamped.toPrecision(12));
}

function emptyResult(status, hadMasked = false) {
  return {
    status,
    roots: [],
    closest: null,
    direction: null,
    hadMasked,
    yMin: NaN,
    yMax: NaN,
  };
}

/**
 * Solve evalFn(x) = target on [min, max] using a uniform coarse scan followed
 * by bisection refinement on every valid sign-change bracket.
 * Never brackets across a masked or non-finite sample.
 */
export function solve1DBreakpoint(evalFn, min, max, target, opts = {}) {
  const {
    samples = 96,
    step = null,
    current = null,
    maskFn = null,
    absTol = 1e-4,
    relTol = 1e-4,
  } = opts || {};

  if (
    typeof evalFn !== 'function' ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    max <= min ||
    !Number.isFinite(target)
  ) {
    return emptyResult('NO_CROSSING', false);
  }

  const N = Math.max(2, Math.floor(samples));
  const span = max - min;
  const grid = new Array(N + 1);
  let validCount = 0;
  let hadMasked = false;
  let yMin = Infinity;
  let yMax = -Infinity;
  let closest = null;

  for (let i = 0; i <= N; i++) {
    const x = i === N ? max : min + (span * i) / N;
    if (maskFn && maskFn(x)) {
      hadMasked = true;
      grid[i] = { x, valid: false, y: NaN, f: NaN };
      continue;
    }
    const y = evalFn(x);
    if (!Number.isFinite(y)) {
      grid[i] = { x, valid: false, y: NaN, f: NaN };
      continue;
    }
    const f = y - target;
    const err = Math.abs(f);
    validCount++;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (!closest || err < closest.err) {
      closest = { x, y, err };
    }
    grid[i] = { x, valid: true, y, f };
  }

  if (validCount === 0) {
    return emptyResult(hadMasked ? 'MASKED' : 'NO_CROSSING', hadMasked);
  }

  const ySpan = yMax - yMin;
  const tol = Math.max(absTol, relTol * Math.max(Math.abs(target), Math.abs(ySpan)));

  if (ySpan <= Math.max(1e-9, absTol * 1e-2) && closest.err > tol) {
    return {
      status: 'INSENSITIVE',
      roots: [],
      closest,
      direction: null,
      hadMasked,
      yMin,
      yMax,
    };
  }

  const xTol = Math.max(
    1e-12 * Math.max(1, span),
    Math.min(Number.isFinite(step) && step > 0 ? step / 10 : Infinity, 1e-4 * span)
  );

  const candidates = [];
  for (let i = 0; i < N; i++) {
    const p0 = grid[i];
    const p1 = grid[i + 1];
    if (!p0.valid) continue;
    if (Math.abs(p0.f) <= tol) {
      candidates.push({ x: p0.x, y: p0.y, err: Math.abs(p0.f) });
    }
    if (!p1.valid) continue;
    if ((p0.f < 0 && p1.f > 0) || (p0.f > 0 && p1.f < 0)) {
      let a = p0.x;
      let fa = p0.f;
      let b = p1.x;
      let fb = p1.f;
      let best = Math.abs(fa) <= Math.abs(fb)
        ? { x: a, y: p0.y, err: Math.abs(fa) }
        : { x: b, y: p1.y, err: Math.abs(fb) };
      let aborted = false;

      for (let iter = 0; iter < 64; iter++) {
        const mid = 0.5 * (a + b);
        if (maskFn && maskFn(mid)) {
          hadMasked = true;
          aborted = true;
          break;
        }
        const ym = evalFn(mid);
        if (!Number.isFinite(ym)) {
          aborted = true;
          break;
        }
        const fm = ym - target;
        const em = Math.abs(fm);
        if (em < best.err) {
          best = { x: mid, y: ym, err: em };
        }
        if (em <= tol || (b - a) <= xTol) {
          break;
        }
        if ((fa < 0 && fm > 0) || (fa > 0 && fm < 0)) {
          b = mid;
          fb = fm;
        } else {
          a = mid;
          fa = fm;
        }
      }

      if (!aborted) {
        candidates.push(best);
      }
    }
  }

  const last = grid[N];
  if (last.valid && Math.abs(last.f) <= tol) {
    candidates.push({ x: last.x, y: last.y, err: Math.abs(last.f) });
  }

  // Deduplicate nearby roots keeping the smallest residual error.
  candidates.sort((a, b) => a.x - b.x);
  const dedupDist = Math.max(
    Number.isFinite(step) && step > 0 ? step * 0.25 : 0,
    span / (N * 2)
  );
  const roots = [];
  for (const cand of candidates) {
    const prev = roots[roots.length - 1];
    if (prev && Math.abs(cand.x - prev.x) <= dedupDist) {
      if (cand.err < prev.err) {
        roots[roots.length - 1] = cand;
      }
    } else {
      roots.push(cand);
    }
  }

  const mapped = roots.map(r => ({
    x: r.x,
    y: r.y,
    err: r.err,
    xSnapped: snapToStep(r.x, min, max, step),
  }));

  if (Number.isFinite(current)) {
    mapped.sort((a, b) => Math.abs(a.x - current) - Math.abs(b.x - current));
  } else {
    mapped.sort((a, b) => a.x - b.x);
  }

  if (mapped.length > 0) {
    const primary = mapped[0];
    const direction = Number.isFinite(current)
      ? (primary.x > current ? 'up' : primary.x < current ? 'down' : 'at')
      : null;
    return {
      status: mapped.length > 1 ? 'MULTI' : 'FOUND',
      roots: mapped,
      closest,
      direction,
      hadMasked,
      yMin,
      yMax,
    };
  }

  return {
    status: 'NO_CROSSING',
    roots: [],
    closest,
    direction: null,
    hadMasked,
    yMin,
    yMax,
  };
}

function buildLinspace(axis, intervals) {
  if (!axis || !Number.isFinite(axis.min) || !Number.isFinite(axis.max) || axis.max <= axis.min) {
    return [axis ? axis.base ?? axis.min ?? 0 : 0];
  }
  const N = Math.max(1, Math.floor(intervals));
  const out = new Array(N + 1);
  const span = axis.max - axis.min;
  for (let i = 0; i <= N; i++) {
    out[i] = i === N ? axis.max : axis.min + (span * i) / N;
  }
  return out;
}

/**
 * Normalize an explicit { x, y, s } boolean mask against a caseSpec.
 * Falls back to legacy freezeSlice semantics when axes is omitted.
 */
export function normalizeAxesMask(caseSpec, axes = null, freezeSlice = true) {
  const hasY = !!(caseSpec && caseSpec.y && Number.isFinite(caseSpec.y.min) && caseSpec.y.max > caseSpec.y.min);
  const hasS = !!(caseSpec && caseSpec.slice && Number.isFinite(caseSpec.slice.min) && caseSpec.slice.max > caseSpec.slice.min);
  let x, y, s;
  if (axes && typeof axes === 'object') {
    x = !!axes.x;
    y = hasY && !!axes.y;
    s = hasS && !!axes.s;
    if (!x && !y && !s) {
      x = true;
    }
  } else {
    x = true;
    y = hasY;
    s = hasY && hasS && !freezeSlice;
  }
  const key = (x ? 'x' : '') + (y ? 'y' : '') + (s ? 's' : '');
  return { x, y, s, key };
}

function roundCacheCoord(val) {
  return Number.isFinite(val) ? Number(val).toFixed(4) : 'na';
}

/**
 * Bounded LRU cache for computeFeasibleTable results keyed by
 * (caseId, colKey, rowKey, mask.key, fixed-axis coordinates).
 */
export function createFeasibleCache(maxEntries = 96) {
  const map = new Map();
  const limit = Math.max(4, Math.floor(maxEntries || 96));

  function makeKey(caseId, colKey, rowKey, mask, current) {
    const m = mask || { x: true, y: false, s: false, key: 'x' };
    const cx = m.x ? '*' : roundCacheCoord(current?.x);
    const cy = m.y ? '*' : roundCacheCoord(current?.y);
    const cs = m.s ? '*' : roundCacheCoord(current?.s);
    return `${caseId ?? ''}|${colKey ?? ''}|${rowKey ?? ''}|${m.key}|${cx},${cy},${cs}`;
  }

  return {
    makeKey,
    has(key) {
      return map.has(key);
    },
    get(key) {
      if (!map.has(key)) return undefined;
      const val = map.get(key);
      map.delete(key);
      map.set(key, val);
      return val;
    },
    getOrCompute(key, computeFn) {
      if (map.has(key)) {
        const val = map.get(key);
        map.delete(key);
        map.set(key, val);
        return val;
      }
      const val = computeFn();
      if (map.size >= limit) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
      }
      map.set(key, val);
      return val;
    },
    clear() {
      map.clear();
    },
    get size() {
      return map.size;
    },
  };
}

/**
 * Scan all KPIs across the valid (unmasked, finite) domain of the active case.
 * Respects explicit axes: { x, y, s } mask when supplied (or legacy freezeSlice).
 * - 1 active axis: 96 intervals along that axis
 * - 2 active axes: 24 x 24 grid
 * - 3 active axes: 14 x 14 x 6 grid
 */
export function computeFeasibleTable(vars, caseSpec, evalFnForVar, maskFn, opts = {}) {
  const {
    current = { x: caseSpec?.x?.base ?? 0, y: caseSpec?.y?.base ?? 3.6, s: caseSpec?.slice?.base ?? 2.05 },
    freezeSlice = true,
    axes = null,
    isLogK = () => false,
  } = opts || {};

  const mask = normalizeAxesMask(caseSpec, axes, freezeSlice);
  const dim = (mask.x ? 1 : 0) + (mask.y ? 1 : 0) + (mask.s ? 1 : 0);

  const nX = mask.x ? (dim === 1 ? 96 : dim === 2 ? 24 : 14) : 0;
  const nY = mask.y ? (dim === 1 ? 96 : dim === 2 ? 24 : 14) : 0;
  const nS = mask.s ? (dim === 1 ? 96 : dim === 2 ? 24 : 6) : 0;

  const xs = mask.x ? buildLinspace(caseSpec.x, nX) : [current.x ?? (caseSpec?.x?.base ?? 0)];
  const ys = mask.y ? buildLinspace(caseSpec.y, nY) : [current.y ?? (caseSpec?.y?.base ?? 3.6)];
  const ss = mask.s ? buildLinspace(caseSpec.slice, nS) : [current.s ?? (caseSpec?.slice?.base ?? 2.05)];

  // Build valid sample points once, then evaluate each KPI over them.
  const pts = [];
  let hadMasked = false;
  for (let si = 0; si < ss.length; si++) {
    const s = ss[si];
    for (let yi = 0; yi < ys.length; yi++) {
      const y = ys[yi];
      for (let xi = 0; xi < xs.length; xi++) {
        const x = xs[xi];
        if (maskFn && maskFn(x, y, s)) {
          hadMasked = true;
          continue;
        }
        pts.push([x, y, s]);
      }
    }
  }

  const table = {};
  for (const v of vars) {
    const logK = !!(isLogK && isLogK(v));
    const tol = logK ? KPI_SENSITIVITY_TOL.logK : (KPI_SENSITIVITY_TOL[v.id] ?? KPI_SENSITIVITY_TOL.default);
    const evalFn = evalFnForVar(v);
    let fMin = Infinity;
    let fMax = -Infinity;
    let validCount = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x, y, s] = pts[i];
      const val = evalFn(x, y, s);
      if (!Number.isFinite(val)) continue;
      validCount++;
      if (val < fMin) fMin = val;
      if (val > fMax) fMax = val;
    }
    const hasBounds = validCount > 0 && Number.isFinite(fMin) && Number.isFinite(fMax);
    const isSensitive = hasBounds && (fMax - fMin) > tol;
    const limitHits = [];
    if (hasBounds && !logK && LIMIT_PRESETS[v.id]) {
      for (const pr of LIMIT_PRESETS[v.id]) {
        if (pr.val >= fMin - tol && pr.val <= fMax + tol) {
          limitHits.push({ label: pr.label, val: pr.val, kind: pr.kind });
        }
      }
    }
    if (hadMasked) {
      limitHits.push({ label: 'Infeasible boundary', kind: 'danger', isMaskBoundary: true });
    }
    table[v.id] = {
      feasibleMin: hasBounds ? fMin : NaN,
      feasibleMax: hasBounds ? fMax : NaN,
      isSensitive,
      limitHits,
      hadMasked,
      tol,
      axes: { x: mask.x, y: mask.y, s: mask.s },
      freezeSlice: !mask.s,
    };
  }
  return table;
}

/**
 * Solve (x, y, s) achieving targetVal closest to fromState.
 * - When axes: { x, y, s } is provided, moves ONLY enabled axes.
 *   1 active axis -> strict 1D solve (never moves unselected axes).
 *   2 or 3 active axes -> N-D nearest-crossing search over enabled axes.
 * - When axes is omitted, preserves legacy role + freezeSlice semantics.
 */
export function solveTargetState(targetVal, caseSpec, evalFn, maskFn, opts = {}) {
  const {
    role = 'x',
    fromState = { x: caseSpec?.x?.base ?? 0, y: caseSpec?.y?.base ?? 3.6, s: caseSpec?.slice?.base ?? 2.05 },
    freezeSlice = true,
    axes = null,
  } = opts || {};

  if (!caseSpec || !caseSpec.x || !Number.isFinite(targetVal)) {
    return { ok: false, status: 'NO_CROSSING' };
  }

  const hasY = !!(caseSpec.y && Number.isFinite(caseSpec.y.min) && caseSpec.y.max > caseSpec.y.min);
  const hasS = !!(caseSpec.slice && Number.isFinite(caseSpec.slice.min) && caseSpec.slice.max > caseSpec.slice.min);
  const useExplicitMask = !!(axes && typeof axes === 'object');
  const mask = normalizeAxesMask(caseSpec, axes, freezeSlice);
  const canUseX = useExplicitMask ? mask.x : true;
  const canUseY = useExplicitMask ? mask.y : hasY;
  const canUseS = useExplicitMask ? mask.s : (hasS && !freezeSlice);

  const snapState = (x, y, s) => ({
    xSnapped: canUseX ? snapToStep(x, caseSpec.x.min, caseSpec.x.max, caseSpec.x.step) : fromState.x,
    ySnapped: hasY ? (canUseY ? snapToStep(y, caseSpec.y.min, caseSpec.y.max, caseSpec.y.step) : fromState.y) : y,
    sSnapped: hasS ? (canUseS ? snapToStep(s, caseSpec.slice.min, caseSpec.slice.max, caseSpec.slice.step) : fromState.s) : s,
  });

  const tryAxis = (axRole) => {
    const axis = axRole === 'x' ? caseSpec.x : axRole === 'y' ? caseSpec.y : caseSpec.slice;
    if (!axis || !Number.isFinite(axis.min) || axis.max <= axis.min) return null;
    if (axRole === 'x' && !canUseX) return null;
    if (axRole === 'y' && !canUseY) return null;
    if (axRole === 'slice' && !canUseS) return null;
    const f1 = (val) => evalFn(
      axRole === 'x' ? val : fromState.x,
      axRole === 'y' ? val : fromState.y,
      axRole === 'slice' ? val : fromState.s
    );
    const m1 = maskFn ? (val) => maskFn(
      axRole === 'x' ? val : fromState.x,
      axRole === 'y' ? val : fromState.y,
      axRole === 'slice' ? val : fromState.s
    ) : null;
    const cur = axRole === 'x' ? fromState.x : axRole === 'y' ? fromState.y : fromState.s;
    const res = solve1DBreakpoint(f1, axis.min, axis.max, targetVal, {
      samples: 96,
      step: axis.step,
      current: cur,
      maskFn: m1,
    });
    if (res.status !== 'FOUND' && res.status !== 'MULTI') return null;
    const r = res.roots[0];
    const x = axRole === 'x' ? r.x : fromState.x;
    const y = axRole === 'y' ? r.x : fromState.y;
    const s = axRole === 'slice' ? r.x : fromState.s;
    return {
      ok: true,
      status: res.status,
      x, y, s,
      ...snapState(x, y, s),
      movedRoles: [axRole],
      roots: res.roots,
      actualVal: r.y,
    };
  };

  if (useExplicitMask) {
    const activeRoles = [];
    if (canUseX) activeRoles.push('x');
    if (canUseY) activeRoles.push('y');
    if (canUseS) activeRoles.push('slice');
    if (activeRoles.length === 1) {
      const single = tryAxis(activeRoles[0]);
      if (single) return single;
      return { ok: false, status: 'NO_CROSSING' };
    }
  } else if (role === 'x' || role === 'y' || role === 'slice') {
    const single = tryAxis(role);
    if (single) return single;
    if (!canUseY) return { ok: false, status: 'NO_CROSSING' };
  }

  // 2D / 3D nearest-crossing search over enabled axes only
  const activeDim = (canUseX ? 1 : 0) + (canUseY ? 1 : 0) + (canUseS ? 1 : 0);
  const spanX = canUseX ? Math.max(1e-9, caseSpec.x.max - caseSpec.x.min) : 1;
  const spanY = canUseY ? Math.max(1e-9, caseSpec.y.max - caseSpec.y.min) : 1;
  const spanS = canUseS ? Math.max(1e-9, caseSpec.slice.max - caseSpec.slice.min) : 1;
  const nx = canUseX ? (activeDim === 3 ? 16 : 28) : 0;
  const ny = canUseY ? (activeDim === 3 ? 16 : 28) : 0;
  const ns = canUseS ? (activeDim === 3 ? 6 : 20) : 0;

  const xs = canUseX ? buildLinspace(caseSpec.x, nx) : [fromState.x];
  const ys = canUseY ? buildLinspace(caseSpec.y, ny) : [fromState.y];
  const ss = canUseS ? buildLinspace(caseSpec.slice, ns) : [fromState.s];

  const dist2 = (x, y, s) => {
    const dx = canUseX ? (x - fromState.x) / spanX : 0;
    const dy = canUseY ? (y - fromState.y) / spanY : 0;
    const ds = canUseS ? (s - fromState.s) / spanS : 0;
    return dx * dx + dy * dy + ds * ds;
  };

  const grid = new Array(ss.length);
  let bestPt = null;
  for (let si = 0; si < ss.length; si++) {
    const s = ss[si];
    grid[si] = new Array(ys.length);
    for (let yi = 0; yi < ys.length; yi++) {
      const y = ys[yi];
      const row = new Array(xs.length);
      for (let xi = 0; xi < xs.length; xi++) {
        const x = xs[xi];
        if (maskFn && maskFn(x, y, s)) {
          row[xi] = { x, y, s, valid: false, v: NaN, f: NaN };
          continue;
        }
        const v = evalFn(x, y, s);
        if (!Number.isFinite(v)) {
          row[xi] = { x, y, s, valid: false, v: NaN, f: NaN };
          continue;
        }
        const f = v - targetVal;
        const err = Math.abs(f);
        const d2 = dist2(x, y, s);
        if (!bestPt || err < bestPt.err - 1e-9 || (Math.abs(err - bestPt.err) <= 1e-9 && d2 < bestPt.d2)) {
          bestPt = { x, y, s, v, err, d2 };
        }
        row[xi] = { x, y, s, valid: true, v, f };
      }
      grid[si][yi] = row;
    }
  }

  let bestCross = null;
  const checkEdge = (a, b) => {
    if (!a.valid || !b.valid) return;
    if ((a.f < 0 && b.f > 0) || (a.f > 0 && b.f < 0)) {
      let t0 = 0, t1 = 1, f0 = a.f;
      let mx = 0.5 * (a.x + b.x), my = 0.5 * (a.y + b.y), ms = 0.5 * (a.s + b.s), mv = NaN;
      for (let k = 0; k < 16; k++) {
        const tm = 0.5 * (t0 + t1);
        const px = a.x + (b.x - a.x) * tm;
        const py = a.y + (b.y - a.y) * tm;
        const ps = a.s + (b.s - a.s) * tm;
        if (maskFn && maskFn(px, py, ps)) return;
        const pv = evalFn(px, py, ps);
        if (!Number.isFinite(pv)) return;
        const pf = pv - targetVal;
        mx = px; my = py; ms = ps; mv = pv;
        if (Math.abs(pf) <= 1e-5) break;
        if ((f0 < 0 && pf > 0) || (f0 > 0 && pf < 0)) t1 = tm;
        else { t0 = tm; f0 = pf; }
      }
      const d2 = dist2(mx, my, ms);
      if (!bestCross || d2 < bestCross.d2) {
        bestCross = { x: mx, y: my, s: ms, v: mv, d2 };
      }
    }
  };

  for (let si = 0; si < ss.length; si++) {
    for (let yi = 0; yi < ys.length; yi++) {
      for (let xi = 0; xi < xs.length; xi++) {
        const p = grid[si][yi][xi];
        if (xi + 1 < xs.length) checkEdge(p, grid[si][yi][xi + 1]);
        if (yi + 1 < ys.length) checkEdge(p, grid[si][yi + 1][xi]);
        if (si + 1 < ss.length) checkEdge(p, grid[si + 1][yi][xi]);
      }
    }
  }

  const chosen = bestCross || bestPt;
  if (!chosen) return { ok: false, status: 'MASKED' };
  const movedRoles = [];
  if (canUseX && Math.abs(chosen.x - fromState.x) > 1e-6) movedRoles.push('x');
  if (canUseY && Math.abs(chosen.y - fromState.y) > 1e-6) movedRoles.push('y');
  if (canUseS && Math.abs(chosen.s - fromState.s) > 1e-6) movedRoles.push('slice');
  return {
    ok: true,
    status: 'FOUND',
    x: chosen.x,
    y: chosen.y,
    s: chosen.s,
    ...snapState(chosen.x, chosen.y, chosen.s),
    movedRoles,
    actualVal: chosen.v,
  };
}
