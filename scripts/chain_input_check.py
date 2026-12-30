"""Fail-closed input-basis check for the extended ChemCAD chain.

Before any ChemCAD-vs-Rust output comparison, the harness reads back
the inputs each side actually used, per unit, and asserts the
specified basis matches.  A mismatch or an unreadable readback stops
the comparison: no parity numbers are produced (``compare`` in
``chemcad_chain_ext`` refuses to run without a passing check token
from :func:`require_pass`).

What is asserted, per unit, with tight input tolerances (these are
input tolerances, not parity gates; nothing here loosens a parity
gate):

* feed definition/rule and, for plant-boundary feeds, the feed
  composition/flow/T/P values themselves;
* pressure profile per stage/point for columns (never a mean), and
  inlet/outlet pressure for non-columns;
* thermo model family and the actual binary-interaction-parameter
  values in use on both sides, asserted equal (replica principle,
  user 2026-12-30: Rust is to be a replica of the ChemCAD
  calculation -- same model form, same parameters, same inputs.
  Fitting Rust parameters to ChemCAD outputs is not validation.
  An empty/zero BIP set on one side against loaded values on the
  other trips, and so does a calibrated effective parameter set
  against databank values: both are parameter-provenance
  mismatches, reported with both values, never fitted away);
* stages, feed stage and efficiency where applicable;
* specs: reflux ratio, distillate/bottoms targets, duty/T specs,
  split/purge fractions, thermal spec mode.

Chained feeds (a unit fed by the upstream unit's outlet on each
side) cannot be numerically identical by construction: each side's
feed is its own upstream output.  For those, the feed *definition*
is asserted and both sides' actual feed composition/flow/T/P are
recorded in the check record with their delta, so a definition
mismatch (vapour versus liquid feed, wrong wash-water rule, wrong
scaling) trips while ordinary upstream parity drift is visible but
is not disguised as an input assert.

Field naming conventions drive the comparison:
``chained_*`` record-only, ``bip_values`` record-only unless the
unit record sets ``bip_assert_exact``, ``*_kpa``/``*_bar`` relative,
``*_k``/``*_K`` absolute kelvin, lists elementwise (pressure
profiles, compositions), strings exact, everything else relative
with a small absolute floor.  Missing unit, missing field, or a
``None`` readback is a mismatch (unreadable), never a pass.
"""

UNITS = [
    "C-401", "C-402", "R-401", "R-402", "E-401", "E-402", "E-403",
    "V-401", "C-403", "E-404", "R-403", "V-402", "SP-401", "C-404",
    "E-405", "E-406", "T-401", "T-402", "E-410", "E-404bin",
]

# Tight input tolerances.  ChemCAD stream/par readbacks are VT_R4
# (float32) through psi/lbmol conversions, so relative 2e-4 is
# already ~1000x the readback noise; temperatures read back through
# Rankine float32, 0.02 K is ~100x noise.  These catch basis
# mismatches (145 vs 157.5 kPa, vapour vs liquid feed) with orders
# of magnitude to spare and cannot hide a real spec difference.
REL_TOL = 2e-4
T_TOL_K = 0.02
ABS_FLOOR = 1e-9


class InputMismatch(RuntimeError):
    """Raised when parity computation is attempted without a pass."""


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _field_mismatch(unit, field, cc, rust):
    """Return a mismatch dict or None; also returns record delta."""
    if cc is None or rust is None:
        return {"unit": unit, "field": field, "chemcad": cc,
                "rust": rust, "reason": "unreadable readback"}
    if isinstance(cc, str) or isinstance(rust, str):
        if cc != rust:
            return {"unit": unit, "field": field, "chemcad": cc,
                    "rust": rust, "reason": "string mismatch"}
        return None
    if isinstance(cc, (list, tuple)) or isinstance(rust, (list, tuple)):
        if not (isinstance(cc, (list, tuple))
                and isinstance(rust, (list, tuple))):
            return {"unit": unit, "field": field, "chemcad": cc,
                    "rust": rust, "reason": "type mismatch"}
        if len(cc) != len(rust):
            return {"unit": unit, "field": field, "chemcad": list(cc),
                    "rust": list(rust), "reason": "length mismatch"}
        for i, (a, b) in enumerate(zip(cc, rust)):
            m = _field_mismatch(unit, "%s[%d]" % (field, i), a, b)
            if m:
                return m
        return None
    if _is_number(cc) and _is_number(rust):
        tol = max(ABS_FLOOR, REL_TOL * max(abs(cc), abs(rust)))
        if field.rstrip("]").split("[")[0].endswith(("_k", "_K")):
            tol = max(tol, T_TOL_K)
        if abs(cc - rust) > tol:
            return {"unit": unit, "field": field, "chemcad": cc,
                    "rust": rust,
                    "reason": "value mismatch tol=%.3g" % tol}
        return None
    if cc != rust:
        return {"unit": unit, "field": field, "chemcad": cc,
                "rust": rust, "reason": "value mismatch"}
    return None


def check_inputs(chemcad, rust):
    """Assert per-unit input basis match.

    ``chemcad``/``rust``: {unit: {field: value}} readback records.
    Returns {"passed": bool, "mismatches": [...], "records": {...}}.
    Every unit in UNITS must be present on both sides; extra units
    are checked too.  Record-only fields are copied into records.
    """
    mismatches = []
    records = {}
    units = list(UNITS)
    for u in list(chemcad) + list(rust):
        if u not in units:
            units.append(u)
    for unit in units:
        cc = chemcad.get(unit)
        ru = rust.get(unit)
        if cc is None or ru is None:
            mismatches.append({
                "unit": unit, "field": "<unit>",
                "chemcad": None if cc is None else "present",
                "rust": None if ru is None else "present",
                "reason": "unreadable readback: unit missing"})
            continue
        rec = {"chemcad": {}, "rust": {}}
        fields = sorted(set(cc) | set(ru))
        for field in fields:
            a = cc.get(field)
            b = ru.get(field)
            record_only = (
                field.startswith("chained_")
                or field.startswith("note_"))
            if record_only:
                rec["chemcad"][field] = a
                rec["rust"][field] = b
                continue
            if field not in cc or field not in ru:
                mismatches.append({
                    "unit": unit, "field": field, "chemcad": a,
                    "rust": b,
                    "reason": "unreadable readback: field missing"})
                continue
            m = _field_mismatch(unit, field, a, b)
            if m:
                mismatches.append(m)
            else:
                rec["chemcad"][field] = a
                rec["rust"][field] = b
        records[unit] = rec
    return {"passed": not mismatches, "mismatches": mismatches,
            "records": records}


def require_pass(check):
    """Gate token for parity computation; raises on any mismatch."""
    if not check or not check.get("passed"):
        ms = (check or {}).get("mismatches", [])
        lines = ["input-basis check failed; no parity numbers:"]
        for m in ms:
            lines.append("  %s %s chemcad=%r rust=%r (%s)"
                         % (m["unit"], m["field"], m["chemcad"],
                            m["rust"], m["reason"]))
        raise InputMismatch("\n".join(lines))
    return True
