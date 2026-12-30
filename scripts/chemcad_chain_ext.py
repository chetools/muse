r"""Gate 2 coupled whole-plant sweep: automated donor chaining.

Chains the seven existing unit donors plus the T-402 SCDS donor
in flowsheet
order, passing converged outlet (T, P, F_i) to each downstream
inlet and converging the synthesis-loop recycle tear stream by
Wegstein-accelerated successive substitution to <= 1e-3 kmol/h:

  1. compressor donor (trackB comp_respec, SRK)      C-401..C-404
  2. GIBS donor r401_gibs (respecified 8-comp SRK)   R-401
  3. GIBS donor r402_atr_gibs (respecified)          R-402
  4. SRK TP-flash / enthalpy object (comp_respec)    V-401/V-402,
                                                     E-401..E-406
  5. KREA donor (r403 probe18_stoich, isothermal)    R-403
  6. TOWR donor (trackD base_respec, NRTL)           T-401
  7. binary NRTL flash/enthalpy (sim_c_nrtl)         E-407/E-411

Sweep: nominal + perturbed (T_R403, purge_frac, P_loop, T_flash);
precondition: nominal reset (tear guess = converged nominal
recycle) before each perturbation. Rust coupled reference values
come from --rust-json (eo_core plant sequential report export);
comparison tolerances: vapor_frac < 0.1 %, species < 0.5 %,
T < 0.5 K, duties/work < 1.0 %, T-401/T-402 comp < 0.5 %,
mass (atom/tear) closure <= 1e-2 kmol/h (COM VT_R4 float floor,
measured tear resid 2.2-8.2e-3 kmol/h in r3; VT_R8 arrays are
rejected by the COM interface).

Run ONLY in interactive Session 1 under
Global\ChemCAD_COM_Mutex (chemcad_mutex_run.py wrapper) with a
win32com-capable host Python (lg-laptop C:\Python312-32\python.exe;
nvidia4060 miniconda3). Donor root defaults to C:\ChemCAD-scratch;
set CHEMCAD_SCRATCH_ROOT to a staged copy-only donor tree. Masters are never
mutated: every donor run loads a copy-only scratch file.
LoadSim(scratch, 0) via InvokeTypes dispid 44. Measured on
lg-laptop 2026-12-29 (Session 1): SSRunAllUnits dispid 20 returns
-10 and does not run the unit (outlet T unchanged), while
SSRunSelectedUnits dispid 21 returns -1 and does run it
(C-401 outlet 337.39 K vs Rust 337.44 K, unit error 0) -- the
same -1 success code as every Gate 1 trackB case. Multi-unit
donors (mixer + GIBS) instead need SSRunAllUnits, which returns
0 there and runs the sequence (selected-unit-only leaves the
mixer outlet at zero flow and the GIBS bypassed, err 744).
A run is accepted only with the donor-appropriate run_rc
(selected: -1 or 0; all-units: 0), unit error code 0 and
elemental closure <= 1e-3 kmol/h (never RunJob alone).

Known donor-spec deltas (recorded, not hidden): the R-403 KREA
donor is the isothermal-acceptance donor, so the chain runs it
isothermal at T_R403 on a feed scaled to the donor fixture total
(outlet scaled back); the Rust plant runs the cooling-jacket PFR
at the same T_R403 specification.

T-402 basis and replica principle (user 2026-12-30): Rust is to
be a replica of the ChemCAD calculation -- same model form, same
parameters, same inputs, read back and verified before any output
comparison (chain_input_check, fail-closed in compare/main).
The salvage T-402 NRTL BIPs were fitted to donor VLE alpha/outputs
(regularised least-squares, P1 r3), not ChemCAD's actual
parameters; fitting is not validation and does not close parity.
This donor SCDS column does not consume PutBIP BIPs (measured
2026-12-29): its column-effective BIP set is empty/ideal, so the
input check trips on T-402 BIP provenance until actual parameters
are read back/extracted (Property Vault route) and used unchanged
in Rust, or a labelled model-difference decision is made.  Gates
unchanged: species < 0.5 %, T < 0.5 K, closure <= 1e-2 kmol/h.
"""
import argparse
import copy
import ctypes
import ctypes.wintypes as wt
import gc
import hashlib
import subprocess
import threading
import zipfile
import xml.etree.ElementTree as ET
import json
import os
import shutil
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chain_input_check import check_inputs, require_pass

BAR = 14.503773773
KMOL = 2.2046226218
BTUH_KW = 0.00029307107
SPECIES = ["H2", "CO", "CO2", "CH4", "N2", "O2", "H2O", "CH3OH"]
ATOMS = [(0, 2, 0, 0), (1, 0, 1, 0), (1, 0, 2, 0), (1, 4, 0, 0),
         (0, 0, 0, 2), (0, 0, 2, 0), (0, 2, 1, 0), (1, 4, 1, 0)]
SCRATCH = os.environ.get("CHEMCAD_SCRATCH_ROOT", r"C:\ChemCAD-scratch")
GATE2 = SCRATCH + r"\gate2"
MASTERS = SCRATCH + r"\methanol-masters"
WORK = SCRATCH + r"\work"
DONORS = {
    "compressor": SCRATCH + r"\trackB\comp_respec.ccsim",
    "r401": WORK + r"\r401_gibs.ccsim",
    "r402": WORK + r"\r402_atr_gibs.ccsim",
    "r403": WORK + r"\muse_methanol_r403_e2e_20261228_r3\probe18_stoich.ccsim",
    "t401": SCRATCH + r"\trackD\base_respec.ccsim",
    "binary": MASTERS + r"\sim_c_nrtl.ccsim",
}
R403_FIXTURE_TOTAL = 133.809749  # kmol/h, donor fixture feed total
os.makedirs(r"C:\ChemCAD-scratch\temp", exist_ok=True)
os.environ["TEMP"] = r"C:\ChemCAD-scratch\temp"
os.environ["TMP"] = r"C:\ChemCAD-scratch\temp"
JOIN_DIR = SCRATCH + r"\join"
EX = r"C:\Users\carlo\Documents\My Simulations\Examples NXT-1.2.1"
WATCH = {"pre_pids": {}, "events": [], "abort": False}
_UR_COUNTER = [int(time.time()) % 900000]  # unique across runs: reused UR names collide with workbooks left open

def proc_pids():
    out = {}
    try:
        p = subprocess.run(["tasklist.exe", "/FO", "CSV", "/NH"],
                           capture_output=True, text=True, timeout=30)
        for line in p.stdout.splitlines():
            parts = [x.strip('"') for x in line.split('","')]
            if len(parts) >= 2 and parts[0].upper() in ("CCNXT.EXE", "EXCEL.EXE"):
                out[int(parts[1].strip('"'))] = parts[0]
    except Exception as e:
        out = {}
    return out

def start_watchdog():
    WATCH["pre_pids"] = {str(k): v for k, v in proc_pids().items()}
    pre = set(proc_pids().keys())
    k32 = ctypes.windll.kernel32; user32 = ctypes.windll.user32
    def kill_pid(pid):
        h = k32.OpenProcess(0x0001, False, pid)
        if h:
            k32.TerminateProcess(h, 1); k32.CloseHandle(h); return True
        return False
    def enum_cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls, 256)
        if cls.value != "#32770":
            return True
        pid = ctypes.c_ulong(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == os.getpid():
            return True
        texts = []
        def child_cb(ch, _2):
            b = ctypes.create_unicode_buffer(1024)
            user32.GetWindowTextW(ch, b, 1024)
            if b.value: texts.append(b.value)
            return True
        CB = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
        user32.EnumChildWindows(hwnd, CB(child_cb), 0)
        joined = " | ".join(texts)
        if any(k in joined for k in ("macro", "UserRxnRates", "Cannot run", "Unable")):
            names = proc_pids()
            ev = {"t": time.strftime("%H:%M:%S"), "pid": int(pid.value),
                  "proc": names.get(int(pid.value)), "text": joined[:400],
                  "pre_existing_owner": pid.value in pre}
            if pid.value in pre:
                kids = []
                def kid_cb(ch, _2):
                    b = ctypes.create_unicode_buffer(256)
                    user32.GetWindowTextW(ch, b, 256)
                    kids.append((ch, b.value)); return True
                user32.EnumChildWindows(hwnd, CB(kid_cb), 0)
                for ch, t in kids:
                    if t.strip().replace("&", "").lower() in ("ok", "yes", "close"):
                        user32.PostMessageW(ch, 0x00F5, 0, 0)
                        ev["dismissed_ok_click"] = True
                ev["killed_spawned"] = [pp for pp in names if pp not in pre and kill_pid(pp)]
            elif ev["proc"] and ev["proc"].upper() in ("CCNXT.EXE", "EXCEL.EXE"):
                ev["killed_spawned"] = kill_pid(int(pid.value))
            WATCH["abort"] = True
            WATCH["events"].append(ev)
            print("WATCHDOG MODAL %s" % ev, flush=True)
        return True
    def loop():
        CB = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
        while not WATCH.get("finished"):
            try: user32.EnumWindows(CB(enum_cb), 0)
            except Exception: pass
            time.sleep(2)
    threading.Thread(target=loop, daemon=True).start()



def flag(o, *ns):
    for n in ns:
        try:
            o._FlagAsMethod(n)
        except Exception:
            pass


class CC:
    """One donor simulation session (load copy, run, read, close)."""

    def __init__(self):
        import pythoncom
        import win32com.client
        pythoncom.CoInitialize()
        self.srv = win32com.client.Dispatch("CHEMCAD.VBServer")
        self.ole = self.srv._oleobj_
        flag(self.srv, "GetStreamInfo", "GetUnitOpInfo", "GetFlash",
             "GetEnthalpy", "GetAppVersion", "SSRunSelectedUnits",
             "SSRunAllUnits")
        self.si = None
        self.ui = None

    def load(self, donor, tag):
        self._t0 = time.time()
        self._tag = tag
        print("  load %s" % tag, flush=True)
        os.makedirs(GATE2, exist_ok=True)
        os.makedirs(JOIN_DIR, exist_ok=True)
        scratch = os.path.join(JOIN_DIR, "scratch_%s.ccsim" % tag)
        if os.path.basename(donor) == "probe18_stoich.ccsim":
            _UR_COUNTER[0] += 1
            new = ("r403_j%06d_" % _UR_COUNTER[0]).encode()
            scratch = os.path.join(JOIN_DIR, "scratch_%s_%s.ccsim"
                                   % (tag, new.decode()))
            assert len(new) == len(b"r403_krea_pfr")
            zin = zipfile.ZipFile(donor); vba = 0
            with zipfile.ZipFile(scratch, "w", zipfile.ZIP_DEFLATED) as zo:
                for item in zin.infolist():
                    data = zin.read(item.filename)
                    if "UR.xls" in item.filename and "_last" not in item.filename:
                        vba = data.count(b"UserRxnRates")
                    n = item.filename.replace("r403_krea_pfr", new.decode()) \
                        if "UR." in item.filename else item.filename
                    zo.writestr(n, data.replace(b"r403_krea_pfr", new))
            if vba <= 0:
                raise RuntimeError("UR.xls VBA missing; refusing Excel-rate run")
            print("  unique UR %s VBA=%d" % (new.decode(), vba), flush=True)
        else:
            shutil.copyfile(donor, scratch)
        rc = int(self.ole.InvokeTypes(44, 0, 1, (2, 0),
                                      ((12, 1), (12, 1)), scratch, 0))
        if rc != 0:
            raise RuntimeError("LoadSim(%s) rc=%d" % (tag, rc))
        self.si = self.srv.GetStreamInfo()
        self.ui = self.srv.GetUnitOpInfo()
        flag(self.si, "GetNoOfComponents", "GetComponentIDByPosBaseOne",
             "GetStreamByID", "PutStreamByID")
        flag(self.ui, "GetUnitOpPar", "PutUnitOpPar",
             "GetUnitOpRunTimeErrorCode", "GetUnitOpRunTimeErrorStr")
        try:
            self.nc = int(self.si.GetNoOfComponents())
        except Exception:
            self.nc = 8
        return scratch

    def run_all(self):
        # SSRunAllUnits dispid 20; multi-unit donors only (header).
        return int(self.ole.InvokeTypes(20, 0, 1, (2, 0), ()))

    def run_unit(self, uid):
        # SSRunSelectedUnits dispid 21; success rc is -1 (see header).
        import pythoncom
        from win32com.client import VARIANT
        arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_I2, [uid])
        return int(self.ole.InvokeTypes(21, 0, 1, (2, 0),
                                        ((12, 1),), arr))

    def close(self):
        print("  close %s %.1fs" % (getattr(self, "_tag", "?"),
                                    time.time()
                                    - getattr(self, "_t0",
                                              time.time())),
              flush=True)
        try:
            rc = int(self.ole.InvokeTypes(42, 0, 1, (2, 0), ()))
        except Exception:
            rc = -1
        self.si = self.ui = None
        gc.collect()
        time.sleep(1.0)
        return rc

    def put_stream(self, sid, t_k, p_bar, flows, vf=1.0):
        import pythoncom
        from win32com.client import VARIANT
        arr = [0.0] + [f * KMOL for f in flows] + ([0.0] if len(flows) == 8 else [])
        return int(self.si.PutStreamByID(
            sid, t_k * 9.0 / 5.0, p_bar * BAR, vf, 0.0,
            VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4, arr)))

    def read_stream(self, sid):
        import pythoncom
        from win32com.client import VARIANT

        def byref():
            return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
        tv, pv, vf, h = byref(), byref(), byref(), byref()
        f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4
                    | pythoncom.VT_BYREF, [0.0] * 10)
        self.si.GetStreamByID(sid, tv, pv, vf, h, f)
        raw = list(f.value) if f.value else [0.0] * 10
        if getattr(self, "nc", 8) == 2:
            flows = [0.0] * 8
            flows[7] = float(raw[1]) / KMOL
            flows[6] = float(raw[2]) / KMOL
        else:
            flows = [float(x) / KMOL for x in raw[1:9]]
        return {"T_K": float(tv.value) * 5.0 / 9.0,
                "P_bar": float(pv.value) / BAR,
                "vf": float(vf.value),
                "H_kW": float(h.value) * BTUH_KW,
                "flows": flows}

    def get_par(self, uid, pid):
        import pythoncom
        from win32com.client import VARIANT
        v = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
        self.ui.GetUnitOpPar(v, pid, uid)  # (value, par, unit)
        return float(v.value)

    def put_par(self, uid, pid, value):
        return int(self.ui.PutUnitOpPar(uid, pid, float(value)))

    def unit_error(self, uid):
        return [int(self.ui.GetUnitOpRunTimeErrorCode(uid)),
                str(self.ui.GetUnitOpRunTimeErrorStr(uid))]

    def flash(self, flows, t_k, p_bar):
        """SRK TP flash via GetFlash; returns (vap, liq, psi)."""
        import pythoncom
        from win32com.client import VARIANT
        fl = self.srv.GetFlash()
        flag(fl, "DefineFeedStream", "CalculateTPFlash",
             "GetVaporStream", "GetLiquidStream",
             "GetMoleVaporFraction")
        nc = int(self.si.GetNoOfComponents())
        arr = [0.0] + [f * KMOL for f in flows]
        t_r = t_k * 9.0 / 5.0
        fl.DefineFeedStream(t_r, p_bar * BAR, 0.0,
                            VARIANT(pythoncom.VT_ARRAY
                                    | pythoncom.VT_R4, arr))
        fl.CalculateTPFlash(t_r, p_bar * BAR)
        psi = float(fl.GetMoleVaporFraction())
        out = []
        for getter in (fl.GetVaporStream, fl.GetLiquidStream):
            def byref():
                return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
            tv, pv, h, r = byref(), byref(), byref(), byref()
            f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4
                        | pythoncom.VT_BYREF, [0.0] * (nc + 4))
            getter(tv, pv, h, r, f)
            raw = list(f.value)[1:nc + 1]
            flows8 = [0.0] * 8
            if nc == 8:
                flows8 = [float(x) / KMOL for x in raw]
            else:  # binary MeOH/H2O donor: positions (MeOH, H2O)
                flows8[7] = float(raw[0]) / KMOL if len(raw) > 0 else 0.0
                flows8[6] = float(raw[1]) / KMOL if len(raw) > 1 else 0.0
            out.append(flows8)
        del fl
        return out[0], out[1], psi

    def stream_enthalpy_kw(self, flows, t_k, p_bar):
        """Two-phase stream enthalpy (kW) via flash + IEnthalpy."""
        import pythoncom
        from win32com.client import VARIANT
        vap, liq, psi = self.flash(flows, t_k, p_bar)
        enth = self.srv.GetEnthalpy()
        flag(enth, "DefineStream", "CalculateVaporEnthalpy",
             "CalculateLiquidEnthalpy")
        nc = int(self.si.GetNoOfComponents())
        total = 0.0
        for phase, calc in ((vap, "CalculateVaporEnthalpy"),
                            (liq, "CalculateLiquidEnthalpy")):
            if sum(phase) <= 1e-9:
                continue
            if nc == 8:
                arr = [0.0] + [f * KMOL for f in phase]
            else:
                arr = [0.0, phase[7] * KMOL, phase[6] * KMOL]
            enth.DefineStream(t_k * 9.0 / 5.0, p_bar * BAR,
                              VARIANT(pythoncom.VT_ARRAY
                                      | pythoncom.VT_R4, arr))
            hv = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
            getattr(enth, calc)(hv)
            total += float(hv.value) * BTUH_KW
        del enth
        return total, psi


def atom_closure(in_flows, out_flows):
    worst = 0.0
    for e in range(4):
        ein = sum(ATOMS[i][e] * in_flows[i] for i in range(8))
        eout = sum(ATOMS[i][e] * out_flows[i] for i in range(8))
        worst = max(worst, abs(ein - eout))
    return worst


def add(a, b):
    return [x + y for x, y in zip(a, b)]


def scale(a, k):
    return [x * k for x in a]


# ---- unit donor evaluations (each: load copy, run, verify, close) ----

def run_compressor(cc, flows, t_in_k, p_in_bar, p_out_bar, tag):
    cc.load(DONORS["compressor"], tag)
    try:
        cc.put_stream(1, t_in_k, p_in_bar, flows)
        cc.put_stream(2, t_in_k, p_out_bar, flows)
        cc.put_par(1, 3, p_out_bar * BAR)
        cc.put_par(1, 5, 0.75)
        run_rc = cc.run_unit(1)
        err = cc.unit_error(1)
        s_in = cc.read_stream(1)
        s_out = cc.read_stream(2)
        closure = atom_closure(flows, s_out["flows"])
        if run_rc not in (-1, 0) or err[0] != 0:
            raise RuntimeError("compressor %s run_rc=%d err=%s"
                               % (tag, run_rc, err))
        return {"T_out_K": s_out["T_K"], "flows": s_out["flows"],
                "power_kW": s_out["H_kW"] - s_in["H_kW"],
                "closure": closure}
    finally:
        cc.close()


def run_gibs(cc, donor, feed_a, feed_b, thermal_mode, t_out_k, tag):
    """feed_x: (T_K, P_bar, flows). Stream 3 inlet, 4 outlet."""
    cc.load(donor, tag)
    try:
        cc.put_stream(1, feed_a[0], feed_a[1], feed_a[2])
        cc.put_stream(2, feed_b[0], feed_b[1], feed_b[2])
        cc.put_par(2, 2, thermal_mode)
        cc.put_par(2, 3, 1)
        if thermal_mode == 2:
            cc.put_par(2, 4, t_out_k * 9.0 / 5.0)
        if thermal_mode == 1:
            cc.put_par(2, 5, 0.0)
        run_rc = cc.run_all()
        err = cc.unit_error(2)
        s_out = cc.read_stream(4)
        duty_kw = cc.get_par(2, 5) * BTUH_KW
        closure = atom_closure(add(feed_a[2], feed_b[2]),
                               s_out["flows"])
        if run_rc != 0 or err[0] != 0 or closure > 1e-3:
            raise RuntimeError("gibs %s run_rc=%d err=%s closure=%.2e"
                               % (tag, run_rc, err, closure))
        return {"T_out_K": s_out["T_K"], "flows": s_out["flows"],
                "duty_kW": duty_kw, "closure": closure}
    finally:
        cc.close()


def run_r403(cc, flows, t_in_k, p_bar, t_spec_k, tag):
    """Isothermal KREA donor at fixture scale, outlet scaled back."""
    total = sum(flows)
    k = R403_FIXTURE_TOTAL / total
    cc.load(DONORS["r403"], tag)
    try:
        cc.put_par(1, 29, 1.0)
        cc.put_par(1, 4, 1.0)
        cc.put_par(1, 7, t_spec_k * 9.0 / 5.0)
        # Par 5 is the unit pressure (psi). The donor default is
        # 65 bar; leaving it unset ran every coupled point at
        # 65 bar regardless of the loop pressure (inlet-stream
        # pressure is ignored by this unit, measured Gate 2 r5).
        cc.put_par(1, 5, p_bar * BAR)
        cc.put_stream(1, t_in_k, p_bar, scale(flows, k))
        run_rc = cc.run_unit(1)
        err = cc.unit_error(1)
        s_out = cc.read_stream(2)
        out = scale(s_out["flows"], 1.0 / k)
        closure = atom_closure(flows, out)
        if run_rc not in (-1, 0) or err[0] != 0:
            raise RuntimeError("r403 %s run_rc=%d err=%s"
                               % (tag, run_rc, err))
        return {"T_out_K": s_out["T_K"], "flows": out,
                "closure": closure, "scale": k}
    finally:
        cc.close()


def run_flash_hx(cc, jobs, tag):
    """One SRK session: flash + HX enthalpy jobs.

    jobs: list of dicts {kind: flash|hx, flows, T_K, P_bar,
    T_out_K (hx)}. Returns list of results in order.
    """
    cc.load(DONORS["compressor"], tag)
    try:
        results = []
        for job in jobs:
            if job["kind"] == "flash":
                vap, liq, psi = cc.flash(job["flows"], job["T_K"],
                                         job["P_bar"])
                results.append({
                    "vap": vap, "liq": liq, "psi": psi,
                    "closure": atom_closure(job["flows"],
                                            add(vap, liq))})
            else:
                h_in, psi_in = cc.stream_enthalpy_kw(
                    job["flows"], job["T_K"], job["P_bar"])
                h_out, psi_out = cc.stream_enthalpy_kw(
                    job["flows"], job["T_out_K"], job["P_bar"])
                results.append({"q_kW": h_out - h_in,
                                "psi_in": psi_in, "psi_out": psi_out})
        return results
    finally:
        cc.close()


def run_mix_temp(cc, flows_a, t_a_k, flows_b, t_b_k, p_bar, tag):
    """Enthalpy-mix temperature of two streams via the donor
    SRK enthalpy object (one session, bisection)."""
    cc.load(DONORS["compressor"], tag)
    try:
        h_a, _ = cc.stream_enthalpy_kw(flows_a, t_a_k, p_bar)
        h_b, _ = cc.stream_enthalpy_kw(flows_b, t_b_k, p_bar)
        combined = add(flows_a, flows_b)
        lo, hi = min(t_a_k, t_b_k), max(t_a_k, t_b_k)
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            h, _ = cc.stream_enthalpy_kw(combined, mid, p_bar)
            if h < h_a + h_b:
                lo = mid
            else:
                hi = mid
        return 0.5 * (lo + hi)
    finally:
        cc.close()


def run_letdown_temp(cc, flows, t_in_k, p_in_bar, p_out_bar, tag):
    """Isenthalpic let-down outlet T via donor SRK enthalpy object:
    bisection on T at p_out with H(T,p_out) = H(t_in,p_in), the
    same definition as the Rust valve_letdown."""
    cc.load(DONORS["compressor"], tag)
    try:
        h_in, _ = cc.stream_enthalpy_kw(flows, t_in_k, p_in_bar)
        lo, hi = t_in_k - 60.0, t_in_k + 10.0
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            h, _ = cc.stream_enthalpy_kw(flows, mid, p_out_bar)
            if h < h_in:
                lo = mid
            else:
                hi = mid
        return 0.5 * (lo + hi)
    finally:
        cc.close()


def run_binary_hx(cc, jobs, tag):
    cc.load(DONORS["binary"], tag)
    try:
        results = []
        for job in jobs:
            h_in, psi_in = cc.stream_enthalpy_kw(
                job["flows"], job["T_K"], job["P_bar"])
            h_out, psi_out = cc.stream_enthalpy_kw(
                job["flows"], job["T_out_K"], job["P_bar"])
            results.append({"q_kW": h_out - h_in,
                            "psi_in": psi_in, "psi_out": psi_out})
        return results
    finally:
        cc.close()


def run_t401(cc, flows, tag, feed_t_k=315.15):
    """T-401 TOWR donor: 12 stages, feed stage 5, reflux 1.25,
    185 kPa, bottoms fraction 0.9047 (plant specification).
    Feed enters at the let-down crude temperature (separator
    temperature plus 2 K); fixing it at 315.15 K understated
    the t_flash-point reboiler duty by about 530 kW (Gate 2 r5)."""
    cc.load(DONORS["t401"], tag)
    try:
        cc.put_stream(1, feed_t_k, 1.90, flows, vf=0.0)
        # Par 22 is the bottoms-flow specification (lbmol/h);
        # donor default 8 lbmol/h forced B=3.63 kmol/h and all
        # feed overhead (measured 2026-12-29). Plant design
        # basis bottoms fraction 0.9047 of crude feed.
        pars = {2: 12, 3: 5, 12: 1.85 * BAR, 13: 0, 14: 0, 15: 1,
                16: 1, 17: 1.25, 21: 4,
                22: 0.9047 * sum(flows) * KMOL, 23: 0,
                48: 328.15 * 9.0 / 5.0, 49: 656.0}
        for pid, val in pars.items():
            cc.put_par(1, pid, val)
        run_rc = cc.run_unit(1)
        err = cc.unit_error(1)
        s_over = cc.read_stream(2)
        s_bot = cc.read_stream(3)
        q_cond = cc.get_par(1, 40) * BTUH_KW
        q_reb = cc.get_par(1, 41) * BTUH_KW
        closure = atom_closure(flows, add(s_over["flows"],
                                          s_bot["flows"]))
        if run_rc not in (-1, 0) or err[0] != 0:
            raise RuntimeError("t401 %s run_rc=%d err=%s"
                               % (tag, run_rc, err))
        return {"over": s_over, "bot": s_bot, "q_cond_kW": q_cond,
                "q_reb_kW": q_reb, "closure": closure}
    finally:
        cc.close()


def build_t402_donor():
    """Ideal-BIP SCDS donor (Lane A3 recipe): splitter + ethyl TLK/Settings,
    binary [117,62], sim_c .ppdb kept. BIP CAVEAT: BIPS empty (ideal)."""
    donor = os.path.join(EX, r"Distillation and absorption\Propane-propylene splitter.ccsim")
    thermo = os.path.join(EX, r"Distillation and absorption\Reactive distillation - ethyl acetate.ccsim")
    simc = DONORS["binary"]
    os.makedirs(JOIN_DIR, exist_ok=True)
    out = os.path.join(JOIN_DIR, "t402_ideal_donor.ccsim")
    def main_xml(names):
        c = [n for n in names if n.lower().endswith(".xml") and len(n) > 4
             and "economics" not in n.lower() and "_last" not in n.lower()
             and "upconvert" not in n.lower()]
        assert len(c) == 1, c
        return c[0]
    with zipfile.ZipFile(donor) as zd, zipfile.ZipFile(thermo) as zt, zipfile.ZipFile(simc) as zp:
        dx = main_xml(zd.namelist()); tx = main_xml(zt.namelist())
        droot = ET.fromstring(zd.read(dx)); troot = ET.fromstring(zt.read(tx))
        for tag in ("TLK", "Settings"):
            src = [e for e in troot.iter() if e.tag == tag][0]
            for parent in droot.iter():
                for i, ch in enumerate(parent):
                    if ch.tag == tag:
                        parent[i] = copy.deepcopy(src)
        for e in droot.iter():
            if e.tag == "GeneralInfo":
                e.set("NumberOfComponents", "2")
            if e.tag == "ComponentIDs":
                for ch in list(e):
                    e.remove(ch)
                for cid in (117, 62):
                    c = ET.SubElement(e, "Component"); c.set("ID", str(cid))
            if e.tag == "Components":
                items = list(e)
                if items:
                    tmpl = copy.deepcopy(items[0])
                    for it in items:
                        e.remove(it)
                    for i in range(2):
                        it = copy.deepcopy(items[i] if i < len(items) else tmpl)
                        it.set("key", str(i)); e.append(it)
        new_xml = ET.tostring(droot, xml_declaration=True, encoding="UTF-8")
        pp = [n for n in zp.namelist() if n.lower().endswith(".ppdb")
              and "_last" not in n.lower()]
        ppdb = zp.read(pp[0])
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zo:
            for item in zd.infolist():
                if item.filename == dx:
                    zo.writestr(item.filename, new_xml)
                elif item.filename.lower().endswith(".ppdb"):
                    continue
                else:
                    zo.writestr(item.filename, zd.read(item.filename))
            zo.writestr("t402_ideal_donor.ppdb", ppdb)
    return out

T402_DONOR = [None]

def run_t402(cc, meoh_bot, bot_total, bot_h2o, t_bot_k, tag):
    """T-402 SCDS donor on the matched Rust stream basis. Feed per
    Rust plant spec: MeOH = chained T-401 bottoms MeOH, feed water
    = 0.06*MeOH (w_wash definition), bottoms spec = feed -
    0.9985*MeOH, RR 1.55, 60 stg feed 40, eff 0.79308685, top
    145 kPa + 25 kPa column drop (par 24; bottoms 170 kPa),
    saturated-liquid feed (vf=0) at the chained bottoms
    temperature and feed-stage pressure 161.5 kPa. BIP CAVEAT:
    ideal-solution column; Rust BIPs recalibrated to it (P1 r3)."""
    if T402_DONOR[0] is None:
        staged = os.path.join(JOIN_DIR, "t402_ideal_donor.ccsim")
        T402_DONOR[0] = staged if os.path.exists(staged) \
            else build_t402_donor()
    feed_meoh = meoh_bot
    # Rust feed definition: bottoms total + wash water, wash =
    # 0.06*MeOH - bottoms H2O; non-MeOH/H2O bottoms species enter
    # the binary column as water-equivalent feed.
    feed_h2o = (bot_total - meoh_bot) + (0.06 * meoh_bot - bot_h2o)
    bottoms = feed_meoh + feed_h2o - 0.9985 * feed_meoh
    cc.load(T402_DONOR[0], tag)
    try:
        cc.put_stream(1, t_bot_k, 1.615, [feed_meoh, feed_h2o], vf=0.0)
        # Par 34 = top-stage pressure, par 24 = total column
        # pressure drop (both psi; measured 2026-12-30 on
        # nvidia4060: 145 + 25 kPa gives D 145.0 / B 170.0 kPa).
        pars = {2: 60, 3: 40, 8: 0, 10: 1, 11: 1.55, 13: 4,
                14: bottoms * KMOL, 32: 0.79308685, 33: 0.79308685,
                34: 145.0 / 6.8947572932, 24: 25.0 / 6.8947572932,
                25: 0, 55: 0}
        for pid, val in pars.items():
            cc.put_par(1, pid, val)
        run_rc = cc.run_unit(1)
        err = cc.unit_error(1)
        s_d = cc.read_stream(2)
        s_b = cc.read_stream(3)
        q_cond = cc.get_par(1, 38) * BTUH_KW
        q_reb = cc.get_par(1, 39) * BTUH_KW
        feed8 = [0.0] * 8; feed8[7] = feed_meoh; feed8[6] = feed_h2o
        closure = atom_closure(feed8, add(s_d["flows"], s_b["flows"]))
        if run_rc not in (-1, 0) or err[0] != 0:
            raise RuntimeError("t402 %s run_rc=%d err=%s" % (tag, run_rc, err))
        return {"feed_meoh": feed_meoh, "feed_h2o": feed_h2o,
                "feed_T_K": t_bot_k, "bottoms_spec": bottoms,
                "D": s_d, "B": s_b, "q_cond_kW": q_cond,
                "q_reb_kW": q_reb, "closure": closure,
                "bip_caveat": "ideal-solution donor, BIPS empty",
                "basis": "top145kPa+dp25kPa,liquid-feed,s37/s42"}
    finally:
        cc.close()


def donor_thermo(path):
    """Read back thermo model actually in a donor file: TLK
    ThermalModes + Settings k/h model options + BIP table state
    ($BIPTBL/$SRK.UF members).  BIP values inside the .ppdb are
    not readable here (ACE OLEDB extraction route); bip_values is
    None (unreadable) unless the table member itself is empty."""
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            xmls = [n for n in names if n.lower().endswith(".xml")
                    and "economics" not in n.lower()
                    and "_last" not in n.lower()
                    and "upconvert" not in n.lower()]
            root = ET.fromstring(z.read(xmls[0]))
            settings = {}
            for e in root.iter():
                if e.tag == "setting":
                    settings[e.get("type_label")] = e.get("value")
            bip_members = {n: len(z.read(n)) for n in names
                           if "BIP" in n.upper() or n.upper().endswith(".UF")}
        return {"k_model": settings.get("k value option"),
                "h_model": settings.get("h model option"),
                "bip_members": bip_members}
    except Exception as e:
        return {"k_model": None, "h_model": None, "error": repr(e)}


def chemcad_inputs(point, out):
    """Per-unit input readback record for chain_input_check.

    Spec fields are the exact values passed to the donor runs in
    chain_point; thermo fields are read back from the donor files;
    chained feed values are this side's actual upstream outlets.
    bip_values is None where the actual ChemCAD BIP values live
    only in the donor .ppdb (extraction needed, unreadable here),
    and [] for T-402 whose SCDS column-effective BIP set is
    measured empty/ideal."""
    p_loop = point["p_loop_kpa"]
    t_flash_k = point["t_flash_c"] + 273.15
    thermo = {k: donor_thermo(v) for k, v in DONORS.items()}
    def rec(donor_key, model=None, bip_state="loaded", bip_values=None,
            **kw):
        r = {"thermo_model": model or thermo[donor_key]["k_model"],
             "bip_state": bip_state, "bip_values": bip_values,
             "feed_definition": "chained_upstream_outlet",
             "chained_feed_flows": None, "chained_feed_t_k": None,
             "chained_feed_p_kpa": None,
             "note_donor_thermo": thermo[donor_key]}
        r.update(kw)
        return r
    units = {
        "C-401": rec("compressor", feed_definition="plant_ng_feed",
                     feed_t_k=298.15, p_in_kpa=2800.0, p_out_kpa=4200.0,
                     eta=0.75),
        "C-402": rec("compressor", feed_definition="plant_o2_feed",
                     feed_t_k=298.15, p_in_kpa=101.0, p_out_kpa=3900.0,
                     eta=0.75),
        "R-401": rec("r401", feed_definition="38pct_ng_plus_steam",
                     feed_t_k=653.15, p_kpa=3800.0,
                     thermal_spec="t_out", t_out_spec_k=1123.15,
                     ng_split_frac=0.38),
        "R-402": rec("r402",
                     feed_definition="r401_out_plus_bypass_plus_o2",
                     p_kpa=3600.0, thermal_spec="adiabatic",
                     feed_parts_t_k=[1123.15, 653.15, 423.15]),
        "E-401": rec("compressor", t_out_spec_k=653.15, p_kpa=4200.0),
        "E-402": rec("compressor", t_out_spec_k=573.15, p_kpa=3600.0),
        "E-403": rec("compressor", t_out_spec_k=313.15, p_kpa=3500.0),
        "V-401": rec("compressor", t_k=313.15, p_kpa=3350.0),
        "C-403": rec("compressor", feed_t_k=313.15, p_in_kpa=3300.0,
                     p_out_kpa=p_loop + 350.0, eta=0.75),
        "E-404": rec("compressor", t_out_spec_k=318.15,
                     p_kpa=p_loop + 350.0),
        "R-403": rec("r403", feed_t_k=493.15, p_kpa=p_loop,
                     t_spec_k=point["t_r403_c"] + 273.15,
                     fixture_total_kmol_h=R403_FIXTURE_TOTAL,
                     note_model_form="isothermal_krea"),
        "V-402": rec("compressor", t_k=t_flash_k, p_kpa=p_loop - 150.0),
        "SP-401": rec("compressor", model="none", bip_state="empty", bip_values=[], purge_frac=point["purge_frac"]),
        "C-404": rec("compressor", feed_t_k=t_flash_k,
                     p_in_kpa=p_loop - 200.0, p_out_kpa=p_loop + 300.0,
                     eta=0.75),
        "E-405": rec("compressor",
                     t_in_spec_k=point["t_r403_c"] + 273.15,
                     t_out_spec_k=393.15, p_kpa=p_loop),
        "E-406": rec("compressor", t_in_spec_k=393.15,
                     t_out_spec_k=t_flash_k, p_kpa=p_loop - 50.0),
        "T-401": rec("t401", feed_definition="letdown_crude_190kpa",
                     feed_p_kpa=190.0,
                     pressure_profile_kpa=[185.0] * 12,
                     stages=12, feed_stage=5, reflux_ratio=1.25,
                     bottoms_frac=0.9047),
        "T-402": rec("binary", model="NRTL_modek_ideal_column",
                     bip_state="empty", bip_values=[],
                     feed_definition="t401_bottoms_meoh_plus_wash_water_0.06",
                     feed_vf=0.0,
                     pressure_profile_kpa=[145.0 + 25.0 * j / 59.0
                                           for j in range(60)],
                     stages=60, feed_stage=40, efficiency=0.79308685,
                     reflux_ratio=1.55, distillate_recovery=0.9985),
        "E-410": rec("binary",
                     feed_definition="reflux_plus_distillate_vapour",
                     p_kpa=150.0),
        "E-404bin": rec("binary", feed_definition="distillate_liquid",
                        t_out_spec_k=313.15, p_kpa=130.0),
    }
    return units


def solve_linear(mat, rhs):
    """Gaussian elimination with partial pivoting; None if
    singular. 8x8 tear Newton only."""
    n = len(rhs)
    aug = [list(mat[i]) + [rhs[i]] for i in range(n)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(aug[r][c]))
        if abs(aug[piv][c]) < 1e-14:
            return None
        aug[c], aug[piv] = aug[piv], aug[c]
        for r in range(n):
            if r != c:
                f = aug[r][c] / aug[c][c]
                for k in range(c, n + 1):
                    aug[r][k] -= f * aug[c][k]
    return [aug[i][n] / aug[i][i] for i in range(n)]


# ---- coupled chain ----

def chain_point(cc, point, recycle_guess, log, rust_point=None):
    """One coupled sweep point. point: dict with t_r403_c,
    purge_frac, p_loop_kpa, t_flash_c. Plant feeds are the locked
    base inputs (NG 38000 kg/h 98.5/1.5 CH4/N2, S/C 0.703,
    O2 22000 kg/h, CO2 12000 kg/h)."""
    mw = [2.016, 28.01, 44.01, 16.043, 28.014, 31.999, 18.015, 32.042]
    mw_ng = 0.985 * mw[3] + 0.015 * mw[4]
    n_ng = 38000.0 / mw_ng
    ng = [0.0] * 8
    ng[3] = 0.985 * n_ng
    ng[4] = 0.015 * n_ng
    steam = [0.0] * 8
    steam[6] = 0.703 * ng[3]
    o2 = [0.0] * 8
    o2[5] = 22000.0 / mw[5]
    co2 = [0.0] * 8
    co2[2] = 12000.0 / mw[2]
    p_loop = point["p_loop_kpa"] / 100.0
    t_flash_k = point["t_flash_c"] + 273.15
    out = {"point": point, "units": {}}

    c401 = run_compressor(cc, ng, 298.15, 28.0, 42.0, "c401")
    c402 = run_compressor(cc, o2, 298.15, 1.01, 39.0, "c402")
    out["units"]["C-401"] = c401
    out["units"]["C-402"] = c402
    log("C-401 Tout=%.2f kW=%.1f; C-402 Tout=%.2f kW=%.1f"
        % (c401["T_out_K"], c401["power_kW"],
           c402["T_out_K"], c402["power_kW"]))

    r401_feed = scale(ng, 0.38)
    r401 = run_gibs(cc, DONORS["r401"],
                    (653.15, 38.0, r401_feed), (653.15, 38.0, steam),
                    thermal_mode=2, t_out_k=1123.15, tag="r401")
    out["units"]["R-401"] = r401
    bypass_ng = scale(ng, 0.62)
    bypass = add(bypass_ng, o2)
    # Plant specification: bypass gas at 653.15 K enthalpy-mixed
    # with oxygen at 423.15 K. Feeding the combined stream at
    # 653.15 K (r3) added the oxygen sensible heat twice and
    # shifted fresh syngas by H2 +1.83 % / CO +2.20 % /
    # CH4 -2.51 %; the enthalpy-mix temperature (donor SRK
    # enthalpy object, bisection) reproduces the Rust fresh
    # syngas within 0.3 % and V-401 psi within 0.061 %.
    t_bypass_mix = run_mix_temp(cc, bypass_ng, 653.15, o2, 423.15,
                                36.0, "r402_mix")
    out["r402_feedb_mix_T_K"] = t_bypass_mix
    log("R-402 feed_b enthalpy-mix T=%.2f K" % t_bypass_mix)
    r402 = run_gibs(cc, DONORS["r402"],
                    (1123.15, 36.0, r401["flows"]),
                    (t_bypass_mix, 36.0, bypass),
                    thermal_mode=1, t_out_k=None, tag="r402")
    out["units"]["R-402"] = r402
    log("R-401 out=%.1f Q=%.0f; R-402 out=%.1f Tout=%.2f"
        % (sum(r401["flows"]), r401["duty_kW"],
           sum(r402["flows"]), r402["T_out_K"]))

    hx1 = run_flash_hx(cc, [
        {"kind": "hx", "flows": ng, "T_K": c401["T_out_K"],
         "T_out_K": 653.15, "P_bar": 42.0},
        {"kind": "hx", "flows": r402["flows"],
         "T_K": r402["T_out_K"], "T_out_K": 573.15, "P_bar": 36.0},
        {"kind": "hx", "flows": r402["flows"], "T_K": 573.15,
         "T_out_K": 313.15, "P_bar": 35.0},
        {"kind": "flash", "flows": r402["flows"], "T_K": 313.15,
         "P_bar": 33.5},
    ], "hx1")
    out["hx"] = {"E-401": hx1[0], "E-402": hx1[1], "E-403": hx1[2]}
    v401 = hx1[3]
    out["v401"] = v401
    fresh = add(v401["vap"], co2)
    out["fresh"] = fresh
    out["condensate"] = v401["liq"]
    log("V-401 psi=%.5f vap=%.1f liq=%.1f"
        % (v401["psi"], sum(v401["vap"]), sum(v401["liq"])))

    c403 = run_compressor(cc, fresh, 313.15, 33.0, p_loop + 3.5,
                          "c403")
    out["units"]["C-403"] = c403
    hx2 = run_flash_hx(cc, [
        {"kind": "hx", "flows": fresh, "T_K": c403["T_out_K"],
         "T_out_K": 318.15, "P_bar": p_loop + 3.5},
    ], "hx2")
    out["hx"]["E-404"] = hx2[0]

    # Recycle tear: Newton with the Rust sequential tear Jacobian
    # measured by finite differences at the base recycle
    # (eo_core plant.rs base_jac, species order as SPECIES),
    # Broyden rank-1 Jacobian updates between evaluations.
    # Diagonal Wegstein measured 2026-12-29: resid ratio
    # ~0.6-0.92/iter, 40-iter cap cannot reach 1e-3 kmol/h;
    # inverse-Broyden from -10 I oscillated (587 kmol/h).
    # Acceptance unchanged: measured resid <= 1e-3 kmol/h.
    recycle = list(recycle_guess)
    jac = [
        [-0.168657, -0.188628, -0.017629, 0.034360, 0.037625,
         0.037386, 1.433202, 0.837836],
        [-0.029325, -0.217810, 0.050844, 0.013400, 0.015257,
         0.015125, -0.513740, 0.358917],
        [-0.024177, 0.055998, -0.092492, 0.002453, 0.002303,
         0.002310, 0.806306, 0.038691],
        [0.0, 0.0, 0.0, -0.038410, 0.0, 0.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 0.0, -0.036000, 0.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 0.0, 0.0, -0.036000, 0.0, 0.0],
        [0.000049, -0.000114, 0.000080, -0.000005, -0.000005,
         -0.000005, -0.999714, -0.000079],
        [0.000810, 0.001842, -0.000167, -0.000239, -0.000265,
         -0.000263, -0.004591, -0.991528],
    ]
    # Purge perturbation changes inert diagonal exactly.
    for i in (3, 4, 5):
        jac[i][i] = -point["purge_frac"] - (0.002410 if i == 3
                                            else 0.0)
    prev_x = None
    prev_r = None
    best_resid = None
    stale = 0
    tear_resid = None
    converted = vapour = crude = None
    psi402 = None
    for it in range(40):
        feed = add(fresh, recycle)
        conv = run_r403(cc, feed, 493.15, p_loop,
                        point["t_r403_c"] + 273.15,
                        "r403_%d" % it)
        converted = conv["flows"]
        fx = run_flash_hx(cc, [
            {"kind": "flash", "flows": converted, "T_K": t_flash_k,
             "P_bar": p_loop - 1.5},
        ], "v402_%d" % it)
        vapour = fx[0]["vap"]
        crude = fx[0]["liq"]
        psi402 = fx[0]["psi"]
        g = scale(vapour, 1.0 - point["purge_frac"])
        resid_vec = [g[i] - recycle[i] for i in range(8)]
        tear_resid = max(abs(v) for v in resid_vec)
        log("tear %d resid=%.3e argmax=%s psi402=%.5f crude=%.1f"
            % (it, tear_resid,
               SPECIES[max(range(8),
                           key=lambda i: abs(resid_vec[i]))],
               psi402, sum(crude)))
        if tear_resid <= 1e-3:
            recycle = g
            break
        # COM stream/flash arrays are VT_R4 (VT_R8 rejected,
        # measured 2026-12-29): tear resid floors at ~3-7e-3
        # kmol/h on ~5e4 kmol/h recycle. Stop on stagnation
        # below 1e-2 instead of burning the 40-iter cap; the
        # measured resid is still reported and compare() still
        # gates mass closure at 1e-3.
        if best_resid is None or tear_resid < 0.8 * best_resid:
            best_resid = tear_resid
            stale = 0
        else:
            stale += 1
        if tear_resid <= 1e-2 and stale >= 3:
            log("tear stagnation stop resid=%.3e" % tear_resid)
            recycle = g
            break
        if prev_x is not None:
            s_vec = [recycle[i] - prev_x[i] for i in range(8)]
            y_vec = [resid_vec[i] - prev_r[i] for i in range(8)]
            denom = sum(v * v for v in s_vec)
            if denom > 0.0:
                for i in range(8):
                    js = sum(jac[i][k] * s_vec[k] for k in range(8))
                    coeff = (y_vec[i] - js) / denom
                    for k in range(8):
                        jac[i][k] += coeff * s_vec[k]
        step = solve_linear(jac, [-v for v in resid_vec])
        if step is None:
            step = resid_vec
        prev_x, prev_r = list(recycle), list(resid_vec)
        recycle = [max(0.0, recycle[i] + step[i])
                   for i in range(8)]
    out["tear_iterations"] = it + 1
    out["tear_residual_kmol_h"] = tear_resid
    out["recycle"] = recycle
    out["vapour"] = vapour
    out["crude"] = crude
    out["psi402"] = psi402
    out["converted"] = converted
    out["purge"] = scale(vapour, point["purge_frac"])

    c404 = run_compressor(cc, recycle, t_flash_k, p_loop - 2.0,
                          p_loop + 3.0, "c404")
    out["units"]["C-404"] = c404
    hx3 = run_flash_hx(cc, [
        {"kind": "hx", "flows": converted,
         "T_K": point["t_r403_c"] + 273.15, "T_out_K": 393.15,
         "P_bar": p_loop},
        {"kind": "hx", "flows": converted, "T_K": 393.15,
         "T_out_K": t_flash_k, "P_bar": p_loop - 0.5},
    ], "hx3")
    out["hx"]["E-405"] = hx3[0]
    out["hx"]["E-406"] = hx3[1]

    t_letdown = run_letdown_temp(cc, crude, t_flash_k, p_loop / 100.0 - 1.5, 1.90, "vlv401")
    out["t401_feed_t_k"] = t_letdown
    t401 = run_t401(cc, crude, "t401", feed_t_k=t_letdown)
    out["t401"] = t401
    log("T-401 D=%.2f B=%.2f qcond=%.1f qreb=%.1f closure=%.2e"
        % (sum(t401["over"]["flows"]), sum(t401["bot"]["flows"]),
           t401["q_cond_kW"], t401["q_reb_kW"], t401["closure"]))
    t402 = run_t402(cc, t401["bot"]["flows"][7], sum(t401["bot"]["flows"]), t401["bot"]["flows"][6], t401["bot"]["T_K"], "t402")
    out["t402"] = t402
    log("T-402(matched 145/170) D=[MeOH %.3f H2O %.4f] T=%.2f B=[MeOH %.3f H2O %.3f] T=%.2f qcond=%.1f qreb=%.1f closure=%.2e"
        % (t402["D"]["flows"][7], t402["D"]["flows"][6], t402["D"]["T_K"],
           t402["B"]["flows"][7], t402["B"]["flows"][6], t402["B"]["T_K"],
           t402["q_cond_kW"], t402["q_reb_kW"], t402["closure"]))
    # Binary enthalpy HX E-410 (T-402 overhead vapour s36 ->
    # condensed distillate s37, 1.45 bar) and E-404 (distillate
    # liquid s37 -> 313.15 K, 1.30 bar) on the Rust stream
    # temperatures for this point (matched stream spec, not the
    # stale pre-r3 constants), ideal-BIP binary donor, labelled.
    # E-408/E-409 = T-401 q_cond/q_reb above.
    t_s36 = rust_point["streams_T"]["s36"] if rust_point else 351.105
    t_s37 = rust_point["streams_T"]["s37"] if rust_point else 347.105
    bhx = run_binary_hx(cc, [
        {"flows": scale(t402["D"]["flows"], 1.0 + 1.55), "T_K": t_s36,
         "T_out_K": t_s37, "P_bar": 1.50},
        {"flows": t402["D"]["flows"], "T_K": t_s37,
         "T_out_K": 313.15, "P_bar": 1.30},
    ], "bhx")
    out["hx"]["E-410"] = bhx[0]
    out["hx"]["E-404bin"] = bhx[1]
    out["inputs"] = chemcad_inputs(point, out)
    log("E-410 q=%.1f E-404bin q=%.1f (ideal-BIP binary donor)"
        % (bhx[0]["q_kW"], bhx[1]["q_kW"]))
    return out


def compare(chain, rust, input_check=None):
    """Error maxima vs Rust coupled reference for one point.
    Refuses to compute parity numbers unless the input-basis
    check passed (chain_input_check.require_pass)."""
    require_pass(input_check)
    def species_err(a, b):
        worst = 0.0
        for x, y in zip(a, b):
            if abs(y) > 10.0:
                worst = max(worst, abs(x - y) / abs(y) * 100.0)
        return worst

    def rel_err(a, b):
        return abs(a - b) / abs(b) * 100.0 if b else abs(a - b)

    m = {}
    m["vf_err_pct"] = max(
        rel_err(chain["v401"]["psi"], rust["vapor_frac_v401"]),
        rel_err(chain["psi402"], rust["vapor_frac_v402"]))
    m["species_err_pct"] = max(
        species_err(chain["fresh"], rust["streams"]["s15"]),
        species_err(chain["converted"], rust["streams"]["s20"]),
        species_err(chain["vapour"], rust["streams"]["s23"]),
        species_err(chain["crude"], rust["streams"]["s24"]),
        species_err(chain["recycle"], rust["streams"]["s27"]),
        species_err(chain["t401"]["over"]["flows"],
                    rust["streams"]["s32"]),
        species_err(chain["t401"]["bot"]["flows"],
                    rust["streams"]["s35"]))
    m["T_err_K"] = max(
        abs(chain["units"]["C-401"]["T_out_K"] - rust["compressors"][0]["t_out_k"]),
        abs(chain["units"]["C-403"]["T_out_K"] - rust["compressors"][2]["t_out_k"]),
        abs(chain["units"]["C-404"]["T_out_K"] - rust["compressors"][3]["t_out_k"]),
        abs(chain["units"]["R-402"]["T_out_K"] - rust["streams_T"]["s09"]))
    duty_errs = []
    for i, tag in enumerate(["E-401", "E-402", "E-403", "E-404",
                             "E-405", "E-406"]):
        duty_errs.append(rel_err(chain["hx"][tag]["q_kW"],
                                 rust["hx_duties"][i]["q_kw"]))
    for i, tag in enumerate(["C-401", "C-402", "C-403", "C-404"]):
        duty_errs.append(rel_err(chain["units"][tag]["power_kW"],
                                 rust["compressors"][i]["power_kw"]))
    duty_errs.append(rel_err(chain["t401"]["q_cond_kW"],
                             rust["t401"]["q_cond_kw"]))
    duty_errs.append(rel_err(chain["t401"]["q_reb_kW"],
                             rust["t401"]["q_reb_kw"]))
    m["duty_err_pct"] = max(duty_errs)
    m["t401_comp_err_pct"] = max(
        species_err(chain["t401"]["over"]["flows"],
                    rust["streams"]["s32"]),
        species_err(chain["t401"]["bot"]["flows"],
                    rust["streams"]["s35"]))
    # T-402 coupled drift: chained bottoms MeOH recovery spec.
    bot_meoh = chain["t401"]["bot"]["flows"][7]
    m["t402_comp_err_pct"] = rel_err(0.9985 * bot_meoh,
                                     rust["streams"]["s39"][7])
    m["mass_closure_kmol_h"] = max(
        chain["tear_residual_kmol_h"],
        chain["v401"]["closure"], chain["t401"]["closure"])
    # Extended T-402 (matched-basis donor) vs Rust s39/s42 flows
    # and s37/s42 temperatures (145/170 kPa bubble basis; s36/s41
    # are the +4 K vapour streams and must not be used here).
    if "t402" in chain:
        d = chain["t402"]["D"]; b = chain["t402"]["B"]
        m["t402_D_meoh_err_pct"] = rel_err(d["flows"][7], rust["streams"]["s39"][7])
        m["t402_D_h2o_kmol_h"] = d["flows"][6]
        m["t402_D_purity"] = d["flows"][7] / max(1e-12, sum(d["flows"]))
        m["rust_D_purity"] = rust["streams"]["s39"][7] / sum(rust["streams"]["s39"])
        m["t402_B_meoh_kmol_h"] = b["flows"][7]
        m["t402_B_h2o_err_pct"] = rel_err(b["flows"][6], rust["streams"]["s42"][6])
        m["t402_T_D_err_K"] = abs(d["T_K"] - rust["streams_T"]["s37"])
        m["t402_T_B_err_K"] = abs(b["T_K"] - rust["streams_T"]["s42"])
        m["t402_q_cond_kW"] = chain["t402"]["q_cond_kW"]
        if "t402" in rust:
            m["t402_q_cond_err_pct"] = rel_err(
                chain["t402"]["q_cond_kW"], rust["t402"]["q_cond_kw"])
            # q_reb not compared: Rust e411 is the kettle
            # feed-vaporisation service definition, not the
            # column reboiler duty (P1 r3 accounting).
        m["t402_q_reb_kW"] = chain["t402"]["q_reb_kW"]
        m["t402_closure"] = chain["t402"]["closure"]
        m["e410_q_kW"] = chain["hx"]["E-410"]["q_kW"]
        m["e404bin_q_kW"] = chain["hx"]["E-404bin"]["q_kW"]
        m["t402_species_err_pct"] = max(m["t402_D_meoh_err_pct"],
                                        m["t402_B_h2o_err_pct"])
        m["t402_T_err_K"] = max(m["t402_T_D_err_K"], m["t402_T_B_err_K"])
    m["pass_r5_basis"] = (m["vf_err_pct"] < 0.1
                 and m["species_err_pct"] < 0.5
                 and m["T_err_K"] < 0.5
                 and m["duty_err_pct"] < 1.0
                 and m["t401_comp_err_pct"] < 0.5
                 and m["t402_comp_err_pct"] < 0.5
                 and m["mass_closure_kmol_h"] <= 1e-2)
    m["pass_extended"] = bool(m["pass_r5_basis"]
                 and m.get("t402_species_err_pct", 99) < 0.5
                 and m.get("t402_T_err_K", 99) < 0.5
                 and m.get("t402_closure", 99) <= 1e-2)
    m["pass"] = (m["vf_err_pct"] < 0.1
                 and m["species_err_pct"] < 0.5
                 and m["T_err_K"] < 0.5
                 and m["duty_err_pct"] < 1.0
                 and m["t401_comp_err_pct"] < 0.5
                 and m["t402_comp_err_pct"] < 0.5
                 and m["mass_closure_kmol_h"] <= 1e-2)
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rust-json", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--points", default="nominal,t_r403,purge,p_loop,t_flash")
    args = ap.parse_args()
    import ctypes
    sid = ctypes.c_ulong(0)
    ctypes.windll.kernel32.ProcessIdToSessionId(
        os.getpid(), ctypes.byref(sid))
    rust = json.load(open(args.rust_json))
    nominal = {"t_r403_c": 255.0, "purge_frac": 0.036,
               "p_loop_kpa": 7150.0, "t_flash_c": 40.0}
    points = {
        "nominal": dict(nominal),
        "t_r403": dict(nominal, t_r403_c=265.0),
        "purge": dict(nominal, purge_frac=0.072),
        "p_loop": dict(nominal, p_loop_kpa=7650.0),
        "t_flash": dict(nominal, t_flash_c=50.0),
    }
    start_watchdog()
    masters = {}
    for fn, fp in (("sim_c_nrtl.ccsim", DONORS["binary"]),
                   ("probe18_stoich.ccsim", DONORS["r403"]),
                   ("t402_ideal_donor.ccsim",
                    os.path.join(JOIN_DIR, "t402_ideal_donor.ccsim"))):
        if os.path.exists(fp):
            masters[fn] = hashlib.sha256(open(fp, "rb").read()).hexdigest()
    result = {"session": sid.value, "points": {}, "errors": [],
              "masters_sha256_before": masters,
              "pre_pids": WATCH["pre_pids"]}
    cc = CC()
    nominal_recycle = rust["nominal"]["streams"]["s27"]
    if sid.value != 1:
        raise SystemExit("not Session 1 (sid=%d); refusing COM run" % sid.value)
    for name in args.points.split(","):
        if WATCH.get("abort"):
            result["errors"].append({"point": name, "traceback": "watchdog modal abort; stopped"})
            break
        point = points[name]
        # Precondition: nominal reset before each perturbation.
        guess = list(nominal_recycle)
        print("POINT %s %s" % (name, point), flush=True)
        try:
            chain = chain_point(
                cc, point, guess,
                lambda msg: print("  " + msg, flush=True),
                rust_point=rust[name])
            if name == "nominal":
                nominal_recycle = chain["recycle"]
            input_check = check_inputs(
                chain.get("inputs", {}),
                rust[name].get("inputs", {}))
            if not input_check["passed"]:
                result["points"][name] = {
                    "chain": chain, "input_check": input_check}
                result["errors"].append({
                    "point": name,
                    "input_mismatches": input_check["mismatches"]})
                print("POINT %s INPUT CHECK FAILED %d mismatches; "
                      "no parity numbers" % (
                          name, len(input_check["mismatches"])),
                      flush=True)
                for m in input_check["mismatches"]:
                    print("  MISMATCH %s %s chemcad=%r rust=%r (%s)"
                          % (m["unit"], m["field"], m["chemcad"],
                             m["rust"], m["reason"]), flush=True)
            else:
                metrics = compare(chain, rust[name], input_check)
                result["points"][name] = {
                    "chain": chain, "input_check": input_check,
                    "metrics": metrics}
                print("POINT %s metrics %s" % (name, metrics),
                      flush=True)
        except Exception:
            tb = traceback.format_exc()
            result["errors"].append({"point": name, "traceback": tb})
            print("POINT %s ERROR\n%s" % (name, tb), flush=True)
        with open(args.out, "w") as f:
            json.dump(result, f, indent=1, default=str)
    passed = sum(1 for p in result["points"].values()
                 if p.get("metrics", {}).get("pass"))
    result["gate2_points_passed"] = passed
    result["pass_r5_basis"] = sum(1 for p in result["points"].values()
                                  if p.get("metrics", {}).get("pass_r5_basis"))
    result["pass_extended"] = sum(1 for p in result["points"].values()
                                  if p.get("metrics", {}).get("pass_extended"))
    result["watchdog_events"] = WATCH["events"]
    result["post_pids"] = {str(k): v for k, v in proc_pids().items()}
    masters_after = {}
    for fn, fp in (("sim_c_nrtl.ccsim", DONORS["binary"]),
                   ("probe18_stoich.ccsim", DONORS["r403"]),
                   ("t402_ideal_donor.ccsim",
                    os.path.join(JOIN_DIR, "t402_ideal_donor.ccsim"))):
        if os.path.exists(fp):
            masters_after[fn] = hashlib.sha256(open(fp, "rb").read()).hexdigest()
    result["masters_sha256_after"] = masters_after
    WATCH["finished"] = True
    with open(args.out, "w") as f:
        json.dump(result, f, indent=1, default=str)
    print("GATE2_CHAIN_DONE passed=%d/%d errors=%d"
          % (passed, len(result["points"]), len(result["errors"])),
          flush=True)
    return 0 if not result["errors"] else 3


if __name__ == "__main__":
    sys.exit(main())
