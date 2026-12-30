#!/usr/bin/env python3
"""Join PutBIP probe, lg Session1. Mode tlb: zero-launch type-lib
inspection only. Mode putbip: one PutBIP variant + VLE alpha check
(+ T-402 nominal only if alpha moves), mutex, watchdog kills only
spawned, TEMP redirect, copy-only scratch, unique UR n/a (no Excel)."""
import ctypes, ctypes.wintypes as wt, hashlib, json, os, shutil, subprocess
import sys, threading, time, traceback
MODE = sys.argv[1] if len(sys.argv) > 1 else "tlb"
BASE = r"C:\ChemCAD-scratch\work4060"
OUT = os.path.join(BASE, "savebip2_result.json")
os.makedirs(BASE, exist_ok=True); os.makedirs(r"C:\ChemCAD-scratch\temp", exist_ok=True)
os.environ["TEMP"] = r"C:\ChemCAD-scratch\temp"; os.environ["TMP"] = r"C:\ChemCAD-scratch\temp"
R = {"mode": MODE, "started": time.strftime("%Y-%m-%dT%H:%M:%S"), "dialog_events": []}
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
    def kill_pid(pid):
        h = k32.OpenProcess(0x0001, False, pid)
        if h:
            k32.TerminateProcess(h, 1); k32.CloseHandle(h); return True
        return False
    def cb(hwnd, _):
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
            names = procs()
            ev = {"pid": int(pid.value), "proc": names.get(int(pid.value)),
                  "text": joined[:400], "pre_existing_owner": pid.value in pre}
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
                ev["killed_spawned"] = [p for p in names if p not in pre and kill_pid(p)]
            elif ev["proc"]:
                ev["killed_spawned"] = kill_pid(int(pid.value))
            R["dialog_events"].append(ev)
        return True
    while not stop_watch.wait(2):
        try:
            CB = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            user32.EnumWindows(CB(cb), 0)
        except Exception:
            pass
threading.Thread(target=watchdog, daemon=True).start()

def tlb_inspect():
    import pythoncom
    path = r"C:\Program Files (x86)\Chemstations\CHEMCAD NXT\chemcad.tlb"
    R["tlb_path"] = path
    tl = pythoncom.LoadTypeLib(path)
    n = tl.GetTypeInfoCount(); R["type_info_count"] = n
    hits = []
    for i in range(n):
        ti = tl.GetTypeInfo(i)
        name = tl.GetDocumentation(i)[0]
        attr = ti.GetTypeAttr()
        # typekind 4 = interface, 5 = dispinterface
        if attr.typekind not in (4, 5):
            continue
        methods = []
        for f in range(attr.cFuncs):
            fd = ti.GetFuncDesc(f)
            fname = ti.GetNames(fd.memid)[0]
            if any(k in fname for k in ("BIP", "CompPP", "PPData", "KValue", "Flash")) \
               or "PPData" in name or "VBServer" in name:
                params = [str(a) for a in fd.args]
                methods.append({"name": fname, "memid": int(fd.memid),
                                "invkind": int(fd.invkind),
                                "params": params,
                                "ret": str(fd.rettype)})
        if methods or "PPData" in name:
            hits.append({"interface": name, "typekind": int(attr.typekind),
                         "guid": str(attr.iid), "methods": methods})
    R["tlb_hits"] = hits
    print(json.dumps(hits)[:4000], flush=True)

def main():
    sid = ctypes.c_ulong(0); k32.ProcessIdToSessionId(os.getpid(), ctypes.byref(sid))
    R["session_id"] = int(sid.value)
    if sid.value != 1:
        R["error"] = "not session1"; return
    tlb_inspect()
    if MODE == "tlb":
        return
    # putbip mode filled after TLB inspection (see PUTBIP_CALL below)
    handle = k32.CreateMutexW(None, False, r"Global\ChemCAD_COM_Mutex")
    wait = k32.WaitForSingleObject(handle, 180000); R["mutex_wait"] = int(wait)
    if wait not in (0, 0x80):
        R["error"] = "mutex %s" % wait; return
    try:
        putbip_run()
    finally:
        k32.ReleaseMutex(handle); k32.CloseHandle(handle)

# Dortmund/Aspen MeOH(117)-H2O(62) NRTL: tau12=-0.693+172.987/T,
# tau21=2.7322-617.269/T, alpha=0.3 (Lane A3 sourced).
BIP_VALS = [-0.693, 172.987, 0.0, 2.7322, -617.269, 0.0, 0.0, 0.0, 0.3]

def putbip_run():
    import pythoncom, win32com.client
    from win32com.client import VARIANT
    pythoncom.CoInitialize()
    try:
        srv = win32com.client.Dispatch("CHEMCAD.VBServer"); ole = srv._oleobj_
        R["pids_after_dispatch"] = {str(k): v for k, v in procs().items()}
        donor = os.path.join(BASE, r"laneB_scratch\laneB_t402_scds.ccsim")
        scratch = os.path.join(BASE, "savebip_scratch_%d.ccsim" % int(time.time())); R["scratch"]=scratch; R["donor_sha256"]=hashlib.sha256(open(donor,"rb").read()).hexdigest()
        shutil.copyfile(donor, scratch)
        R["loadsim_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0),
                                              ((12, 1), (12, 1)), scratch, 0))
        if R["loadsim_rc"] != 0:
            return
        for n in ("GetStreamInfo", "GetUnitOpInfo", "GetCompPPData",
                  "GetPPData", "GetFlash", "SSRunSelectedUnits"):
            try: srv._FlagAsMethod(n)
            except Exception: pass
        pp = None
        for getter in ("GetCompPPData", "GetPPData"):
            try:
                pp = getattr(srv, getter)()
                R["pp_getter"] = getter; break
            except Exception as e:
                R.setdefault("pp_getter_errors", {})[getter] = repr(e)[:300]
        if pp is None:
            R["verdict"] = "BLOCKED no PPData object via server getters"
            return
        for n in ("PutBIP", "GetBIP", "GetNoComponents", "PutData"):
            try: pp._FlagAsMethod(n)
            except Exception: pass
        try:
            R["pp_ncomp"] = int(pp.GetNoComponents())
        except Exception as e:
            R["pp_ncomp_err"] = repr(e)[:200]
        # ONE PutBIP variant; argument form set from TLB inspection.
        R["putbip_attempt"] = PUTBIP_FORM
        try:
            if PUTBIP_FORM == "id_id_method_array":
                arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, BIP_VALS)
                R["putbip_rc"] = int(pp.PutBIP(117, 62, 10, arr))
            elif PUTBIP_FORM == "pos_pos_method_array":
                arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, BIP_VALS)
                R["putbip_rc"] = int(pp.PutBIP(1, 2, 10, arr))
            elif PUTBIP_FORM == "id_id_array":
                arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R8, BIP_VALS)
                R["putbip_rc"] = int(pp.PutBIP(117, 62, arr))
            else:
                R["verdict"] = "BLOCKED unknown PutBIP form " + PUTBIP_FORM
                return
        except Exception as e:
            R["putbip_error"] = repr(e)[:500]
            R["verdict"] = "FAIL PutBIP call raised; one variant, stop"
            return
        R["vle_before_save"] = vle_check(srv)
        # SaveBIP (memid 11, void) + SaveSimulation (41) + Close (42)
        try:
            pp._FlagAsMethod("SaveBIP")
            R["savebip_ret"] = str(pp.SaveBIP())
        except Exception as e:
            R["savebip_err"] = repr(e)[:400]
        try:
            R["savesim_rc"] = int(ole.InvokeTypes(41, 0, 1, (2, 0), ()))
        except Exception as e:
            R["savesim_err"] = repr(e)[:400]
        try:
            R["close1_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
        except Exception as e:
            R["close1_err"] = repr(e)[:400]
        import zipfile
        try:
            z=zipfile.ZipFile(scratch)
            R["scratch_zip"]={i.filename:i.file_size for i in z.infolist()}
        except Exception as e:
            R["scratch_zip_err"]=repr(e)[:300]
        R["scratch_size"]=os.path.getsize(scratch)
        # fresh reload of saved scratch
        R["reload_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0), ((12, 1), (12, 1)), scratch, 0))
        if R["reload_rc"]==0:
            R["vle_after_reload"] = vle_check(srv)
            try:
                pp2=srv.GetCompPPData(); pp2._FlagAsMethod("PutBIP")
                from win32com.client import VARIANT as _V
                R["putbip2_rc"]=int(pp2.PutBIP(117,62,_V(pythoncom.VT_ARRAY|pythoncom.VT_R8,BIP_VALS)))
            except Exception as e: R["putbip2_err"]=repr(e)[:300]
            R["t402_1575"] = t402_nominal(srv, ole, 157.5)
            R["t402_150"] = t402_nominal(srv, ole, 150.0)
            # reload verify again
            try: R["close2_rc"]=int(ole.InvokeTypes(42,0,1,(2,0),()))
            except Exception as e: R["close2_err"]=repr(e)[:200]
            R["reload2_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0), ((12, 1), (12, 1)), scratch, 0))
            if R["reload2_rc"]==0:
                R["t402_150_reload2"] = t402_nominal(srv, ole, 150.0)
        R["verdict"]="savebip+reload done"
        try:
            R["close_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
        except Exception as e:
            R["close_err"] = repr(e)[:200]
    finally:
        pythoncom.CoUninitialize()

PUTBIP_FORM = "id_id_array"

def vle_check(srv):
    import pythoncom
    from win32com.client import VARIANT
    fl = srv.GetFlash()
    for n in ("DefineFeedStream", "CalculateTPFlash", "GetVaporStream",
              "GetLiquidStream", "GetMoleVaporFraction"):
        try: fl._FlagAsMethod(n)
        except Exception: pass
    out = {}
    for x in (0.99, 0.50, 0.05):
        # bubble search: bisect T at 157.5 kPa for psi=0.001 via TP flash
        feed = [100.0 * x, 100.0 * (1 - x)]  # MeOH, H2O kmol/h
        arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4,
                      [0.0] + [f * LB for f in feed])
        lo, hi = 320.0, 400.0
        for _ in range(28):
            mid = 0.5 * (lo + hi)
            fl.DefineFeedStream(mid * 1.8, 157.5 / PSI, 0.0, arr)
            fl.CalculateTPFlash(mid * 1.8, 157.5 / PSI)
            psi = float(fl.GetMoleVaporFraction())
            if psi < 0.001:
                lo = mid
            else:
                hi = mid
        T = 0.5 * (lo + hi)
        fl.DefineFeedStream(T * 1.8, 157.5 / PSI, 0.0, arr)
        fl.CalculateTPFlash(T * 1.8, 157.5 / PSI)
        psi = float(fl.GetMoleVaporFraction())
        def get_stream(getter):
            def br(): return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
            t, p, h, r = br(), br(), br(), br()
            f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4 | pythoncom.VT_BYREF,
                        [0.0] * 6)
            getter(t, p, h, r, f)
            return [float(v) / LB for v in list(f.value)[1:3]]
        vap = get_stream(fl.GetVaporStream)
        liq = get_stream(fl.GetLiquidStream)
        y = vap[0] / max(1e-12, sum(vap)); xl = liq[0] / max(1e-12, sum(liq))
        alpha = (y / max(1e-12, 1 - y)) / (xl / max(1e-12, 1 - xl))
        out[str(x)] = {"T_K": T, "psi": psi, "y_meoh": y, "x_meoh_liq": xl,
                       "alpha": alpha}
        print("VLE x=%s T=%.3f alpha=%.4f" % (x, T, alpha), flush=True)
    return out

def t402_nominal(srv, ole, pkpa=157.5):
    import pythoncom
    from win32com.client import VARIANT
    si = srv.GetStreamInfo(); ui = srv.GetUnitOpInfo()
    for o, names in ((si, ("GetStreamByID", "PutStreamByID")),
                     (ui, ("GetUnitOpPar", "PutUnitOpPar",
                           "GetUnitOpRunTimeErrorCode", "GetUnitOpRunTimeErrorStr"))):
        for n in names:
            try: o._FlagAsMethod(n)
            except Exception: pass
    feed = [1217.8112400898412, 73.06867440539047]
    arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4,
                  [0.0] + [f * LB for f in feed])
    si.PutStreamByID(1, 356.639641655816 * 1.8, pkpa / PSI, 0.0, 0.0, arr)
    pars = {2: 60, 3: 40, 8: 0, 10: 1, 11: 1.55, 13: 4, 14: 74.89539126552518 * LB,
            32: 0.79308685, 33: 0.79308685, 34: pkpa / PSI, 24: 0, 25: 0, 55: 0}
    for pid, val in pars.items():
        ui.PutUnitOpPar(1, pid, float(val))
    try: srv._FlagAsMethod("SSRunAllUnits")
    except Exception: pass
    run_rc = int(srv.SSRunAllUnits())
    def read(sid):
        def br(): return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
        t, p, vf, h = br(), br(), br(), br()
        f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4 | pythoncom.VT_BYREF,
                    [0.0] * 4)
        si.GetStreamByID(sid, t, p, vf, h, f)
        return {"T_K": float(t.value) / 1.8, "vf": float(vf.value),
                "flows_meoh_h2o": [float(v) / LB for v in list(f.value)[1:3]]}
    def get_par(pid):
        v = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
        ui.GetUnitOpPar(v, pid, 1); return float(v.value)
    return {"run_rc": run_rc,
            "unit_error": [int(ui.GetUnitOpRunTimeErrorCode(1)),
                           str(ui.GetUnitOpRunTimeErrorStr(1))],
            "D": read(2), "B": read(3),
            "q_cond_kW": get_par(38) * 0.00029307107,
            "q_reb_kW": get_par(39) * 0.00029307107}

if __name__ == "__main__":
    try:
        main(); R["status"] = "DONE"
    except Exception:
        R["status"] = "ERROR"; R["traceback"] = traceback.format_exc()[-1500:]
    stop_watch.set()
    R["post_pids"] = {str(k): v for k, v in procs().items()}
    R["finished"] = time.strftime("%Y-%m-%dT%H:%M:%S")
    json.dump(R, open(OUT, "w"), indent=1, default=str)
    print("DONE")
