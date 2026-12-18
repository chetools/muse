"""live_pure databank-acquisition tests (no ChemCAD host needed).

Regression for the round-2 failure: live_pure built its ICompPPData
wrapper from srv.GetDatabank(), a member that does not exist on
ICHEMCADVBServer (AttributeError, hint 'GetDataMaps'). The proven
route (databank.py turn 13; gen_py module on the host) is
VBServer.GetCompPPData() -> VARIANT, re-wrapped as
mod.CompPPData(pp._oleobj_) (turn 15). The win32 modules
host_extract_batch imports at module level are stubbed so the test
runs anywhere. Runnable with pytest or standalone:
python3 tests/test_live_pure.py"""
import sys, types
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

for _name in ("win32com", "win32com.client"):
    sys.modules.setdefault(_name, types.ModuleType(_name))

import inspect

import vault.host_extract_batch as heb


class _Dispatch:
    """Stands in for a CDispatch sub-object: only _oleobj_ matters."""
    def __init__(self, tag): self._oleobj_ = tag


class _FakeStreamInfo:
    def __init__(self, oleobj): self.wrapped = oleobj
    def GetNoOfComponents(self): return 1
    def GetComponentIDByPosBaseOne(self, pos): return 46


class _FakeCompPPData:
    VALUES = {1: 28.014, 2: 227.16}  # Nitrogen ppids 1-2 (turn 15 scan)
    def __init__(self, oleobj): self.wrapped = oleobj
    def GetDataInInternalUnit(self, pos, ppid, value):
        if ppid in self.VALUES:
            return 1, self.VALUES[ppid]
        return 0, 0.0


class _Srv:
    """Early-bound VBServer fake. Deliberately has NO GetDatabank:
    the real ICHEMCADVBServer has none either (gen_py proof)."""
    def __init__(self):
        self.calls = []
        self.stream_info = _Dispatch("SI-OLEOBJ")
        self.comp_pp_data = _Dispatch("PP-OLEOBJ")
    def LoadSim(self, path, flag):
        self.calls.append(("LoadSim", path, flag)); return 0
    def GetStreamInfo(self): return self.stream_info
    def GetCompPPData(self): return self.comp_pp_data
    def CloseSimulation(self): self.calls.append(("CloseSimulation",))


def test_live_pure_acquires_compppdata_via_getcompppdata():
    srv = _Srv()
    wrapped = {}

    class _Mod:
        def VBServer(self): return srv
        def StreamInfo(self, oleobj):
            wrapped["si"] = _FakeStreamInfo(oleobj); return wrapped["si"]
        def CompPPData(self, oleobj):
            wrapped["db"] = _FakeCompPPData(oleobj); return wrapped["db"]

    saved = heb._early_bound_module
    heb._early_bound_module = lambda: _Mod()
    try:
        scan = heb.live_pure("master.ccsim", [46])
    finally:
        heb._early_bound_module = saved
    # CompPPData must wrap the object returned by GetCompPPData(),
    # StreamInfo the one from GetStreamInfo().
    assert wrapped["db"].wrapped == "PP-OLEOBJ", wrapped["db"].wrapped
    assert wrapped["si"].wrapped == "SI-OLEOBJ", wrapped["si"].wrapped
    assert scan == {"46": {"MOLECULAR_WT": 28.014,
                           "ppid_scan": {"1": 28.014, "2": 227.16}}}, scan
    assert srv.calls == [("LoadSim", "master.ccsim", 0),
                         ("CloseSimulation",)], srv.calls


def test_live_pure_source_has_no_getdatabank():
    """Source-level guard: the nonexistent member that caused the
    round-2 AttributeError must not reappear in live_pure."""
    src = inspect.getsource(heb.live_pure)
    assert "GetDatabank" not in src
    assert "GetCompPPData" in src


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for f in fns: f(); print(f"PASS {f.__name__}", flush=True)
    print(f"{len(fns)}/{len(fns)} passed")
