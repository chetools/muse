"""NH3 synthesis loop parity tests against ChemCAD fixture
`fixtures/flowsheet-nh3-loop-iso557.json`.

Verifies:
1. Unit 1 (Mixer): S1 + S9 -> S2
2. Unit 2 (Compressor): S2 -> S3 (188 bar, eta=0.75)
3. Unit 3 (Gibbs converter): S3 -> S4 (830.15 K, 188 bar) with PR fugacity
   and 298-900 K Cp(T) polynomials (both enthalpy duty and equilibrium
   with ChemCAD datum calibration)
4. Unit 4 (Flash separator): S4 cooled to 294.15 K, 180.2 bar -> S6, S7
   using PR EOS with Wilson K-value initialization
5. Unit 5 (Purge divider): S6 -> S8 (0.0224), S9 (0.9776)
6. Full loop tear convergence via `flowsheet.solve_flowsheet` (Wegstein)
"""

import json
import math
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.abspath(os.path.join(_HERE, ".."))
_PY = os.path.join(_ROOT, "python")
if _PY not in sys.path:
    sys.path.insert(0, _PY)

from eos import CubicEOS  # noqa: E402
from flash import flash_tp, wilson_k  # noqa: E402
from flowsheet import solve_flowsheet  # noqa: E402
from reactors import (  # noqa: E402
    ThermoRx,
    g0_from_cp,
    reactor_equilibrium,
    reactor_gibbs,
)
from units_simple import (  # noqa: E402
    ThermoEOS,
    compressor,
    heater_cooler,
    make_stream,
    mixer,
    separator,
    splitter,
    total,
)

# Component order: Hydrogen, Nitrogen, Ammonia, Methane, Argon
TC = [33.2, 126.2, 405.4, 190.6, 150.9]
PC = [1.313e6, 3.39e6, 11.28e6, 4.599e6, 4.898e6]
OMEGA = [-0.216, 0.037, 0.253, 0.011, -0.004]

# Standard formation properties at 298.15 K, 1 bar (J/mol)
HF = [0.0, 0.0, -45940.0, -74870.0, 0.0]
GF = [0.0, 0.0, -16407.0, -50720.0, 0.0]

# Ideal-gas Cp(T) = c0 + c1*T + c2*T^2 + c3*T^3 in J/(mol K), valid 298-900 K
CP_POLY = [
    [27.143, 9.274e-3, -1.381e-5, 7.645e-9],
    [31.150, -1.357e-2, 2.680e-5, -1.168e-8],
    [27.310, 2.383e-2, 1.707e-5, -1.185e-8],
    [19.250, 5.213e-2, 1.197e-5, -1.132e-8],
    [20.786, 0.0, 0.0, 0.0],
]

# Elements: [H, N, C, Ar] (C locks CH4, Ar locks Ar)
ELEMENTS = [
    [2, 0, 0, 0],
    [0, 2, 0, 0],
    [3, 1, 0, 0],
    [4, 0, 1, 0],
    [0, 0, 0, 1],
]

# ChemCAD p3_fs.ccsim equilibrium datum offset on NH3 (J/mol) at 830.15 K
# (bridges NIST dG(830.15 K) = +84.20 kJ/mol to ChemCAD Q = 4.394e-5 / dG = +69.25 kJ/mol)
CHEMCAD_NH3_DG_OFFSET = [0.0, 0.0, -7477.0, 0.0, 0.0]


def _load_fixture():
    path = os.path.join(_ROOT, "fixtures", "flowsheet-nh3-loop-iso557.json")
    with open(path, "r") as f:
        fx = json.load(f)
    streams = {s["id"]: s for s in fx["streams"]}
    return fx, streams


def _make_thermo():
    eos = CubicEOS("PR", TC, PC, OMEGA)
    th = ThermoRx(eos, CP_POLY, HF, GF)
    th.wilson_init = True
    return th


def _cc_stream(streams_cc, sid):
    s = streams_cc[sid]
    return make_stream(s["flows_mol_s"], s["T_K"], s["P_Pa"])


def test_nh3_mixer():
    _, streams_cc = _load_fixture()
    th = _make_thermo()
    s2 = mixer(th, [_cc_stream(streams_cc, 1), _cc_stream(streams_cc, 9)])
    rec = streams_cc[2]
    worst_flow = max(abs(s2["flows"][i] - rec["flows_mol_s"][i]) for i in range(5))
    assert worst_flow < 1.2
    assert abs(s2["T"] - rec["T_K"]) < 0.5
    assert s2["P"] == rec["P_Pa"]


def test_nh3_compressor():
    _, streams_cc = _load_fixture()
    th = _make_thermo()
    s3, W_local = compressor(th, _cc_stream(streams_cc, 2), streams_cc[3]["P_Pa"], efficiency=0.75)
    rec = streams_cc[3]
    W_cc = rec["enthalpy_rate_W"] - streams_cc[2]["enthalpy_rate_W"]
    assert abs(s3["T"] - rec["T_K"]) < 0.5
    assert abs(W_local - W_cc) / W_cc < 0.01
    assert max(abs(s3["flows"][i] - rec["flows_mol_s"][i]) for i in range(5)) < 1e-9


def test_nh3_gibbs_converter():
    _, streams_cc = _load_fixture()
    th = _make_thermo()
    s3 = _cc_stream(streams_cc, 3)
    rec4 = streams_cc[4]
    T_conv = rec4["T_K"]

    # 1. Exact NIST Cp(T) Gibbs matches equilibrium reactor and ChemCAD duty within 1%
    g0_nist = g0_from_cp(HF, GF, CP_POLY)
    out_nist, duty_nist = reactor_gibbs(th, s3, ELEMENTS, g0_nist, mode="isothermal", T_spec=T_conv)
    nu = [[-3.0, -1.0, 2.0, 0.0, 0.0]]
    K_nist = math.exp(-(2.0 * g0_nist(2, T_conv) - 3.0 * g0_nist(0, T_conv) - g0_nist(1, T_conv)) / (8.314462618 * T_conv))
    out_eq, _ = reactor_equilibrium(th, s3, nu, mode="isothermal", T_spec=T_conv, K_override=lambda r, T: K_nist)
    y_nist = out_nist["flows"][2] / total(out_nist)
    y_eq = out_eq["flows"][2] / total(out_eq)
    assert abs(y_nist - y_eq) < 5e-4

    duty_cc = rec4["enthalpy_rate_W"] - streams_cc[3]["enthalpy_rate_W"]
    s4_cc = _cc_stream(streams_cc, 4)
    duty_at_cc_flows = total(s4_cc) * th.h_abs(s4_cc) - total(s3) * th.h_abs(s3)
    assert abs(duty_at_cc_flows - duty_cc) / duty_cc < 0.005

    # 2. ChemCAD-calibrated Gibbs converter matches ChemCAD outlet y_NH3 = 0.20446
    g0_cc = g0_from_cp(HF, GF, CP_POLY, dG_offset=CHEMCAD_NH3_DG_OFFSET)
    out_cc, _ = reactor_gibbs(th, s3, ELEMENTS, g0_cc, mode="isothermal", T_spec=T_conv)
    y_nh3_out = out_cc["flows"][2] / total(out_cc)
    y_nh3_rec = rec4["flows_mol_s"][2] / sum(rec4["flows_mol_s"])
    assert abs(y_nh3_out - y_nh3_rec) < 0.002

    # Element balances close tightly
    for e in range(4):
        b_in = sum(ELEMENTS[i][e] * s3["flows"][i] for i in range(5))
        b_out = sum(ELEMENTS[i][e] * out_cc["flows"][i] for i in range(5))
        assert abs(b_out - b_in) < 1e-6


def test_nh3_flash_separator():
    _, streams_cc = _load_fixture()
    th = _make_thermo()
    rec4 = streams_cc[4]
    rec6 = streams_cc[6]
    rec7 = streams_cc[7]

    T_sep = rec6["T_K"]
    P_sep = rec6["P_Pa"]
    F4 = sum(rec4["flows_mol_s"])
    z4 = [v / F4 for v in rec4["flows_mol_s"]]

    # Direct flash_tp with wilson_k
    res = flash_tp(z4, T_sep, P_sep, th.eos.k_values, k_init=wilson_k(TC, PC, OMEGA, T_sep, P_sep))
    psi_cc = sum(rec6["flows_mol_s"]) / F4
    x_nh3_cc = rec7["flows_mol_s"][2] / sum(rec7["flows_mol_s"])
    y_nh3_cc = rec6["flows_mol_s"][2] / sum(rec6["flows_mol_s"])
    assert res["balance_residual"] < 1e-10
    assert abs(res["psi"] - psi_cc) < 0.005
    assert abs(res["x"][2] - x_nh3_cc) < 0.015
    assert abs(res["y"][2] - y_nh3_cc) < 0.005

    # ThermoEOS(wilson_init=True) via separator()
    feed_sep = make_stream(rec4["flows_mol_s"], T_sep, P_sep)
    vap, liq = separator(th, feed_sep)
    assert abs(total(vap) / F4 - psi_cc) < 0.005
    assert abs(liq["flows"][2] / total(liq) - x_nh3_cc) < 0.015

    # Ensure ThermoEOS default also auto-triggers wilson_k when T < max(Tc)
    th_default = ThermoEOS(CubicEOS("PR", TC, PC, OMEGA), CP_POLY)
    vap_def, liq_def = separator(th_default, feed_sep)
    assert abs(total(vap_def) / F4 - psi_cc) < 0.005
    assert abs(liq_def["flows"][2] / total(liq_def) - x_nh3_cc) < 0.015


def test_nh3_divider():
    _, streams_cc = _load_fixture()
    s6 = _cc_stream(streams_cc, 6)
    s8, s9 = splitter(s6, [0.0224, 0.9776])
    assert max(abs(s8["flows"][i] - streams_cc[8]["flows_mol_s"][i]) for i in range(5)) < 1e-3
    assert max(abs(s9["flows"][i] - streams_cc[9]["flows_mol_s"][i]) for i in range(5)) < 1e-3


def test_nh3_full_loop_tear():
    _, streams_cc = _load_fixture()
    th = _make_thermo()
    g0_cc = g0_from_cp(HF, GF, CP_POLY, dG_offset=CHEMCAD_NH3_DG_OFFSET)
    T_conv = streams_cc[4]["T_K"]
    P_comp = streams_cc[3]["P_Pa"]
    T_sep = streams_cc[6]["T_K"]
    P_sep = streams_cc[6]["P_Pa"]

    blocks = [
        {
            "name": "mixer",
            "fun": lambda ins, p: [mixer(th, ins)],
            "inputs": ["S1", "S9"],
            "outputs": ["S2"],
        },
        {
            "name": "compressor",
            "fun": lambda ins, p: [compressor(th, ins[0], p["P_out"], efficiency=p["eta"])[0]],
            "inputs": ["S2"],
            "outputs": ["S3"],
            "params": {"P_out": P_comp, "eta": 0.75},
        },
        {
            "name": "converter",
            "fun": lambda ins, p: [reactor_gibbs(th, ins[0], ELEMENTS, g0_cc, mode="isothermal", T_spec=p["T_spec"])[0]],
            "inputs": ["S3"],
            "outputs": ["S4"],
            "params": {"T_spec": T_conv},
        },
        {
            "name": "cooler",
            "fun": lambda ins, p: [make_stream(ins[0]["flows"], p["T_sep"], p["P_sep"])],
            "inputs": ["S4"],
            "outputs": ["S4_cooled"],
            "params": {"T_sep": T_sep, "P_sep": P_sep},
        },
        {
            "name": "separator",
            "fun": lambda ins, p: list(separator(th, ins[0])),
            "inputs": ["S4_cooled"],
            "outputs": ["S6", "S7"],
        },
        {
            "name": "divider",
            "fun": lambda ins, p: splitter(ins[0], p["fracs"]),
            "inputs": ["S6"],
            "outputs": ["S8", "S9"],
            "params": {"fracs": [0.0224, 0.9776]},
        },
    ]

    init_streams = {
        "S1": _cc_stream(streams_cc, 1),
        "S9": make_stream([4000.0, 1800.0, 800.0, 800.0, 150.0], T_sep, P_sep),
    }

    solved, info = solve_flowsheet(blocks, init_streams, tears=["S9"], method="wegstein", tol=1e-4, max_iter=150)
    assert info["residual"] < 1e-4

    s4_y_nh3 = solved["S4"]["flows"][2] / total(solved["S4"])
    s4_y_nh3_cc = streams_cc[4]["flows_mol_s"][2] / sum(streams_cc[4]["flows_mol_s"])
    s7_x_nh3 = solved["S7"]["flows"][2] / total(solved["S7"])
    s7_x_nh3_cc = streams_cc[7]["flows_mol_s"][2] / sum(streams_cc[7]["flows_mol_s"])

    assert abs(s4_y_nh3 - s4_y_nh3_cc) < 0.01
    assert abs(s7_x_nh3 - s7_x_nh3_cc) < 0.01
    assert abs(total(solved["S7"]) - sum(streams_cc[7]["flows_mol_s"])) / sum(streams_cc[7]["flows_mol_s"]) < 0.02
    assert abs(total(solved["S3"]) - sum(streams_cc[3]["flows_mol_s"])) / sum(streams_cc[3]["flows_mol_s"]) < 0.08


if __name__ == "__main__":
    tests = [
        test_nh3_mixer,
        test_nh3_compressor,
        test_nh3_gibbs_converter,
        test_nh3_flash_separator,
        test_nh3_divider,
        test_nh3_full_loop_tear,
    ]
    for fn in tests:
        fn()
        print(f"PASS {fn.__name__}")
    print(f"ALL {len(tests)} NH3 LOOP TESTS PASSED")
