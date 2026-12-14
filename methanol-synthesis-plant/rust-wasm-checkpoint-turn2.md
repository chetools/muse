# methanol-rust-wasm-mesh — Turn 2 checkpoint (2026-12-12 19:29:20 EST)

Status: CHECKPOINT (soft budget). Partial kernel landed; full plant/UI NOT done. Nothing pushed to main, no deploy.

## Verified this turn
- Export-retention pitfall RESOLVED as a false alarm, with evidence: the Turn 1 .wasm (189 bytes) DOES export memory, wasm_in_buf_ptr, wasm_in_buf_cap, wasm_out_buf_ptr, wasm_out_buf_len, wasm_dispatch and they are callable from Node WebAssembly.instantiate (dispatch(7,0)=0, cap=65536, memory=1376256 bytes; in_ptr=1048576, out_ptr=1114112). The buffers are zero-initialised BSS in linear memory, not file bytes, so file size does not measure them. strip=true is retained. A strip=false experiment (1.58 MB, debug info) was reverted.
- SRK cubic EOS ported (src/eos.rs): Z-cubic, vapour/liquid root selection, zero-alloc fixed arrays; ideal-limit unit test passes (Z in 0.9..1.1 for methane-like pure at 300 K, 1 atm).
- Block-tridiagonal Block Thomas LU solver (src/mesh.rs): m <= 10, N <= 100, static arena ARENA_FLOATS = 100*3*100+100*10 floats (~248 KiB), Gauss-Jordan block inversion with partial pivoting, singular pivot returns -2. Scalar-chain residual test passes.
- 1,000-jump deterministic pseudo-random stress inside the mesh test: 1000/1000 diagonally-dominant block systems (m=2, N=3..22) solved with code 0. NOTE: this is a solver-kernel stress, NOT the brief's full-plant (N_401,R_401,N_402,R_402,feed) stress — that remains undone.
- cargo test: 4 passed, 0 failed. Vendor-name scan of rust-wasm/src + Cargo.toml: 0 hits.

## Remaining (turns 3-4)
1. Wire eos/mesh into wasm_dispatch (currently only cmd 7 implemented; other cmds return -1 honestly) — dead-code elimination will then retain them in the .wasm.
2. Full MESH Naphtali-Sandholm residuals for T-402 (binary NRTL total condenser, enthalpy balance, N_f rule) and T-401 (8-species partial condenser, 45 C / 250 kPa, N_f rule), Tier-1/2/3 continuation, Sections A/B (Wegstein, R-403, V-402 flash), legacy balance + CSV/Excel exports.
3. Full-plant 1,000-jump stress with the brief's convergence/perf gates (||r||_inf<1e-8, closure<1e-6, p99<5 ms, 225-pt sweep<500 ms).
4. UI wiring (N_DOF 8->11 etc.), ChemCAD parity on nvidia4060, build_page.py + verify_page.py 100%.
5. evidence.json/test.log upload to payload folder 1mqQDTW3nLYNBX2dw7Y0v_x-MBG1UT1U1 (not done this turn; evidence.json committed beside this file in rust-wasm/evidence-turn2.json).
