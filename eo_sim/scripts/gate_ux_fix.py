#!/usr/bin/env python3
"""Deterministic 4-stage gate for the EO PFD/tutorial UX fix.

State and strikes live in /tmp/eo_ux_fix_gates.json. Frozen Rust
crates and every .wasm copy are hash-verified before and after each
stage audit. A stage that fails twice is BLOCKED and later runs of
that stage fail closed without weakening any check.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
EO_SIM = os.path.dirname(HERE)
REPO = os.path.dirname(EO_SIM)
WEB = os.path.join(EO_SIM, "web")
STATE_PATH = "/tmp/eo_ux_fix_gates.json"
DEPLOY_PATH = "/tmp/eo_ux_deploy.json"
PREVIEW = "https://methanol-eo-chetools.pages.dev"
PRODUCTION = "https://methanol-synthesis-plant-chetools.pages.dev"
STAGES = {
    1: "P7 PFD SVG zero-overlap fix",
    2: "P8 guided tutorial player",
    3: "5-viewport responsive and overlap audit",
    4: "Preview redeploy and live verify",
}
PRONOUN_RE = re.compile(r"\b(you|your|yours|we|our|ours|I|my|mine)\b")
VENDOR_RE = re.compile(
    r"\b(Aspen|HYSYS|ChemCAD|Pro/II|UniSim|gPROMS|AVEVA|Petro-SIM|"
    r"VMGSim|OLGA|PIPEPHASE)\b", re.I)


class GateFailure(Exception):
    pass


def progress(done, step):
    print('@@PROGRESS ' + json.dumps(
        {"done": done, "total": 4, "step": step}), flush=True)


def sha256_bytes(raw):
    return hashlib.sha256(raw).hexdigest()


def sha256_file(path):
    with open(path, "rb") as fh:
        return sha256_bytes(fh.read())


def frozen_files():
    out = {}
    crates = os.path.join(EO_SIM, "crates")
    for root, dirs, files in os.walk(crates):
        dirs.sort()
        for name in sorted(files):
            path = os.path.join(root, name)
            out[os.path.relpath(path, REPO)] = sha256_file(path)
    for rel in ("eo_sim/web/eo_core.wasm",
                "eo_sim/target/wasm32-unknown-unknown/release/eo_core.wasm"):
        path = os.path.join(REPO, rel)
        if os.path.exists(path):
            out[rel] = sha256_file(path)
    return out


def load_state():
    if os.path.exists(STATE_PATH):
        with open(STATE_PATH, encoding="utf-8") as fh:
            return json.load(fh)
    return {"hashes": {}, "stages": {}}


def save_state(state):
    with open(STATE_PATH, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=2, sort_keys=True)


def verify_hashes(state):
    recorded = state.get("hashes") or {}
    if not recorded:
        raise GateFailure("no frozen hashes recorded; run --init")
    current = frozen_files()
    problems = []
    for rel, digest in sorted(recorded.items()):
        if rel not in current:
            problems.append(f"frozen file missing: {rel}")
        elif current[rel] != digest:
            problems.append(f"frozen file changed: {rel}")
    for rel in sorted(current):
        if rel not in recorded:
            problems.append(f"new file inside frozen tree: {rel}")
    if problems:
        raise GateFailure("; ".join(problems))
    return len(recorded)


def git_sha():
    out = subprocess.run(["git", "-C", REPO, "rev-parse", "HEAD"],
                         capture_output=True, text=True)
    return out.stdout.strip()


def node_check():
    js_dir = os.path.join(WEB, "js")
    files = sorted(f for f in os.listdir(js_dir) if f.endswith(".js"))
    for name in files:
        out = subprocess.run(["node", "--check", os.path.join(js_dir, name)],
                             capture_output=True, text=True)
        if out.returncode != 0:
            raise GateFailure(f"node --check {name}: {out.stderr[:400]}")
    return len(files)


def ensure_playwright():
    try:
        import playwright  # noqa: F401
        return
    except ImportError:
        for candidate in ("~/.cache/besttake-pw-e2e/venv/bin/python",
                          "~/workspace/.venvs/qa-playwright/bin/python"):
            venv = os.path.expanduser(candidate)
            if os.path.exists(venv) and os.path.abspath(sys.executable) != \
                    os.path.abspath(venv):
                os.execv(venv, [venv, os.path.abspath(__file__)] +
                         sys.argv[1:])
        raise GateFailure("playwright is not available")


class Server:
    def __enter__(self):
        web = WEB

        class Handler(SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=web, **kwargs)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever,
                         daemon=True).start()
        return self.base

    def __exit__(self, *exc):
        self.server.shutdown()


OVERLAP_JS = r"""
() => {
  const rect = e => { const r = e.getBoundingClientRect();
    return {x:r.x, y:r.y, w:r.width, h:r.height, r:r.right, b:r.bottom}; };
  const inter = (a, b) => [
    Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x)),
    Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y))];
  const hit = (a, b) => { const [w, h] = inter(a, b);
    return w > 1 && h > 1; };
  const texts = [...document.querySelectorAll('#pfd svg text')]
    .filter(e => e.getClientRects().length)
    .map(e => ({t:e.textContent.trim(), c:e.getAttribute('class') || '',
      owner:(e.closest('[data-owner]') || {}).dataset?.owner || '',
      ...rect(e)}))
    .filter(e => e.w > 0 && e.h > 0);
  const units = [...document.querySelectorAll('#pfd .unit-glyph')]
    .map(e => ({id:e.dataset.unit || e.dataset.tag || '', ...rect(e)}));
  const badges = [...document.querySelectorAll('#pfd .badge-box')]
    .map(e => ({id:(e.closest('[data-owner]') || {}).dataset?.owner || '',
      ...rect(e)}));
  const textText = [], textUnit = [], badgeUnit = [], badgeBadge = [];
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++)
      if (hit(texts[i], texts[j]))
        textText.push([texts[i].t, texts[j].t]);
  for (const t of texts) for (const u of units)
    if (hit(t, u)) textUnit.push([t.t, t.c, u.id]);
  for (const b of badges) for (const u of units)
    if (hit(b, u)) badgeUnit.push([b.id, u.id]);
  for (let i = 0; i < badges.length; i++)
    for (let j = i + 1; j < badges.length; j++)
      if (hit(badges[i], badges[j]))
        badgeBadge.push([badges[i].id, badges[j].id]);
  return {texts:texts.length, units:units.length, badges:badges.length,
    textText, textUnit, badgeUnit, badgeBadge,
    overflow: document.documentElement.scrollWidth -
      document.documentElement.clientWidth};
}
"""


def open_page(browser, base, width, height, errors):
    page = browser.new_page(viewport={"width": width, "height": height})
    page.on("console", lambda m: errors.append(m.text)
            if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + "/index.html")
    page.wait_for_selector("body[data-eo-ready='1']", timeout=60000)
    return page


def check_overlaps(page, label):
    result = page.evaluate(OVERLAP_JS)
    problems = []
    for key in ("textText", "textUnit", "badgeUnit", "badgeBadge"):
        if result[key]:
            problems.append(f"{label} {key}={result[key][:8]}")
    if problems:
        raise GateFailure("; ".join(problems))
    return {k: result[k] for k in ("texts", "units", "badges")}


def audit_stage1():
    ensure_playwright()
    from playwright.sync_api import sync_playwright
    errors, metrics = [], {}
    with Server() as base, sync_playwright() as pw:
        browser = pw.chromium.launch()
        for width, height in ((1440, 900), (390, 844)):
            page = open_page(browser, base, width, height, errors)
            metrics[f"{width}x{height}"] = check_overlaps(
                page, f"{width}x{height}")
            page.screenshot(path=f"/tmp/eo_ux_stage1_{width}x{height}.png")
            page.close()
        browser.close()
    if errors:
        raise GateFailure(f"console/page errors: {errors}")
    metrics["overlaps"] = 0
    metrics["console_errors"] = 0
    return metrics


SIGNATURE_JS = r"""
() => {
  const state = window.__eo.getState();
  const pick = id => { const v = state.variables.find(v => v.id === id);
    return v ? [v.value, v.pinned] : null; };
  const text = sel => (document.querySelector(sel) || {}).textContent || '';
  const val = sel => (document.querySelector(sel) || {}).value || '';
  return JSON.stringify({
    mode: document.body.dataset.eoMode,
    scenario: (document.querySelector('[data-scenario].active') || {})
      .dataset?.scenario || '',
    purity: pick('s43.z.CH3OH'), reflux: pick('reflux_ratio'),
    phi: pick('phi'), inspector: text('#inspector h2'),
    swap: document.querySelector('#swap-banner').className,
    modal: document.querySelector('#parity-backdrop').hidden,
    plot: text('#plot-chart').length,
    s1: [val('#s1-purity'), text('#s1-kpis')],
    s2axis: (document.querySelector('[data-s2-axis].active') || {})
      .dataset?.s2Axis || '',
    s2tab: (document.querySelector('[data-s2-tab].active') || {})
      .dataset?.s2Tab || '',
    s3: [val('#s3-gas'), val('#s3-steam'), val('#s3-carbon'),
         text('#s3-optimum')],
    s1tab: (document.querySelector('[data-s1-tab].active') || {})
      .dataset?.s1Tab || '',
  });
}
"""


SCAN_JS = r"""
() => {
  const words = t => t.trim().split(/\s+/).filter(Boolean).length;
  const steps = [...document.querySelectorAll('.tutorial-step')].map(el => {
    const card = el.querySelector('.tutorial-card');
    const details = el.querySelector('details.tutorial-layer2');
    const summary = details ? details.querySelector('summary') : null;
    const visible = [el.querySelector('.tutorial-step-count'),
      el.querySelector('.tutorial-action-note'), card, summary]
      .filter(Boolean).map(n => n.textContent).join(' ');
    return {
      id: el.dataset.tutorialStep,
      cardWords: card ? words(card.textContent) : 0,
      visibleWords: words(visible),
      paraWords: card ? [...card.querySelectorAll('p')]
        .map(p => words(p.textContent)) : [],
      details: details ? 1 : 0,
      detailsOpen: details ? details.open : null,
      summary: summary ? summary.textContent.trim() : '',
      layer2Words: details ? words(details.textContent) : 0,
    };
  });
  const bare = [];
  document.querySelectorAll('#tutorial-player .math').forEach(m => {
    const clone = m.cloneNode(true);
    clone.querySelectorAll('.chem, sub, sup').forEach(n => n.remove());
    if (/CH|H2O|CO2|CH4/.test(clone.textContent)) {
      bare.push(m.textContent.trim());
    }
  });
  const chemItalic = [...document.querySelectorAll(
    '#tutorial-player .chem')]
    .filter(e => getComputedStyle(e).fontStyle !== 'normal').length;
  return {steps, bare, chemItalic};
}
"""


def check_scannability(page, label):
    """2-layer caps: Layer 1 card 60-100 words, each paragraph at
    most 55 words, whole visible step at most 120 words excluding
    the collapsed Layer 2 details, zero bare italic chemical
    formulas, zero em-dashes. Pronouns are allowed on Layer 1."""
    result = page.evaluate(SCAN_JS)
    steps = result["steps"]
    if len(steps) != 22:
        raise GateFailure(f"{label}: tutorial steps {len(steps)} != 22")
    for step in steps:
        if not 60 <= step["cardWords"] <= 100:
            raise GateFailure(
                f"{label} {step['id']}: Layer 1 card "
                f"{step['cardWords']} words outside 60-100")
        if step["visibleWords"] > 120:
            raise GateFailure(
                f"{label} {step['id']}: visible step "
                f"{step['visibleWords']} words > 120")
        if step["paraWords"] and max(step["paraWords"]) > 55:
            raise GateFailure(
                f"{label} {step['id']}: Layer 1 paragraph "
                f"{max(step['paraWords'])} words > 55")
        if step["details"] != 1 or step["detailsOpen"]:
            raise GateFailure(
                f"{label} {step['id']}: Layer 2 details missing "
                f"or open by default")
        if step["summary"] != "Go Deeper / Show the Math":
            raise GateFailure(
                f"{label} {step['id']}: Layer 2 summary "
                f"{step['summary']!r}")
        if step["layer2Words"] < 100:
            raise GateFailure(
                f"{label} {step['id']}: Layer 2 text "
                f"{step['layer2Words']} words, depth lost")
    if result["bare"]:
        raise GateFailure(
            f"{label}: bare italic chemical formulas {result['bare'][:5]}")
    if result["chemItalic"]:
        raise GateFailure(
            f"{label}: {result['chemItalic']} chemical formulas "
            f"render italic")
    # Layer 2 toggles cleanly: open, confirm visible, close again.
    page.evaluate(
        "document.querySelector('.tutorial-step.active "
        "details.tutorial-layer2').open = true")
    shown = page.evaluate(
        "() => { const d = document.querySelector("
        "'.tutorial-step.active details.tutorial-layer2');"
        " const b = d.querySelector('.tutorial-step-body');"
        " return d.open && b.getClientRects().length > 0; }")
    page.evaluate(
        "document.querySelector('.tutorial-step.active "
        "details.tutorial-layer2').open = false")
    if not shown:
        raise GateFailure(f"{label}: Layer 2 details did not toggle open")
    return {
        "steps": len(steps),
        "card_words_min": min(s["cardWords"] for s in steps),
        "card_words_max": max(s["cardWords"] for s in steps),
        "visible_words_max": max(s["visibleWords"] for s in steps),
        "para_words_max": max(max(s["paraWords"]) for s in steps),
        "bare_italic_formulas": 0,
    }


def tutorial_audit(page, label):
    top = page.query_selector("#tutorial-launcher-top")
    banner = page.query_selector("#tutorial-launcher-banner")
    if not top or not top.is_visible():
        raise GateFailure(f"{label}: top-bar Guided Tutorials launcher hidden")
    if not banner or not banner.is_visible():
        raise GateFailure(f"{label}: landing Guided Tutorials launcher hidden")
    top.click()
    page.wait_for_selector("#tutorial-player:not([hidden])", timeout=10000)
    page.wait_for_function(
        "document.querySelector('#tutorial-player')"
        ".dataset.busy === '0'", timeout=120000)
    words = page.evaluate(
        "[...document.querySelectorAll('.tutorial-step-body')]"
        ".reduce((n, e) => n + e.textContent.trim().split(/\\s+/)"
        ".filter(Boolean).length, 0)")
    if words < 5000:
        raise GateFailure(f"{label}: tutorial body words {words} < 5000")
    body_text = page.inner_text("#tutorial-player")
    # inner_text covers the visible step; full text comes from the DOM.
    full_text = page.evaluate(
        "document.querySelector('#tutorial-player').textContent")
    if "\u2014" in full_text:
        raise GateFailure(f"{label}: tutorial em-dash present")
    vendor = VENDOR_RE.search(full_text)
    if vendor:
        raise GateFailure(f"{label}: tutorial vendor name {vendor.group(0)}")
    gloss_count = page.evaluate(
        "document.querySelectorAll('#tutorial-glossary-index "
        "[data-glossary]').length")
    if gloss_count != 42:
        raise GateFailure(
            f"{label}: glossary index terms {gloss_count} != 42")
    advances = 0
    for module in ("module1", "module2", "module3", "module4"):
        page.click(f"[data-tutorial-module='{module}']")
        page.wait_for_function(
            "document.querySelector('#tutorial-player')"
            ".dataset.busy === '0'", timeout=120000)
        for _ in range(2):
            before = page.evaluate(SIGNATURE_JS)
            page.click("#tutorial-next")
            page.wait_for_function(
                "document.querySelector('#tutorial-player')"
                ".dataset.busy === '0'", timeout=120000)
            after = page.evaluate(SIGNATURE_JS)
            if after == before:
                raise GateFailure(
                    f"{label} {module}: step advance changed no live state")
            ring = page.evaluate(
                "() => { const e = document.querySelector("
                "'#tutorial-spotlight'); if (!e || e.hidden) return null;"
                " const r = e.getBoundingClientRect();"
                " return [r.left, r.top, r.right, r.bottom,"
                " innerWidth, innerHeight,"
                " getComputedStyle(e).visibility]; }")
            if not ring or ring[6] != "visible" or ring[2] <= 0 or \
                    ring[3] <= 0 or ring[0] >= ring[4] or ring[1] >= ring[5]:
                raise GateFailure(
                    f"{label} {module}: spotlight ring not visible {ring}")
            step_text = page.inner_text(".tutorial-step.active")
            if len(step_text.split()) < 40:
                raise GateFailure(
                    f"{label} {module}: active step text too short")
            advances += 1
    page.evaluate(
        "document.querySelector('#tutorial-glossary-details').open = true")
    page.click("#tutorial-glossary-index [data-glossary]")
    page.wait_for_selector("#glossary-tooltip:not([hidden])",
                           timeout=10000)
    portal = page.evaluate(
        "() => { const e = document.querySelector('#glossary-tooltip');"
        " const r = e.getBoundingClientRect();"
        " return {parent:e.parentElement.tagName,"
        " fields:e.querySelectorAll('.g-field').length,"
        " box:[r.left, r.top, r.right, r.bottom, innerWidth, innerHeight]}; }")
    box = portal["box"]
    if portal["parent"] != "BODY" or portal["fields"] != 3 or \
            box[0] < 0 or box[1] < 0 or box[2] > box[4] or box[3] > box[5]:
        raise GateFailure(f"{label}: glossary portal clipped {portal}")
    scan = check_scannability(page, label)
    return {"words": words, "advances": advances,
            "glossary_terms": gloss_count, **scan}


def audit_stage2():
    ensure_playwright()
    from playwright.sync_api import sync_playwright
    errors, metrics = [], {}
    with Server() as base, sync_playwright() as pw:
        browser = pw.chromium.launch()
        for width, height in ((1440, 900), (390, 844)):
            page = open_page(browser, base, width, height, errors)
            metrics[f"{width}x{height}"] = tutorial_audit(
                page, f"{width}x{height}")
            page.screenshot(path=f"/tmp/eo_ux_stage2_{width}x{height}.png")
            page.close()
        browser.close()
    if errors:
        raise GateFailure(f"console/page errors: {errors}")
    metrics["console_errors"] = 0
    metrics["layer1_pronouns_allowed"] = True
    metrics["em_dashes"] = 0
    return metrics


def audit_stage3():
    ensure_playwright()
    from playwright.sync_api import sync_playwright
    errors, metrics = [], {}
    viewports = ((1440, 900), (1280, 720), (1024, 768),
                 (768, 1024), (390, 844))
    with Server() as base, sync_playwright() as pw:
        browser = pw.chromium.launch()
        for width, height in viewports:
            label = f"{width}x{height}"
            page = open_page(browser, base, width, height, errors)
            counts = check_overlaps(page, label)
            overflow = page.evaluate(
                "document.documentElement.scrollWidth - "
                "document.documentElement.clientWidth")
            if overflow > 0:
                raise GateFailure(f"{label}: horizontal overflow {overflow}px")
            page.click("#mode-studio")
            page.wait_for_selector("#s1-chart svg", timeout=30000)
            overflow = page.evaluate(
                "document.documentElement.scrollWidth - "
                "document.documentElement.clientWidth")
            if overflow > 0:
                raise GateFailure(
                    f"{label}: studio horizontal overflow {overflow}px")
            ratio = page.eval_on_selector(
                "#s1-chart",
                "e => { const r = e.getBoundingClientRect();"
                " return r.width / r.height; }")
            if not 1.0 <= ratio <= 1.25:
                raise GateFailure(f"{label}: plot ratio {ratio:.3f}")
            grades = page.evaluate(
                "[...document.querySelectorAll('#s1-chart .axis.grade')]"
                ".map(e => e.textContent.trim())")
            if len(grades) != len(set(grades)):
                raise GateFailure(
                    f"{label}: duplicate purity grade labels {grades}")
            page.click("#tutorial-launcher-top")
            page.wait_for_selector("#tutorial-player:not([hidden])",
                                   timeout=10000)
            page.wait_for_function(
                "document.querySelector('#tutorial-player')"
                ".dataset.busy === '0'", timeout=120000)
            scan = check_scannability(page, label)
            overflow = page.evaluate(
                "document.documentElement.scrollWidth - "
                "document.documentElement.clientWidth")
            if overflow > 0:
                raise GateFailure(
                    f"{label}: tutorial overflow {overflow}px")
            page.click("#tutorial-close")
            metrics[label] = {**counts, "overflow_px": 0,
                              "plot_ratio": round(ratio, 3),
                              "grade_labels": grades, **scan}
            page.screenshot(path=f"/tmp/eo_ux_stage3_{label}.png")
            page.close()
        browser.close()
    if errors:
        raise GateFailure(f"console/page errors: {errors}")
    metrics["overlaps"] = 0
    metrics["console_errors"] = 0
    return metrics


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "eo-gate"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.status, resp.read()


def audit_stage4():
    metrics = {}
    checks = (("/", "index.html"), ("/js/app.js", "js/app.js"),
              ("/js/tutorial.js", "js/tutorial.js"),
              ("/eo_core.wasm", "eo_core.wasm"))
    for url_path, rel in checks:
        status, raw = fetch(PREVIEW + url_path)
        local = open(os.path.join(WEB, rel), "rb").read()
        if status != 200:
            raise GateFailure(f"preview {url_path} HTTP {status}")
        if sha256_bytes(raw) != sha256_bytes(local):
            raise GateFailure(
                f"preview {url_path} bytes differ from local {rel} "
                f"({len(raw)} vs {len(local)})")
        metrics[url_path] = {"http": status, "bytes": len(raw)}
    status, raw = fetch(PRODUCTION + "/")
    if status != 200:
        raise GateFailure(f"production HTTP {status}")
    metrics["production"] = {"http": status, "bytes": len(raw),
                             "sha256": sha256_bytes(raw)}
    if os.path.exists(DEPLOY_PATH):
        with open(DEPLOY_PATH, encoding="utf-8") as fh:
            metrics["deployment"] = json.load(fh)
    metrics["preview_url"] = PREVIEW + "/"
    return metrics


AUDITS = {1: audit_stage1, 2: audit_stage2, 3: audit_stage3,
          4: audit_stage4}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--init", action="store_true")
    parser.add_argument("--stage", type=int, choices=(1, 2, 3, 4))
    parser.add_argument("--brief", action="store_true")
    args = parser.parse_args()
    state = load_state()
    if args.init:
        state = {"hashes": frozen_files(), "stages": {}}
        save_state(state)
        print(f"recorded {len(state['hashes'])} frozen hashes")
        return 0
    if args.brief:
        for number in (1, 2, 3, 4):
            entry = state["stages"].get(str(number), {})
            print(f"{number} {STAGES[number]}: "
                  f"{entry.get('status', 'PENDING')} "
                  f"strikes={entry.get('strikes', 0)}")
        return 0
    if args.stage is None:
        parser.error("one of --init, --stage, --brief is required")
    stage = args.stage
    entry = state["stages"].setdefault(str(stage), {"strikes": 0})
    if entry.get("strikes", 0) >= 2:
        progress(stage - 1, STAGES[stage] + " BLOCKED (2 strikes)")
        print(f"GATE {stage} BLOCKED: 2-strike cap reached",
              file=sys.stderr)
        return 1
    if stage < 4:
        ensure_playwright()
    progress(stage - 1, STAGES[stage])
    try:
        frozen = verify_hashes(state)
        modules = node_check() if stage < 4 else 0
        metrics = AUDITS[stage]()
        verify_hashes(state)
    except Exception as exc:
        entry["strikes"] = entry.get("strikes", 0) + 1
        entry["status"] = "BLOCKED" if entry["strikes"] >= 2 else "FAILED"
        entry["reason"] = str(exc)[:600]
        save_state(state)
        print(f"GATE {stage} {entry['status']} "
              f"(strikes {entry['strikes']}): {exc}", file=sys.stderr)
        return 1
    entry["status"] = "DONE"
    entry["sha"] = git_sha()
    entry["metrics"] = metrics
    entry["frozen_files"] = frozen
    entry["js_modules"] = modules
    entry.pop("reason", None)
    save_state(state)
    progress(stage, STAGES[stage] + " DONE")
    print(f"GATE {stage} PASS strikes={entry['strikes']} "
          f"metrics={json.dumps(metrics)[:500]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
