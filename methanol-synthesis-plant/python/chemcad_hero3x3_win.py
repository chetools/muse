r"""Windows-side ChemCAD NXT COM worker for Methanol Synthesis Hero 3x3 parity.

Runs inside interactive Session 1 on the ChemCAD host (serialized via
Global\ChemCAD_COM_Mutex by chemcad_mutex_run.py).
Uses the battle-tested late-bound VARIANT VT_BYREF pattern from
chemcad-python_rust/capture/cc_chain.py.
Never mutates master .ccsim files in C:\ChemCAD-scratch\methanol-masters\.
"""
import ctypes
import gc
import json
import os
import shutil
import time
import traceback

import pythoncom
import win32com.client
from win32com.client import VARIANT

MASTERS_DIR = r"C:\ChemCAD-scratch\methanol-masters"
SCRATCH_DIR = r"C:\ChemCAD-scratch\methanol-parity"
RESULT_PATH = os.path.join(SCRATCH_DIR, "hero3x3_result.json")
DONE_FLAG = os.path.join(SCRATCH_DIR, "hero3x3_done.flag")

BAR_TO_PSIA = 14.503773773
R403_TEMPS_C = [230.0, 270.0, 290.0]
R403_PRESS_BAR = [47.0, 71.5, 85.0]
T402_PRESS_BAR = [1.45, 3.0, 5.0]
T402_REFLUX = [1.45, 3.5, 7.5]


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def progress(done, total, step):
    print(f"@@PROGRESS {json.dumps({'done': done, 'total': total, 'step': step})}", flush=True)


def flag(obj, *names):
    for n in names:
        try:
            obj._FlagAsMethod(n)
        except Exception:
            pass


def c_to_r(tc):
    return (tc + 273.15) * 9.0 / 5.0


def r_to_c(tr):
    return tr * 5.0 / 9.0 - 273.15


def c_to_f(tc):
    return tc * 9.0 / 5.0 + 32.0


def comp_symbol(cid, name):
    by_id = {
        1: "H2",
        2: "CH4",
        46: "N2",
        47: "O2",
        48: "CO",
        49: "CO2",
        62: "H2O",
        117: "CH3OH",
    }
    if cid in by_id:
        return by_id[cid]
    low = (name or "").lower()
    if "methanol" in low:
        return "CH3OH"
    if "water" in low:
        return "H2O"
    if "hydrogen" in low:
        return "H2"
    if "carbon monoxide" in low:
        return "CO"
    if "carbon dioxide" in low:
        return "CO2"
    if "methane" in low:
        return "CH4"
    if "nitrogen" in low:
        return "N2"
    return f"C{cid}"


def get_interfaces(cc):
    sinfo = cc.GetStreamInfo()
    uinfo = cc.GetUnitOpInfo()
    flag(
        sinfo,
        "GetNoOfComponents",
        "GetComponentIDByPosBaseOne",
        "GetComponentNameByPosBaseOne",
        "GetStreamByID",
        "PutStreamByID",
        "ReflashStream",
    )
    flag(uinfo, "GetUnitOpPar", "PutUnitOpPar", "GetUnitOpRunTimeErrorStr")
    return sinfo, uinfo


def get_components(sinfo):
    n = int(sinfo.GetNoOfComponents())
    comps = []
    for p in range(1, n + 1):
        cid = int(sinfo.GetComponentIDByPosBaseOne(p))
        nm = str(sinfo.GetComponentNameByPosBaseOne(p))
        comps.append({"pos": p, "id": cid, "name": nm, "sym": comp_symbol(cid, nm)})
    return comps


def read_stream(sinfo, sid, comps):
    nc = len(comps)
    t = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
    p = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
    vf = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
    h = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
    f = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4 | pythoncom.VT_BYREF, [0.0] * (nc + 2))
    grc = sinfo.GetStreamByID(sid, t, p, vf, h, f)
    raw_arr = list(f.value) if f.value else [0.0] * (nc + 2)
    flows = [float(x) for x in raw_arr[1 : nc + 1]]
    comp_map = {}
    tot = 0.0
    for c, fl in zip(comps, flows):
        tot += fl
        if abs(fl) > 1e-9 or c["sym"] in ("H2", "CO", "CO2", "CH4", "N2", "CH3OH", "H2O"):
            comp_map[c["sym"]] = round(fl, 6)
    tr = float(t.value)
    psia = float(p.value)
    return {
        "rc": int(grc),
        "T_R": round(tr, 4),
        "T_C": round(r_to_c(tr), 4),
        "P_psia": round(psia, 4),
        "P_bar": round(psia / BAR_TO_PSIA, 5),
        "vap_frac": round(float(vf.value), 6),
        "H_BTU_h": round(float(h.value), 2),
        "total_lbmol_h": round(tot, 6),
        "components_lbmol_h": comp_map,
        "raw_arr": [float(x) for x in raw_arr],
    }


def get_unit_par(uinfo, uid, pid):
    v = VARIANT(pythoncom.VT_R4 | pythoncom.VT_BYREF, 0.0)
    uinfo.GetUnitOpPar(v, pid, uid)
    return float(v.value)


def dump_unit_pars(uinfo, uid, max_pid=140):
    pars = {}
    for pid in range(1, max_pid + 1):
        try:
            v = get_unit_par(uinfo, uid, pid)
            if abs(v) > 1e-12:
                pars[pid] = round(v, 6)
        except Exception:
            pass
    return pars


def elemental_closure_r403(s_in, s_out):
    c_in = s_in["components_lbmol_h"]
    c_out = s_out["components_lbmol_h"]
    C_in = c_in.get("CO", 0.0) + c_in.get("CO2", 0.0) + c_in.get("CH4", 0.0) + c_in.get("CH3OH", 0.0)
    C_out = c_out.get("CO", 0.0) + c_out.get("CO2", 0.0) + c_out.get("CH4", 0.0) + c_out.get("CH3OH", 0.0)
    H_in = 2 * c_in.get("H2", 0.0) + 4 * c_in.get("CH4", 0.0) + 4 * c_in.get("CH3OH", 0.0) + 2 * c_in.get("H2O", 0.0)
    H_out = 2 * c_out.get("H2", 0.0) + 4 * c_out.get("CH4", 0.0) + 4 * c_out.get("CH3OH", 0.0) + 2 * c_out.get("H2O", 0.0)
    O_in = c_in.get("CO", 0.0) + 2 * c_in.get("CO2", 0.0) + c_in.get("CH3OH", 0.0) + c_in.get("H2O", 0.0)
    O_out = c_out.get("CO", 0.0) + 2 * c_out.get("CO2", 0.0) + c_out.get("CH3OH", 0.0) + c_out.get("H2O", 0.0)
    N_in = 2 * c_in.get("N2", 0.0)
    N_out = 2 * c_out.get("N2", 0.0)
    return max(abs(C_in - C_out), abs(H_in - H_out), abs(O_in - O_out), abs(N_in - N_out))


def run_r403_grid(cc, done_offset, total_steps):
    master = os.path.join(MASTERS_DIR, "sim_ab_srk.ccsim")
    base_scratch = os.path.join(SCRATCH_DIR, "scratch_ab_base.ccsim")
    shutil.copyfile(master, base_scratch)
    try:
        rc = cc.LoadSim(base_scratch, 0)
        if rc != 0:
            raise RuntimeError(f"sim_ab_srk LoadSim failed rc={rc}")
        rrc = cc.SSRunAllUnits()
        if rrc != 0:
            raise RuntimeError(f"sim_ab_srk baseline SSRunAllUnits failed rc={rrc}")
        si, ui = get_interfaces(cc)
        comps = get_components(si)
        pars = dump_unit_pars(ui, 1, 80)
        s1_base = read_stream(si, 1, comps)
        s2_base = read_stream(si, 2, comps)
        log(f"R-403 baseline pars: {pars}")
        log(f"R-403 baseline S1: T={s1_base['T_C']} C, P={s1_base['P_bar']} bar, tot={s1_base['total_lbmol_h']}")
        log(f"R-403 baseline S2: T={s2_base['T_C']} C, P={s2_base['P_bar']} bar, CH3OH={s2_base['components_lbmol_h'].get('CH3OH')}")
        del si, ui
        cc.CloseSimulation()
    finally:
        if os.path.exists(base_scratch):
            os.remove(base_scratch)

    t_pid = None
    t_scale = None
    p_pid = None
    p_mode = None
    for pid, v in pars.items():
        if abs(v - 977.67) < 2.0:
            t_pid = pid
            t_scale = "R"
        elif abs(v - 518.0) < 2.0 and t_pid is None:
            t_pid = pid
            t_scale = "F"
        elif abs(v - 681.678) < 3.0:
            p_pid = pid
            p_mode = "P_out_psia"
        elif abs(v - 43.5113) < 2.0 or abs(v + 43.5113) < 2.0:
            p_pid = pid
            p_mode = "dP_psia"
    if t_pid is None:
        raise RuntimeError(f"Could not auto-discover R-403 T_pid from pars={pars}")
    log(f"R-403 discovered t_pid={t_pid} ({t_scale}), p_pid={p_pid} ({p_mode})")

    points = []
    idx = 0
    for tc in R403_TEMPS_C:
        for pbar in R403_PRESS_BAR:
            idx += 1
            progress(done_offset + idx, total_steps, f"R-403 SRK ({tc:.0f} C, {pbar:.1f} bar)")
            scratch = os.path.join(SCRATCH_DIR, f"scratch_ab_{int(tc)}C_{int(round(pbar * 10))}dbar.ccsim")
            shutil.copyfile(master, scratch)
            pt = {"T_C_target": tc, "P_bar_target": pbar, "P_psia_target": round(pbar * BAR_TO_PSIA, 4)}
            try:
                rc = cc.LoadSim(scratch, 0)
                if rc != 0:
                    raise RuntimeError(f"LoadSim rc={rc}")
                si, ui = get_interfaces(cc)
                comps = get_components(si)
                t_val = c_to_r(tc) if t_scale == "R" else c_to_f(tc)
                ui.PutUnitOpPar(1, t_pid, float(t_val))
                p_psia = pbar * BAR_TO_PSIA
                s1 = read_stream(si, 1, comps)
                feed_var = VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_R4, s1["raw_arr"])
                if p_mode == "P_out_psia" and p_pid is not None:
                    ui.PutUnitOpPar(1, p_pid, float(p_psia))
                    si.PutStreamByID(1, float(s1["T_R"]), float((pbar + 3.0) * BAR_TO_PSIA), float(s1["vap_frac"]), float(s1["H_BTU_h"]), feed_var)
                else:
                    dp_psia = abs(pars[p_pid]) if p_pid is not None else (3.0 * BAR_TO_PSIA)
                    si.PutStreamByID(1, float(s1["T_R"]), float(p_psia + dp_psia), float(s1["vap_frac"]), float(s1["H_BTU_h"]), feed_var)
                rrc = cc.SSRunAllUnits()
                if rrc != 0:
                    raise RuntimeError(f"SSRunAllUnits rc={rrc}")
                s1_after = read_stream(si, 1, comps)
                s2_after = read_stream(si, 2, comps)
                closure = elemental_closure_r403(s1_after, s2_after)
                cc.SaveSimulation()
                del si, ui
                cc.CloseSimulation()

                rc2 = cc.LoadSim(scratch, 0)
                if rc2 != 0:
                    raise RuntimeError(f"Reload LoadSim rc={rc2}")
                rrc2 = cc.SSRunAllUnits()
                if rrc2 != 0:
                    raise RuntimeError(f"Reload SSRunAllUnits rc={rrc2}")
                si2, _ = get_interfaces(cc)
                s2_reload = read_stream(si2, 2, comps)
                reload_diff = max(
                    abs(s2_reload["components_lbmol_h"].get(k, 0.0) - s2_after["components_lbmol_h"].get(k, 0.0))
                    for k in ("H2", "CO", "CO2", "CH4", "N2", "CH3OH", "H2O")
                )
                del si2
                cc.CloseSimulation()

                s2_clean = {k: v for k, v in s2_after.items() if k != "raw_arr"}
                pt.update({
                    "ss_run_rc": rrc,
                    "reload_rc": rrc2,
                    "elemental_closure_lbmol_h": round(closure, 8),
                    "reload_max_diff_lbmol_h": round(reload_diff, 8),
                    "outlet_stream_2": s2_clean,
                    "pass": (
                        rrc == 0
                        and rrc2 == 0
                        and closure <= 1e-3
                        and reload_diff <= 1e-3
                        and abs(s2_after["T_C"] - tc) <= 0.5
                        and abs(s2_after["P_bar"] - pbar) <= 0.5
                    ),
                })
                log(f"  R-403 ({tc:.0f}C, {pbar:.1f}bar): CH3OH={s2_clean['components_lbmol_h']['CH3OH']:.4f}, T={s2_clean['T_C']:.2f}C, P={s2_clean['P_bar']:.2f}bar, closure={closure:.2e}, pass={pt['pass']}")
            except Exception as ex:
                pt["error"] = str(ex)
                pt["pass"] = False
                log(f"  R-403 ({tc:.0f}C, {pbar:.1f}bar) ERROR: {ex}")
                try:
                    cc.CloseSimulation()
                except Exception:
                    pass
            finally:
                if os.path.exists(scratch):
                    try:
                        os.remove(scratch)
                    except Exception:
                        pass
            points.append(pt)
    return {"discovered": {"t_pid": t_pid, "t_scale": t_scale, "p_pid": p_pid, "p_mode": p_mode, "base_pars": pars}, "points": points}


def run_t402_grid(cc, done_offset, total_steps):
    master = os.path.join(MASTERS_DIR, "sim_c_nrtl.ccsim")
    base_scratch = os.path.join(SCRATCH_DIR, "scratch_c_base.ccsim")
    shutil.copyfile(master, base_scratch)
    try:
        rc = cc.LoadSim(base_scratch, 0)
        if rc != 0:
            raise RuntimeError(f"sim_c_nrtl LoadSim failed rc={rc}")
        rrc = cc.SSRunAllUnits()
        if rrc != 0:
            raise RuntimeError(f"sim_c_nrtl baseline SSRunAllUnits failed rc={rrc}")
        si, ui = get_interfaces(cc)
        comps = get_components(si)
        pars = dump_unit_pars(ui, 1, 140)
        s2_base = read_stream(si, 2, comps)
        s3_base = read_stream(si, 3, comps)
        log(f"T-402 baseline pars: {pars}")
        log(f"T-402 baseline D: x_MeOH={s2_base['components_lbmol_h']['CH3OH']/s2_base['total_lbmol_h']:.6f}, T_top={s2_base['T_C']:.2f}C, T_bot={s3_base['T_C']:.2f}C")
        del si, ui
        cc.CloseSimulation()
    finally:
        if os.path.exists(base_scratch):
            os.remove(base_scratch)

    p_top_pid = None
    r_pid = None
    q_cond_pid = None
    q_reb_pid = None
    for pid, v in pars.items():
        if abs(v - 72.518837) < 0.5 and p_top_pid is None:
            p_top_pid = pid
        elif abs(v - 7.5) < 1e-3 and r_pid is None:
            r_pid = pid
        elif abs(v + 3064630.0) < 50000.0:
            q_cond_pid = pid
        elif abs(v - 3129294.0) < 50000.0:
            q_reb_pid = pid
    if p_top_pid is None or r_pid is None:
        raise RuntimeError(f"Could not auto-discover T-402 P_top_pid ({p_top_pid}) or R_pid ({r_pid}) from pars={pars}")
    log(f"T-402 discovered p_top_pid={p_top_pid}, r_pid={r_pid}, q_cond_pid={q_cond_pid}, q_reb_pid={q_reb_pid}")

    points = []
    idx = 0
    for pbar in T402_PRESS_BAR:
        for R in T402_REFLUX:
            idx += 1
            progress(done_offset + idx, total_steps, f"T-402 NRTL ({pbar:.2f} bar, R={R:.2f})")
            scratch = os.path.join(SCRATCH_DIR, f"scratch_c_{int(round(pbar * 100))}cbar_R{int(round(R * 100))}.ccsim")
            shutil.copyfile(master, scratch)
            pt = {"P_top_bar_target": pbar, "P_top_psia_target": round(pbar * BAR_TO_PSIA, 4), "R_target": R}
            try:
                rc = cc.LoadSim(scratch, 0)
                if rc != 0:
                    raise RuntimeError(f"LoadSim rc={rc}")
                si, ui = get_interfaces(cc)
                comps = get_components(si)
                ui.PutUnitOpPar(1, p_top_pid, float(pbar * BAR_TO_PSIA))
                ui.PutUnitOpPar(1, r_pid, float(R))
                rrc = cc.SSRunAllUnits()
                if rrc != 0:
                    raise RuntimeError(f"SSRunAllUnits rc={rrc}")
                s1 = read_stream(si, 1, comps)
                s2 = read_stream(si, 2, comps)
                s3 = read_stream(si, 3, comps)
                q_cond = get_unit_par(ui, 1, q_cond_pid) if q_cond_pid else None
                q_reb = get_unit_par(ui, 1, q_reb_pid) if q_reb_pid else None
                closure = max(
                    abs(s2["components_lbmol_h"].get(k, 0.0) + s3["components_lbmol_h"].get(k, 0.0) - s1["components_lbmol_h"].get(k, 0.0))
                    for k in ("CH3OH", "H2O")
                )
                cc.SaveSimulation()
                del si, ui
                cc.CloseSimulation()

                rc2 = cc.LoadSim(scratch, 0)
                if rc2 != 0:
                    raise RuntimeError(f"Reload LoadSim rc={rc2}")
                rrc2 = cc.SSRunAllUnits()
                if rrc2 != 0:
                    raise RuntimeError(f"Reload SSRunAllUnits rc={rrc2}")
                si2, _ = get_interfaces(cc)
                s2_rel = read_stream(si2, 2, comps)
                reload_diff = max(
                    abs(s2_rel["components_lbmol_h"].get(k, 0.0) - s2["components_lbmol_h"].get(k, 0.0))
                    for k in ("CH3OH", "H2O")
                )
                del si2
                cc.CloseSimulation()

                x_D = s2["components_lbmol_h"]["CH3OH"] / s2["total_lbmol_h"]
                x_B_h2o = s3["components_lbmol_h"]["H2O"] / s3["total_lbmol_h"]
                pt.update({
                    "ss_run_rc": rrc,
                    "reload_rc": rrc2,
                    "closure_lbmol_h": round(closure, 8),
                    "reload_max_diff_lbmol_h": round(reload_diff, 8),
                    "x_D_CH3OH": round(x_D, 6),
                    "x_B_H2O": round(x_B_h2o, 6),
                    "Q_cond_BTU_h": round(q_cond, 1) if q_cond is not None else None,
                    "Q_reb_BTU_h": round(q_reb, 1) if q_reb is not None else None,
                    "Q_reb_kW": round(q_reb * 0.00029307107, 3) if q_reb is not None else None,
                    "distillate_stream": {k: v for k, v in s2.items() if k != "raw_arr"},
                    "bottoms_stream": {k: v for k, v in s3.items() if k != "raw_arr"},
                    "pass": (rrc == 0 and rrc2 == 0 and closure <= 1e-3 and reload_diff <= 1e-3),
                })
                log(f"  T-402 ({pbar:.2f}bar, R={R:.2f}): x_D={x_D:.6f}, x_B_H2O={x_B_h2o:.6f}, Q_reb={pt['Q_reb_kW']} kW, closure={closure:.2e}, pass={pt['pass']}")
            except Exception as ex:
                pt["error"] = str(ex)
                pt["pass"] = False
                log(f"  T-402 ({pbar:.2f}bar, R={R:.2f}) ERROR: {ex}")
                try:
                    cc.CloseSimulation()
                except Exception:
                    pass
            finally:
                if os.path.exists(scratch):
                    try:
                        os.remove(scratch)
                    except Exception:
                        pass
            points.append(pt)
    return {"discovered": {"p_top_pid": p_top_pid, "r_pid": r_pid, "q_cond_pid": q_cond_pid, "q_reb_pid": q_reb_pid, "base_pars": pars}, "points": points}


def main():
    os.makedirs(SCRATCH_DIR, exist_ok=True)
    if os.path.exists(DONE_FLAG):
        os.remove(DONE_FLAG)
    sid = ctypes.c_ulong(0)
    ctypes.windll.kernel32.ProcessIdToSessionId(os.getpid(), ctypes.byref(sid))
    result = {
        "host": os.environ.get("COMPUTERNAME", "unknown"),
        "session_id": sid.value,
        "started_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    t0 = time.time()
    pythoncom.CoInitialize()
    cc = None
    try:
        progress(0, 18, "Starting ChemCAD VBServer")
        cc = win32com.client.Dispatch("CHEMCAD.VBServer")
        flag(cc, "LoadSim", "CloseSimulation", "SSRunAllUnits", "SaveSimulation", "GetAppVersion", "GetStreamInfo", "GetUnitOpInfo")
        result["chemcad_version"] = cc.GetAppVersion()
        result["r403_srk_3x3"] = run_r403_grid(cc, 0, 18)
        result["t402_nrtl_3x3"] = run_t402_grid(cc, 9, 18)
        r403_pass = sum(1 for p in result["r403_srk_3x3"]["points"] if p.get("pass"))
        t402_pass = sum(1 for p in result["t402_nrtl_3x3"]["points"] if p.get("pass"))
        result["summary"] = {
            "r403_pass": r403_pass,
            "r403_total": len(result["r403_srk_3x3"]["points"]),
            "t402_pass": t402_pass,
            "t402_total": len(result["t402_nrtl_3x3"]["points"]),
            "all_pass": (r403_pass == 9 and t402_pass == 9),
            "elapsed_s": round(time.time() - t0, 1),
        }
        progress(18, 18, f"Done: R-403 {r403_pass}/9, T-402 {t402_pass}/9")
    except Exception:
        result["fatal"] = traceback.format_exc()
        result["summary"] = {"all_pass": False, "elapsed_s": round(time.time() - t0, 1)}
        log("FATAL: " + result["fatal"])
    finally:
        try:
            del cc
        except Exception:
            pass
        gc.collect()
        pythoncom.CoUninitialize()
        with open(RESULT_PATH, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2)
        with open(DONE_FLAG, "w", encoding="utf-8") as f:
            f.write("OK\n" if result.get("summary", {}).get("all_pass") else "FAIL\n")
    return 0 if result.get("summary", {}).get("all_pass") else 1


if __name__ == "__main__":
    raise SystemExit(main())

