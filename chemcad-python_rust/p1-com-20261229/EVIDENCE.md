# P1 COM closure attempt — Track 2 (2026-12-29, job muse_methanol_wrapup_p1_w15_20261229_r1)

Base feat/methanol-unit-equivalence-merged @044503aa. Thresholds unchanged:
species <0.5%, T <0.5 K, duty <1.0%, vf <0.1%, closure <=1e-2 kmol/h.
No tolerance loosening. Copy-only scratch, Session 1, Global\ChemCAD_COM_Mutex,
TEMP/TMP redirected to C:\ChemCAD-scratch\temp, watchdog kills spawned only,
pre-existing PIDs recorded and untouched (lg Excel 13672; 4060 none).
Dialog/modal incidents: 0.

## Host routing note
lg-laptop LoadSim rc=100 on the T-402 donor copy (known lg host/session
defect, also seen in join chain t_flash). Per chemcad skill, routed COM to
nvidia4060 instead of retrying lg unchanged. Spawned lg CCNXT had already
exited; user Excel 13672 untouched.

## (a) T-402 BIP SaveBIP + reload — PARTIAL (flash yes, column no)
Variant: PutBIP(117,62,Dortmund NRTL vals) rc=0, VLE bubble alpha at
157.5 kPa x=0.05: 6.261 (ideal 3.201, databank analytic ~7.03),
x=0.50: 3.495 (ideal 3.572). SaveBIP() threw com_error -2147417851
(server exception); SaveSimulation rc=2; Close rc=0. Fresh LoadSim reload
of the saved scratch rc=0 and VLE alpha persisted bit-identical
(6.261/3.495), so the BIP persisted into the scratch ppdb despite the
SaveBIP exception. Second reload also rc=0, T-402 result bit-identical.
However the SCDS column still returns the ideal-solution result exactly
(chain nominal feed 1217.811/73.069 kmol/h, RR 1.55, 60 stages):
D=[1215.973 MeOH, 0.0121 H2O] 349.272 K, B=[1.839, 73.057] 382.170 K,
q_cond -29617 kW, q_reb +17066 kW, run rc=0, vf=0, closure ~5e-4 kmol/h.
Re-PutBIP after reload + SSRunAllUnits (variant 2) gave identical column
output. Donor xml: k-value option NRTL (modek=10, inrtl=0).
Conclusion: flash consumes PutBIP BIPs and they persist across
save/reload, but this SCDS donor column does not consume them; alpha
6.261 is not closed to databank 7.03 and column parity is unchanged:
species err 2.490% (B H2O; D MeOH 0.116%, D H2O 0.012 vs Rust ~1.8),
T err 1.833 K (D, 157.5 kPa basis), duty not comparable on vapour-feed
SCDS basis, vf err 0, closure PASS. t402_parity_pass=false.
Extended chain therefore unchanged: r5-basis PASS, extended FAIL on
T-402 species/T (join evidence); extended_chain_pass=false. Chain not
re-run: T-402 donor output is bit-identical to the join run, so extended
metrics cannot change. Next route (not run): donor construction with
column-consumed BIP table (inrtl/EBIPS investigation or GUI-seeded donor),
max-2-hypotheses bound reached for this job.

## (b) R-403 non-isothermal ODE 4813 — fallback locked
No new Excel user-rate run attempted: prior bounded diagnostics already
exhausted the route (Excel user-rate diverges modes 2/3/5 incl V/10
segment scale, rc=-2/4813; countercurrent hangs; native Standard
power-law instant rc=-3/4813 iso and mode5-co, orders stored outside COM
pars, no LHHW form in KREA). Re-running would risk the Excel modal trap
with no new hypothesis. Root cause: no converged non-isothermal
ChemCAD R-403 point exists via headless COM — Excel-rate ODE integration
diverges (4813) in every cooled/adiabatic topology tried, and native
rate records are not parameterizable headlessly.
LOCKED two-mode fallback:
- Isothermal Parity Mode: R-403 parity claimed only at isothermal
  nominal (Gate 2 r5 basis, PASS); this is the validated mode.
- Gated Cooled Plant Mode: Rust cooled/adiabatic R-403 may run in the
  plant model but is explicitly UNVALIDATED against ChemCAD; any
  cooled-mode output must be labelled unvalidated, must not be used for
  parity claims, and promotion requires a converged ChemCAD cooling
  point (GUI-seeded reaction record or vendor route) plus targeted
  parity at the unchanged thresholds.
r403_noniso_status=fallback_locked.

## Files
savebip_4060.py / savebip2_4060.py (COM scripts, watchdog+mutex),
savebip_result.json / savebip2_result.json (scalars, TLB dump trimmed).
No master .ccsim committed; eo_sim untouched (vendor_hits=0).

## Track 2b lg-laptop verification (2026-12-29 20:09 EST)

User reported lg ChemCAD operational again. Re-ran savebip_4060.py on
lg-laptop as savebip_lg.py (host-path adaptation only: BASE
work4060->join, donor path, OUT name; 3 lines). Identical donor
transferred 4060->lg scratch, sha256
031c9f49ec53ee2d1f568d06ee66eafaa54188edcf9102f07f3023e9235af2ad
verified both ends (lg join/t402_ideal_donor.ccsim hash differs, not
used). Session 1, mutex_wait 0, pre PIDs {13672 EXCEL} untouched,
dialog_events [], post PIDs {13672} only.
LoadSim rc=0, PutBIP rc=0, SaveBIP com_error -2147417851 (same as
4060), SaveSimulation rc=2, reload rc=0, reload2 rc=0.
Alpha after reload: x=0.05 -> 6.2608, x=0.50 -> 3.4954 (157.5 kPa),
bit-identical to 4060 (max_abs_diff 0.0 on vle_after_reload,
t402_1575, t402_150, t402_150_reload2 numeric fields).
T-402 157.5 kPa: D=[1215.973, 0.01208] 349.272 K,
B=[1.839, 73.057] 382.170 K, q_cond -29617 kW, q_reb +17066 kW,
run rc=0. Parity unchanged FAIL: species 2.490%, T 1.833 K,
closure PASS; extended chain not re-run (bit-identical output
cannot change chain metrics). Conclusion: lg rc=100 was a transient
host/session defect, now cleared; T-402 BIP blocker is donor-model
(SCDS does not consume PutBIP BIPs), not host-specific.
R-403: no new Excel run — no genuinely untried variant exists
(modes 2/3/5 + V/10 + native Standard all tried, ODE 4813; next
routes are GUI-seed/.434-surgery/vendor route, out of bound).
Two-mode fallback stays locked.
