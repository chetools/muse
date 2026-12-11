"""Phase 3 simple units on an EOS thermo context.

All quantities in SI units: T in kelvin (K), P in pascal (Pa),
component flows in moles per second (mol/s), enthalpy in joules per
mole (J/mol) on the ideal-gas-at-T_REF datum of enthalpy.py, duty
and work in watts (W). Work is positive INTO the unit for pump and
compressor, positive OUT of the unit for the expander.

A stream is a dict {"flows": [mol/s per component], "T": K, "P": Pa}.

ThermoEOS wraps a CubicEOS plus ideal-gas Cp coefficients and
provides the equilibrium enthalpy and entropy of a stream by
flashing it (flash.py) and weighting the phase enthalpies
(ideal-gas part plus EOS residual) by the phase fractions.
"""

import math

from eos import R
from enthalpy import EOSEnthalpy, h_ideal_gas_mix
from entropy import s_ig_mix, s_residual
from flash import flash_tp
from psflash import isentropic_T

T_REF = 298.15


class ThermoEOS:
    def __init__(self, eos, cp_coeffs, wilson_init=False):
        self.eos = eos
        self.cp = cp_coeffs
        self.wilson_init = wilson_init
        self._enth = EOSEnthalpy(eos)

    def flash(self, stream):
        z = comp(stream)
        T, P = stream["T"], stream["P"]
        # Single-root cubic EOS state: classify by reduced volume
        # v / b_mix (v is the molar volume in m^3/mol, b_mix is the
        # mixture co-volume in m^3/mol); flash_tp applies the
        # vapour/liquid classification from that ratio.
        rv = None
        k_init = None
        roots = self.eos.z_factors(z, T, P)
        # Supercritical air (every component Tc below T) is classified
        # by reduced volume v / b_mix > 3.0; a subcritical or
        # mixed-criticality single-root state (T < max(Tc)) seeds
        # flash_tp with Wilson K-values to avoid the trivial K = 1 root.
        if len(roots) == 1:
            if T > max(self.eos.Tc):
                _, b_mix, _, _ = self.eos._mix_params(z, T)
                rv = (roots[0] * R * T / P) / b_mix
            elif T < max(self.eos.Tc) or self.wilson_init:
                k_init = self.eos.wilson_k(T, P)
        return flash_tp(z, T, P,
                        lambda x, y, T, P: self.eos.k_values(x, y, T, P),
                        reduced_volume=rv, k_init=k_init)

    def h_phase(self, z, T, P, phase):
        return h_ideal_gas_mix(self.cp, z, T, T_REF) \
            + self._enth.h_residual(z, T, P, phase)

    def h_stream(self, stream):
        """Equilibrium molar enthalpy of the stream, J/mol."""
        res = self.flash(stream)
        F = total(stream)
        if res["psi"] <= 0.0:
            return self.h_phase(comp(stream), stream["T"], stream["P"],
                                "liquid")
        if res["psi"] >= 1.0:
            return self.h_phase(comp(stream), stream["T"], stream["P"],
                                "vapour")
        hv = self.h_phase(res["y"], stream["T"], stream["P"], "vapour")
        hl = self.h_phase(res["x"], stream["T"], stream["P"], "liquid")
        return res["psi"] * hv + (1.0 - res["psi"]) * hl

    def _k_fixed_point(self, x, T, P, y_init=None):
        """Equilibrium ratios K_i (dimensionless) at liquid
        composition x (mole fractions, dimensionless), temperature
        T in kelvin (K) and pressure P in pascal (Pa), with the
        vapour composition y (mole fractions, dimensionless)
        iterated to its fixed point y_i proportional to K_i x_i."""
        n = len(x)
        xl = list(x)
        phi_l = self.eos.phi(xl, T, P, "liquid")
        y = list(y_init) if y_init is not None else list(xl)
        K = None
        for _ in range(100):
            phi_v = self.eos.phi(y, T, P, "vapour")
            K = [phi_l[i] / phi_v[i] for i in range(n)]
            yn = [K[i] * xl[i] for i in range(n)]
            s = sum(yn)
            inv_s = 1.0 / s
            yn = [v * inv_s for v in yn]
            if max(abs(yn[i] - y[i]) for i in range(n)) < 1e-13:
                return K
            y = yn
        phi_v = self.eos.phi(y, T, P, "vapour")
        return [phi_l[i] / phi_v[i] for i in range(n)]

    def _saturation_T(self, z, P, kind, T_guess=None):
        """Bubble (kind 'bubble') or dew (kind 'dew') temperature
        in kelvin (K) at pressure P in pascal (Pa). The search
        bracket starts at 60.0 K and its upper end is the
        subcritical pseudocritical bracket
        max(1.05 * sum_i(z_i Tc,i), 0.999 * max_i(Tc,i)) in kelvin
        (K), located by a 24-point coarse scan for the first sign
        change of the summation residual (dimensionless)."""
        lo = 60.0
        hi = max(1.05 * sum(z[i] * self.eos.Tc[i]
                             for i in range(len(z))),
                 0.999 * max(self.eos.Tc))
        n = len(z)
        y_hint = [None]

        def g(T):
            K = self._k_fixed_point(z, T, P, y_init=y_hint[0])
            if all(abs(K[i] - 1.0) < 1e-12 for i in range(n)):
                # Degenerate single-Z-root state: liquid and vapour
                # fugacities coincide, every K_i is 1 and the
                # summation residual is identically 0 there; such a
                # point cannot bracket a saturation temperature.
                return None
            yn = [K[i] * z[i] for i in range(n)]
            s = sum(yn)
            if s > 0.0:
                y_hint[0] = [v / s for v in yn]
            if kind == "bubble":
                return s - 1.0
            return 1.0 - sum(z[i] / K[i] for i in range(n))

        bracket = None
        if T_guess is not None and lo < T_guess < hi:
            ta = max(lo, T_guess - 2.0)
            tb = min(hi, T_guess + 2.0)
            ga = g(ta)
            gb = g(tb)
            if ga is not None and gb is not None and (ga > 0.0) != (gb > 0.0):
                bracket = (ta, tb, ga, gb)

        if bracket is None:
            prev_T, prev_g = lo, g(lo)
            for k in range(1, 25):
                T = lo + (hi - lo) * k / 24.0
                gv = g(T)
                if gv is None:
                    continue
                if prev_g is not None and (gv > 0.0) != (prev_g > 0.0):
                    bracket = (prev_T, T, prev_g, gv)
                    break
                prev_T, prev_g = T, gv
        if bracket is None:
            raise ValueError("no saturation bracket in [60 K, "
                             "pseudocritical upper bound]")
        a, b, ga, gb = bracket
        # Safeguarded secant-bisection (converges in ~7-10 evals vs 100)
        for _ in range(80):
            if b - a < 1e-11:
                return 0.5 * (a + b)
            use_sec = False
            if gb != ga:
                sec = a - ga * (b - a) / (gb - ga)
                margin = 0.05 * (b - a)
                if a + margin < sec < b - margin:
                    mid = sec
                    use_sec = True
            if not use_sec:
                mid = 0.5 * (a + b)
            gm = g(mid)
            if gm is None:
                b = mid
                continue
            if abs(gm) < 1e-13:
                return mid
            if (gm > 0.0) == (ga > 0.0):
                a, ga = mid, gm
            else:
                b, gb = mid, gm
        return 0.5 * (a + b)

    def bubble_T(self, z, P, T_guess=None):
        """Bubble-point temperature in kelvin (K) of composition
        z (mole fractions, dimensionless) at pressure P (Pa)."""
        return self._saturation_T(z, P, "bubble", T_guess=T_guess)

    def dew_T(self, z, P, T_guess=None):
        """Dew-point temperature in kelvin (K) of composition
        z (mole fractions, dimensionless) at pressure P (Pa)."""
        return self._saturation_T(z, P, "dew", T_guess=T_guess)

    def s_phase(self, z, T, P, phase):
        return s_ig_mix(T, P, z, self.cp) + s_residual(
            self.eos, z, T, P, phase)

    def molar_volume(self, z, T, P, phase):
        roots = self.eos.z_factors(z, T, P)
        Z = roots[-1] if phase == "vapour" else roots[0]
        return Z * R * T / P


def total(stream):
    return sum(stream["flows"])


def comp(stream):
    F = total(stream)
    return [f / F for f in stream["flows"]]


def make_stream(flows, T, P):
    return {"flows": list(flows), "T": float(T), "P": float(P)}


def _split_streams(stream, res):
    F = total(stream)
    vap = make_stream([res["psi"] * F * v for v in res["y"]],
                      stream["T"], stream["P"])
    liq = make_stream([(1.0 - res["psi"]) * F * v for v in res["x"]],
                      stream["T"], stream["P"])
    return vap, liq


def _solve_T_for_H(thermo, stream, H_target, T_lo=60.0, T_hi=1500.0):
    """Temperature at the stream's P and composition with molar
    enthalpy H_target (bisection on the monotone H-T relation)."""
    z = comp(stream)
    P = stream["P"]

    def h(T):
        s = make_stream(stream["flows"], T, P)
        return thermo.h_stream(s)

    lo, hi = T_lo, T_hi
    hlo = h(lo)
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        hm = h(mid)
        if abs(hm - H_target) < 1e-7 or hi - lo < 1e-9:
            return mid
        if (hm > H_target) == (hlo > H_target):
            lo, hlo = mid, hm
        else:
            hi = mid
    return 0.5 * (lo + hi)


# --- Units ---------------------------------------------------------

def mixer(thermo, streams, P_out=None):
    """Adiabatic mixer. Outlet pressure is the lowest inlet pressure
    unless P_out (Pa) is given. Returns (outlet_stream, 0.0 duty)."""
    flows = [sum(s["flows"][i] for s in streams)
             for i in range(len(streams[0]["flows"]))]
    F = sum(flows)
    H = sum(total(s) * thermo.h_stream(s) for s in streams) / F
    P = P_out if P_out is not None else min(s["P"] for s in streams)
    out = make_stream(flows, streams[0]["T"], P)
    out["T"] = _solve_T_for_H(thermo, out, H)
    return out


def splitter(stream, fractions):
    """Splits a stream by mole fractions of the total flow; T and P
    are unchanged in every outlet."""
    return [make_stream([f * frac for f in stream["flows"]],
                        stream["T"], stream["P"]) for frac in fractions]


def separator(thermo, stream):
    """Flash drum (ChemCAD FLAS / separator): returns (vapour, liquid)."""
    res = thermo.flash(stream)
    return _split_streams(stream, res)


def heater_cooler(thermo, stream, T_out=None, duty=None):
    """Heater/cooler (ChemCAD HTXR in its simple form). Specify
    exactly one of T_out (K) or duty (W, positive into the stream).
    Returns (outlet_stream, duty_W)."""
    if (T_out is None) == (duty is None):
        raise ValueError("specify exactly one of T_out and duty")
    F = total(stream)
    H_in = thermo.h_stream(stream)
    if T_out is not None:
        out = make_stream(stream["flows"], T_out, stream["P"])
        Q = F * (thermo.h_stream(out) - H_in)
        return out, Q
    H_out = H_in + duty / F
    out = make_stream(stream["flows"], stream["T"], stream["P"])
    out["T"] = _solve_T_for_H(thermo, out, H_out)
    return out, duty


def valve(thermo, stream, P_out):
    """Throttling valve (ChemCAD VALV): isenthalpic expansion to
    P_out (Pa). Returns the outlet stream."""
    H = thermo.h_stream(stream)
    out = make_stream(stream["flows"], stream["T"], P_out)
    out["T"] = _solve_T_for_H(thermo, out, H)
    return out


def pump(thermo, stream, P_out, efficiency=1.0):
    """Liquid pump (ChemCAD PUMP). Shaft work from the liquid molar
    volume at inlet conditions, W_s = F V_liq (P_out - P_in); actual
    work W = W_s / efficiency; the work appears as enthalpy in the
    outlet. Returns (outlet_stream, work_W)."""
    F = total(stream)
    z = comp(stream)
    V = thermo.molar_volume(z, stream["T"], stream["P"], "liquid")
    W_s = F * V * (P_out - stream["P"])
    W = W_s / efficiency
    H_out = thermo.h_stream(stream) + W / F
    out = make_stream(stream["flows"], stream["T"], P_out)
    out["T"] = _solve_T_for_H(thermo, out, H_out)
    return out, W


def compressor(thermo, stream, P_out, efficiency=1.0):
    """Gas compressor (ChemCAD COMP), isentropic-efficiency form.
    The isentropic outlet temperature comes from the pressure-entropy
    solve of psflash.py; actual work W = W_s / efficiency appears as
    enthalpy. Returns (outlet_stream, work_W)."""
    F = total(stream)
    z = comp(stream)
    S_in = thermo.s_phase(z, stream["T"], stream["P"], "vapour")
    T2s = isentropic_T(z, P_out, S_in, thermo.eos, thermo.cp,
                       phase="vapour")
    H_in = thermo.h_phase(z, stream["T"], stream["P"], "vapour")
    H2s = thermo.h_phase(z, T2s, P_out, "vapour")
    W = F * (H2s - H_in) / efficiency
    out = make_stream(stream["flows"], stream["T"], P_out)
    out["T"] = _solve_T_for_H(thermo, out, H_in + W / F)
    return out, W


def expander(thermo, stream, P_out, efficiency=1.0):
    """Gas expander / turbine (ChemCAD EXPN). Work out is
    W = efficiency * W_s where W_s is the isentropic work.
    Returns (outlet_stream, work_W_out)."""
    F = total(stream)
    z = comp(stream)
    S_in = thermo.s_phase(z, stream["T"], stream["P"], "vapour")
    T2s = isentropic_T(z, P_out, S_in, thermo.eos, thermo.cp,
                       phase="vapour")
    H_in = thermo.h_phase(z, stream["T"], stream["P"], "vapour")
    H2s = thermo.h_phase(z, T2s, P_out, "vapour")
    W = efficiency * F * (H_in - H2s)
    out = make_stream(stream["flows"], stream["T"], P_out)
    out["T"] = _solve_T_for_H(thermo, out, H_in - W / F)
    return out, W


def pipe_dp(thermo, stream, length, diameter, roughness=0.0,
            mu=None, K_minor=0.0):
    """Single-phase pipe pressure drop (ChemCAD PIPE, friction part).

    Darcy-Weisbach: dP = (f L/D + K_minor) rho v^2 / 2, with the
    Haaland friction factor (laminar f = 64/Re below Re = 2300).
    Liquid: constant density at inlet conditions. Gas: isothermal
    ideal-density integration, P_out from
    P_in^2 - P_out^2 = (f L/D + K) G^2 R T / M_mean ... evaluated with
    the EOS molar volume at inlet conditions (mass flux G in
    kg/(m^2 s) requires component molar masses, supplied by the
    caller through mu only for viscosity; molar masses are a stream
    property the caller adds as stream['MW'], kg/mol per component).
    Returns (outlet_stream, dP_Pa). Scope: friction and minor losses
    only; no elevation or fitting-by-fitting detail.
    """
    F = total(stream)
    z = comp(stream)
    if mu is None:
        raise ValueError("viscosity mu (Pa s) is required")
    phase = "liquid" if stream.get("phase") == "liquid" else "vapour"
    V = thermo.molar_volume(z, stream["T"], stream["P"], phase)
    MW = stream.get("MW")
    if MW is None:
        raise ValueError("stream['MW'] (kg/mol per component) required")
    MWm = sum(z[i] * MW[i] for i in range(len(z)))
    rho_molar = 1.0 / V
    rho = rho_molar * MWm
    area = math.pi * diameter ** 2 / 4.0
    v = (F / rho_molar) / area
    Re = rho * v * diameter / mu
    if Re < 2300.0:
        f = 64.0 / Re if Re > 0 else 0.0
    else:
        f = (-1.8 * math.log10((roughness / diameter / 3.7) ** 1.11
                               + 6.9 / Re)) ** -2
    dP = (f * length / diameter + K_minor) * rho * v * v / 2.0
    out = make_stream(stream["flows"], stream["T"], stream["P"] - dP)
    return out, dP
