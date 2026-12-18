"""seed_master donor-format tests (no ChemCAD host needed).

The win32 modules host_seed_hydrate imports at module level are stubbed
so seed_master can be exercised anywhere. Runnable with pytest or
standalone: python3 tests/test_seed_hydrate.py"""
import sys, tempfile, types, zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

for _name in ("win32com", "win32com.client", "win32event"):
    sys.modules.setdefault(_name, types.ModuleType(_name))

import inspect

import vault.host_seed_hydrate as hsh
from vault.host_seed_hydrate import seed_master

TLK = ('<TLK><GeneralInfo NumberOfComponents="2"/>'
       '<ComponentIDs><Component ID="62"/><Component ID="117"/>'
       '</ComponentIDs></TLK>')

def _donor(path, members):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in members.items():
            z.writestr(name, data)
    return path

def _names(path):
    with zipfile.ZipFile(path) as z:
        return z.namelist()

def _read(path, member):
    with zipfile.ZipFile(path) as z:
        return z.read(member).decode("utf-8")

def test_lg_format_stem_xml_selected_and_twin_dropped():
    """NXT 8.2.1 shipped-example shape: <stem>.xml + <stem>_Last.xml +
    economics.xml, no *_run.xml. seed_master must pick <stem>.xml,
    rewrite its TLK, drop the _Last twin, and omit any .ppdb member."""
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        donor = _donor(td / "donor.ccsim", {
            "Ethylene glycol and water VBA viscosity example.xml": TLK,
            "Ethylene glycol and water VBA viscosity example_Last.xml": TLK,
            "economics.xml": "<Economics/>",
            "sim.ppdb": b"PPDB",
            "flowsheet.dat": b"BIN",
        })
        master = td / "master.ccsim"
        seed_master(donor, master, [1, 2, 46])
        names = _names(master)
        assert names == ["Ethylene glycol and water VBA viscosity example.xml",
                         "economics.xml", "flowsheet.dat"], names
        xml = _read(master, names[0])
        assert 'NumberOfComponents="3"' in xml
        for cid in (1, 2, 46):
            assert f'<Component ID="{cid}"/>' in xml
        assert 'ID="62"' not in xml and 'ID="117"' not in xml

def test_run_xml_donor_still_wins():
    """Regression: a documented-format donor with *_run.xml keeps the
    existing behaviour — the *_run.xml member is the one rewritten."""
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        donor = _donor(td / "donor.ccsim", {
            "sim_run.xml": TLK,
            "sim.xml": TLK,
            "economics.xml": "<Economics/>",
        })
        master = td / "master.ccsim"
        seed_master(donor, master, [62])
        names = _names(master)
        assert "sim_run.xml" in names and "sim.xml" in names, names
        assert 'NumberOfComponents="1"' in _read(master, "sim_run.xml")
        assert '<Component ID="62"/>' in _read(master, "sim_run.xml")
        assert 'NumberOfComponents="2"' in _read(master, "sim.xml")

def test_ambiguous_donor_fails_closed():
    """Two non-run XML candidates and no *_run.xml: loud RuntimeError,
    no master written by guessing."""
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        donor = _donor(td / "donor.ccsim", {
            "a.xml": TLK,
            "b.xml": TLK,
            "economics.xml": "<Economics/>",
        })
        try:
            seed_master(donor, td / "master.ccsim", [62])
            raise SystemExit("should have raised")
        except RuntimeError as e:
            assert "a.xml" in str(e) and "b.xml" in str(e)

def test_hydrate_uses_early_bound_server():
    """Regression for the Run-2 failure: hydrate() built its server by
    dynamic Dispatch("CHEMCAD.VBServer"), whose methods resolve to int
    properties ('int' object is not callable at LoadSim). hydrate must
    go through the early-bound module factory: VBServer() -> LoadSim(
    master, 0) == 0 -> SaveSimulation() -> CloseSimulation(), and the
    regenerated .ppdb member must land at ppdb_out."""
    import win32event  # the stub module installed above

    class _Handle:
        def close(self): pass

    class _Srv:
        def __init__(self): self.calls = []
        def LoadSim(self, path, flag):
            self.calls.append(("LoadSim", path, flag)); return 0
        def SaveSimulation(self):
            self.calls.append(("SaveSimulation",))
            with zipfile.ZipFile(self._master, "a") as z:
                z.writestr("sim.ppdb", b"PPDB-BYTES")
        def CloseSimulation(self): self.calls.append(("CloseSimulation",))

    srv = _Srv()
    class _Mod:
        def VBServer(self): return srv

    names = ("CreateMutex", "WaitForSingleObject", "ReleaseMutex")
    saved = (hsh._early_bound_module,
             {n: getattr(win32event, n, None) for n in names})
    hsh._early_bound_module = lambda: _Mod()
    win32event.CreateMutex = lambda *a: _Handle()
    win32event.WaitForSingleObject = lambda h, ms: 0
    win32event.ReleaseMutex = lambda h: None
    try:
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            donor = _donor(td / "donor.ccsim", {"sim.xml": TLK})
            master = td / "master.ccsim"
            seed_master(donor, master, [62, 117])
            srv._master = str(master)
            ppdb_out = td / "master.ppdb"
            hsh.hydrate(master, ppdb_out, 5)
            assert ppdb_out.read_bytes() == b"PPDB-BYTES"
    finally:
        hsh._early_bound_module = saved[0]
        for n, v in saved[1].items():
            if v is None:
                vars(win32event).pop(n, None)
            else:
                setattr(win32event, n, v)
    assert srv.calls == [("LoadSim", str(master), 0), ("SaveSimulation",),
                         ("CloseSimulation",)], srv.calls

def test_hydrate_source_has_no_dynamic_dispatch():
    """Source-level guard: the dynamic-dispatch call that caused the
    Run-2 TypeError must not reappear in hydrate's code path."""
    assert 'Dispatch("CHEMCAD.VBServer")' not in inspect.getsource(hsh.hydrate)
    assert "_early_bound_module" in inspect.getsource(hsh.hydrate)

if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for f in fns: f(); print(f"PASS {f.__name__}", flush=True)
    print(f"{len(fns)}/{len(fns)} passed")
