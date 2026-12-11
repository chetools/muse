"""Cubic equations of state: Peng-Robinson and Soave-Redlich-Kwong.

All quantities in SI units: temperature T in kelvin (K), pressure P in
pascal (Pa), molar volume in cubic metres per mole (m^3/mol).
Component data required per component: critical temperature Tc (K),
critical pressure Pc (Pa), acentric factor omega (dimensionless).
Binary interaction parameters kij (dimensionless) are supplied by the
caller as a matrix; the default is zero for every pair. Parameters are
inputs to this module, never embedded databank values: the replication
programme takes each case's parameters from its ChemCAD fixture.

Fugacity coefficient phi_i (dimensionless) of component i in a mixture:
standard cubic-EOS expression (Smith, Van Ness, Abbott and Swihart,
Introduction to Chemical Engineering Thermodynamics, Peng-Robinson and
SRK mixture rules with the conventional one-fluid mixing rule).
"""

import math

R = 8.314462618  # universal gas constant, J/(mol K)


def _cubic_roots(a3, a2, a1, a0):
    """Real roots of z^3 + a2 z^2 + a1 z + a0 = 0 (a3 = 1)."""
    # Depressed cubic via trigonometric / hyperbolic solution.
    p = a1 - a2 * a2 / 3.0
    q = 2.0 * a2 * a2 * a2 / 27.0 - a2 * a1 / 3.0 + a0
    disc = 0.25 * q * q + (p / 3.0) ** 3
    shift = a2 / 3.0
    if disc > 0.0:
        s = math.sqrt(disc)
        u = -0.5 * q + s
        v = -0.5 * q - s
        root = (abs(u) ** (1.0 / 3.0)) * (1.0 if u >= 0.0 else -1.0) \
            + (abs(v) ** (1.0 / 3.0)) * (1.0 if v >= 0.0 else -1.0)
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
    two_pi_3 = 2.0 * math.pi / 3.0
    r0 = m * math.cos(t3) - shift
    r1 = m * math.cos(t3 + two_pi_3) - shift
    r2 = m * math.cos(t3 + 2.0 * two_pi_3) - shift
    if r0 > r1:
        r0, r1 = r1, r0
    if r1 > r2:
        r1, r2 = r2, r1
    if r0 > r1:
        r0, r1 = r1, r0
    return [r0, r1, r2]


class CubicEOS:
    """Peng-Robinson ('PR') or Soave-Redlich-Kwong ('SRK') mixture EOS."""

    def __init__(self, kind, Tc, Pc, omega, kij=None):
        if kind not in ("PR", "SRK"):
            raise ValueError(kind)
        self.kind = kind
        self.n = len(Tc)
        self.Tc = list(Tc)
        self.Pc = list(Pc)
        self.omega = list(omega)
        self.kij = kij or [[0.0] * self.n for _ in range(self.n)]
        if kind == "PR":
            self._omega_a, self._omega_b = 0.45724, 0.07780
            self._sigma, self._eps = 1.0 + math.sqrt(2.0), 1.0 - math.sqrt(2.0)
        else:
            self._omega_a, self._omega_b = 0.42748, 0.08664
            self._sigma, self._eps = 1.0, 0.0
        self._inv_sigma_minus_eps = 1.0 / (self._sigma - self._eps)
        self._kappa = []
        self._a0 = []
        self._b = []
        self._inv_sqrt_Tc = []
        for i in range(self.n):
            w = self.omega[i]
            if kind == "PR":
                if w > 0.491:
                    k = 0.379642 + 1.48503 * w - 0.164423 * w * w \
                        + 0.016666 * w * w * w
                else:
                    k = 0.37464 + 1.54226 * w - 0.26992 * w * w
            else:
                k = 0.480 + 1.574 * w - 0.176 * w * w
            self._kappa.append(k)
            self._a0.append(self._omega_a * (R * self.Tc[i]) ** 2 / self.Pc[i])
            self._b.append(self._omega_b * R * self.Tc[i] / self.Pc[i])
            self._inv_sqrt_Tc.append(1.0 / math.sqrt(self.Tc[i]))
        self._one_minus_kij = [
            [1.0 - self.kij[i][j] for j in range(self.n)]
            for i in range(self.n)
        ]

    def _alpha(self, i, T):
        val = 1.0 + self._kappa[i] * (1.0 - math.sqrt(T) * self._inv_sqrt_Tc[i])
        return val * val

    def _pure_params(self, i, T):
        return self._a0[i] * self._alpha(i, T), self._b[i]

    def _mix_core(self, z, T):
        n = self.n
        sqrt_T = math.sqrt(T)
        a_i = [0.0] * n
        sqrt_a = [0.0] * n
        a0 = self._a0
        kappa = self._kappa
        inv_sTc = self._inv_sqrt_Tc
        for i in range(n):
            v = 1.0 + kappa[i] * (1.0 - sqrt_T * inv_sTc[i])
            ai = a0[i] * v * v
            a_i[i] = ai
            sqrt_a[i] = math.sqrt(ai)
        b_i = self._b
        omk = self._one_minus_kij
        z_sa = [z[i] * sqrt_a[i] for i in range(n)]
        sum_terms = [0.0] * n
        a_mix = 0.0
        b_mix = 0.0
        for i in range(n):
            row = omk[i]
            sai = sqrt_a[i]
            s_i = 0.0
            for j in range(n):
                s_i += z_sa[j] * row[j]
            st = sai * s_i
            sum_terms[i] = st
            a_mix += z[i] * st
            b_mix += z[i] * b_i[i]
        return a_mix, b_mix, a_i, b_i, sum_terms

    def _mix_params(self, z, T):
        a_mix, b_mix, a_i, b_i, _ = self._mix_core(z, T)
        return a_mix, b_mix, a_i, list(b_i)

    def _z_roots_from_ab(self, a, b, T, P):
        RT = R * T
        A = a * P / (RT * RT)
        B = b * P / RT
        if self.kind == "PR":
            roots = _cubic_roots(1.0, -(1.0 - B),
                                 A - 2.0 * B - 3.0 * B * B,
                                 -(A * B - B * B - B * B * B))
        else:
            roots = _cubic_roots(1.0, -1.0, A - B - B * B, -A * B)
        cut = B + 1e-12
        return [r for r in roots if r > cut], A, B

    def z_factors(self, z, T, P):
        """All real compressibility-factor roots at composition z."""
        a, b, _, _, _ = self._mix_core(z, T)
        roots, _, _ = self._z_roots_from_ab(a, b, T, P)
        return roots

    def ln_phi(self, z, T, P, phase="vapour"):
        """Natural log fugacity coefficients at composition z.

        phase 'vapour' takes the largest Z root, 'liquid' the smallest.
        """
        a, b, _, b_i, sum_terms = self._mix_core(z, T)
        roots, A, B = self._z_roots_from_ab(a, b, T, P)
        if not roots:
            raise ValueError("no physical Z root")
        Z = roots[-1] if phase == "vapour" else roots[0]
        s, e = self._sigma, self._eps
        zm1 = Z - 1.0
        log_zmb = math.log(Z - B)
        coef = (A / B) * self._inv_sigma_minus_eps \
            * math.log((Z + s * B) / (Z + e * B))
        inv_b = 1.0 / b
        two_inv_a = 2.0 / a
        out = [0.0] * self.n
        for i in range(self.n):
            bi_b = b_i[i] * inv_b
            out[i] = bi_b * zm1 - log_zmb - coef * (two_inv_a * sum_terms[i] - bi_b)
        return out

    def phi(self, z, T, P, phase="vapour"):
        return [math.exp(v) for v in self.ln_phi(z, T, P, phase)]

    def k_values(self, x, y, T, P):
        """Equilibrium ratios K_i = y_i/x_i = phi_i(liquid)/phi_i(vapour)."""
        phi_l = self.phi(x, T, P, "liquid")
        phi_v = self.phi(y, T, P, "vapour")
        return [phi_l[i] / phi_v[i] for i in range(self.n)]

    def wilson_k(self, T, P):
        """Wilson correlation K-value estimate at T (K) and P (Pa)."""
        return [
            (self.Pc[i] / P) * math.exp(
                5.373 * (1.0 + self.omega[i]) * (1.0 - self.Tc[i] / T)
            )
            for i in range(self.n)
        ]
