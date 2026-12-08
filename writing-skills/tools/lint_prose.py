"""Mechanical scan of a prose draft for the writing-skills revision pass (references/ai-check.md, item 8).

Usage: python lint_prose.py <file.md|file.txt> [--strict] [--genre <document_type>]
       python lint_prose.py --selftest

Genre: --genre takes a document_type value (stem_paper, technical_report, essay, tutorial,
       business_memo, explainer_guide). Only explainer_guide changes any flag, and only to the
       extent of its three bounded relaxations (see GENRE section in lint() below): rule 11
       opening variation is not flagged for one procedure's step sentences; rule 23's imperative
       at task steps and rule 8's sparing "we" where the author operates the procedure raise no
       flag in this checker at any genre (it has no imperative or "we" check), so those two
       relaxations need no suppression here. Rules 1, 2, 3, 25, and 38 are never relaxed.
Prints one line per flag: line number, check, and the matched text. Flags are candidates, not defects:
the density rule in ai-check.md decides. Exit 0, or exit 1 with --strict when any flag is printed.
--selftest exits 1 on a failed fixture. Code blocks, inline code, and $...$ math are skipped.

Checks:
  opening     two consecutive sentences open with the same word, or "The" opens more than a third of a
              paragraph's sentences (core rule 11)
  frame       "thus", "therefore", "hence", "accordingly" in the last sentence of a paragraph (core rule 14)
  parallelism a stock negative parallelism (ai-check.md: "not just X, but Y"; "not X, it is Y")
  participle  a trailing participle clause of vague analysis (ai-check.md: "highlighting",
              "underscoring", "ensuring", "reflecting", "fostering", "emphasizing")
  termlist    a "**Term:** description" item (ai-check.md: the labelled list as the default form)
  word        a word from the overused set in ai-check.md
  phrase      "in conclusion" (lexicon.md L1; measured in the Phase 6 lexical pass: 0.387 per 1,000 words
              in 36 no-skill drafts, 4 occurrences, against 0.002 per 1,000 in 431,116 words of
              Nature and Science text, 1 occurrence, and none in 22 instructional items)
  emdash      more than two em dashes in one paragraph
  range       a hyphen between two numbers, where an en dash is meant (core rule 33)
  minus       a hyphen before a number after a space, where a minus sign is meant (core rule 33)
  unitspace   an ordinary space between a number and a unit symbol, where a thin space is meant (core rule 33)
  cells       a markdown table cell over 40 words (local-editorial-loop step 1A: a table cell carries
              at most 40 words). Separator rows (every cell a run of dashes with optional colons)
              are not content cells and are skipped; the row immediately before a separator row is
              the header row and is also skipped. Every other table row is a content row and each of
              its cells is checked.
  house       "carry" in any form outside transport; "Scope", "Basis", or "Extent" opening a sentence
  cadence     document-level cadence (item 1 of the Gemini-round amendments): the top repeated content
              lemmas per 1,000 words, the sentence-length distribution, and em-dash parentheticals per
              paragraph are reported (see document_report). A flag is raised, as a triage finding and
              not a defect, where a top lemma (at least 4 occurrences, among the five most frequent
              content lemmas) is used in at least 2 distinct senses, where a top lemma appears in a
              majority of the heading-delimited sections, or where the em-dash parenthetical
              construction appears in a majority of sections. Sense diversity is approximated by the
              number of distinct following words (collocation contexts) after the lemma: distinct
              following words are a heuristic proxy for distinct senses only — the same sense can take
              several following words and different senses can share one, so the flag is a prompt for
              the standpoint/cadence sampling check, never a verdict.
              The sense-diversity flag is not limited to the top five lemmas: a second tier evaluates
              every content lemma family outside the top five. A family groups the crude lemmas of
              lemma() that differ only by a final "e" (so "settle", "settles" and "settled" count as
              one family, as do "state" and "stated"). A family is flagged, in the same triage form,
              where it meets all of: at least 6 occurrences; at least 4 distinct following-word
              contexts; a distinct-context ratio (distinct following words divided by occurrences)
              of at least 0.5; and at least 2 distinct surface forms in the family. The surface-form
              requirement excludes a technical term repeated in one invariant form, the ordinary case
              of single-sense terminology repetition. Stated limit: the heuristic cannot distinguish
              a single-sense lemma that also varies in surface form across many constructions (a
              technical verb in several tenses, or a noun in singular and plural across varied
              sentences); such a lemma will also be flagged, and only the sampling check can clear it.
  register    per-section register profile (item 11): passive-voice and nominalisation density per
              100 words for each heading-delimited section of at least 20 words (see document_report).
              A section is flagged, as a finding for the standpoint/register sampling check and not a
              defect, where its density exceeds 1.5 times the document median section density.
              Heuristics and their limits: a passive is counted where a be-verb (is, are, was, were,
              be, been, being) is followed within two tokens (an intervening adverb or "not" allowed)
              by a past participle (a token ending in "ed" or "en", or a small irregular list); this
              misses passives with a longer gap and can misread adjectival participles ("is closed"
              for a state). A nominalisation is counted where a token of at least five letters ends in
              tion, sion, ment, ness, ity, ance, or ence; this catches some non-nominal words and
              misses nominalisations outside the suffix list. Both counts are sampling signals only.
  nested_parenthetical
              a sentence in which one parenthetical is nested inside another: parentheses inside
              parentheses, an em-dash pair inside parentheses, or parentheses inside an em-dash
              pair. Warning level only: a triage finding, never a defect on its own. The check is
              mechanical: it reads the punctuation marks in one sentence and cannot judge whether
              a nesting is in fact clear to the reader.
  deferral_pointer
              a count, per paragraph, of deferral pointers: phrases that send the reader elsewhere
              instead of stating the datum (core rule 38, pointer economy), such as "is stated in
              full in", "is stated in the", "stands in Section ...", "see Section ...",
              "as Section ... explains", and "named at Stage ...". A paragraph with 2 or more
              pointers is flagged. Warning level only: the flag carries the per-paragraph count as
              triage data, and a single pointer in a paragraph is not flagged. Ordinary citations
              and cross-references by name that state no deferral phrase are not matched. The
              pattern list is finite, so pointers in other wordings are missed.
  paragraph_density
              a paragraph that is long against the document's own paragraph lengths, or that
              enumerates many distinct items in one list, flagged as a split-or-justify
              candidate. Warning level only: a triage finding, not a defect, in the same form
              as the cadence flags. The length branch is document-relative, on the
              median-relative pattern of the register check: where the document has at least
              4 paragraphs, the ceiling is 2.0 times the median paragraph length in words,
              and a paragraph over that ceiling is flagged; with fewer than 4 paragraphs
              there is no distribution to judge against and the length branch does not run.
              The enumeration branch runs on any paragraph: items are counted as the
              distinct segments of the longest comma- or semicolon-separated run in one
              sentence, and a run of more than 7 distinct items is flagged. Heuristics and
              their limits: commas also separate clauses, so the segment count is a proxy
              for an item list and can overcount a clause-heavy sentence; a list spread over
              several sentences is counted per sentence and can be missed. One flag is
              raised per paragraph, naming both branches where both fire.
"""
import math
import re
import statistics
import sys
from collections import Counter

OVERUSED = ["additionally", "align with", "bolstered", "crucial", "delve", "emphasizing", "enduring", "enhance",
            "fostering", "garner", "highlight", "interplay", "intricate", "landscape", "tapestry", "meticulous",
            "pivotal", "robust", "showcase", "testament", "underscore", "valuable", "vibrant", "utilized"]
PHRASES = ["in conclusion"]
UNITS = r"(?:m|cm|mm|km|s|ms|h|min|K|°C|Pa|kPa|MPa|bar|mol|kmol|kg|g|L|mL|J|kJ|MJ|W|kW|MW|N|V|A|Hz|%)"
FRAME = re.compile(r"\b(thus|therefore|hence|accordingly)\b", re.I)


def strip(text):
    text = re.sub(r"```.*?```", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    text = re.sub(r"\$\$.*?\$\$", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    text = re.sub(r"`[^`\n]*`", " ", text)
    return re.sub(r"\$[^$\n]+\$", " X ", text)


def paragraphs(text):
    """Yield (first line number, paragraph text); headings, tables, and list markers are excluded."""
    start, buf = None, []
    for no, line in enumerate(text.split("\n"), 1):
        s = line.strip()
        if not s or s.startswith(("#", "|", "---")):
            if buf:
                yield start, " ".join(buf)
            start, buf = None, []
            continue
        s = re.sub(r"^([-*+]|\d+\.)\s+", "", s)
        if start is None:
            start = no
        buf.append(s)
    if buf:
        yield start, " ".join(buf)


ABBREV = re.compile(r"\b(Eq|Eqs|Fig|Figs|Dr|Mr|Mrs|Ms|Prof|St|vs|ca|No|Vol|vol|pp|ed|al)\.(?=\s)")


def sentences(par):
    par = par.replace("e.g.", "e\x01g\x01").replace("i.e.", "i\x01e\x01")
    par = ABBREV.sub(lambda m: m.group(1) + "\x00", par)
    return [s.replace("\x00", ".").replace("\x01", ".")
            for s in re.split(r"(?<=[.!?])\s+(?=[A-Z\"“(])", par) if s.strip()]


def first_word(sentence):
    m = re.match(r"[\"“(]*([A-Za-z][\w'-]*)", sentence)
    return m.group(1) if m else ""


STOPWORDS = set("""the a an and or but if then else of at by for with about into through during before after
above below to from up down in out on off over under again further once here there when where why how all any
both each few more most other some such no nor not only own same so than too very can will just should now
is are was were be been being have has had do does did this that these those it its he she they we you i as
""".split())


def lemma(word):
    """Crude suffix-stripping lemma: a grouping device for repetition counts, not a dictionary lemma."""
    w = word.lower().strip("'-")
    if len(w) > 4 and w.endswith("ies"):
        w = w[:-3] + "y"
    elif len(w) > 5 and w.endswith("ing"):
        w = w[:-3]
    elif len(w) > 4 and w.endswith("ed"):
        w = w[:-2]
    elif len(w) > 3 and w.endswith("es"):
        w = w[:-2]
    elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        w = w[:-1]
    return w


def tokens(text):
    return re.findall(r"[A-Za-z][A-Za-z'-]*", text.lower())


def sections(text):
    """Yield (first line number, heading title, body text); sections are split on '#' heading lines.

    Text before the first heading forms a "(preamble)" section when it holds any words.
    """
    out, no, title, buf = [], 1, "(preamble)", []
    for i, line in enumerate(text.split("\n"), 1):
        if line.strip().startswith("#"):
            out.append((no, title, " ".join(buf)))
            no, title, buf = i, line.strip().lstrip("# ").strip() or "(untitled)", []
        else:
            buf.append(line)
    out.append((no, title, " ".join(buf)))
    return [(n, t, b) for n, t, b in out if tokens(b)]


def top_lemmas(text, limit=5):
    """Return (total words, [(lemma, count, per-1,000-words, distinct following words), ...])."""
    toks = tokens(text)
    counts, following = Counter(), {}
    for i, tok in enumerate(toks):
        lem = lemma(tok)
        if tok in STOPWORDS or lem in STOPWORDS or len(lem) < 3:
            continue
        counts[lem] += 1
        if i + 1 < len(toks):
            following.setdefault(lem, set()).add(toks[i + 1])
    rows = [(lem, n, (n * 1000.0 / len(toks) if toks else 0.0), len(following.get(lem, ())))
            for lem, n in counts.most_common(limit)]
    return len(toks), rows


CADENCE_FAMILY_MIN_COUNT = 6
CADENCE_FAMILY_MIN_CONTEXTS = 4
CADENCE_FAMILY_MIN_RATIO = 0.5
CADENCE_FAMILY_MIN_FORMS = 2


def lemma_family(word):
    """Family key for the cadence sense-diversity tier: lemma() plus a final-"e" merge.

    lemma() strips "ed" outright, so "settled" groups as "settl" while "settle" stays "settle";
    dropping a trailing "e" from the lemma merges those (and pairs such as "state"/"stated").
    A grouping device for repetition counts, not a dictionary lemma.
    """
    lem = lemma(word)
    return lem[:-1] if len(lem) > 3 and lem.endswith("e") else lem


def lemma_families(text):
    """Return (total words, [(family, count, per-1,000-words, distinct following words, surface forms), ...]).

    Every content lemma family is returned, most frequent first; unlike top_lemmas there is no limit.
    """
    toks = tokens(text)
    counts, following, forms = Counter(), {}, {}
    for i, tok in enumerate(toks):
        fam = lemma_family(tok)
        if tok in STOPWORDS or fam in STOPWORDS or len(fam) < 3:
            continue
        counts[fam] += 1
        forms.setdefault(fam, set()).add(tok)
        if i + 1 < len(toks):
            following.setdefault(fam, set()).add(toks[i + 1])
    rows = [(fam, n, (n * 1000.0 / len(toks) if toks else 0.0), len(following.get(fam, ())),
             len(forms.get(fam, ()))) for fam, n in counts.most_common()]
    return len(toks), rows


def sentence_lengths(text):
    return [len(tokens(s)) for _, par in paragraphs(text) for s in sentences(par)]


def emdash_parentheticals(text):
    return len(re.findall(r"—[^—\n]+—", text))


BE_VERBS = {"is", "are", "was", "were", "be", "been", "being"}
IRREGULAR_PARTICIPLES = {"given", "shown", "made", "taken", "known", "seen", "done", "built", "held",
                         "set", "put", "written", "chosen", "drawn", "found", "left", "kept", "sent",
                         "brought", "taught", "read", "paid", "told", "sold", "grown", "broken"}
NOMINAL_SUFFIXES = ("tion", "sion", "ment", "ness", "ity", "ance", "ence")


def register_counts(body):
    """Return (word count, passive count, nominalisation count) for one section body."""
    toks = tokens(body)
    passive = 0
    for i, tok in enumerate(toks):
        if tok not in BE_VERBS:
            continue
        for j in (i + 1, i + 2):
            if j >= len(toks):
                break
            nxt = toks[j]
            if nxt.endswith("ly") or nxt == "not":
                continue
            if nxt.endswith(("ed", "en")) or nxt in IRREGULAR_PARTICIPLES:
                passive += 1
            break
    nominal = sum(1 for t in toks if len(t) >= 5 and t.endswith(NOMINAL_SUFFIXES))
    return len(toks), passive, nominal


def register_profiles(text):
    """Return [(line number, title, words, density of passive+nominalisation per 100 words), ...]."""
    out = []
    for no, title, body in sections(text):
        words, passive, nominal = register_counts(body)
        if words:
            out.append((no, title, words, (passive + nominal) * 100.0 / words))
    return out


def nested_parenthetical_kind(sentence):
    """Return a short description of the nesting in one sentence, or None when there is none.

    Three forms count: an opening parenthesis while already inside parentheses, at least two
    em dashes (an em-dash pair) while inside parentheses, and an opening parenthesis inside an
    em-dash pair. Mechanical only: the marks are read, the sense is not.
    """
    depth = 0
    dashes_inside_parens = 0
    for ch in sentence:
        if ch == "(":
            if depth > 0:
                return "parentheses inside parentheses"
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
            dashes_inside_parens = 0
        elif ch == "—" and depth > 0:
            dashes_inside_parens += 1
            if dashes_inside_parens >= 2:
                return "an em-dash pair inside parentheses"
    for m in re.finditer(r"—[^—]+—", sentence):
        if "(" in m.group(0) and ")" in m.group(0):
            return "parentheses inside an em-dash pair"
    return None


DEFERRAL_PATTERNS = [
    r"is stated in full in\b",
    r"is stated in the\b",
    r"is stated in\b",
    r"stands in (?:the )?(?:section|stage|chapter|appendix|table|figure|§)",
    r"see (?:the )?(?:section|stage|chapter|appendix|table|figure|§)",
    r"see (?:above|below)\b",
    r"as (?:the )?(?:section|stage|chapter|appendix|§)[^.!?]{0,60}?\bexplains\b",
    r"named at (?:stage|section|chapter|step)\b",
    r"is (?:given|listed|described|set out|presented|shown) in (?:the )?"
    r"(?:section|stage|chapter|appendix|table|figure|§)",
    r"as (?:noted|stated|described|explained) (?:above|below|earlier|later)\b",
    r"(?:section|stage|chapter) (?:above|below)\b",
]
DEFERRAL_RES = [re.compile(p, re.I) for p in DEFERRAL_PATTERNS]
DEFERRAL_FLAG_THRESHOLD = 2


def deferral_pointer_count(par):
    """Count the deferral pointers in one paragraph.

    Matches from the pattern list are merged where their spans overlap, so one phrase that
    matches two patterns (for example "is stated in full in", which also matches "is stated
    in") counts as one pointer.
    """
    spans = []
    for rx in DEFERRAL_RES:
        spans.extend((m.start(), m.end()) for m in rx.finditer(par))
    spans.sort(key=lambda s: (s[0], -(s[1] - s[0])))
    kept = []
    for start, end in spans:
        if kept and start < kept[-1][1]:
            continue
        kept.append((start, end))
    return len(kept)


PARAGRAPH_DENSITY_MIN_PARAGRAPHS = 4
PARAGRAPH_DENSITY_MEDIAN_FACTOR = 2.0
ENUMERATION_ITEM_LIMIT = 7


def enumeration_max_items(par):
    """Largest number of distinct items in one comma/semicolon-separated run in a sentence.

    Segments are normalised (lower case, a leading "and"/"or" removed, whitespace collapsed)
    and duplicates within the run count once. A run needs at least 3 segments to count as a
    list at all; shorter runs return 0.
    """
    best = 0
    for s in sentences(par):
        segments = re.split(r"[,;]", s)
        if len(segments) < 3:
            continue
        keys = set()
        for seg in segments:
            key = re.sub(r"\s+", " ", seg.strip().lower())
            key = re.sub(r"^(and|or)\s+", "", key).strip(" .")
            if key:
                keys.add(key)
        best = max(best, len(keys))
    return best


def paragraph_density_reason(par, word_count, median):
    """Return the split-or-justify reason for one paragraph, or None when it is not flagged.

    `median` is the document's median paragraph length in words, or None where the document
    has too few paragraphs for the length branch. At most one reason string is returned,
    naming both branches where both fire, so a paragraph raises exactly one density flag.
    """
    reasons = []
    if median is not None and word_count > PARAGRAPH_DENSITY_MEDIAN_FACTOR * median:
        reasons.append(f"paragraph of {word_count} words exceeds the document-relative "
                       f"ceiling of {PARAGRAPH_DENSITY_MEDIAN_FACTOR * median:.0f} words "
                       f"({PARAGRAPH_DENSITY_MEDIAN_FACTOR}x the median paragraph length "
                       f"of {median:.0f} words)")
    items = enumeration_max_items(par)
    if items > ENUMERATION_ITEM_LIMIT:
        reasons.append(f"paragraph enumerates {items} distinct items in one list "
                       f"(limit {ENUMERATION_ITEM_LIMIT})")
    if not reasons:
        return None
    return ("triage finding, not a defect: " + "; ".join(reasons) +
            "; split it or justify its density")


def document_report(text):
    """Document-level report lines for the cadence and register checks (triage data, not verdicts)."""
    text = strip(text)
    total, rows = top_lemmas(text)
    lines = ["top content lemmas per 1,000 words: " +
             (", ".join(f"{lem} {n} ({per:.1f}/1,000, {fol} following-word contexts)"
                        for lem, n, per, fol in rows) if rows else "none")]
    lens = sentence_lengths(text)
    if lens:
        ordered = sorted(lens)
        p90 = ordered[max(0, math.ceil(0.9 * len(ordered)) - 1)]
        lines.append(f"sentence length in words: mean {statistics.mean(lens):.1f}, "
                     f"90th percentile {p90}, over {len(lens)} sentences")
    pars = list(paragraphs(text))
    pairs = emdash_parentheticals(text)
    lines.append(f"em-dash parentheticals: {pairs} over {len(pars)} paragraphs "
                 f"({pairs / len(pars):.2f} per paragraph)" if pars else
                 "em-dash parentheticals: 0 over 0 paragraphs")
    for no, title, words, density in register_profiles(text):
        lines.append(f"register profile, section '{title}' (line {no}): "
                     f"{density:.1f} passive+nominalisation per 100 words over {words} words")
    return lines


CELL_WORD_LIMIT = 40


def table_row_cells(line):
    """Split a markdown table row (a line starting with '|') into its raw cell strings."""
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return s.split("|")


def cell_words(cell):
    """Words in one table cell, with markup/bold markers stripped before counting."""
    cleaned = re.sub(r"[*_`]+", "", cell)
    cleaned = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", cleaned)
    return re.findall(r"[A-Za-z0-9][A-Za-z0-9'’-]*", cleaned)


def is_separator_row(cells):
    return bool(cells) and all(re.fullmatch(r":?-+:?", c.strip()) for c in cells)


IMPERATIVE_STARTERS = {
    "add", "adjust", "align", "allow", "attach", "check", "choose", "close", "collect",
    "compare", "connect", "cool", "cut", "disconnect", "drain", "fill", "fit", "flush",
    "heat", "hold", "insert", "install", "load", "measure", "mix", "mount", "note",
    "open", "place", "pour", "press", "prime", "purge", "read", "record", "remove",
    "repeat", "replace", "rinse", "rotate", "run", "seal", "select", "set", "shake",
    "start", "stir", "stop", "tighten", "turn", "wait", "wash", "weigh", "wipe",
}
GENRES = ("stem_paper", "technical_report", "essay", "tutorial", "business_memo", "explainer_guide")


def is_procedure_paragraph(sents):
    """True where at least half the paragraph's sentences open with an imperative
    starter verb: the paragraph reads as one procedure's step sentences."""
    if not sents:
        return False
    hits = sum(1 for s in sents if first_word(s).lower() in IMPERATIVE_STARTERS)
    return hits * 2 >= len(sents)


def lint(text, genre=None):
    flags = []
    pars = list(paragraphs(strip(text)))
    par_lengths = [len(tokens(par)) for _, par in pars]
    density_median = (statistics.median(par_lengths)
                      if len(pars) >= PARAGRAPH_DENSITY_MIN_PARAGRAPHS else None)
    for (no, par), par_words in zip(pars, par_lengths):
        sents = sentences(par)
        words = [first_word(s) for s in sents]
        # Genre (explainer_guide only): rule 11 opening variation is suspended for one
        # procedure's step sentences, whose repeated openings track the procedure's steps.
        # The imperative at those task steps is permitted under rule 23, and rule 8's
        # sparing "we" is relaxed where the author operates the procedure; this checker
        # raises no imperative or "we" flag at any genre, so those two relaxations are
        # honoured by the absence of a check, not by a suppression added here. No other
        # check is genre-gated, and rules 1, 2, 3, 25, and 38 are never relaxed.
        procedure_steps = genre == "explainer_guide" and is_procedure_paragraph(sents)
        if not procedure_steps:
            for a, b in zip(words, words[1:]):
                if a and a == b:
                    flags.append((no, "opening", f"two sentences open with '{a}'"))
            if len(sents) >= 3 and words.count("The") * 3 > len(sents):
                flags.append((no, "opening", f"'The' opens {words.count('The')} of {len(sents)} sentences"))
        if len(sents) >= 2 and FRAME.search(sents[-1]):
            flags.append((no, "frame", FRAME.search(sents[-1]).group(0) + " in the closing sentence"))
        if par.count("—") > 2:
            flags.append((no, "emdash", f"{par.count('—')} em dashes in one paragraph"))
        for s in sents:
            kind = nested_parenthetical_kind(s)
            if kind:
                flags.append((no, "nested_parenthetical",
                              f"triage finding, not a defect: {kind} in one sentence: "
                              f"'{s[:60]}'"))
        pointers = deferral_pointer_count(par)
        if pointers >= DEFERRAL_FLAG_THRESHOLD:
            flags.append((no, "deferral_pointer",
                          f"triage finding, not a defect: {pointers} deferral pointers in one "
                          f"paragraph (flag threshold {DEFERRAL_FLAG_THRESHOLD}); state the datum "
                          f"in place instead of pointing elsewhere"))
        density_reason = paragraph_density_reason(par, par_words, density_median)
        if density_reason:
            flags.append((no, "paragraph_density", density_reason))
    for no, line in enumerate(strip(text).split("\n"), 1):
        low = line.lower()
        for w in OVERUSED:
            for m in re.finditer(rf"\b{re.escape(w)}\w*", low):
                flags.append((no, "word", m.group(0)))
        for p in PHRASES:
            for m in re.finditer(rf"\b{re.escape(p)}\b", low):
                flags.append((no, "phrase", m.group(0)))
        for m in re.finditer(r"\bnot (just|only|merely)\b[^.!?]*?\bbut\b", low):
            flags.append((no, "parallelism", m.group(0)[:60]))
        for m in re.finditer(r"\bnot [^,.;:!?]+,\s*(it is|it's)\b", low):
            flags.append((no, "parallelism", m.group(0)[:60]))
        for m in re.finditer(r",\s+(highlighting|underscoring|ensuring|reflecting|fostering|emphasizing)\b", low):
            flags.append((no, "participle", m.group(1)))
        for m in re.finditer(r"^\s*(?:[-*+]|\d+\.)?\s*\*\*[^*\n]+:\*\*", line):
            flags.append((no, "termlist", m.group(0)[:60]))
        for m in re.finditer(r"(?<![\w.-])\d+(?:\.\d+)?-\d+(?:\.\d+)?(?![\w.-])", line):
            if re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", m.group(0)):
                continue  # a YYYY-MM date, not a numeric range
            flags.append((no, "range", m.group(0)))
        for m in re.finditer(r"(?:^|[\s(=])(-\d+(?:\.\d+)?)", line):
            flags.append((no, "minus", m.group(1)))
        for m in re.finditer(rf"\d [µμ]?{UNITS}(?![\w])", line):
            flags.append((no, "unitspace", m.group(0)))
        for m in re.finditer(r"\bcarr(?:y|ies|ied|ying)\b(?! out)", low):
            flags.append((no, "house", m.group(0)))
        for m in re.finditer(r"(?:^|[.!?]\s+)(Scope|Basis|Extent)\b", line):
            flags.append((no, "house", m.group(1) + " opens a sentence"))
    # Table-cell ceiling (local-editorial-loop step 1A): group contiguous table rows; separator rows
    # are skipped and the row immediately before a separator row is the header row, also skipped.
    table_lines = [(no, line) for no, line in enumerate(strip(text).split("\n"), 1)
                   if line.strip().startswith("|")]
    skip = set()
    for idx, (no, line) in enumerate(table_lines):
        if is_separator_row(table_row_cells(line)):
            skip.add(no)
            if idx > 0 and table_lines[idx - 1][0] == no - 1:
                skip.add(table_lines[idx - 1][0])  # header row
    for no, line in table_lines:
        if no in skip:
            continue
        for cell in table_row_cells(line):
            words = cell_words(cell)
            if len(words) > CELL_WORD_LIMIT:
                opening = " ".join(words[:8])
                flags.append((no, "cells",
                              f"table cell of {len(words)} words exceeds the "
                              f"{CELL_WORD_LIMIT}-word ceiling: '{opening}...'"))
    # Document-level checks: cadence (item 1) and register profile (item 11).
    clean = strip(text)
    secs = sections(clean)
    _, rows = top_lemmas(clean)
    for lem, n, per, fol in rows:
        if n >= 4 and fol >= 2:
            flags.append((1, "cadence",
                          f"triage finding, not a defect: top lemma '{lem}' occurs {n} times "
                          f"({per:.1f} per 1,000 words) with {fol} distinct following-word contexts "
                          f"(sense-diversity heuristic: distinct following words approximate distinct "
                          f"senses); sample its uses for the cadence check"))
        if len(secs) >= 2 and n >= 4:
            present = sum(1 for _, _, body in secs if lem in {lemma(t) for t in tokens(body)})
            if present * 2 > len(secs):
                flags.append((1, "cadence",
                              f"triage finding, not a defect: lemma '{lem}' appears in {present} of "
                              f"{len(secs)} sections, a majority of sections; sample its uses for the "
                              f"cadence check"))
    # Second sense-diversity tier: every lemma family outside the top five, not only the top five.
    top_families = {lemma_family(lem) for lem, _, _, _ in rows}
    _, family_rows = lemma_families(clean)
    for fam, n, per, fol, forms_n in family_rows:
        if fam in top_families:
            continue
        if (n >= CADENCE_FAMILY_MIN_COUNT and fol >= CADENCE_FAMILY_MIN_CONTEXTS
                and fol / n >= CADENCE_FAMILY_MIN_RATIO and forms_n >= CADENCE_FAMILY_MIN_FORMS):
            flags.append((1, "cadence",
                          f"triage finding, not a defect: lemma family '{fam}' occurs {n} times "
                          f"({per:.1f} per 1,000 words) outside the five most frequent content lemmas, "
                          f"in {forms_n} surface forms with {fol} distinct following-word contexts "
                          f"(ratio {fol / n:.2f}; sense-diversity heuristic: distinct following words "
                          f"approximate distinct senses); sample its uses for the cadence check"))
    if len(secs) >= 2:
        with_pairs = sum(1 for _, _, body in secs if emdash_parentheticals(body))
        if emdash_parentheticals(clean) >= 2 and with_pairs * 2 > len(secs):
            flags.append((1, "cadence",
                          f"triage finding, not a defect: the em-dash parenthetical construction "
                          f"appears in {with_pairs} of {len(secs)} sections, a majority of sections; "
                          f"sample it for the cadence check"))
    profiles = [(no, title, words, density) for no, title, words, density in register_profiles(clean)
                if words >= 20]
    if len(profiles) >= 2:
        median = statistics.median(d for _, _, _, d in profiles)
        for no, title, words, density in profiles:
            if density > 1.5 * median and density > median:
                flags.append((no, "register",
                              f"finding for the standpoint/register sampling check, not a defect: "
                              f"section '{title}' has {density:.1f} passive+nominalisation per "
                              f"100 words, over 1.5x the document median of {median:.1f} per 100 words"))
    return sorted(flags)


FIXTURES = [
    ("sentences", "The balance follows from Eq. (2) directly. Dr. Smith measured the rate. The rate doubled.", 3),
    ("sentences", "The value is approximate, e.g. the film value. It holds.", 2),
    ("range", "Data from 2026-11 were used in the fit.", 0),
    ("range", "Loadings from 0.10-0.55 mol/mol were measured.", 1),
    ("unitspace", "The gap was 5 μs wide.", 1),
    ("unitspace", "The gap was 5 µs wide.", 1),
    ("parallelism", "The method is not just faster, but more accurate.", 1),
    ("parallelism", "The effect is not noise, it is a real trend.", 1),
    ("participle", "The resistance rose sharply, highlighting the role of the film.", 1),
    ("termlist", "- **Rate constant:** the proportionality factor in the rate law.", 1),
    ("opening", "The rate rose. The rate fell.", 1),
    ("frame", "The model fits the data. The design value therefore stands.", 1),
    ("cadence", "# Alpha\n\nThe standard stands alone in this test. The standard stands for a rate "
                "limit. The standard stands on firm ground. The standard stands as a guard.\n\n"
                "# Beta\n\nOperators apply the method each day in the plant laboratory shift.", ">=1"),
    ("cadence", "# Alpha\n\nOperators record flow and temperature each morning shift.\n\n"
                "# Beta\n\nStudents plot pressure against time and compare two pump curves.", 0),
    # Planted mid-frequency multi-sense families: the frame words (operator, checks, plant, gauge,
    # shift, log, round, sheet) each occur 8 times with a single following word, so they fill the
    # top five without flagging; stand/stands (6 uses, 6 contexts, 2 forms) and
    # settle/settles/settled (6 uses, 6 contexts, 3 forms) repeat below the top five and must
    # flag under the second tier — exactly 2 cadence flags.
    ("cadence", "The operator checks the plant gauge, the shift log and the round sheet. "
                "The operator checks the plant gauge, the shift log and the round sheet. "
                "The operator checks the plant gauge, the shift log and the round sheet. "
                "The operator checks the plant gauge, the shift log and the round sheet. "
                "The operator checks the plant gauge, the shift log and the round sheet. "
                "The operator checks the plant gauge, the shift log and the round sheet. "
                "The operator checks the plant gauge, the shift log and the round sheet. "
                "The operator checks the plant gauge, the shift log and the round sheet. "
                "The meter stands alone on the bench. The meter stands for the whole train. "
                "Technicians stand by the column during start-up. The rule stands in the logbook. "
                "The verdict stands as written. Let the mixture stand overnight in the vessel. "
                "The solids settle quickly in the tank. The lead settles the flow at dawn. The "
                "question is settled by the data. The crew settled on a rate for the run. Nothing "
                "settled after the first hour. The dust settled over the bench during the night.", 2),
    # Clean mid-frequency single-sense repetition: "reflux" occurs 8 times in 8 distinct
    # following-word contexts, but in one invariant surface form, so the second tier must not flag
    # it; the frame words (operator, plant, shift, log, round, 9 uses each) sit above it and each
    # takes a single following word, so the top-lemma tier does not flag them either.
    ("cadence", "The operator checks the plant gauge, the shift log and the round sheet before "
                "the reflux rate is set. The operator checks the plant gauge, the shift log and "
                "the round sheet before the reflux drum is drained. The operator checks the plant "
                "gauge, the shift log and the round sheet before the reflux flow is read. The "
                "operator checks the plant gauge, the shift log and the round sheet before the "
                "reflux pump is started. The operator checks the plant gauge, the shift log and "
                "the round sheet before the reflux line is traced. The operator checks the plant "
                "gauge, the shift log and the round sheet before the reflux valve is opened. The "
                "operator checks the plant gauge, the shift log and the round sheet before the "
                "reflux ratio is noted. The operator checks the plant gauge, the shift log and "
                "the round sheet before the reflux condenser is washed. The operator checks the "
                "plant gauge, the shift log and the round sheet before the morning run.", 0),
    ("cells", "| Item | Note |\n| --- | --- |\n"
              "| Rate | The cell states that the measured rate rises when the feed temperature "
              "rises and falls when the pressure falls across every run in the recorded set for "
              "this unit under the stated feed composition and the stated catalyst age in the "
              "plant log. |", 1),
    ("cells", "| Item | Note |\n| --- | --- |\n"
              "| Rate | The rate rises when the feed temperature rises. |\n"
              "| Pressure | The pressure falls across the bed. |", 0),
    ("register", "# Alpha\n\nThe operator opens the valve and records the flow while the student "
                 "watches the gauge and notes the colour change in the glass tube near the pump "
                 "outlet today.\n\n"
                 "# Beta\n\nThe technician checks the seal and tightens the bolt while the assistant "
                 "holds the tray and wipes the bench beside the small oven at the far wall of the "
                 "room.\n\n"
                 "# Gamma\n\nThe measurement was completed and the calculation was recorded while "
                 "the separation was observed and the concentration was adjusted before the "
                 "formation was described and the movement was noted by the class.", ">=1"),
    ("register", "# Alpha\n\nThe operator opens the valve and records the flow while the student "
                 "watches the gauge and notes the colour change in the glass tube near the pump "
                 "outlet today.\n\n"
                 "# Beta\n\nThe technician checks the seal and tightens the bolt while the assistant "
                 "holds the tray and wipes the bench beside the small oven at the far wall of the "
                 "room.\n\n"
                 "# Gamma\n\nThe gardener waters the beds and trims the hedge while the driver "
                 "loads the van and sweeps the yard behind the old barn at the end of the lane "
                 "today.", 0),
    ("nested_parenthetical", "The rate (measured at the inlet (see the log) during the run) "
                             "rose sharply.", 1),
    ("nested_parenthetical", "The rate — taken from the log (the morning sheet) — rose "
                             "sharply.", 1),
    ("nested_parenthetical", "The rate (measured at the inlet) rose sharply. "
                             "The trend — clear in the log — held all day.", 0),
    ("deferral_pointer", "The rate constant is stated in full in Section 2. "
                         "The feed composition is stated in the appendix.", 1),
    ("deferral_pointer", "The rate constant is stated in the appendix. "
                         "The measured rate rose with temperature.", 0),
    ("deferral_pointer", "Smith (2020) measured the rate at three temperatures, and Jones "
                         "(2021) reported the same trend in a packed bed. The notation follows "
                         "Section 2 throughout the fit.", 0),
    # Planted density: five short paragraphs set the median near 14 words, and the last
    # paragraph is both far over the 2.0x-median ceiling and enumerates 11 distinct items in
    # one list; both branches fire but raise exactly one flag for the paragraph.
    # Genre fixtures (4-tuple: the fourth element is the genre passed to lint()).
    # Procedure step sentences opening alike: flagged under the default genre (rule 11),
    # not flagged as explainer_guide, whose step-sentence variation is suspended.
    ("opening", "Open the feed valve slowly. Open the bypass valve fully. "
                "Check the inlet pressure gauge. Record the steady flow rate.", 1),
    ("opening", "Open the feed valve slowly. Open the bypass valve fully. "
                "Check the inlet pressure gauge. Record the steady flow rate.", 0, "explainer_guide"),
    # Non-procedure repeated openings still flag under explainer_guide: the relaxation
    # covers one procedure's step sentences only.
    ("opening", "The rate rose. The rate fell.", 1, "explainer_guide"),
    ("paragraph_density", "The operator records the feed rate and the bed temperature at the "
                          "start of each shift.\n\n"
                          "The student plots the measured pressure against the gas rate for the "
                          "morning run.\n\n"
                          "The technician checks the seal and tightens the bolt before the next "
                          "run begins.\n\n"
                          "The gardener waters the beds and trims the hedge behind the old barn "
                          "today.\n\n"
                          "The driver loads the van and sweeps the yard at the end of the lane.\n\n"
                          "The panel for a long document holds the floor reader, the "
                          "working-band reader, the skeptical domain peer, the subtraction "
                          "critic, the discovery reader, the scan reader, the voice "
                          "critic, the depth readers, the ledger readers, and the triage "
                          "editor, and each of them reports in turn before any revision is made "
                          "to the draft as a whole.", 1),
    # Clean: five paragraphs of like length, none over the document-relative ceiling and no
    # sentence listing more than a few items, so no density flag is raised.
    ("paragraph_density", "The operator records the feed rate and the bed temperature at the "
                          "start of each shift.\n\n"
                          "The student plots the measured pressure against the gas rate for the "
                          "morning run today.\n\n"
                          "The technician checks the seal and tightens the bolt before the next "
                          "run begins at noon.\n\n"
                          "The gardener waters the beds and trims the hedge behind the old barn "
                          "this morning.\n\n"
                          "The driver loads the van and sweeps the yard at the end of the long "
                          "lane.", 0),
]


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        bad = 0
        for fixture in FIXTURES:
            kind, text, want = fixture[0], fixture[1], fixture[2]
            genre = fixture[3] if len(fixture) > 3 else None
            if kind == "sentences":
                got = len(sentences(text))
            else:
                got = sum(1 for _, check, _ in lint(text, genre=genre) if check == kind)
            ok = got >= int(want[2:]) if isinstance(want, str) else got == want
            bad += 0 if ok else 1
            print(f"{'PASS' if ok else 'FAIL'} {kind}: got {got}, want {want}")
        print(f"selftest: {len(FIXTURES) - bad}/{len(FIXTURES)} fixtures pass")
        sys.exit(1 if bad else 0)
    argv = sys.argv[1:]
    genre = None
    if "--genre" in argv:
        gi = argv.index("--genre")
        if gi + 1 >= len(argv) or argv[gi + 1] not in GENRES:
            sys.exit(f"--genre takes one of: {', '.join(GENRES)}")
        genre = argv[gi + 1]
        argv = argv[:gi] + argv[gi + 2:]
    args = [a for a in argv if a != "--strict"]
    if len(args) != 1:
        sys.exit(__doc__)
    source = open(args[0], encoding="utf-8").read()
    found = lint(source, genre=genre)
    for no, check, what in found:
        print(f"{args[0]}:{no}: {check}: {what}")
    for line in document_report(source):
        print(f"report: {line}")
    print(f"{len(found)} flags")
    sys.exit(1 if found and "--strict" in argv else 0)
