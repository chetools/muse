"""Deterministic draft checks for the writing-skills revision pass (references/ai-check.md).

Six checks, each printing candidate flags with line numbers. Flags are candidates, not
defects: the density and adjudication rules in ai-check.md decide, as with lint_prose.py.

  baseline   a percentage change, an under/overprediction, or a comparative change verb
             whose sentence states no baseline value (core rule 26): the sentence must
             carry at least two quantities, or a quantity in parentheses (the accepted
             form in references/examples.md).
  strength   numbers and scope words in the abstract against the closing (core rule 20):
             a number that stands in the closing but not in the abstract, or a scope
             word in the abstract that the closing drops, is flagged for adjudication.
             Sections are found by headings naming the abstract, and the discussion,
             conclusion, or closing; without both headings the check reports itself
             not applicable instead of guessing.
  symbols    symbols of displayed equations (lines in $$...$$ blocks or lines holding a
             lone display in a .md draft) searched against definition forms in the text
             ("X is the", "where X", "X denotes", "(unit)" after the symbol) (core
             rule 4, references/equations.md). A symbol with no definition form is flagged.
  moves      each abstract sentence classified by a fixed marker lexicon into the moves
             of core rule 17 (setting, gap, aim, method, result, interpretation,
             implication); a sentence whose move stands earlier in the rule's order than
             a previous sentence's move is flagged. The lexicon is stated in this file;
             it replaces no coder judgement and its classifications are printed so a
             reader can overrule them.
  frontmatter
             words before the first evidence element, and the longest paragraph in
             that front matter, against the opening size bands of references/
             structure.md S7 (an opening stays near 5-15 % of the body; a body above
             about 1,500 words takes a headed introduction instead of one paragraph).
             The first evidence element is found by a conservative heuristic, stated
             at check_frontmatter below: the earliest of a figure or table reference,
             an exhibit or worked-example heading or mention, or a data value in a
             results sentence. Limits: evidence stated without any of those markers
             is not seen, so the count can overstate the front matter; a number in an
             introduction sentence that also carries a results word can be taken as
             evidence early, so the count can also understate it. The check enforces
             the order of structure.md S7A (evidence before machinery) mechanically;
             it judges no content. The frontmatter check also carries an absolute
             term (kind frontmatter-absolute): on a descriptive page (structure.md
             S7A), more than FRONTMATTER_ABSOLUTE_WORDS words before the first
             evidence element is flagged whatever the percentage says; the excess
             requires a recorded triage justification and is not by itself a defect.
  exclusivity
             a uniqueness word ("the one", "the only", "only", "no other", "alone")
             applied to a member of a named set, where the set vocabulary (role,
             member, class, set, stage, gate, reader, and the like) stands at or
             beside the uniqueness word. Each flag is for verification against the
             full set inventory, or for deletion of the uniqueness word. Scoping
             uses of "only" in rule text ("the only exception is", "applies only
             to", "only where") carry no set member at the uniqueness word and are
             not flagged; see check_exclusivity below for the exact patterns and
             the scoping this check does and does not attempt.

Usage: python check_draft.py <file.md> [--check baseline|strength|symbols|moves|frontmatter|exclusivity]
                                          [--body-words <N>]
       python check_draft.py --selftest
       --body-words <N> supplies the word count of the full body a standalone
       snippet (for example a page landing) is taken from; the frontmatter
       check then computes its 15 % ratio against N instead of against the
       snippet's own word count. The absolute front-matter band and the
       paragraph ceiling are unaffected by the flag.
Exit 0 always, except on a usage error; --selftest exits 1 on a failed fixture.
"""
import re, sys, pathlib

NUM = r"\d+(?:\.\d+)?\s*(?:%|K|Pa|kPa|MPa|m|mm|cm|s|mol|kg|J|W|K\b)"
CHANGE = re.compile(r"(increas|decreas|reduc|ris|fell|fall|doubl|halv|underpredict|overpredict|improv|gain|loss of|lower|higher|greater|smaller)\w*[^.]*?(\d+(?:\.\d+)?)\s*%", re.I)
QUANT = re.compile(r"\d+(?:\.\d+)?")


ABBREV = re.compile(r"\b(Eq|Eqs|Fig|Figs|Dr|Mr|Mrs|Ms|Prof|St|vs|ca|No|Vol|vol|pp|ed|al)\.(?=\s)")


def sentences(text):
    text = text.replace("e.g.", "e\x01g\x01").replace("i.e.", "i\x01e\x01")
    text = ABBREV.sub(lambda m: m.group(1) + "\x00", text)
    out, start = [], 0
    for m in re.finditer(r"[.!?]\s+(?=[A-Z0-9])", text):
        out.append(text[start:m.start() + 1].strip())
        start = m.end()
    tail = text[start:].strip()
    if tail:
        out.append(tail)
    return [s.replace("\x00", ".").replace("\x01", ".") for s in out]


def line_of(text, needle):
    idx = text.find(needle[:40])
    return text[:idx].count("\n") + 1 if idx >= 0 else 0


PREDICT_REV = re.compile(r"(\d+(?:\.\d+)?)\s*%\s*(?:underpredict|overpredict)\w*", re.I)
# Unit alternation, longest first: a compound or prefixed unit (kmol/h, kg/h,
# kmol, kW, MW) stands before the shorter unit it contains (mol, kg, W), so a
# value in the longer unit is matched once, as that unit — "50 kg/h" is one
# match on kg/h, not a second match on kg. °C, h, min, t/d and t/y are the
# chemical-engineering forms added with kmol, kW and MW.
UNIT = r"(?:%|°C|kmol/h|kg/h|t/d|t/y|kmol|kPa|MPa|Pa|bar|kW|MW|mol|kg|min|K|J|W|mm|cm|m|h|s)"
BY_CHANGE = re.compile(r"(increas|decreas|reduc|ris|fell|fall|improv|gain|lower|dropp)\w*[^.]*?\bby\s+(\d+(?:\.\d+)?)\s*" + UNIT + r"\b", re.I)
MULTIPLIER = re.compile(r"\b(doubl|halv|tripl|quadrupl)\w*\b", re.I)
REFNUM = re.compile(r"\b(?:Fig|Figure|Eq|Table|Section|Sec|Chapter|Step|Case|Scheme)\.?\s*\d+(?:\.\d+)?", re.I)
PAREN_QUANT = re.compile(r"\([^)]*\d+(?:\.\d+)?\s*" + UNIT + r"\b")


def has_baseline(s):
    body = REFNUM.sub("", s)  # reference numerals (Fig. 1, Eq. 4) are labels, not quantities
    return len(QUANT.findall(body)) >= 2 or PAREN_QUANT.search(body)


def check_baseline(text):
    flags = []
    for s in sentences(text):
        hit = (CHANGE.search(s) or PREDICT_REV.search(s) or BY_CHANGE.search(s)
               or (MULTIPLIER.search(s) and not QUANT.search(REFNUM.sub("", s))))
        if hit and not has_baseline(s):
            flags.append((line_of(text, s), "baseline", s.strip()[:110]))
    return flags


SCOPE_WORDS = ["only", "within", "below", "above", "up to", "at most", "under", "between"]


def section(text, names):
    lines = text.split("\n")
    for i, ln in enumerate(lines):
        m = re.match(r"^(#{1,4})\s", ln)
        if m and any(n in ln.lower() for n in names):
            level = len(m.group(1))
            body = []
            for ln2 in lines[i + 1:]:
                m2 = re.match(r"^(#{1,4})\s", ln2)
                if m2 and len(m2.group(1)) <= level:
                    break
                body.append(ln2)
            return "\n".join(body)
    return None


def check_strength(text):
    abstract = section(text, ["abstract"])
    closing = section(text, ["discussion", "conclusion", "closing"])
    if abstract is None or closing is None:
        return [(0, "strength-not-applicable", "abstract or closing heading not found; check not run")]
    flags = []
    a_nums = set(QUANT.findall(REFNUM.sub("", abstract)))
    for n in sorted(set(QUANT.findall(REFNUM.sub("", closing))) - a_nums, key=float):
        flags.append((0, "strength", f"number {n} stands in the closing but not in the abstract"))
    for w in SCOPE_WORDS:
        if re.search(rf"\b{w}\b", abstract, re.I) and not re.search(rf"\b{w}\b", closing, re.I):
            flags.append((0, "strength", f"scope word '{w}' in the abstract is absent from the closing"))
    return flags


DISPLAY = re.compile(r"\$\$(.+?)\$\$", re.S)
GREEK = (r"alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|"
         r"tau|upsilon|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega")
# A decorated symbol (\dot{m}, \bar{x}, \hat{k}, \tilde{x}, \vec{v}, each with
# an optional subscript, as in \hat{k}_i) is one symbol: it is extracted whole,
# so its definition is searched in its decorated form, and the letter inside
# it is neither checked on its own nor passed over by the ("e", "x") exemption
# in check_symbols, which applies to the bare letters only. \Delta and the
# other Greek commands are already handled by the Greek alternative and are
# not restated here.
SYMBOL = re.compile(
    rf"\\(?:dot|bar|hat|tilde|vec)\{{(?P<dec>[a-zA-Z])\}}(?P<decsub>_\{{?[a-zA-Z0-9]+\}}?)?"
    rf"|\\(?:{GREEK})\b"
    rf"|(?<![A-Za-z])(?P<plain>[a-zA-Z])(?:_\{{?(?P<sub>[a-zA-Z0-9]+)\}}?)?(?![A-Za-z])"
    rf"|[α-ωΑ-Ω]")
PAREN_UNIT = r"\([^)]*(?:\d|/|\bs\b|\bK\b|\bmol\b)[^)]*\)"


def symbol_defined(sym, base, text):
    s = re.escape(sym)
    return (
        re.search(rf"(?<![A-Za-z\\]){s}\s+is\s+(the|a)\b", text)
        or re.search(rf"where\s+{s}(?![A-Za-z])", text)
        or re.search(rf"(?<![A-Za-z\\]){s}\s+denotes\b", text)
        or re.search(rf"(?<![A-Za-z\\]){s}\s*{PAREN_UNIT}", text)
        or (base != sym and re.search(rf"\b{re.escape(base)}\b[^.]*\b{s}\s+is\b", text))
    )


def check_symbols(text):
    flags, seen = [], set()
    for m in DISPLAY.finditer(text):
        for sm in SYMBOL.finditer(m.group(1)):
            sym = sm.group(0)
            if sym in seen or sym in ("e", "x"):
                continue
            seen.add(sym)
            base = sm.group("dec") or sm.group("plain") or sym
            if not symbol_defined(sym, base, text):
                flags.append((line_of(text, m.group(0)), "symbols", f"symbol {sym} has no definition form in the text"))
    return flags


MOVES = [
    ("setting", [r"\b(streams|systems|processes|devices|materials)\b.*\b(are used|is used|remove|transfer|convert)", r"\bin (industry|practice|nature)\b"]),
    ("gap", [r"\bnot known\b", r"\bunknown\b", r"\bno (measurement|data|study)\b", r"\bremains (unclear|unmeasured)\b", r"\blacks?\b"]),
    ("aim", [r"\baim", r"\bpurpose\b", r"\bobjective\b", r"\bsought to\b", r"\bwe (ask|examine|test)\b"]),
    ("method", [r"\bmeasured\b", r"\bsimulated\b", r"\bcomputed\b", r"\bwe (used|fitted|recorded|performed)\b", r"\bcolumn\b.*\b(at|from)\b.*\d"]),
    ("result", [r"\d"]),
    ("interpretation", [r"\bconsistent with\b", r"\bindicates?\b", r"\bsuggests?\b", r"\battributed to\b"]),
    ("implication", [r"\brequire", r"\bdesign", r"\bfor .* operation\b", r"\bpractice\b"]),
]
ORDER = [name for name, _ in MOVES]


def classify(sentence):
    for name, pats in MOVES:
        if name == "result":
            continue
        if any(re.search(p, sentence, re.I) for p in pats):
            return name
    if QUANT.search(sentence):
        return "result"
    return "unclassified"


def check_moves(text):
    abstract = section(text, ["abstract"])
    if abstract is None:
        return [(0, "moves-not-applicable", "abstract heading not found; check not run")]
    flags, peak, seq = [], -1, []
    for s in sentences(abstract):
        mv = classify(s)
        seq.append(mv)
        if mv == "unclassified":
            continue
        idx = ORDER.index(mv)
        if idx < peak:
            flags.append((line_of(abstract, s), "moves", f"move {mv} stands after a later move; sequence: {' > '.join(seq)}"))
        peak = max(peak, idx)
    return flags


# Front-matter check (structure.md S7 and S7A). Evidence markers, earliest match wins:
# a figure or table reference; a heading naming an exhibit, a sample, or a worked
# example, or the phrase "worked example" in the text; or a data value (a number with
# a unit or a percentage) in a sentence that also carries a results word. The
# heuristic is conservative in the sense stated in the module docstring: unmarked
# evidence is missed (front matter overstated) and an introductory number beside a
# results word is taken as evidence (front matter understated); both limits are
# printed there because a flag from this check is a candidate for adjudication, not
# a measurement of where evidence truly begins.
#
# A match on a contents-list entry is not the evidence element itself: a contents
# list names the sections ahead, so an entry naming a worked example (or any other
# exhibit or sample) stands wherever the list stands, however far the element
# itself is from the start. Contents-entry matches are therefore ignored, by the
# general test in _contents_entry_spans below; a real heading of that name and a
# mention of the phrase in body prose still count, as before.
EVIDENCE = [
    re.compile(r"\b(?:Fig|Figure|Table)\.?\s*\d+", re.I),
    re.compile(r"^#{1,4}\s.*\b(exhibit|sample|worked example)\b", re.I | re.M),
    re.compile(r"\bworked example\b", re.I),
]
RESULT_WORD = re.compile(r"\b(measured|observed|found|result|results|gave|yield|yields|yielded|recorded|obtained)\b", re.I)
# Same unit set and longest-first ordering as UNIT above, so a value in a
# compound unit is one data value, matched as that unit.
DATA_VALUE = re.compile(r"\d+(?:\.\d+)?\s*(?:%|°C|kmol/h|kg/h|t/d|t/y|kmol|kPa|MPa|Pa|bar|kW|MW|mol|kg|min|K|J|W|mm|cm|m|h|s)\b")

_HEADING_LINE = re.compile(r"^\s{0,3}#{1,6}\s+\S")
_CONTENTS_HEADING = re.compile(r"^\s{0,3}(?:#{1,6}\s*)?(?:contents|table of contents)\s*:?\s*$", re.I)
_LIST_ITEM = re.compile(r"^\s*(?:[-*+•]|\d{1,3}[.)])\s+\S")
_EVIDENCE_TERM = re.compile(r"\b(?:exhibit|sample|worked example)\b", re.I)


def _entry_title(raw):
    # The title a list or link entry carries: markup, list markers and link
    # syntax removed, link text kept.
    s = re.sub(r"<[^>]+>", "", raw).strip()
    s = re.sub(r"^(?:[-*+•]|\d{1,3}[.)])\s+", "", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    return s.strip().strip("*_").strip()


def _title_like(s):
    # A section title, not a sentence: few words and no sentence punctuation
    # inside it (a single trailing stop is allowed).
    body = s.rstrip(".")
    return bool(body) and len(body.split()) <= 12 and not re.search(r"[.!?]", body)


def _contents_entry_spans(text):
    # Character spans of the lines that are contents-list entries naming a
    # section, as opposed to body text. A line counts when either it stands in
    # a contents block (after a "Contents" or "Table of contents" heading,
    # before the block ends at a body heading or at prose) and is title-like,
    # or it is a list item or a link entry whose whole content is a title
    # naming an evidence element that a later heading carries. Heading lines
    # themselves are never entries: a heading is the element, not a listing
    # of it.
    heading_titles = []
    for ln in text.split("\n"):
        if _HEADING_LINE.match(ln):
            heading_titles.append(re.sub(r"^\s{0,3}#{1,6}\s+", "", ln.strip()).lower())
    spans, in_contents, offset = [], False, 0
    for line in text.splitlines(keepends=True):
        start, offset = offset, offset + len(line)
        raw = line.rstrip("\r\n")
        if _CONTENTS_HEADING.match(raw.strip()):
            in_contents = True
            continue
        if _HEADING_LINE.match(raw):
            in_contents = False
            continue
        title = _entry_title(raw)
        if in_contents:
            if not raw.strip():
                continue
            if _title_like(title):
                spans.append((start, offset))
                continue
            in_contents = False
        is_link_entry = "](#" in raw or 'href="#' in raw.lower()
        if (_LIST_ITEM.match(raw) or is_link_entry) and _title_like(title) \
                and _EVIDENCE_TERM.search(title) \
                and any(title.lower() in t or t in title.lower() for t in heading_titles):
            spans.append((start, offset))
    return spans


def first_evidence(text):
    ignored = _contents_entry_spans(text)

    def listed(pos):
        return any(a <= pos < b for a, b in ignored)

    starts = [m.start() for pat in EVIDENCE for m in pat.finditer(text) if not listed(m.start())]
    for s in sentences(text):
        if DATA_VALUE.search(s) and RESULT_WORD.search(s):
            idx = text.find(s[:40])
            if idx >= 0 and not listed(idx):
                starts.append(idx)
    return min(starts) if starts else None


# Absolute front-matter band for descriptive pages (structure.md S7A): 400 words
# before the first evidence element. The band is chosen against S7 as follows. S7
# sizes an opening only in proportion (5-15 % of the body) and by form (one
# paragraph up to about 1,500 body words, a headed introduction above that, its
# single-paragraph ceiling here 225 words). A proportion alone lets the words
# before evidence grow without limit as a descriptive page lengthens, although
# the S7A opening has a fixed job — function, operation, and the limits at their
# claims — before its evidence step. 400 words is above every S7 size for a body
# up to about 2,700 words (15 % of 2,700 is 405), so for shorter descriptive
# pages the percentage term binds first and the absolute term changes nothing;
# above that size the absolute term is the binding one. The two terms therefore
# do not compete: the percentage governs proportion, the absolute term governs
# the reader's wait for evidence on a descriptive page. An excess is a flag
# requiring a recorded triage justification (for example, that the page is not
# descriptive, or that its operation cannot be stated more briefly before its
# first exhibit); it is not an automatic defect.
FRONTMATTER_ABSOLUTE_WORDS = 400


def check_frontmatter(text, body_words=None):
    ev = first_evidence(text)
    if ev is None:
        return [(0, "frontmatter-not-applicable", "no evidence element found by the stated heuristic; check not run")]
    front = text[:ev]
    # --body-words <N>: the 15 % ratio is computed against the supplied full
    # body count, for a snippet (for example a page landing) checked on its
    # own; without the flag the text's own word count is the body.
    total_words = body_words if body_words is not None else len(text.split())
    front_words = len(front.split())
    flags = []
    # S7: the opening stays near 5-15 % of the body. The percentage test is applied
    # only above 30 front-matter words, below which the bands prescribe a single
    # sentence and a percentage of a short text carries no information.
    if front_words > 30 and front_words > 0.15 * total_words:
        flags.append((line_of(text, text[ev:ev + 40]), "frontmatter",
                      f"{front_words} words stand before the first evidence element, over the 15 % ceiling of structure.md S7 for a {total_words}-word text"))
    # Absolute term (see FRONTMATTER_ABSOLUTE_WORDS above): independent of the
    # percentage term, and reported under its own kind so triage can record the
    # justification the band requires without disturbing the percentage flag.
    if front_words > FRONTMATTER_ABSOLUTE_WORDS:
        flags.append((line_of(text, text[ev:ev + 40]), "frontmatter-absolute",
                      f"{front_words} words stand before the first evidence element, over the {FRONTMATTER_ABSOLUTE_WORDS}-word absolute band for a descriptive page (structure.md S7A); a recorded triage justification is required, and the excess is not by itself a defect"))
    paras = [p for p in re.split(r"\n\s*\n", front) if p.split()]
    if paras:
        longest = max(paras, key=lambda p: len(p.split()))
        n = len(longest.split())
        # S7: a single opening paragraph serves a body up to about 1,500 words, at
        # the same 5-15 % band; 15 % of 1,500 is 225 words, above which the bands
        # prescribe a headed introduction rather than one paragraph.
        if n > 225:
            flags.append((line_of(text, longest), "frontmatter",
                          f"longest front-matter paragraph is {n} words, over the 225-word single-paragraph ceiling derived from structure.md S7"))
    return flags


# Exclusivity audit. A uniqueness claim is flagged only where a uniqueness word
# stands at or beside a member of a named set: the set vocabulary below (the
# generic set nouns role/member/class/set/stage/gate/category/type/group, and
# the member nouns this package's own apparatus uses — reader, critic,
# verifier, coordinator, writer, reviewer, editor, author, agent) must be the
# noun the uniqueness word governs, or the noun standing immediately before
# "alone". "The one that/who" is also flagged: its set member is carried by the
# relative clause rather than named, so it is verified against the inventory
# like the named forms. One flag stands per sentence, however many patterns it
# matches.
#
# Scoping against legitimate rule text (the named tension for this check): the
# patterns require a set member at the uniqueness word, so the ordinary scoping
# uses of "only" do not match — "the only exception is" (exception is not set
# vocabulary), "applies only to" and "only where" ("only" governs a preposition
# or an adverb, not a set member). No exception list is kept: a use is clean
# because no set member stands at the uniqueness word, not because its wording
# was exempted. The cost of this scoping is stated plainly: a uniqueness claim
# whose set member is named only by a proper name or a pronoun outside these
# patterns (for example, a named person followed by "alone" with no set noun
# adjacent) is not seen, and a flag remains a candidate for verification
# against the set inventory, never a finding that the claim is false.
SET_MEMBER = (r"(?:roles?|members?|class(?:es)?|sets?|stages?|gates?|categories|types?|groups?|"
              r"readers?|critics?|verifiers?|coordinators?|writers?|reviewers?|editors?|authors?|agents?)")
EXCLUSIVITY_PATTERNS = [
    re.compile(rf"\bthe one {SET_MEMBER}\b", re.I),
    re.compile(r"\bthe one (?:that|who)\b", re.I),
    re.compile(rf"\bno other {SET_MEMBER}\b", re.I),
    re.compile(rf"\bthe only {SET_MEMBER}\b", re.I),
    re.compile(rf"\bonly (?:the )?{SET_MEMBER}\b", re.I),
    re.compile(rf"\b{SET_MEMBER} alone\b", re.I),
]


def check_exclusivity(text):
    flags = []
    for s in sentences(text):
        if any(p.search(s) for p in EXCLUSIVITY_PATTERNS):
            flags.append((line_of(text, s), "exclusivity",
                          f"uniqueness word applied to a member of a named set; verify the claim against the full set inventory or delete the uniqueness word: {s.strip()[:110]}"))
    return flags


CHECKS = {"baseline": check_baseline, "strength": check_strength, "symbols": check_symbols, "moves": check_moves, "frontmatter": check_frontmatter, "exclusivity": check_exclusivity}

FIXTURES = [
    ("baseline", "The surrogate reduced the error by 40 %.", 1),
    ("baseline", "The surrogate reduced the mean absolute error by 40 % against the linear baseline (2.1 K against 3.5 K, 120 test cases).", 0),
    ("baseline", "The model reduced the error by 40 % (Fig. 1).", 1),
    ("baseline", "The result was a 40 % underprediction.", 1),
    ("baseline", "The new model reduced the error by 1.4 K.", 1),
    ("baseline", "The packing doubled the resistance.", 1),
    ("baseline", "The packing doubled the resistance, from 41 s/m to 83 s/m.", 0),
    ("moves", "## Abstract\n\nPacked absorbers remove solvent from gas streams and are used across industry. The rate is not known above 0.4 mol/mol. Film resistance was measured in a column at loadings from 0.10 to 0.55 mol/mol. The resistance doubled (83 s/m).", 0),
    ("moves", "## Abstract\n\nFilm resistance was measured in a column at loadings from 0.10 to 0.55 mol/mol. Packed absorbers remove solvent from gas streams and are used across industry.", 1),
    ("symbols", "The balance is $$c_out = c_in$$ in the text.", 2),
    ("symbols", "The outlet concentration is $$c_out = c_in$$ where c_out is the outlet concentration and c_in is the inlet concentration.", 0),
    ("symbols", r"The residence time is $$\tau = V/q$$ where \tau is the residence time, V is the volume and q is the flow rate.", 0),
    ("symbols", r"The residence time is $$\tau = V/q$$ in the text.", 3),
    ("symbols", "The constant is $$T_1 = T_2$$ where T_1 is the inlet temperature and T_2 is the outlet temperature.", 0),
    ("symbols", "The rate is $$r = k$$ with the rate constant k (1/s) at the reactor temperature.", 1),
    ("strength", "## Abstract\n\nThe model reduced the error by 40 %.\n\n## Discussion\n\nThe error fell as shown in Fig. 1 and Eq. 4.\n\n### Limitations\n\nThe model holds below 400 K.", 1),
    ("frontmatter", "word " * 260 + "Fig. 1 shows it.", 2),
    ("frontmatter", "A short opening states the aim of this report in plain words.\n\nFig. 1 shows the column. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "An opening with no markers at all in its sentences.", 1),
    ("frontmatter", "# Report\n\nA short opening states the aim in ten plain words here.\n\n## Worked example\n\nBody follows.", 0),
    ("frontmatter", ("word " * 150 + "\n\n") * 3 + "Fig. 1 shows it. " + "body " * 3000, 1),
    ("frontmatter", ("word " * 195 + "\n\n") * 2 + "Fig. 1 shows it. " + "body " * 3000, 0),
    ("frontmatter", "## Contents\n\n- Introduction\n- A worked example\n\n## Introduction\n\n" + ("word " * 150 + "\n\n") * 3 + "## A worked example\n\n" + "body " * 3000, 1),
    ("frontmatter", "## Contents\n\n- Introduction\n- A worked example\n\n## Introduction\n\nA short opening states the aim in plain words.\n\n## A worked example\n\n" + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("exclusivity", "This is the one role that holds the whole record, and no other role does.", 1),
    ("exclusivity", "The coordinator alone carries the ledger for the run.", 1),
    ("exclusivity", "The only stage that can close the run is the triage stage.", 1),
    ("exclusivity", "The only exception is stated in the rule, which applies only to the front matter and holds only where the trigger is met.", 0),
    ("exclusivity", "Two roles share the record, and each role checks the work of the other role.", 0),
    ("exclusivity", "The gate applies only to a draft that has passed the earlier stages.", 0),
    # ChemE units in UNIT (via BY_CHANGE): a change stated in one of these
    # units, with no second quantity, is a baseline flag; before the units
    # were added the change pattern did not match and no flag stood.
    ("baseline", "The duty increased by 5 kW.", 1),
    ("baseline", "The temperature increased by 300 °C.", 1),
    ("baseline", "The feed increased by 5 kmol/h.", 1),
    ("baseline", "The feed increased by 50 kg/h.", 1),
    # Decorated symbols: extracted whole and searched in decorated form.
    ("symbols", r"$$\dot{m} = 5$$ where \dot{m} is the mass flow rate.", 0),
    ("symbols", r"$$\dot{m} = 5$$ in the text.", 1),
    ("symbols", r"$$\bar{x} = 5$$ where \bar{x} is the mean value.", 0),
    ("symbols", r"$$\bar{x} = 5$$ in the text.", 1),
    ("symbols", r"$$\hat{k}_i = 5$$ where \hat{k}_i is the estimate.", 0),
    ("symbols", r"$$\tilde{x} = \vec{v}$$ where \tilde{x} is the scaled value and \vec{v} is the velocity.", 0),
    ("symbols", r"$$\vec{v} = 5$$ in the text.", 1),
    # ChemE units in DATA_VALUE (via first_evidence): a results sentence
    # carrying a value in one of these units is the first evidence element,
    # so no front matter stands before it and no flag stands.
    ("frontmatter", "The temperature was measured at 300 °C. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The power was measured at 5 kW. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The power was measured at 2 MW. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The amount was measured at 5 kmol. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The time was measured at 2 h. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The time was measured at 10 min. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The rate was measured at 100 t/d. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The rate was measured at 50 t/y. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The flow was measured at 50 kg/h. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
    ("frontmatter", "The flow was measured at 5 kmol/h. " + "Body text carries the account of the method and its limits in full. " * 30, 0),
]

# --body-words fixtures: (text, supplied body count, flags wanted from
# check_frontmatter with that count). The first text flags on its own word
# count (100 front-matter words in a 104-word text) and is clean against a
# 5,000-word body, where 100 words is 2 %; the second stays flagged against
# a 500-word body, where 100 words is 20 %.
BODY_WORDS_FIXTURES = [
    ("word " * 100 + "Fig. 1 shows it.", None, 1),
    ("word " * 100 + "Fig. 1 shows it.", 5000, 0),
    ("word " * 100 + "Fig. 1 shows it.", 500, 1),
]


def main(argv):
    if "--selftest" in argv:
        bad = 0
        for name, text, want in FIXTURES:
            got = len(CHECKS[name](text))
            ok = got == want
            bad += 0 if ok else 1
            print(f"{'PASS' if ok else 'FAIL'} {name}: got {got} flags, want {want}")
        for text, body_words, want in BODY_WORDS_FIXTURES:
            got = len(check_frontmatter(text, body_words))
            ok = got == want
            bad += 0 if ok else 1
            print(f"{'PASS' if ok else 'FAIL'} frontmatter-body-words ({body_words}): got {got} flags, want {want}")
        total_fixtures = len(FIXTURES) + len(BODY_WORDS_FIXTURES)
        print(f"selftest: {total_fixtures - bad}/{total_fixtures} fixtures pass")
        return 1 if bad else 0
    files, only, body_words = [], None, None
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--check" and i + 1 < len(argv):
            only = argv[i + 1]
            i += 2
        elif a.startswith("--check="):
            only = a.split("=", 1)[1]
            i += 1
        elif a == "--body-words" and i + 1 < len(argv):
            try:
                body_words = int(argv[i + 1])
            except ValueError:
                print(__doc__)
                return 2
            i += 2
        elif a.startswith("--body-words="):
            try:
                body_words = int(a.split("=", 1)[1])
            except ValueError:
                print(__doc__)
                return 2
            i += 1
        elif a.startswith("--"):
            i += 1
        else:
            files.append(a)
            i += 1
    if len(files) != 1 or (body_words is not None and body_words <= 0):
        print(__doc__)
        return 2
    text = pathlib.Path(files[0]).read_text()
    total = 0
    for name, fn in CHECKS.items():
        if only and name != only:
            continue
        flags = fn(text, body_words) if name == "frontmatter" else fn(text)
        for line, kind, msg in flags:
            total += 1
            print(f"{files[0]}:{line}: {kind}: {msg}")
    print(f"{total} flags")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
