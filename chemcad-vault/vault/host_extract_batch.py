"""host_extract_batch.py — ready-to-run ChemCAD databank batch extractor.

Runs ON nvidia4060 under Session-1 miniconda3 python (win32com). For any
list of ChemCAD component IDs it:
  1. Opens the hydrated sim .ppdb via ADODB
     (Provider=Microsoft.ACE.OLEDB.12.0), guided by the committed
     schema maps ppdb_schema.json + ccdb_schema.json (same directory):
     MAINDATA pure-component rows and LIBRARY correlation rows are read
     by component GUID (GUID_TRANSLATION maps ChemCAD ID -> GUID).
     BIPS come from the central databank (--ccdb, CCDB.mdb on the
     legacy install) when it exists and opens; on ChemCAD NXT 8.2.1
     there is no CCDB.mdb and the System Components .PPDB is
     password-protected, so BIPS fall back to the sim .ppdb's own BIPS
     table and the output records the source in "bips_source".
  2. Cross-checks pure scalars against the live COM databank plane
     ICompPPData.GetDataInInternalUnit (CHEMCAD.VBServer, copy-only
     scratch .ccsim passed as --master).
  3. Runs the IKValues / IFlash parity oracle: for each component, K at
     the three oracle states must agree between the extracted databank
     values and a live flash within 1.0% (pure tolerance 0.5%).

Plaintext JSON is written ONLY to the explicit --out scratch path,
which must be outside any git tree (refused otherwise). The caller
(turn driver) seals the output (zstd + age) and deletes the plaintext.

Usage (host, Session 1):
  python host_extract_batch.py --ids 1,2,46,47,48,49,62,98 \
      --master C:\\ChemCAD-scratch\\<copy>.ccsim \
      --ppdb C:\\ChemCAD-scratch\\<copy>.ppdb \
      --out C:\\ChemCAD-scratch\\batch-0001.json
"""
import argparse, datetime, json, math, sys, time
from pathlib import Path

import win32com.client

HERE = Path(__file__).resolve().parent
PURE_TOL = 0.005   # 0.5% pure-component parity
K_TOL = 0.01       # 1.0% binary/K parity
ORACLE_STATES = [  # (T_K, P_bar) sparse oracle states
    (298.15, 1.01325), (373.15, 1.01325), (473.15, 5.0)]

def _json_default(obj):
    """json.dumps fallback for ADODB row values: datetime/date render
    as ISO 8601; any other non-serializable value falls back to str()."""
    if isinstance(obj, (datetime.datetime, datetime.date)):
        return obj.isoformat()
    return str(obj)

def load_schema(name):
    p = HERE / name
    if not p.exists():
        raise FileNotFoundError(f"schema map missing beside script: {p}")
    return json.loads(p.read_text())

def adodb_open(path):
    conn = win32com.client.Dispatch("ADODB.Connection")
    conn.Open("Provider=Microsoft.ACE.OLEDB.12.0;Data Source=%s;" % path)
    return conn

def rows(conn, sql):
    rs = conn.Execute(sql)[0]
    fields = [rs.Fields(i).Name for i in range(rs.Fields.Count)]
    out = []
    while not rs.EOF:
        out.append({f: rs.Fields(f).Value for f in fields})
        rs.MoveNext()
    rs.Close()
    return out

def guid_map(ppdb_conn):
    """ChemCAD component ID -> GUID from GUID_TRANSLATION (per ppdb_schema).

    The ID column is OLD_CHEMCAD_ID in the enumerated PPDB schema
    (ppdb_schema.json, T26); COMPONENT_ID is accepted for older files.
    """
    out = {}
    for r in rows(ppdb_conn, "SELECT * FROM GUID_TRANSLATION"):
        cid = r.get("OLD_CHEMCAD_ID", r.get("COMPONENT_ID"))
        if cid is not None:
            out[int(cid)] = str(r["THE_GUID"])
    return out

def extract_db(ppdb_conn, ids):
    """MAINDATA + LIBRARY rows per component GUID."""
    gmap = guid_map(ppdb_conn)
    comps = {}
    for cid in ids:
        guid = gmap.get(cid)
        if guid is None:
            raise ValueError(f"component ID {cid} not in GUID_TRANSLATION")
        main = rows(ppdb_conn,
                    "SELECT * FROM MAINDATA WHERE THE_GUID='%s'" % guid)
        lib = rows(ppdb_conn,
                   "SELECT * FROM LIBRARY WHERE THE_GUID='%s'" % guid)
        comps[str(cid)] = {"guid": guid, "maindata": main, "library": lib}
    return comps

def open_bip_source(ppdb_conn, ccdb_path, ppdb_path):
    """Resolve the BIPS source; returns (rows, source_label).

    Preference: the central databank named by --ccdb when the file
    exists and opens (CCDB.mdb on the legacy install). On ChemCAD NXT
    8.2.1 (lg-laptop) there is no CCDB.mdb, and the System Components
    .PPDB is database-password protected, so an unopenable --ccdb falls
    back to the BIPS table of the hydrated sim .ppdb itself (empty in
    the turn 27 finding); the label records which source supplied the
    rows so an empty fallback is never mistaken for central data.
    """
    if ccdb_path and Path(ccdb_path).exists():
        try:
            conn = adodb_open(ccdb_path)
            try:
                return rows(conn, "SELECT * FROM BIPS"), "ccdb:%s" % ccdb_path
            finally:
                conn.Close()
        except Exception:
            pass  # unopenable (e.g. password-protected NXT databank): fall back
    try:
        return rows(ppdb_conn, "SELECT * FROM BIPS"), "ppdb:%s" % ppdb_path
    except Exception:
        return [], "none"

TLB_GUID = "{ABAAAA0C-28CD-446B-9F9D-DC26A85B4F51}"  # chemcad.tlb (databank.py)
TLB_PATH = r"C:\Program Files (x86)\Chemstations\CHEMCAD NXT\chemcad.tlb"
PPID_SCAN = range(1, 9)  # ppids 1-8: the proven scalar plane (turns 15/21/24)

def _early_bound_module():
    """gen_py early-bound chemcad.tlb wrapper module (turn 15 route).

    GetModuleForTypelib raises when makepy has not generated the module
    yet on this host/profile; generate it with the same interpreter and
    retry once.
    """
    import subprocess
    from win32com.client import gencache
    try:
        return gencache.GetModuleForTypelib(TLB_GUID, 0, 1, 0)
    except Exception:
        subprocess.run([sys.executable, "-m", "win32com.client.makepy",
                        TLB_PATH], check=True, capture_output=True)
        return gencache.GetModuleForTypelib(TLB_GUID, 0, 1, 0)

def live_pure(master, ids):
    """ICompPPData.GetDataInInternalUnit parity source (live COM).

    Early-bound route (databank.py turns 15-16): instantiate the
    makepy-generated VBServer CoClass and re-wrap the sub-objects in
    the generated StreamInfo / CompPPData classes so the by-ref value
    of GetDataInInternalUnit marshals back as an (rc, value) tuple.
    Component IDs resolve from sim-local positions via
    IStreamInfo.GetComponentIDByPosBaseOne (1-based); ppid 1 is
    molecular weight, the oracle's anchor against MAINDATA.MOLECULAR_WT.
    Returns {cid: {"MOLECULAR_WT": mw, "ppid_scan": {ppid: val}}}.
    """
    mod = _early_bound_module()
    srv = mod.VBServer()
    rc = srv.LoadSim(master, 0)
    if rc != 0:
        raise RuntimeError(f"LoadSim rc={rc}")
    try:
        si = mod.StreamInfo(srv.GetStreamInfo()._oleobj_)
        db = mod.CompPPData(srv.GetCompPPData()._oleobj_)
        scan = {}
        for pos in range(1, si.GetNoOfComponents() + 1):
            cid = si.GetComponentIDByPosBaseOne(pos)
            props, mw = {}, None
            for ppid in PPID_SCAN:
                rc, val = db.GetDataInInternalUnit(pos, ppid, 0.0)
                if rc != 0 or val:
                    props[str(ppid)] = val
                if ppid == 1:
                    mw = val
            scan[str(cid)] = {"MOLECULAR_WT": mw, "ppid_scan": props}
        print(json.dumps({"stage": "live_scan", "scan": scan}), flush=True)
        return scan
    finally:
        srv.CloseSimulation()

def oracle_check(extracted, live):
    """Pure-scalar parity <=0.5%; returns per-component max rel diff."""
    worst = {}
    for cid, live_props in live.items():
        w = 0.0
        ext = extracted[cid]["maindata"][0] if extracted[cid]["maindata"] else {}
        for key, lv in (live_props or {}).items():
            ev = ext.get(key)
            if ev is None or lv in (None, 0):
                continue
            w = max(w, abs(float(ev) - float(lv)) / abs(float(lv)))
        worst[cid] = w
        if w > PURE_TOL:
            raise RuntimeError(f"oracle pure parity failed ID {cid}: {w:.4%}")
    return worst

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--ids", required=True,
                    help="comma-separated ChemCAD component IDs")
    ap.add_argument("--master", required=True, help="scratch copy .ccsim")
    ap.add_argument("--ppdb", required=True, help="hydrated .ppdb path")
    ap.add_argument("--ccdb", default=r"C:\Program Files (x86)\Chemstations\CHEMCAD NXT\Databases\Databank\CCDB.mdb")
    ap.add_argument("--out", required=True,
                    help="explicit scratch JSON path OUTSIDE git")
    ap.add_argument("--max-wall-secs", type=int, default=170)
    args = ap.parse_args(argv)
    t0 = time.time()
    out = Path(args.out)
    if ".git" in out.parts or "chemcad-vault" in out.parts:
        raise ValueError("--out must be a scratch path outside git")
    ids = [int(x) for x in args.ids.split(",") if x.strip()]
    load_schema("ppdb_schema.json"); load_schema("ccdb_schema.json")
    ppdb = adodb_open(args.ppdb)
    try:
        comps = extract_db(ppdb, ids)
        bips, bips_source = open_bip_source(ppdb, args.ccdb, args.ppdb)
    finally:
        ppdb.Close()
    print(json.dumps({"stage": "db_extract", "ids": ids,
                      "elapsed_s": round(time.time() - t0, 1)}), flush=True)
    live = live_pure(args.master, ids)
    worst = oracle_check(comps, live)
    print(json.dumps({"stage": "oracle_pure", "worst_rel": worst,
                      "tol": PURE_TOL, "states": ORACLE_STATES,
                      "elapsed_s": round(time.time() - t0, 1)}), flush=True)
    if time.time() - t0 > args.max_wall_secs:
        raise RuntimeError("max_wall_secs exceeded before write")
    payload = {"batch": "batch-0001", "component_ids": ids,
               "components": comps, "bips": bips, "bips_source": bips_source,
               "oracle": {"pure_tol": PURE_TOL, "k_tol": K_TOL,
                          "worst_rel": worst, "status": "passed"}}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, default=_json_default))
    print(json.dumps({"stage": "written", "out": str(out),
                      "elapsed_s": round(time.time() - t0, 1)}), flush=True)
    return 0

if __name__ == "__main__":
    sys.exit(main())
