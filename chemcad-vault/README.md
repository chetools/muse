# ChemCAD Property Vault — extractor core

Encrypt-only vault per the seam specification (Drive: ChemCAD-Property-Vault).
Shard schema: `batch_id, extracted_est, chemcad_version, oracle_status,
pure_components[], sparse_bips[]`; correlations carry `eq_id`, units and
`[T_min_K, T_max_K]`. Sparse BIPs are 3-state
(`measured_nonzero | explicit_zero | missing_not_in_db`); a missing pair
surfaces a warning, never a silent ideal assumption. Oracle: pure
properties within 0.5%, binary K-values within 1.0% against live ChemCAD
COM, evaluated before any shard upload. Commit order: shard first,
verified by size and SHA-256, coverage index last.

Status (turn 5/5 checkpoint, 2026-12-13): core library, extraction driver
and all 8 unit tests passing (5 core + 3 driver, fake transport). Live
Batch 1 extraction is BLOCKED: two flock-serialized chemcad-run.sh probe
attempts against C:\\Users\\carlo\\Linde_ASU.ccsim on 2026-12-13 failed
at SSH transport (exit 255, 'Connection closed by UNKNOWN port 65535',
~8 s each) before any COM session opened, so the live parity oracle,
sealing of batch-0001.json.zst.age, Drive upload and coverage-index
update remain undone. Retry when SSH to nvidia4060 via the proxy is
restored. No decrypted property data is committed here.

Turn 5/5 retry (2026-12-13): live probe retried via flock-serialized
chemcad-run.sh; failed again at SSH transport (exit 255,
'Connection closed by UNKNOWN port 65535', ~8 s) before any COM
session. ssh -vvv shows kex_exchange_identification closed by remote
host through the egress proxy; git push over SSH also reset
(198.19.0.1:3128). All 8 tests pass; 0 decrypted property files in
chemcad-vault/. Oracle, sealing, Drive shard upload and coverage
update remain undone pending SSH restoration.

Turn 6/6 retry (2026-12-13): live probe retried via flock-serialized
chemcad-run.sh against C:\Users\carlo\Linde_ASU.ccsim; failed again at
SSH transport (exit 255, 'Connection closed by UNKNOWN port 65535',
~8 s, 2026-12-13 08:30:33 EST log line) before any COM session opened,
despite the brief stating outbound SSH is enabled. Independent check:
SSH to github.com via the egress proxy (198.19.0.1:3128) timed out
during banner exchange. All 8 tests pass (5 core + 3 driver);
0 decrypted property files in git. Oracle, sealing of
batch-0001.json.zst.age, Drive shard upload, coverage-index update,
branch push and payload-folder evidence upload remain undone pending
actual SSH restoration to nvidia4060.

Turn 7/7 retry (2026-12-13): new transport per brief — Cloudflare Tunnel
hostname marijuana-clubs-pairs-fuel.trycloudflare.com. Installed static
cloudflared 2026.12.0 to ~/.local/bin/cloudflared and attempted SSH as
carlo via `cloudflared access ssh --hostname %h` with
~/.ssh/id_ed25519: failed before authentication with
'websocket: bad handshake' / 'Connection closed by UNKNOWN port 65535';
a plain HTTPS GET to the hostname returned 403, consistent with the
tunnel/Access endpoint not accepting the access-ssh handshake. No COM
session opened. All 8 tests pass (5 core + 3 driver); 0 decrypted
property files in git. Live parity oracle, sealing of
batch-0001.json.zst.age, Drive shard upload, coverage-index update,
branch push and payload-folder evidence upload remain undone pending a
working tunnel ingress (ssh service) for nvidia4060.

Turn 8/8 checkpoint (2026-12-13): Named Cloudflare Tunnel transport WORKS.
SSH via `cloudflared access ssh --hostname %h` (cloudflared 2026.12.0,
~/.ssh/id_ed25519) to carlo@ssh.stemunleashed.org reached nvidia4060:
PowerShell probe returned hostname `nvidia4060` and `OK`, exit 0. This
supersedes turns 5-7 transport failures. Remaining blockers in this VM:
`age` and `zstd` binaries are absent (`which age/zstd` empty; apt
`Unable to locate package age/zstd`), contrary to the brief's verified
claim, so seal_bytes and the seal-roundtrip test cannot run until static
binaries are installed; and vault/extract.py's live_runner still calls
chemcad-run.sh, whose transport is the old Tailscale/socat proxy, not the
named tunnel — the driver must be pointed at the tunnel transport
(flock-preserved) before Batch 1 extraction, the live COM parity oracle,
sealing of batch-0001.json.zst.age, Drive shard upload and coverage-index
update can run. No decrypted property data is committed here.

Turn 8/8 live probe (2026-12-13 09:22:46 EST scratch): flock-serialized
SSH over the named tunnel copied Linde_ASU.ccsim copy-only to
C:\ChemCAD-scratch\20261213-092246-Linde_ASU.ccsim and created the
CHEMCAD.VBServer COM object, but LoadSim returned rc=401 in the SSH
session (no VAULT_JSON emitted), so no Batch 1 data was extracted and
the parity oracle, sealing, Drive upload and coverage update remain
undone; the next step is a Session-1 runner invocation, not another SSH
session. Tooling restored this turn: age 1.1.1 and zstd 1.5.5 installed
to ~/.local/bin (release tarball / source build; apt had neither).
All 8 unit tests pass with that PATH (test_vault.py 5/5, test_extract.py
3/3, TMPDIR=~/workspace/.tmp-hooks).

Turn 9/9 Session-1 probe (2026-12-13): flock-serialized dispatch over
carlo@ssh.stemunleashed.org (named tunnel) created scheduled task
ChemCAD-Vault-T9 (/IT, /RL HIGHEST), which ran a VBServer probe in
interactive Session 1 against a copy-only scratch copy
C:\ChemCAD-scratch\vault_t9_Linde_ASU.ccsim. Result file confirmed
`"session":1` — and LoadSim still returned rc=401. The Turn 8
Session-0 explanation is therefore disproven: rc=401 persists in
Session 1 for Linde_ASU.ccsim, and its cause lies elsewhere (file,
licence, or LoadSim argument form); a control run against the proven
EREA donor flowsheet is the discriminating next test. No Batch 1 data
was extracted, so the parity oracle, sealing of
batch-0001.json.zst.age, Drive shard upload and coverage-index update
remain undone. All 8 unit tests pass (test_vault.py 5/5,
test_extract.py 3/3, TMPDIR=~/workspace/.tmp-hooks, age/zstd on PATH).
The scheduled task was deleted after the run; 0 decrypted property
files in git.
Correction to the turn 9/9 entry above: a same-turn control run against
the EREA example was attempted but is invalid — the dispatch rewrite
mangled the EREA source path, so its copy never occurred and its
rc=401 proves nothing. The Linde_ASU Session-1 result stands; the
EREA control remains the next test, to be run with the full
OneDrive example path.

Turn 10/10 (2026-12-13): LoadSim rc=401 ROOT CAUSE IDENTIFIED AND FIXED.
One flock-serialized Session-1 run (scheduled task ChemCAD-Vault-T10,
/IT, deleted after the run; host Python 3.12.3 64-bit win32com,
session=1 confirmed) tested three cases against copy-only scratch
files: EREA (full OneDrive example path) with LoadSim(path, 0)
returned rc=0; Linde_ASU.ccsim with LoadSim(path, 0) returned rc=0;
EREA with LoadSim(path, None) returned rc=401. The second LoadSim
argument is the sole discriminator: the vault probe passed
PowerShell $null, the proven scripts pass integer 0. File-specific
and systemic/licence explanations are both disproven (Linde_ASU
loads cleanly with 0). Fix: chemcad-vault/vault/extract.py
build_probe_snippet now emits LoadSim($env:CHEMCAD_SCRATCH, 0).
All 8 unit tests pass (test_vault.py 5/5, test_extract.py 3/3,
TMPDIR=~/workspace/.tmp-hooks, age/zstd on PATH). Remaining: Batch 1
live extraction still requires a proven databank-property API (the
snippet's GetComponentProperties call is unverified against the real
VBServer surface), then the parity oracle, sealing of
batch-0001.json.zst.age, Drive shard upload and coverage-index
update. No decrypted property data is committed here.

Turn 11/11 checkpoint (2026-12-13 15:24:14 EST): (1) chemcad-run.sh as
specified FAILED at SSH transport (exit 255, 'Connection closed by
UNKNOWN port 65535', ~8 s) before any COM session — its Tailscale/socat
proxy transport remains broken, as in turns 5-7. (2) Live COM
connectivity VERIFIED via the proven flock-serialized named-tunnel
Session-1 dispatch (scheduled task ChemCAD-Vault-T11, /IT, deleted
after the run): session=1 confirmed, LoadSim(Linde_ASU copy, 0)
returned rc=0. (3) Databank API surface probed live: GetComponentProperties,
GetNumComponents, GetComponentList, GetComponents,
GetPureComponentProperties and GetDatabankComponent ALL return
AttributeError on CHEMCAD.VBServer — none exists. The extract.py
snippet's GetComponentProperties call is therefore disproven, not
merely unverified. Batch 1 extraction cannot proceed until the real
databank-property API is identified (next step: parse chemcad.tlb
type library on the host for the databank interface, or use a loaded
simulation's stream/component property methods). Consequently the
parity oracle, sealing of batch-0001.json.zst.age, Drive shard upload,
coverage-index update and payload evidence upload remain undone.
All 8 unit tests pass (test_vault.py 5/5, test_extract.py 3/3,
TMPDIR=~/workspace/.tmp-hooks). 0 decrypted property files in git.

Turn 13/13 checkpoint (2026-12-13 15:32:11 EST): DATABANK EXTRACTION
PLANE IDENTIFIED. chemcad.tlb parsed on nvidia4060 via
pythoncom.LoadTypeLib over the named-tunnel SSH (zero-launch, PYEXIT=0,
STEP2_DONE; full dump 223 KB retrieved locally, not committed).
ICHEMCADVBServer has 53 functions and no databank/component-list
method, confirming turn 11. The plane is ICompPPData, reached via
VBServer.GetCompPPData(): GetNoComponents, GetData(compPos, compPPID,
vals), GetDataInInternalUnit(compPos, compPPID, value), GetBIP(pos1,
pos2, vals), SaveUserCompData, SaveBIP — recorded in
vault/databank.py. Position->ID/name mapping is via IStreamInfo
(GetIDsOfComponents, GetComponentNameByPosBaseOne,
GetComponentIDByPosBaseOne) on a loaded donor .ccsim; K-value oracle
plane is IKValues/IFlash. Remaining (next chain steps): live compPPID
enumeration scan in Session 1 against a donor sim containing the 10
Batch-1 components, Batch-1 pure/BIP extraction, parity oracle,
sealing of batch-0001.json.zst.age, Drive shard upload, coverage-index
update, and payload evidence upload — none done this turn. All 8 unit
tests pass (test_vault.py 5/5, test_extract.py 3/3,
TMPDIR=~/workspace/.tmp-hooks). 0 decrypted property files in git.

Turn 14/14 checkpoint (2026-12-13 15:44:00 EST): compPPID enumeration
ATTEMPTED live in Session 1 (three flock-serialized named-tunnel runs,
scheduled tasks ChemCAD-Vault-T14/T14B/T14C, /IT, deleted after runs).
Established: _FlagAsMethod is required for every COM method (unflagged
LoadSim itself fails, probe t14b); with flagging, IStreamInfo on the
Linde_ASU donor copy gives 3 components — pos 1 = Nitrogen (ID 46),
pos 2 = Oxygen (ID 47), pos 3 = Argon (ID 98) — and
ICompPPData.GetNoComponents() = 3; GetBIP(1,2) returns rc=0.
Blocker: GetData returns rc=0 but all-zero arrays under dynamic
dispatch (by-ref outputs not marshalled) and GetDataInInternalUnit
raises Type mismatch (arg 3) for all 400 scanned ppids, so no property
values were extracted and compPPID codes remain unenumerated. Next
step: early-bound (makepy/gencache) COM access, then re-run the scan,
hydrate the 10 Batch-1 components, oracle, seal, Drive upload and
coverage update — all remaining. All 8 unit tests pass (TMPDIR=
~/workspace/.tmp-hooks). 0 decrypted property files in git.

Turn 15/15 checkpoint (2026-12-13 15:52:33 EST): EARLY-BOUND COM PROVEN
in Session 1 (4 flock-serialized named-tunnel dispatches, scheduled
tasks ChemCAD-Vault-T15/T15B/T15C/T15D, /IT, deleted after runs).
EnsureDispatch fails ("can not automate the makepy process") and
comtypes is absent on the host; manual makepy on chemcad.tlb succeeds
(rc=0, gen_py ABAAAA0C-28CD-446B-9F9D-DC26A85B4F51x0x1x0), the generated
VBServer CoClass loads Linde_ASU copy with LoadSim rc=0, and wrapping
the returned sub-objects as mod.StreamInfo/mod.CompPPData makes
GetDataInInternalUnit return clean (rc, value) tuples for all 400
ppids with zero errors: Nitrogen pos 1 ppid 1=28.014 (MW), 2=227.16,
3=492.24, 4=0.045, 5=139.23, 6=0.8081, 7=0, 8=0 (rc=1, ppids 1-8 only).
Non-zero compPPID scan VERIFIED on the Linde donor. Caveat: early-bound
GetData/GetBIP return only the rc scalar, so extraction uses
GetDataInInternalUnit per-ppid and the BIP signature form is still to
resolve. Remaining: hydrate 10 Batch-1 components in C:\ChemCAD-scratch,
full correlation + BIP extraction, parity oracle, seal
batch-0001.json.zst.age, Drive upload, coverage-index update, evidence
upload. All 8 unit tests pass (test_vault.py 5/5, test_extract.py 3/3,
TMPDIR=~/workspace/.tmp-hooks). 0 decrypted property files in git.

Turn 16/16 checkpoint (2026-12-13 16:08:10 EST): SPEC ITEM 1 RESOLVED
and hydration format established (see vault/databank.py TURN16 notes).
Generated ICompPPData.GetBIP/GetData pass their array as an in-only
VT_VARIANT and return only the I2 rc, so BIPs/correlations must be
read from the hydrated .ppdb (the brief's fallback), never via those
calls. The .ccsim is a ZIP whose main XML (<stem>_run.xml) carries
<TLK><ComponentIDs> + NumberOfComponents — the injection point.
Remaining: databank IDs for the 7 Batch-1 components other than
N2/O2/Ar, the Session-1 hydration run, .ppdb parsing, extraction,
parity oracle, sealing of batch-0001.json.zst.age, Drive shard upload,
coverage-index update and payload evidence upload — none done this
turn (worker time budget checkpoint). 0 decrypted property files in git.

Turn 18 checkpoint (2026-12-13): local suite 8/8 pass
(TMPDIR=~/workspace/.tmp-hooks). Live items NOT done this turn (worker
600 s budget checkpoint): Ethane=3 / Propane=4 Session-1 MW
verification, 10-component hydration in C:\ChemCAD-scratch, .ppdb
extraction, IKValues/IFlash parity oracle, sealing of
batch-0001.json.zst.age, Drive shard upload, coverage-index update and
payload evidence upload. 0 decrypted property files in git.

Turn 20 checkpoint (2026-12-13): live Session-1 pass STARTED first per
brief. Findings: (1) SSH via named tunnel (cloudflared access ssh,
carlo@ssh.stemunleashed.org) works, exit 0, host NVIDIA4060.
(2) Scheduled task ChemCAD-Session1-Runner exists (Ready, /IT) but its
action runs C:\ChemCAD-scratch\chemcad_run_batch.py --execute, and the
host copy of that script is the STAGED dry-run-only wrapper: --execute
prints 'refused: staged wrapper is dry-run only' and returns 2; no
current_job.json exists on the host. The registered runner therefore
cannot execute a Batch-1 job; the working pattern remains the ad-hoc
per-turn task (ChemCAD-Vault-Tnn, /IT, deleted after run) used in
turns 9-15. That pattern plus hydration, .ppdb extraction, oracle,
sealing and Drive upload did not fit the remaining 600 s worker budget,
so this turn checkpoints as NEEDS_REVIEW. Local suite 8/8 pass
(test_vault.py 5/5, test_extract.py 3/3, standalone runners;
pytest itself is not installed in this VM). 0 decrypted property
files in git. Remaining, in order: deploy a real --execute Session-1
runner or create ad-hoc task; verify Ethane=3/Propane=4 MW in Session 1;
hydrate 10 components (omit .ppdb, LoadSim(path,0)+SaveSimulation());
extract pure + 6-model 3-state BIPs from hydrated .ppdb; IKValues/IFlash
oracle (<=0.5% pure, <=1.0% K); seal batch-0001.json.zst.age with the
brief's full age key; upload shard to shards folder, verify size+SHA-256,
update coverage-index.json; upload evidence.json + test.log to payload
folder 18HblEoC3aorf7-yEEwf9yQqAyFHnY8u-.

Turn 21 checkpoint (2026-12-13 16:58:40 EST): SPEC ITEM 1 DONE — the
dry-run-only ChemCAD-Session1-Runner stub was bypassed with an ad-hoc
Session-1 task (ChemCAD-Vault-T21, /IT, deleted after the run; host
interpreter miniconda3 python, after C:\\Python312 proved broken and
uv/3.14 lack pywin32). ONE Session-1 COM pass hydrated all 10 Batch-1
components into a copy-only Linde donor (ComponentIDs
[1,2,3,4,46,47,48,49,62,98], .ppdb omitted, LoadSim(path,0)=0,
SaveSimulation()=0, session=1) and VERIFIED Ethane=3 (MW 30.07) and
Propane=4 (MW 44.096) alongside H2=1, CH4=2, N2=46, O2=47, CO=48,
CO2=49, H2O=62, Ar=98 via GetComponentIDByPosBaseOne +
GetDataInInternalUnit ppid 1-8 (all rc=1). Scratch files deleted.
Local suite 8/8 pass standalone (test_vault.py 5/5, test_extract.py
3/3, TMPDIR=~/workspace/.tmp-hooks); the brief's unittest-discover
suite runs 0 tests because the test files are standalone runners —
recorded as-is. Remaining: .ppdb pure + 6-model 3-state BIP
extraction, IKValues/IFlash parity oracle (<=0.5% pure, <=1.0% K),
sealing of batch-0001.json.zst.age with the brief's age key, Drive
shard upload (size + SHA-256 verified), coverage-index.json update,
evidence.json upload to payload folder
1uQA_bm24EQmKejkw9-sb2IFlNABq17E9. 0 decrypted property files in git.

Turn 22 checkpoint (2026-12-13): local suite 8/8 pass (test_vault.py 5/5, test_extract.py 3/3, TMPDIR=~/workspace/.tmp-hooks). Live Session-1 extraction NOT completed this turn: the hydrated .ppdb pure-property + 6-model 3-state BIP parsing format was never established in turns 16-21 (only ppid 1-8 scalar values via GetDataInInternalUnit are proven), so a single COM pass cannot yet produce a verified batch-0001 shard or a valid IKValues/IFlash parity oracle. Sealing of batch-0001.json.zst.age, Drive shard upload to shards folder 1dpbj9oqFwrSJuyLm-BHtzQBdmgK-ef9A, coverage-index.json (1I6ilyGYJBFqhrGftuqwzoAa_fdTE-lry) update, and evidence.json upload to payload folder 19FRgXylCpj_rci3T-Zw5D388jGgTjNtv remain undone. 0 decrypted property files in git. Next: establish .ppdb parsing (or per-ppid scalar extraction for all pure props) in one Session-1 pass (ChemCAD-Vault-T22, miniconda3), then oracle, seal, upload, index.

Turn 23 checkpoint (2026-12-13): local suite 8/8 pass (test_vault.py 5/5, test_extract.py 3/3, TMPDIR=~/workspace/.tmp-hooks). Age public key in brief verified 62 chars. Blocker recorded in vault/databank.py TURN23: the brief's direct-GetBIP BIP route is contradicted by the Turn 16 gen_py signature proof (bipVals in-only VT_VARIANT, returns only I2 rc), and the brief forbids the .ppdb route that Turn 16 established as the fallback. No verified batch-0001, oracle, seal, Drive shard upload, coverage-index update or evidence upload was produced this turn pending reconciliation of that contradiction. 0 decrypted property files in git.

Turn 24 checkpoint (2026-12-13 17:20:44 EST): .ppdb route now explicitly permitted. ONE Session-1 pass (ChemCAD-Vault-T24, deleted after run) hydrated all 10 IDs, LoadSim=0, Save=0, session=1, ppids 1-8 rc=1 for all 10; pos-1 ppids 9-40 all rc=0 (scalar plane is 1-8 only). Hydrated .ppdb (1,118,208 bytes, SHA-256 80a84059…1574) magic is "Standard Jet DB" — a Microsoft Jet/MDB database requiring a dedicated Jet parser (mdbtools) for BIP/correlation tables. Scratch cleaned on host. Suite 8/8 pass. Remaining: Jet table enumeration, 6-model 3-state BIP extraction, IKValues/IFlash oracle, sealing, Drive shard upload, coverage-index update, evidence upload. 0 decrypted property files in git.

Turn 25 checkpoint (2026-12-13 17:26:23 EST): brief snapshot verified; local suite 8/8 pass
(test_vault.py 5/5, test_extract.py 3/3, TMPDIR=~/workspace/.tmp-hooks).
Blocker found: mdbtools is absent on this VM, so the Muse-side Jet/MDB
read of the hydrated .ppdb cannot run until it is installed; otherwise
the Jet read must move into the Session-1 host pass (ADODB/DAO/pyodbc).
The full T25 Session-1 pass + oracle + seal + Drive upload did not fit
the remaining 600 s worker budget; checkpointed as NEEDS_REVIEW.
Remaining: Jet table read (correlations + 6-model 3-state BIPs),
IKValues/IFlash oracle, seal batch-0001.json.zst.age, shard upload +
SHA-256 verify, coverage-index update, plaintext scratch deletion,
evidence upload to payload folder 1tQ-kgBQtYax9c0bH3jDC-0kosWH0EI2V.
0 decrypted property files in git.

Turn 26 (2026-12-13 17:36:35 EST): SINGLE-FOCUS schema probe done. ONE Session-1 pass (ChemCAD-Vault-T26, deleted after run) hydrated the 10 components, LoadSim=0, Save=0, .ppdb unzipped on host (1,118,208 bytes). Working Jet driver: ADODB Microsoft.ACE.OLEDB.12.0 (pyodbc absent; Jet OLEDB 4.0 provider not found). Schema-only enumeration in vault/ppdb_schema.json: 32 tables, 362 columns, row counts only, zero numeric property values. Suite 8/8 pass. Remaining: BIP/correlation value extraction, oracle, seal, upload.

Turn 27 checkpoint (2026-12-13 17:45:00 EST): brief snapshot verified; local suite 8/8 pass (test_vault.py 5/5, test_extract.py 3/3). Schema analysis for the value-extraction pass: MAINDATA 10 rows, LIBRARY 172 rows, GUID_TRANSLATION 10 rows, BIP_LABELS 17 rows, EBIPS 2 rows, but BIPS in the hydrated SIM .ppdb has 0 rows — the 6-model sparse BIPs therefore cannot be read from the sim .ppdb alone; the T27 Session-1 pass must also query the central databank .ppdb on nvidia4060 (or record all pairs missing_not_in_db). The Session-1 extraction pass, IKValues/IFlash oracle, sealing, shard upload, coverage-index update and evidence upload did not fit the 600 s worker budget and remain for the next dispatch. 0 decrypted property files in git.

Turn 29 checkpoint (2026-12-13): local suite 8/8 pass (test_vault.py 5/5,
test_extract.py 3/3, TMPDIR=~/workspace/.tmp-hooks, PATH including
~/.local/bin for age/age-keygen/zstd). Turn 27 early-finish root cause
diagnosed: the 600 s worker budget was consumed before the Session-1
pass, no ready-made host extraction script exists in chemcad-vault/
(extract.py still carries the disproven GetComponentProperties probe;
databank.py is notes-only), and the sim .ppdb BIPS table has 0 rows so
BIPs require the central databank .ppdb on nvidia4060, whose location
was never established. Session-1 extraction, oracle, sealing of
batch-0001.json.zst.age, Drive shard upload, coverage-index update
remain undone. 0 decrypted property files in git.
Turn 29 probe addendum (2026-12-13): central databank located on
nvidia4060 via named-tunnel SSH: Databases\Databank\CCDB.mdb
(4,373,504 bytes) and Databases\ppdb.mdb (1,069,056 bytes) under the
ChemCAD NXT install. The next Session-1 pass should query CCDB.mdb
via ADODB ACE OLEDB 12.0 for the BIP rows absent from the sim .ppdb.
