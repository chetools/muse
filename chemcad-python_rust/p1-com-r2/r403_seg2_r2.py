#!/usr/bin/env python3
"""R-403 native Standard (no Excel) scaling + cooled/segmented probe.
Session1 mutex watchdog copy-only."""
import ctypes, glob, hashlib, json, os, shutil, subprocess, threading, time, traceback
BASE = r"C:\ChemCAD-scratch\p1-com-r2"
OUT = os.path.join(BASE, "r403_seg2_result.json")
os.environ["TEMP"] = r"C:\ChemCAD-scratch\temp"; os.environ["TMP"] = r"C:\ChemCAD-scratch\temp"
R = {"started": time.strftime("%Y-%m-%dT%H:%M:%S"), "dialog_events": [], "cases": []}
k32 = ctypes.windll.kernel32; user32 = ctypes.windll.user32
def procs():
    out = {}
    try:
        p = subprocess.run(["tasklist.exe", "/FO", "CSV", "/NH"], capture_output=True, text=True, timeout=30)
        for line in p.stdout.splitlines():
            parts = [x.strip('"') for x in line.split('","')]
            if len(parts) >= 2 and parts[0].upper() in ("CCNXT.EXE", "EXCEL.EXE"):
                out[int(parts[1].strip('"'))] = parts[0]
    except Exception: pass
    return out
PRE = procs(); R["pre_pids"] = {str(k): v for k, v in PRE.items()}
stop = threading.Event()
def watchdog():
    pre = set(PRE.keys())
    while not stop.wait(2):
        try:
            def cb(hwnd, _):
                if not user32.IsWindowVisible(hwnd): return True
                cls = ctypes.create_unicode_buffer(256)
                user32.GetClassNameW(hwnd, cls, 256)
                if cls.value != "#32770": return True
                pid = ctypes.c_ulong(0)
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                if pid.value in pre or pid.value == os.getpid(): return True
                if int(pid.value) in procs():
                    R["dialog_events"].append(int(pid.value))
                    h = k32.OpenProcess(1, False, pid.value)
                    if h: k32.TerminateProcess(h, 1); k32.CloseHandle(h)
                return True
            user32.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)(cb), 0)
        except Exception: pass
threading.Thread(target=watchdog, daemon=True).start()
def dump(): json.dump(R, open(OUT, "w"), indent=1, default=str)
NPARS = {13: 1, 42: 5, 21: 1, 22: 4, 23: 1, 24: 0,
         501: 197.341, 502: 39.042, 511: 9296420000.0, 512: 97.718}
def main():
    sid = ctypes.c_ulong(0); k32.ProcessIdToSessionId(os.getpid(), ctypes.byref(sid))
    R["session_id"] = int(sid.value)
    if sid.value != 1: R["error"] = "not session1"; return
    donors = sorted(glob.glob(r"C:\ChemCAD-scratch\work\laneA3_r403\donors\*.ccsim"))
    R["donor_names"] = [os.path.basename(d) for d in donors]
    master = r"C:\ChemCAD-scratch\methanol-masters\r403_krea_pfr_vbf.ccsim"
    R["master_sha256"] = hashlib.sha256(open(master, "rb").read()).hexdigest()
    # .403 stoich entry scalars
    import zipfile
    z = zipfile.ZipFile(master)
    for n in z.namelist():
        if n.endswith(".403"):
            data = z.read(n)
            R["entry403"] = {"name": n, "bytes": len(data),
                             "sha256": hashlib.sha256(data).hexdigest(),
                             "text": data.decode("utf-8", "replace")[:2000]}
    handle = k32.CreateMutexW(None, False, r"Global\ChemCAD_COM_Mutex")
    wait = k32.WaitForSingleObject(handle, 300000); R["mutex_wait"] = int(wait)
    if wait not in (0, 0x80): R["error"] = "mutex"; return
    try:
        import pythoncom, win32com.client
        from win32com.client import VARIANT
        pythoncom.CoInitialize()
        try:
            srv = win32com.client.Dispatch("CHEMCAD.VBServer"); ole = srv._oleobj_
            for n in ("GetStreamInfo", "GetUnitOpInfo"):
                try: srv._FlagAsMethod(n)
                except Exception: pass
            def get_par(ui, pid):
                v = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
                ui.GetUnitOpPar(v, pid, 1); return float(v.value)
            def read_stream(si, sid_):
                def br(): return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
                t, p, vf, h = br(), br(), br(), br()
                f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4 | pythoncom.VT_BYREF, [0.0] * 10)
                rc = si.GetStreamByID(sid_, t, p, vf, h, f)
                flows = [float(x) for x in list(f.value)[1:9]] if f.value else []
                return {"rc": int(rc), "T_K": float(t.value) * 5.0 / 9.0,
                        "P_psia": float(p.value), "vf": float(vf.value),
                        "flows_lbmol_h": flows}
            def put_stream(si, sid_, T_R, P_psia, flows, vf=1.0):
                arr = [0.0] + list(flows) + [0.0]
                return si.PutStreamByID(sid_, T_R, P_psia, vf, 0.0,
                                        VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4, arr))
            def run_unit():
                arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_I2, [1])
                return int(ole.InvokeTypes(21, 0, 1, (2, 0), ((12, 1),), arr))
            stamp = time.strftime("%H%M%S")
            def one_case(name, scale, mode, extra=None, donor=None):
                job = {"name": name, "scale": scale, "mode": mode}
                src = donor or master
                scratch = os.path.join(BASE, "r403_%s_%s.ccsim" % (name, stamp))
                try:
                    # .403 surgery: native stoich+orders, copy-only scratch
                    import zipfile as _zf
                    txt = ("2 2\r\n"
                           "1.973410e+02 3.904200e+01 0.000000e+00 0.000000e+00 0.000000e+00 1 0 0 0 1\r\n"
                           "3\r\n"
                           "2 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
                           "1 -2.000000e+00 2.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
                           "8 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
                           "9.296420e+09 9.771800e+01 0.000000e+00 0.000000e+00 0.000000e+00 1 0 0 0 1\r\n"
                           "4\r\n"
                           "3 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
                           "1 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
                           "2 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
                           "7 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
                           "0\r\n")
                    zin = _zf.ZipFile(src)
                    with _zf.ZipFile(scratch, "w", _zf.ZIP_DEFLATED) as zo:
                        for item in zin.infolist():
                            data = txt.encode() if item.filename.endswith(".403") else zin.read(item.filename)
                            zo.writestr(item.filename, data)
                    job["load_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0),
                                                         ((12, 1), (12, 1)), scratch, 0))
                    if job["load_rc"] != 0:
                        R["cases"].append(job); dump(); return job
                    si = srv.GetStreamInfo(); ui = srv.GetUnitOpInfo()
                    for o, names in ((si, ("GetStreamByID", "PutStreamByID")),
                                     (ui, ("GetUnitOpPar", "PutUnitOpPar",
                                           "GetUnitOpRunTimeErrorCode",
                                           "GetUnitOpRunTimeErrorStr"))):
                        for n in names:
                            try: o._FlagAsMethod(n)
                            except Exception: pass
                    job["feed"] = read_stream(si, 1)
                    job["pars_before"] = {str(p): get_par(ui, p) for p in
                                          (4, 7, 9, 10, 20, 25, 29, 501, 502, 511, 512)}
                    ui.PutUnitOpPar(1, 29, 0.0)
                    for pid, val in NPARS.items():
                        v = val * scale if pid in (501, 511) else val
                        ui.PutUnitOpPar(1, pid, float(v))
                    ui.PutUnitOpPar(1, 4, float(mode))
                    if mode == 1:
                        ui.PutUnitOpPar(1, 7, 942.21)
                    if extra:
                        for pid, val in extra.items():
                            ui.PutUnitOpPar(1, int(pid), float(val))
                    if mode == 5:
                        for pid, val in {30: 1, 49: 1, 50: 9, 51: 10, 25: 70.446}.items():
                            ui.PutUnitOpPar(1, pid, float(val))
                        flows = [0.0] * 8; flows[6] = 5000.0
                        try:
                            job["util_put_rc"] = int(put_stream(si, 9, 942.21, 580.0, flows, vf=0.0))
                        except Exception as e:
                            job["util_put_err"] = repr(e)[:200]
                    t0 = time.time(); job["run_rc"] = run_unit()
                    job["run_sec"] = round(time.time() - t0, 2)
                    job["unit_error"] = [int(ui.GetUnitOpRunTimeErrorCode(1)),
                                         str(ui.GetUnitOpRunTimeErrorStr(1))]
                    job["out"] = read_stream(si, 2)
                    job["pars_after"] = {str(p): get_par(ui, p) for p in (4, 7, 8, 9, 10)}
                    job["close_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
                except Exception:
                    job["error"] = traceback.format_exc()[-1000:]
                R["cases"].append(job); dump()
                print(name, job.get("load_rc"), job.get("run_rc"),
                      job.get("unit_error"), job.get("out", {}).get("T_K"), flush=True)
                return job
            converged = []
            for scale in (1e-7,):
                j = one_case("iso_s%g" % scale, scale, 1)
                if j.get("run_rc") == 0 and j.get("unit_error", [1])[0] == 0:
                    converged.append(scale)
            R["converged_scales"] = converged
            if converged:
                s = converged[0]
                surg = [d for d in donors if "nat5" in d]
                one_case("mode5_cooled", s, 5, donor=surg[0] if surg else None)
                # segmented chain: 10x mode3 specified-duty, feed chaining, one load
                job = {"name": "seg_chain10", "scale": s}
                scratch = os.path.join(BASE, "r403_segchain_%s.ccsim" % stamp)
                try:
                    import zipfile as _zf
                    txt = open(os.path.join(BASE, "seg403.txt")).read() if os.path.exists(os.path.join(BASE, "seg403.txt")) else None
                    # reuse surgery by copying a converged scratch if present else master+txt from one_case pattern
                    srcs = sorted(glob.glob(os.path.join(BASE, "r403_iso_*_%s.ccsim" % stamp)))
                    shutil.copyfile(srcs[0] if srcs else master, scratch)
                    job["load_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0), ((12, 1), (12, 1)), scratch, 0))
                    si = srv.GetStreamInfo(); ui = srv.GetUnitOpInfo()
                    for o, names in ((si, ("GetStreamByID", "PutStreamByID")),
                                     (ui, ("GetUnitOpPar", "PutUnitOpPar", "GetUnitOpRunTimeErrorCode", "GetUnitOpRunTimeErrorStr"))):
                        for n in names:
                            try: o._FlagAsMethod(n)
                            except Exception: pass
                    feed = read_stream(si, 1); flows = feed["flows_lbmol_h"]; T_R = 887.67
                    ui.PutUnitOpPar(1, 29, 0.0)
                    for pid, val in NPARS.items():
                        v = val * s if pid in (501, 511) else val
                        ui.PutUnitOpPar(1, pid, float(v))
                    ui.PutUnitOpPar(1, 4, 3.0)
                    ui.PutUnitOpPar(1, 9, 841.61 / 10); ui.PutUnitOpPar(1, 10, 22.9659 / 10)
                    segs = []
                    for i in range(10):
                        put_stream(si, 1, T_R, 942.745, flows)
                        ui.PutUnitOpPar(1, 8, -50000.0)
                        rc = run_unit(); out = read_stream(si, 2)
                        ue = [int(ui.GetUnitOpRunTimeErrorCode(1)), str(ui.GetUnitOpRunTimeErrorStr(1))]
                        segs.append({"i": i, "rc": rc, "unit_error": ue, "Tout_K": out["T_K"], "flows": out["flows_lbmol_h"]})
                        if rc != 0: break
                        flows = out["flows_lbmol_h"]; T_R = out["T_K"] * 1.8
                    job["segs"] = segs
                    job["Tout_K"] = segs[-1]["Tout_K"] if segs else None
                    job["Tpeak_K"] = max(x["Tout_K"] for x in segs) if segs else None
                    job["flows_out"] = flows
                    job["close_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
                except Exception:
                    job["error"] = traceback.format_exc()[-1000:]
                R["cases"].append(job); dump()
                print("seg_chain10", job.get("Tout_K"), job.get("Tpeak_K"), flush=True)
            del ole, srv
        finally: pythoncom.CoUninitialize()
    finally:
        k32.ReleaseMutex(handle); k32.CloseHandle(handle)
    R["master_sha256_after"] = hashlib.sha256(open(
        r"C:\ChemCAD-scratch\methanol-masters\r403_krea_pfr_vbf.ccsim", "rb").read()).hexdigest()
    R["master_unchanged"] = R["master_sha256_after"] == R["master_sha256"]
if __name__ == "__main__":
    try: main(); R["status"] = "DONE"
    except Exception: R["status"] = "ERROR"; R["traceback"] = traceback.format_exc()[-1500:]
    stop.set(); R["post_pids"] = {str(k): v for k, v in procs().items()}
    R["finished"] = time.strftime("%Y-%m-%dT%H:%M:%S"); dump(); print("DONE")
