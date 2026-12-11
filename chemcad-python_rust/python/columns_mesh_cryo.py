"""Cryogenic MESH distillation module (turn 2/5, Linde ASU).

MESH denotes the per-stage equation set solved here: Material
balances, Equilibrium relations, Summation equations and entHalpy
balances on every stage, formulated for cryogenic air separation
with a Peng-Robinson equation of state (EOS) thermo context of
units_simple.ThermoEOS.

Symbols, defined at first use, all quantities in SI units:
  j is the stage index (dimensionless integer), counted from the
    bottom: stage 0 is the bottom stage (the reboiler when one is
    present, otherwise the feed / flash stage), stages 1 to N are
    trays, where N is the number of trays (dimensionless integer).
  i is the component index (dimensionless integer); nc is the
    number of components (dimensionless integer).
  x_ij is the liquid mole fraction of component i leaving stage j
    (dimensionless); y_ij is the vapour mole fraction of component
    i leaving stage j (dimensionless), y_ij = K_ij x_ij with the
    equilibrium ratio K_ij (dimensionless) from the EOS.
  T_j is the temperature of stage j in kelvin (K); P_j is the
    pressure of stage j in pascal (Pa), linear in j between the
    bottom pressure P_bottom (Pa) and the top pressure P_top (Pa).
  L_j is the liquid molar flow leaving stage j downward in moles
    per second (mol/s); V_j is the vapour molar flow leaving
    stage j upward in mol/s.
  A feed entering stage j has molar flow F_j in mol/s, mole
    fractions z_ij (dimensionless) and molar enthalpy h_Fj in
    joules per mole (J/mol) at its own state (any phase: the
    enthalpy is taken from the equilibrium flash of the feed
    stream, so two-phase and vapour feeds are handled directly).
  D is the liquid distillate rate in mol/s (total condenser);
    L_R is the reflux rate in mol/s; Q_reb is the reboiler duty
    in watts (W); Q_cond is the condenser duty in W (heat
    removed, reported positive).

Topologies (one degree of freedom each, carried by one extra
unknown):
  - condenser-only (has_reboiler False, has_condenser True): no
    reboiler duty enters stage 0; the extra unknown is L_R, and
    the top vapour rate is V_N = D + L_R.
  - reboiler-only (has_reboiler True, has_condenser False): no
    liquid returns from a condenser; the extra unknown is Q_reb,
    and the top vapour rate V_N is the specified vapour product
    rate in mol/s.
  - both present: the extra unknown is Q_reb with V_N = D + L_R
    at a specified reflux rate L_R.

Saturation temperatures use a 60.0 K lower bracket bound and the
subcritical pseudocritical upper bracket
max(1.05 * sum_i(z_i Tc,i), 0.999 * max_i(Tc,i)) in kelvin (K),
with Tc,i the component critical temperature in K, located by a
24-point coarse scan (ThermoEOS.bubble_T / dew_T).

Method: the unknowns (x_ij, T_j, L_j, V_j for j < N, and the one
extra unknown) form a square system with the per-stage material
balances, the two summation equations and one enthalpy balance
per stage. Enthalpy residuals are scaled by the total feed rate
times 6000 J/mol, the cryogenic enthalpy scale (latent heats of
the air components are of this order). The system is solved
with scipy.optimize.least_squares. Its Jacobian is the O(N)
hybrid described here: derivatives with respect to the flow
variables (L_j, V_j and the extra unknown) are analytic (each
material and enthalpy residual is linear in those variables at
fixed compositions and temperatures), and derivatives with
respect to the stage-local variables (x_ij, T_j) are taken by
finite differences, each perturbation touching only the
residuals of stages j - 1, j and j + 1, so the Jacobian is
assembled stage block by stage block in O(N) residual
evaluations rather than O(N) full-system evaluations per column.
The initial guess is a section-wise constant-molal-overflow
profile built from the product and feed rates (see
_initial_profiles).
"""

import time

import numpy as np
from scipy.optimize import least_squares

H_SCALE = 6000.0  # cryogenic enthalpy scale, J/mol


class _CryoThermo:
    """Adapter from units_simple.ThermoEOS to the K / enthalpy /
    saturation interface this module uses."""

    def __init__(self, thermo):
        self.t = thermo

    def K(self, x, T, P, y_init=None):
        return self.t._k_fixed_point(list(x), T, P, y_init=y_init)

    def h_liq(self, x, T, P):
        return self.t.h_phase(list(x), T, P, "liquid")

    def h_vap(self, y, T, P):
        return self.t.h_phase(list(y), T, P, "vapour")

    def bubble_T(self, x, P, T_guess=None):
        return self.t.bubble_T(list(x), P, T_guess=T_guess)


def _initial_profiles(feeds, nst, V_top, B_est, x_bot, x_top, ct, P):
    """Section-wise constant-molal-overflow initial guess.

    feeds maps stage -> (flow in mol/s, composition, enthalpy in
    J/mol, vapour fraction of the feed, dimensionless, used only
    to split the feed's effect on the vapour profile). Vapour
    leaving stage j starts from the top rate less the vapour
    feeds above j; liquid leaving stage 0 is the estimated
    bottoms rate B_est in mol/s; the remaining liquid rates
    follow from the stage total balances
    L_{j+1} = L_j + V_j - V_{j-1} - F_j, with V_{-1} = 0 (no
    vapour enters below stage 0). Compositions interpolate
    linearly in j between x_bot and x_top; temperatures are the
    bubble points of the interpolated compositions.
    """
    F = {j: v[0] for j, v in feeds.items()}
    Fvap = {j: v[0] * v[3] for j, v in feeds.items()}
    V = np.zeros(nst)
    for j in range(nst):
        V[j] = V_top - sum(fv for s, fv in Fvap.items() if s > j)
    V = np.clip(V, 1.0, None)
    L = np.zeros(nst)
    L[0] = B_est
    for j in range(nst - 1):
        Vm1 = V[j - 1] if j > 0 else 0.0
        L[j + 1] = L[j] + V[j] - Vm1 - F.get(j, 0.0)
    L = np.clip(L, 1.0, None)
    frac = np.linspace(0.0, 1.0, nst)[:, None]
    x = (1.0 - frac) * np.asarray(x_bot)[None, :] \
        + frac * np.asarray(x_top)[None, :]
    x = np.clip(x, 1e-9, None)
    x = x / x.sum(axis=1, keepdims=True)
    T = np.array([ct.bubble_T(list(x[j]), P[j]) for j in range(nst)])
    return x, T, L, V


def mesh_cryo(thermo, n_trays, feeds, P_top, P_bottom,
              has_reboiler, has_condenser, D=0.0, L_R=None,
              V_top_spec=None, x_bottom_guess=None, x_top_guess=None,
              xtol=1e-13, max_nfev=300, v0_warm=None,
              max_wall_secs=120.0, progress=True):
    """Solve the cryogenic MESH column.

    thermo is a units_simple.ThermoEOS. feeds is a list of
    (stage, stream) pairs with stream a units_simple stream dict
    (flows in mol/s, T in K, P in Pa) at its own state; the feed
    enthalpy is the equilibrium enthalpy of that stream. Returns
    a dict with profiles (x, y, T, P, L, V in the units above),
    product rates and compositions, duties, and independently
    recomputed residuals (material residuals in mol/s).
    """
    ct = _CryoThermo(thermo)
    N = int(n_trays)
    nst = N + 1
    feed_map = {}
    for st, s in feeds:
        F = float(sum(s["flows"]))
        z = [f / F for f in s["flows"]]
        h = thermo.h_stream(s)
        psi = thermo.flash(s)["psi"]
        st = int(st)
        if st in feed_map:
            pf, pz, ph, pp = feed_map[st]
            feed_map[st] = (pf + F,
                            [(pf * pz[i] + F * z[i]) / (pf + F)
                             for i in range(len(z))],
                            (pf * ph + F * h) / (pf + F),
                            (pf * pp + F * psi) / (pf + F))
        else:
            feed_map[st] = (F, z, h, psi)
    F_tot = sum(v[0] for v in feed_map.values())
    nc = len(feed_map[next(iter(feed_map))][1])
    P = np.array([P_bottom + (P_top - P_bottom) * (j / N if N else 0.0)
                  for j in range(nst)])
    if has_condenser:
        extra_kind = "Qr" if has_reboiler else "LR"
    else:
        extra_kind = "Qr"
    if has_condenser and extra_kind == "Qr" and L_R is None:
        raise ValueError("reflux rate L_R (mol/s) is required when "
                         "both a reboiler and a condenser are present")
    if not has_condenser and V_top_spec is None:
        raise ValueError("V_top_spec (mol/s) is required without "
                         "a condenser")
    D = float(D)
    V_top_fixed = float(V_top_spec) if not has_condenser else None
    top_out = D if has_condenser else V_top_fixed
    B_est = max(F_tot - top_out, 0.02 * F_tot)
    if x_bottom_guess is None:
        x_bottom_guess = feed_map[min(feed_map)][1]
    if x_top_guess is None:
        x_top_guess = feed_map[max(feed_map)][1]
    if extra_kind == "LR":
        V_top_guess = D + (L_R if L_R is not None else 1.5 * D)
    else:
        V_top_guess = (D + float(L_R)) if has_condenser else V_top_fixed
    x0g, T0g, L0g, V0g = _initial_profiles(
        feed_map, nst, V_top_guess, B_est, x_bottom_guess,
        x_top_guess, ct, P)
    if extra_kind == "LR":
        extra0 = L_R if L_R is not None else 1.5 * D
    else:
        extra0 = 5.0e5

    nx = nst * nc
    nL = nst
    nV = N  # V_0 .. V_{N-1}; V_N is derived

    def unpack(v):
        x = v[:nx].reshape(nst, nc)
        T = v[nx:nx + nst]
        L = v[nx + nst:nx + nst + nL]
        extra = v[-1]
        if extra_kind == "LR":
            LR = extra
            Vtop = D + LR
            Qr = 0.0
        else:
            LR = float(L_R) if has_condenser else 0.0
            Vtop = (D + LR) if has_condenser else V_top_fixed
            Qr = extra
        V = np.concatenate([v[nx + nst + nL:nx + nst + nL + nV],
                            [Vtop]])
        return x, T, L, V, LR, Qr

    _y_cache = [None] * nst
    _T_cond_cache = [None]

    def profiles(x, T):
        K = np.empty((nst, nc))
        y = np.empty((nst, nc))
        hL = np.empty(nst)
        hV = np.empty(nst)
        for j in range(nst):
            xj = list(x[j])
            Tj = float(T[j])
            Pj = float(P[j])
            Kj = ct.K(xj, Tj, Pj, y_init=_y_cache[j])
            K[j] = Kj
            yj = K[j] * x[j]
            y[j] = yj
            ys = float(yj.sum())
            yjn = (yj / ys).tolist() if ys > 0.0 else xj
            _y_cache[j] = yjn
            hL[j] = ct.h_liq(xj, Tj, Pj)
            hV[j] = ct.h_vap(yjn, Tj, Pj)
        return K, y, hL, hV

    E_scale = max(F_tot * H_SCALE, 1.0)

    def stage_residuals(j, x, T, L, V, LR, Qr, K, y, hL, hV,
                        h_reflux):
        inflow = np.zeros(nc)
        inflow_h = 0.0
        if j < N:
            inflow += L[j + 1] * x[j + 1]
            inflow_h += L[j + 1] * hL[j + 1]
        elif has_condenser:
            inflow += LR * y[N]
            inflow_h += LR * h_reflux
        if j > 0:
            inflow += V[j - 1] * y[j - 1]
            inflow_h += V[j - 1] * hV[j - 1]
        if j in feed_map:
            fl, zc, hf, _ = feed_map[j]
            inflow += fl * np.asarray(zc)
            inflow_h += fl * hf
        out = L[j] * x[j] + V[j] * y[j]
        out_h = L[j] * hL[j] + V[j] * hV[j]
        enth = inflow_h - out_h + (Qr if (j == 0 and has_reboiler)
                                   else 0.0)
        return (inflow - out), enth

    _guard = {"t0": time.perf_counter(), "n": 0, "best": np.inf,
              "best_v": None, "since_best": 0, "reason": None}

    def residuals(v):
        _guard["n"] += 1
        elapsed = time.perf_counter() - _guard["t0"]
        if elapsed > max_wall_secs:
            _guard["reason"] = "wall_cap"
            raise RuntimeError("mesh_cryo wall-clock cap exceeded")
        x, T, L, V, LR, Qr = unpack(v)
        K, y, hL, hV = profiles(x, T)
        if has_condenser:
            yc_list = list(y[N] / y[N].sum())
            T_cond = ct.bubble_T(yc_list, P[N], T_guess=_T_cond_cache[0])
            _T_cond_cache[0] = T_cond
            h_reflux = ct.h_liq(yc_list, T_cond, P[N])
        else:
            h_reflux = 0.0
        res = []
        for j in range(nst):
            mat, enth = stage_residuals(j, x, T, L, V, LR, Qr, K, y,
                                        hL, hV, h_reflux)
            res.extend((mat / F_tot).tolist())
            res.append(x[j].sum() - 1.0)
            res.append(y[j].sum() - 1.0)
            res.append(enth / E_scale)
        r = np.array(res)
        rn = float(np.max(np.abs(r))) if r.size else 0.0
        if not np.isfinite(rn):
            _guard["reason"] = "divergence_nonfinite"
            raise RuntimeError("mesh_cryo non-finite residual")
        if rn < 0.98 * _guard["best"]:
            _guard["best"] = rn
            _guard["best_v"] = np.array(v, dtype=float)
            _guard["since_best"] = 0
        else:
            _guard["since_best"] += 1
        if _guard["n"] % 50 == 0 and progress:
            print(f"[mesh_cryo] nfev={_guard['n']} "
                  f"elapsed_s={elapsed:.1f} "
                  f"best_residual={_guard['best']:.3e}", flush=True)
        if _guard["since_best"] > 1500 and _guard["best"] > 1e-10:
            _guard["reason"] = "stagnation"
            raise RuntimeError("mesh_cryo stagnation: no material "
                               "residual improvement in 1500 evals")
        return r

    def jac(v, f0=None):
        """Hybrid Jacobian: analytic in the flow variables,
        stage-local finite differences in (x_ij, T_j)."""
        if f0 is None:
            f0 = residuals(v)
        x, T, L, V, LR, Qr = unpack(v)
        K, y, hL, hV = profiles(x, T)
        nres = nst * (nc + 3)
        J = np.zeros((nres, len(v)))
        blk = nc + 3

        def col(idx):
            return J[:, idx]

        # Analytic flow columns: material residual of stage j is
        # linear in L_j, L_{j+1}, V_j, V_{j-1} and the reflux /
        # vapour-product terms; enthalpy rows likewise.
        for j in range(nst):
            r0 = j * blk
            # d/dL_j: -x_j (material), -hL_j (enthalpy)
            cL = nx + nst + j
            col(cL)[r0:r0 + nc] = -x[j] / F_tot
            col(cL)[r0 + nc + 2] = -hL[j] / E_scale
            if j < N:
                cL1 = nx + nst + j + 1
                col(cL1)[r0:r0 + nc] = x[j + 1] / F_tot
                col(cL1)[r0 + nc + 2] = hL[j + 1] / E_scale
            if j < N:
                cV = nx + nst + nL + j
                col(cV)[r0:r0 + nc] = -y[j] / F_tot
                col(cV)[r0 + nc + 2] = -hV[j] / E_scale
            else:
                # V_N is the extra unknown (LR) or fixed; handled
                # in the extra column below.
                pass
            if j > 0:
                cV1 = nx + nst + nL + j - 1
                col(cV1)[r0:r0 + nc] = y[j - 1] / F_tot
                col(cV1)[r0 + nc + 2] = hV[j - 1] / E_scale
            if j == 0 and has_reboiler and extra_kind == "Qr":
                col(len(v) - 1)[r0 + nc + 2] = 1.0 / E_scale
        if has_condenser:
            yc = list(y[N] / y[N].sum())
            T_cond0 = ct.bubble_T(yc, P[N], T_guess=_T_cond_cache[0])
            _T_cond_cache[0] = T_cond0
            h_reflux0 = ct.h_liq(yc, T_cond0, P[N])
        else:
            T_cond0 = None
            h_reflux0 = 0.0
        if extra_kind == "LR" and has_condenser:
            r0 = N * blk
            col(len(v) - 1)[r0 + nc + 2] = (h_reflux0 - hV[N]) / E_scale

        def local_res(jj, xx, TT, KK, yy, hLL, hVV, h_ref):
            mat, enth = stage_residuals(jj, xx, TT, L, V, LR, Qr,
                                        KK, yy, hLL, hVV, h_ref)
            out = np.empty(blk)
            out[:nc] = mat / F_tot
            out[nc] = xx[jj].sum() - 1.0
            out[nc + 1] = yy[jj].sum() - 1.0
            out[nc + 2] = enth / E_scale
            return out

        base_local = [local_res(jj, x, T, K, y, hL, hV, h_reflux0)
                      for jj in range(nst)]
        x2 = x.copy()
        T2 = T.copy()
        K2 = K.copy()
        y2 = y.copy()
        hL2 = hL.copy()
        hV2 = hV.copy()
        for j in range(nst):
            affected = [jj for jj in (j - 1, j, j + 1)
                        if 0 <= jj < nst]
            xj_orig = x[j].copy()
            Tj_orig = float(T[j])
            Kj_orig = K[j].copy()
            yj_orig = y[j].copy()
            hLj_orig = float(hL[j])
            hVj_orig = float(hV[j])
            Pj = float(P[j])
            yj_norm = (yj_orig / float(yj_orig.sum())).tolist()
            for i in range(nc + 1):
                if i < nc:
                    idx = j * nc + i
                    hstep = 1e-7
                    xp = xj_orig.copy()
                    xp[i] += hstep
                    Tp = Tj_orig
                else:
                    idx = nx + j
                    hstep = 1e-6
                    xp = xj_orig.copy()
                    Tp = Tj_orig + hstep
                xpl = xp.tolist()
                Kp = np.array(ct.K(xpl, Tp, Pj, y_init=yj_norm))
                yp = Kp * xp
                hLp = ct.h_liq(xpl, Tp, Pj)
                ypn = (yp / float(yp.sum())).tolist()
                hVp = ct.h_vap(ypn, Tp, Pj)
                x2[j] = xp
                T2[j] = Tp
                K2[j] = Kp
                y2[j] = yp
                hL2[j] = hLp
                hV2[j] = hVp
                if has_condenser and j == N:
                    Tcn = ct.bubble_T(ypn, P[N], T_guess=T_cond0)
                    h_ref = ct.h_liq(ypn, Tcn, P[N])
                else:
                    h_ref = h_reflux0
                inv_h = 1.0 / hstep
                for jj in affected:
                    r0 = jj * blk
                    J[r0:r0 + blk, idx] = (
                        local_res(jj, x2, T2, K2, y2, hL2, hV2, h_ref)
                        - base_local[jj]
                    ) * inv_h
            x2[j] = xj_orig
            T2[j] = Tj_orig
            K2[j] = Kj_orig
            y2[j] = yj_orig
            hL2[j] = hLj_orig
            hV2[j] = hVj_orig
        return J

    # Start-up march (Lewis method): starting from the bottom
    # stage composition x_0 (the bottoms estimate), each stage's
    # temperature is its bubble point and the next stage's liquid
    # composition follows from that stage's material balance at
    # the section flow estimates,
    #   L_{j+1} x_{j+1} = L_j x_j + V_j y_j - V_{j-1} y_{j-1}
    #                     - F_j z_j ,
    # with V_{-1} = 0. Marching stage by stage cannot collapse
    # into the constant-composition pinch plateau that a
    # simultaneous material-only solve admits on feed-free
    # sections, so the marched profile carries the true
    # composition gradient into the full MESH solve.
    def _march(xg, Lg, Vg):
        xx = np.zeros_like(xg)
        TT = np.zeros(nst)
        xx[0] = xg[0]
        y_prev = None
        for j in range(nst):
            TT[j] = ct.bubble_T(list(xx[j]), P[j])
            K = np.array(ct.K(list(xx[j]), TT[j], P[j]))
            yj = K * xx[j]
            yj = yj / yj.sum()
            if j < nst - 1:
                rhs = Lg[j] * xx[j] + Vg[j] * yj
                if y_prev is not None:
                    rhs = rhs - Vg[j - 1] * y_prev
                if j in feed_map:
                    fl, zc, hf, _ = feed_map[j]
                    rhs = rhs - fl * np.asarray(zc)
                xn = rhs / Lg[j + 1]
                xn = np.clip(xn, 1e-12, None)
                xx[j + 1] = xn / xn.sum()
            y_prev = yj
        return xx, TT

    LR_guess = extra0 if extra_kind == "LR" else (
        float(L_R) if has_condenser else 0.0)
    V_full = np.concatenate([np.clip(V0g[:N], 0.01, None),
                             [V_top_guess]])
    x0g, T0g = _march(x0g, np.clip(L0g, 0.01, None), V_full)
    x0g = np.clip(x0g, 1e-12, None)
    x0g = x0g / x0g.sum(axis=1, keepdims=True)

    v0 = np.concatenate([x0g.ravel(), T0g, np.clip(L0g, 0.01, None),
                         np.clip(V0g[:N], 0.01, None), [extra0]])
    flow_hi = 10.0 * F_tot + 100.0
    extra_hi = 1e8 if extra_kind == "Qr" else flow_hi
    extra_lo = -1e8 if extra_kind == "Qr" else 0.0
    lo = np.concatenate([np.zeros(nx), np.full(nst, 60.0),
                         np.zeros(nL), np.zeros(nV), [extra_lo]])
    hi = np.concatenate([np.ones(nx), np.full(nst, 300.0),
                         np.full(nL, flow_hi), np.full(nV, flow_hi),
                         [extra_hi]])
    v0 = np.minimum(np.maximum(v0, lo + 1e-9), hi - 1e-9)
    if v0_warm is not None:
        vw = np.asarray(v0_warm, dtype=float)
        if vw.shape == v0.shape:
            v0 = np.minimum(np.maximum(vw, lo + 1e-9), hi - 1e-9)
    x_scale = np.concatenate([np.ones(nx), np.full(nst, 100.0),
                              np.full(nL + nV, 100.0),
                              [1e5 if extra_kind == "Qr" else 100.0]])
    def _newton_polish(v_init, max_iter=25):
        v_cur = np.array(v_init, dtype=float)
        r_cur = residuals(v_cur)
        n_loc = 1
        norm_c = float(np.linalg.norm(r_cur))
        max_c = float(np.max(np.abs(r_cur)))
        for _ in range(max_iter):
            if max_c < 1e-12:
                return v_cur, norm_c, max_c, n_loc, True
            J = jac(v_cur, r_cur)
            try:
                dv = np.linalg.solve(J, -r_cur)
            except np.linalg.LinAlgError:
                dv, *_ = np.linalg.lstsq(J, -r_cur, rcond=None)
            alpha = 1.0
            accepted = False
            for _ in range(10):
                vn = np.clip(v_cur + alpha * dv, lo, hi)
                try:
                    rn = residuals(vn)
                    n_loc += 1
                except ValueError:
                    alpha *= 0.5
                    continue
                nn = float(np.linalg.norm(rn))
                mr = float(np.max(np.abs(rn)))
                if nn < (1.0 - 1e-4 * alpha) * norm_c or mr < max_c:
                    v_cur, r_cur, norm_c, max_c = vn, rn, nn, mr
                    accepted = True
                    break
                alpha *= 0.5
            if not accepted:
                break
        return v_cur, norm_c, max_c, n_loc, (max_c < 1e-12)

    _t_solve = time.perf_counter()
    try:
        # Fast path: damped Newton converges in ~6 iters inside the
        # basin (cold T-101 and tear-loop warm-starts).
        _vn, _nn, _mr, _n1, _ok = _newton_polish(v0, max_iter=15)
        if _ok:
            _vx = _vn
            _cost = 0.5 * _nn * _nn
            _nfev = _n1
            _success = True
            _reason = "newton converged"
        else:
            # Globalization via trust-region reflective, then Newton
            # polish to escape bound-scaling slowdown near x_i -> 0.
            r0_norm = float(np.linalg.norm(residuals(v0)))
            v_trf = _vn if _nn < r0_norm else v0
            sol = least_squares(residuals, v_trf, jac=jac, bounds=(lo, hi),
                                xtol=xtol, ftol=xtol, gtol=xtol,
                                max_nfev=max_nfev, x_scale=x_scale)
            _vx = sol.x
            _cost = float(sol.cost)
            _nfev = _n1 + int(sol.nfev)
            _success = bool(sol.success)
            _reason = str(sol.message)
            if not _success or float(_guard["best"]) > 1e-12:
                _vp, _np, _mp, _n2, _ok2 = _newton_polish(_vx, max_iter=20)
                _nfev += _n2
                if _ok2 or _mp < float(np.max(np.abs(sol.fun))):
                    _vx = _vp
                    _cost = 0.5 * _np * _np
                    _success = bool(_ok2 or _success)
                    _reason = "trf+newton converged" if _ok2 else _reason
        _status = {"converged": _success,
                   "reason": _reason,
                   "nfev": int(_nfev),
                   "elapsed_s": time.perf_counter() - _t_solve,
                   "best_residual": float(_guard["best"])}
    except RuntimeError:
        _vx = (_guard["best_v"] if _guard["best_v"] is not None
               else v0)
        _status = {"converged": False,
                   "reason": _guard["reason"] or "solver_error",
                   "nfev": int(_guard["n"]),
                   "elapsed_s": time.perf_counter() - _t_solve,
                   "best_residual": float(_guard["best"])}
        _cost = float(_guard["best"])
        _nfev = int(_guard["n"])
        _success = False
    x, T, L, V, LR, Qr = unpack(_vx)
    x = np.clip(x, 0.0, None)
    x = x / x.sum(axis=1, keepdims=True)
    K, y, hL, hV = profiles(x, T)
    y = y / y.sum(axis=1, keepdims=True)
    if has_condenser:
        yc = y[N]
        T_cond = ct.bubble_T(list(yc), P[N])
        h_reflux = ct.h_liq(list(yc), T_cond, P[N])
        Qc = V[N] * hV[N] - (LR + D) * h_reflux
    else:
        T_cond = None
        h_reflux = 0.0
        Qc = 0.0
    stage_mat = np.zeros(nst)
    stage_enth = np.zeros(nst)
    for j in range(nst):
        mat, enth = stage_residuals(j, x, T, L, V, LR, Qr, K, y,
                                    hL, hV, h_reflux)
        stage_mat[j] = float(np.max(np.abs(mat)))
        stage_enth[j] = float(enth)
    B = float(L[0])
    return {"x": x, "y": y, "T": T, "P": P, "L": L, "V": V,
            "B": B, "D": D if has_condenser else 0.0,
            "V_top": float(V[N]), "L_R": float(LR),
            "x_bottoms": x[0], "y_top": y[N],
            "x_distillate": y[N] if has_condenser else None,
            "Q_reboiler": float(Qr) if has_reboiler else 0.0,
            "Q_condenser": float(Qc),
            "T_condenser": T_cond,
            "stage_material_residuals_mol_s": stage_mat,
            "stage_enthalpy_residuals_W": stage_enth,
            "material_residual": float(np.max(stage_mat)),
            "max_enthalpy_residual_W": float(np.max(np.abs(stage_enth))),
            "solver_cost": _cost, "solver_nfev": _nfev,
            "solver_success": _success,
            "v_solution": _vx, "solver_status": _status}


def _fixture_stream(thermo_module_stream, sid, streams):
    s = streams[sid]
    return thermo_module_stream(s["flows_mol_s"], s["T_K"], s["P_Pa"])


def solve_t101(thermo, fixture, v0_warm=None, max_wall_secs=120.0):
    """T-101 high-pressure column: 20 trays plus a total
    condenser, no reboiler; feed stream 6 enters stage 0; the
    liquid distillate is stream 11 and the bottoms stream 8."""
    from units_simple import make_stream
    streams = {s["id"]: s for s in fixture["streams"]}
    feed = _fixture_stream(make_stream, 6, streams)
    D = float(sum(streams[11]["flows_mol_s"]))
    B = streams[8]
    F8 = sum(B["flows_mol_s"])
    res = mesh_cryo(
        thermo, 20, [(0, feed)], P_top=streams[11]["P_Pa"],
        P_bottom=B["P_Pa"], has_reboiler=False, has_condenser=True,
        D=D, x_bottom_guess=[f / F8 for f in B["flows_mol_s"]],
        x_top_guess=[f / D for f in streams[11]["flows_mol_s"]],
        v0_warm=v0_warm, max_wall_secs=max_wall_secs)
    res["T_bottom"] = float(res["T"][0])
    return res


def _fixture_feed_at_psi(thermo, make_stream, sid, streams):
    """Rebuild a two-phase fixture feed (0 < vapour_fraction < 1) at
    the EOS temperature matching its fixture vapour fraction. Near-pure
    cryogenic streams such as stream 12 (99.5% N2 at 1.3 bar, boiling
    range 0.057 K) sit ~0.18 K above the PR dew point at their raw
    ChemCAD fixture temperature, which would otherwise flip an 82.6%
    liquid reflux stream into 100% superheated vapour."""
    s = streams[sid]
    psi_want = float(s.get("vapour_fraction", -1.0))
    if 0.0 < psi_want < 1.0:
        flows = s["flows_mol_s"]
        F = sum(flows)
        z = [f / F for f in flows]
        P = s["P_Pa"]
        lo = thermo.bubble_T(z, P)
        hi = thermo.dew_T(z, P)
        for _ in range(50):
            mid = 0.5 * (lo + hi)
            if hi - lo < 1e-10:
                break
            p = thermo.flash(make_stream(flows, mid, P))["psi"]
            if p < psi_want:
                lo = mid
            else:
                hi = mid
        return make_stream(flows, 0.5 * (lo + hi), P)
    return _fixture_stream(make_stream, sid, streams)


def solve_t102(thermo, fixture, v0_warm=None, max_wall_secs=180.0):
    """T-102 low-pressure column: a reboiler plus 35 trays, no
    condenser; feeds are stream 12 at stage 35, stream 7 at
    stage 24 and stream 9 at stage 19; the top vapour product
    is stream 10 and the bottoms stream 13."""
    from units_simple import make_stream
    streams = {s["id"]: s for s in fixture["streams"]}
    feeds = [(35, _fixture_feed_at_psi(thermo, make_stream, 12, streams)),
             (24, _fixture_feed_at_psi(thermo, make_stream, 7, streams)),
             (19, _fixture_feed_at_psi(thermo, make_stream, 9, streams))]
    V_top = float(sum(streams[10]["flows_mol_s"]))
    F13 = sum(streams[13]["flows_mol_s"])
    F10 = V_top
    res = mesh_cryo(
        thermo, 35, feeds, P_top=streams[10]["P_Pa"],
        P_bottom=streams[13]["P_Pa"], has_reboiler=True,
        has_condenser=False, V_top_spec=V_top,
        x_bottom_guess=[f / F13 for f in streams[13]["flows_mol_s"]],
        x_top_guess=[f / F10 for f in streams[10]["flows_mol_s"]],
        v0_warm=v0_warm, max_wall_secs=max_wall_secs)
    res["T_bottom"] = float(res["T"][0])
    res["T_top"] = float(res["T"][-1])
    return res
