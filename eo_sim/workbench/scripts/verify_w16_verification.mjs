// Wave 5 Verification tab Playwright audit: KaTeX nodes/errors, raw LaTeX
// leaks in visible text, horizontal overflow, console/page errors.
// Usage: node scripts/verify_w16_verification.mjs --port 5195 [--url <live-url>]
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const port = Number(arg("--port", "5195"));
const liveUrl = arg("--url", "");
const here = path.dirname(fileURLToPath(import.meta.url));
const eoRoot = path.resolve(here, "..", "..");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".css": "text/css", ".wasm": "application/wasm",
  ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf" };
let server = null;
if (!liveUrl) {
  server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (p.endsWith("/")) p += "index.html";
      const file = path.join(eoRoot, p);
      if (!file.startsWith(eoRoot)) { res.writeHead(403); return res.end(); }
      const data = await readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    } catch { res.writeHead(404); res.end("nf"); }
  });
  await new Promise(r => server.listen(port, "127.0.0.1", r));
}
const py = String.raw`
import json, os, re, sys
os.environ.pop("DISPLAY", None); os.environ.pop("WAYLAND_DISPLAY", None)
from playwright.sync_api import sync_playwright
port, live = sys.argv[1], sys.argv[2]
base_url = live or f"http://127.0.0.1:{port}/workbench/?tour=off"
out = {"checks": {}, "console_errors": [], "page_errors": [], "failed_requests": []}
with sync_playwright() as p:
    br = p.chromium.launch(headless=True, args=["--no-sandbox"])
    pg = br.new_context(viewport={"width": 1440, "height": 860}).new_page()
    pg.on("console", lambda m: out["console_errors"].append(m.text[:200]) if m.type == "error" else None)
    pg.on("pageerror", lambda e: out["page_errors"].append(str(e)[:200]))
    pg.on("requestfailed", lambda r: out["failed_requests"].append(r.url[:160]))
    resp = pg.goto(base_url, wait_until="networkidle", timeout=90000)
    out["http_status"] = resp.status if resp else None
    pg.wait_for_function("window.__W9_READY===true", timeout=60000)
    pg.click("#btn-open-guide"); pg.wait_for_timeout(600)
    pg.click("[data-guide-tab='verification']"); pg.wait_for_timeout(1200)
    d = pg.evaluate("""() => {
      const body = document.getElementById('guide-body');
      const drawer = document.getElementById('guide-drawer');
      return {
        katex: body.querySelectorAll('.katex').length,
        katexErrors: body.querySelectorAll('.katex-error').length,
        text: body.innerText || '',
        bodyScrollW: body.scrollWidth, bodyClientW: body.clientWidth,
        drawerScrollW: drawer.scrollWidth, drawerClientW: drawer.clientWidth,
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        katexLoaded: typeof window.katex !== 'undefined',
        tabActive: document.querySelector("[data-guide-tab='verification']").classList.contains('active'),
        tabLabel: document.querySelector("[data-guide-tab='verification']").textContent.trim(),
        heading: (body.querySelector("h2") || {}).textContent || "",
        provenanceCollapsed: (() => { const d = body.querySelector("details[data-provenance]"); return !!d && !d.open; })(),
        glossAcronyms: [...body.querySelectorAll("abbr.w12-gloss")].map(e => e.dataset.acronym),
      };
    }""")
    out.update({k: v for k, v in d.items() if k != "text"})
    leaks = re.findall(r"\$\$|\\\(|\\\)|\\frac|\\sum|\\Delta|\\[a-zA-Z]{2,}", d["text"])
    out["raw_latex_leaks"] = len(leaks); out["leak_samples"] = leaks[:5]
    leaked = re.findall(r"\.(?:json|js|mjs|py|rs|toml)\b|SECTION_[A-Z]|hero_grid|\bfixture\b|\breplica\b|[a-z]{2,}_[a-z]{2,}", d["text"])
    out["leaked_tokens"] = len(leaked); out["leaked_samples"] = leaked[:5]
    out["tab_label"] = d["tabLabel"]; out["gloss_acronyms"] = d["glossAcronyms"]
    pg.evaluate("document.querySelector('details[data-provenance] summary').click()")
    pg.wait_for_timeout(400)
    full_text = pg.evaluate("document.getElementById('guide-body').innerText || ''")
    out["checks"] = {
      "http_200": out["http_status"] == 200,
      "katex_loaded_local": d["katexLoaded"],
      "katex_nodes_ge_10": d["katex"] >= 10,
      "katex_errors_0": d["katexErrors"] == 0,
      "raw_latex_leaks_0": len(leaks) == 0,
      "no_horizontal_overflow": d["bodyScrollW"] <= d["bodyClientW"] + 1 and d["docOverflow"] <= 1,
      "console_errors_0": len(out["console_errors"]) == 0,
      "page_errors_0": len(out["page_errors"]) == 0,
      "verdict_labelled": "labelled model-form differences" in d["text"],
      "citations_present": "Sander" in full_text and "Graboski" in full_text,
      "benchmark_present": "R-403" in full_text and "T-402" in full_text,
      "tab_label_build_qa": d["tabLabel"] == "Build & QA",
      "heading_build_qa": d["heading"].strip() == "Build & QA",
      "provenance_collapsed_default": d["provenanceCollapsed"],
      "leaked_tokens_0": len(leaked) == 0,
      "gloss_wired_ge_4": len(set(d["glossAcronyms"])) >= 4,
    }
    br.close()
out["pass"] = all(out["checks"].values())
print(json.dumps(out))
sys.exit(0 if out["pass"] else 1)
`;
const dir = await mkdtemp(path.join(tmpdir(), "w16-"));
const pyFile = path.join(dir, "audit.py");
await writeFile(pyFile, py);
const child = spawn("python3", [pyFile, String(port), liveUrl], { stdio: "inherit" });
child.on("exit", (code) => { if (server) server.close(); process.exit(code ?? 1); });
