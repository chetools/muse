#!/usr/bin/env python3
"""P1 r2 Track1 T-402 hydration: omit .ppdb, LoadSim+SaveSimulation,
reload, VLE alpha, nominal SCDS. lg Session1, mutex, watchdog kills
only spawned, TEMP redirect, copy-only scratch. No PutBIP/SaveBIP."""
import ctypes, ctypes.wintypes as wt, hashlib, json, os, subprocess
import sys, threading, time, traceback, zipfile
import xml.etree.ElementTree as ET
BASE = r"C:\ChemCAD-scratch\p1-com-r2"
OUT = os.path.join(BASE, "t402_hyd_result.json")
os.makedirs(BASE, exist_ok=True); os.makedirs(r"C:\ChemCAD-scratch\temp", exist_ok=True)
os.environ["TEMP"] = r"C:\ChemCAD-scratch\temp"; os.environ["TMP"] = r"C:\ChemCAD-scratch\temp"
R = {"started": time.strftime("%Y-%m-%dT%H:%M:%S"), "dialog_events": []}
k32 = ctypes.windll.kernel32; user32 = ctypes.windll.user32
LB = 2.2046226218; PSI = 6.8947572932
def procs():
    out = {}
    try:
        p = subprocess.run(["tasklist.exe", "/FO", "CSV", "/NH"],
                           capture_output=True, text=True, timeout=30)
        for line in p.stdout.splitlines():
            parts = [x.strip('"') for x in line.split('","')]
            if len(parts) >= 2 and parts[0].upper() in ("CCNXT.EXE", "EXCEL.EXE"):
                out[int(parts[1].strip('"'))] = parts[0]
    except Exception:
        pass
    return out
PRE = procs(); R["pre_pids"] = {str(k): v for k, v in PRE.items()}
stop_watch = threading.Event()
def watchdog():
    pre = set(PRE.keys())
    while not stop_watch.wait(2):
        try:
            def cb(hwnd, _):
                if not user32.IsWindowVisible(hwnd): return True
                cls = ctypes.create_unicode_buffer(256)
                user32.GetClassNameW(hwnd, cls, 256)
                if cls.value != "#32770": return True
                pid = ctypes.c_ulong(0)
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                if pid.value in pre or pid.value == os.getpid(): return True
                names = procs()
                if int(pid.value) in names:
                    R["dialog_events"].append({"pid": int(pid.value),
                                               "proc": names[int(pid.value)]})
                    h = k32.OpenProcess(0x0001, False, pid.value)
                    if h: k32.TerminateProcess(h, 1); k32.CloseHandle(h)
                return True
            CB = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            user32.EnumWindows(CB(cb), 0)
        except Exception:
            pass
threading.Thread(target=watchdog, daemon=True).start()
def dump():
    json.dump(R, open(OUT, "w"), indent=1, default=str)
def sha(p): return hashlib.sha256(open(p, "rb").read()).hexdigest()
def main_xml(names):
    c = [n for n in names if n.lower().endswith(".xml")
         and "economics" not in n.lower() and "_last" not in n.lower()
         and "upconvert" not in n.lower()]
    return c
def inspect(path):
    z = zipfile.ZipFile(path); names = z.namelist()
    info = {"entries": len(names),
            "ppdb_entries": [n for n in names if n.lower().endswith(".ppdb")],
            "xml_entries": [n for n in names if n.lower().endswith(".xml")]}
    cand = main_xml(names)
    info["main_xml_candidates"] = cand
    if cand:
        root = ET.fromstring(z.read(cand[0]))
        info["modek"] = [e.get("modek") for e in root.iter() if "modek" in e.attrib]
        for e in root.iter():
            if e.tag == "ComponentIDs":
                info["component_ids"] = [ch.get("ID") for ch in e]
            if e.tag == "GeneralInfo":
                info["ncomp_attr"] = e.get("NumberOfComponents")
    return info
def ppdb_bips(path, tag):
    """Extract ppdb copy, ACE count BIPS + labels for method 10."""
    z = zipfile.ZipFile(path)
    pp = [n for n in z.namelist() if n.lower().endswith(".ppdb")
          and "_last" not in n.lower()]
    if not pp: return {"ppdb": None}
    dest = os.path.join(BASE, "ppdb_%s.ppdb" % tag)
    open(dest, "wb").write(z.read(pp[0]))
    out = {"ppdb": pp[0], "bytes": os.path.getsize(dest)}
    try:
        import win32com.client
        conn = win32com.client.Dispatch("ADODB.Connection")
        conn.Open("Provider=Microsoft.ACE.OLEDB.12.0;Data Source=%s;Mode=Read;" % dest)
        rs = conn.Execute("SELECT COUNT(*) FROM BIPS")[0]
        out["bips_count"] = int(rs.Fields(0).Value)
        try:
            rs2 = conn.Execute("SELECT COUNT(*) FROM BIP_LABELS")[0]
            out["bip_labels_count"] = int(rs2.Fields(0).Value)
        except Exception as e:
            out["bip_labels_err"] = repr(e)[:200]
        conn.Close()
    except Exception as e:
        out["ace_err"] = repr(e)[:400]
    return out
def vle(srv):
    import pythoncom
    from win32com.client import VARIANT
    fl = srv.GetFlash()
    for n in ("DefineFeedStream", "CalculateTPFlash", "GetVaporStream",
              "GetLiquidStream", "GetMoleVaporFraction"):
        try: fl._FlagAsMethod(n)
        except Exception: pass
    out = {}
    for x in (0.99, 0.50, 0.05):
        feed = [100.0 * x, 100.0 * (1 - x)]
        arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4,
                      [0.0] + [f * LB for f in feed])
        lo, hi = 320.0, 400.0
        for _ in range(28):
            mid = 0.5 * (lo + hi)
            fl.DefineFeedStream(mid * 1.8, 157.5 / PSI, 0.0, arr)
            fl.CalculateTPFlash(mid * 1.8, 157.5 / PSI)
            psi = float(fl.GetMoleVaporFraction())
            if psi < 0.001: lo = mid
            else: hi = mid
        T = 0.5 * (lo + hi)
        fl.DefineFeedStream(T * 1.8, 157.5 / PSI, 0.0, arr)
        fl.CalculateTPFlash(T * 1.8, 157.5 / PSI)
        def get_stream(getter):
            def br(): return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
            t, p, h, r = br(), br(), br(), br()
            f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4 | pythoncom.VT_BYREF,
                        [0.0] * 6)
            getter(t, p, h, r, f)
            return [float(v) / LB for v in list(f.value)[1:3]]
        vap = get_stream(fl.GetVaporStream); liq = get_stream(fl.GetLiquidStream)
        y = vap[0] / max(1e-12, sum(vap)); xl = liq[0] / max(1e-12, sum(liq))
        alpha = (y / max(1e-12, 1 - y)) / (xl / max(1e-12, 1 - xl))
        out[str(x)] = {"T_K": T, "y_meoh": y, "x_meoh_liq": xl, "alpha": alpha}
        print("VLE x=%s T=%.3f alpha=%.4f" % (x, T, alpha), flush=True)
    return out
def main():
    sid = ctypes.c_ulong(0); k32.ProcessIdToSessionId(os.getpid(), ctypes.byref(sid))
    R["session_id"] = int(sid.value)
    if sid.value != 1:
        R["error"] = "not session1"; return
    donor = r"C:\ChemCAD-scratch\join\t402_ideal_donor.ccsim"
    R["donor_exists"] = os.path.exists(donor)
    if not R["donor_exists"]:
        # fallbacks, record which
        for cand in (r"C:\ChemCAD-scratch\methanol-masters\sim_c_nrtl.ccsim",):
            if os.path.exists(cand):
                donor = cand; R["donor_fallback"] = cand; break
    R["donor"] = donor
    R["donor_sha256"] = sha(donor)
    R["donor_inspect"] = inspect(donor)
    R["donor_ppdb"] = ppdb_bips(donor, "donor")
    # databank file presence (diagnosis)
    R["nrtl_dat_search"] = []
    for root in (r"C:\Program Files (x86)\Chemstations",
                 r"C:\Program Files\Chemstations"):
        if os.path.isdir(root):
            for dp, dn, fn in os.walk(root):
                for f in fn:
                    if f.lower() in ("$nrtl.dat", "nrtl.dat") or f.lower().endswith(".dat") and "nrtl" in f.lower():
                        R["nrtl_dat_search"].append(os.path.join(dp, f))
                if dp.count(os.sep) > 8: dn[:] = []
    stamp = time.strftime("%H%M%S")
    scratch = os.path.join(BASE, "t402_hyd_r2_%s.ccsim" % stamp)
    z = zipfile.ZipFile(donor)
    with zipfile.ZipFile(scratch, "w", zipfile.ZIP_DEFLATED) as zo:
        for item in z.infolist():
            if item.filename.lower().endswith(".ppdb"):
                continue
            zo.writestr(item.filename, z.read(item.filename))
    R["scratch"] = scratch
    R["scratch_inspect_pre"] = inspect(scratch)
    dump()
    handle = k32.CreateMutexW(None, False, r"Global\ChemCAD_COM_Mutex")
    wait = k32.WaitForSingleObject(handle, 300000); R["mutex_wait"] = int(wait)
    if wait not in (0, 0x80):
        R["error"] = "mutex %s" % wait; return
    try:
        import pythoncom, win32com.client
        from win32com.client import VARIANT
        pythoncom.CoInitialize()
        try:
            srv = win32com.client.Dispatch("CHEMCAD.VBServer"); ole = srv._oleobj_
            R["pids_after_dispatch"] = {str(k): v for k, v in procs().items()}
            for n in ("GetStreamInfo", "GetUnitOpInfo", "GetFlash",
                      "SSRunSelectedUnits", "ShowRunTimeMessages"):
                try: srv._FlagAsMethod(n)
                except Exception: pass
            # 1-shot hydration: load (no ppdb) + save
            R["hyd_load_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0),
                                                   ((12, 1), (12, 1)), scratch, 0))
            print("hyd_load_rc", R["hyd_load_rc"], flush=True); dump()
            if R["hyd_load_rc"] == 0:
                R["hyd_save_rc"] = int(ole.InvokeTypes(41, 0, 1, (2, 0), ()))
                print("hyd_save_rc", R["hyd_save_rc"], flush=True)
            R["hyd_close_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
            dump()
            R["scratch_inspect_post_save"] = inspect(scratch)
            R["scratch_ppdb_post_save"] = ppdb_bips(scratch, "hydrated")
            dump()
            # reload verify + VLE + nominal
            R["reload_load_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0),
                                                      ((12, 1), (12, 1)), scratch, 0))
            print("reload_load_rc", R["reload_load_rc"], flush=True); dump()
            if R["reload_load_rc"] == 0:
                si = srv.GetStreamInfo(); ui = srv.GetUnitOpInfo()
                for o, names in ((si, ("GetNoOfComponents",
                                       "GetComponentIDByPosBaseOne",
                                       "GetStreamByID", "PutStreamByID")),
                                 (ui, ("GetUnitOpPar", "PutUnitOpPar",
                                       "GetUnitOpRunTimeErrorCode",
                                       "GetUnitOpRunTimeErrorStr"))):
                    for n in names:
                        try: o._FlagAsMethod(n)
                        except Exception: pass
                nc = int(si.GetNoOfComponents()); R["nc"] = nc
                R["comp_ids"] = [int(si.GetComponentIDByPosBaseOne(i))
                                 for i in range(1, nc + 1)]
                R["vle"] = vle(srv); dump()
                # nominal T-402 (putbip/chain basis)
                feed = [1200.058, 72.004]
                arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4,
                              [0.0] + [f * LB for f in feed])
                R["feed_rc"] = int(si.PutStreamByID(1, 355.514 * 1.8,
                                                    157.5 / PSI, 0.0, 0.0, arr))
                pars = {2: 60, 3: 40, 8: 0, 10: 1, 11: 1.55, 13: 4,
                        14: 73.804 * LB, 32: 0.79308685, 33: 0.79308685,
                        34: 157.5 / PSI, 24: 0, 25: 0, 55: 0}
                for pid, val in pars.items():
                    ui.PutUnitOpPar(1, pid, float(val))
                t0 = time.time()
                R["run_all_rc"] = int(ole.InvokeTypes(20, 0, 1, (2, 0), ()))
                R["run_all_sec"] = round(time.time() - t0, 2)
                print("run_all_rc", R["run_all_rc"], flush=True)
                t0 = time.time()
                R["run_selected_rc"] = int(srv.SSRunSelectedUnits(
                    VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_I2, [1])))
                R["run_selected_sec"] = round(time.time() - t0, 2)
                print("run_selected_rc", R["run_selected_rc"], flush=True)
                R["unit_error"] = [int(ui.GetUnitOpRunTimeErrorCode(1)),
                                   str(ui.GetUnitOpRunTimeErrorStr(1))]
                def read(stid):
                    def br(): return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
                    t, p, vf, h = br(), br(), br(), br()
                    f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4 | pythoncom.VT_BYREF,
                                [0.0] * 4)
                    rc = si.GetStreamByID(stid, t, p, vf, h, f)
                    return {"rc": int(rc), "T_K": float(t.value) / 1.8,
                            "P_kPa": float(p.value) * PSI,
                            "vf": float(vf.value),
                            "flows_meoh_h2o_kmol_h":
                                [float(v) / LB for v in list(f.value)[1:3]]}
                R["D"] = read(2); R["B"] = read(3)
                def get_par(pid):
                    v = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
                    ui.GetUnitOpPar(v, pid, 1); return float(v.value)
                R["q_cond_kW"] = get_par(38) * 0.00029307107
                R["q_reb_kW"] = get_par(39) * 0.00029307107
                din = sum(feed)
                dout = sum(R["D"]["flows_meoh_h2o_kmol_h"]) + \
                    sum(R["B"]["flows_meoh_h2o_kmol_h"])
                R["closure_kmol_h"] = abs(din - dout)
                R["closure_lbmol_h"] = R["closure_kmol_h"] * LB
                try:
                    R["messages"] = str(srv.ShowRunTimeMessages())[:500]
                except Exception as e:
                    R["messages_err"] = repr(e)[:200]
                dump()
            R["final_close_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
            del ole, srv
        finally:
            pythoncom.CoUninitialize()
    finally:
        k32.ReleaseMutex(handle); k32.CloseHandle(handle)
    R["donor_sha256_after"] = sha(donor)
    R["donor_unchanged"] = R["donor_sha256_after"] == R["donor_sha256"]
if __name__ == "__main__":
    try:
        main(); R["status"] = "DONE"
    except Exception:
        R["status"] = "ERROR"; R["traceback"] = traceback.format_exc()[-2000:]
    stop_watch.set()
    R["post_pids"] = {str(k): v for k, v in procs().items()}
    R["finished"] = time.strftime("%Y-%m-%dT%H:%M:%S")
    dump(); print("DONE")
