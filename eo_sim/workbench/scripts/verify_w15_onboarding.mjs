// W15 Guided Process Onboarding Playwright Gate (1440x860 + 390x844)
// Usage: node eo_sim/workbench/scripts/verify_w15_onboarding.mjs --port 4173
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const port = Number(arg("--port", "4173"));
const proofOut = arg("--proof-out", "/tmp/workbench_w15_onboarding_proof_20261229_r1.png");
const here = path.dirname(fileURLToPath(import.meta.url));
const eoRoot = path.resolve(here, "..", "..");
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".css": "text/css", ".wasm": "application/wasm", ".png": "image/png"
};

const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(eoRoot, p);
    if (!file.startsWith(eoRoot)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("nf");
  }
});
await new Promise(r => server.listen(port, "127.0.0.1", r));

const py = String.raw`
import json, os, re, sys
os.environ.pop("DISPLAY", None); os.environ.pop("WAYLAND_DISPLAY", None)
from playwright.sync_api import sync_playwright

port, proof = sys.argv[1], sys.argv[2]
base_url = f"http://127.0.0.1:{port}/workbench/"
out = {"checks": {}, "console_errors": [], "page_errors": []}

def check(name, ok):
    out["checks"][name] = bool(ok)

with sync_playwright() as p:
    br = p.chromium.launch(headless=True)
    ctx = br.new_context(viewport={"width": 1440, "height": 860})
    pg = ctx.new_page()
    pg.on("console", lambda m: out["console_errors"].append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: out["page_errors"].append(str(e)))

    pg.goto(base_url, wait_until="networkidle", timeout=60000)
    pg.wait_for_selector("#onboarding-doc-pane", state="visible", timeout=10000)

    check("first_visit_doc_visible", pg.locator("#onboarding-doc-pane").is_visible())
    check("first_visit_plots_hidden", not pg.locator("#plots-pane").is_visible())
    check("first_visit_pfd_visible", pg.locator("#pfd-pane").is_visible())

    # Prose hygiene check on rendered onboarding text
    doc_txt = pg.locator("#onboarding-doc-pane").inner_text()
    check("zero_em_dash", "\u2014" not in doc_txt)
    check("zero_vendor_leak", not re.search(r"chemcad|aspen|hysys", doc_txt, re.I))
    check("zero_raw_markup", not re.search(r"<sub|<sup|\\frac", doc_txt))

    # Step through Beats 1 -> 10
    for beat_n in range(2, 11):
        pg.click("#w15-btn-next")
        pg.wait_for_timeout(150)
        if beat_n == 8:
            check("beat8_reveals_plots", pg.locator("#plots-pane").is_visible() and not pg.locator("#onboarding-doc-pane").is_visible())
        if beat_n == 9:
            lbl = pg.locator("#btn-case-label").inner_text()
            check("beat9_3x3_preview_s5_01", "S5-04" in lbl)

    # Finish Beat 10
    pg.click("#w15-btn-next")
    pg.wait_for_timeout(150)
    check("finish_returns_s1_01", "S1-01" in pg.locator("#btn-case-label").inner_text())
    check("localstorage_persisted", pg.evaluate("localStorage.getItem('meoh_wb_w15_intro_done')") == "1")

    # Reload skips onboarding; Process Intro button re-opens it
    pg.reload(wait_until="networkidle", timeout=60000)
    pg.wait_for_timeout(200)
    check("reload_skips_intro", pg.locator("#plots-pane").is_visible() and not pg.locator("#onboarding-doc-pane").is_visible())
    pg.click("#btn-process-intro")
    pg.wait_for_timeout(150)
    check("reopen_works", pg.locator("#onboarding-doc-pane").is_visible())
    pg.screenshot(path=proof)
    pg.click("#btn-skip-onboarding")
    pg.wait_for_timeout(150)
    check("skip_works", pg.locator("#plots-pane").is_visible())

    # Narrow mobile viewport check
    mctx = br.new_context(viewport={"width": 390, "height": 844})
    mpg = mctx.new_page()
    mpg.goto(base_url, wait_until="networkidle", timeout=60000)
    mpg.wait_for_selector("#onboarding-doc-pane", state="visible", timeout=10000)
    overflow = mpg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 2")
    check("mobile_no_h_overflow", not overflow)
    br.close()

check("zero_console_errors", len(out["console_errors"]) == 0 and len(out["page_errors"]) == 0)
all_ok = all(out["checks"].values())
print(json.dumps({"passed": all_ok, **out}, indent=2))
sys.exit(0 if all_ok else 1)
`;

const dir = await mkdtemp(path.join(tmpdir(), "w15-"));
const pyFile = path.join(dir, "run.py");
await writeFile(pyFile, py, "utf-8");

const child = spawn("python3", [pyFile, String(port), proofOut], { stdio: "inherit" });
child.on("close", code => {
  server.close();
  process.exit(code ?? 1);
});
