#!/usr/bin/env python3
"""R-403 r3: ONE bounded reversible native KREA pair test.
4 power-law reactions (COhyd fwd/rev with H2 order2 on rev so total
order matches fwd and rate-basis conversion cancels; RWGS fwd/rev
order2 both), scale 1e-6 on forward A (r2-proven convergence scale),
segmented mode3 specified-duty chain = boiling-water wall cooling
discretisation, total duty = nominal VB&F cooled duty -1616038 Btu/h,
front-loaded weights. Session1 + Global mutex, copy-only scratch,
zero Excel, no GUI."""
import ctypes, hashlib, json, os, subprocess, threading, time, traceback, zipfile
BASE = r"C:\ChemCAD-scratch\p1-r3"
os.makedirs(BASE, exist_ok=True)
OUT = os.path.join(BASE, "r403_rev_r3_result.json")
os.environ["TEMP"] = r"C:\ChemCAD-scratch\temp"; os.environ["TMP"] = r"C:\ChemCAD-scratch\temp"
R = {"started": time.strftime("%Y-%m-%dT%H:%M:%S"), "dialog_events": [], "segs": []}
k32 = ctypes.windll.kernel32; user32 = ctypes.windll.user32
def procs():
    out = {}
    try:
        p = subprocess.run(["tasklist.exe","/FO","CSV","/NH"], capture_output=True, text=True, timeout=30)
        for line in p.stdout.splitlines():
            parts = [x.strip('"') for x in line.split('","')]
            if len(parts) >= 2 and parts[0].upper() in ("CCNXT.EXE","EXCEL.EXE"):
                out[int(parts[1].strip('"'))] = parts[0]
    except Exception: pass
    return out
PRE = procs(); R["pre_pids"] = {str(k): v for k,v in PRE.items()}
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
def dump(): json.dump(R, open(OUT,"w"), indent=1, default=str)
# fitted pars: scale 1e-6
A1,E1 = 197.341e-6, 39.042
A2,E2 = 9.29642e9*1e-6, 97.718
A3,E3 = 650200.0, 137.419   # rev COhyd, H2 order 2, eq exact at outlet pH2
A4,E4 = 87.01, 58.033       # rev WGS
R["pars_fit"] = {"501":A1,"502":E1,"511":A2,"512":E2,"521":A3,"522":E3,"531":A4,"532":E4,"20":4}
Q_TOT = -1616038.0
WEIGHTS = [0.25,0.18,0.14,0.11,0.09,0.07,0.06,0.04,0.03,0.03]
R["q_weights"] = WEIGHTS; R["q_total_btu_h"] = Q_TOT
TXT = ("4 2\r\n"
  "%.6e %.6e 0.000000e+00 0.000000e+00 0.000000e+00 1 0 0 0 1\r\n3\r\n"
  "2 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "1 -2.000000e+00 2.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "8 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "%.6e %.6e 0.000000e+00 0.000000e+00 0.000000e+00 1 0 0 0 1\r\n4\r\n"
  "3 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "1 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "2 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "7 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "%.6e %.6e 0.000000e+00 0.000000e+00 0.000000e+00 1 0 0 0 1\r\n3\r\n"
  "8 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "1 2.000000e+00 2.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "2 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "%.6e %.6e 0.000000e+00 0.000000e+00 0.000000e+00 1 0 0 0 1\r\n4\r\n"
  "2 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "7 -1.000000e+00 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "3 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "1 1.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00 0.000000e+00\r\n"
  "0\r\n") % (A1,E1,A2,E2,A3,E3,A4,E4)
R["entry403_text"] = TXT
NPARS = {13:1,42:5,21:1,22:4,23:1,24:0,20:4,
         501:A1,502:E1,511:A2,512:E2,521:A3,522:E3,531:A4,532:E4}
def main():
    sid = ctypes.c_ulong(0); k32.ProcessIdToSessionId(os.getpid(), ctypes.byref(sid))
    R["session_id"] = int(sid.value)
    if sid.value != 1: R["error"] = "not session1"; return
    master = r"C:\ChemCAD-scratch\methanol-masters\r403_krea_pfr_vbf.ccsim"
    R["master_sha256"] = hashlib.sha256(open(master,"rb").read()).hexdigest()
    handle = k32.CreateMutexW(None, False, r"Global\ChemCAD_COM_Mutex")
    wait = k32.WaitForSingleObject(handle, 300000); R["mutex_wait"] = int(wait)
    if wait not in (0,0x80): R["error"] = "mutex"; return
    try:
        import pythoncom, win32com.client
        from win32com.client import VARIANT
        pythoncom.CoInitialize()
        try:
            srv = win32com.client.Dispatch("CHEMCAD.VBServer"); ole = srv._oleobj_
            for n in ("GetStreamInfo","GetUnitOpInfo","SSRunAllUnits"):
                try: srv._FlagAsMethod(n)
                except Exception: pass
            def get_par(ui,pid):
                v = VARIANT(pythoncom.VT_R4|pythoncom.VT_BYREF,0.0)
                ui.GetUnitOpPar(v,pid,1); return float(v.value)
            def read_stream(si,sid_):
                def br(): return VARIANT(pythoncom.VT_R4|pythoncom.VT_BYREF,0.0)
                t,p,vf,h = br(),br(),br(),br()
                f = VARIANT(pythoncom.VT_ARRAY|pythoncom.VT_R4|pythoncom.VT_BYREF,[0.0]*10)
                rc = si.GetStreamByID(sid_,t,p,vf,h,f)
                flows = [float(x) for x in list(f.value)[1:9]] if f.value else []
                return {"rc":int(rc),"T_K":float(t.value)*5.0/9.0,"P_psia":float(p.value),
                        "vf":float(vf.value),"flows_lbmol_h":flows}
            def put_stream(si,sid_,T_R,P_psia,flows,vf=1.0):
                arr=[0.0]+list(flows)+[0.0]
                return si.PutStreamByID(sid_,T_R,P_psia,vf,0.0,
                                        VARIANT(pythoncom.VT_ARRAY|pythoncom.VT_R4,arr))
            def run_all():
                try:
                    return int(srv.SSRunAllUnits()), "SSRunAllUnits"
                except Exception as e:
                    R.setdefault("ssrunall_err", repr(e)[:200])
                    arr = VARIANT(pythoncom.VT_ARRAY|pythoncom.VT_I2,[1])
                    return int(ole.InvokeTypes(21,0,1,(2,0),((12,1),),arr)), "SSRunSelectedUnits_fallback"
            stamp = time.strftime("%H%M%S")
            scratch = os.path.join(BASE,"r403_rev_r3_%s.ccsim"%stamp)
            R["scratch_name"] = os.path.basename(scratch)
            zin = zipfile.ZipFile(master)
            with zipfile.ZipFile(scratch,"w",zipfile.ZIP_DEFLATED) as zo:
                for item in zin.infolist():
                    data = TXT.encode() if item.filename.endswith(".403") else zin.read(item.filename)
                    zo.writestr(item.filename,data)
            R["load_rc"] = int(ole.InvokeTypes(44,0,1,(2,0),((12,1),(12,1)),scratch,0))
            dump()
            if R["load_rc"] != 0: return
            si = srv.GetStreamInfo(); ui = srv.GetUnitOpInfo()
            for o,names in ((si,("GetStreamByID","PutStreamByID")),
                            (ui,("GetUnitOpPar","PutUnitOpPar","GetUnitOpRunTimeErrorCode","GetUnitOpRunTimeErrorStr"))):
                for n in names:
                    try: o._FlagAsMethod(n)
                    except Exception: pass
            feed = read_stream(si,1); R["feed"] = feed
            flows = feed["flows_lbmol_h"]; T_R = 887.67
            ui.PutUnitOpPar(1,29,0.0)
            for pid,val in NPARS.items(): ui.PutUnitOpPar(1,pid,float(val))
            ui.PutUnitOpPar(1,4,3.0)            # specified duty segment
            ui.PutUnitOpPar(1,9,841.61/10.0)    # V ft3 /10
            ui.PutUnitOpPar(1,10,22.965879440307617/10.0)  # L ft /10
            R["pars_readback"] = {str(p):get_par(ui,p) for p in (4,9,10,20,501,502,511,512,521,522,531,532)}
            dump()
            for i,w in enumerate(WEIGHTS):
                put_stream(si,1,T_R,942.745,flows)
                ui.PutUnitOpPar(1,8,Q_TOT*w)
                t0=time.time(); rc,how = run_all()
                out = read_stream(si,2)
                ue = [int(ui.GetUnitOpRunTimeErrorCode(1)),str(ui.GetUnitOpRunTimeErrorStr(1))]
                R["segs"].append({"i":i,"rc":rc,"how":how,"unit_error":ue,
                                  "Q_btu_h":Q_TOT*w,"Tout_K":out["T_K"],
                                  "flows":out["flows_lbmol_h"],"sec":round(time.time()-t0,2)})
                dump(); print(i,rc,ue,out["T_K"],flush=True)
                if rc != 0 or ue[0] != 0: break
                flows = out["flows_lbmol_h"]; T_R = out["T_K"]*1.8
            if R["segs"]:
                R["Tout_K"] = R["segs"][-1]["Tout_K"]
                R["flows_out"] = R["segs"][-1]["flows"]
                R["ssrun_rc"] = R["segs"][-1]["rc"]
            R["close_rc"] = int(ole.InvokeTypes(42,0,1,(2,0),()))
            # reload verify (copy-only scratch integrity + pars)
            R["reload_rc"] = int(ole.InvokeTypes(44,0,1,(2,0),((12,1),(12,1)),scratch,0))
            if R["reload_rc"] == 0:
                si2 = srv.GetStreamInfo(); ui2 = srv.GetUnitOpInfo()
                for o,names in ((si2,("GetStreamByID",)),(ui2,("GetUnitOpPar",))):
                    for n in names:
                        try: o._FlagAsMethod(n)
                        except Exception: pass
                R["reload_feed"] = read_stream(si2,1)
                R["reload_par20"] = get_par(ui2,20)
                R["reload_close_rc"] = int(ole.InvokeTypes(42,0,1,(2,0),()))
            del ole, srv
        finally: pythoncom.CoUninitialize()
    finally:
        k32.ReleaseMutex(handle); k32.CloseHandle(handle)
    R["master_sha256_after"] = hashlib.sha256(open(
        r"C:\ChemCAD-scratch\methanol-masters\r403_krea_pfr_vbf.ccsim","rb").read()).hexdigest()
    R["master_unchanged"] = R["master_sha256_after"] == R["master_sha256"]
if __name__ == "__main__":
    try: main(); R["status"]="DONE"
    except Exception: R["status"]="ERROR"; R["traceback"]=traceback.format_exc()[-1500:]
    stop.set(); R["post_pids"]={str(k):v for k,v in procs().items()}
    R["finished"]=time.strftime("%Y-%m-%dT%H:%M:%S"); dump(); print("DONE")
