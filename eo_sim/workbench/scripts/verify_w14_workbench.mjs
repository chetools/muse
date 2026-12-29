// W14 gate: drag-peek + zero markup leakage, sharded over the 20 cases.
// Mirrors verify_w12/w13 conventions: node wrapper serves eo_sim/ itself,
// embedded python (uv cache) drives Chromium; DISPLAY unset, --no-sandbox.
// Usage: node scripts/verify_w14_workbench.mjs --cases 1-10 --port 5180 --out <dir>
// Exit 0 only if pass; prints summary + JSON, writes <out>/verify_w14_result.json.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const casesArg = arg("--cases", "1-20");
const port = Number(arg("--port", "5180"));
const outDir = path.resolve(arg("--out", "/tmp/workbench_w14_out"));
const workers = arg("--workers", "4");
const m = /^(\d+)-(\d+)$/.exec(casesArg);
if (!m || +m[1] < 1 || +m[2] > 20 || +m[1] > +m[2]) {
  console.error("bad --cases (want start-end within 1-20): " + casesArg);
  process.exit(1);
}
await mkdir(outDir, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const eoRoot = path.resolve(here, "..", ".."); // eo_sim/
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".css": "text/css", ".wasm": "application/wasm", ".png": "image/png" };
const server = createServer(async (req, res) => {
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

const py = String.raw`
import asyncio, json, os, re, sys, time
os.environ.pop("DISPLAY", None); os.environ.pop("WAYLAND_DISPLAY", None)
from playwright.async_api import async_playwright

port, cases_arg, out_dir, workers = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
lo, hi = (int(x) for x in cases_arg.split("-"))
assigned = list(range(lo - 1, hi))  # 0-based indices into W9_CASES tour order
base_url = "http://127.0.0.1:" + port + "/workbench/"

# Leak patterns, tuned against false positives on legitimate text:
#  - "x < 5" / "a > b" never match (tag needs <letter ... >)
#  - lone $ price never matches (needs a paired $...$ with latex-ish chars)
#  - currency pairs never match: "$446 MM/yr at $38/MMBtu" -- a $ that
#    opens LaTeX is never immediately followed by a digit (prices are),
#    and a closing $ is never immediately followed by a digit either.
#    The old pattern false-positived 58x on cases 11-20 where an
#    underscore (K_c etc.) sat between two currency amounts.
#  - "R&D;" never matches (entity name needs >= 2 chars before ;)
PATTERNS = {
    "html_tag": re.compile(r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?/?>"),
    "html_entity": re.compile(r"&(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#[0-9]+|#[xX][0-9a-fA-F]+);"),
    "latex_command": re.compile(r"\\(?:[a-zA-Z]{2,}|[()\[\]])"),
    "latex_dollar": re.compile(
        r"\$(?![\d\s])(?=[^$\n]{0,80}?[\\^_{}])[^$\n]{1,80}?\$(?!\d)"),
    "markdown_bold": re.compile(r"\*\*[^*\n]{1,120}\*\*"),
}

# Pattern self-tests: run at startup, fail loudly on regression.
# (class, text, must_flag) -- currency/lone-price/inequality text is
# legitimate guide copy; $-delimited LaTeX is leakage.
PATTERN_SELF_TESTS = [
    ("latex_dollar", r"$\kappa$", True),
    ("latex_dollar", r"$x^2$", True),
    ("latex_dollar", r"$\frac{a}{b}$", True),
    ("latex_dollar", r"$K_c$", True),
    ("latex_dollar", r"gain $K_c$ rises", True),
    ("latex_dollar", "$446 MM/yr at $38/MMBtu", False),
    ("latex_dollar", "from $446 MM/yr (K_c tuned) to $38/MMBtu", False),
    ("latex_dollar", "costs $38/MMBtu", False),
    ("latex_dollar", "price $5 and tax $2", False),
    ("latex_dollar", "x < 5", False),
    ("html_tag", "x < 5 and a > b", False),
    ("html_tag", '<span class="num-unit">kg</span>', True),
    ("html_entity", "R&D; group", False),
    ("html_entity", "5&nbsp;kg &rarr; done", True),
    ("latex_command", r"\frac{a}{b}", True),
    ("markdown_bold", "**bold**", True),
]
_self_pass = 0
for _cls, _txt, _must in PATTERN_SELF_TESTS:
    _hit = bool(PATTERNS[_cls].search(_txt))
    if _hit != _must:
        print("PATTERN_SELF_TEST_FAIL class=" + _cls
              + " must_flag=" + str(_must) + " text=" + repr(_txt),
              flush=True)
        sys.exit(3)
    _self_pass += 1
PATTERN_SELF_TEST = {"pass": _self_pass, "total": len(PATTERN_SELF_TESTS)}
print("pattern_self_test %d/%d" % (_self_pass, len(PATTERN_SELF_TESTS)),
      flush=True)

COLLECT_JS = """() => {
  const bub = document.getElementById('w12-bubble')
    || document.querySelector('.w12-bubble');
  const ring = document.getElementById('w12-ring');
  const visRect = (e) => {
    if (!e) return null;
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    const vis = !e.hidden && cs.display !== 'none'
      && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    return {visible: vis, left: r.left, top: r.top, right: r.right,
            bottom: r.bottom, width: r.width, height: r.height};
  };
  return {
    caseId: bub ? bub.dataset.caseId : null,
    step: bub ? bub.dataset.step : null,
    bubble: visRect(bub),
    ring: visRect(ring),
    scrollW: bub ? bub.scrollWidth : null,
    clientW: bub ? bub.clientWidth : null,
    textExcess: bub ? Math.max(0, ...[...bub.querySelectorAll(
      '.w12-bubble-head,.w12-bubble-title,.w12-bubble-body,'
      + '.w12-bubble-foot,.w12-bubble-hint')]
      .map(e => e.scrollWidth - e.clientWidth)) : null,
    beakExt: (() => { const bk = document.getElementById('w12-beak');
      if (!bub || !bk) return null;
      const b = bub.getBoundingClientRect(), k = bk.getBoundingClientRect();
      return Math.max(0, k.right - b.right, b.left - k.left,
                      k.bottom - b.bottom, b.top - k.top); })(),
    vw: window.innerWidth, vh: window.innerHeight,
    bodyText: document.body.innerText || '',
    svgText: [...document.querySelectorAll('svg text')]
      .map(e => e.textContent || '').join('\\n'),
  };
}"""

RECT_JS = """() => {
  const bub = document.getElementById('w12-bubble')
    || document.querySelector('.w12-bubble');
  if (!bub) return null;
  const r = bub.getBoundingClientRect(), cs = getComputedStyle(bub);
  const head = bub.querySelector('.w12-bubble-head')
    || document.querySelector('.w12-bubble-head');
  const hr = head ? head.getBoundingClientRect() : null;
  const arrow = document.getElementById('w12-beak')
    || document.querySelector('.w12-beak, [class*=beak], [class*=arrow]');
  const acs = arrow ? getComputedStyle(arrow) : null;
  return {left: r.left, top: r.top, right: r.right, bottom: r.bottom,
          width: r.width, height: r.height, opacity: parseFloat(cs.opacity),
          pointerEvents: cs.pointerEvents, vw: window.innerWidth,
          vh: window.innerHeight,
          head: hr ? {left: hr.left, top: hr.top, width: hr.width,
                      height: hr.height} : null,
          arrow: arrow ? {opacity: parseFloat(acs.opacity),
                          display: acs.display,
                          visibility: acs.visibility} : null};
}"""


async def run_case(browser, sem, idx, case_ids):
    cid = case_ids[idx]
    res = {"index": idx + 1, "case_id": cid, "steps_checked": 0,
           "leak_hits": {k: 0 for k in PATTERNS}, "leak_samples": [],
           "console_errors": 0, "page_errors": 0, "failed_requests": 0,
           "clamp_fails": 0, "overlap_fails": 0, "overlap_not_applicable": 0,
           "overflow_fails": 0, "max_overflow_px": 0,
           "beak_extension_px": 0, "bubble_scroll_excess_px": 0,
           "overlap_max_ox": 0, "overlap_max_oy": 0,
           "overlap_max_area": 0, "overlap_samples": [],
           "drag_spring_back_ok": False,
           "drag_detail": {}, "space_peek_ok": False, "peek_detail": {},
           "png": None, "error": None}
    async with sem:
        ctx = await browser.new_context(
            viewport={"width": 1440, "height": 860},
            permissions=["clipboard-read", "clipboard-write"])
        pg = await ctx.new_page()
        pg.on("console", lambda msg: res.__setitem__(
            "console_errors", res["console_errors"] + 1)
            if msg.type == "error" else None)
        pg.on("pageerror", lambda e: res.__setitem__(
            "page_errors", res["page_errors"] + 1))
        pg.on("requestfailed", lambda r: res.__setitem__(
            "failed_requests", res["failed_requests"] + 1))
        try:
            await pg.goto(base_url + "?tour=off",
                          wait_until="networkidle", timeout=60000)
            await pg.wait_for_function(
                "window.__W9_READY===true && window.__W12_READY===true"
                " && window.W12 && window.W9_CASES"
                " && window.W9_CASES.length===20", timeout=60000)
            await pg.wait_for_timeout(600)
            await pg.click("#btn-open-guide")
            await pg.wait_for_timeout(700)
            await pg.evaluate("window.W9Bridge.setGuideTab('guide')")
            await pg.wait_for_timeout(300)
            await pg.evaluate("window.W9Bridge.selectCase(" + str(idx) + ")")
            await pg.wait_for_timeout(300)
            await pg.evaluate(
                "window.W12.startTourForCase('" + cid + "')")
            await pg.wait_for_function(
                "document.getElementById('w12-bubble')"
                " && document.getElementById('w12-bubble').dataset.caseId === '"
                + cid + "'", timeout=15000)
            await pg.wait_for_timeout(450)
            nsteps = await pg.evaluate(
                "() => document.querySelectorAll("
                "'#guide-body [data-guide-section]').length")
            if not nsteps:
                raise RuntimeError("no drawer sections for case")
            for n in range(nsteps):
                await pg.evaluate("window.W12.setTourStep(" + str(n) + ")")
                await pg.wait_for_timeout(170)
                d = await pg.evaluate(COLLECT_JS)
                res["steps_checked"] += 1
                text = d["bodyText"] + "\n" + d["svgText"]
                for cls, pat in PATTERNS.items():
                    hits = pat.findall(text)
                    if hits:
                        res["leak_hits"][cls] += len(hits)
                        for h in hits[:3]:
                            if len(res["leak_samples"]) < 10:
                                res["leak_samples"].append(
                                    {"step": n + 1, "class": cls,
                                     "snippet": h[:80]})
                b = d["bubble"]
                if not b or not b["visible"]:
                    res["clamp_fails"] += 1
                else:
                    if (b["left"] < -1 or b["top"] < -1
                            or b["right"] > d["vw"] + 1
                            or b["bottom"] > d["vh"] + 1):
                        res["clamp_fails"] += 1
                    ring = d["ring"]
                    if ring and ring["visible"] and ring["width"] > 4 \
                            and ring["height"] > 4:
                        ox = min(b["right"], ring["right"]) - \
                            max(b["left"], ring["left"])
                        oy = min(b["bottom"], ring["bottom"]) - \
                            max(b["top"], ring["top"])
                        if ox > 1 and oy > 1:
                            res["overlap_fails"] += 1
                            res["overlap_max_ox"] = max(
                                res["overlap_max_ox"], round(ox, 1))
                            res["overlap_max_oy"] = max(
                                res["overlap_max_oy"], round(oy, 1))
                            res["overlap_max_area"] = max(
                                res["overlap_max_area"], round(ox * oy))
                            if len(res["overlap_samples"]) < 5:
                                res["overlap_samples"].append(
                                    {"step": n + 1, "ox": round(ox, 1),
                                     "oy": round(oy, 1)})
                    else:
                        res["overlap_not_applicable"] += 1
                # Text overflow = head/title/body/foot/hint wider than
                # their box. Raw bubble scroll excess is dominated by
                # the decorative beak (by design, ~23px on beak=right
                # steps); report both beak extension and raw excess as
                # evidence scalars, gate on the text containers.
                if d["textExcess"] is not None:
                    res["max_overflow_px"] = max(
                        res["max_overflow_px"], d["textExcess"])
                    if d["textExcess"] > 1:
                        res["overflow_fails"] += 1
                if d["beakExt"] is not None:
                    res["beak_extension_px"] = max(
                        res["beak_extension_px"], round(d["beakExt"], 1))
                if d["scrollW"] is not None and d["clientW"] is not None:
                    res["bubble_scroll_excess_px"] = max(
                        res["bubble_scroll_excess_px"],
                        d["scrollW"] - d["clientW"])
                if n == 0:
                    png_name = "case_%02d_%s.png" % (
                        idx + 1, re.sub(r"[^A-Za-z0-9_-]", "_", cid))
                    await pg.screenshot(path=os.path.join(out_dir, png_name))
                    res["png"] = png_name
            # ---- drag-to-peek + spring-back (once per case) ----
            await pg.evaluate("window.W12.setTourStep(0)")
            await pg.wait_for_timeout(300)
            before = await pg.evaluate(RECT_JS)
            if before and before["head"]:
                hx = before["head"]["left"] + before["head"]["width"] / 2
                hy = before["head"]["top"] + before["head"]["height"] / 2
                dx = 120 if before["left"] + before["width"] / 2 < before["vw"] / 2 else -120
                dy = 80 if before["top"] + before["height"] / 2 < before["vh"] / 2 else -80
                await pg.mouse.move(hx, hy)
                await pg.mouse.down()
                await pg.mouse.move(hx + dx, hy + dy, steps=12)
                await pg.wait_for_timeout(120)
                during = await pg.evaluate(RECT_JS)
                moved_dx = during["left"] - before["left"]
                moved_dy = during["top"] - before["top"]
                moved = abs(moved_dx) > 40 and abs(moved_dy) > 25
                arrow = during["arrow"]
                arrow_hidden = bool(arrow) and (
                    arrow["opacity"] < 0.05 or arrow["display"] == "none"
                    or arrow["visibility"] == "hidden")
                await pg.mouse.up()
                t0 = time.monotonic()
                settle_ms = None
                while time.monotonic() - t0 < 1.0:
                    await pg.wait_for_timeout(40)
                    now = await pg.evaluate(RECT_JS)
                    if abs(now["left"] - before["left"]) <= 2 and \
                            abs(now["top"] - before["top"]) <= 2:
                        settle_ms = int((time.monotonic() - t0) * 1000)
                        break
                spring_ok = settle_ms is not None and settle_ms <= 450
                res["drag_detail"] = {
                    "moved_dx": round(moved_dx, 1),
                    "moved_dy": round(moved_dy, 1), "moved": moved,
                    "arrow_present": bool(arrow),
                    "arrow_hidden": arrow_hidden,
                    "settle_ms": settle_ms, "spring_ok": spring_ok}
                res["drag_spring_back_ok"] = bool(
                    moved and arrow_hidden and spring_ok)
                # cleanup so a failed spring cannot poison later checks
                await pg.evaluate(
                    "() => { const b = document.getElementById('w12-bubble');"
                    " if (b) { b.style.transform = ''; b.style.opacity = ''; } }")
            # ---- hold-to-peek via Space (once per case) ----
            await pg.evaluate(
                "() => { if (document.activeElement)"
                " document.activeElement.blur(); }")
            await pg.keyboard.down("Space")
            await pg.wait_for_timeout(300)
            held = await pg.evaluate(RECT_JS)
            await pg.keyboard.up("Space")
            await pg.wait_for_timeout(300)
            restored = await pg.evaluate(RECT_JS)
            held_op = held["opacity"] if held else None
            rest_op = restored["opacity"] if restored else None
            res["peek_detail"] = {
                "held_opacity": held_op,
                "held_pointer_events": held["pointerEvents"] if held else None,
                "restored_opacity": rest_op}
            res["space_peek_ok"] = bool(
                held_op is not None and held_op < 0.15
                and rest_op is not None and rest_op > 0.9)
            await pg.evaluate(
                "() => { const b = document.getElementById('w12-bubble');"
                " if (b) { b.style.opacity = ''; } }")
        except Exception as e:
            res["error"] = str(e)[:300]
        finally:
            await ctx.close()
    return res


async def main():
    t_start = time.monotonic()
    os.makedirs(out_dir, exist_ok=True)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=["--no-sandbox"])
        # case ids in tour order from a probe context
        probe = await browser.new_context(viewport={"width": 1440, "height": 860})
        ppg = await probe.new_page()
        await ppg.goto(base_url + "?tour=off",
                       wait_until="networkidle", timeout=60000)
        await ppg.wait_for_function(
            "window.W9_CASES && window.W9_CASES.length===20", timeout=60000)
        case_ids = await ppg.evaluate("() => window.W9_CASES.map(c => c.id)")
        await probe.close()
        sem = asyncio.Semaphore(max(1, min(workers, len(assigned))))
        results = await asyncio.gather(*[
            run_case(browser, sem, i, case_ids) for i in assigned])
        await browser.close()
    results.sort(key=lambda r: r["index"])
    leak_by_class = {k: sum(r["leak_hits"][k] for r in results)
                     for k in PATTERNS}
    summary = {
        "cases_arg": cases_arg,
        "cases_run": len(results),
        "case_ids": [r["case_id"] for r in results],
        "steps_checked": sum(r["steps_checked"] for r in results),
        "leak_hits": sum(leak_by_class.values()),
        "leak_hits_by_class": leak_by_class,
        "console_errors": sum(r["console_errors"] for r in results),
        "page_errors": sum(r["page_errors"] for r in results),
        "failed_requests": sum(r["failed_requests"] for r in results),
        "clamp_fails": sum(r["clamp_fails"] for r in results),
        "overlap_fails": sum(r["overlap_fails"] for r in results),
        "overlap_not_applicable": sum(
            r["overlap_not_applicable"] for r in results),
        "overflow_fails": sum(r["overflow_fails"] for r in results),
        "max_overflow_px": max(r["max_overflow_px"] for r in results),
        "beak_extension_px": max(r["beak_extension_px"] for r in results),
        "bubble_scroll_excess_px": max(
            r["bubble_scroll_excess_px"] for r in results),
        "overlap_max_ox": max(r["overlap_max_ox"] for r in results),
        "overlap_max_oy": max(r["overlap_max_oy"] for r in results),
        "overlap_max_area": max(r["overlap_max_area"] for r in results),
        "pattern_self_test": PATTERN_SELF_TEST,
        "drag_spring_back_ok": all(
            r["drag_spring_back_ok"] for r in results),
        "drag_spring_back_per_case": {
            r["case_id"]: r["drag_spring_back_ok"] for r in results},
        "space_peek_ok": all(r["space_peek_ok"] for r in results),
        "space_peek_per_case": {
            r["case_id"]: r["space_peek_ok"] for r in results},
        "png_count": sum(1 for r in results if r["png"]),
        "case_errors": sum(1 for r in results if r["error"]),
        "elapsed_sec": round(time.monotonic() - t_start, 1),
        "per_case": results,
    }
    summary["pass"] = bool(
        summary["pattern_self_test"]["pass"]
        == summary["pattern_self_test"]["total"]
        and summary["cases_run"] == len(assigned)
        and summary["steps_checked"] > 0
        and summary["leak_hits"] == 0
        and summary["console_errors"] == 0
        and summary["page_errors"] == 0
        and summary["failed_requests"] == 0
        and summary["clamp_fails"] == 0
        and summary["overlap_fails"] == 0
        and summary["overflow_fails"] == 0
        and summary["drag_spring_back_ok"]
        and summary["space_peek_ok"]
        and summary["png_count"] == len(assigned)
        and summary["case_errors"] == 0)
    with open(os.path.join(out_dir, "verify_w14_result.json"), "w") as f:
        json.dump(summary, f, indent=1)
    print(("PASS" if summary["pass"] else "FAIL") + " verify_w14 cases="
          + cases_arg + " steps=" + str(summary["steps_checked"])
          + " leak_hits=" + str(summary["leak_hits"])
          + " console_errors=" + str(summary["console_errors"])
          + " drag_ok=" + str(summary["drag_spring_back_ok"])
          + " peek_ok=" + str(summary["space_peek_ok"])
          + " pngs=" + str(summary["png_count"]), flush=True)
    print(json.dumps(summary), flush=True)


asyncio.run(main())
`;

const dir = await mkdtemp(path.join(tmpdir(), "w14gate-"));
const pyFile = path.join(dir, "gate.py");
await writeFile(pyFile, py);
const env = { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` };
delete env.DISPLAY; delete env.WAYLAND_DISPLAY;
const child = spawn("uv", ["run", "--no-project", "--offline", "--with", "playwright",
  "python", pyFile, String(port), casesArg, outDir, workers],
  { env, stdio: ["ignore", "pipe", "pipe"] });
const killer = setTimeout(() => child.kill("SIGKILL"), 600000);
let stdout = "", stderr = "";
child.stdout.on("data", d => stdout += d);
child.stderr.on("data", d => stderr += d);
const code = await new Promise(r => child.on("close", r));
clearTimeout(killer);
server.close();
const lines = stdout.trim().split("\n").filter(Boolean);
let summary = null;
try { summary = JSON.parse(lines[lines.length - 1]); } catch { /* crash path */ }
if (code !== 0 || !summary) {
  console.error(stderr.slice(-3000));
  const fallback = { pass: false, gate_exit: code, cases_arg: casesArg,
    error: stderr.slice(-500) };
  await writeFile(path.join(outDir, "verify_w14_result.json"),
    JSON.stringify(fallback, null, 1));
  console.log(JSON.stringify(fallback));
  process.exit(1);
}
console.log(lines.join("\n"));
process.exit(summary.pass ? 0 : 2);
