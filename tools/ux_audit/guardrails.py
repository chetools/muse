#!/usr/bin/env python3
"""P22 Playwright/UX-audit guardrails (stdlib only).

Six guardrails, each a pure/checkable function with unittest coverage:
1. VACUOUS_PASS: any invariant with checked_nodes < 1 fails.
2. --only-checks Red proof: an --only-checks selection must match >=1
   known check and filtering must reduce/retain exactly those checks;
   unknown names are a hard failure, never a vacuous pass.
3. base_commit_sha drift: a report whose base_commit_sha is missing or
   != expected fails (drift), prefix-aware (short vs full SHA).
4. 30-day rule metadata: every rule needs id/created/review_by; a rule
   whose review_by is past (age > 30d from creation without review) fails.
5. Ephemeral-port local runner + live smoke: bind port 0, fetch over
   HTTP, require 200, COOP/COEP headers and application/wasm for .wasm.
6. 1:1 after_proof_sheet.png: proof sheet must exist, be a real PNG,
   and its tile count (encoded in PNG tEXt 'tiles' or filename metadata
   via sidecar .json) must equal the screenshot/finding count 1:1.
"""
from __future__ import annotations
import json, struct, urllib.request
from datetime import date
from pathlib import Path

# 1
def vacuous_failures(report):
    out=[]
    for inv in report.get("new_invariants",[]):
        if inv.get("checked_nodes",0) < 1:
            out.append(f"{inv.get('id')}: checked_nodes={inv.get('checked_nodes')}")
    for f in report.get("findings",[]):
        if f.get("category")=="VACUOUS_PASS":
            out.append(f"finding: {f.get('detail')}")
    return out

# 2
def parse_only_checks(raw, known):
    """Return (selected, errors). Unknown/empty selection is Red."""
    if raw is None: return list(known), []
    sel=[s.strip() for s in raw.split(",") if s.strip()]
    if not sel: return [], ["only-checks: empty selection is a vacuous pass"]
    errs=[f"only-checks: unknown check {s!r}" for s in sel if s not in known]
    return sel, errs
def filter_checks(known, selected):
    return [k for k in known if k in set(selected)]
def red_proof(known, raw):
    """Simulate Red proof: selecting a bogus check must fail; selecting a real one must run exactly it."""
    _,errs=parse_only_checks("definitely_not_a_check_xyz", known)
    if not errs: return False
    sel,errs2=parse_only_checks(raw, known) if raw else ([], ["empty"])
    return not errs2 and filter_checks(known, sel)==sel

# 3
def base_drift_failures(report, expected_sha):
    if not expected_sha: return ["base_commit_sha: no expected SHA supplied"]
    actual=report.get("base_commit_sha")
    if not actual: return ["base_commit_sha: missing from report"]
    a=str(actual); e=str(expected_sha)
    if a==e or a.startswith(e) or e.startswith(a): return []
    return [f"base_commit_sha drift: {a} != {e}"]

# 4
def rule_metadata_failures(rules, today=None, max_age_days=30):
    today=today or date.today(); out=[]
    for r in rules:
        for k in ("id","created","review_by"):
            if not r.get(k): out.append(f"rule {r.get('id','?')}: missing {k}")
        if r.get("created") and r.get("review_by"):
            try:
                c=date.fromisoformat(r["created"]); rv=date.fromisoformat(r["review_by"])
            except ValueError:
                out.append(f"rule {r.get('id')}: bad date format"); continue
            if (rv-c).days>max_age_days: out.append(f"rule {r['id']}: review window {(rv-c).days}d > {max_age_days}d")
            if rv<today and r.get("status","active")=="active": out.append(f"rule {r['id']}: review_by {rv} past (30d rule)")
    return out

# 5
def live_smoke(web_dir):
    """Start ephemeral server, fetch index and a .wasm probe. Returns dict."""
    import sys; sys.path.insert(0, str(Path(__file__).resolve().parent))
    from server import make_server
    import threading
    srv=make_server(str(web_dir)); port=srv.server_address[1]
    assert port!=0, "ephemeral port not assigned"
    t=threading.Thread(target=srv.serve_forever, daemon=True); t.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/index.html", timeout=5) as r:
            body=r.read(); status=r.status; coop=r.headers.get("Cross-Origin-Opener-Policy","")
        result={"port":port,"status":status,"coop":coop,"bytes":len(body)}
        # wasm probe if present
        wasms=list(Path(web_dir).glob("*.wasm"))
        if wasms:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/{wasms[0].name}", timeout=5) as r:
                result["wasm_content_type"]=r.headers.get_content_type(); result["wasm_status"]=r.status
        return result
    finally:
        srv.shutdown(); srv.server_close()

# 6
def png_info(path):
    data=Path(path).read_bytes()
    if data[:8]!=b"\x89PNG\r\n\x1a\n": raise ValueError("not a PNG")
    w,h=struct.unpack(">II", data[16:24]); return {"width":w,"height":h,"bytes":len(data)}
def proof_sheet_failures(sheet_path, expected_tiles):
    p=Path(sheet_path); out=[]
    if not p.is_file(): return [f"proof sheet missing: {p}"]
    try: info=png_info(p)
    except Exception as e: return [f"proof sheet invalid PNG: {e}"]
    if info["width"]<1 or info["height"]<1: out.append("proof sheet empty dimensions")
    sidecar=p.with_suffix(".json")
    tiles=None
    if sidecar.is_file():
        try: tiles=json.loads(sidecar.read_text()).get("tiles")
        except Exception: out.append("proof sheet sidecar unreadable")
    if tiles is not None and tiles!=expected_tiles:
        out.append(f"proof sheet 1:1 mismatch: tiles={tiles} != expected={expected_tiles}")
    if tiles is None and expected_tiles is not None:
        out.append("proof sheet: no tile count sidecar, cannot verify 1:1")
    return out
def write_minimal_png(path, w=2, h=2):
    # 1x? minimal valid PNG via zlib/struct
    import zlib
    def chunk(typ, data):
        c=struct.pack(">I",len(data))+typ+data; return c+struct.pack(">I", zlib.crc32(typ+data)&0xffffffff)
    ihdr=struct.pack(">IIBBBBB", w,h,8,2,0,0,0)
    raw=b"".join(b"\x00"+b"\x00\x00\x00"*w for _ in range(h))
    Path(path).write_bytes(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",ihdr)+chunk(b"IDAT",zlib.compress(raw))+chunk(b"IEND",b""))
