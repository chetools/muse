#!/usr/bin/env python3
"""Python stage gate for the Methanol EO overnight build.

Stdlib only. Tracks frozen-file hashes, per-stage status, and strike
counts in /tmp/eo_overnight_state.json. A stage may be committed only
after this script exits 0 for that stage. Stages 2 to 7 carry a
mechanical 2-strike circuit breaker: on a second failure the caller
reverts that stage's uncommitted edits, marks it BLOCKED with
--mark-blocked, and proceeds to the next independent stage.

Layout note: the frozen solver crates live at eo_sim/crates/physics
and eo_sim/crates/eo_core in this repository, and the compiled kernel
at eo_sim/target/wasm32-unknown-unknown/release/eo_core.wasm. A copy
served from eo_sim/web/*.wasm must hash-match the recorded kernel.
"""
import argparse
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
EO_SIM = os.path.dirname(HERE)
REPO = os.path.dirname(EO_SIM)
WEB = os.path.join(EO_SIM, "web")
DOCS = os.path.join(EO_SIM, "docs")
STATE_PATH = "/tmp/eo_overnight_state.json"
KERNEL_REL = "eo_sim/target/wasm32-unknown-unknown/release/eo_core.wasm"
FROZEN_DIRS = ["eo_sim/crates/physics", "eo_sim/crates/eo_core"]

STAGE_NAMES = {
    0: "Stage gate and grounding checkpoints",
    1: "Modules 1 to 4 and compiled JS data",
    2: "P1 workspace shell, trust modal, glossary portal",
    3: "P2 Scenario 1 grade switching dashboard",
    4: "P3 Scenario 3 Pareto and carbon-price dashboard",
    5: "P4 Scenario 2 iso-purity operating window",
    6: "P6 ISO 10628-2 vector PFD equipment glyphs",
    7: "P5 5-viewport responsive polish and audit",
}

VENDOR_RE = re.compile(
    r"\b(Aspen|HYSYS|ChemCAD|Pro/II|UniSim|gPROMS|AVEVA|Petro-SIM|"
    r"VMGSim|OLGA|PIPEPHASE)\b", re.I)
PRONOUN_RE = re.compile(
    r"\b(you|your|yours|we|our|ours|I|my|mine|us)\b", re.I)
BANNED_RE = re.compile(
    r"\b(crucial|robust|intricate|interplay|landscape|tapestry|pivotal|"
    r"delve|showcase|underscore|highlight|ensure|notable|groundbreaking|"
    r"impressive|seamless|leverage|utilize|honest)\b", re.I)
JARGON_RE = re.compile(
    r"\b(WebAssembly|WASM|Rust crates?|bundle|DOM elements?|"
    r"millisecond timings?)\b")
WORD_RANGES = {1: (1000, 1400), 2: (1100, 1500), 3: (1100, 1500),
               4: (1100, 1500)}


class GateFailure(Exception):
    pass


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def frozen_files():
    out = {}
    for rel_dir in FROZEN_DIRS:
        base = os.path.join(REPO, rel_dir)
        for root, dirs, files in os.walk(base):
            dirs.sort()
            for name in sorted(files):
                path = os.path.join(root, name)
                out[os.path.relpath(path, REPO)] = sha256_file(path)
    kernel = os.path.join(REPO, KERNEL_REL)
    if os.path.exists(kernel):
        out[KERNEL_REL] = sha256_file(kernel)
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
        raise GateFailure("no frozen hashes recorded; run --init-hashes")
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
    kernel_digest = recorded.get(KERNEL_REL)
    if os.path.isdir(WEB):
        for name in sorted(os.listdir(WEB)):
            if name.endswith(".wasm"):
                digest = sha256_file(os.path.join(WEB, name))
                if kernel_digest and digest != kernel_digest:
                    problems.append(
                        f"served kernel eo_sim/web/{name} does not "
                        "hash-match the recorded kernel")
    if problems:
        raise GateFailure("; ".join(problems))
    print(f"frozen hashes verified: {len(recorded)} files")


def git_sha():
    out = subprocess.run(
        ["git", "-C", REPO, "rev-parse", "--short", "HEAD"],
        capture_output=True, text=True)
    return out.stdout.strip() or "unknown"


# ---------------------------------------------------------------- stage 0

def walk_values(node, path="$"):
    if node is None:
        yield path, node
    elif isinstance(node, dict):
        for key, value in node.items():
            yield from walk_values(value, f"{path}.{key}")
    elif isinstance(node, list):
        for idx, value in enumerate(node):
            yield from walk_values(value, f"{path}[{idx}]")


def check_stage0():
    path = os.path.join(WEB, "data", "grounding.json")
    if not os.path.exists(path):
        raise GateFailure("eo_sim/web/data/grounding.json missing")
    with open(path, encoding="utf-8") as fh:
        raw = fh.read()
    if "NaN" in raw or "Infinity" in raw:
        raise GateFailure("grounding.json contains NaN/Infinity token")

    def reject(token):
        raise GateFailure(f"grounding.json contains {token}")

    data = json.loads(raw, parse_constant=reject)
    for section in ("base", "module1", "scenario1", "scenario2",
                    "scenario3"):
        if section not in data:
            raise GateFailure(f"grounding.json missing section {section}")
    nulls = [p for p, v in walk_values(data) if v is None]
    if nulls:
        raise GateFailure(f"grounding.json null values at {nulls[:5]}")
    residuals = []

    def collect(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key == "residual" and isinstance(value, (int, float)):
                    residuals.append(value)
                collect(value)
        elif isinstance(node, list):
            for value in node:
                collect(value)

    collect(data)
    if not residuals:
        raise GateFailure("grounding.json carries no residuals")
    worst = max(residuals)
    if worst >= 1e-8:
        raise GateFailure(f"worst solve residual {worst:.3e} >= 1e-8")
    base = data["base"]
    if (base.get("n_vars"), base.get("n_eqs"), base.get("n_pins")) != \
            (765, 662, 103):
        raise GateFailure("base dimensions are not 765/662/103")
    if len(data["module1"].get("swaps", [])) < 2:
        raise GateFailure("module1 needs at least 2 valid swaps")
    if len(data["scenario1"].get("checkpoints", [])) != 5:
        raise GateFailure("scenario1 needs exactly 5 checkpoints")
    if len(data["scenario2"].get("inert_levels", [])) < 3 or \
            len(data["scenario2"].get("load_levels", [])) < 3:
        raise GateFailure("scenario2 needs >=3 inert and >=3 load levels")
    if len(data["scenario3"].get("pareto", [])) < 5:
        raise GateFailure("scenario3 needs at least 5 Pareto points")
    if "\u2014" in raw:
        raise GateFailure("grounding.json contains an em-dash")
    vendor = VENDOR_RE.search(raw)
    if vendor:
        raise GateFailure(f"grounding.json vendor name: {vendor.group(0)}")
    print(f"grounding.json valid: {len(raw)} bytes, "
          f"{len(residuals)} residuals, worst {worst:.3e}")


# ---------------------------------------------------------------- stage 1

GREEK = {
    "psi": "\u03c8", "phi": "\u03c6", "eta": "\u03b7", "xi": "\u03be",
    "Delta": "\u0394", "Sigma": "\u03a3", "sum": "\u2211",
    "alpha": "\u03b1", "beta": "\u03b2", "gamma": "\u03b3",
    "lambda": "\u03bb", "mu": "\u03bc", "rho": "\u03c1",
    "tau": "\u03c4", "theta": "\u03b8", "epsilon": "\u03b5",
    "times": "\u00d7", "approx": "\u2248", "leq": "\u2264",
    "geq": "\u2265", "le": "\u2264", "ge": "\u2265", "neq": "\u2260",
    "rightarrow": "\u2192", "to": "\u2192", "infty": "\u221e",
    "partial": "\u2202", "cdot": "\u00b7", "pm": "\u00b1",
    "degree": "\u00b0",
}


def math_to_html(tex):
    tex = tex.strip()
    tex = tex.replace("\\$", "\x00")

    def frac(match):
        return ("(" + math_to_html(match.group(1)) + ")/(" +
                math_to_html(match.group(2)) + ")")

    tex = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", frac, tex)
    upright = []

    def stash_upright(match):
        upright.append(math_to_html(match.group(1)))
        return f"\x03{len(upright) - 1}\x04"

    # Chemical formulas and other \mathrm{...} text render upright,
    # never in the italic math face.
    tex = re.sub(r"\\(?:mathrm|text|operatorname)\{([^{}]*)\}",
                 stash_upright, tex)
    for name, glyph in GREEK.items():
        tex = tex.replace("\\" + name, glyph)
    tex = re.sub(r"_\{([^{}]+)\}",
                 lambda m: "<sub>" + math_to_html(m.group(1)) + "</sub>",
                 tex)
    tex = re.sub(r"\^\{([^{}]+)\}",
                 lambda m: "<sup>" + math_to_html(m.group(1)) + "</sup>",
                 tex)
    tex = re.sub(r"_([A-Za-z0-9])", r"<sub>\1</sub>", tex)
    tex = re.sub(r"\^([A-Za-z0-9+-])", r"<sup>\1</sup>", tex)
    tex = tex.replace("\\,", " ").replace("\\;", " ").replace("{", "")
    tex = tex.replace("}", "").replace("\\", "")
    out = html.escape(tex, quote=False).replace(
        "&lt;sub&gt;", "<sub>").replace("&lt;/sub&gt;", "</sub>").replace(
        "&lt;sup&gt;", "<sup>").replace("&lt;/sup&gt;", "</sup>").replace(
        "\x00", "$")
    for idx, inner in enumerate(upright):
        out = out.replace(f"\x03{idx}\x04",
                          f'<span class="chem">{inner}</span>')
    return out


def inline_to_html(text):
    # Plain dollar amounts ($380/t, 65 $/t) are not math delimiters.
    text = re.sub(r"(?<!\\)\$(?=\d[\d,.]*(?:/| per\b)|/)", r"\\$", text)
    text = text.replace("\\$", "\x00")
    maths = []

    def stash_math(match):
        maths.append(match.group(1))
        return f"\x01{len(maths) - 1}\x02"

    text = re.sub(r"\$\$(.+?)\$\$", stash_math, text, flags=re.S)
    text = re.sub(r"\$([^$\n]+)\$", stash_math, text)
    out = html.escape(text, quote=False)
    out = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)",
                 r'<a href="\2">\1</a>', out)
    out = re.sub(
        r"\[([^\]]{2,60})\]",
        lambda m: ('<button class="gloss" type="button" '
                   f'data-glossary="{html.escape(m.group(1), quote=True)}">'
                   f"{m.group(1)}</button>"), out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"<em>\1</em>", out)
    out = re.sub(r"`([^`]+)`", r"<code>\1</code>", out)
    out = out.replace("\x00", "$")
    for idx, tex in enumerate(maths):
        out = out.replace(
            f"\x01{idx}\x02",
            f'<span class="math">{math_to_html(tex)}</span>')
    return out


def markdown_to_html(md):
    lines = md.splitlines()
    blocks, para, items, table = [], [], [], []

    def flush_para():
        if para:
            blocks.append("<p>" + inline_to_html(" ".join(para)) + "</p>")
            para.clear()

    def flush_items():
        if items:
            blocks.append("<ul>" + "".join(
                "<li>" + inline_to_html(i) + "</li>" for i in items)
                + "</ul>")
            items.clear()

    def flush_table():
        if table:
            rows = []
            for r_idx, row in enumerate(table):
                tag = "th" if r_idx == 0 else "td"
                rows.append("<tr>" + "".join(
                    f"<{tag}>" + inline_to_html(c.strip()) + f"</{tag}>"
                    for c in row) + "</tr>")
            blocks.append('<div class="table-scroll"><table>' +
                          "".join(rows) + "</table></div>")
            table.clear()

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("|") and stripped.endswith("|"):
            flush_para(); flush_items()
            cells = [c for c in stripped.strip("|").split("|")]
            if all(re.fullmatch(r":?-{3,}:?", c.strip()) for c in cells):
                continue
            table.append(cells)
            continue
        flush_table()
        heading = re.match(r"^(#{1,4})\s+(.*)$", stripped)
        if heading:
            flush_para(); flush_items()
            level = min(len(heading.group(1)) + 2, 6)
            blocks.append(
                f"<h{level}>" + inline_to_html(heading.group(2)) +
                f"</h{level}>")
        elif re.match(r"^[-*]\s+", stripped):
            flush_para()
            items.append(re.sub(r"^[-*]\s+", "", stripped))
        elif re.match(r"^\d+[.)]\s+", stripped):
            flush_para()
            items.append(re.sub(r"^\d+[.)]\s+", "", stripped))
        elif stripped == "":
            flush_para(); flush_items()
        elif stripped.startswith("$$") and stripped.endswith("$$") and \
                len(stripped) > 4:
            flush_para(); flush_items()
            blocks.append('<p class="display-math"><span class="math">' +
                          math_to_html(stripped[2:-2]) + "</span></p>")
        else:
            para.append(stripped)
    flush_para(); flush_items(); flush_table()
    return "\n".join(blocks)


def strip_math(text):
    text = re.sub(r"\$\$.+?\$\$", " ", text, flags=re.S)
    return re.sub(r"\$[^$\n]+\$", " ", text)


def lint_module(number):
    path = os.path.join(DOCS, f"module{number}.md")
    if not os.path.exists(path):
        raise GateFailure(f"eo_sim/docs/module{number}.md missing")
    with open(path, encoding="utf-8") as fh:
        md = fh.read()
    gloss_match = re.search(r"^#{1,3}\s+.*[Gg]lossary.*$", md, re.M)
    if not gloss_match:
        raise GateFailure(f"module{number}: no glossary heading")
    body = md[:gloss_match.start()]
    glossary_md = md[gloss_match.start():]
    plain = strip_math(body)
    words = re.findall(r"[A-Za-z0-9][A-Za-z0-9_.,%()/-]*", plain)
    low, high = WORD_RANGES[number]
    if not low <= len(words) <= high:
        raise GateFailure(
            f"module{number}: body word count {len(words)} outside "
            f"{low}-{high}")
    problems = []
    for label, pattern in (("pronoun", PRONOUN_RE),
                           ("banned filler", BANNED_RE),
                           ("vendor name", VENDOR_RE)):
        found = pattern.findall(strip_math(md))
        if found:
            problems.append(f"{label}: {sorted(set(found))[:6]}")
    if "\u2014" in md:
        problems.append("em-dash present")
    for line in strip_math(md).splitlines():
        if "--" in line and not re.fullmatch(
                r"\|[\s:|-]+\|", line.strip()):
            problems.append(f"double hyphen: {line.strip()[:70]}")
            break
    header = re.search(
        r"^\|\s*Term\s*\|\s*Plain-English Definition\s*\|"
        r"\s*Plant Location / Economic Boundary\s*\|"
        r"\s*Operational Significance\s*\|$", glossary_md, re.M)
    if not header:
        raise GateFailure(
            f"module{number}: glossary table header is not the "
            "required 4-column form")
    entries = []
    for line in glossary_md[header.end():].splitlines():
        stripped = line.strip()
        if not stripped.startswith("|"):
            if entries:
                break
            continue
        if re.fullmatch(r"\|[\s:|-]+\|", stripped):
            continue
        cells = [c.strip() for c in stripped.strip("|").split("|")]
        if len(cells) != 4 or not all(cells):
            raise GateFailure(
                f"module{number}: glossary row without 4 filled "
                f"cells: {stripped[:90]}")
        entries.append({"term": cells[0], "definition": cells[1],
                        "location": cells[2], "significance": cells[3]})
    if len(entries) < 8:
        raise GateFailure(
            f"module{number}: glossary has {len(entries)} rows, "
            "at least 8 required")
    tagged = set(re.findall(r"\[([^\]]{2,60})\](?!\()", body))
    known = {e["term"].lower() for e in entries}
    missing = sorted(t for t in tagged if t.lower() not in known)
    if missing:
        problems.append(f"tagged terms missing from glossary: {missing}")
    if problems:
        raise GateFailure(f"module{number}: " + "; ".join(problems))
    title_match = re.search(r"^#\s+(.*)$", md, re.M)
    title = title_match.group(1).strip() if title_match else \
        f"Module {number}"
    print(f"module{number}: {len(words)} body words, "
          f"{len(entries)} glossary rows, {len(tagged)} tagged terms")
    return {"id": f"module{number}", "number": number, "title": title,
            "html": markdown_to_html(body), "entries": entries}


def check_stage1():
    modules = [lint_module(n) for n in (1, 2, 3, 4)]
    glossary = {}
    duplicates = []
    canonical = {}
    for module in modules:
        for entry in module["entries"]:
            canonical.setdefault(entry["term"].lower(), entry["term"])
    for module in modules:
        module["html"] = re.sub(
            r'data-glossary="([^"]+)"',
            lambda m: 'data-glossary="' + html.escape(
                canonical.get(m.group(1).lower(), m.group(1)),
                quote=True) + '"',
            module["html"])
        for entry in module["entries"]:
            key = entry["term"]
            if key in glossary:
                duplicates.append(key)
                if module["id"] not in glossary[key]["modules"]:
                    glossary[key]["modules"].append(module["id"])
            else:
                glossary[key] = {
                    "definition": inline_to_html(entry["definition"]),
                    "location": inline_to_html(entry["location"]),
                    "significance": inline_to_html(
                        entry["significance"]),
                    "modules": [module["id"]],
                }
    js_dir = os.path.join(WEB, "js")
    os.makedirs(js_dir, exist_ok=True)
    modules_js = (
        "// Compiled from eo_sim/docs/module1.md to module4.md by "
        "eo_stage_gate.py --stage 1.\n"
        "// Edit the Markdown sources, then rerun the gate.\n"
        "export const MODULES = " +
        json.dumps([{k: m[k] for k in ("id", "number", "title", "html")}
                    for m in modules], indent=1) + ";\n")
    glossary_js = (
        "// Compiled from the module glossary tables by "
        "eo_stage_gate.py --stage 1.\n"
        "// Edit the Markdown sources, then rerun the gate.\n"
        "export const GLOSSARY = " +
        json.dumps(glossary, indent=1, sort_keys=True) + ";\n")
    with open(os.path.join(js_dir, "modules_data.js"), "w",
              encoding="utf-8") as fh:
        fh.write(modules_js)
    with open(os.path.join(js_dir, "glossary_data.js"), "w",
              encoding="utf-8") as fh:
        fh.write(glossary_js)
    print(f"compiled modules_data.js ({len(modules_js)} bytes) and "
          f"glossary_data.js ({len(glossary_js)} bytes, "
          f"{len(glossary)} terms, duplicates kept once: "
          f"{sorted(set(duplicates))})")


# ------------------------------------------------------------- stages 2-7

AUDIT_COMMON = r'''
import sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
errors = []

def open_page(browser, width, height):
    page = browser.new_page(viewport={"width": width, "height": height})
    page.on("console", lambda m: errors.append(m.text)
            if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/index.html")
    page.wait_for_selector("body[data-eo-ready='1']", timeout=30000)
    return page

def overflow(page):
    return page.evaluate(
        "document.documentElement.scrollWidth - "
        "document.documentElement.clientWidth")

def finish():
    assert not errors, f"console/page errors: {errors}"
    print("audit PASS (0 console/page errors)")
'''

AUDITS = {
    2: AUDIT_COMMON + r'''
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = open_page(browser, 1440, 900)
    bar = page.eval_on_selector(
        ".topbar", "e => e.getBoundingClientRect().height")
    assert 40 <= bar <= 56, f"top bar height {bar}"
    vitals = page.inner_text("#vitals-text")
    assert "EO |" in vitals and "ms" in vitals and "res" in vitals, vitals
    page.click("#chip-ultrapure")
    page.wait_for_function(
        "Math.abs(window.__eo.getState().variables"
        ".find(v => v.id === 's43.z.CH3OH').value - 0.9995) < 1e-9",
        timeout=30000)
    vitals2 = page.inner_text("#vitals-text")
    assert vitals2 != vitals, "vitals did not update after Chip 1 solve"
    page.click("#vitals-pill")
    page.wait_for_selector("#parity-backdrop:not([hidden])")
    modal = page.inner_text("#parity-backdrop")
    for needle in ("765", "662", "103", "203", "4.9e-10", "T-401",
                   "60-stage"):
        assert needle in modal, f"modal missing {needle}"
    page.click("#parity-close")
    page.wait_for_selector("#parity-backdrop", state="hidden")
    page.click("#mode-studio")
    page.wait_for_selector("#studio-view:not([hidden])")
    tabs = page.eval_on_selector_all(
        "[data-scenario]", "els => els.map(e => e.dataset.scenario)")
    assert len(tabs) == 3, tabs
    page.click("#guide-toggle")
    page.wait_for_selector("#guide-drawer:not([hidden]) .guide-body")
    guide = page.inner_text("#guide-drawer")
    assert len(guide) > 500, "textbook guide drawer is empty"
    gloss = page.query_selector("#guide-drawer .gloss")
    assert gloss, "no glossary terms rendered in guide"
    gloss.click()
    page.wait_for_selector("#glossary-tooltip:not([hidden])")
    box = page.eval_on_selector(
        "#glossary-tooltip",
        "e => { const r = e.getBoundingClientRect(); return "
        "[r.left, r.top, r.right, r.bottom, innerWidth, innerHeight]; }")
    assert box[0] >= 0 and box[1] >= 0 and box[2] <= box[4] and \
        box[3] <= box[5], f"glossary tooltip clipped: {box}"
    tip = page.inner_text("#glossary-tooltip")
    assert len(tip) > 80, "glossary tooltip lacks the 3 fields"
    page.screenshot(path="/tmp/eo_audit_stage2_desktop.png")
    phone = open_page(browser, 390, 844)
    assert overflow(phone) <= 0, "phone horizontal overflow"
    phone.screenshot(path="/tmp/eo_audit_stage2_phone.png")
    browser.close()
finish()
''',
    3: AUDIT_COMMON + r'''
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = open_page(browser, 1440, 900)
    page.click("#mode-studio")
    page.click("[data-scenario='grade']")
    page.wait_for_selector("#s1-chart svg", timeout=30000)
    kpis = page.inner_text("#s1-kpis")
    assert "MW" in kpis and "kmol/h" in kpis, kpis
    before = page.inner_text("#s1-kpis")
    page.eval_on_selector(
        "#s1-purity",
        "e => { e.value = '0.9995'; "
        "e.dispatchEvent(new Event('input', {bubbles: true})); }")
    page.wait_for_timeout(400)
    after = page.inner_text("#s1-kpis")
    assert after != before, "Scenario 1 KPI strip did not respond"
    for tab in ("profile", "tornado", "waterfall"):
        page.click(f"[data-s1-tab='{tab}']")
        page.wait_for_selector(f"#s1-panel-{tab}:not([hidden]) svg")
    page.click("#s1-inspect")
    page.wait_for_selector("#flowsheet-view:not([hidden])")
    assert overflow(page) <= 0, "desktop horizontal overflow"
    page.screenshot(path="/tmp/eo_audit_stage3_desktop.png")
    phone = open_page(browser, 390, 844)
    phone.click("#mode-studio")
    phone.wait_for_selector("#s1-chart svg", timeout=30000)
    assert overflow(phone) <= 0, "phone horizontal overflow"
    phone.screenshot(path="/tmp/eo_audit_stage3_phone.png")
    browser.close()
finish()
''',
    4: AUDIT_COMMON + r'''
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = open_page(browser, 1440, 900)
    page.click("#mode-studio")
    page.click("[data-scenario='utility']")
    page.wait_for_selector("#s3-chart svg", timeout=30000)
    sparks = page.eval_on_selector_all(
        ".s3-spark svg", "els => els.length")
    assert sparks >= 3, f"lever sparklines: {sparks}"
    before = page.inner_text("#s3-optimum")
    page.eval_on_selector(
        "#s3-carbon",
        "e => { e.value = e.max; "
        "e.dispatchEvent(new Event('input', {bubbles: true})); }")
    page.wait_for_timeout(300)
    after = page.inner_text("#s3-optimum")
    assert after != before, "carbon slider did not move the optimum"
    assert "$/t" in page.inner_text("#s3-kpis")
    page.click("#s3-inspect")
    page.wait_for_selector("#flowsheet-view:not([hidden])")
    assert overflow(page) <= 0, "desktop horizontal overflow"
    page.screenshot(path="/tmp/eo_audit_stage4_desktop.png")
    phone = open_page(browser, 390, 844)
    phone.click("#mode-studio")
    phone.click("[data-scenario='utility']")
    phone.wait_for_selector("#s3-chart svg", timeout=30000)
    assert overflow(phone) <= 0, "phone horizontal overflow"
    phone.screenshot(path="/tmp/eo_audit_stage4_phone.png")
    browser.close()
finish()
''',
    5: AUDIT_COMMON + r'''
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = open_page(browser, 1440, 900)
    page.click("#mode-studio")
    page.click("[data-scenario='feedstock']")
    page.wait_for_selector("#s2-chart svg", timeout=30000)
    # Spec Gate 5: progressive worker cells render cleanly within
    # 15 s. Full 49-cell completion is then verified separately;
    # each cell is a live solve, so completion takes longer.
    page.wait_for_function(
        "document.querySelectorAll('.s2-cell').length >= 7",
        timeout=15000)
    page.wait_for_function(
        "document.querySelector('#s2-chart')"
        ".dataset.gridComplete === '1'", timeout=150000)
    cells = page.eval_on_selector_all(".s2-cell", "els => els.length")
    assert cells >= 49, f"worker grid cells rendered: {cells}"
    for tab in ("waterfall", "heatmap"):
        page.click(f"[data-s2-tab='{tab}']")
        page.wait_for_selector(f"#s2-panel-{tab}:not([hidden]) svg")
    page.click("#s2-inspect")
    page.wait_for_selector("#flowsheet-view:not([hidden])")
    assert overflow(page) <= 0, "desktop horizontal overflow"
    page.screenshot(path="/tmp/eo_audit_stage5_desktop.png")
    phone = open_page(browser, 390, 844)
    phone.click("#mode-studio")
    phone.click("[data-scenario='feedstock']")
    phone.wait_for_selector("#s2-chart svg", timeout=30000)
    assert overflow(phone) <= 0, "phone horizontal overflow"
    phone.screenshot(path="/tmp/eo_audit_stage5_phone.png")
    browser.close()
finish()
''',
    6: AUDIT_COMMON + r'''
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = open_page(browser, 1440, 900)
    glyphs = page.evaluate(
        "Array.from(document.querySelectorAll('.unit-glyph'))"
        ".map(e => { const r = e.getBoundingClientRect(); "
        "return [e.dataset.unit || '', r.width, r.height]; })")
    assert len(glyphs) >= 12, f"unit glyphs rendered: {len(glyphs)}"
    blank = [g for g in glyphs if g[1] <= 0 or g[2] <= 0]
    assert not blank, f"glyphs with zero bounding box: {blank}"
    before = page.eval_on_selector(
        "#pfd svg.pfd", "e => e.getAttribute('viewBox')")
    box = page.eval_on_selector(
        "#pfd", "e => { const r = e.getBoundingClientRect(); "
        "return [r.left + r.width / 2, r.top + r.height / 2]; }")
    page.mouse.move(box[0], box[1])
    page.mouse.wheel(0, -600)
    page.wait_for_timeout(300)
    after = page.eval_on_selector(
        "#pfd svg.pfd", "e => e.getAttribute('viewBox')")
    assert after != before, "pan/zoom did not change the viewBox"
    assert overflow(page) <= 0, "desktop horizontal overflow"
    page.screenshot(path="/tmp/eo_audit_stage6_desktop.png")
    phone = open_page(browser, 390, 844)
    assert overflow(phone) <= 0, "phone horizontal overflow"
    phone.screenshot(path="/tmp/eo_audit_stage6_phone.png")
    browser.close()
finish()
''',
    7: AUDIT_COMMON + r'''
VIEWPORTS = [(1920, 1080), (1440, 900), (1024, 768), (768, 1024),
             (390, 844)]
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for width, height in VIEWPORTS:
        page = open_page(browser, width, height)
        assert overflow(page) <= 0, \
            f"horizontal overflow at {width}x{height}"
        page.click("#mode-studio")
        page.wait_for_selector("#s1-chart svg", timeout=30000)
        assert overflow(page) <= 0, \
            f"studio horizontal overflow at {width}x{height}"
        if width >= 768:
            ratio = page.eval_on_selector(
                "#s1-chart.plot-box",
                "e => { const r = e.getBoundingClientRect(); "
                "return r.width / r.height; }")
            assert 0.95 <= ratio <= 1.30, \
                f"plot aspect {ratio:.2f} at {width}x{height}"
        else:
            bar = page.query_selector("#studio-kpi-bar")
            assert bar and bar.is_visible(), \
                "phone sticky KPI bar missing"
        page.screenshot(
            path=f"/tmp/eo_audit_stage7_{width}x{height}.png")
        page.close()
    browser.close()
finish()
''',
}


def scan_web_copy():
    problems = []
    for root, dirs, files in os.walk(WEB):
        dirs.sort()
        for name in sorted(files):
            if not name.endswith((".html", ".js", ".css")):
                continue
            path = os.path.join(root, name)
            rel = os.path.relpath(path, REPO)
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
            if "\u2014" in text:
                problems.append(f"em-dash in {rel}")
            vendor = VENDOR_RE.search(text)
            if vendor:
                problems.append(f"vendor name {vendor.group(0)} in {rel}")
            if name.endswith(".html"):
                visible = re.sub(
                    r"<(script|style)\b.*?</\1>", " ", text,
                    flags=re.S | re.I)
                visible = re.sub(r"<[^>]+>", " ", visible)
                jargon = JARGON_RE.search(visible)
                if jargon:
                    problems.append(
                        f"developer jargon '{jargon.group(0)}' in "
                        f"visible copy of {rel}")
            if name.endswith(".js"):
                strings = re.findall(
                    r"'([^'\n]{4,})'|\"([^\"\n]{4,})\"|`([^`]{4,})`",
                    text)
                for groups in strings:
                    literal = next(g for g in groups if g)
                    jargon = JARGON_RE.search(literal)
                    if jargon:
                        problems.append(
                            f"developer jargon '{jargon.group(0)}' in "
                            f"string literal of {rel}: "
                            f"{literal[:60]}")
                        break
    if problems:
        raise GateFailure("; ".join(problems))
    print("web copy scan clean: zero em-dashes, vendor names, jargon")


def node_check():
    js_dir = os.path.join(WEB, "js")
    files = []
    if os.path.isdir(js_dir):
        files = sorted(f for f in os.listdir(js_dir)
                       if f.endswith(".js"))
    if not files:
        raise GateFailure("no JS modules under eo_sim/web/js/")
    for name in files:
        out = subprocess.run(
            ["node", "--check", os.path.join(js_dir, name)],
            capture_output=True, text=True)
        if out.returncode != 0:
            raise GateFailure(
                f"node --check failed for {name}: {out.stderr[:400]}")
    print(f"node --check clean: {len(files)} modules")


def run_audit(stage):
    script_path = f"/tmp/eo_audit_stage{stage}.py"
    with open(script_path, "w", encoding="utf-8") as fh:
        fh.write(AUDITS[stage])

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=WEB, **kwargs)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    python = os.path.expanduser(
        "~/workspace/.venvs/qa-playwright/bin/python")
    if not os.path.exists(python):
        python = shutil.which("python3")
    try:
        out = subprocess.run(
            [python, script_path, f"http://127.0.0.1:{port}"],
            capture_output=True, text=True, timeout=300)
    finally:
        server.shutdown()
    sys.stdout.write(out.stdout)
    if out.returncode != 0:
        raise GateFailure(
            f"Playwright audit stage {stage} failed: "
            f"{out.stderr.strip()[-1200:]}")


def check_stage7_extra():
    env = dict(os.environ)
    env["PATH"] = os.path.expanduser("~/.cargo/bin") + os.pathsep + \
        env.get("PATH", "")
    probe = subprocess.run(["cargo", "clippy", "--version"],
                           capture_output=True, text=True, env=env)
    if probe.returncode == 0:
        out = subprocess.run(
            ["cargo", "clippy", "--workspace", "--all-targets"],
            cwd=EO_SIM, capture_output=True, text=True, env=env,
            timeout=900)
        if out.returncode != 0:
            raise GateFailure(
                "cargo clippy failed: " + out.stderr.strip()[-1200:])
        print("cargo clippy clean")
    else:
        print("WARNING: cargo clippy component is not installed on "
              "this VM; falling back to crate deny-attribute check "
              "(no download attempted)")
        for crate in ("crates/eo_core/src/lib.rs",
                      "crates/physics/src/lib.rs"):
            with open(os.path.join(EO_SIM, crate),
                      encoding="utf-8") as fh:
                head = fh.read(4000)
            if "deny" not in head:
                raise GateFailure(f"no deny attributes in {crate}")
        print("deny attributes present in both frozen crates")


def check_stage(stage):
    if stage == 0:
        check_stage0()
    elif stage == 1:
        check_stage1()
    else:
        node_check()
        scan_web_copy()
        run_audit(stage)
        if stage == 7:
            check_stage7_extra()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--init-hashes", action="store_true")
    parser.add_argument("--stage", type=int)
    parser.add_argument("--mark-blocked", nargs=2,
                        metavar=("N", "REASON"))
    parser.add_argument("--brief", action="store_true")
    args = parser.parse_args()
    state = load_state()

    if args.init_hashes:
        state = {"hashes": frozen_files(), "stages": {}}
        save_state(state)
        print(f"recorded {len(state['hashes'])} frozen hashes in "
              f"{STATE_PATH}")
        return 0

    if args.mark_blocked:
        number = int(args.mark_blocked[0])
        entry = state["stages"].setdefault(str(number), {"strikes": 0})
        entry["status"] = "BLOCKED"
        entry["reason"] = args.mark_blocked[1]
        save_state(state)
        print(f"stage {number} marked BLOCKED: {args.mark_blocked[1]}")
        return 0

    if args.brief:
        print("| Stage | Name | Status | Strikes | Gate SHA | Notes |")
        print("|---|---|---|---|---|---|")
        for number in range(8):
            entry = state["stages"].get(str(number), {})
            print(f"| {number} | {STAGE_NAMES[number]} | "
                  f"{entry.get('status', 'PENDING')} | "
                  f"{entry.get('strikes', 0)} | "
                  f"{entry.get('sha', '-')} | "
                  f"{entry.get('reason', '')} |")
        return 0

    if args.stage is None:
        parser.error("one of --init-hashes, --stage, --mark-blocked, "
                     "--brief is required")
    stage = args.stage
    entry = state["stages"].setdefault(str(stage), {"strikes": 0})
    try:
        verify_hashes(state)
        check_stage(stage)
    except GateFailure as exc:
        if stage >= 2:
            entry["strikes"] = entry.get("strikes", 0) + 1
        entry["status"] = "FAILED"
        entry["reason"] = str(exc)[:300]
        save_state(state)
        print(f"GATE {stage} FAIL (strikes {entry.get('strikes', 0)}): "
              f"{exc}", file=sys.stderr)
        return 1
    entry["status"] = "DONE"
    entry["sha"] = git_sha()
    entry.pop("reason", None)
    save_state(state)
    print(f"GATE {stage} PASS at {entry['sha']} "
          f"(strikes {entry.get('strikes', 0)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
