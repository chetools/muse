"""ChemCAD Property Vault core: 3-state sparse BIPs, age+zstd sealing,
round-trip oracle, atomic shard-before-index commit. Encrypt-only: this
module never holds a private key."""
import hashlib, json, re, subprocess
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path

AGE_PUBKEY_RE = re.compile(r"^age1[0-9a-z]{58}$")
PURE_TOL = 0.005   # 0.5% pure-property oracle tolerance (seam spec s.4)
K_TOL = 0.01       # 1.0% binary K-value oracle tolerance

class BIPState(str, Enum):
    MEASURED_NONZERO = "measured_nonzero"
    EXPLICIT_ZERO = "explicit_zero"
    MISSING_NOT_IN_DB = "missing_not_in_db"

@dataclass
class SparseBIP:
    comp_i: str; comp_j: str; model: str; state: BIPState
    params: list | None; unit_basis: str; t_range_k: list | None
    def __post_init__(self):
        if self.state is BIPState.MEASURED_NONZERO:
            if not self.params or all(p == 0 for p in self.params):
                raise ValueError("measured_nonzero requires a non-zero param")
        elif self.state is BIPState.EXPLICIT_ZERO:
            if self.params is None or any(p != 0 for p in self.params):
                raise ValueError("explicit_zero requires all-zero params")
        elif self.state is BIPState.MISSING_NOT_IN_DB:
            if self.params is not None:
                raise ValueError("missing_not_in_db requires params=None")
    @property
    def warning_flag(self): return self.state is BIPState.MISSING_NOT_IN_DB
    def to_dict(self):
        return {"comp_i": self.comp_i, "comp_j": self.comp_j, "model": self.model,
                "status": self.state.value, "params": self.params,
                "unit_basis": self.unit_basis, "T_range_K": self.t_range_k,
                "warning": self.warning_flag}

def canonical_json(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")

def seal_bytes(plaintext_json: bytes, public_key: str) -> bytes:
    """zstd-compress then age-encrypt to the vault public key (encrypt-only)."""
    if not AGE_PUBKEY_RE.match(public_key or ""):
        raise ValueError(f"invalid age public key: {public_key!r}")
    z = subprocess.run(["zstd", "-q", "-c"], input=plaintext_json, capture_output=True, check=True).stdout
    return subprocess.run(["age", "-r", public_key], input=z, capture_output=True, check=True).stdout

class OracleMismatch(Exception): pass

def check_oracle(candidate: dict, live: dict, kind: str = "pure"):
    tol = PURE_TOL if kind == "pure" else K_TOL
    for k, lv in live.items():
        if k not in candidate: raise OracleMismatch(f"missing {k}")
        if lv == 0:
            if candidate[k] != 0: raise OracleMismatch(f"{k}: live 0 vs {candidate[k]}")
        elif abs(candidate[k] - lv) / abs(lv) > tol + 1e-12:
            raise OracleMismatch(f"{k}: rel err {abs(candidate[k]-lv)/abs(lv):.4%} > {tol:.2%}")

def _default_index_writer(path: Path, text: str): path.write_text(text)

def commit_shard(shard_bytes: bytes, shard_path: Path, index_path: Path,
                 index_entry: dict, trace=None, _index_writer=None):
    """Atomic commit point: shard written+verified (size+sha256) FIRST,
    coverage index updated LAST. Index failure leaves index unchanged."""
    trace = trace or (lambda s: None)
    shard_path.parent.mkdir(parents=True, exist_ok=True)
    shard_path.write_bytes(shard_bytes); trace("shard_write")
    got = shard_path.read_bytes()
    if len(got) != len(shard_bytes) or hashlib.sha256(got).digest() != hashlib.sha256(shard_bytes).digest():
        raise IOError("shard verify failed (size/sha256)")
    trace("shard_verify")
    idx = json.loads(index_path.read_text()) if index_path.exists() else {}
    idx.setdefault("batches", []).append(index_entry)
    (_index_writer or _default_index_writer)(index_path, json.dumps(idx, indent=2))
    trace("index_update")
    return {"sha256": hashlib.sha256(shard_bytes).hexdigest(), "bytes": len(shard_bytes)}

def bip_pairs(new_components: list, prior_components: list):
    """Within-batch pairs plus cross-batch pairs vs all prior components."""
    pairs = set()
    allc = list(new_components) + list(prior_components)
    for a_idx, a in enumerate(new_components):
        for b in list(new_components)[a_idx+1:] + list(prior_components):
            pairs.add((a, b))
    return sorted(pairs)
