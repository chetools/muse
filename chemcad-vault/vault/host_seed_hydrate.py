"""host_seed_hydrate.py — seed + hydrate the vault extractor's scratch inputs.

Runs ON the ChemCAD host (Session 1, pywin32 python). Creates the two
per-turn artefacts host_extract_batch.py consumes:

  --master     a copy-only scratch .ccsim whose component list is the
               batch's IDs, and
  --ppdb-out   the hydrated .ppdb ChemCAD regenerates for that list.

Method (databank.py TURN16 format notes): a .ccsim is a ZIP; its main
XML member carries
<TLK><GeneralInfo NumberOfComponents="N"/><ComponentIDs>...  The main
member is <stem>_run.xml in the documented NXT format, but the shipped
NXT 8.2.1 examples name it plain <stem>.xml and add a <stem>_Last.xml
shadow twin plus economics.xml; seed_master selects the main member by
excluding economics.xml and any *_Last.xml twin, preferring a
*_run.xml candidate when one exists, and fails loudly when the choice
is not unique. Seeding copies a shipped example .ccsim (the donor),
rewrites NumberOfComponents and the ComponentIDs list in that XML,
drops the _Last.xml twin, omits the .ppdb member, and rezips to
--master. Hydration then runs
CHEMCAD.VBServer LoadSim(--master, 0) + SaveSimulation() under the
named mutex Global\\ChemCAD_COM_Mutex (the same mutex the host's
chemcad_mutex_run.py serializes on), after which the regenerated .ppdb
member is extracted from the saved .ccsim to --ppdb-out.

Idempotent: when both outputs already exist it exits 0 doing nothing,
so the wrapper can call it whenever either input is missing.

Usage (host, Session 1):
  python host_seed_hydrate.py --ids 1,2,46,47,48,49,62,98,117 \
      --master C:\\ChemCAD-scratch\\master.ccsim \
      --ppdb-out C:\\ChemCAD-scratch\\master.ppdb
"""
import argparse, json, re, sys, time, zipfile
from pathlib import Path

import win32event

MUTEX_NAME = r"Global\ChemCAD_COM_Mutex"
WAIT_OBJECT_0 = 0
WAIT_ABANDONED = 0x80
DEFAULT_DONOR = (r"C:\ProgramData\Chemstations\CHEMCAD NXT\Examples"
                 r"\Custom Unit Operations"
                 r"\Ethylene glycol and water VBA viscosity example.ccsim")

def stage(name, **kw):
    print(json.dumps({"stage": name, **kw}), flush=True)

def _is_last_twin(name):
    """True for a <stem>_Last.xml shadow member (stale run-state copy)."""
    base = name.lower().rsplit("/", 1)[-1]
    return base.endswith(".xml") and base[:-4].endswith("_last")

def _main_xml_candidates(names):
    """XML members eligible as the main sim XML: every .xml member
    except economics.xml and the *_Last.xml shadow twins."""
    out = []
    for n in names:
        base = n.lower().rsplit("/", 1)[-1]
        if not base.endswith(".xml") or base == "economics.xml":
            continue
        if _is_last_twin(n):
            continue
        out.append(n)
    return out

def seed_master(donor, master, ids):
    """Copy the donor .ccsim to master with the batch's component IDs.

    Rewrites NumberOfComponents and the <ComponentIDs> list in the main
    XML member, drops any *_Last.xml twin, and omits any .ppdb member
    (ChemCAD regenerates it on LoadSim + Save). The main member is the
    unique *_run.xml candidate when one exists, else the single
    remaining XML candidate (the NXT 8.2.1 shipped-example shape);
    anything else fails loudly.
    """
    zin = zipfile.ZipFile(donor)
    names = zin.namelist()
    candidates = _main_xml_candidates(names)
    run_xml = [n for n in candidates if n.lower().endswith("_run.xml")]
    if run_xml:
        if len(run_xml) != 1:
            raise RuntimeError(
                f"donor has {len(run_xml)} *_run.xml members: {names}")
        main_xml = run_xml[0]
    elif len(candidates) == 1:
        main_xml = candidates[0]
    else:
        raise RuntimeError(
            f"donor main-XML selection is ambiguous: "
            f"{len(candidates)} candidates {candidates} among members: {names}")
    xml = zin.read(main_xml).decode("utf-8")
    if "NumberOfComponents" not in xml or "<ComponentIDs>" not in xml:
        raise RuntimeError("donor run XML lacks NumberOfComponents/ComponentIDs")
    xml = re.sub(r'NumberOfComponents="\d+"',
                 f'NumberOfComponents="{len(ids)}"', xml, count=1)
    id_list = "".join(f'<Component ID="{cid}"/>' for cid in ids)
    xml, n = re.subn(r"<ComponentIDs>.*?</ComponentIDs>",
                     f"<ComponentIDs>{id_list}</ComponentIDs>",
                     xml, count=1, flags=re.S)
    if n != 1:
        raise RuntimeError("could not rewrite the ComponentIDs block")
    master.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(master, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            if item.filename.lower().endswith(".ppdb"):
                continue  # omitted: ChemCAD regenerates it on Save
            if _is_last_twin(item.filename):
                continue  # stale shadow of the run state; dropped
            data = xml.encode("utf-8") if item.filename == main_xml \
                else zin.read(item.filename)
            zout.writestr(item, data)
    zin.close()
    stage("seeded", master=str(master), member=main_xml, ids=ids)

def _early_bound_module():
    """gen_py early-bound chemcad.tlb module, shared with the extractor.

    Delegates to host_extract_batch._early_bound_module (the proven
    databank.py turn 15-16 route). Dynamic Dispatch("CHEMCAD.VBServer")
    must NOT be used here: unflagged dynamic dispatch resolves VBServer
    methods to int properties (the _FlagAsMethod problem, databank.py
    turn 14), so srv.LoadSim fails with "'int' object is not callable".
    The import is lazy so the win32-stubbed unit tests and seed_master
    never touch it, and so this file works both as a package module
    (vault.host_seed_hydrate) and as a directly-run host script.
    """
    try:
        from vault.host_extract_batch import _early_bound_module as _mod
    except ImportError:
        from host_extract_batch import _early_bound_module as _mod
    return _mod()

def hydrate(master, ppdb_out, mutex_timeout_s):
    """LoadSim + SaveSimulation under the COM mutex; extract the .ppdb."""
    mutex = win32event.CreateMutex(None, False, MUTEX_NAME)
    try:
        rc = win32event.WaitForSingleObject(mutex, mutex_timeout_s * 1000)
        if rc not in (WAIT_OBJECT_0, WAIT_ABANDONED):
            raise RuntimeError(f"COM mutex wait failed rc={rc}")
        try:
            srv = _early_bound_module().VBServer()
            rc = srv.LoadSim(str(master), 0)
            if rc != 0:
                raise RuntimeError(f"LoadSim rc={rc}")
            try:
                srv.SaveSimulation()
            finally:
                srv.CloseSimulation()
        finally:
            win32event.ReleaseMutex(mutex)
    finally:
        mutex.close()
    stage("hydrated", master=str(master))
    with zipfile.ZipFile(master) as z:
        ppdb = [n for n in z.namelist() if n.lower().endswith(".ppdb")]
        if len(ppdb) != 1:
            raise RuntimeError(f"saved .ccsim has {len(ppdb)} .ppdb members")
        ppdb_out.parent.mkdir(parents=True, exist_ok=True)
        ppdb_out.write_bytes(z.read(ppdb[0]))
    stage("ppdb_extracted", ppdb=str(ppdb_out), member=ppdb[0])

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--ids", required=True,
                    help="comma-separated ChemCAD component IDs")
    ap.add_argument("--master", required=True, help="scratch .ccsim to create")
    ap.add_argument("--ppdb-out", required=True, help="hydrated .ppdb to write")
    ap.add_argument("--donor", default=DEFAULT_DONOR,
                    help="shipped example .ccsim used as the seed donor")
    ap.add_argument("--mutex-timeout-secs", type=int, default=900)
    args = ap.parse_args(argv)
    t0 = time.time()
    master, ppdb_out = Path(args.master), Path(args.ppdb_out)
    if master.exists() and ppdb_out.exists():
        stage("already_present", master=str(master), ppdb=str(ppdb_out))
        return 0
    ids = [int(x) for x in args.ids.split(",") if x.strip()]
    if not master.exists():
        donor = Path(args.donor)
        if not donor.exists():
            raise FileNotFoundError(f"donor .ccsim not found: {donor}")
        seed_master(donor, master, ids)
    if not ppdb_out.exists():
        hydrate(master, ppdb_out, args.mutex_timeout_secs)
    stage("done", elapsed_s=round(time.time() - t0, 1))
    return 0

if __name__ == "__main__":
    sys.exit(main())
