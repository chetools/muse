"""P23 proof: validate the Chemistry-to-ChemE ladder in eo_sim/web.

Checks title constant, four rungs in order, Layer 1 / Layer 2 structure,
upright span.chem formulas, hover-glossary triggers, Layer 2 pronoun
ban, and web hygiene (no vendor names, no forbidden starting label).
Exits 0 on pass, 1 on failure.
"""
import pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parent
WEB = ROOT / "web"
fails = []
def check(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok: fails.append(msg)
html = (WEB / "index.html").read_text(encoding="utf-8")
js = (WEB / "p23_ladder.js").read_text(encoding="utf-8")
css = (WEB / "css" / "p23_ladder.css").read_text(encoding="utf-8")
check('P23_LADDER_TITLE = "From Chemistry to Chemical Engineering"' in js, "title const exact for P24")
check("From Chemistry to Chemical Engineering" in html, "ladder title in HTML")
rungs = ["rung-chemistry", "rung-r403-balance", "rung-recycle-unitops", "rung-full-plant-eo"]
pos = [html.find('id="%s"' % r) for r in rungs]
check(all(x >= 0 for x in pos) and pos == sorted(pos), "4 rungs present in order")
check(html.count('class="p23-layer1"') >= 4, "Layer 1 peer text on every rung")
check(html.count('class="p23-layer2"') >= 4, "Layer 2 block on every rung")
check('<span class="chem">' in html and "span.chem" in css and "font-style: normal" in css, "upright span.chem formulas")
check('data-glossary=' in html, "hover glossary triggers present")
check("R-403" in html and "3 minutes" in html and "pin-and-swap" in html.lower(), "rung topics: HS chem timing, R-403, EO pin-and-swap")
pronouns = {"i","you","we","he","she","it","they","this","that","its","your","our","their","them","us"}
for block in re.findall(r'class="p23-layer2".*?</details>', html, re.S):
    text = re.sub(r"<[^>]+>", " ", block)
    words = set(re.findall(r"[a-z']+", text.lower()))
    bad = words & pronouns
    check(not bad, "Layer 2 zero-pronoun block (bad=%s)" % sorted(bad))
vendor = re.compile(r"\b(chemcad|aspen\s+plus|hysys|pro/ii|dwsim|unisim)\b", re.I)
forbidden = "Level" + " 0"
hits = []
for f in WEB.rglob("*"):
    if f.suffix in (".html", ".js", ".css", ".md") and f.is_file():
        txt = f.read_text(encoding="utf-8", errors="ignore")
        if vendor.search(txt): hits.append("vendor:" + f.name)
        if forbidden in txt: hits.append("forbidden:" + f.name)
check(not hits, "web hygiene clean %s" % hits)
print("P23_PROOF_PASS" if not fails else "P23_PROOF_FAIL")
sys.exit(0 if not fails else 1)
