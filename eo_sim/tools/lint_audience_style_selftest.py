#!/usr/bin/env python3
"""7-fixture selftest for lint_audience_style. Stdlib only."""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from lint_audience_style import lint_text, lint_tour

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
    print(f"{passed}/{total} fixtures behaved as expected")
    return 0 if passed == total else 1

if __name__ == "__main__":
    sys.exit(main())
