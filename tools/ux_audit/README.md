# UX Audit Toolkit (P16 extract)

Reusable packaging of the methanol EO page's UX audit machinery
(P14 / P14b / P14c oracle crawler pattern, plus the three overnight
invariants added 2026-12-24: `cross_surface_truth_drift`,
`state_signal_contradiction`, `copy_budget_scope_gap`).

## Files

- `runner.py` — CLI: starts the header-faithful server, runs a
  `ux_crawl.py`-compatible crawler (`--only-checks`, `--only-oracle`,
  `--shard`, `--timeout`), then applies the VACUOUS_PASS gate to the
  report (any invariant with `checked_nodes < 1`, or any finding in
  category `VACUOUS_PASS`, fails the run with exit 2).
- `server.py` — stdlib static server for a web directory: mirrors the
  deployed preview `_headers` (COOP same-origin, COEP credentialless,
  CORP same-origin) and serves `.wasm` as `application/wasm`, on an
  ephemeral 127.0.0.1 port.
- `selftest.py` — unit self-test for the VACUOUS_PASS gate
  (4 cases, stdlib only): `python3 selftest.py` prints
  `SELFTEST PASS (4 cases)`.

## Usage

```
python3 runner.py --web eo_sim/web --crawler eo_sim/ux_crawl.py \
  --only-checks cross_surface_truth_drift,state_signal_contradiction,copy_budget_scope_gap
```

Exit codes: 0 clean, 1 findings present, 2 crawler failure or
VACUOUS_PASS gate failure.

## P22 guardrails (added 2026-12-25)

`guardrails.py` + `test_guardrails.py` (19 unittests, run via
`python3 -m unittest discover -s tools/ux_audit`):
1. VACUOUS_PASS `checked_nodes>=1` (shared with `runner.vacuous_failures`).
2. `--only-checks` Red proof: unknown/empty selection fails, filtering is exact.
3. `base_commit_sha` drift: missing/mismatched base SHA fails (prefix-aware).
4. 30-day rule metadata: rules need `id`/`created`/`review_by`, review window <=30d and not past for active rules.
5. Ephemeral-port local runner + live smoke: `live_smoke()` binds port 0, checks HTTP 200, COOP header, `application/wasm`.
6. 1:1 `after_proof_sheet.png`: real PNG + sidecar `.json` tile count must equal expected count.
Runner CLI now accepts `--base-commit-sha`, `--proof-sheet`, `--expected-tiles`.
