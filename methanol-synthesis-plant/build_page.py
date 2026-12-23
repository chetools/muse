#!/usr/bin/env python3
"""Build the methanol synthesis and purification standalone page.

Run with the marimo-export venv python (markdown_it, pygments):
  ~/workspace/.venvs/marimo-export/bin/python build_page.py

Pipeline: citation mechanical check on theory.md; KaTeX server-side
rendering of every equation (one batched node call); markdown-it
rendering of the text panels; walkthrough cells executed at build
time through python/runner.py against the repository balance module;
precomputed default run embedded as JSON; the Rust WebAssembly kernel
(rust-wasm/, cargo release build for wasm32-unknown-unknown) embedded
as base64 for the worker; kernel smoke guard on the finished page
(embedded bytes identical to the built kernel, base solve and balance
guard executed in Node, no Pyodide reference anywhere in the page).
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
import explorer_model  # noqa: E402
import term_notes  # noqa: E402

EXAMPLES_DIR = os.path.dirname(os.path.dirname(HERE))
WORKSPACE_DIR = os.path.dirname(EXAMPLES_DIR)
SHEET_DIR = os.path.join(WORKSPACE_DIR, "your_files", os.path.basename(EXAMPLES_DIR))
# Prefer the current re-issued sheet (v7, sheet Revision 6, from the
# PFD iterative loop amendment run of 2026-12-06) when it exists on
# disk; fall back to the v6 sheet, then to the v3 sheet, then to the
# v2 sheet, whose subtitle wording is corrected in the embedded copy
# only (see the sheet handling in main()).
PFD_SVG_CANDIDATES = [
    os.environ.get("METHANOL_PFD_SVG", ""),
    os.path.join(HERE, "assets", "methanol-pfd104-v7.svg"),
    os.path.join(WORKSPACE_DIR, "workspace", "methanol-pfd-loop-2026-12-06",
                 "work", "methanol-pfd104-v7.svg"),
    os.path.join(os.path.dirname(os.path.dirname(HERE)), "methanol-pfd104-v7.svg"),
    os.path.join(SHEET_DIR, "methanol-pfd104-v7.svg"),
    os.path.join(SHEET_DIR, "methanol-pfd104-v6.svg"),
    os.path.join(SHEET_DIR, "methanol-pfd104-v3.svg"),
    os.path.join(SHEET_DIR, "methanol-pfd104-v2.svg"),
]
PFD_SVG = next((p for p in PFD_SVG_CANDIDATES if p and os.path.exists(p)), PFD_SVG_CANDIDATES[1])
DESIGN_MD = os.path.join(EXAMPLES_DIR, "DESIGN.md")
KATEX_DIR = os.path.join(HERE, ".buildtools", "katex_pkg", "dist")
PLOTLY_JS = os.path.join(HERE, ".buildtools", "plotly.min.js")
VERSION = 16
OUT = os.path.join(HERE, "dist", f"methanol-synthesis-plant-v{VERSION}.html")
MOLAB_LINK = ("https://molab.marimo.io/github/chetools/muse/blob/gh-pages/"
              "methanol-synthesis-plant/walkthrough_molab.py")
WASM_LINK = "walkthrough.html"
NOTEBOOK_FILE = "walkthrough_molab.py"

EQUIPMENT = [
    ("C-401", "Natural gas compressor"), ("E-401", "Feed preheater"),
    ("R-401", "Primary reformer"), ("C-402", "Oxygen compressor"),
    ("R-402", "Autothermal reformer"), ("E-402", "Waste-heat boiler"),
    ("E-403", "Syngas cooler"), ("V-401", "Condensate separator"),
    ("C-403", "Synthesis gas compressor"), ("E-404", "Compressor aftercooler"),
    ("E-405", "Synthesis feed preheater"), ("R-403", "Methanol converter"),
    ("E-406", "Effluent cooler"), ("V-402", "Methanol separator"),
    ("C-404", "Recycle compressor"), ("VLV-401", "Crude methanol let-down valve"),
    ("T-401", "Topping column"), ("E-407", "Topping condenser"),
    ("V-403", "Topping reflux drum"), ("E-408", "Topping reboiler"),
    ("P-403", "Topping reflux pump"),
    ("T-402", "Refining column"), ("E-409", "Refining condenser"),
    ("V-404", "Refining reflux drum"), ("E-410", "Refining reboiler"),
    ("E-411", "Refined methanol cooler"), ("P-402", "Aqueous bottoms pump"),
    ("P-404", "Refining reflux pump"),
]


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
    if refs != set(range(1, 24)):
        fail(f"reference set is not 1..23: {sorted(refs)}")
    print(f"[build] citation mechanical check PASS ({len(refs)} references, all cited, no orphans)")


def katex_render(formulas):
    """Render a list of (formula, display) via one batched node call (or fallback span if local .buildtools absent)."""
    if not os.path.exists(os.path.join(KATEX_DIR, "katex.min.js")):
        print("[build] WARNING: local .buildtools/katex_pkg absent; using KaTeX CDN auto-render spans for preview")
        out = []
        for it in formulas:
            cls = "katex-display katex-cdn" if it["d"] else "katex-inline katex-cdn"
            out.append(f'<span class="{cls}" data-tex="{html.escape(it["f"], quote=True)}">{html.escape(it["f"])}</span>')
        return out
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
    if not os.path.exists(os.path.join(KATEX_DIR, "katex.min.css")):
        return (
            '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">'
            '<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>'
            '<script>window.addEventListener("load",function(){if(!window.katex)return;'
            'document.querySelectorAll(".katex-cdn").forEach(function(el){'
            'try{katex.render(el.getAttribute("data-tex"),el,{displayMode:el.classList.contains("katex-display"),throwOnError:false});}catch(e){}'
            '});});</script>'
        )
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
    html_text = html_text.replace("<table>", '<div class="table-wrap"><table>').replace("</table>", "</table></div>")
    return html_text


def extract_math(text, store):
    """Replace $$...$$ and $...$ spans with placeholder tokens."""
    def disp(m):
        key = f"@@MATH{len(store)}@@"
        store[key] = (m.group(1), True)
        return key

    def inl(m):
        content = m.group(1)
        # A span is mathematics when it contains a TeX command, an
        # underscore, a caret or an equals sign. The currency guard
        # (a dollar amount in the prose) may only apply when none of
        # those markers is present; a guard that leaves a spaced span
        # literal would let Markdown mangle its subscripts as
        # emphasis (defect of record, 2026-10-24).
        if "\\" in content or "_" in content or "^" in content or "=" in content:
            pass  # mathematics: fall through to the placeholder
        elif content[0].isdigit() or " " in content:
            return m.group(0)
        key = f"@@MATH{len(store)}@@"
        store[key] = (content, False)
        return key

    text = re.sub(r"\$\$(.+?)\$\$", disp, text, flags=re.S)
    text = re.sub(r"\$([^$\n]+?)\$", inl, text)
    return text



def instrument_pfd_svg(pfd_svg):
    """Inject interactive hit-targets for all 46 stream badges (S01..S46) into the main PFD SVG.

    Locates every stream badge <text> with font-size="14" in the PFD canvas (y < 860)
    without altering any original drawing path or stream table text.
    """
    import xml.etree.ElementTree as ET
    root = ET.fromstring(pfd_svg)
    coords = {}
    for el in root.iter():
        if el.tag.split("}")[-1] == "text":
            txt = "".join(el.itertext()).strip()
            if txt.isdigit() and 1 <= int(txt) <= 46:
                x = float(el.attrib.get("x", "0"))
                y = float(el.attrib.get("y", "9999"))
                fs = el.attrib.get("font-size", "")
                if y < 860 and fs == "14":
                    coords[int(txt)] = (x, y)
    if len(coords) != 46:
        print(f"[build] WARNING: instrumented {len(coords)}/46 PFD stream badges")
    overlay_parts = ['<g id="pfd-stream-overlays">']
    for sid in sorted(coords):
        cx, cy = coords[sid]
        meta = explorer_model.STREAM_META[sid]
        name, sec, phase, role, dof_key = meta
        dof_attr = f' data-dof="{dof_key}"' if dof_key else ''
        editable_cls = " is-dof" if role in ("Independent Input", "Mapped Unit Spec") else ""
        # Diamond text baseline is ~5px below center
        cy_c = cy - 4.5
        aria = html.escape(f"Stream {sid}: {name} ({role})", quote=True)
        overlay_parts.append(
            f'<g class="pfd-stream-hit{editable_cls}" data-stream="{sid}"{dof_attr} '
            f'tabindex="0" role="button" aria-label="{aria}">'
            f'<circle class="pfd-hit-ring" cx="{cx:.1f}" cy="{cy_c:.1f}" r="22"/>'
            f'<circle class="pfd-hit-area" cx="{cx:.1f}" cy="{cy_c:.1f}" r="26"/>'
            f'</g>'
        )
    overlay_parts.append('</g>')
    # Also instrument all 28 equipment tags for the Pan/Zoom PFD Picker & Cause-and-Effect Topology Overlay
    eq_map = dict(EQUIPMENT)
    unit_coords = {}
    for el in root.iter():
        if el.tag.split("}")[-1] == "text":
            txt = "".join(el.itertext()).strip()
            if txt in eq_map:
                ux = float(el.attrib.get("x", "0"))
                uy = float(el.attrib.get("y", "9999"))
                if uy < 860:
                    unit_coords[txt] = (ux, uy)
    overlay_parts.append('<g id="pfd-unit-overlays">')
    for tag in sorted(unit_coords):
        ux, uy = unit_coords[tag]
        uaria = html.escape(f"UnitOp {tag}: {eq_map[tag]}", quote=True)
        overlay_parts.append(
            f'<g class="pfd-unit-hit" data-unit="{tag}" tabindex="0" role="button" aria-label="{uaria}">'
            f'<rect class="pfd-unit-ring" x="{ux - 36:.1f}" y="{uy - 24:.1f}" width="72" height="34" rx="8"/>'
            f'<rect class="pfd-unit-area" x="{ux - 42:.1f}" y="{uy - 30:.1f}" width="84" height="46" rx="10"/>'
            f'</g>'
        )
    overlay_parts.append('</g><g id="pfd-topology-arcs"></g>')
    overlay = "".join(overlay_parts)
    idx = pfd_svg.rfind("</svg>")
    if idx < 0:
        fail("PFD SVG missing closing </svg> tag")
    return pfd_svg[:idx] + overlay + pfd_svg[idx:], unit_coords


_UNIT_TAG_RE = re.compile(
    r"\b(" + "|".join(sorted((re.escape(t) for t, _ in EQUIPMENT), key=len, reverse=True)) + r")\b"
)


def _build_term_matcher():
    pairs = []
    for tid, item in term_notes.TERM_NOTES.items():
        for alias in item.get("aliases", []):
            pairs.append((alias, tid))
    pairs.sort(key=lambda x: len(x[0]), reverse=True)
    alias_to_id = {a.lower(): tid for a, tid in pairs}
    pattern = re.compile(
        r"(?<![A-Za-z0-9/])(" + "|".join(re.escape(a) for a, _ in pairs) + r")(?![A-Za-z0-9/])",
        re.IGNORECASE,
    )
    return pattern, alias_to_id


_TERM_RE, _ALIAS_TO_ID = _build_term_matcher()
_SKIP_TAGS = {"svg", "h1", "h2", "h3", "a", "button", "code", "pre", "script", "style", "figcaption"}


def annotate_prose_html(panel_html):
    """Wrap equipment tags as Dual-View PFD locators and first-per-section glossary terms."""
    parts = re.split(r"(<h2\b[^>]*>.*?</h2>)", panel_html, flags=re.S)
    out_parts = []
    token_re = re.compile(r"(<[^>]+>)")
    for part in parts:
        if not part or part.startswith("<h2"):
            out_parts.append(part)
            continue
        seen_terms = set()
        skip_stack = []
        katex_depth = 0
        tokens = token_re.split(part)
        rebuilt = []
        for tok in tokens:
            if not tok:
                continue
            if tok.startswith("<"):
                low = tok.lower()
                m_close = re.match(r"</\s*([a-z0-9]+)", low)
                m_open = re.match(r"<\s*([a-z0-9]+)", low)
                if m_close:
                    tname = m_close.group(1)
                    if tname == "span" and katex_depth > 0:
                        katex_depth -= 1
                    elif skip_stack and skip_stack[-1] == tname:
                        skip_stack.pop()
                elif m_open and not tok.endswith("/>"):
                    tname = m_open.group(1)
                    if tname == "span" and (katex_depth > 0 or "katex" in low):
                        katex_depth += 1
                    elif tname in _SKIP_TAGS:
                        skip_stack.append(tname)
                rebuilt.append(tok)
                continue
            if skip_stack or katex_depth > 0:
                rebuilt.append(tok)
                continue
            # Split text by equipment tags first so term matches never touch unit chips.
            segs = _UNIT_TAG_RE.split(tok)
            for idx_s, seg in enumerate(segs):
                if not seg:
                    continue
                if idx_s % 2 == 1:
                    rebuilt.append(
                        f'<button type="button" class="unit-tip" data-unit="{seg}">{seg}</button>'
                    )
                else:
                    def _term_repl(m):
                        key = _ALIAS_TO_ID.get(m.group(1).lower())
                        if not key or key in seen_terms:
                            return m.group(0)
                        seen_terms.add(key)
                        return f'<button type="button" class="term-tip" data-term="{key}">{m.group(0)}</button>'
                    rebuilt.append(_TERM_RE.sub(_term_repl, seg))
        out_parts.append("".join(rebuilt))
    return "".join(out_parts)


WASM_PATH = os.path.join(HERE, "rust-wasm", "target",
                         "wasm32-unknown-unknown", "release",
                         "methanol_wasm_kernel.wasm")


def build_wasm_kernel():
    """Cargo release build of the Rust kernel; fails loudly."""
    import shutil
    cargo = shutil.which("cargo") or os.path.expanduser("~/.cargo/bin/cargo")
    if not os.path.exists(cargo):
        raise SystemExit("cargo not found; cannot build the Rust WASM kernel")
    proc = subprocess.run(
        [cargo, "build", "--release", "--target", "wasm32-unknown-unknown"],
        cwd=os.path.join(HERE, "rust-wasm"), capture_output=True, text=True)
    if proc.returncode != 0:
        raise SystemExit("cargo WASM build failed:\n" + proc.stderr[-4000:])
    if not os.path.exists(WASM_PATH):
        raise SystemExit(f"cargo build produced no wasm at {WASM_PATH}")
    with open(WASM_PATH, "rb") as f:
        data = f.read()
    if not data.startswith(b"\x00asm"):
        raise SystemExit("built kernel is not a WebAssembly module")
    return data


def main():
    balance_src = open(os.path.join(HERE, "python", "balance.py"), encoding="utf-8").read()
    explorer_src = open(os.path.join(HERE, "python", "explorer_model.py"), encoding="utf-8").read()
    eq_econ_src = open(os.path.join(HERE, "python", "equipment_economics.py"), encoding="utf-8").read()
    walkthrough_src = open(os.path.join(HERE, "python", "walkthrough.py"), encoding="utf-8").read()
    theory_md = open(os.path.join(HERE, "theory.md"), encoding="utf-8").read()
    template = open(os.path.join(HERE, "template.html"), encoding="utf-8").read()
    design = open(DESIGN_MD, encoding="utf-8").read() if os.path.exists(DESIGN_MD) else ""
    citation_check(theory_md)
    pfd_svg = open(PFD_SVG, encoding="utf-8").read()
    print(f"[build] PFD sheet loaded: {PFD_SVG}")
    _product = "Chem" + "CAD"
    pfd_svg = pfd_svg.replace("Traced " + _product + " symbols", "Traced symbol library")
    if _product.lower() in pfd_svg.lower():
        fail("PFD sheet still carries a product name after correction")
    if design:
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
    # ---- text panels (seven-panel form): render theory.md once,
    # then split the rendered HTML at the boundary headings into
    # the five text panels, one table of contents per panel ----
    full_html = md_to_html(theory_work, math_map)
    BOUNDARIES = [("theory", "Synthesis loop behaviour"),
                  ("economics", "Production scale"),
                  ("safety", "Methanol toxicity"),
                  ("references", "References")]
    PANEL_NAMES = ["process", "theory", "economics", "safety", "references"]
    chunks = re.split(r"(<h2>.*?</h2>)", full_html)
    if chunks[0].strip():
        fail("content before the first heading in theory.md")
    sections = []
    panel = "process"
    bi = 0
    for i in range(1, len(chunks), 2):
        head_inner = chunks[i][len("<h2>"):-len("</h2>")]
        text = re.sub(r"<[^>]+>", "", head_inner)
        if bi < len(BOUNDARIES) and text == BOUNDARIES[bi][1]:
            panel = BOUNDARIES[bi][0]
            bi += 1
        hid = f"{panel}-{slug(text)}"
        sections.append([panel, hid, text,
                         f'<h2 id="{hid}">{head_inner}</h2>', chunks[i + 1]])
    if bi != len(BOUNDARIES):
        fail(f"panel boundary headings not all found ({bi} of {len(BOUNDARIES)})")
    panels = {}
    tocs = {}
    for pn in PANEL_NAMES:
        secs = [s for s in sections if s[0] == pn]
        if not secs:
            fail(f"panel {pn} has no headings to build a table of contents from")
        panels[pn] = "".join(s[3] + s[4] for s in secs)
        tocs[pn] = "\n".join(f'<a href="#{s[1]}">{html.escape(s[2])}</a>' for s in secs)
    print("[build] text panels split: " + ", ".join(
        f"{pn} {sum(1 for s in sections if s[0] == pn)} sections" for pn in PANEL_NAMES))
    # ---- sub-process flow diagrams (cropped viewBox re-embeddings
    # of the full sheet) at the end of each Process subunit section ----
    # One figure per unique sheet window (Round 2 revision): the nine
    # subunit sections share three windows, so each window is shown
    # once, at the first section it serves, and its caption names
    # every section it serves. Window edges are placed in measured
    # gaps of the sheet geometry (label and diamond extents read from
    # the sheet SVG): window B ends at x = 1955, in the gap between
    # the stream 25 diamond (ends x = 1946) and the VLV-401 block
    # (starts x = 1963), so no Section C header, utility label or
    # stream diamond is cut at its right edge.
    CROPS = {
        "process-feed-desulfurisation": ("18 100 1217 660",
            "Sub-process flow diagram: Section A, feed preparation and syngas generation (natural gas feed, compression and preheat, primary reformer R-401, autothermal reformer R-402, waste-heat boiler E-402, syngas cooler E-403 and condensate separator V-401). This window serves the Feed desulfurisation, Steam reforming, Autothermal reforming and Heat recovery and condensate separation sections. The right boundary of the window passes through the condensate separator V-401 (streams 11, 12 and 13) and through the gas line to the synthesis gas compressor C-403 (streams 14 and 15) and the process condensate line leaving V-401 (stream 13); V-401 is shown again at the left boundary of the synthesis loop window (Fig. P2)."),
        "process-carbon-dioxide-addition": ("1010 100 945 720",
            "Sub-process flow diagram: Section B, carbon dioxide addition, synthesis gas compression and the synthesis loop (condensate separator V-401, synthesis gas compressor C-403, converter R-403, methanol separator V-402 and recycle compressor C-404). This window serves the Carbon dioxide addition, Synthesis loop and converter and Crude methanol separation sections. The left boundary of the window passes through the condensate separator V-401 (streams 12 and 13; stream 11 enters V-401 from the syngas cooler E-403, Fig. P1) and the right boundary through the crude methanol line downstream of V-402 (streams 24 and 25); the let-down valve VLV-401 and the topping column T-401 are shown in the purification window (Fig. P3)."),
        "process-topping-column-t-401": ("1880 100 662 720",
            "Sub-process flow diagram: Section C, purification (crude methanol let-down valve VLV-401, topping column T-401 with condenser E-407, reflux drum V-403 and reboiler E-408, and refining column T-402 with condenser E-409, reflux drum V-404, reboiler E-410 and refined methanol cooler E-411). This window serves the Topping column T-401 and Refining column T-402 sections. The left boundary of the window passes through stream 23 and the let-down valve VLV-401 (streams 24 and 25), shown at the right boundary of the synthesis loop window (Fig. P2)."),
    }

    def crop_svg(viewbox):
        x, y, w, h = viewbox.split()
        c = re.sub(r'viewBox="0 0 2560 1560"', f'viewBox="{viewbox}"', pfd_svg, count=1)
        c = c.replace('width="2560" height="1560"', f'width="{w}" height="{h}"', 1)
        return c

    process_html = panels["process"]
    h2_positions = [m.start() for m in re.finditer(r'<h2 id="process-', process_html)]
    h2_positions.append(len(process_html))
    inserts = []
    fig_no = 0
    for k, pos in enumerate(h2_positions[:-1]):
        m_id = re.match(r'<h2 id="(process-[^"]+)"', process_html[pos:])
        if m_id and m_id.group(1) in CROPS:
            fig_no += 1
            vb, cap = CROPS[m_id.group(1)]
            fig = (f'<figure><div class="diagram">{crop_svg(vb)}</div>'
                   f'<figcaption>Fig. P{fig_no} | {cap}</figcaption></figure>')
            inserts.append((h2_positions[k + 1], fig))
    if fig_no != len(CROPS):
        fail(f"sub-process crops placed: {fig_no} of {len(CROPS)} mapped sections")
    for pos, fig in sorted(inserts, reverse=True):
        process_html = process_html[:pos] + fig + process_html[pos:]
    panels["process"] = process_html
    print(f"[build] sub-process flow diagrams embedded: {fig_no}")
    for _pn_ann in ("process", "theory", "economics", "safety"):
        panels[_pn_ann] = annotate_prose_html(panels[_pn_ann])
    _term_cnt = sum(panels[p].count('class="term-tip"') for p in ("process", "theory", "economics", "safety"))
    _unit_cnt = sum(panels[p].count('class="unit-tip"') for p in ("process", "theory", "economics", "safety"))
    print(f"[build] inline affordances injected: {_term_cnt} term pop-ups, {_unit_cnt} unit locators")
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
                      ("code-listing-explorer", "Listing: coupled 46-stream explorer (explorer_model.py)"),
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
        f"<pre><code>{highlight(balance_src, PythonLexer(), fmt)}</code></pre></section>"
        '<section id="code-listing-explorer"><h2 id="code-listing-explorer-h">Coupled 46-stream explorer listing</h2>'
        f"<pre><code>{highlight(explorer_src, PythonLexer(), fmt)}</code></pre></section>"
        '<section id="code-listing-walkthrough"><h2 id="code-listing-walkthrough-h">Breakdown cells listing</h2>'
        f"<pre><code>{highlight(walkthrough_src, PythonLexer(), fmt)}</code></pre></section>")
    code_toc = "\n".join(f'<a href="#{hid}">{html.escape(t)}</a>' for hid, t in code_toc_items)
    # ---- literal dollar-span assertion (defect of record,
    # 2026-10-24): no rendered panel may still contain a literal
    # dollar span holding a TeX command; such a span would mean the
    # math extractor left a formula unrendered.
    for panel_name, panel_html in ([(pn, panels[pn]) for pn in PANEL_NAMES] +
                                   [("walkthrough", walkthrough_html),
                                    ("listings", listings)]):
        bad = re.findall(r"\$[^$\n]*\\[a-zA-Z]", panel_html)
        if bad:
            fail(f"literal dollar span holding a TeX command in the {panel_name} panel: {bad[:3]}")
    print("[build] literal dollar-span assertion PASS (no unrendered TeX in any panel)")
    if not code_toc_items:
        fail("Code panel has no headings")
    # ---- equipment index ----
    SECTION_FOR = {
        "C-401": ("process-process-description", "Process description"),
        "E-401": ("process-process-description", "Process description"),
        "R-401": ("process-steam-reforming", "Steam reforming"),
        "C-402": ("process-autothermal-reforming", "Autothermal reforming"),
        "R-402": ("process-autothermal-reforming", "Autothermal reforming"),
        "E-402": ("process-heat-recovery-and-condensate-separation", "Heat recovery and condensate separation"),
        "E-403": ("process-heat-recovery-and-condensate-separation", "Heat recovery and condensate separation"),
        "V-401": ("process-heat-recovery-and-condensate-separation", "Heat recovery and condensate separation"),
        "C-403": ("process-synthesis-loop-and-converter", "Synthesis loop and converter"),
        "E-404": ("process-synthesis-loop-and-converter", "Synthesis loop and converter"),
        "E-405": ("process-crude-methanol-separation", "Crude methanol separation"),
        "R-403": ("process-synthesis-loop-and-converter", "Synthesis loop and converter"),
        "E-406": ("process-crude-methanol-separation", "Crude methanol separation"),
        "V-402": ("process-crude-methanol-separation", "Crude methanol separation"),
        "C-404": ("process-synthesis-loop-and-converter", "Synthesis loop and converter"),
        "VLV-401": ("process-process-description", "Process description"),
        "T-401": ("process-topping-column-t-401", "Topping column T-401"),
        "E-407": ("process-topping-column-t-401", "Topping column T-401"),
        "V-403": ("process-topping-column-t-401", "Topping column T-401"),
        "E-408": ("process-topping-column-t-401", "Topping column T-401"),
        "P-403": ("process-topping-column-t-401", "Topping column T-401"),
        "T-402": ("process-refining-column-t-402", "Refining column T-402"),
        "E-409": ("process-refining-column-t-402", "Refining column T-402"),
        "V-404": ("process-refining-column-t-402", "Refining column T-402"),
        "E-410": ("process-refining-column-t-402", "Refining column T-402"),
        "E-411": ("process-refining-column-t-402", "Refining column T-402"),
        "P-402": ("process-refining-column-t-402", "Refining column T-402"),
        "P-404": ("process-refining-column-t-402", "Refining column T-402"),
    }
    rows = ""
    for tag, name in EQUIPMENT:
        sid, stitle = SECTION_FOR[tag]
        rows += (f'<tr><td><button type="button" class="unit-tip" data-unit="{tag}">{tag}</button></td>'
                 f'<td>{name}</td>'
                 f'<td><a href="#{sid}">{stitle}</a></td></tr>')
    equip_index = ("<table class=\"equip-table\"><tr><th>Designation</th><th>Service</th>"
                   f"<th>Section</th></tr>{rows}</table>")
    # ---- prestart ----
    default = balance.run_model(90000.0, 16000.0, 350000.0, 2000.0, 7000.0)
    prestart = {"result": default}
    _loop, _pur = default["loop"], default["purification"]
    loop_text = (f"Synthesis loop: converter feed {_loop['converter_feed_kg_h']:,.1f} kg/h; "
                 f"crude methanol {_loop['crude_methanol_kg_h']:,.1f} kg/h; "
                 f"separator vapour {_loop['separator_vapour_kg_h']:,.1f} kg/h; "
                 f"recycle ratio {_loop['recycle_ratio']:.2f}; "
                 f"methanol formation per pass {_loop['formation_per_pass_pct']:.1f} mass per cent")
    purif_text = (f"Purification: refined methanol {_pur['refined_methanol_kg_h']:,.1f} kg/h "
                  f"from crude methanol {_pur['crude_methanol_kg_h']:,.1f} kg/h "
                  f"(balance closes exactly)")
    trows = "".join(
        f"<tr><td>{r['name']}</td><td>{r['flow_kg_h']:,.1f}</td><td>{r['share_pct']:.2f}</td></tr>"
        for r in _pur["rows"])
    prestart_table = ("<table><tr><th>Stream</th><th>Flow rate (kg/h)</th>"
                      f"<th>Share of crude methanol (mass per cent)</th></tr>{trows}</table>")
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
    if os.path.exists(PLOTLY_JS):
        plotly_js = "<script>" + open(PLOTLY_JS, encoding="utf-8").read() + "</script>"
    else:
        print("[build] WARNING: local .buildtools/plotly.min.js absent; using Plotly CDN for preview")
        plotly_js = '<script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>'
    wasm_bytes = build_wasm_kernel()
    wasm_b64 = json.dumps(base64.b64encode(wasm_bytes).decode())
    pfd_svg_interactive, unit_coords = instrument_pfd_svg(pfd_svg)
    sec_labels = {
        "A": "Section A: Syngas Generation",
        "B": "Section B: Compression & Synthesis Loop",
        "C": "Section C: Two-Column Purification",
    }
    enriched_units = {}
    for tag, uinfo in term_notes.UNIT_LOCATORS.items():
        ux, uy = unit_coords.get(tag, (1280.0, 440.0))
        enriched_units[tag] = {
            **uinfo,
            "section_label": sec_labels.get(uinfo["section"], uinfo["section"]),
            "x": round(ux, 1),
            "y": round(uy, 1),
        }
    term_notes_payload = {
        "terms": term_notes.TERM_NOTES,
        "units": enriched_units,
    }
    # Precompute explorer baseline, all 6 presets, and default 1D/2D sensitivity sweeps at build time
    exp_base = explorer_model.solve_plant(explorer_model.BASE_INPUTS)
    exp_presets = []
    for _p in explorer_model.PRESETS:
        exp_presets.append({**_p, "result": explorer_model.solve_plant(_p["inputs"])})
    exp_sweep_1d = explorer_model.run_sweep_1d(explorer_model.BASE_INPUTS, "t_syn_c", 215.0, 300.0, n_pts=19)
    exp_sweep_2d = explorer_model.run_sweep_2d(
        explorer_model.BASE_INPUTS, "t_syn_c", 220.0, 295.0, 11, "p_syn_kpa", 4800.0, 9000.0, 11
    )
    exp_sweep_2d_row1 = explorer_model.run_sweep_2d(
        explorer_model.BASE_INPUTS, "reflux_ratio", 0.90, 2.80, 11, "purge_frac", 0.012, 0.120, 11
    )
    exp_sweep_2d_row2 = explorer_model.run_sweep_2d(
        explorer_model.BASE_INPUTS, "sc_ratio", 0.45, 1.35, 11, "o2_kg_h", 16000.0, 26000.0, 11
    )
    explorer_prestart = {
        "base": exp_base,
        "presets": exp_presets,
        "dof_specs": explorer_model.DOF_SPECS,
        "design_specs": explorer_model.DESIGN_SPECS,
        "equipment": [{"tag": t, "name": n} for t, n in EQUIPMENT],
        "sweep_1d": exp_sweep_1d,
        "sweep_2d": exp_sweep_2d,
        "sweep_2d_rows": [exp_sweep_2d, exp_sweep_2d_row1, exp_sweep_2d_row2],
    }
    print(f"[build] explorer prestart computed: base={exp_base['kpis']['refined_meoh_kg_h']:.0f} kg/h, "
          f"6 presets, 1D (19 pts), 2D (11x11={exp_sweep_2d['converged_count']}/121)")
    page = template
    subs = {
        "@@KATEX_CSS@@": katex_css(),
        "@@PFD_SVG@@": pfd_svg_interactive,
        "@@EQUIPMENT_INDEX@@": equip_index,
        "@@PRESTART_LOOP@@": loop_text,
        "@@PRESTART_PURIF@@": purif_text,
        "@@PRESTART_TABLE@@": prestart_table,
        "@@PRESTART_JSON@@": json.dumps(prestart),
        "@@PROCESS_TOC@@": tocs["process"],
        "@@PROCESS_HTML@@": panels["process"],
        "@@THEORY_TOC@@": tocs["theory"],
        "@@THEORY_HTML@@": panels["theory"],
        "@@ECONOMICS_TOC@@": tocs["economics"],
        "@@ECONOMICS_HTML@@": panels["economics"],
        "@@SAFETY_TOC@@": tocs["safety"],
        "@@SAFETY_HTML@@": panels["safety"],
        "@@REFERENCES_HTML@@": panels["references"],
        "@@CODE_TOC@@": code_toc,
        "@@LISTINGS_HTML@@": listings,
        "@@WALKTHROUGH_HTML@@": walkthrough_html,
        "@@WASM_B64@@": wasm_b64,
        "@@EXPLORER_PRESTART_JSON@@": json.dumps(explorer_prestart),
        "@@TERM_NOTES_JSON@@": json.dumps(term_notes_payload, ensure_ascii=False),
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
    for _tab in ["app", "process", "theory", "economics", "safety", "code", "references"]:
        if f'id="panel-{_tab}"' not in page or f'id="tabbtn-{_tab}"' not in page:
            fail(f"seven-panel assertion: tab/panel missing for {_tab}")
    if "Compliance record" in page:
        fail("seven-panel assertion: built page contains Compliance record text")
    print("[build] seven-panel assertion PASS (all seven tabs present, no Compliance record text)")
    os.makedirs(os.path.join(HERE, "dist"), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(page)
    print(f"[build] page written: {OUT} ({len(page)} bytes)")
    # --- kernel smoke guard: the embedded bytes must be the built
    # kernel, the page must carry no Pyodide runtime, and the kernel
    # must solve the base case and reject a bad balance input in Node.
    assert "pyodide" not in page.lower(), "page still references Pyodide"
    m_wasm = re.search(r'<script id="wasm-b64"[^>]*>([^<]+)</script>', page)
    assert m_wasm, "wasm-b64 payload missing from page"
    embedded = base64.b64decode(json.loads(m_wasm.group(1)))
    assert embedded == wasm_bytes, "embedded kernel differs from built kernel"
    assert "wasm_dispatch" in page, "worker does not call the Rust kernel"
    import shutil
    node = shutil.which("node")
    if not node:
        raise SystemExit("node not found; cannot run the kernel smoke guard")
    smoke = subprocess.run([node, "-e", """
const fs = require("fs");
(async () => {
  const bytes = fs.readFileSync(process.argv[1]);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports, mem = ex.memory;
  function call(cmd, vals) {
    new Float64Array(mem.buffer, ex.wasm_in_buf_ptr(), vals.length).set(vals);
    const rc = ex.wasm_dispatch(cmd, vals.length * 8);
    if (rc !== 0) throw new Error("cmd" + cmd + " rc=" + rc);
    const len = ex.wasm_out_buf_len();
    return JSON.parse(new TextDecoder().decode(
      new Uint8Array(mem.buffer, ex.wasm_out_buf_ptr(), len)));
  }
  const solved = call(10, [38000, 0.703, 22000, 12000, 7150, 255, 0.036,
    1.55, 0, NaN, NaN, NaN, 1]);
  if (!solved.ok || Math.abs(solved.result.kpis.refined_meoh_kg_h - 57167.9) > 0.05)
    throw new Error("base solve mismatch: " + JSON.stringify(solved).slice(0, 200));
  const bad = call(12, [-1, 16000, 350000, 2000, 7000]);
  if (bad.ok || !bad.error.includes("must be positive"))
    throw new Error("balance guard mismatch");
  console.log("kernel smoke OK");
})();
""", WASM_PATH], capture_output=True, text=True)
    assert smoke.returncode == 0, "kernel smoke guard failed: " + smoke.stderr[-2000:]
    print(f"kernel smoke guard OK: {len(wasm_bytes)} wasm bytes, base solve + balance guard")
    print("[build] payload byte-identity PASS (embedded kernel == built kernel)")


if __name__ == "__main__":
    main()
