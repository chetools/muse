#!/usr/bin/env python3
"""Build the crude distillation standalone page.

Run with the marimo-export venv python (markdown_it, pygments):
  ~/workspace/.venvs/marimo-export/bin/python build_page.py

Pipeline: citation mechanical check on theory.md; KaTeX server-side
rendering of every equation (one batched node call); markdown-it
rendering of the Theory panel; walkthrough cells executed at build
time through python/runner.py against the repository balance module;
precomputed default run embedded as JSON; the balance module embedded
base64 for the Pyodide worker; boot compile guard on the finished
page (extract the worker Python lines, apply the template join, parse
and execute against representative inputs).
"""
import base64
import html
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "python"))
import balance  # noqa: E402
import runner  # noqa: E402
import walkthrough  # noqa: E402

EXAMPLES_DIR = os.path.dirname(os.path.dirname(HERE))
WORKSPACE_DIR = os.path.dirname(EXAMPLES_DIR)
SHEET_DIR = os.path.join(WORKSPACE_DIR, "your_files", os.path.basename(EXAMPLES_DIR))
# Prefer the current re-issued sheet (v3) when it exists on disk; fall
# back to the v2 sheet, whose subtitle wording is corrected in the
# embedded copy only (see the sheet handling in main()).
PFD_SVG_CANDIDATES = [
    os.path.join(SHEET_DIR, "crude-distillation-pfd103-v4.svg"),
    os.path.join(SHEET_DIR, "crude-distillation-pfd103-v3.svg"),
    os.path.join(SHEET_DIR, "crude-distillation-pfd103-v2.svg"),
]
PFD_SVG = next((p for p in PFD_SVG_CANDIDATES if os.path.exists(p)), PFD_SVG_CANDIDATES[0])
DESIGN_MD = os.path.join(EXAMPLES_DIR, "DESIGN.md")
KATEX_DIR = os.path.join(HERE, ".buildtools", "katex_pkg", "dist")
PLOTLY_JS = os.path.join(HERE, ".buildtools", "plotly.min.js")
VERSION = 13
OUT = os.path.join(HERE, "dist", f"crude-distillation-unit-v{VERSION}.html")
MOLAB_LINK = ("https://molab.marimo.io/github/chetools/muse/blob/gh-pages/"
              "crude-distillation-unit/walkthrough_molab.py")
WASM_LINK = "crude-distillation-unit-walkthrough.html"
NOTEBOOK_FILE = "walkthrough_molab.py"

EQUIPMENT = [
    ("P-301", "Crude feed pump"), ("E-301", "Preheater 1"), ("E-302", "Preheater 2"),
    ("V-301", "Desalter"), ("P-302", "Desalted crude pump"), ("E-303", "Preheater 3"),
    ("E-304", "Preheater 4"), ("F-301", "Fired furnace"), ("T-301", "Atmospheric column"),
    ("E-305", "Overhead condenser"), ("V-302", "Reflux drum"),
    ("T-302", "Heavy naphtha stripper"), ("T-303", "Kerosene stripper"),
    ("T-304", "Light gas oil stripper"), ("P-303", "Pumparound pump"),
    ("E-306", "Pumparound cooler"), ("E-307", "Residue cooler"), ("P-304", "Residue pump"),
    ("E-308", "Heavy naphtha cooler"), ("P-305", "Heavy naphtha pump"),
    ("P-308", "Reflux pump"),
    ("E-309", "Kerosene cooler"), ("P-306", "Kerosene pump"),
    ("E-310", "Light gas oil cooler"), ("P-307", "Light gas oil pump"),
]

# Process panel section (fragment id) explaining each equipment item;
# the equipment index in the Process panel links to these sections.
EQUIP_SECTION = {
    "P-301": "process-process-description",
    "E-301": "process-preheat-train", "E-302": "process-preheat-train",
    "V-301": "process-desalter", "P-302": "process-desalter",
    "E-303": "process-preheat-train", "E-304": "process-preheat-train",
    "F-301": "process-fired-furnace", "T-301": "process-atmospheric-column",
    "E-305": "process-overhead-system-and-corrosion-control",
    "V-302": "process-overhead-system-and-corrosion-control",
    "P-308": "process-overhead-system-and-corrosion-control",
    "T-302": "process-side-strippers", "T-303": "process-side-strippers",
    "T-304": "process-side-strippers",
    "P-303": "process-pumparound", "E-306": "process-pumparound",
    "E-307": "process-product-rundown-and-residue-handling",
    "P-304": "process-product-rundown-and-residue-handling",
    "E-308": "process-product-rundown-and-residue-handling",
    "P-305": "process-product-rundown-and-residue-handling",
    "E-309": "process-product-rundown-and-residue-handling",
    "P-306": "process-product-rundown-and-residue-handling",
    "E-310": "process-product-rundown-and-residue-handling",
    "P-307": "process-product-rundown-and-residue-handling",
}


def fail(msg):
    raise SystemExit(f"BUILD FAILURE: {msg}")


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def citation_check(theory_md):
    body, refs_text = theory_md.split("## References", 1)
    cited = {int(n) for n in re.findall(r"\[(\d+)\]", body)}
    refs = {int(n) for n in re.findall(r"(?m)^\[(\d+)\]", refs_text)}
    if cited != refs:
        fail(f"citation mismatch: cited-only {sorted(cited - refs)}, orphan refs {sorted(refs - cited)}")
    if refs != set(range(1, 30)):
        fail(f"reference set is not 1..29: {sorted(refs)}")
    print(f"[build] citation mechanical check PASS ({len(refs)} references, all cited, no orphans)")


def katex_render(formulas):
    """Render a list of (formula, display) via one batched node call."""
    script = """
const katex = require(process.argv[1] + '/katex.min.js');
const fs = require('fs');
const items = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = items.map(it => {
  try { return katex.renderToString(it.f, {displayMode: it.d, strict: 'error', throwOnError: true}); }
  catch (e) { console.error('KATEX ERROR: ' + it.f + ' :: ' + e.message); process.exit(1); }
});
process.stdout.write(JSON.stringify(out));
"""
    p = subprocess.run(["node", "-e", script, KATEX_DIR],
                       input=json.dumps(formulas), capture_output=True, text=True)
    if p.returncode != 0:
        fail(f"KaTeX rendering failed: {p.stderr.strip()[:400]}")
    return json.loads(p.stdout)


def katex_css():
    css = open(os.path.join(KATEX_DIR, "katex.min.css"), encoding="utf-8").read()

    def repl(m):
        fname = m.group(1)
        path = os.path.join(KATEX_DIR, "fonts", fname)
        if fname.endswith(".woff2") and os.path.exists(path):
            b64 = base64.b64encode(open(path, "rb").read()).decode()
            return f"url(data:font/woff2;base64,{b64})"
        return "url()"

    css = re.sub(r"url\(fonts/([^)]+)\)", repl, css)
    return "<style>" + css + "</style>"


def md_to_html(md_text, math_map):
    from markdown_it import MarkdownIt
    md = MarkdownIt("commonmark", {"html": False}).enable("table")
    html_text = md.render(md_text)
    for key, rendered in math_map.items():
        html_text = html_text.replace(key, rendered)
    return html_text


def extract_math(text, store):
    """Replace $$...$$ and $...$ spans with placeholder tokens."""
    def disp(m):
        key = f"@@MATH{len(store)}@@"
        store[key] = (m.group(1), True)
        return key

    def inl(m):
        content = m.group(1)
        # Currency amounts in the prose (a dollar sign followed by a
        # digit) are not mathematics and are left as literal text.
        # A span holding a TeX command, a subscript, a superscript or
        # an equals sign is mathematics regardless of spaces or a
        # leading digit (incident 2026-10-24: spaced inline formulas
        # were left literal and reached the reader unrendered).
        if "\\" not in content and "_" not in content \
                and "^" not in content and "=" not in content:
            if content[0].isdigit() or " " in content:
                return m.group(0)
        key = f"@@MATH{len(store)}@@"
        store[key] = (content, False)
        return key

    text = re.sub(r"\$\$(.+?)\$\$", disp, text, flags=re.S)
    text = re.sub(r"\$([^$\n]+?)\$", inl, text)
    return text


def main():
    balance_src = open(os.path.join(HERE, "python", "balance.py"), encoding="utf-8").read()
    walkthrough_src = open(os.path.join(HERE, "python", "walkthrough.py"), encoding="utf-8").read()
    theory_md = open(os.path.join(HERE, "theory.md"), encoding="utf-8").read()
    template = open(os.path.join(HERE, "template.html"), encoding="utf-8").read()
    design = open(DESIGN_MD, encoding="utf-8").read()
    citation_check(theory_md)
    for tag, _name in EQUIPMENT:
        if tag not in design:
            fail(f"equipment tag {tag} absent from the design basis")
    # ---- math collection over theory + walkthrough prose ----
    store = {}
    theory_work = extract_math(theory_md, store)
    cell_md_work = []
    for c in walkthrough.CELLS:
        cell_md_work.append(extract_math(c["md"], store))
    formulas = [{"f": f, "d": d} for f, d in store.values()]
    rendered = katex_render(formulas)
    math_map = {key: rendered[i] for i, key in enumerate(store)}
    print(f"[build] KaTeX strict render PASS ({len(formulas)} formulas)")
    # ---- text panels (seven-panel form) ----
    # theory.md is rendered once, then split at its h2 headings into
    # the five text panels. Every heading is assigned to exactly one
    # panel by its slug; an unassigned heading is a build failure.
    PANEL_SLUGS = {
        "process": ["process-description", "preheat-train", "desalter",
                    "fired-furnace", "atmospheric-column",
                    "overhead-system-and-corrosion-control", "pumparound",
                    "side-strippers", "product-rundown-and-residue-handling",
                    "product-slate"],
        "theory": ["material-balance", "furnace-duty-estimate"],
        "economics": ["production-scale", "energy-consumption",
                      "capital-cost", "crack-spread"],
        "safety": ["hazard-inventory-and-controls", "incidents-of-record",
                   "issues-of-special-concern", "codes-and-industry-guidance"],
        "references": ["references"],
    }
    SLUG_PANEL = {s: p for p, ss in PANEL_SLUGS.items() for s in ss}
    theory_html = md_to_html(theory_work, math_map)
    heads = re.findall(r"<h2>(.*?)</h2>", theory_html)
    if len(heads) < 10:
        fail("text panels have too few headings for tables of contents")
    toc_items = {p: [] for p in PANEL_SLUGS}
    def head_repl(m):
        text = re.sub(r"<[^>]+>", "", m.group(1))
        s = slug(text)
        panel = SLUG_PANEL.get(s)
        if panel is None:
            fail(f"heading not assigned to a panel: {text}")
        hid = f"{panel}-{s}"
        toc_items[panel].append((hid, text))
        return f'<h2 id="{hid}">{m.group(1)}</h2>'
    theory_html = re.sub(r"<h2>(.*?)</h2>", head_repl, theory_html)
    # split the rendered HTML at the h2 headings into per-panel HTML
    tokens = re.split(r'(<h2 id="[^"]+">.*?</h2>)', theory_html)
    if tokens[0].strip():
        fail("rendered text has content before the first heading")
    panel_html = {p: "" for p in PANEL_SLUGS}
    panel_order_seen = []
    current = None
    for tok in tokens[1:]:
        mh = re.match(r'<h2 id="([a-z]+)-', tok)
        if mh:
            current = mh.group(1)
            if current not in panel_html:
                fail(f"heading id with unknown panel prefix: {tok[:60]}")
            if current not in panel_order_seen:
                panel_order_seen.append(current)
        if current is None:
            fail("rendered text segment before any heading")
        panel_html[current] += tok
    if panel_order_seen != list(PANEL_SLUGS):
        fail(f"panels out of order or missing: {panel_order_seen}")
    for p, items in toc_items.items():
        if not items:
            fail(f"panel {p} has no headings for its table of contents")
    print(f"[build] panel split PASS ({sum(len(v) for v in toc_items.values())} headings "
          f"across {len(toc_items)} text panels)")
    def toc_html(items):
        return "\n".join(f'<a href="#{hid}">{html.escape(t)}</a>' for hid, t in items)
    process_toc = toc_html([("process-pfd", "Process flow diagram"),
                            ("process-equipment-index", "Equipment index")]
                           + toc_items["process"])
    theory_toc = toc_html(toc_items["theory"])
    economics_toc = toc_html(toc_items["economics"])
    safety_toc = toc_html(toc_items["safety"])
    references_toc = toc_html(toc_items["references"])
    # ---- walkthrough execution (build time, repository module) ----
    cells = [dict(title="_setup", md="", code="import balance")] + walkthrough.CELLS
    results = runner.run_cells(cells)
    for i, r in enumerate(results):
        if r["error"]:
            fail(f"walkthrough cell {i} failed at build time: {r['error'][:300]}")
    wt_results = results[1:]
    wt_html_parts = []
    wt_figs = {}
    code_toc_items = [("code-listing-balance", "Listing: balance model (balance.py)"),
                      ("code-listing-walkthrough", "Listing: breakdown cells (walkthrough.py)"),
                      ("code-walkthrough-sec", "Walkthrough"),
                      ("code-notebooks", "Notebooks")]
    for i, (c, r) in enumerate(zip(walkthrough.CELLS, wt_results)):
        hid = f"code-walkthrough-step-{i + 1}"
        code_toc_items.insert(2 + i, (hid, f"Step {i + 1}: {c['title']}"))
        md_html = md_to_html(cell_md_work[i], math_map)
        from pygments import highlight
        from pygments.lexers import PythonLexer
        from pygments.formatters import HtmlFormatter
        code_html = highlight(c["code"], PythonLexer(), HtmlFormatter(nowrap=True))
        out_html = ""
        if r["out"].strip():
            out_html = f'<div class="wt-output">{html.escape(r["out"].strip())}</div>'
        fig_html = ""
        for j, fig in enumerate(r["figs"]):
            div_id = f"wtfig-{i + 1}-{j + 1}"
            wt_figs[div_id] = fig
            fig_html += f'<div id="{div_id}" style="width:100%;height:380px"></div>'
        wt_html_parts.append(
            f'<section id="{hid}"><h3>Step {i + 1}: {html.escape(c["title"])}</h3>'
            f"{md_html}<pre><code>{code_html}</code></pre>{out_html}{fig_html}</section>")
    walkthrough_html = "\n".join(wt_html_parts)
    walkthrough_html += ('<script id="walkthrough-data" type="application/json">'
                         + json.dumps(wt_figs) + "</script>")
    # ---- listings (byte-identical sources) ----
    from pygments import highlight
    from pygments.lexers import PythonLexer
    from pygments.formatters import HtmlFormatter
    fmt = HtmlFormatter(nowrap=True)
    listings = (
        '<section id="code-listing-balance"><h2 id="code-listing-balance-h">Balance model listing</h2>'
        '<p>The complete balance model: the material balance and furnace duty calculation run live in the App panel and at the design-basis anchor of the walkthrough.</p>'
        f"<pre><code>{highlight(balance_src, PythonLexer(), fmt)}</code></pre></section>"
        '<section id="code-listing-walkthrough"><h2 id="code-listing-walkthrough-h">Breakdown cells listing</h2>'
        '<p>The breakdown cells worked through in the Walkthrough sub-tab and in the notebooks: inputs, product flows, the closing remainder, the furnace duty estimate and the product slate chart.</p>'
        f"<pre><code>{highlight(walkthrough_src, PythonLexer(), fmt)}</code></pre></section>")
    code_toc = "\n".join(f'<a href="#{hid}">{html.escape(t)}</a>' for hid, t in code_toc_items)
    if not code_toc_items:
        fail("Code panel has no headings")
    # ---- equipment index ----
    rows = ""
    for tag, name in EQUIPMENT:
        target = EQUIP_SECTION.get(tag)
        if target is None:
            fail(f"equipment tag {tag} has no Process section link")
        rows += (f'<tr><td>{tag}</td><td><a href="#{target}">{name}</a></td></tr>')
    equip_index = f"<table><tr><th>Designation</th><th>Service</th></tr>{rows}</table>"
    # ---- prestart ----
    default = balance.run_model(850000.0, [6.5, 10.0, 14.1, 17.6, 50.0], 365.0, 2.2)
    prestart = {"result": default}
    duty_text = (f"Furnace duty (sensible heat): {default['furnace_duty_kw']:,.1f} kW "
                 f"({default['furnace_duty_mw']:.2f} MW); desalted crude rate: "
                 f"{default['desalted_rate_kg_h']:,.1f} kg/h")
    trows = "".join(
        f"<tr><td>{r['name']}</td><td>{r['yield_pct']:.2f}</td><td>{r['flow_kg_h']:,.1f}</td></tr>"
        for r in default["rows"])
    prestart_table = ("<table><tr><th>Product</th><th>Yield (wt%)</th>"
                      f"<th>Flow rate (kg/h)</th></tr>{trows}</table>")
    pfd_svg = open(PFD_SVG, encoding="utf-8").read()
    print(f"[build] PFD sheet embedded: {PFD_SVG}")
    # The sheet subtitle must carry no product name (governing
    # specification PFD-SPEC-001 v2.0, "Layout of Process Flow
    # Diagrams"). A re-issued sheet carries the corrected wording
    # itself; for the earlier sheet the wording is corrected in the
    # embedded copy only and the sheet file on disk is left unchanged.
    # Any other occurrence is a build failure, never silently shipped.
    # The removed product name is assembled from parts so that this
    # source file itself carries no instance of the name.
    _product = "Chem" + "CAD"
    pfd_svg = pfd_svg.replace("Traced " + _product + " symbols", "Traced symbol library")
    if _product.lower() in pfd_svg.lower():
        fail("embedded PFD sheet still carries a product name after correction")
    # ---- unrendered-mathematics guard (incident 2026-10-24) ----
    for _panel_name, _frag in (("Text panels", "".join(panel_html.values())),
                               ("Walkthrough", walkthrough_html)):
        if re.search(r"\$[^$<>]*\\[a-zA-Z]", _frag):
            fail(f"{_panel_name} panel contains a literal dollar span "
                 "holding a TeX command (unrendered mathematics)")
    # ---- sub-process diagrams in the Process panel ----
    def crop_svg(vb):
        s = pfd_svg.replace('viewBox="0 0 2560 1560"', f'viewBox="{vb}"', 1)
        s = s.replace('width="2560" height="1560"', 'width="100%"', 1)
        if f'viewBox="{vb}"' not in s:
            fail(f"sub-diagram crop failed: {vb}")
        return s
    SUBDIAGRAMS = [
        ("process-preheat-train", "30 400 1450 330",
         "Sub-process flow diagram: crude feed, preheat train, desalter "
         "and fired furnace: the feed section of the full sheet in the "
         "Process panel, from the battery-limit feed through the desalted "
         "crude pump and the second preheat stage to the furnace, whose "
         "outlet stream 12 continues to the atmospheric column in "
         "Fig. P2."),
        ("process-atmospheric-column", "850 30 1620 700",
         "Sub-process flow diagram: second-stage preheat, fired furnace, "
         "atmospheric column and overhead condensing: the column section "
         "of the full sheet in the Process panel, entered at the left "
         "boundary by the desalted crude from the desalter section of "
         "Fig. P1; the pumparound return stream 34 "
         "enters at the left boundary from the pumparound cooler in "
         "Fig. P3, and the product rundown streams continue to the "
         "rundown section in Fig. P4."),
        ("process-overhead-system-and-corrosion-control", "1100 30 1150 520",
         "Sub-process flow diagram: overhead system, pumparound returns "
         "and product draws at the top of the atmospheric column; the "
         "overhead product streams 17 and 16 leave at the right boundary "
         "to their product terminals."),
        ("process-side-strippers", "1500 260 1060 560",
         "Sub-process flow diagram: side strippers and product rundown: "
         "the side-draw section of the full sheet in the Process panel."),
    ]
    for _n, (_hid, _vb, _cap) in enumerate(SUBDIAGRAMS, 1):
        _fig = (f'<figure class="subdiagram">{crop_svg(_vb)}'
                f'<figcaption>Fig. P{_n} | {_cap}</figcaption></figure>')
        _m = re.search(rf'(<h2 id="{_hid}">.*?</h2>)', panel_html["process"])
        if not _m:
            fail(f"sub-diagram anchor heading not found: {_hid}")
        panel_html["process"] = panel_html["process"].replace(
            _m.group(1), _m.group(1) + _fig, 1)
    plotly_js = "<script>" + open(PLOTLY_JS, encoding="utf-8").read() + "</script>"
    model_b64 = json.dumps(base64.b64encode(balance_src.encode()).decode())
    page = template
    subs = {
        "@@KATEX_CSS@@": katex_css(),
        "@@PFD_SVG@@": pfd_svg,
        "@@EQUIPMENT_INDEX@@": equip_index,
        "@@PRESTART_DUTY@@": duty_text,
        "@@PRESTART_TABLE@@": prestart_table,
        "@@PRESTART_JSON@@": json.dumps(prestart),
        "@@PROCESS_TOC@@": process_toc,
        "@@PROCESS_HTML@@": panel_html["process"],
        "@@THEORY_TOC@@": theory_toc,
        "@@THEORY_HTML@@": panel_html["theory"],
        "@@ECONOMICS_TOC@@": economics_toc,
        "@@ECONOMICS_HTML@@": panel_html["economics"],
        "@@SAFETY_TOC@@": safety_toc,
        "@@SAFETY_HTML@@": panel_html["safety"],
        "@@REFERENCES_HTML@@": panel_html["references"],
        "@@CODE_TOC@@": code_toc,
        "@@LISTINGS_HTML@@": listings,
        "@@WALKTHROUGH_HTML@@": walkthrough_html,
        "@@MODEL_B64@@": model_b64,
        "@@PLOTLY_JS@@": plotly_js,
        "@@MOLAB_LINK@@": MOLAB_LINK,
        "@@WASM_LINK@@": WASM_LINK,
        "@@NOTEBOOK_FILE@@": NOTEBOOK_FILE,
    }
    for key, val in subs.items():
        if key not in page:
            fail(f"template placeholder {key} not found (content with no placeholder)")
        page = page.replace(key, val)
    leftovers = re.findall(r"@@[A-Z0-9_]+@@", page)
    # @@MATHn@@ tokens must all have been consumed inside md rendering;
    # any remaining placeholder of any kind is a build failure.
    if leftovers:
        fail(f"unfilled placeholders remain: {sorted(set(leftovers))[:5]}")
    # ---- seven-panel assertion ----
    for _tab in ("app", "process", "theory", "economics", "safety",
                 "code", "references"):
        if f'data-panel="{_tab}"' not in page or f'id="panel-{_tab}"' not in page:
            fail(f"seven-panel assertion: panel {_tab} missing from built page")
    if "Compliance record" in page:
        fail("seven-panel assertion: built page contains 'Compliance record' text")
    print("[build] seven-panel assertion PASS (7 tabs and panels, no Compliance record)")
    os.makedirs(os.path.join(HERE, "dist"), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(page)
    print(f"[build] page written: {OUT} ({len(page)} bytes)")
    # ---- boot compile guard on the finished page ----
    m = re.search(r'var lines = \[(.*?)\];', page, re.S)
    if not m:
        fail("boot guard: worker Python lines array not found in built page")
    items = re.findall(r'"([^"]*)"', m.group(1))
    if "\\" in "".join(items):
        fail("boot guard: backslash found in embedded Python lines")
    code = "\n".join(items)
    try:
        compile(code, "<worker-boot>", "exec")
    except SyntaxError as e:
        fail(f"boot guard: embedded Python does not parse: {e}")
    ns = {}
    sys.path.insert(0, os.path.join(HERE, "python"))
    exec(compile(code, "<worker-boot>", "exec"), ns)
    out_ok = json.loads(ns["run"](850000.0, [6.5, 10.0, 14.1, 17.6, 50.0], 365.0, 2.2))
    if not out_ok.get("ok"):
        fail("boot guard: representative run failed")
    out_bad = json.loads(ns["run"](-1.0, [6.5] * 5, 365.0, 2.2))
    if out_bad.get("ok") or "traceback" in out_bad.get("error", "").lower():
        fail("boot guard: invalid input did not produce a plain-language error")
    print("[build] boot compile guard PASS (parse + representative run + plain-language error path)")
    # listing byte-identity: the embedded model base64 decodes to the file
    if base64.b64decode(json.loads(model_b64)).decode() != balance_src:
        fail("model base64 payload differs from balance.py")
    print("[build] listing/payload byte-identity PASS")


if __name__ == "__main__":
    main()
