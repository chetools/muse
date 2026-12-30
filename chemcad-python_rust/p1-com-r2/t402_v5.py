#!/usr/bin/env python3
"""T-402 v2 discriminating variants: hydrated vs ideal at low stages/RR,
ike=10 local NRTL, bip_set=1. Session1 mutex watchdog copy-only."""
import ctypes, hashlib, json, os, shutil, subprocess, threading, time
import traceback, zipfile
import xml.etree.ElementTree as ET
BASE = r"C:\ChemCAD-scratch\p1-com-r2"
OUT = os.path.join(BASE, "t402_v5_result.json")
os.environ["TEMP"] = r"C:\ChemCAD-scratch\temp"; os.environ["TMP"] = r"C:\ChemCAD-scratch\temp"
R = {"started": time.strftime("%Y-%m-%dT%H:%M:%S"), "dialog_events": [], "cases": []}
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
def patch_misc(src, dst, attrs):
    z = zipfile.ZipFile(src); names = z.namelist()
    main = [n for n in names if n.lower().endswith(".xml")
            and "economics" not in n.lower() and "_last" not in n.lower()][0]
    root = ET.fromstring(z.read(main))
    for u in root.iter("UnitOp"):
        for ch in u:
            if ch.tag == "misc":
                for k, v in attrs.items(): ch.set(k, v)
    new = ET.tostring(root, xml_declaration=True, encoding="UTF-8")
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zo:
        for item in z.infolist():
            zo.writestr(item.filename, new if item.filename == main else z.read(item.filename))
HYD = r"C:\ChemCAD-scratch\p1-com-r2\t402_hyd_r2_204703.ccsim"
IDEAL = r"C:\ChemCAD-scratch\join\t402_ideal_donor.ccsim"
CASES = [
    ("ethyl_hyd_disc", "ETHYL", None, dict(stages=10, feed_stage=5, rr=0.5)),
    ("ethyl_hyd_nom", "ETHYL", None, dict(stages=60, feed_stage=40, rr=1.55)),
]
EX = r"C:\Users\carlo\Documents\My Simulations\Examples NXT-1.2.1\Distillation and absorption"
DONORS = {"ETHYL": os.path.join(EX, "Reactive distillation - ethyl acetate.ccsim"),
          "ETOH": os.path.join(EX, "Azeotropic distillation of EtOH with entrainer.ccsim")}
def build_binary(donor, out):
    z = zipfile.ZipFile(donor); names = z.namelist()
    main = [n for n in names if n.lower().endswith(".xml")
            and "economics" not in n.lower() and "_last" not in n.lower()
            and "upconvert" not in n.lower()][0]
    root = ET.fromstring(z.read(main))
    for e in root.iter():
        if e.tag == "GeneralInfo": e.set("NumberOfComponents", "2")
        if e.tag == "ComponentIDs":
            for ch in list(e): e.remove(ch)
            for cid in (117, 62):
                c = ET.SubElement(e, "Component"); c.set("ID", str(cid))
        if e.tag == "Components":
            items = list(e)
            if items:
                import copy as _copy
                tmpl = _copy.deepcopy(items[0])
                for it in items: e.remove(it)
                for i in range(2):
                    it = _copy.deepcopy(items[i] if i < len(items) else tmpl)
                    it.set("key", str(i)); e.append(it)
    new = ET.tostring(root, xml_declaration=True, encoding="UTF-8")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zo:
        for item in z.infolist():
            if item.filename.lower().endswith(".ppdb"): continue
            zo.writestr(item.filename, new if item.filename == main else z.read(item.filename))

def main():
    sid = ctypes.c_ulong(0); k32.ProcessIdToSessionId(os.getpid(), ctypes.byref(sid))
    R["session_id"] = int(sid.value)
    if sid.value != 1: R["error"] = "not session1"; return
    handle = k32.CreateMutexW(None, False, r"Global\ChemCAD_COM_Mutex")
    wait = k32.WaitForSingleObject(handle, 300000); R["mutex_wait"] = int(wait)
    if wait not in (0, 0x80): R["error"] = "mutex"; return
    try:
        import pythoncom, win32com.client
        from win32com.client import VARIANT
        pythoncom.CoInitialize()
        try:
            srv = win32com.client.Dispatch("CHEMCAD.VBServer"); ole = srv._oleobj_
            for n in ("GetStreamInfo", "GetUnitOpInfo", "SSRunSelectedUnits"):
                try: srv._FlagAsMethod(n)
                except Exception: pass
            stamp = time.strftime("%H%M%S")
            for name, src, attrs, spec in CASES:
                job = {"name": name, "spec": spec, "attrs": attrs}
                scratch = os.path.join(BASE, "v2_%s_%s.ccsim" % (name, stamp))
                try:
                    build_binary(DONORS[src], scratch)
                    job["hyd_load_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0), ((12, 1), (12, 1)), scratch, 0))
                    if job["hyd_load_rc"] == 0:
                        job["hyd_save_rc"] = int(ole.InvokeTypes(41, 0, 1, (2, 0), ()))
                    job["hyd_close_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
                    job["load_rc"] = int(ole.InvokeTypes(44, 0, 1, (2, 0),
                                                         ((12, 1), (12, 1)), scratch, 0))
                    if job["load_rc"] == 0:
                        si = srv.GetStreamInfo(); ui = srv.GetUnitOpInfo()
                        for o, names in ((si, ("GetStreamByID", "PutStreamByID")),
                                         (ui, ("GetUnitOpPar", "PutUnitOpPar",
                                               "GetUnitOpRunTimeErrorCode",
                                               "GetUnitOpRunTimeErrorStr"))):
                            for n in names:
                                try: o._FlagAsMethod(n)
                                except Exception: pass
                        feed = [1200.058, 72.004]
                        arr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4,
                                      [0.0] + [f * LB for f in feed])
                        si.PutStreamByID(1, 355.514 * 1.8, 157.5 / PSI, 0.0, 0.0, arr)
                        zarr = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4, [0.0, 0.0, 0.0])
                        try: si.PutStreamByID(2, 355.514 * 1.8, 157.5 / PSI, 0.0, 0.0, zarr)
                        except Exception: pass
                        try: si.PutStreamByID(9, 355.514 * 1.8, 157.5 / PSI, 0.0, 0.0, zarr)
                        except Exception: pass
                        pars = {2: spec["stages"], 3: spec["feed_stage"], 8: 0,
                                10: 1, 11: spec["rr"], 13: 4, 14: 73.804 * LB,
                                32: 0.79308685, 33: 0.79308685,
                                34: 157.5 / PSI, 24: 0, 25: 0, 55: 0, 52: 0, 4: spec["feed_stage"] + 1}
                        for pid, val in pars.items():
                            ui.PutUnitOpPar(1, pid, float(val))
                        job["run_rc"] = int(srv.SSRunSelectedUnits(
                            VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_I2, [1])))
                        job["unit_error"] = [int(ui.GetUnitOpRunTimeErrorCode(1)),
                                             str(ui.GetUnitOpRunTimeErrorStr(1))]
                        def read(stid):
                            def br(): return VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
                            t, p, vf, h = br(), br(), br(), br()
                            f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4 | pythoncom.VT_BYREF, [0.0] * 4)
                            si.GetStreamByID(stid, t, p, vf, h, f)
                            return {"T_K": float(t.value) / 1.8,
                                    "flows": [float(v) / LB for v in list(f.value)[1:3]]}
                        job["D"] = read(3); job["B"] = read(4); job["S2"] = read(2)
                        def gp(pid):
                            v = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
                            ui.GetUnitOpPar(v, pid, 1); return float(v.value)
                        job["q_cond_kW"] = gp(38) * 0.00029307107
                        job["q_reb_kW"] = gp(39) * 0.00029307107
                        job["close_rc"] = int(ole.InvokeTypes(42, 0, 1, (2, 0), ()))
                except Exception:
                    job["error"] = traceback.format_exc()[-1200:]
                R["cases"].append(job); dump()
                print(name, job.get("load_rc"), job.get("run_rc"),
                      job.get("D"), job.get("B"), flush=True)
            del ole, srv
        finally: pythoncom.CoUninitialize()
    finally:
        k32.ReleaseMutex(handle); k32.CloseHandle(handle)
if __name__ == "__main__":
    try: main(); R["status"] = "DONE"
    except Exception: R["status"] = "ERROR"; R["traceback"] = traceback.format_exc()[-1500:]
    stop.set(); R["post_pids"] = {str(k): v for k, v in procs().items()}
    R["finished"] = time.strftime("%Y-%m-%dT%H:%M:%S"); dump(); print("DONE")
