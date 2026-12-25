#!/usr/bin/env python3
"""Reusable UX audit runner (P16 extract).

Packages the P14/P14b/P14c oracle crawler pattern and the
2026-12-24 overnight invariants (cross_surface_truth_drift,
state_signal_contradiction, copy_budget_scope_gap) behind one CLI:

  python3 runner.py --web DIR --crawler PATH [--only-checks a,b]
                    [--only-oracle] [--shard k/N] [--timeout S]
                    [--out-dir DIR]

Starts the header-faithful server (server.py) on an ephemeral
127.0.0.1 port, runs the crawler against it, then applies the
VACUOUS_PASS gate to the crawler report: any invariant that ran
with checked_nodes < 1, or any finding in category VACUOUS_PASS,
fails the run (exit 2) even when the finding count is zero.
Exit 0: crawl completed, gate passed. Exit 1: findings present.
"""
import argparse, json, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def vacuous_failures(report):
    """Return the list of VACUOUS_PASS problems in a crawler report."""
    out = []
    for inv in report.get("new_invariants", []):
        if inv.get("checked_nodes", 0) < 1:
            out.append("%s: checked_nodes=%s" % (inv.get("id"),
                                                 inv.get("checked_nodes")))
    for f in report.get("findings", []):
        if f.get("category") == "VACUOUS_PASS":
            out.append("finding: %s" % f.get("detail"))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--web", required=True, type=Path)
    ap.add_argument("--crawler", required=True, type=Path,
                    help="ux_crawl.py-compatible crawler script")
    ap.add_argument("--only-checks", default=None)
    ap.add_argument("--only-oracle", action="store_true")
    ap.add_argument("--shard", default="0/1")
    ap.add_argument("--timeout", type=float, default=800)
    ap.add_argument("--out-dir", type=Path, default=Path("/tmp/ux_audit_out"))
    ap.add_argument("--base-commit-sha", default=None, help="expected base_commit_sha; drift fails (P22)")
    ap.add_argument("--proof-sheet", type=Path, default=None, help="after_proof_sheet.png to verify 1:1")
    ap.add_argument("--expected-tiles", type=int, default=None)
    args = ap.parse_args(argv)

    server = subprocess.Popen(
        [sys.executable, str(HERE / "server.py"), str(args.web)],
        stdout=subprocess.PIPE, text=True)
    try:
        port = int(server.stdout.readline().strip())
        url = "http://127.0.0.1:%d/index.html" % port
        cmd = [sys.executable, str(args.crawler), "--url", url,
               "--out-dir", str(args.out_dir), "--shard", args.shard,
               "--timeout", str(args.timeout)]
        if args.only_checks:
            cmd += ["--only-checks", args.only_checks]
        if args.only_oracle:
            cmd += ["--only-oracle"]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        sys.stdout.write(proc.stdout[-2000:])
        if proc.returncode != 0:
            print("crawler failed rc=%d" % proc.returncode)
            return 2
    finally:
        server.terminate()

    report_path = args.out_dir / "findings.json"
    report = json.loads(report_path.read_text())
    vac = vacuous_failures(report)
    # P22 guardrails: base drift + proof sheet (fail closed, exit 2)
    try:
        sys.path.insert(0, str(HERE))
        from guardrails import base_drift_failures, proof_sheet_failures, parse_only_checks
        if args.base_commit_sha:
            drift = base_drift_failures(report, args.base_commit_sha)
            if drift:
                print("BASE_DRIFT gate FAILED: %s" % drift); return 2
        if args.proof_sheet:
            pf = proof_sheet_failures(args.proof_sheet, args.expected_tiles)
            if pf:
                print("PROOF_SHEET gate FAILED: %s" % pf); return 2
        if args.only_checks:
            known = [i.get("id") for i in report.get("new_invariants", [])]
            if known:
                _, errs = parse_only_checks(args.only_checks, known)
                if errs:
                    print("ONLY_CHECKS Red gate FAILED: %s" % errs); return 2
    except SystemExit:
        raise
    except Exception as exc:
        print("P22 guardrail error: %s" % exc); return 2
    if vac:
        print("VACUOUS_PASS gate FAILED: %s" % vac)
        return 2
    n = len(report.get("findings", []))
    print("UX audit: findings=%d invariants=%s" % (
        n, [(i["id"], i["checked_nodes"], i["status"])
            for i in report.get("new_invariants", [])]))
    return 0 if n == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
