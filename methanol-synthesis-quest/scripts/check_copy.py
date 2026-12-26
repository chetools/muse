#!/usr/bin/env python3
"""Phase A copy gate: verbatim locked strings, banned terms, no radio MCQ."""
import json, re, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
fails = []

def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + detail if detail else ""))
    if not ok:
        fails.append(name)

copy = json.loads((ROOT / "contracts/copy.locked.json").read_text())
gloss = json.loads((ROOT / "contracts/glossary.locked.json").read_text())
micro = copy["microcopy_and_hints"]

# 1. harness must source copy from the locked contract, never a private copy
src = (ROOT / "scripts/build_shell_harness.py").read_text()
check("harness_loads_locked_copy", "contracts/copy.locked.json" in src
      and "contracts/sol_bindings.locked.json" in src, "")

# 2. golden verbatim strings (zero-entropy sample from the locked copy)
golden = [
    micro["landing_chooser"]["headline"],
    micro["landing_chooser"]["subheadline"],
    micro["graduation_prompt"]["grade_12_to_year_2"],
    micro["shell_chrome"]["boundary_tear_badges"]["scope_a_one_pass"],
    micro["shell_chrome"]["boundary_tear_badges"]["scope_b_recycle"],
    micro["shell_chrome"]["workbench_tabs"]["tab_1"]["full"],
    micro["shell_chrome"]["workbench_tabs"]["tab_2"]["full"],
    micro["viewport_gate"]["title"],
    "Show Full Plant",
]
with tempfile.TemporaryDirectory() as td:
    out = str(Path(td) / "harness.html")
    r = subprocess.run([sys.executable, str(ROOT / "scripts/build_shell_harness.py"), out],
                       capture_output=True, text=True)
    check("harness_builds", r.returncode == 0, r.stderr.strip()[-120:])
    html = Path(out).read_text() if r.returncode == 0 else ""
missing = [g for g in golden if g not in html and json.dumps(g)[1:-1] not in html]
check("golden_strings_verbatim_in_build", not missing, f"missing={missing}")

# 2b. literal zero-entropy anchors: a paraphrase of the locked copy itself fails
anchors = {"headline": "Methanol Synthesis Quest",
           "graduation_prompt": "Ready to graduate to the Engineering Workbench? Step up to 2nd-Year ChemE."}
check("literal_anchors", micro["landing_chooser"]["headline"] == anchors["headline"]
      and micro["graduation_prompt"]["grade_12_to_year_2"] == anchors["graduation_prompt"], "")

# 3. visible text: strip style/script, then tags. The verbatim eo_sim/web
# PFD SVG is excluded: it is the protected parity surface, not MSQ copy.
visible = re.sub(r"<(style|script)[\s\S]*?</\1>", " ", html)
visible = re.sub(r'<svg data-testid="pfd-root"[\s\S]*?</svg>', " ", visible)
visible = re.sub(r"<[^>]+>", " ", visible)
visible = re.sub(r"\s+", " ", visible)

# 4. banned terms (glossary list, case-insensitive, plural/inflected)
hits = []
for term in gloss["banned_terms"]:
    pat = r"(?<![A-Za-z])" + re.escape(term) + r"(?:e?s|ed|ing)?(?![A-Za-z])"
    if re.search(pat, visible, re.I):
        hits.append(term)
    if re.search(pat, json.dumps(copy), re.I):
        hits.append(term + " (in locked copy)")
check("no_banned_terms", not hits, f"hits={sorted(set(hits))}")

# 5. no radio/checkbox MCQ inputs anywhere in the built shell
mcq = re.findall(r'<input[^>]+type="(radio|checkbox)"', html, re.I)
check("no_radio_checkbox_mcq", not mcq, f"found={mcq}")

# 6. no raw bracketed markup tokens in visible text or locked copy strings
toks = re.findall(r"\[(?:unit|stream|sol|eq):[^\]]*\]", visible) + \
       re.findall(r"\[(?:unit|stream|sol|eq):[^\]]*\]", json.dumps(copy))
check("no_raw_markup_tokens", not toks, f"tokens={toks[:3]}")

# 7. clue word cap from the locked copy
over = [k for k, v in micro["hover_clues"]["units"].items()
        if len(v["surface"].split()) > micro["max_clue_words"]]
check("clue_word_cap", not over, f"over={over}")

print(f"check_copy: {'FAIL ' + ','.join(fails) if fails else 'PASS'}")
sys.exit(1 if fails else 0)
