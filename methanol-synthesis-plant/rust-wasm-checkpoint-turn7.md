# Turn 7 checkpoint — 2026-12-12 21:20:21 EST

Status: CHECKPOINT (soft-checkpoint protocol). Base re-verified; no
implementation slice landed this turn. The turn's full scope cannot be
implemented and verified inside one 600 s worker window; it is recorded
here in full for re-dispatch, split as below.

## Base state verified this turn

- Branch feat/methanol-rust-wasm-mesh at b77c127cc1aa2a5963552debf5295f59f12f294f.
- cargo test -- --test-threads=1 (TMPDIR on /home, CARGO_BUILD_JOBS=2):
  exit 0; lib suite 6 passed, 0 failed (observed 2026-12-12 21:20:21 EST).
- Existing Rust: src/column.rs (543 lines; verified T-401/T-402 MESH
  solvers, solve_with_continuation, t401/t402 comps/spec/feed helpers),
  src/eos.rs (24 lines, SRK), src/mesh.rs (49 lines), src/lib.rs
  (221 lines).
- Current wasm_dispatch map in src/lib.rs: cmd 1/2 = column solves,
  cmd 7 = stub returning 0 with OUT_LEN 0, cmd 8 = SRK, cmd 9 = Block
  Thomas; cmds 3, 4, 5, 6 return -1 (unimplemented).
- Python reference to port: python/explorer_model.py (1,696 lines,
  Sections A+B plant model + KPIs/streams), python/balance.py
  (138 lines, legacy run_model).

## Remaining items (exact, for re-dispatch — suggest one slice per turn)

1. Port Sections A+B from python/explorer_model.py to Rust: Wegstein
   recycle loop + R-403 reactor + SRK V-402 flash, coupled to
   column.rs T-401/T-402 solvers; match Python streams/KPIs at defaults.
2. Wire wasm_dispatch cmd 3: full-plant solve returning the full JSON
   payload matching the UI schema, including column stage profiles
   and solver_status. (No serde in Cargo.toml — hand-rolled JSON or
   add serde_json as a declared dependency.)
3. Wire cmd 4: legacy balance.run_model; cmd 5: 1D sweep; cmd 6: 2D
   sweep with deduplicated integer axes for N_t401/N_t402 (15x15 =
   225 points in one FFI call); cmd 7: CSV / Excel-XML exports
   (replacing the current stub).
4. Build wasm32-unknown-unknown release (CARGO_BUILD_JOBS=2, TMPDIR
   on /home); record .wasm byte size.
5. Node.js 1,000-jump adversarial stress test across (N_401, R_401,
   N_402, R_402, feed/reactor swings): verify 1000/1000 converge
   (||r||_inf < 1e-8, mass/enthalpy closure < 1e-6), p99 single
   solve < 5 ms, 15x15 sweep < 500 ms, constant WASM memory,
   0 vendor-name hits.
6. Upload evidence.json (exact 40-hex head_sha, .wasm bytes, timings,
   stress counts) + test.log to payload folder
   1UueeKE4BnylUhQglISqQxRvdKLK86zgm.

## Constraints carried from the brief

- Do NOT touch UI/template.html or ChemCAD (Turn 8 scope).
- T-401 design basis approved: under fixed (T_cond = 45 C,
  P_top = 250 kPa) and reflux ratio R, distillate D = V_0 is a
  dependent output (ChemCAD NXT cross-check is Turn 8).
- Do NOT push main; do NOT deploy Cloudflare.
