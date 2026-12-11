"""Round-3 multi-stream exchanger (ChemCAD LNGH, itype 18):
enthalpy-interval (pinch / problem-table) formulation.

Symbols, defined at first use: stream inlet temperature T_in in
kelvin (K); stream target (outlet) temperature T_target in K;
heat-capacity rate CP in watts per kelvin (W/K), the product of
molar or mass flow and specific heat, held constant over the
stream's range (caller data); minimum approach temperature
difference dT_min in K (caller); shifted temperature T_s in K,
defined for a hot stream as T - dT_min/2 and for a cold stream
as T + dT_min/2, so that feasibility at the approach is
equality in shifted temperatures; interval heat surplus in
watts (W); minimum hot utility duty Q_h in W; minimum cold
utility duty Q_c in W; recovered (exchanged) duty Q_rec in W.

Formulation (problem-table algorithm):
1. Shift every stream end, build the sorted set of shifted
   temperatures, and form temperature intervals between
   consecutive values.
2. In each interval the heat surplus is
   (sum of CP over hot streams active in the interval
    - sum of CP over cold streams active) * interval width.
3. Cascade the surpluses from zero hot utility at the top. The
   most negative cumulative value sets Q_h = -min(cumulative);
   re-cascading with that input gives residuals >= 0 at every
   interval boundary; a boundary with residual 0 is a pinch.
   Q_c follows from the overall balance, Q_c = Q_h + (total
   heat released by hot streams) - (total heat absorbed by
   cold streams), and also equals the final cascade residual.
4. The no-split outlet state returned is the target state:
   every stream at its target temperature, with Q_rec =
   (total cold heat absorbed) - Q_h recovered between process
   streams and the utilities closing the balances. This is a
   feasible target/utility state; no stream-split network
   synthesis is performed or claimed, so for more than two
   streams a network realising it without splits is not
   asserted.

Two-stream reduction: with one hot and one cold stream the
cascade is the standard countercurrent result - Q_rec equals
the duty of the corresponding two-stream exchanger at the
targets, and the terminal differences at the targets respect
dT_min exactly when a utility is zero and the pinch sits at a
stream end.

All parameters are caller data; no chemical identity is
embedded.
"""


def _norm(streams, kind):
    out = []
    for s in streams:
        T_in, T_tg, CP = float(s["T_in"]), float(s["T_target"]), \
            float(s["CP"])
        if CP <= 0:
            raise ValueError("CP must be positive")
        if kind == "hot" and not T_tg < T_in:
            raise ValueError("hot stream target must be below inlet")
        if kind == "cold" and not T_tg > T_in:
            raise ValueError("cold stream target must be above inlet")
        out.append({"T_in": T_in, "T_target": T_tg, "CP": CP,
                    "name": s.get("name", "")})
    return out


def problem_table(hot, cold, dT_min):
    """Minimum utilities and pinch for the given streams.

    hot / cold: lists of dicts with T_in, T_target (K) and CP
    (W/K); an optional name is carried through. dT_min in K.
    Returns a dict: Q_hot_utility (W), Q_cold_utility (W),
    Q_recovered (W), pinch_shifted (K, the lowest-temperature /
    principal pinch in shifted terms; None if no interior or
    end residual is zero apart from the cascade start),
    pinch_hot (K) and pinch_cold (K) (the stream temperatures
    at the pinch, differing by dT_min), cascade (list of
    (shifted temperature, residual heat flow in W) from hot
    end to cold end, including utilities), and outlets (the
    no-split target state: each stream at its target, with
    per-stream duties in W, positive for heat absorbed).
    """
    if dT_min <= 0:
        raise ValueError("dT_min must be positive")
    hot = _norm(hot, "hot")
    cold = _norm(cold, "cold")
    if not hot or not cold:
        raise ValueError("need at least one hot and one cold stream")
    half = dT_min / 2.0

    def shifted(s, kind, which):
        T = s["T_in"] if which == "in" else s["T_target"]
        return T - half if kind == "hot" else T + half

    temps = set()
    for s in hot:
        temps.add(shifted(s, "hot", "in"))
        temps.add(shifted(s, "hot", "target"))
    for s in cold:
        temps.add(shifted(s, "cold", "in"))
        temps.add(shifted(s, "cold", "target"))
    temps = sorted(temps, reverse=True)

    def active(s, kind, lo, hi):
        a = shifted(s, kind, "in")
        b = shifted(s, kind, "target")
        smin, smax = min(a, b), max(a, b)
        mid = 0.5 * (lo + hi)
        return smin - 1e-9 <= mid <= smax + 1e-9

    cum = [0.0]
    for k in range(len(temps) - 1):
        hi, lo = temps[k], temps[k + 1]
        cp_net = sum(s["CP"] for s in hot if active(s, "hot", lo, hi)) \
            - sum(s["CP"] for s in cold if active(s, "cold", lo, hi))
        cum.append(cum[-1] + cp_net * (hi - lo))
    Q_h = -min(0.0, min(cum))
    residuals = [Q_h + c for c in cum]
    Q_c = residuals[-1]
    total_hot = sum(s["CP"] * (s["T_in"] - s["T_target"]) for s in hot)
    total_cold = sum(s["CP"] * (s["T_target"] - s["T_in"]) for s in cold)
    Q_rec = total_cold - Q_h
    # Pinch: after adding Q_h the minimum residual is 0, at the
    # boundary (or boundaries) where the zero-utility cascade
    # was most negative. Among residual-zero boundaries other
    # than the cascade start, the lowest-temperature one is
    # reported (a balanced case is pinched along its whole
    # range; the cold-end boundary is the reported one). If the
    # start is the only zero boundary, it is the pinch (the
    # hot-end pinch of a threshold problem with Q_h = 0).
    tol0 = 1e-6 * max(1.0, Q_h, total_hot, total_cold)
    cand = [k for k in range(1, len(residuals))
            if abs(residuals[k]) <= tol0]
    if cand:
        pinch_idx = cand[-1]
    elif abs(residuals[0]) <= tol0:
        pinch_idx = 0
    else:
        pinch_idx = None
    pinch_s = temps[pinch_idx] if pinch_idx is not None else None
    outlets = {
        "hot": [{"name": s["name"], "T_out": s["T_target"],
                 "duty": -s["CP"] * (s["T_in"] - s["T_target"])}
                for s in hot],
        "cold": [{"name": s["name"], "T_out": s["T_target"],
                  "duty": s["CP"] * (s["T_target"] - s["T_in"])}
                 for s in cold],
    }
    return {"Q_hot_utility": Q_h, "Q_cold_utility": Q_c,
            "Q_recovered": Q_rec,
            "pinch_shifted": pinch_s,
            "pinch_hot": (pinch_s + half) if pinch_s is not None else None,
            "pinch_cold": (pinch_s - half) if pinch_s is not None else None,
            "cascade": list(zip(temps, residuals)),
            "total_hot_released": total_hot,
            "total_cold_absorbed": total_cold,
            "outlets": outlets}


# --- EOS multi-stream exchanger (Linde ASU E-102) -------------------
#
# Additional symbols, defined at first use: the exchanger has four
# process streams, identified by their fixture stream numbers --
# hot streams 4 -> 6 and 5 -> 16 (each cooled from its inlet
# temperature in kelvin (K) at its inlet pressure in pascal (Pa))
# and cold streams 10 -> 14 and 13 -> 15 (each warmed). Stream 6
# is the one unknown outlet; every other end state is fixture
# data. The molar enthalpy h in joules per mole (J/mol) of a
# stream at any (T, P) is the equilibrium enthalpy of
# units_simple.ThermoEOS.h_stream, and a pressure-enthalpy (PH)
# flash is the inversion of that relation at fixed pressure: the
# temperature whose equilibrium enthalpy equals a target h, with
# the search floored at 60.0 K (the _solve_T_for_H bisection lower
# bound used here).

_HOT_PAIRS = ((4, 6), (5, 16))
_COLD_PAIRS = ((10, 14), (13, 15))


def solve_lngh_eos(thermo, fixture):
    """Solve the E-102 multi-stream exchanger on the EOS thermo.

    The outlet state of stream 6 follows from the adiabatic
    overall enthalpy balance over the four streams (all other end
    states are fixture data, evaluated with the EOS enthalpy at
    each stream's own fixture temperature and pressure), closed
    by a PH flash at stream 6's pressure with a 60.0 K floor.
    Composite curves are then built in enthalpy space: each
    stream is discretised along its temperature path with a
    linear pressure profile between its inlet and outlet
    pressures, the hot and cold composites are accumulated from
    the cold end, and the approach temperature (hot composite
    temperature minus cold composite temperature, in K) is
    evaluated on the union enthalpy grid. Stream 13 -> 15 absorbs
    its enthalpy at nearly constant temperature (a phase change:
    its outlet is 0.17 K below its inlet while its enthalpy rises
    by about 298 kW), so it enters the cold composite as an
    enthalpy jump at its mean temperature.

    Returns a dict: S6_T (K), S6_psi (vapour fraction,
    dimensionless), S6_stream (the solved stream dict),
    energy_imbalance_W (W, the residual between the solved
    stream 6 enthalpy rate and the balance target),
    pinch_global_K (K, the minimum approach over the whole
    enthalpy range), pinch_interior_K (K, the smallest interior
    local minimum of the approach), and Q_exchanged_W (W, the
    total cold-side absorbed duty).
    """
    from units_simple import _solve_T_for_H, make_stream

    streams = {s["id"]: s for s in fixture["streams"]}

    def fixture_stream(sid):
        s = streams[sid]
        return make_stream(s["flows_mol_s"], s["T_K"], s["P_Pa"])

    def rate(sid):
        s = fixture_stream(sid)
        return sum(s["flows"]) * thermo.h_stream(s)

    inlets = [4, 5, 10, 13]
    known_outlets = [16, 14, 15]
    H_target = sum(rate(i) for i in inlets) \
        - sum(rate(o) for o in known_outlets)
    s6 = fixture_stream(6)
    F6 = sum(s6["flows"])
    h_target = H_target / F6
    T6 = _solve_T_for_H(thermo, s6, h_target, T_lo=60.0)
    solved = make_stream(s6["flows"], T6, s6["P"])
    psi = thermo.flash(solved)["psi"]
    imbalance = abs(F6 * thermo.h_stream(solved) - H_target)

    # Composite curves in enthalpy space.
    ends = {}  # sid pair -> (flows, T_in, P_in, T_out, P_out)
    for i, o in _HOT_PAIRS + _COLD_PAIRS:
        si, so = streams[i], streams[o]
        T_out = T6 if o == 6 else so["T_K"]
        ends[(i, o)] = (si["flows_mol_s"], si["T_K"], si["P_Pa"],
                        T_out, so["P_Pa"])

    def h_at(flows, T, P):
        return thermo.h_stream(make_stream(flows, T, P))

    def profile_P(T, T_in, P_in, T_out, P_out):
        if T_out == T_in:
            return P_in
        frac = (T - T_in) / (T_out - T_in)
        return P_in + frac * (P_out - P_in)

    import numpy as np

    def sample_adaptive(h_fn, T_lo, T_hi, tol_W=200.0, min_dT=0.25,
                        n_init=17):
        """Curvature-adaptive stream enthalpy sampling: refines any
        interval whose midpoint deviates from linear interpolation
        by more than tol_W (capturing phase-change knees accurately
        with ~20-35 EOS evaluations per pass)."""
        pts = [(float(T), h_fn(float(T)))
               for T in np.linspace(T_lo, T_hi, n_init)]
        idx = 0
        while idx < len(pts) - 1:
            t0, h0 = pts[idx]
            t1, h1 = pts[idx + 1]
            if t1 - t0 > min_dT:
                tm = 0.5 * (t0 + t1)
                hm = h_fn(tm)
                if abs(hm - 0.5 * (h0 + h1)) > tol_W:
                    pts.insert(idx + 1, (tm, hm))
                    continue
            idx += 1
        return (np.array([p[0] for p in pts]),
                np.array([p[1] for p in pts]))

    hot_curves = []   # (T array, cumulative H array, T_out)
    cold_curves = []  # (T array, cumulative H array)
    jumps = []        # (T_mean, dH) phase-change cold streams
    all_T = []
    for (i, o), (flows, T_in, P_in, T_out, P_out) in ends.items():
        F = sum(flows)
        hot = (i, o) in _HOT_PAIRS
        if hot:
            h_ref = h_at(flows, T_out, P_out)
            def _h_hot(T, fl=flows, ti=T_in, pi=P_in, to=T_out,
                       po=P_out, hr=h_ref, Fl=F):
                return Fl * (h_at(fl, T, profile_P(T, ti, pi, to, po)) - hr)
            Ts, Hs = sample_adaptive(_h_hot, T_out, T_in)
            hot_curves.append((Ts, Hs, T_out))
            all_T.extend(Ts.tolist())
        elif T_out > T_in:
            h_ref = h_at(flows, T_in, P_in)
            def _h_cold(T, fl=flows, ti=T_in, pi=P_in, to=T_out,
                        po=P_out, hr=h_ref, Fl=F):
                return Fl * (h_at(fl, T, profile_P(T, ti, pi, to, po)) - hr)
            Ts, Hs = sample_adaptive(_h_cold, T_in, T_out)
            cold_curves.append((Ts, Hs))
            all_T.extend(Ts.tolist())
        else:
            # Phase-change stream: two-point isothermal plateau
            # (T_mean - eps, T_mean) so enthalpy-space interpolation
            # holds T_cold constant across the boiling duty jump.
            dH = F * (h_at(flows, T_out, P_out)
                      - h_at(flows, T_in, P_in))
            T_mean = 0.5 * (T_in + T_out)
            jumps.append((T_mean, dH))
            all_T.extend([T_mean - 1e-6, T_mean])
    grid = np.unique(np.array(sorted(all_T)))
    H_hot = np.zeros(len(grid))
    H_cold = np.zeros(len(grid))
    hot_active = np.zeros(len(grid), dtype=bool)
    for Ts, Hs, T_out in hot_curves:
        act = grid >= T_out
        H_hot[act] += np.interp(grid[act], Ts, Hs)
        hot_active |= act
    for Ts, Hs in cold_curves:
        H_cold += np.interp(grid, Ts, Hs, left=0.0,
                            right=float(Hs[-1]))
    for T_mean, dH in jumps:
        H_cold[grid >= T_mean] += dH
    H_common = min(H_hot[hot_active].max(), H_cold.max())
    Hg = np.union1d(H_hot[hot_active & (H_hot <= H_common)],
                    H_cold[H_cold <= H_common])
    T_hot_g = np.interp(Hg, H_hot[hot_active], grid[hot_active])
    T_cold_g = np.interp(Hg, H_cold, grid)
    approach = T_hot_g - T_cold_g
    pinch_global = float(approach.min())
    local = [approach[k] for k in range(1, len(approach) - 1)
             if approach[k] <= approach[k - 1]
             and approach[k] <= approach[k + 1]]
    pinch_interior = float(min(local)) if local else pinch_global
    return {"S6_T": float(T6), "S6_psi": float(psi),
            "S6_stream": solved,
            "energy_imbalance_W": float(imbalance),
            "pinch_global_K": pinch_global,
            "pinch_interior_K": pinch_interior,
            "Q_exchanged_W": float(H_cold.max())}
