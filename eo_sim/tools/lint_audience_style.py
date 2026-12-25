#!/usr/bin/env python3
"""Stdlib-only audience style linter for eo_sim tour copy.

Rules (see eo_sim/WRITING_CORE.md and P4_GUIDED_TOUR_SPEC.md 3.1):
- Dual K=4: novel_terms <= 4 and active_load <= 4.
  novel_terms: unique terms from objectives.yaml domain_terms_by_min_tier
  whose min_tier ranks above the persona tier.
  active_load: 1 balanced reaction = 1 chunk; 1 number+unit/range = 1 anchor;
  plus each distinct equipment tag (e.g. T-402).
- Route max_words_per_card, <= 5 lines per paragraph.
- Deferred terms banned in Layer 1 (surface).
- Zero em-dashes (U+2014), zero hype words.
- Pronoun policy per style delta overrides (default: no I/we/our/you/your;
  grade-12 delta allows you/your in Layer 1 only).
- Optional dwell: actual_dwell_sec >= 0.85 * required_dwell_sec.
"""
import argparse, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]  # eo_sim/
EM_DASH = "\u2014"
HYPE = ["crucial","robust","intricate","interplay","landscape","tapestry","pivotal","delve","showcase","underscore","highlight","ensure","notable","groundbreaking","impressive","seamless"]
VENDORS = ["AspenTech","Aspen","HYSYS","ChemCAD","UniSim","PRO/II","gPROMS","AVEVA","Honeywell","Emerson"]
TIER_RANK = {"grade-12":0,"hs-teacher":0,"cheme-yr2":1,"cheme-yr4":2,"cheme-prof":3,"skeptical-cheme-prof":3}
TIER_OF_KEY = {"cheme-yr2":1,"cheme-yr4":2,"cheme-prof":3}

def parse_objectives(path=None):
    path = path or (ROOT / "objectives.yaml")
    text = path.read_text(encoding="utf-8")
    routes = {}
    domain = {}  # term.lower() -> min_tier key
    section = None; current_route = None; current_tier = None
    for raw in text.splitlines():
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        line = raw.strip()
        if indent == 0:
            section = line.split(":")[0]; current_route=None; current_tier=None; continue
        if section == "domain_terms_by_min_tier":
            if indent == 2 and line.endswith(":"):
                current_tier = line[:-1]; continue
            if indent >= 4 and line.startswith("- "):
                term = line[2:].strip().strip('"').strip("'")
                if current_tier: domain[term.lower()] = current_tier
                continue
        if section == "routes":
            if indent == 2 and line.endswith(":"):
                current_route = line[:-1]; routes[current_route] = {}; continue
            if indent >= 4 and current_route and ":" in line:
                k, v = line.split(":", 1); v = v.strip().strip('"')
                try: routes[current_route][k.strip()] = int(v)
                except ValueError:
                    try: routes[current_route][k.strip()] = float(v)
                    except ValueError: routes[current_route][k.strip()] = v
                continue
    return routes, domain

def validate_yaml_minimal(path):
    """Minimal YAML sanity: no tabs, balanced quotes per line, key/list shape."""
    errors = []
    for i, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if "\t" in raw: errors.append(f"{path.name}:{i}: tab character")
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"): continue
        if stripped.count('"') % 2: errors.append(f"{path.name}:{i}: unbalanced double quote")
        if stripped.startswith("- "): continue
        if ":" not in stripped and not stripped.startswith("-"):
            errors.append(f"{path.name}:{i}: line is neither key nor list item: {stripped[:40]}")
    return errors

def parse_delta(persona):
    p = ROOT / "style_deltas" / f"{persona}.md"
    if not p.exists(): return {"overrides": [], "deferred": []}
    text = p.read_text(encoding="utf-8")
    overrides = []
    m = re.search(r"overrides:\s*\n((?:\s*- .*\n?)+)", text)
    if m:
        overrides = [re.sub(r"^\s*- ", "", l).strip() for l in m.group(1).splitlines() if l.strip()]
    deferred = []
    dm = re.search(r"Deferred \(banned[^\n]*\):\*\*\s*([^\n]+)", text)
    if dm:
        deferred = [t.strip() for t in re.findall(r"`([^`]+)`", dm.group(1))]
    return {"overrides": overrides, "deferred": deferred}

def is_layer1(layer, route_layer=None):
    if layer is None: return route_layer == "surface"
    s = str(layer).lower()
    return s in ("1","layer 1","layer1","surface")

def count_active_load(text):
    work = text
    reactions = len(re.findall(r"<->|->|\u2194|\u2192", work))
    # remove reaction equations (a line/clause containing an arrow) so their numbers are not double counted
    clauses = re.split(r"(?<=[.!?])\s+|\n", work)
    rest = " ".join(c for c in clauses if not re.search(r"<->|->|\u2194|\u2192", c))
    anchors = 0
    # ranges first: number to number with optional unit
    range_pat = re.compile(r"\d+(?:\.\d+)?\s*(?:to|\-|\u2013)\s*\d+(?:\.\d+)?\s*(?:[A-Za-z\u00b0%][A-Za-z0-9\u00b0/%\^\-]*)?")
    anchors += len(range_pat.findall(rest)); rest = range_pat.sub(" ", rest)
    # single number with optional unit / percent / plain number token
    num_pat = re.compile(r"\d+(?:\.\d+)?\s*(?:[A-Za-z\u00b0%][A-Za-z0-9\u00b0/%\^\-]*)?")
    anchors += len(num_pat.findall(rest))
    tags = set(re.findall(r"\b[A-Z]-\d{3}\b", text))
    return reactions + anchors + len(tags), {"reactions": reactions, "numeric_anchors": anchors, "equipment_tags": sorted(tags)}

def lint_text(persona, text, layer=None, actual_dwell_sec=None, required_dwell_sec=None):
    routes, domain = parse_objectives()
    errors = []
    if persona not in routes:
        return [f"unknown persona: {persona}"]
    route = routes[persona]
    rank = TIER_RANK.get(persona, 0)
    # em-dash / hype
    if EM_DASH in text: errors.append("em-dash (U+2014) found")
    low = text.lower()
    for w in HYPE:
        if re.search(rf"\b{re.escape(w)}\b", low): errors.append(f"hype word: {w}")
    # words
    words = len(re.findall(r"\S+", text))
    cap = route.get("max_words_per_card")
    if cap and words > cap: errors.append(f"words {words} > max_words_per_card {cap}")
    # paragraphs <=5 lines
    for para in re.split(r"\n\s*\n", text):
        nlines = len([l for l in para.splitlines() if l.strip()])
        if nlines > 5: errors.append(f"paragraph has {nlines} lines > 5")
    # novel terms
    novel = []
    for term, min_tier in domain.items():
        if TIER_OF_KEY.get(min_tier, 99) > rank:
            if re.search(rf"(?<![a-z0-9\-]){re.escape(term)}(?![a-z0-9\-])", low):
                novel.append(term)
    if len(novel) > 4: errors.append(f"novel_terms {len(novel)} > 4: {sorted(novel)}")
    # active load
    load, _detail = count_active_load(text)
    max_load = route.get("max_active_load", 4)
    if load > max_load: errors.append(f"active_load {load} > {max_load}")
    # deferred in Layer 1
    delta = parse_delta(persona)
    if is_layer1(layer, route.get("disclosure_layer")):
        for term in delta["deferred"]:
            if re.search(rf"(?<![A-Za-z0-9\-]){re.escape(term)}(?![A-Za-z0-9\-])", text, flags=re.IGNORECASE):
                errors.append(f"deferred term in Layer 1: {term}")
    # pronouns
    allow_peer = any("voice.layer1_peer_voice" in o for o in delta["overrides"]) and is_layer1(layer, route.get("disclosure_layer"))
    banned = ["I","we","our"] + ([] if allow_peer else ["you","your"])
    for pron in banned:
        pat = rf"\b{pron}\b" if pron != "I" else r"(?<![A-Za-z])I(?![A-Za-z])"
        flags = 0 if pron == "I" else re.IGNORECASE
        if re.search(pat, text, flags=flags): errors.append(f"pronoun not allowed for {persona}: {pron}")
    # dwell
    if actual_dwell_sec is not None and required_dwell_sec is not None:
        if float(actual_dwell_sec) < 0.85 * float(required_dwell_sec):
            errors.append(f"dwell too fast: actual {actual_dwell_sec} < 0.85 * required {required_dwell_sec}")
    return errors

def lint_tour(persona, data):
    errors = []
    beats = data.get("beats", []) if isinstance(data, dict) else []
    if not beats:
        return ["tour has no beats"]
    for idx, beat in enumerate(beats):
        bid = beat.get("beat_id", idx)
        card = beat.get("layer1_card", "")
        for e in lint_text(persona, card, layer="surface"):
            errors.append(f"beat {bid} layer1_card: {e}")
        for j, popup in enumerate(beat.get("layer2_popups", [])):
            note = popup.get("note", "") if isinstance(popup, dict) else str(popup)
            words = len(note.split())
            if not (35 <= words <= 60):
                errors.append(f"beat {bid} layer2_popups[{j}]: words {words} not in 35-60")
            if EM_DASH in note:
                errors.append(f"beat {bid} layer2_popups[{j}]: em-dash (U+2014) found")
            low = note.lower()
            for w in HYPE:
                if re.search(rf"\b{re.escape(w)}\b", low):
                    errors.append(f"beat {bid} layer2_popups[{j}]: hype word: {w}")
            for v in VENDORS:
                if re.search(rf"\b{re.escape(v)}\b", note):
                    errors.append(f"beat {bid} layer2_popups[{j}]: vendor name: {v}")
        basis = beat.get("layer3_basis", "")
        if EM_DASH in basis:
            errors.append(f"beat {bid} layer3_basis: em-dash (U+2014) found")
        for pron in ["I", "we", "our", "you", "your"]:
            pat = rf"\b{pron}\b" if pron != "I" else r"(?<![A-Za-z])I(?![A-Za-z])"
            flags = 0 if pron == "I" else re.IGNORECASE
            if re.search(pat, basis, flags=flags):
                errors.append(f"beat {bid} layer3_basis: pronoun not allowed: {pron}")
        for v in VENDORS:
            if re.search(rf"\b{re.escape(v)}\b", basis):
                errors.append(f"beat {bid} layer3_basis: vendor name: {v}")
    # cross-beat cadence: consecutive Because
    run = 0; max_run = 0
    for beat in beats:
        if beat.get("layer1_card", "").lstrip().startswith("Because "):
            run += 1; max_run = max(max_run, run)
        else:
            run = 0
    if max_run >= 2:
        errors.append("cross-beat cadence: 2+ consecutive layer1_card beats open with 'Because '")
    # forced analogy boilerplate across popups
    pat1 = re.compile(r"\bthe analogy stops at\b", re.IGNORECASE)
    pat2 = re.compile(r"\blike [^.]{3,60}\. Unlike\b", re.IGNORECASE)
    count = 0
    for beat in beats:
        for popup in beat.get("layer2_popups", []):
            note = popup.get("note", "") if isinstance(popup, dict) else str(popup)
            if pat1.search(note) or pat2.search(note):
                count += 1
    if count >= 3:
        errors.append(f"cross-beat cadence: {count} layer2_popups match forced analogy boilerplate (>= 3)")
    return errors


def extract_input(path):
    raw = pathlib.Path(path).read_text(encoding="utf-8")
    if pathlib.Path(path).suffix.lower() == ".json" or raw.lstrip().startswith("{"):
        d = json.loads(raw)
        text = d.get("card_text") or d.get("text") or d.get("content") or ""
        return text, d.get("layer"), d.get("actual_dwell_sec"), d.get("required_dwell_sec")
    return raw, None, None, None

def check_docs():
    errors = []
    core = ROOT / "WRITING_CORE.md"
    if len(core.read_text(encoding="utf-8").splitlines()) > 60: errors.append("WRITING_CORE.md > 60 lines")
    for delta in sorted((ROOT / "style_deltas").glob("*.md")):
        t = delta.read_text(encoding="utf-8")
        if len(t.splitlines()) > 45: errors.append(f"{delta.name} > 45 lines")
        if "overrides:" not in t: errors.append(f"{delta.name}: missing overrides: header")
    for yf in [ROOT / "FACT_SHEET.yaml", ROOT / "objectives.yaml"]:
        errors += validate_yaml_minimal(yf)
    # also confirm objectives parses into routes with unified fields
    routes, _ = parse_objectives()
    for rid, r in routes.items():
        for f in ("reading_speed_wpm","chunk_processing_sec","interaction_orient_sec","max_active_load"):
            if f not in r: errors.append(f"objectives.yaml route {rid} missing {f}")
    docs = [core, ROOT/"FACT_SHEET.yaml", ROOT/"WRITING_LEDGER_G12.md"] + sorted((ROOT/"style_deltas").glob("*.md"))
    for doc in docs:
        if not doc.exists(): errors.append(f"missing {doc}"); continue
        t = doc.read_text(encoding="utf-8")
        if EM_DASH in t: errors.append(f"{doc.name}: em-dash found")
        for v in VENDORS:
            if re.search(rf"\b{re.escape(v)}\b", t): errors.append(f"{doc.name}: vendor name {v}")
    return errors

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--check-docs", action="store_true")
    ap.add_argument("--persona")
    ap.add_argument("--input")
    ap.add_argument("--tour-json")
    a = ap.parse_args(argv)
    if a.check_docs:
        errs = check_docs()
        if errs:
            print("FAIL check-docs:"); [print(" -", e) for e in errs]; return 1
        print("PASS check-docs"); return 0
    if a.persona and a.tour_json:
        data = json.loads(pathlib.Path(a.tour_json).read_text(encoding="utf-8"))
        errs = lint_tour(a.persona, data)
        beats = data.get("beats", [])
        if errs:
            print(f"FAIL persona={a.persona} tour-json:"); [print(" -", e) for e in errs]; return 1
        print(f"PASS persona={a.persona} tour-json: {len(beats)}/{len(beats)} PASS"); return 0
    if a.persona and a.input:
        text, layer, actual, required = extract_input(a.input)
        errs = lint_text(a.persona, text, layer=layer, actual_dwell_sec=actual, required_dwell_sec=required)
        if errs:
            print(f"FAIL persona={a.persona}:"); [print(" -", e) for e in errs]; return 1
        print(f"PASS persona={a.persona}"); return 0
    ap.print_help(); return 2

if __name__ == "__main__":
    sys.exit(main())
