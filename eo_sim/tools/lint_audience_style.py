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
- Layer 2: all pronouns banned (peer voice is Layer 1 only); inference
  connectives thus/therefore/consequently/hence and bare 'so' are errors.
- Layer 3: hype banned; thus/therefore/consequently/hence are hard errors;
  bare 'so' is a scoped warning only, never an error.
- Duplicate_Home: the T-402 full spec (60-stage + 0.7931) lives in exactly
  one beat per tour. base_delta tours keep Layer 3 identical to the base.
- count_active_load strips only the reaction equation span around an
  arrow; other numbers in the same clause still count as anchors.
- Pronoun policy per style delta overrides (default: no I/we/our/you/your;
  grade-12 delta allows you/your in Layer 1 only).
- Optional dwell: actual_dwell_sec >= 0.85 * required_dwell_sec.
"""
import argparse, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]  # eo_sim/
EM_DASH = "\u2014"
HYPE = ["crucial","robust","intricate","interplay","landscape","tapestry","pivotal","delve","showcase","underscore","highlight","ensure","notable","groundbreaking","impressive","seamless"]
INFERENCE_HARD = ["thus", "therefore", "consequently", "hence"]
SO_CONJ = re.compile(r"(,\s+so\s+|;\s+so\s+|(^|[.!?]\s+)So\s+)")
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
    if not p.exists(): return {"overrides": [], "deferred": [], "base_delta": None}
    text = p.read_text(encoding="utf-8")
    overrides = []
    m = re.search(r"overrides:\s*\n((?:\s*- .*\n?)+)", text)
    if m:
        overrides = [re.sub(r"^\s*- ", "", l).strip() for l in m.group(1).splitlines() if l.strip()]
    deferred = []
    dm = re.search(r"Deferred \(banned[^\n]*\):\*\*\s*([^\n]+)", text)
    if dm:
        deferred = [t.strip() for t in re.findall(r"`([^`]+)`", dm.group(1))]
    bm = re.search(r"base_delta:\s*(\S+)", text)
    return {"overrides": overrides, "deferred": deferred, "base_delta": bm.group(1).strip('"') if bm else None}

def is_layer1(layer, route_layer=None):
    if layer is None: return route_layer == "surface"
    s = str(layer).lower()
    return s in ("1","layer 1","layer1","surface")

def strip_reaction_spans(work):
    pat = re.compile(r"(?:\d+(?:\.\d+)?\s*)?[A-Za-z][A-Za-z0-9]*(?:\([^)]*\))?(?:\s*\+\s*(?:\d+(?:\.\d+)?\s*)?[A-Za-z][A-Za-z0-9]*(?:\([^)]*\))?)*\s*(?:<->|->|\u2194|\u2192)\s*(?:\d+(?:\.\d+)?\s*)?[A-Za-z][A-Za-z0-9]*(?:\([^)]*\))?(?:\s*\+\s*(?:\d+(?:\.\d+)?\s*)?[A-Za-z][A-Za-z0-9]*(?:\([^)]*\))?)*")
    return pat.sub(" ", work)

def count_active_load(text):
    work = text
    reactions = len(re.findall(r"<->|->|\u2194|\u2192", work))
    rest = strip_reaction_spans(work)
    anchors = 0
    range_pat = re.compile(r"\d+(?:\.\d+)?\s*(?:to|\-|\u2013)\s*\d+(?:\.\d+)?\s*(?:[A-Za-z\u00b0%][A-Za-z0-9\u00b0/%\^\-]*)?")
    anchors += len(range_pat.findall(rest)); rest = range_pat.sub(" ", rest)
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

def _popup_note(popup):
    return popup.get("note", "") if isinstance(popup, dict) else str(popup)

def _check_pronouns(text, errors, prefix):
    for pron in ["I", "we", "our", "you", "your"]:
        pat = rf"\b{pron}\b" if pron != "I" else r"(?<![A-Za-z])I(?![A-Za-z])"
        flags = 0 if pron == "I" else re.IGNORECASE
        if re.search(pat, text, flags=flags):
            errors.append(f"{prefix}: pronoun not allowed: {pron}")

def _check_hype(text, errors, prefix):
    low = text.lower()
    for w in HYPE:
        if re.search(rf"\b{re.escape(w)}\b", low):
            errors.append(f"{prefix}: hype word: {w}")

def _check_inference(text, errors, warnings, prefix, so_is_error):
    for w in INFERENCE_HARD:
        if re.search(rf"\b{w}\b", text, flags=re.IGNORECASE):
            errors.append(f"{prefix}: inference connective (hard): {w}")
    if SO_CONJ.search(text):
        msg = f"{prefix}: bare 'so' as inference connective"
        (errors if so_is_error else warnings).append(msg)

def lint_tour_full(persona, data):
    errors = []
    warnings = []
    beats = data.get("beats", []) if isinstance(data, dict) else []
    if not beats:
        return ["tour has no beats"], warnings
    for idx, beat in enumerate(beats):
        bid = beat.get("beat_id", idx)
        card = beat.get("layer1_card", "")
        for e in lint_text(persona, card, layer="surface"):
            errors.append(f"beat {bid} layer1_card: {e}")
        for j, popup in enumerate(beat.get("layer2_popups", [])):
            note = _popup_note(popup)
            prefix = f"beat {bid} layer2_popups[{j}]"
            words = len(note.split())
            if not (35 <= words <= 60):
                errors.append(f"{prefix}: words {words} not in 35-60")
            if EM_DASH in note:
                errors.append(f"{prefix}: em-dash (U+2014) found")
            _check_hype(note, errors, prefix)
            _check_pronouns(note, errors, prefix)
            _check_inference(note, errors, warnings, prefix, so_is_error=True)
            for v in VENDORS:
                if re.search(rf"\b{re.escape(v)}\b", note):
                    errors.append(f"{prefix}: vendor name: {v}")
        basis = beat.get("layer3_basis", "")
        prefix = f"beat {bid} layer3_basis"
        if EM_DASH in basis:
            errors.append(f"{prefix}: em-dash (U+2014) found")
        _check_hype(basis, errors, prefix)
        _check_pronouns(basis, errors, prefix)
        _check_inference(basis, errors, warnings, prefix, so_is_error=False)
        for v in VENDORS:
            if re.search(rf"\b{re.escape(v)}\b", basis):
                errors.append(f"{prefix}: vendor name: {v}")
    run = 0; max_run = 0
    for beat in beats:
        if beat.get("layer1_card", "").lstrip().startswith("Because "):
            run += 1; max_run = max(max_run, run)
        else:
            run = 0
    if max_run >= 2:
        errors.append("cross-beat cadence: 2+ consecutive layer1_card beats open with 'Because '")
    pat1 = re.compile(r"\bthe analogy stops at\b", re.IGNORECASE)
    pat2 = re.compile(r"\blike [^.]{3,60}\. Unlike\b", re.IGNORECASE)
    count = 0
    for beat in beats:
        for popup in beat.get("layer2_popups", []):
            note = _popup_note(popup)
            if pat1.search(note) or pat2.search(note):
                count += 1
    if count >= 3:
        errors.append(f"cross-beat cadence: {count} layer2_popups match forced analogy boilerplate (>= 3)")
    homes = []
    for beat in beats:
        combined = beat.get("layer1_card", "") + " " + " ".join(_popup_note(p) for p in beat.get("layer2_popups", [])) + " " + beat.get("layer3_basis", "")
        if re.search(r"60[-\s]stage|60 stages", combined) and "0.7931" in combined:
            homes.append(beat.get("beat_id", "?"))
    if len(homes) > 1:
        errors.append(f"Duplicate_Home: T-402 full spec (60-stage + 0.7931) has {len(homes)} homes > 1: {homes}")
    return errors, warnings

def lint_tour(persona, data):
    return lint_tour_full(persona, data)[0]

def lint_base_delta_parity(persona="hs-teacher", persona_data=None, base_data=None):
    if persona_data is None:
        delta = parse_delta(persona)
        base = delta.get("base_delta")
        if not base:
            return []
        try:
            persona_data = json.loads((ROOT / "tour_content" / f"{persona}.json").read_text(encoding="utf-8"))
            base_data = json.loads((ROOT / "tour_content" / f"{base}.json").read_text(encoding="utf-8"))
        except Exception as exc:
            return [f"base_delta L3 parity: cannot load tour JSONs: {exc}"]
    else:
        base = (base_data or {}).get("persona_id", "base")
    pbeats = (persona_data or {}).get("beats", [])
    bbeats = (base_data or {}).get("beats", [])
    if len(pbeats) != len(bbeats):
        return [f"base_delta L3 parity: beat count {len(pbeats)} != {base} beat count {len(bbeats)}"]
    diff = [pbeats[i].get("beat_id", i) for i in range(len(pbeats)) if pbeats[i].get("layer3_basis", "") != bbeats[i].get("layer3_basis", "")]
    if diff:
        return [f"base_delta L3 parity: {len(diff)}/{len(pbeats)} beats differ from {base}: {diff}"]
    return []

def lint_progressive_full(data):
    errors = []
    warnings = []
    homes = []
    for rung in data.get("rungs", []):
        persona = rung.get("persona")
        texts = [(c.get("id", "?"), c.get("text", "")) for c in rung.get("cards", [])]
        texts += [(f"step{s.get('step', '?')}-idea", s.get("idea", "")) for s in rung.get("simulator_steps", []) if s.get("idea")]
        for cid, txt in texts:
            for e in lint_text(persona, txt, layer=None):
                errors.append(f"rung {rung.get('rung')} {cid}: {e}")
            if re.search(r"60[-\s]stage|60 stages", txt) and "0.7931" in txt:
                homes.append(cid)
    if len(homes) > 1:
        errors.append(f"Duplicate_Home: T-402 full spec (60-stage + 0.7931) has {len(homes)} homes > 1: {homes}")
    return errors, warnings

def lint_progressive(data):
    return lint_progressive_full(data)[0]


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
    errors += lint_base_delta_parity("hs-teacher")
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
    ap.add_argument("--progressive-json")
    ap.add_argument("--check-parity", action="store_true")
    a = ap.parse_args(argv)
    if a.check_docs:
        errs = check_docs()
        if errs:
            print("FAIL check-docs:"); [print(" -", e) for e in errs]; return 1
        print("PASS check-docs"); return 0
    if a.check_parity:
        errs = lint_base_delta_parity("hs-teacher")
        if errs:
            print("FAIL check-parity:"); [print(" -", e) for e in errs]; return 1
        print("PASS check-parity: hs-teacher layer3 identical to grade-12"); return 0
    if a.progressive_json:
        data = json.loads(pathlib.Path(a.progressive_json).read_text(encoding="utf-8"))
        errs, warns = lint_progressive_full(data)
        for w in warns: print("WARN", w)
        if errs:
            print("FAIL progressive-json:"); [print(" -", e) for e in errs]; return 1
        print(f"PASS progressive-json: {len(data.get('rungs', []))} rungs"); return 0
    if a.persona and a.tour_json:
        data = json.loads(pathlib.Path(a.tour_json).read_text(encoding="utf-8"))
        errs, warns = lint_tour_full(a.persona, data)
        for w in warns: print("WARN", w)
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
