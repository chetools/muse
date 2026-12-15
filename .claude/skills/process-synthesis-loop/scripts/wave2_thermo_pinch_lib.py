#!/usr/bin/env python3
"""
wave2_thermo_pinch_lib.py — Graduated Wave 2 Rigorous Thermo, Wegstein Tear & Pinch HEN Library
Part of the process-synthesis-loop skill (v0.1 Genesis Graduated).

Strict SI Seam Contract: T [K], P [bar_abs], F [kmol/hr], H/Q [kJ/mol or kW], z [mole frac].
"""

import math
import numpy as np
from scipy.optimize import brentq


class SeamValidationError(ValueError):
    pass


def validate_stream_si(stream):
    """Fail-loud seam validator rejecting NaN/Inf, P<=0, T<=0, negative flows, bad mole-frac sums."""
    for key in ("T_K", "P_bar", "F_kmol_hr"):
        val = stream.get(key)
        if val is None or not isinstance(val, (int, float)) or not math.isfinite(val):
            raise SeamValidationError(f"Non-finite or missing {key}: {val}")
    if stream["T_K"] <= 0.0:
        raise SeamValidationError(f"Invalid T_K <= 0: {stream['T_K']}")
    if stream["P_bar"] <= 0.0:
        raise SeamValidationError(f"Invalid P_bar <= 0: {stream['P_bar']}")
    if stream["F_kmol_hr"] < 0.0:
        raise SeamValidationError(f"Negative flowrate: {stream['F_kmol_hr']}")
    z = np.asarray(stream.get("z", []), dtype=float)
    if z.size == 0 or not np.all(np.isfinite(z)) or np.any(z < -1e-9):
        raise SeamValidationError("Invalid mole fraction vector z")
    if abs(float(np.sum(z)) - 1.0) > 1e-5:
        raise SeamValidationError(f"Mole fractions do not sum to 1.0 (sum={np.sum(z):.6f})")
    return z


def antoine_psat_bar(T_K, A, B, C):
    """Antoine vapor pressure in bar: log10(P_bar) = A - B / (T_K + C)."""
    return 10.0 ** (A - B / (T_K + C))


def nrtl_gamma(x, T_K, tau_a, tau_b, alpha_mat):
    """Multi-component NRTL activity coefficients."""
    x = np.clip(np.asarray(x, dtype=float), 1e-12, 1.0)
    x = x / np.sum(x)
    n = len(x)
    tau = tau_a + tau_b / T_K
    G = np.exp(-alpha_mat * tau)
    ln_gamma = np.zeros(n)
    for i in range(n):
        s1 = np.sum(tau[:, i] * G[:, i] * x)
        s2 = np.sum(G[:, i] * x)
        term1 = s1 / s2
        term2 = 0.0
        for j in range(n):
            denom_j = np.sum(G[:, j] * x)
            num_j = np.sum(tau[:, j] * G[:, j] * x)
            term2 += (x[j] * G[i, j] / denom_j) * (tau[i, j] - num_j / denom_j)
        ln_gamma[i] = term1 + term2
    return np.exp(ln_gamma)


def rachford_rice_flash(stream, antoine_params, nrtl_params, max_iter=60, tol=1e-7):
    """Isothermal P-T flash with NRTL activity coefficients."""
    z = validate_stream_si(stream)
    T_K, P_bar = stream["T_K"], stream["P_bar"]
    psat = np.array([antoine_psat_bar(T_K, *p) for p in antoine_params])
    gamma = nrtl_gamma(z, T_K, **nrtl_params)
    K = gamma * psat / P_bar

    for _ in range(max_iter):
        if np.sum(z * K) <= 1.0:
            return {"status": "OK", "phase": "SUBCOOLED_LIQUID", "beta": 0.0, "x": z.tolist(), "y": (z * K / np.sum(z * K)).tolist(), "K": K.tolist(), "mass_err": 0.0}
        if np.sum(z / K) <= 1.0:
            return {"status": "OK", "phase": "SUPERHEATED_VAPOR", "beta": 1.0, "x": (z / K / np.sum(z / K)).tolist(), "y": z.tolist(), "K": K.tolist(), "mass_err": 0.0}

        def rr(b):
            return float(np.sum(z * (K - 1.0) / (1.0 + b * (K - 1.0))))

        beta = brentq(rr, 0.0, 1.0, xtol=1e-10)
        x = z / (1.0 + beta * (K - 1.0))
        x /= np.sum(x)
        y = K * x
        y /= np.sum(y)
        gamma_new = nrtl_gamma(x, T_K, **nrtl_params)
        K_new = gamma_new * psat / P_bar
        if np.max(np.abs(K_new - K) / np.maximum(K, 1e-12)) < tol:
            mass_err = float(np.max(np.abs(z - ((1.0 - beta) * x + beta * y))))
            return {"status": "OK", "phase": "TWO_PHASE", "beta": round(beta, 6), "x": x.tolist(), "y": y.tolist(), "K": K_new.tolist(), "mass_err": mass_err}
        K = 0.7 * K_new + 0.3 * K
    raise RuntimeError("Flash failed to converge within max_iter")


def recycle_tear_solver(step_fn, x0, max_iter=50, tol=1e-6, q_bounds=(-5.0, 0.5)):
    """
    Bounded Wegstein tear-stream solver (ChemCAD/Aspen standard).
    Fails loud on non-convergence or runaway inert buildup (zero-purge snowballing).
    """
    x_prev = np.asarray(x0, dtype=float)
    g_prev = np.asarray(step_fn(x_prev), dtype=float)
    if not np.all(np.isfinite(g_prev)):
        raise RuntimeError("RECYCLE_NON_FINITE_INIT")
    if float(np.max(np.abs(g_prev - x_prev))) < tol:
        return {"status": "CONVERGED", "iters": 1, "x": g_prev.tolist(), "err": 0.0}

    x_curr = g_prev.copy()
    for it in range(2, max_iter + 1):
        g_curr = np.asarray(step_fn(x_curr), dtype=float)
        if not np.all(np.isfinite(g_curr)) or np.max(np.abs(g_curr)) > 1e12:
            raise RuntimeError(f"RECYCLE_DIVERGED_AT_ITER_{it}")
        err = float(np.max(np.abs(g_curr - x_curr)))
        if err < tol:
            return {"status": "CONVERGED", "iters": it, "x": g_curr.tolist(), "err": err}

        dx = x_curr - x_prev
        dg = g_curr - g_prev
        x_next = np.empty_like(x_curr)
        for i in range(len(x_curr)):
            if abs(dx[i]) > 1e-14:
                s = dg[i] / dx[i]
                if abs(1.0 - s) < 1e-6:
                    # Unit slope (e.g., zero purge inert buildup!) -> unaccelerated step will fail loud
                    q = 0.0
                else:
                    q = float(np.clip(s / (s - 1.0), q_bounds[0], q_bounds[1]))
            else:
                q = 0.0
            x_next[i] = q * x_curr[i] + (1.0 - q) * g_curr[i]
        x_prev, g_prev = x_curr, g_curr
        x_curr = x_next

    raise RuntimeError(f"RECYCLE_NON_CONVERGENT_AFTER_{max_iter}_ITERS (final_err={err:.3e})")


def pinch_problem_table(streams, dT_min_K=10.0):
    """Linnhoff Problem Table Algorithm returning Q_hot_min, Q_cold_min, pinch T, and energy closure."""
    if dT_min_K <= 0.0 or not math.isfinite(dT_min_K):
        raise SeamValidationError(f"Invalid dT_min_K: {dT_min_K}")
    pts = set()
    shifted = []
    for s in streams:
        for k in ("T_in_K", "T_out_K", "CP_kW_K"):
            if not math.isfinite(s[k]) or s["CP_kW_K"] < 0.0:
                raise SeamValidationError(f"Invalid stream parameter in {s['name']}")
        if s["type"] == "HOT":
            ts_in, ts_out = s["T_in_K"] - dT_min_K / 2.0, s["T_out_K"] - dT_min_K / 2.0
            if ts_in < ts_out:
                raise SeamValidationError(f"Hot stream {s['name']} has T_in < T_out")
            shifted.append(("HOT", ts_in, ts_out, s["CP_kW_K"]))
        else:
            ts_in, ts_out = s["T_in_K"] + dT_min_K / 2.0, s["T_out_K"] + dT_min_K / 2.0
            if ts_out < ts_in:
                raise SeamValidationError(f"Cold stream {s['name']} has T_out < T_in")
            shifted.append(("COLD", ts_in, ts_out, s["CP_kW_K"]))
        pts.add(ts_in)
        pts.add(ts_out)

    T_grid = sorted(pts, reverse=True)
    cascade = [0.0]
    for i in range(len(T_grid) - 1):
        T_hi, T_lo = T_grid[i], T_grid[i + 1]
        net_cp = sum(
            cp if stype == "HOT" else -cp
            for stype, t1, t2, cp in shifted
            if min(t1, t2) <= T_lo + 1e-9 and max(t1, t2) >= T_hi - 1e-9
        )
        cascade.append(cascade[-1] + net_cp * (T_hi - T_lo))

    Q_hot_min = max(0.0, -min(cascade))
    shifted_cascade = [c + Q_hot_min for c in cascade]
    Q_cold_min = shifted_cascade[-1]
    T_pinch_shifted = T_grid[int(np.argmin(shifted_cascade))]
    tot_hot = sum(s["CP_kW_K"] * (s["T_in_K"] - s["T_out_K"]) for s in streams if s["type"] == "HOT")
    tot_cold = sum(s["CP_kW_K"] * (s["T_out_K"] - s["T_in_K"]) for s in streams if s["type"] == "COLD")
    err = abs((tot_hot + Q_hot_min) - (tot_cold + Q_cold_min))
    return {
        "Q_hot_min_kW": round(Q_hot_min, 2),
        "Q_cold_min_kW": round(Q_cold_min, 2),
        "T_pinch_hot_K": round(T_pinch_shifted + dT_min_K / 2.0, 2),
        "T_pinch_cold_K": round(T_pinch_shifted - dT_min_K / 2.0, 2),
        "energy_balance_err_kW": err,
    }
