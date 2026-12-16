"""Live databank extraction plane identified turn 13 (2026-12-13).

Source: chemcad.tlb parsed on nvidia4060 via pythoncom.LoadTypeLib
(zero-launch; dump run 2026-12-13 15:31 EST, PYEXIT=0, STEP2_DONE).
CHEMCAD.VBServer (ICHEMCADVBServer, 53 funcs) has NO databank /
component-list method: GetComponentProperties, GetNumComponents,
GetComponentList, GetComponents, GetPureComponentProperties and
GetDatabankComponent all absent (confirming turn 11 live probe).

The extraction plane is ICompPPData, obtained via
VBServer.GetCompPPData() -> VARIANT (also ICHEMCADEntry.GetCompPPData):

  GetNoComponents() -> I2
  GetData(compPos:I2, compPPID:I2, compPPVals:VARIANT) -> I2
  GetDataInInternalUnit(compPos:I2, compPPID:I2, value:PTR) -> I2
  PutData(compPos:I2, compPPID:I2, compPPVals:VARIANT) -> I2
  GetBIP(compPos1:I2, compPos2:I2, bipVals:VARIANT) -> I2
  PutBIP(compPos1:I2, compPos2:I2, bipVals:VARIANT) -> I2
  SaveUserCompData(compPos:I2) -> I2
  SaveBIP() -> VOID*

Component position -> ID/name mapping is via IStreamInfo on a loaded
simulation: GetNoOfComponents, GetIDsOfComponents(compIDs),
GetComponentNameByPosBaseOne(compPos), GetComponentIDByPosBaseOne(compPos).
Binary K oracle plane: IKValues (DefineLiquidStream / DefineVaporStream-
ComponentRates / GetKValues / GetActivityCoefficients /
GetFugacityCoefficients) and IFlash.CalculateTPFlash/GetKValues.

Consequence: extraction requires a loaded donor .ccsim whose component
list contains the Batch-1 components (positions are sim-local), and the
compPPID enumeration (property-ID -> correlation eq_id/units/T-range)
is not in the type library; it must be probed live by scanning
compPPID values against a known component in Session 1. That scan,
Batch-1 extraction, oracle, sealing and Drive upload are the next
chain steps. No property values are stored in this module.
"""
COMPPP_METHODS = ("GetNoComponents", "GetData", "GetDataInInternalUnit",
                  "PutData", "GetBIP", "PutBIP", "SaveUserCompData", "SaveBIP")
STREAMINFO_ID_METHODS = ("GetIDsOfComponents", "GetComponentNameByPosBaseOne",
                         "GetComponentIDByPosBaseOne")

# Turn 14 live findings (2026-12-13, Session 1, Linde_ASU donor copy):
# - _FlagAsMethod is REQUIRED for every method on VBServer, IStreamInfo
#   and ICompPPData alike; unflagged, even LoadSim resolves to an int
#   property and fails "'int' object is not callable" (probe t14b).
# - With flagging: IStreamInfo.GetNoOfComponents=3; positions map to
#   (1, 46, Nitrogen), (2, 47, Oxygen), (3, 98, Argon) via
#   GetComponentIDByPosBaseOne / GetComponentNameByPosBaseOne.
#   ICompPPData.GetNoComponents()=3. GetBIP(1,2, VT_ARRAY|VT_R8|VT_BYREF
#   24 zeros) returns rc=0.
# - BLOCKER for value extraction: GetData(pos, ppid, array) returns
#   rc=0 for ppids 1,2,3,5,10,20,50,100 in both VT_ARRAY|VT_R8 and
#   VT_ARRAY|VT_R8|VT_BYREF forms, but the array comes back all zeros
#   (by-ref output not marshalled through dynamic dispatch), and
#   GetDataInInternalUnit(pos, ppid, VT_R8|VT_BYREF scalar) raises
#   -2147352571 'Type mismatch' at argument 3 for all 400 ppids scanned.
#   Next step: early-bound access (makepy-generated wrapper /
#   win32com.client.gencache) so by-ref VARIANT outputs marshal, then
#   re-run the ppid scan; compPPID enumeration is NOT yet established.
TURN14_DONOR_COMPONENTS = ((1, 46, "Nitrogen"), (2, 47, "Oxygen"), (3, 98, "Argon"))

# Turn 15 live findings (2026-12-13, Session 1, Linde_ASU donor copy):
# EARLY-BOUND ROUTE PROVEN. EnsureDispatch fails ("can not automate the
# makepy process") and comtypes is absent on the host, but manual makepy
# works: `python -m win32com.client.makepy "C:\Program Files (x86)\
# Chemstations\CHEMCAD NXT\chemcad.tlb"` (rc=0) generates gen_py module
# ABAAAA0C-28CD-446B-9F9D-DC26A85B4F51x0x1x0. Instantiate the generated
# CoClass directly: gencache.GetModuleForTypelib("{ABAAAA0C-...}",0,1,0)
# .VBServer() -> LoadSim(dst,0)=0 with NO _FlagAsMethod. Sub-objects
# still return as CDispatch and MUST be re-wrapped in the generated
# classes: mod.StreamInfo(si._oleobj_), mod.CompPPData(pp._oleobj_).
# With that, GetDataInInternalUnit(1, ppid, 0.0) early-bound returns
# (rc, value) tuples cleanly for all 400 ppids scanned, ZERO errors:
# Nitrogen (pos 1) ppid 1=28.014 (MW), 2=227.16, 3=492.24, 4=0.045,
# 5=139.23, 6=0.8081, 7=0.0, 8=0.0 (rc=1 for ppids 1-8; all other
# ppids rc=0/value 0). compPPID scan is therefore NON-ZERO VERIFIED
# on the Linde donor. Remaining caveat: early-bound GetData and GetBIP
# return only the rc scalar ("0") -- the array [out] param is not
# surfaced in the generated signature -- so extraction proceeds via
# GetDataInInternalUnit per-ppid, and the BIP route still needs its
# generated-signature form resolved. Remaining: hydrate all 10 Batch-1
# components, full correlation extraction, 6-model 3-state BIPs,
# parity oracle, seal batch-0001, Drive upload, coverage update.
TURN15_DONOR_SCAN_POS1 = {1: 28.014, 2: 227.16, 3: 492.24, 4: 0.045,
                          5: 139.23, 6: 0.8081, 7: 0.0, 8: 0.0}

# Turn 16 live findings (2026-12-13, SSH file-read probes over the named
# tunnel, zero COM launch; gen_py module 96,003 bytes at
# %LOCALAPPDATA%\Temp\gen_py\3.12\ABAAAA0C-...x0x1x0.py):
# SPEC ITEM 1 RESOLVED. The generated ICompPPData wrappers are:
#   GetBIP(self, compPos1, compPos2, bipVals) -> InvokeTypes(9, (2,0),
#     ((2,0),(2,0),(12,0)))   # bipVals is VT_VARIANT passed BY VALUE
#   GetData(self, compPos, compPPID, compPPVals) -> InvokeTypes(6, (2,0),
#     ((2,0),(2,0),(12,0)))   # compPPVals likewise in-only
#   GetDataInInternalUnit(..., value) -> InvokeTypes(1, (2,0),
#     ((2,0),(2,0),(16388,0)))  # 16388 = VT_R8|VT_BYREF: the ONLY by-ref out
# Both GetBIP and GetData therefore return ONLY the I2 rc through any
# win32com wrapper (generated or dynamic); the array is an in-only
# VARIANT, never an output. CONCLUSION (brief's anticipated fallback):
# BIPs and multi-value correlation arrays must be read from the HYDRATED
# .ppdb file after LoadSim+SaveSimulation, not via GetBIP/GetData.
# HYDRATION FORMAT ESTABLISHED: a .ccsim is a ZIP; the main XML member
# is <stem>_run.xml (Linde: Linde_ASU_run.xml, 45,725 bytes; the first
# .xml member, economics.xml, is NOT it). Component list lives in
# <TLK><GeneralInfo NumberOfComponents="3"/><ComponentIDs>
# <Component ID="46"/><Component ID="47"/><Component ID="98"/>
# </ComponentIDs> -- injection = rewrite NumberOfComponents + the
# Component ID list in that XML, omit the .ppdb member (Linde ppdb is
# 1,069,056 bytes), rezip, LoadSim(path,0)+SaveSimulation() in Session 1.
# REMAINING: databank IDs for the other 7 Batch-1 components (only
# N2=46, O2=47, Ar=98 known; methanol=12 from EREA work is not Batch-1),
# the hydration run itself, .ppdb BIP/correlation parsing, extraction,
# oracle, sealing, Drive upload, coverage update, evidence upload.
TURN16_GENPY_SIGNATURES = {
    "GetBIP": "InvokeTypes(9, ret=(2,0), args=((2,0),(2,0),(12,0)))",
    "GetData": "InvokeTypes(6, ret=(2,0), args=((2,0),(2,0),(12,0)))",
    "GetDataInInternalUnit": "InvokeTypes(1, ret=(2,0), args=((2,0),(2,0),(16388,0)))",
}

# Turn 18 checkpoint (2026-12-13): brief re-dispatched with verified IDs
# H2=1, CH4=2, N2=46, O2=47, CO=48, CO2=49, H2O=62, Ar=98 and candidate
# Ethane=3 / Propane=4 to verify live in Session 1 via <stem>_run.xml
# TLK ComponentIDs hydration + GetDataInInternalUnit ppid=1 MW check
# (expected MW ~30.07 / ~44.10). NOT yet verified this turn: the worker
# time budget (600 s) allowed only the local suite (8/8 pass) before the
# checkpoint rule engaged. Remaining, in order: (1) Session-1 ID
# verification for Ethane/Propane; (2) hydrate all 10 Batch-1 components
# into a copy-only donor .ccsim in C:\ChemCAD-scratch (omit .ppdb,
# LoadSim(path, 0) + SaveSimulation()); (3) extract pure properties +
# 6-model 3-state sparse BIPs from the hydrated .ppdb; (4) live
# IKValues/IFlash parity oracle (<=0.5% pure, <=1.0% binary K);
# (5) seal batch-0001.json.zst.age with the full 62-char age key in the
# brief, upload to shards/, verify size + SHA-256, update
# coverage-index.json; (6) upload evidence.json + test.log to the
# payload folder. 0 decrypted property files in git.
TURN18_STATUS = "checkpoint: ID verification + hydration + extraction + oracle + seal + Drive upload remaining"

# Turn 21 live findings (2026-12-13, Session 1, ad-hoc task
# ChemCAD-Vault-T21 /IT, deleted after run; host interpreter is
# C:\Users\carlo\miniconda3\python.exe -- C:\Python312 is broken
# (stdlib prefix resolves to System32) and the uv/3.14 pythons have no
# pywin32): ONE COM pass hydrated all 10 Batch-1 components into a
# copy-only Linde donor in C:\ChemCAD-scratch (TLK ComponentIDs
# rewritten to [1,2,3,4,46,47,48,49,62,98], NumberOfComponents=10,
# .ppdb omitted; LoadSim(path,0)=0, SaveSimulation()=0, session=1).
# GetNoOfComponents=10 on both IStreamInfo and ICompPPData, and
# GetComponentIDByPosBaseOne confirms every ID, INCLUDING the two
# candidates: Ethane=3 (ppid 1 MW 30.07) and Propane=4 (MW 44.096) --
# both VERIFIED. All 10 ppid 1-8 scans returned rc=1 with values.
# Scratch files and the scheduled task were deleted after the run.
# REMAINING: full pure-property + 6-model 3-state BIP extraction from
# the hydrated .ppdb, IKValues/IFlash parity oracle, sealing of
# batch-0001.json.zst.age, Drive shard upload + coverage-index update,
# evidence upload. 0 decrypted property files in git.
TURN21_STATUS = "checkpoint: Ethane=3/Propane=4 verified, 10-component hydration proven in Session 1; ppdb extraction + oracle + seal + Drive upload remaining"

# Turn 23 checkpoint (2026-12-13): brief directs BIP extraction directly
# via ICompPPData.GetBIP while forbidding .ppdb reverse-engineering.
# That route is contradicted by the Turn 16 gen_py signature proof in
# this module: GetBIP's bipVals argument is VT_VARIANT passed BY VALUE
# (in-only, InvokeTypes(9, args=((2,0),(2,0),(12,0)))) and the call
# returns only the I2 rc, so no BIP values can be obtained from GetBIP
# through any win32com wrapper. GetDataInInternalUnit remains the only
# by-ref output and yields per-ppid scalars (ppids 1-8 proven, Turn 15/21).
# Reconciliation needed before a verified batch-0001 can be produced:
# either (a) permit reading BIPs/correlations from the hydrated .ppdb
# (Turn 16 fallback), or (b) provide a different BIP output API.
# Age public key in the Turn 23 brief verified locally: 62 characters
# (age1 + 58), superseding the truncated key that blocked turns 11-19.
TURN23_STATUS = "checkpoint: GetBIP in-only contradiction unresolved; age key verified 62 chars; pure-scalar route proven, BIP/oracle/seal/upload remaining"

# Turn 24 live findings (2026-12-13, Session 1, ad-hoc task
# ChemCAD-Vault-T24 /IT, deleted after run; miniconda3 host python):
# ONE COM pass hydrated all 10 Batch-1 IDs [1,2,3,4,46,47,48,49,62,98],
# LoadSim(path,0)=0, SaveSimulation()=0, session=1; GetDataInInternalUnit
# ppids 1-8 rc=1 for all 10 (values NOT committed). Pos-1 ppids 9-40 all
# rc=0/zero: the scalar plane is ppids 1-8 only. Hydrated .ppdb INSIDE the
# saved .ccsim is member vault_t24.ppdb, size 1,118,208 bytes, SHA-256
# 80a84059600003662fc8d3c319c889bee8654317450fb24befce216048e71574,
# magic hex 000100005374616e64617264204a6574204442 = "Standard Jet DB":
# the .ppdb is a Microsoft Jet (Access MDB) database, so BIP/correlation
# extraction needs a dedicated Jet/MDB parser (e.g. mdbtools) -- recorded
# per the brief's fallback. Scratch files + task deleted on nvidia4060.
# REMAINING: Jet/MDB table enumeration + 6-model 3-state BIP extraction,
# IKValues/IFlash oracle, seal batch-0001.json.zst.age, Drive shard
# upload + coverage-index update, evidence upload.
TURN24_STATUS = "checkpoint: ppdb identified as Standard Jet DB (MDB), dedicated Jet parser needed; oracle/seal/upload remaining"

# Turn 25 checkpoint (2026-12-13): brief verified (snapshot SHA matched,
# age key 62 chars, payload folder 1tQ-kgBQtYax9c0bH3jDC-0kosWH0EI2V).
# Local verification: test_vault.py 5/5 + test_extract.py 3/3 pass
# (TMPDIR=~/workspace/.tmp-hooks). NEW BLOCKER for the Muse-side Jet
# route: mdbtools is NOT installed on this VM (`which mdb-tables
# mdb-export` empty), so the hydrated Standard Jet DB (.ppdb) cannot be
# read locally until mdbtools (or an equivalent Jet parser) is installed;
# the alternative Windows ADODB/DAO/pyodbc read must happen inside the
# Session-1 host pass itself. The combined T25 pass (hydrate 10 IDs +
# ppid extraction + IKValues/IFlash oracle + in-pass Jet read + seal +
# Drive shard/coverage upload) did not fit the remaining 600 s worker
# budget after claim + suite verification, so this turn checkpoints as
# NEEDS_REVIEW per the soft-checkpoint rule. REMAINING, in order:
# (1) install mdbtools locally OR add the ADODB/DAO Jet read to the
# Session-1 host script; (2) ONE Session-1 miniconda3 pass
# (ChemCAD-Vault-T25): hydrate 10 IDs, GetDataInInternalUnit ppids,
# IKValues/IFlash oracle (<=0.5% pure, <=1.0% binary K), release COM,
# read .ppdb correlations + 6-model 3-state sparse BIPs; (3) seal
# batch-0001.json.zst.age (zstd + age, brief key), upload to shards/,
# verify size + SHA-256, update coverage-index.json with zero numeric
# property values; (4) delete plaintext scratch on host + Muse;
# (5) upload evidence.json to the payload folder. 0 decrypted property
# files in git.
TURN25_STATUS = "checkpoint: suites 8/8, mdbtools absent locally; Session-1 Jet/oracle/seal/upload remaining"
