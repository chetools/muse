#!/usr/bin/env python3
"""Build eo_sim/web/index.html: embed the compiled eo_core WASM kernel
into web/app.html, replacing the development mock adapter block with the
direct WASM binding. Fails loudly on any missing piece."""
import base64
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EO_SIM = os.path.dirname(HERE)
APP = os.path.join(EO_SIM, "web", "app.html")
OUT = os.path.join(EO_SIM, "web", "index.html")

ADAPTER_JS = r"""
/* BEGIN ADAPTER */
const EO_WASM_B64 = "__EO_WASM_B64__";
const adapter = (() => {
  let kernel = null;
  async function init() {
    if (kernel) return kernel;
    const bin = atob(EO_WASM_B64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const { instance } = await WebAssembly.instantiate(bytes, {});
    kernel = instance.exports;
    return kernel;
  }
  async function call(request) {
    const ex = await init();
    const payload = new TextEncoder().encode(JSON.stringify(request));
    if (payload.length > ex.eo_in_buf_cap()) {
      return { ok: false, error: "request exceeds kernel input buffer" };
    }
    new Uint8Array(ex.memory.buffer, ex.eo_in_buf_ptr(), payload.length).set(payload);
    const t0 = performance.now();
    const rc = ex.eo_dispatch(payload.length);
    const ms = performance.now() - t0;
    if (rc !== 0) return { ok: false, error: "kernel dispatch failed (" + rc + ")" };
    const out = new Uint8Array(ex.memory.buffer, ex.eo_out_buf_ptr(), ex.eo_out_buf_len());
    const response = JSON.parse(new TextDecoder().decode(out));
    if (response && response.ok && (!response.solve_ms || response.solve_ms === 0)) {
      response.solve_ms = ms;
    }
    return response;
  }
  return { call };
})();
/* END ADAPTER */
"""


def main():
    env = dict(os.environ)
    env.setdefault("HOME", "/home/hatch")
    env["PATH"] = os.path.join(env["HOME"], ".cargo", "bin") + os.pathsep + env.get("PATH", "")
    target_dir = env.get("CARGO_TARGET_DIR", os.path.join(EO_SIM, "target"))
    env["CARGO_TARGET_DIR"] = target_dir
    subprocess.run(
        ["cargo", "build", "--release", "--target", "wasm32-unknown-unknown",
         "-p", "eo_core"],
        cwd=EO_SIM, env=env, check=True,
    )
    wasm_path = os.path.join(
        target_dir, "wasm32-unknown-unknown", "release", "eo_core.wasm")
    if not os.path.exists(wasm_path):
        raise SystemExit(f"wasm not found after build: {wasm_path}")
    with open(wasm_path, "rb") as fh:
        wasm = fh.read()
    with open(APP, encoding="utf-8") as fh:
        app = fh.read()
    pattern = re.compile(r"/\* BEGIN ADAPTER \*/.*?/\* END ADAPTER \*/", re.S)
    if not pattern.search(app):
        raise SystemExit("adapter block markers not found in web/app.html")
    adapter = ADAPTER_JS.replace(
        "__EO_WASM_B64__", base64.b64encode(wasm).decode("ascii"))
    page = pattern.sub(lambda _m: adapter.strip(), app, count=1)
    if "__EO_WASM_B64__" in page or "mock" in page.lower().split("begin adapter")[1].split("end adapter")[0]:
        raise SystemExit("mock adapter or placeholder survived the build")
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(page)
    print(f"wasm {len(wasm)} bytes; page {len(page.encode('utf-8'))} bytes -> {OUT}")


if __name__ == "__main__":
    sys.exit(main())
