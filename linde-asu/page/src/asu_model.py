"""Linde air separation unit (ASU): ChemCAD-matched Peng-Robinson EOS,
cryogenic MESH distillation, four-stream LNGH, power and cost model.

Self-contained pure-Python + NumPy calculation engine used at build time
(CPython), in the browser (Pyodide), and in the MoLab notebook.
Thermodynamic properties use the Peng-Robinson (PR) cubic equation of state
with published N2/O2/Ar critical constants, binary interaction parameters
k_ij, and 60-600 K ideal-gas Cp polynomials matched to Linde_ASU.ccsim
(flowsheet-linde-asu-stored.json).

Components are indexed 0, 1, 2 for nitrogen (N2), oxygen (O2) and
argon (Ar). Molar masses (kg/kmol): N2 28.013, O2 31.999, Ar 39.948.
"""
import math
import time
import numpy as np

# Molar mass of each component (kg/kmol), order N2, O2, Ar.
MOLAR_MASS = np.array([28.013, 31.999, 39.948])
# Mole fractions of dry, carbon-dioxide-free air, order N2, O2, Ar.
AIR_X = np.array([0.7809, 0.2095, 0.0093])
AIR_X = AIR_X / AIR_X.sum()
# ChemCAD Linde_ASU.ccsim dry air feed composition (N2, O2, Ar).
CHEMCAD_AIR_X = np.array([0.7812, 0.2095, 0.0093])
# Mole fractions of the liquid nitrogen product (order N2, O2, Ar).
LIN_X = np.array([0.97, 0.02, 0.01])

# Universal gas constants: SI J/(mol K) for EOS, kJ/(kmol K) for balance API.
R_SI = 8.314462618
R_GAS = 8.314
T_REF = 298.15
P_REF = 101325.0

# Peng-Robinson EOS parameters for N2, O2, Ar (ChemCAD-matched).
TC_K = [126.20, 154.58, 150.86]
PC_PA = [33.98e5, 50.43e5, 48.98e5]
OMEGA = [0.0377, 0.0222, -0.0022]
KIJ = [
    [0.0, -0.0119, -0.0026],
    [-0.0119, 0.0, 0.0104],
    [-0.0026, 0.0104, 0.0],
]
# Ideal-gas Cp polynomials Cp(T) = c0 + c1*T + c2*T^2 + c3*T^3 in J/(mol K).
CP_COEFFS = [
    [29.073819, 7.581661e-4, -5.498111e-6, 1.1880e-8],
    [29.416942, -5.457868e-3, 2.049671e-5, -6.4590e-9],
    [20.786156, 0.0, 0.0, 0.0],
]

DEFAULTS = dict(
    feed_kmol_h=1000.0,         # feed air molar flow rate (kmol/h)
    o2_recovery=0.943,          # fraction of feed O2 leaving in the oxygen product
    n2_recovery=0.573,          # fraction of feed N2 leaving in the gaseous nitrogen product
    ar_recovery=0.90,           # fraction of feed Ar leaving in the crude argon product
    gox_purity=99.0,            # O2 content of the oxygen product (mol %)
    gan_purity=99.5,            # N2 content of the nitrogen product (mol %)
    crude_purity=90.0,          # Ar content of the crude argon product (mol %)
    o2_liquid_fraction=0.25,    # fraction of the oxygen product taken as liquid oxygen
    lin_fraction_feed=0.05,     # liquid nitrogen product flow rate as a fraction of feed
    mac_pressure_kpa=600.0,     # main air compressor discharge pressure (kPa)
    suction_pressure_kpa=101.0, # compressor suction pressure (kPa)
    suction_temp_k=293.0,       # compressor suction temperature (K)
    iso_efficiency=0.80,        # isothermal efficiency of the intercooled compressor
    aux_fraction=0.10,          # auxiliary power as a fraction of compressor power
    expander_credit=0.05,       # expansion turbine work credit as a fraction of MAC power
    elec_price_usd_kwh=0.07,    # electricity price (USD/kWh)
    hours_per_year=8000.0,      # operating hours per year (h/yr)
    ref_capacity_tpd=2470.0,    # reference plant oxygen capacity (t/d)
    ref_cost_usd=118.0e6,       # reference plant capital cost (USD, 2018 basis)
    lp_pressure_kpa=130.0,      # low-pressure column pressure (kPa)
    cost_exponent=0.70,         # capacity exponent of the cost scaling relation
    other_opex_fraction=0.04,   # non-electricity operating cost as fraction of capex/yr
    discount_rate=0.08,         # annual discount rate for capital annualisation
    plant_life_years=25.0,      # plant life for capital annualisation (yr)
)

# Nominal ChemCAD Linde_ASU.ccsim boundary specifications (SI units).
CHEMCAD_SPEC = dict(
    T1_K=298.1499888888889,
    P1_Pa=101325.34887199999,
    P2_Pa=600001.0387753289,
    T3_K=298.1499888888889,
    P3_Pa=595001.0299464989,
    P6_Pa=590001.028012426,
    T16_K=153.15000555555557,
    P16_Pa=590001.028012426,
    P_t101_Pa=570001.013381377,
    P_t102_Pa=130000.22954957999,
    T14_K=293.1499888888889,
    P14_Pa=125000.22761550698,
    P15_Pa=125000.22761550698,
    c101_eta_s=0.75,
    x101_eta_s=0.80,
    div101_main_frac=0.88,
    t101_trays=20,
    t102_trays=35,
    # Nominal product splits (molar fractions of total feed flow)
    t101_D_frac=103.82683416772643 / 277.7777789308126,
    t102_Vtop_frac=233.27584310191763 / 277.7777789308126,
)


# ---------------------------------------------------------------------------
# Peng-Robinson Cubic EOS, Enthalpy, Entropy, Flash and Simple Units
# ---------------------------------------------------------------------------

def _cubic_roots(a2, a1, a0):
    """Real roots of z^3 + a2*z^2 + a1*z + a0 = 0."""
    p = a1 - a2 * a2 / 3.0
    q = 2.0 * a2 * a2 * a2 / 27.0 - a2 * a1 / 3.0 + a0
    disc = 0.25 * q * q + (p / 3.0) ** 3
    shift = a2 / 3.0
    if disc > 0.0:
        s = math.sqrt(disc)
        u = -0.5 * q + s
        v = -0.5 * q - s
        root = (
            (abs(u) ** (1.0 / 3.0)) * (1.0 if u >= 0.0 else -1.0)
            + (abs(v) ** (1.0 / 3.0)) * (1.0 if v >= 0.0 else -1.0)
        )
        return [root - shift]
    if p >= 0.0:
        return [-shift]
    m = 2.0 * math.sqrt(-p / 3.0)
    cos_arg = -0.5 * q / math.sqrt(-(p * p * p) / 27.0)
    if cos_arg > 1.0:
        cos_arg = 1.0
    elif cos_arg < -1.0:
        cos_arg = -1.0
    theta = math.acos(cos_arg)
    t3 = theta / 3.0
    tp3 = 2.0 * math.pi / 3.0
    r0 = m * math.cos(t3) - shift
    r1 = m * math.cos(t3 + tp3) - shift
    r2 = m * math.cos(t3 + 2.0 * tp3) - shift
    if r0 > r1:
        r0, r1 = r1, r0
    if r1 > r2:
        r1, r2 = r2, r1
    if r0 > r1:
        r0, r1 = r1, r0
    return [r0, r1, r2]


class CubicEOS:
    """Peng-Robinson cubic equation of state for mixtures."""

    def __init__(self, Tc=TC_K, Pc=PC_PA, omega=OMEGA, kij=KIJ):
        self.n = len(Tc)
        self.Tc = list(Tc)
        self.Pc = list(Pc)
        self.omega = list(omega)
        self.kij = [list(row) for row in kij]
        self._omega_a = 0.45724
        self._omega_b = 0.07780
        self._sigma = 1.0 + math.sqrt(2.0)
        self._eps = 1.0 - math.sqrt(2.0)
        self._inv_sm = 1.0 / (self._sigma - self._eps)
        self._kappa = []
        self._a0 = []
        self._b = []
        self._inv_sTc = []
        for i in range(self.n):
            w = self.omega[i]
            k = 0.37464 + 1.54226 * w - 0.26992 * w * w
            self._kappa.append(k)
            self._a0.append(self._omega_a * (R_SI * self.Tc[i]) ** 2 / self.Pc[i])
            self._b.append(self._omega_b * R_SI * self.Tc[i] / self.Pc[i])
            self._inv_sTc.append(1.0 / math.sqrt(self.Tc[i]))
        self._omk = [[1.0 - self.kij[i][j] for j in range(self.n)] for i in range(self.n)]

    def _mix_core(self, z, T):
        n = self.n
        sT = math.sqrt(T)
        a_i = [0.0] * n
        sa = [0.0] * n
        for i in range(n):
            v = 1.0 + self._kappa[i] * (1.0 - sT * self._inv_sTc[i])
            ai = self._a0[i] * v * v
            a_i[i] = ai
            sa[i] = math.sqrt(ai)
        b_i = self._b
        omk = self._omk
        z_sa = [z[i] * sa[i] for i in range(n)]
        sum_terms = [0.0] * n
        a_mix = 0.0
        b_mix = 0.0
        for i in range(n):
            row = omk[i]
            s_i = 0.0
            for j in range(n):
                s_i += z_sa[j] * row[j]
            st = sa[i] * s_i
            sum_terms[i] = st
            a_mix += z[i] * st
            b_mix += z[i] * b_i[i]
        return a_mix, b_mix, a_i, b_i, sum_terms

    def _da_dT(self, z, T):
        n = self.n
        sT = math.sqrt(T)
        a_i = [0.0] * n
        da_i = [0.0] * n
        for i in range(n):
            k = self._kappa[i]
            sa = 1.0 + k * (1.0 - sT * self._inv_sTc[i])
            a_i[i] = self._a0[i] * sa * sa
            da_i[i] = self._a0[i] * (-k * sa * self._inv_sTc[i] / sT)
        da = 0.0
        for i in range(n):
            if a_i[i] <= 0.0:
                continue
            for j in range(n):
                if a_i[j] <= 0.0:
                    continue
                daij = (
                    0.5 * math.sqrt(a_i[j] / a_i[i]) * da_i[i]
                    + 0.5 * math.sqrt(a_i[i] / a_i[j]) * da_i[j]
                )
                da += z[i] * z[j] * daij * self._omk[i][j]
        return da

    def _z_roots(self, a, b, T, P):
        RT = R_SI * T
        A = a * P / (RT * RT)
        B = b * P / RT
        roots = _cubic_roots(
            -(1.0 - B),
            A - 2.0 * B - 3.0 * B * B,
            -(A * B - B * B - B * B * B),
        )
        cut = B + 1e-12
        return [r for r in roots if r > cut], A, B

    def z_factors(self, z, T, P):
        a, b, _, _, _ = self._mix_core(z, T)
        roots, _, _ = self._z_roots(a, b, T, P)
        return roots

    def ln_phi(self, z, T, P, phase="vapour"):
        a, b, _, b_i, sum_terms = self._mix_core(z, T)
        roots, A, B = self._z_roots(a, b, T, P)
        if not roots:
            raise ValueError("no physical Z root")
        Z = roots[-1] if phase == "vapour" else roots[0]
        zm1 = Z - 1.0
        log_zmb = math.log(Z - B)
        coef = (A / B) * self._inv_sm * math.log(
            (Z + self._sigma * B) / (Z + self._eps * B)
        )
        inv_b = 1.0 / b
        two_inv_a = 2.0 / a
        return [
            (b_i[i] * inv_b) * zm1 - log_zmb - coef * (two_inv_a * sum_terms[i] - b_i[i] * inv_b)
            for i in range(self.n)
        ]

    def phi(self, z, T, P, phase="vapour"):
        return [math.exp(v) for v in self.ln_phi(z, T, P, phase)]

    def k_values(self, x, y, T, P):
        phi_l = self.phi(x, T, P, "liquid")
        phi_v = self.phi(y, T, P, "vapour")
        return [phi_l[i] / phi_v[i] for i in range(self.n)]

    def h_residual(self, z, T, P, phase="vapour"):
        a, b, _, _, _ = self._mix_core(z, T)
        roots, _, _ = self._z_roots(a, b, T, P)
        if not roots:
            raise ValueError("no physical Z root")
        Z = roots[-1] if phase == "vapour" else roots[0]
        V = Z * R_SI * T / P
        da = self._da_dT(z, T)
        return (
            R_SI * T * (Z - 1.0)
            + (T * da - a) * self._inv_sm / b
            * math.log((V + self._sigma * b) / (V + self._eps * b))
        )

    def s_residual(self, z, T, P, phase="vapour"):
        a, b, _, _, _ = self._mix_core(z, T)
        roots, _, B = self._z_roots(a, b, T, P)
        if not roots:
            raise ValueError("no physical Z root")
        Z = roots[-1] if phase == "vapour" else roots[0]
        da = self._da_dT(z, T)
        return (
            R_SI * math.log(Z - B)
            + da * self._inv_sm / b
            * math.log((Z + self._sigma * B) / (Z + self._eps * B))
        )


def _h_ig_mix(cp_list, z, T):
    tot = 0.0
    for i, zi in enumerate(z):
        if zi == 0.0:
            continue
        c0, c1, c2, c3 = cp_list[i]
        h_t = c0 * T + 0.5 * c1 * T * T + (c2 / 3.0) * T ** 3 + 0.25 * c3 * T ** 4
        h_0 = c0 * T_REF + 0.5 * c1 * T_REF * T_REF + (c2 / 3.0) * T_REF ** 3 + 0.25 * c3 * T_REF ** 4
        tot += zi * (h_t - h_0)
    return tot


def _s_ig_mix(cp_list, z, T, P):
    tot = 0.0
    for i, zi in enumerate(z):
        if zi <= 0.0:
            continue
        c0, c1, c2, c3 = cp_list[i]
        integ = (
            c0 * math.log(T / T_REF)
            + c1 * (T - T_REF)
            + 0.5 * c2 * (T * T - T_REF * T_REF)
            + (c3 / 3.0) * (T ** 3 - T_REF ** 3)
        )
        tot += zi * (integ - R_SI * math.log(P * zi / P_REF))
    return tot


def _rachford_rice(z, K, tol=1e-13):
    def f(psi):
        return sum(zi * (Ki - 1.0) / (1.0 + psi * (Ki - 1.0)) for zi, Ki in zip(z, K))

    def df(psi):
        return -sum(zi * (Ki - 1.0) ** 2 / (1.0 + psi * (Ki - 1.0)) ** 2 for zi, Ki in zip(z, K))

    if max(abs(Ki - 1.0) for Ki in K) < 1e-12:
        return 0.0
    if f(0.0) < 0.0:
        return 0.0
    if f(1.0 - 1e-12) > 0.0:
        return 1.0
    lo, hi, psi = 0.0, 1.0, 0.5
    for _ in range(200):
        fv = f(psi)
        if fv > 0.0:
            lo = psi
        else:
            hi = psi
        slope = df(psi)
        psi_new = psi - fv / slope if slope != 0.0 else 0.5 * (lo + hi)
        if not (lo < psi_new < hi):
            psi_new = 0.5 * (lo + hi)
        if abs(psi_new - psi) < tol:
            return psi_new
        psi = psi_new
    return psi


class ThermoEOS:
    """PR EOS thermodynamic context: flash, enthalpy, entropy, saturation."""

    def __init__(self, eos=None, cp_coeffs=None):
        self.eos = eos if eos is not None else CubicEOS()
        self.cp = cp_coeffs if cp_coeffs is not None else CP_COEFFS

    def flash(self, stream):
        F = sum(stream["flows"])
        z = [f / F for f in stream["flows"]]
        T, P = stream["T"], stream["P"]
        n = len(z)
        roots = self.eos.z_factors(z, T, P)
        rv = None
        if len(roots) == 1 and T > max(self.eos.Tc):
            _, b_mix, _, _, _ = self.eos._mix_core(z, T)
            rv = (roots[0] * R_SI * T / P) / b_mix
        K = self.eos.k_values(z, z, T, P)
        if rv is not None:
            if rv > 3.0:
                x = [z[i] / K[i] for i in range(n)]
                sx = sum(x)
                return {"psi": 1.0, "x": [v / sx for v in x], "y": list(z), "K": K}
            y = [K[i] * z[i] for i in range(n)]
            sy = sum(y)
            return {"psi": 0.0, "x": list(z), "y": [v / sy for v in y], "K": K}
        x, y, psi = list(z), list(z), 0.0
        for _ in range(500):
            psi = _rachford_rice(z, K)
            if psi <= 0.0:
                x = list(z)
                y = [K[i] * x[i] for i in range(n)]
                sy = sum(y)
                y = [v / sy for v in y]
            elif psi >= 1.0:
                y = list(z)
                x = [y[i] / K[i] for i in range(n)]
                sx = sum(x)
                x = [v / sx for v in x]
            else:
                x = [z[i] / (1.0 + psi * (K[i] - 1.0)) for i in range(n)]
                y = [K[i] * x[i] for i in range(n)]
            K_new = self.eos.k_values(x, y, T, P)
            err = max(abs(math.log(K_new[i] / K[i])) for i in range(n))
            K = K_new
            if err < 1e-11:
                break
        return {"psi": psi, "x": x, "y": y, "K": K}

    def h_phase(self, z, T, P, phase):
        return _h_ig_mix(self.cp, z, T) + self.eos.h_residual(z, T, P, phase)

    def h_stream(self, stream):
        res = self.flash(stream)
        F = sum(stream["flows"])
        z = [f / F for f in stream["flows"]]
        T, P = stream["T"], stream["P"]
        if res["psi"] <= 0.0:
            return self.h_phase(z, T, P, "liquid")
        if res["psi"] >= 1.0:
            return self.h_phase(z, T, P, "vapour")
        hv = self.h_phase(res["y"], T, P, "vapour")
        hl = self.h_phase(res["x"], T, P, "liquid")
        return res["psi"] * hv + (1.0 - res["psi"]) * hl

    def s_phase(self, z, T, P, phase):
        return _s_ig_mix(self.cp, z, T, P) + self.eos.s_residual(z, T, P, phase)

    def _k_fixed_point(self, x, T, P, y_init=None):
        n = len(x)
        xl = list(x)
        phi_l = self.eos.phi(xl, T, P, "liquid")
        y = list(y_init) if y_init is not None else list(xl)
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
        lo = 60.0
        hi = max(
            1.05 * sum(z[i] * self.eos.Tc[i] for i in range(len(z))),
            0.999 * max(self.eos.Tc),
        )
        n = len(z)
        y_hint = [None]

        def g(T):
            K = self._k_fixed_point(z, T, P, y_init=y_hint[0])
            if all(abs(K[i] - 1.0) < 1e-12 for i in range(n)):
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
            ta, tb = max(lo, T_guess - 2.0), min(hi, T_guess + 2.0)
            ga, gb = g(ta), g(tb)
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
            raise ValueError("no saturation bracket in [60 K, pseudocritical upper bound]")
        a, b, ga, gb = bracket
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
        return self._saturation_T(z, P, "bubble", T_guess=T_guess)

    def dew_T(self, z, P, T_guess=None):
        return self._saturation_T(z, P, "dew", T_guess=T_guess)


THERMO_PR = ThermoEOS()


def make_stream(flows, T, P):
    return {"flows": [float(f) for f in flows], "T": float(T), "P": float(P)}


def _solve_T_for_H(thermo, stream, H_target, T_lo=60.0, T_hi=1500.0):
    P = stream["P"]
    flows = stream["flows"]

    def h(T):
        return thermo.h_stream(make_stream(flows, T, P))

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


def _isentropic_T(thermo, z, P2, S_target, phase="vapour", T_lo=50.0, T_hi=2000.0):
    lo, hi = T_lo, T_hi
    flo = thermo.s_phase(z, lo, P2, phase) - S_target
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        fm = thermo.s_phase(z, mid, P2, phase) - S_target
        if abs(fm) < 1e-7 or hi - lo < 1e-10:
            return mid
        if (fm > 0.0) == (flo > 0.0):
            lo, flo = mid, fm
        else:
            hi = mid
    return 0.5 * (lo + hi)


def _pr_compressor(thermo, stream, P_out, efficiency=0.75):
    F = sum(stream["flows"])
    z = [f / F for f in stream["flows"]]
    S_in = thermo.s_phase(z, stream["T"], stream["P"], "vapour")
    T2s = _isentropic_T(thermo, z, P_out, S_in, phase="vapour")
    H_in = thermo.h_phase(z, stream["T"], stream["P"], "vapour")
    H2s = thermo.h_phase(z, T2s, P_out, "vapour")
    W = F * (H2s - H_in) / efficiency
    out = make_stream(stream["flows"], stream["T"], P_out)
    out["T"] = _solve_T_for_H(thermo, out, H_in + W / F)
    return out, W


def _pr_expander(thermo, stream, P_out, efficiency=0.80):
    F = sum(stream["flows"])
    z = [f / F for f in stream["flows"]]
    S_in = thermo.s_phase(z, stream["T"], stream["P"], "vapour")
    T2s = _isentropic_T(thermo, z, P_out, S_in, phase="vapour")
    H_in = thermo.h_phase(z, stream["T"], stream["P"], "vapour")
    H2s = thermo.h_phase(z, T2s, P_out, "vapour")
    W = efficiency * F * (H_in - H2s)
    out = make_stream(stream["flows"], stream["T"], P_out)
    out["T"] = _solve_T_for_H(thermo, out, H_in - W / F)
    return out, W


def _pr_heater_cooler(thermo, stream, T_out, P_out=None):
    F = sum(stream["flows"])
    P_use = stream["P"] if P_out is None else float(P_out)
    out = make_stream(stream["flows"], T_out, P_use)
    Q = F * (thermo.h_stream(out) - thermo.h_stream(stream))
    return out, Q


def _pr_valve(thermo, stream, P_out):
    H = thermo.h_stream(stream)
    out = make_stream(stream["flows"], stream["T"], P_out)
    out["T"] = _solve_T_for_H(thermo, out, H)
    return out


# ---------------------------------------------------------------------------
# Pure-NumPy Cryogenic MESH Column Solver (T-101 & T-102)
# ---------------------------------------------------------------------------

def _mesh_cryo(
    thermo,
    n_trays,
    feeds,
    P_top,
    P_bottom,
    has_reboiler,
    has_condenser,
    D=0.0,
    V_top_spec=None,
    x_bottom_guess=None,
    x_top_guess=None,
    v0_warm=None,
    max_wall_secs=60.0,
):
    """Cryogenic MESH distillation solver using pure-NumPy damped Newton
    with a Levenberg-Marquardt fallback (zero SciPy dependency)."""
    H_SCALE = 6000.0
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
            feed_map[st] = (
                pf + F,
                [(pf * pz[i] + F * z[i]) / (pf + F) for i in range(len(z))],
                (pf * ph + F * h) / (pf + F),
                (pf * pp + F * psi) / (pf + F),
            )
        else:
            feed_map[st] = (F, z, h, psi)
    F_tot = sum(v[0] for v in feed_map.values())
    nc = len(feed_map[next(iter(feed_map))][1])
    P = np.array([P_bottom + (P_top - P_bottom) * (j / N if N else 0.0) for j in range(nst)])
    extra_kind = "LR" if (has_condenser and not has_reboiler) else "Qr"
    D = float(D)
    V_top_fixed = float(V_top_spec) if not has_condenser else None
    top_out = D if has_condenser else V_top_fixed
    B_est = max(F_tot - top_out, 0.02 * F_tot)
    if x_bottom_guess is None:
        x_bottom_guess = feed_map[min(feed_map)][1]
    if x_top_guess is None:
        x_top_guess = feed_map[max(feed_map)][1]
    V_top_guess = (D + 1.5 * D) if extra_kind == "LR" else V_top_fixed
    extra0 = 1.5 * D if extra_kind == "LR" else 5.0e5

    # Section-wise CMO + Lewis start-up march
    F_s = {j: v[0] for j, v in feed_map.items()}
    Fvap = {j: v[0] * v[3] for j, v in feed_map.items()}
    V0g = np.clip(
        np.array([V_top_guess - sum(fv for s, fv in Fvap.items() if s > j) for j in range(nst)]),
        1.0,
        None,
    )
    L0g = np.zeros(nst)
    L0g[0] = B_est
    for j in range(nst - 1):
        L0g[j + 1] = L0g[j] + V0g[j] - (V0g[j - 1] if j > 0 else 0.0) - F_s.get(j, 0.0)
    L0g = np.clip(L0g, 1.0, None)

    x0g = np.zeros((nst, nc))
    T0g = np.zeros(nst)
    x0g[0] = np.clip(np.asarray(x_bottom_guess, dtype=float), 1e-12, None)
    x0g[0] /= x0g[0].sum()
    y_prev = None
    for j in range(nst):
        T0g[j] = thermo.bubble_T(list(x0g[j]), float(P[j]))
        K = np.array(thermo._k_fixed_point(list(x0g[j]), float(T0g[j]), float(P[j])))
        yj = K * x0g[j]
        yj /= yj.sum()
        if j < nst - 1:
            rhs = L0g[j] * x0g[j] + V0g[j] * yj
            if y_prev is not None:
                rhs = rhs - V0g[j - 1] * y_prev
            if j in feed_map:
                fl, zc, _, _ = feed_map[j]
                rhs = rhs - fl * np.asarray(zc)
            xn = np.clip(rhs / L0g[j + 1], 1e-12, None)
            x0g[j + 1] = xn / xn.sum()
        y_prev = yj

    nx = nst * nc
    nL = nst
    nV = N
    E_scale = max(F_tot * H_SCALE, 1.0)
    blk = nc + 3

    def unpack(v):
        x = v[:nx].reshape(nst, nc)
        T = v[nx:nx + nst]
        L = v[nx + nst:nx + nst + nL]
        extra = v[-1]
        if extra_kind == "LR":
            LR, Vtop, Qr = extra, D + extra, 0.0
        else:
            LR, Vtop, Qr = 0.0, V_top_fixed, extra
        V = np.concatenate([v[nx + nst + nL:nx + nst + nL + nV], [Vtop]])
        return x, T, L, V, LR, Qr

    y_cache = [None] * nst
    T_cond_cache = [None]

    def profiles(x, T):
        K = np.empty((nst, nc))
        y = np.empty((nst, nc))
        hL = np.empty(nst)
        hV = np.empty(nst)
        for j in range(nst):
            xj = list(x[j])
            Tj = float(T[j])
            Pj = float(P[j])
            Kj = thermo._k_fixed_point(xj, Tj, Pj, y_init=y_cache[j])
            K[j] = Kj
            yj = K[j] * x[j]
            y[j] = yj
            ys = float(yj.sum())
            yjn = (yj / ys).tolist() if ys > 0.0 else xj
            y_cache[j] = yjn
            hL[j] = thermo.h_phase(xj, Tj, Pj, "liquid")
            hV[j] = thermo.h_phase(yjn, Tj, Pj, "vapour")
        return K, y, hL, hV

    def stage_res(j, x, L, V, LR, Qr, y, hL, hV, h_reflux):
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
        enth = inflow_h - out_h + (Qr if (j == 0 and has_reboiler) else 0.0)
        return (inflow - out), enth

    t0 = time.perf_counter()

    def residuals(v):
        if time.perf_counter() - t0 > max_wall_secs:
            raise RuntimeError("mesh_cryo wall-clock cap exceeded")
        x, T, L, V, LR, Qr = unpack(v)
        K, y, hL, hV = profiles(x, T)
        if has_condenser:
            yc = list(y[N] / y[N].sum())
            Tc = thermo.bubble_T(yc, float(P[N]), T_guess=T_cond_cache[0])
            T_cond_cache[0] = Tc
            h_reflux = thermo.h_phase(yc, Tc, float(P[N]), "liquid")
        else:
            h_reflux = 0.0
        out = np.empty(nst * blk)
        for j in range(nst):
            mat, enth = stage_res(j, x, L, V, LR, Qr, y, hL, hV, h_reflux)
            r0 = j * blk
            out[r0:r0 + nc] = mat / F_tot
            out[r0 + nc] = x[j].sum() - 1.0
            out[r0 + nc + 1] = y[j].sum() - 1.0
            out[r0 + nc + 2] = enth / E_scale
        return out

    def jac(v):
        x, T, L, V, LR, Qr = unpack(v)
        K, y, hL, hV = profiles(x, T)
        J = np.zeros((nst * blk, len(v)))
        for j in range(nst):
            r0 = j * blk
            cL = nx + nst + j
            J[r0:r0 + nc, cL] = -x[j] / F_tot
            J[r0 + nc + 2, cL] = -hL[j] / E_scale
            if j < N:
                cL1 = nx + nst + j + 1
                J[r0:r0 + nc, cL1] = x[j + 1] / F_tot
                J[r0 + nc + 2, cL1] = hL[j + 1] / E_scale
                cV = nx + nst + nL + j
                J[r0:r0 + nc, cV] = -y[j] / F_tot
                J[r0 + nc + 2, cV] = -hV[j] / E_scale
            if j > 0:
                cV1 = nx + nst + nL + j - 1
                J[r0:r0 + nc, cV1] = y[j - 1] / F_tot
                J[r0 + nc + 2, cV1] = hV[j - 1] / E_scale
            if j == 0 and has_reboiler and extra_kind == "Qr":
                J[r0 + nc + 2, -1] = 1.0 / E_scale
        if has_condenser:
            yc = list(y[N] / y[N].sum())
            Tc0 = thermo.bubble_T(yc, float(P[N]), T_guess=T_cond_cache[0])
            T_cond_cache[0] = Tc0
            h_reflux0 = thermo.h_phase(yc, Tc0, float(P[N]), "liquid")
            if extra_kind == "LR":
                J[N * blk + nc + 2, -1] = (h_reflux0 - hV[N]) / E_scale
        else:
            Tc0, h_reflux0 = None, 0.0

        def local_r(jj, xx, yy, hLL, hVV, h_ref):
            mat, enth = stage_res(jj, xx, L, V, LR, Qr, yy, hLL, hVV, h_ref)
            res = np.empty(blk)
            res[:nc] = mat / F_tot
            res[nc] = xx[jj].sum() - 1.0
            res[nc + 1] = yy[jj].sum() - 1.0
            res[nc + 2] = enth / E_scale
            return res

        base = [local_r(jj, x, y, hL, hV, h_reflux0) for jj in range(nst)]
        x2, y2, hL2, hV2 = x.copy(), y.copy(), hL.copy(), hV.copy()
        for j in range(nst):
            affected = [jj for jj in (j - 1, j, j + 1) if 0 <= jj < nst]
            xj0, Tj0, yj0 = x[j].copy(), float(T[j]), y[j].copy()
            hLj0, hVj0, Pj = float(hL[j]), float(hV[j]), float(P[j])
            yj_norm = (yj0 / float(yj0.sum())).tolist()
            for i in range(nc + 1):
                if i < nc:
                    idx, hstep = j * nc + i, 1e-7
                    xp = xj0.copy()
                    xp[i] += hstep
                    Tp = Tj0
                else:
                    idx, hstep = nx + j, 1e-6
                    xp = xj0.copy()
                    Tp = Tj0 + hstep
                xpl = xp.tolist()
                Kp = np.array(thermo._k_fixed_point(xpl, Tp, Pj, y_init=yj_norm))
                yp = Kp * xp
                ypn = (yp / float(yp.sum())).tolist()
                x2[j], y2[j] = xp, yp
                hL2[j] = thermo.h_phase(xpl, Tp, Pj, "liquid")
                hV2[j] = thermo.h_phase(ypn, Tp, Pj, "vapour")
                if has_condenser and j == N:
                    Tcn = thermo.bubble_T(ypn, float(P[N]), T_guess=Tc0)
                    h_ref = thermo.h_phase(ypn, Tcn, float(P[N]), "liquid")
                else:
                    h_ref = h_reflux0
                inv_h = 1.0 / hstep
                for jj in affected:
                    r0 = jj * blk
                    J[r0:r0 + blk, idx] = (local_r(jj, x2, y2, hL2, hV2, h_ref) - base[jj]) * inv_h
            x2[j], y2[j], hL2[j], hV2[j] = xj0, yj0, hLj0, hVj0
        return J

    flow_hi = 10.0 * F_tot + 100.0
    extra_hi = 1e8 if extra_kind == "Qr" else flow_hi
    extra_lo = -1e8 if extra_kind == "Qr" else 0.0
    lo = np.concatenate([np.zeros(nx), np.full(nst, 60.0), np.zeros(nL), np.zeros(nV), [extra_lo]])
    hi = np.concatenate([np.ones(nx), np.full(nst, 300.0), np.full(nL, flow_hi), np.full(nV, flow_hi), [extra_hi]])
    v0 = np.concatenate([x0g.ravel(), T0g, np.clip(L0g, 0.01, None), np.clip(V0g[:N], 0.01, None), [extra0]])
    v0 = np.minimum(np.maximum(v0, lo + 1e-9), hi - 1e-9)
    if v0_warm is not None:
        vw = np.asarray(v0_warm, dtype=float)
        if vw.shape == v0.shape:
            v0 = np.minimum(np.maximum(vw, lo + 1e-9), hi - 1e-9)

    v_cur = np.array(v0, dtype=float)
    r_cur = residuals(v_cur)
    norm_c = float(np.linalg.norm(r_cur))
    max_c = float(np.max(np.abs(r_cur)))
    nfev = 1
    lam = 1e-6

    # Damped Newton with Levenberg-Marquardt fallback (pure NumPy)
    for _ in range(30):
        if max_c < 1e-12:
            break
        J = jac(v_cur)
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
                nfev += 1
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
            # Levenberg-Marquardt step
            JTJ = J.T @ J
            g = J.T @ r_cur
            diag = np.maximum(np.diag(JTJ), 1e-8)
            for _ in range(6):
                try:
                    dv_lm = np.linalg.solve(JTJ + lam * np.diag(diag), -g)
                except np.linalg.LinAlgError:
                    lam *= 10.0
                    continue
                vn = np.clip(v_cur + dv_lm, lo, hi)
                try:
                    rn = residuals(vn)
                    nfev += 1
                except ValueError:
                    lam *= 10.0
                    continue
                nn = float(np.linalg.norm(rn))
                if nn < norm_c:
                    v_cur, r_cur, norm_c, max_c = vn, rn, nn, float(np.max(np.abs(rn)))
                    lam = max(lam * 0.3, 1e-10)
                    accepted = True
                    break
                lam *= 10.0
            if not accepted:
                break

    x, T, L, V, LR, Qr = unpack(v_cur)
    x = np.clip(x, 0.0, None)
    x = x / x.sum(axis=1, keepdims=True)
    K, y, hL, hV = profiles(x, T)
    y = y / y.sum(axis=1, keepdims=True)
    if has_condenser:
        yc = list(y[N])
        T_cond = thermo.bubble_T(yc, float(P[N]))
        h_reflux = thermo.h_phase(yc, T_cond, float(P[N]), "liquid")
        Qc = float(V[N] * hV[N] - (LR + D) * h_reflux)
    else:
        T_cond, h_reflux, Qc = None, 0.0, 0.0
    stage_mat = np.zeros(nst)
    stage_enth = np.zeros(nst)
    for j in range(nst):
        mat, enth = stage_res(j, x, L, V, LR, Qr, y, hL, hV, h_reflux)
        stage_mat[j] = float(np.max(np.abs(mat)))
        stage_enth[j] = float(enth)
    return dict(
        x=x, y=y, T=T, P=P, L=L, V=V,
        B=float(L[0]), D=D if has_condenser else 0.0,
        V_top=float(V[N]), L_R=float(LR),
        x_bottoms=x[0], y_top=y[N],
        x_distillate=y[N] if has_condenser else None,
        Q_reboiler=float(Qr) if has_reboiler else 0.0,
        Q_condenser=Qc,
        T_condenser=T_cond,
        T_bottom=float(T[0]),
        T_top=float(T[-1]),
        material_residual=float(np.max(stage_mat)),
        max_enthalpy_residual_W=float(np.max(np.abs(stage_enth))),
        converged=bool(max_c < 1e-8),
        nfev=int(nfev),
        v_solution=v_cur,
    )


# ---------------------------------------------------------------------------
# Four-Stream EOS LNGH Solver (E-102)
# ---------------------------------------------------------------------------

def _solve_e102_lngh(thermo, s4, s5, s10, s13, T16, P6, P16, T14, P14, P15):
    """Solve E-102 adiabatic energy balance for S6 outlet and build composite curves."""
    s16 = make_stream(s5["flows"], T16, P16)
    s14 = make_stream(s10["flows"], T14, P14)
    F13 = sum(s13["flows"])
    z13 = [f / F13 for f in s13["flows"]]
    T15 = thermo.dew_T(z13, P15)
    s15 = make_stream(s13["flows"], T15, P15)

    def rate(s):
        return sum(s["flows"]) * thermo.h_stream(s)

    H_target = rate(s4) + rate(s5) + rate(s10) + rate(s13) - rate(s16) - rate(s14) - rate(s15)
    F6 = sum(s4["flows"])
    s6_probe = make_stream(s4["flows"], 100.15, P6)
    T6 = _solve_T_for_H(thermo, s6_probe, H_target / F6, T_lo=60.0)
    s6 = make_stream(s4["flows"], T6, P6)
    psi6 = thermo.flash(s6)["psi"]
    imbalance = abs(F6 * thermo.h_stream(s6) - H_target)

    def h_at(flows, T, P):
        return thermo.h_stream(make_stream(flows, T, P))

    def profile_P(T, Ti, Pi, To, Po):
        if To == Ti:
            return Pi
        return Pi + (T - Ti) / (To - Ti) * (Po - Pi)

    def sample_adaptive(h_fn, T_lo, T_hi, tol_W=200.0, min_dT=0.25, n_init=17):
        pts = [(float(T), h_fn(float(T))) for T in np.linspace(T_lo, T_hi, n_init)]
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
        return np.array([p[0] for p in pts]), np.array([p[1] for p in pts])

    hot_pairs = [(s4, s6), (s5, s16)]
    cold_pairs = [(s10, s14), (s13, s15)]
    hot_curves, cold_curves, jumps, all_T = [], [], [], []
    for si, so in hot_pairs:
        F = sum(si["flows"])
        h_ref = h_at(si["flows"], so["T"], so["P"])
        def _h_hot(T, fl=si["flows"], ti=si["T"], pi=si["P"], to=so["T"], po=so["P"], hr=h_ref, Fl=F):
            return Fl * (h_at(fl, T, profile_P(T, ti, pi, to, po)) - hr)
        Ts, Hs = sample_adaptive(_h_hot, so["T"], si["T"])
        hot_curves.append((Ts, Hs, so["T"]))
        all_T.extend(Ts.tolist())
    for si, so in cold_pairs:
        F = sum(si["flows"])
        if so["T"] > si["T"]:
            h_ref = h_at(si["flows"], si["T"], si["P"])
            def _h_cold(T, fl=si["flows"], ti=si["T"], pi=si["P"], to=so["T"], po=so["P"], hr=h_ref, Fl=F):
                return Fl * (h_at(fl, T, profile_P(T, ti, pi, to, po)) - hr)
            Ts, Hs = sample_adaptive(_h_cold, si["T"], so["T"])
            cold_curves.append((Ts, Hs))
            all_T.extend(Ts.tolist())
        else:
            dH = F * (h_at(si["flows"], so["T"], so["P"]) - h_at(si["flows"], si["T"], si["P"]))
            Tm = 0.5 * (si["T"] + so["T"])
            jumps.append((Tm, dH))
            all_T.extend([Tm - 1e-6, Tm])

    grid = np.unique(np.array(sorted(all_T)))
    H_hot = np.zeros(len(grid))
    H_cold = np.zeros(len(grid))
    hot_active = np.zeros(len(grid), dtype=bool)
    for Ts, Hs, T_out in hot_curves:
        act = grid >= T_out
        H_hot[act] += np.interp(grid[act], Ts, Hs)
        hot_active |= act
    for Ts, Hs in cold_curves:
        H_cold += np.interp(grid, Ts, Hs, left=0.0, right=float(Hs[-1]))
    for Tm, dH in jumps:
        H_cold[grid >= Tm] += dH

    T_cold_max = max(so["T"] for _, so in cold_pairs)
    cold_active = grid <= T_cold_max + 1e-9
    H_common = min(H_hot[hot_active].max(), H_cold[cold_active].max())
    Hg = np.union1d(H_hot[hot_active & (H_hot <= H_common)], H_cold[cold_active & (H_cold <= H_common)])
    T_hot_g = np.interp(Hg, H_hot[hot_active], grid[hot_active])
    T_cold_g = np.interp(Hg, H_cold[cold_active], grid[cold_active])
    approach = T_hot_g - T_cold_g
    pinch_global = float(approach.min())
    local = [
        approach[k]
        for k in range(1, len(approach) - 1)
        if approach[k] <= approach[k - 1] and approach[k] <= approach[k + 1]
    ]
    pinch_interior = float(min(local)) if local else pinch_global
    return dict(
        s6=s6, s14=s14, s15=s15, s16=s16,
        S6_T=float(T6), S6_psi=float(psi6),
        energy_imbalance_W=float(imbalance),
        pinch_global_K=pinch_global,
        pinch_interior_K=pinch_interior,
        Q_exchanged_W=float(H_cold.max()),
        H_grid_kW=(Hg / 1000.0).tolist(),
        T_hot_K=T_hot_g.tolist(),
        T_cold_K=T_cold_g.tolist(),
    )


# ---------------------------------------------------------------------------
# Coupled 16-Stream / 9-Unit ChemCAD-Matched Flowsheet Solver
# ---------------------------------------------------------------------------

_FLOWSHEET_CACHE = {}
_WARM_V = {"t101": None, "t102": None}


def _stream_summary(thermo, sid, s, psi_override=None):
    F = float(sum(s["flows"]))
    z = [f / F for f in s["flows"]]
    psi = float(psi_override) if psi_override is not None else float(thermo.flash(s)["psi"])
    h_w = float(F * thermo.h_stream(s))
    return dict(
        id=int(sid),
        T_K=float(s["T"]),
        P_Pa=float(s["P"]),
        vapour_fraction=psi,
        flows_mol_s=[float(f) for f in s["flows"]],
        mole_fractions=[float(v) for v in z],
        total_mol_s=F,
        enthalpy_rate_W=h_w,
    )


def solve_chemcad_flowsheet(u=None, use_cache=True):
    """Solve the 16-stream, 9-unit Linde ASU flowsheet with PR EOS,
    cryogenic MESH columns (T-101, T-102), and 4-stream EOS LNGH (E-102).

    At default inputs (feed_kmol_h=1000, mac_pressure_kpa=600,
    lp_pressure_kpa=130), reproduces Linde_ASU.ccsim
    (flowsheet-linde-asu-stored.json). Intensive states are cached by
    pressure/temperature specifications so flow-rate sweeps rescale linearly
    in under 1 ms in Pyodide.
    """
    cfg = dict(DEFAULTS)
    if u is not None:
        cfg.update(u)
    scale = float(cfg["feed_kmol_h"]) / 1000.0

    # Intensive boundary pressures/temperatures (exact ChemCAD at nominal)
    nominal_mac = abs(float(cfg["mac_pressure_kpa"]) - 600.0) < 1e-6
    nominal_lp = abs(float(cfg["lp_pressure_kpa"]) - 130.0) < 1e-6
    P1 = CHEMCAD_SPEC["P1_Pa"]
    T1 = CHEMCAD_SPEC["T1_K"]
    P2 = CHEMCAD_SPEC["P2_Pa"] if nominal_mac else float(cfg["mac_pressure_kpa"]) * 1000.0
    P3 = P2 - 5000.0
    P6 = P2 - 10000.0
    P_t101 = P2 - 30000.0
    P_t102 = CHEMCAD_SPEC["P_t102_Pa"] if nominal_lp else float(cfg["lp_pressure_kpa"]) * 1000.0
    P14 = P_t102 - 5000.0
    P15 = P14

    key = (round(P2, 2), round(P_t102, 2))
    if use_cache and key in _FLOWSHEET_CACHE:
        base = _FLOWSHEET_CACHE[key]
        return _rescale_flowsheet(base, scale)

    thermo = THERMO_PR
    F1_nom = 1000.0e3 / 3600.0  # 277.777778 mol/s
    s1 = make_stream((F1_nom * CHEMCAD_AIR_X).tolist(), T1, P1)

    # 1. C-101 Compressor (isentropic PR EOS)
    s2, w_c101 = _pr_compressor(thermo, s1, P2, efficiency=CHEMCAD_SPEC["c101_eta_s"])
    # 2. E-101 Aftercooler
    s3, q_e101 = _pr_heater_cooler(thermo, s2, CHEMCAD_SPEC["T3_K"], P_out=P3)
    # 3. DIV-101 Divider (0.88 / 0.12)
    f_main = CHEMCAD_SPEC["div101_main_frac"]
    s4 = make_stream([f * f_main for f in s3["flows"]], s3["T"], s3["P"])
    s5 = make_stream([f * (1.0 - f_main) for f in s3["flows"]], s3["T"], s3["P"])
    # 4. E-102 turbine pass (S5 -> S16) and X-101 Expander (S16 -> S7)
    s16 = make_stream(s5["flows"], CHEMCAD_SPEC["T16_K"], P6)
    s7, w_x101 = _pr_expander(thermo, s16, P_t102, efficiency=CHEMCAD_SPEC["x101_eta_s"])

    # 5. Wegstein / direct-substitution tear on S6 (T6) through T-101 -> VLV -> T-102 -> E-102
    D_t101 = F1_nom * CHEMCAD_SPEC["t101_D_frac"]
    Vtop_t102 = F1_nom * CHEMCAD_SPEC["t102_Vtop_frac"]
    T6_cur = 100.15
    t101_res = t102_res = e102_res = None
    s6 = s8 = s9 = s10 = s11 = s12 = s13 = None
    v1_w, v2_w = _WARM_V["t101"], _WARM_V["t102"]

    for _it in range(6):
        s6 = make_stream(s4["flows"], T6_cur, P6)
        # T-101 HP Column (20 trays + total condenser, no reboiler)
        t101_res = _mesh_cryo(
            thermo, CHEMCAD_SPEC["t101_trays"], [(0, s6)],
            P_top=P_t101, P_bottom=P_t101,
            has_reboiler=False, has_condenser=True,
            D=D_t101,
            x_bottom_guess=[0.6233, 0.3629, 0.0138],
            x_top_guess=[0.9950, 0.0017, 0.0033],
            v0_warm=v1_w,
        )
        v1_w = t101_res["v_solution"]
        # Saturated-liquid outlets S8 (bottoms) and S11 (condensate)
        B1 = t101_res["B"]
        s8 = make_stream([B1 * float(x) for x in t101_res["x_bottoms"]], t101_res["T_bottom"], P_t101)
        s11 = make_stream([D_t101 * float(x) for x in t101_res["x_distillate"]], t101_res["T_condenser"], P_t101)
        # VLV-101 (S8 -> S9) and VLV-102 (S11 -> S12) isenthalpic PH flash
        s9 = _pr_valve(thermo, s8, P_t102)
        s12 = _pr_valve(thermo, s11, P_t102)
        # T-102 LP Column (reboiler + 35 trays, no condenser)
        t102_res = _mesh_cryo(
            thermo, CHEMCAD_SPEC["t102_trays"],
            [(35, s12), (24, s7), (19, s9)],
            P_top=P_t102, P_bottom=P_t102,
            has_reboiler=True, has_condenser=False,
            V_top_spec=Vtop_t102,
            x_bottom_guess=[1e-9, 0.9950, 0.0050],
            x_top_guess=[0.9302, 0.0597, 0.0101],
            v0_warm=v2_w,
        )
        v2_w = t102_res["v_solution"]
        B2 = t102_res["B"]
        s10 = make_stream([Vtop_t102 * float(y) for y in t102_res["y_top"]], t102_res["T_top"], P_t102)
        s13 = make_stream([B2 * float(x) for x in t102_res["x_bottoms"]], t102_res["T_bottom"], P_t102)
        # E-102 4-stream EOS LNGH solving S6 outlet
        e102_res = _solve_e102_lngh(
            thermo, s4, s5, s10, s13,
            CHEMCAD_SPEC["T16_K"], P6, P6, CHEMCAD_SPEC["T14_K"], P14, P15,
        )
        T6_new = e102_res["S6_T"]
        if abs(T6_new - T6_cur) < 1e-3:
            T6_cur = T6_new
            s6 = e102_res["s6"]
            break
        T6_cur = T6_new

    _WARM_V["t101"] = v1_w
    _WARM_V["t102"] = v2_w

    s14, s15, s16 = e102_res["s14"], e102_res["s15"], e102_res["s16"]
    raw_streams = {
        1: (s1, 1.0), 2: (s2, 1.0), 3: (s3, 1.0), 4: (s4, 1.0), 5: (s5, 1.0),
        6: (s6, e102_res["S6_psi"]), 7: (s7, 1.0), 8: (s8, 0.0),
        9: (s9, None), 10: (s10, 1.0), 11: (s11, 0.0), 12: (s12, None),
        13: (s13, 0.0), 14: (s14, 1.0), 15: (s15, 1.0), 16: (s16, 1.0),
    }
    streams_out = {
        sid: _stream_summary(thermo, sid, st, psi_override=ov)
        for sid, (st, ov) in raw_streams.items()
    }
    units_out = {
        "C-101": dict(T_out_K=streams_out[2]["T_K"], work_kw=float(w_c101 / 1000.0)),
        "E-101": dict(T_out_K=streams_out[3]["T_K"], duty_kw=float(q_e101 / 1000.0)),
        "DIV-101": dict(split_main=f_main, split_turbine=1.0 - f_main),
        "X-101": dict(T_out_K=streams_out[7]["T_K"], work_kw=float(w_x101 / 1000.0)),
        "VLV-101": dict(T_out_K=streams_out[9]["T_K"], vapour_fraction=streams_out[9]["vapour_fraction"]),
        "VLV-102": dict(T_out_K=streams_out[12]["T_K"], vapour_fraction=streams_out[12]["vapour_fraction"]),
        "T-101": dict(
            T_bottom_K=t101_res["T_bottom"],
            T_condenser_K=t101_res["T_condenser"],
            Q_condenser_kw=float(t101_res["Q_condenser"] / 1000.0),
            x_bottoms=[float(v) for v in t101_res["x_bottoms"]],
            x_distillate=[float(v) for v in t101_res["x_distillate"]],
            material_residual=t101_res["material_residual"],
            converged=t101_res["converged"],
        ),
        "T-102": dict(
            T_bottom_K=t102_res["T_bottom"],
            T_top_K=t102_res["T_top"],
            Q_reboiler_kw=float(t102_res["Q_reboiler"] / 1000.0),
            x_bottoms=[float(v) for v in t102_res["x_bottoms"]],
            y_top=[float(v) for v in t102_res["y_top"]],
            material_residual=t102_res["material_residual"],
            converged=t102_res["converged"],
        ),
        "E-102": dict(
            S6_T_K=e102_res["S6_T"],
            S6_psi=e102_res["S6_psi"],
            Q_exchanged_kw=float(e102_res["Q_exchanged_W"] / 1000.0),
            pinch_global_K=e102_res["pinch_global_K"],
            pinch_interior_K=e102_res["pinch_interior_K"],
            energy_imbalance_W=e102_res["energy_imbalance_W"],
            H_grid_kW=e102_res["H_grid_kW"],
            T_hot_K=e102_res["T_hot_K"],
            T_cold_K=e102_res["T_cold_K"],
        ),
    }
    base = dict(scale=1.0, streams=streams_out, units=units_out)
    _FLOWSHEET_CACHE[key] = base
    return _rescale_flowsheet(base, scale)


def _rescale_flowsheet(base, scale):
    if abs(scale - 1.0) < 1e-12:
        return base
    streams = {}
    for sid, s in base["streams"].items():
        streams[sid] = dict(
            id=s["id"], T_K=s["T_K"], P_Pa=s["P_Pa"],
            vapour_fraction=s["vapour_fraction"],
            flows_mol_s=[f * scale for f in s["flows_mol_s"]],
            mole_fractions=list(s["mole_fractions"]),
            total_mol_s=s["total_mol_s"] * scale,
            enthalpy_rate_W=s["enthalpy_rate_W"] * scale,
        )
    u = base["units"]
    units = {
        "C-101": dict(T_out_K=u["C-101"]["T_out_K"], work_kw=u["C-101"]["work_kw"] * scale),
        "E-101": dict(T_out_K=u["E-101"]["T_out_K"], duty_kw=u["E-101"]["duty_kw"] * scale),
        "DIV-101": dict(u["DIV-101"]),
        "X-101": dict(T_out_K=u["X-101"]["T_out_K"], work_kw=u["X-101"]["work_kw"] * scale),
        "VLV-101": dict(u["VLV-101"]),
        "VLV-102": dict(u["VLV-102"]),
        "T-101": dict(u["T-101"], Q_condenser_kw=u["T-101"]["Q_condenser_kw"] * scale),
        "T-102": dict(u["T-102"], Q_reboiler_kw=u["T-102"]["Q_reboiler_kw"] * scale),
        "E-102": dict(
            u["E-102"],
            Q_exchanged_kw=u["E-102"]["Q_exchanged_kw"] * scale,
            H_grid_kW=[h * scale for h in u["E-102"]["H_grid_kW"]],
        ),
    }
    return dict(scale=float(scale), streams=streams, units=units)


# ---------------------------------------------------------------------------
# Plant-Level Product Slate, Power and Economics API (app.js / build_page.py)
# ---------------------------------------------------------------------------

def product_flows(u):
    """Product molar flow rates (kmol/h) and component flow rates.

    Returns a dictionary of arrays indexed by component (N2, O2, Ar):
    feed, gox, lox, gan, lin, crude and waste.
    """
    feed = u["feed_kmol_h"] * AIR_X
    o2prod = np.zeros(3)
    gan = np.zeros(3)
    crude = np.zeros(3)
    o2prod[1] = feed[1] * u["o2_recovery"]
    o2prod[0] = o2prod[1] * (100.0 - u["gox_purity"]) / u["gox_purity"]
    gox = o2prod * (1.0 - u["o2_liquid_fraction"])
    lox = o2prod * u["o2_liquid_fraction"]
    gan[0] = feed[0] * u["n2_recovery"]
    gan[1] = gan[0] * (100.0 - u["gan_purity"]) / u["gan_purity"]
    lin = u["feed_kmol_h"] * u["lin_fraction_feed"] * LIN_X
    crude[2] = feed[2] * u["ar_recovery"]
    rest = crude[2] * (100.0 - u["crude_purity"]) / u["crude_purity"]
    crude[0] = 0.5 * rest
    crude[1] = 0.5 * rest
    waste = feed - gox - lox - gan - lin - crude
    return dict(feed=feed, gox=gox, lox=lox, gan=gan, lin=lin, crude=crude, waste=waste)


def run_model(u):
    """Full model run for input dictionary u (defaults from DEFAULTS).

    Combines the plant-level product slate and cost scaling with the
    ChemCAD-matched PR EOS / cryogenic MESH / 4-stream LNGH flowsheet solver.
    """
    cfg = dict(DEFAULTS)
    cfg.update(u)
    f = product_flows(cfg)
    feed, gox, lox, gan, lin, crude, waste = (
        f["feed"], f["gox"], f["lox"], f["gan"], f["lin"], f["crude"], f["waste"],
    )
    feasible = bool(np.all(waste >= -1e-9))

    def mass(v):
        return float(np.sum(v * MOLAR_MASS))

    gox_tpd = mass(gox) * 24.0 / 1000.0
    o2_in_products_tpd = float((gox[1] + lox[1]) * MOLAR_MASS[1] * 24.0 / 1000.0)

    # Real-gas PR EOS isothermal intercooled compressor power (kW)
    n_dot_mol_s = cfg["feed_kmol_h"] * 1000.0 / 3600.0
    z_air = CHEMCAD_AIR_X.tolist()
    T1 = float(cfg["suction_temp_k"])
    P1 = float(cfg["suction_pressure_kpa"]) * 1000.0
    P2 = float(cfg["mac_pressure_kpa"]) * 1000.0
    h1 = THERMO_PR.h_phase(z_air, T1, P1, "vapour")
    h2 = THERMO_PR.h_phase(z_air, T1, P2, "vapour")
    s1 = THERMO_PR.s_phase(z_air, T1, P1, "vapour")
    s2 = THERMO_PR.s_phase(z_air, T1, P2, "vapour")
    p_mac = n_dot_mol_s * ((h2 - h1) - T1 * (s2 - s1)) / float(cfg["iso_efficiency"]) / 1000.0
    p_total = p_mac * (1.0 + cfg["aux_fraction"] - cfg["expander_credit"])
    spec_kwh_t = p_total / (o2_in_products_tpd / 24.0) if o2_in_products_tpd > 0 else float("nan")

    def _mix_sum(v):
        tot = float(np.sum(v))
        return float(np.sum([x * np.log(x / tot) for x in v if x > 0.0])) if tot > 0 else 0.0

    if feasible:
        w_min_kw = (
            R_GAS * T1
            * (sum(_mix_sum(v) for v in (gox, lox, gan, lin, crude, waste)) - _mix_sum(feed))
            / 3600.0
        )
        wmin_kwh_t = w_min_kw / (o2_in_products_tpd / 24.0) if o2_in_products_tpd > 0 else float("nan")
        eta_ii = w_min_kw / p_total if p_total > 0 else float("nan")
    else:
        w_min_kw = float("nan")
        wmin_kwh_t = float("nan")
        eta_ii = float("nan")

    # PR EOS pure-component saturation temperatures at discharge and LP column pressures
    try:
        tsat_n2_k = float(THERMO_PR.bubble_T([1.0, 0.0, 0.0], P2))
    except ValueError:
        tsat_n2_k = float("nan")
    try:
        tsat_o2_k = float(THERMO_PR.bubble_T([0.0, 1.0, 0.0], float(cfg["lp_pressure_kpa"]) * 1000.0))
    except ValueError:
        tsat_o2_k = float("nan")

    # ChemCAD-matched 16-stream / 9-unit PR EOS + MESH + LNGH flowsheet
    chemcad = None
    if 150.0 <= float(cfg["mac_pressure_kpa"]) <= 1500.0 and 100.0 <= float(cfg["lp_pressure_kpa"]) <= 300.0:
        try:
            chemcad = solve_chemcad_flowsheet(cfg, use_cache=True)
        except Exception:
            chemcad = None

    # Capital and operating cost estimate (2018 USD)
    capex = (
        cfg["ref_cost_usd"] * (o2_in_products_tpd / cfg["ref_capacity_tpd"]) ** cfg["cost_exponent"]
        if o2_in_products_tpd > 0 else float("nan")
    )
    i = cfg["discount_rate"]
    n = cfg["plant_life_years"]
    crf = i * (1 + i) ** n / ((1 + i) ** n - 1)
    elec_annual = p_total * cfg["hours_per_year"] * cfg["elec_price_usd_kwh"]
    other_annual = cfg["other_opex_fraction"] * capex
    o2_annual_t = o2_in_products_tpd * cfg["hours_per_year"] / 24.0
    unit_cost = (crf * capex + elec_annual + other_annual) / o2_annual_t if o2_annual_t > 0 else float("nan")
    elec_share = elec_annual / (elec_annual + other_annual) if (elec_annual + other_annual) > 0 else float("nan")

    return dict(
        feasible=feasible,
        totals={k: float(np.sum(v)) for k, v in f.items()},
        components={k: [float(x) for x in v] for k, v in f.items()},
        mass_kg_h={k: mass(v) for k, v in f.items()},
        gox_tpd=gox_tpd,
        o2_in_products_tpd=o2_in_products_tpd,
        lox_tpd=mass(lox) * 24.0 / 1000.0,
        lin_tpd=mass(lin) * 24.0 / 1000.0,
        gan_tpd=mass(gan) * 24.0 / 1000.0,
        crude_tpd=mass(crude) * 24.0 / 1000.0,
        p_mac_kw=float(p_mac),
        p_total_kw=float(p_total),
        spec_kwh_per_t=float(spec_kwh_t),
        wmin_kw=float(w_min_kw),
        wmin_kwh_per_t=float(wmin_kwh_t),
        eta_ii=float(eta_ii),
        tsat_n2_k=tsat_n2_k,
        tsat_o2_k=tsat_o2_k,
        capex_usd=float(capex),
        elec_annual_usd=float(elec_annual),
        other_annual_usd=float(other_annual),
        unit_cost_usd_t=float(unit_cost),
        elec_share=float(elec_share),
        chemcad=chemcad,
    )


def capacity_sweep(u, capacities_tpd):
    """Unit oxygen cost (USD/t) at each contained-O2 capacity (t/d)."""
    base = run_model(u)
    if base["o2_in_products_tpd"] <= 0.0:
        nans = [float("nan")] * len(capacities_tpd)
        return list(capacities_tpd), nans, nans
    units, specs = [], []
    for cap in capacities_tpd:
        uu = dict(u)
        uu["feed_kmol_h"] = u["feed_kmol_h"] * cap / base["o2_in_products_tpd"]
        r = run_model(uu)
        units.append(r["unit_cost_usd_t"])
        specs.append(r["spec_kwh_per_t"])
    return list(capacities_tpd), units, specs
