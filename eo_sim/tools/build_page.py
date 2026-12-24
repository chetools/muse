#!/usr/bin/env python3
"""Prepare eo_sim/web/ for serving: copy the verified compiled
kernel beside the page as web/eo_core.wasm and check the shell
references the module entry point. The kernel is never rebuilt
here; rebuilding is a separate, explicit cargo step, and the stage
gate hash-checks the served copy against the recorded kernel.
Serve the folder over HTTP (ES modules and the grid worker do not
load from file URLs):

    python3 -m http.server --directory eo_sim/web 8000
"""
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EO_SIM = os.path.dirname(HERE)
WEB = os.path.join(EO_SIM, "web")
KERNEL_SRC = os.path.join(
    EO_SIM, "target", "wasm32-unknown-unknown", "release",
    "eo_core.wasm")
KERNEL_DST = os.path.join(WEB, "eo_core.wasm")


def main():
    if not os.path.exists(KERNEL_SRC):
        raise SystemExit(
            "compiled kernel missing: " + KERNEL_SRC +
            "\nbuild it explicitly with: cargo build --release "
            "--target wasm32-unknown-unknown -p eo_core")
    index = os.path.join(WEB, "index.html")
    with open(index, encoding="utf-8") as fh:
        shell = fh.read()
    if 'src="js/app.js"' not in shell:
        raise SystemExit("web/index.html does not load js/app.js")
    if "__EO_WASM_B64__" in shell:
        raise SystemExit("placeholder survived in web/index.html")
    for rel in ("js/app.js", "js/solver_worker.js", "js/glossary.js",
                "js/modules_data.js",
                "js/glossary_data.js", "data/grounding.json",
                "css/app.css", "css/studio.css"):
        if not os.path.exists(os.path.join(WEB, rel)):
            raise SystemExit("missing web asset: " + rel)
    shutil.copyfile(KERNEL_SRC, KERNEL_DST)
    print(f"kernel {os.path.getsize(KERNEL_DST)} bytes -> "
          f"{KERNEL_DST}")
    print("serve with: python3 -m http.server --directory "
          "eo_sim/web 8000")


if __name__ == "__main__":
    sys.exit(main())
