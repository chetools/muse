#!/usr/bin/env python3
"""7-fixture selftest for lint_audience_style. Stdlib only."""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from lint_audience_style import lint_text, lint_tour, lint_tour_full, lint_base_delta_parity

CASES = []
def case(name, persona, text, layer, expect_pass, actual=None, required=None):
    CASES.append((name, persona, text, layer, expect_pass, actual, required))

# 1 clean grade-12 beat with reaction + range: reaction=1 chunk, range=1 anchor, load=2
case("clean grade-12 beat with reaction+range", "grade-12",
     "Carbon monoxide and hydrogen combine to form methanol.\nCO + 2 H2 <-> CH3OH\nThe reactor runs at 220 to 270 \u00b0C, so the catalyst stays active and methanol forms.",
     "surface", True)
# 2 >4 novel terms for grade-12: syngas, recycle, purge, conversion, selectivity, enthalpy are all yr2 terms (6 novel)
case("more than 4 novel terms", "grade-12",
     "Syngas recycle and purge change conversion, selectivity and enthalpy in the loop.",
     "surface", False)
# 3 >4 active_load on yr4: six separate numeric anchors
case("more than 4 active_load on yr4", "cheme-yr4",
     "The split uses 7.2 MPa, 250 \u00b0C, 40 \u00b0C, 0.9995 purity, 2.9 ratio and 90.7 kJ per mol in the balance.",
     "intermediate", False)
# 3b reaction-only arrow strip: numbers in the same clause as a reaction still count (1 reaction + 4 anchors = 5 > 4)
case("reaction-only arrow strip keeps same-clause anchors", "cheme-yr4",
     "CO + 2 H2 <-> CH3OH runs at 250 \u00b0C and 7.2 MPa and 40 \u00b0C and 90.7 kJ per mol in the balance.",
     "intermediate", False)
# 4 deferred term in Layer 1 for grade-12
case("deferred term in Layer 1", "grade-12",
     "The NRTL model sets the separation in the column.",
     "surface", False)
# 5 em-dash and hype word
case("em-dash and hype word", "grade-12",
     "This crucial step \u2014 the cooling step \u2014 turns gas into liquid methanol.",
     "surface", False)
# 6 dwell too fast: actual 10 < 0.85*46
case("dwell too fast", "grade-12",
     "Cooling the gas turns methanol into liquid while leftover gas loops back.",
     "surface", False, actual=10.0, required=46.0)

def main():
    passed = 0
    total = len(CASES) + 1
    for name, persona, text, layer, expect_pass, actual, required in CASES:
        errs = lint_text(persona, text, layer=layer, actual_dwell_sec=actual, required_dwell_sec=required)
        got_pass = not errs
        ok = (got_pass == expect_pass)
        passed += ok
        print(f"{'PASS' if ok else 'FAIL'}: {name} (expected {'PASS' if expect_pass else 'FAIL'}, got {'PASS' if got_pass else 'FAIL'}: {errs})")
    # 7 cross-beat cadence: consecutive Because cards + forced analogy boilerplate must fail
    note = " ".join(["word"]*40)
    tour = {"beats": [
        {"beat_id": "t1", "layer1_card": "Because gas cools, methanol forms as liquid.", "layer2_popups": [{"note": note + " The analogy stops at this point here."}], "layer3_basis": "Basis text without pronouns."},
        {"beat_id": "t2", "layer1_card": "Because pressure rises, gas moves through the pipe.", "layer2_popups": [{"note": note + " It acts like a fast river. Unlike a river, gas compresses."}], "layer3_basis": "Basis text without pronouns."},
        {"beat_id": "t3", "layer1_card": "Cooling turns methanol into liquid in the drum.", "layer2_popups": [{"note": note + " The analogy stops at this point here."}], "layer3_basis": "Basis text without pronouns."},
    ]}
    errs = lint_tour("grade-12", tour)
    cadence_ok = any("cross-beat cadence" in e and "Because" in e for e in errs)
    analogy_ok = any("forced analogy" in e for e in errs)
    ok = bool(errs) and cadence_ok and analogy_ok
    passed += ok
    print(f"{'PASS' if ok else 'FAIL'}: cross-beat cadence and forced analogy boilerplate (expected FAIL, got {'FAIL' if errs else 'PASS'}: {errs})")

    # 8 L2 pronouns/inference and L3 hype/inference (hard thus/therefore)
    note40 = " ".join(["word"]*40)
    tour_bad = {"beats": [{"beat_id": "b1", "layer1_card": "Gas cools in the drum.", "layer2_popups": [{"note": note40 + " you therefore see the result."}], "layer3_basis": "Basis is crucial; thus gas cools."}]}
    errs = lint_tour("grade-12", tour_bad)
    ok = any("layer2_popups" in e and "pronoun" in e for e in errs) and any("layer2_popups" in e and "therefore" in e for e in errs) and any("layer3_basis" in e and "thus" in e for e in errs) and any("layer3_basis" in e and "hype" in e for e in errs)
    total += 1; passed += ok
    print(f"{'PASS' if ok else 'FAIL'}: L2 pronouns/inference + L3 hype/inference hard errors: {errs}")
    # 9 Duplicate_Home: two beats carrying the full T-402 spec must fail
    spec = "T-402 is a 60-stage column with E_MV = 0.7931 at the home beat."
    tour_dup = {"beats": [
        {"beat_id": "h1", "layer1_card": "Gas cools in the drum.", "layer2_popups": [], "layer3_basis": spec},
        {"beat_id": "h2", "layer1_card": "Gas cools in the drum.", "layer2_popups": [], "layer3_basis": spec}]}
    errs = lint_tour("grade-12", tour_dup)
    ok = any("Duplicate_Home" in e for e in errs)
    total += 1; passed += ok
    print(f"{'PASS' if ok else 'FAIL'}: Duplicate_Home two homes flagged: {errs}")
    # 10 base_delta L3 parity: drift flagged, identical passes
    base = {"persona_id": "grade-12", "beats": [{"beat_id": "x", "layer3_basis": "Same basis."}]}
    drift = {"persona_id": "hs-teacher", "beats": [{"beat_id": "x", "layer3_basis": "Different basis."}]}
    ok = bool(lint_base_delta_parity(persona_data=drift, base_data=base)) and not lint_base_delta_parity(persona_data=base, base_data=base)
    total += 1; passed += ok
    print(f"{'PASS' if ok else 'FAIL'}: base_delta L3 parity drift detection")
    # 11 L3 bare 'so' is a scoped warning, not an error
    tour_so = {"beats": [{"beat_id": "s1", "layer1_card": "Gas cools in the drum.", "layer2_popups": [], "layer3_basis": "Gas cools in the drum, so liquid forms at the outlet."}]}
    errs, warns = lint_tour_full("grade-12", tour_so)
    ok = (not errs) and bool(warns)
    total += 1; passed += ok
    print(f"{'PASS' if ok else 'FAIL'}: L3 bare so warns only (errs={errs}, warns={warns})")
    print(f"{passed}/{total} fixtures behaved as expected")
    return 0 if passed == total else 1

if __name__ == "__main__":
    sys.exit(main())
