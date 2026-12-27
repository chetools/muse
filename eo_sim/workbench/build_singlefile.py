#!/usr/bin/env python3
"""Optional helper to inspect sizes or verify all modular files are present."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REQUIRED = [
    "index.html",
    "styles/workbench.css", "styles/pfd.css", "styles/reader.css",
    "content/scenario-guides.json", "content/output-docs.json", "content/system-guides.json",
    "data/formatters.js", "data/pfd-geometry.js", "data/output-catalog.js", "data/scenarios.js", "data/precomputed-grids.js",
    "solver/contract.js", "solver/surrogate-adapter.js", "solver/wasm-adapter.stub.js", "solver/wasm-adapter.js", "solver/eo-worker.js",
    "ui/state.js", "ui/sliders.js", "ui/plots-1d.js", "ui/plots-2d.js",
    "ui/pfd-renderer.js", "ui/reader-drawer.js", "ui/app.js",
]

total = 0
for rel in REQUIRED:
    p = ROOT / rel
    assert p.exists(), f"Missing {rel}"
    sz = p.stat().st_size
    total += sz
    if rel.endswith(".json"):
        json.loads(p.read_text(encoding="utf-8"))
    print(f"{rel:36s} {sz:8,d} B")
print(f"{'TOTAL':36s} {total:8,d} B")
