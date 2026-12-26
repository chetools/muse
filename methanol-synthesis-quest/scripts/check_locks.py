#!/usr/bin/env python3
"""Phase A lock gate: contract hashes, contract_sha, protected core."""
import hashlib, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTRACT_SHA = "8356bea48a9bbb38866bca75d7da007d90bf4c2fd0f23a526a9283bb9817b9ac"
BASE = "b15ba2e9dbbd570193e0baf9849e54b5d8a75b7b"
fails = []

def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + detail if detail else ""))
    if not ok:
        fails.append(name)

def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()

# 1. locks.sha256 entries verify verbatim
locks = ROOT / "contracts/locks.sha256"
entries = [l.split() for l in locks.read_text().splitlines() if l.strip()]
bad = [rel for h, rel in entries if not (ROOT / rel).exists() or sha(ROOT / rel) != h]
check("locks_sha256_entries", not bad and len(entries) == 11, f"entries={len(entries)} bad={bad}")

# 2. contract_sha is sha256 of locks.sha256 itself
got = sha(locks)
check("contract_sha", got == CONTRACT_SHA, got)

# 3. contracts untouched vs git HEAD (any touch after the unpack commit fails)
def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT.parent, capture_output=True, text=True).stdout.strip()
dirty = git("status", "--porcelain", "--", "methanol-synthesis-quest/contracts")
diff = git("diff", "HEAD", "--", "methanol-synthesis-quest/contracts")
check("contracts_clean_vs_head", not dirty and not diff, dirty or "clean")

# 4. protected core: zero diff vs base, wasm hash prefix
prot = git("diff", BASE, "--", "eo_sim/web/eo_core.wasm", "eo_core", "eo_physics",
           "methanol-synthesis-plant/template.html")
check("protected_core_zero_diff", not prot, "diff bytes=" + str(len(prot)))
wasm = ROOT.parent / "eo_sim/web/eo_core.wasm"
check("wasm_sha_prefix", wasm.exists() and sha(wasm).startswith("ff93073a"),
      sha(wasm)[:8] if wasm.exists() else "missing")

print(f"check_locks: {'FAIL ' + ','.join(fails) if fails else 'PASS'}")
sys.exit(1 if fails else 0)
