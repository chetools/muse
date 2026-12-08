---
name: writing-skills
description: Writing rules for scientific, engineering, instructional and business text in English (papers, reports, tutorials, theory text on pages, notebook prose, memos, executive summaries, covering messages, commit messages), measured from highly cited Nature and Science papers, AI-lab instructional writing, chemical-engineering textbooks and consulting documents. Load before drafting, revising, or reorganizing such text, and at a check pass.
---

# Writing skills

## Use

This core governs writing under the package. A reference is loaded only when its condition holds.

- `references/textbook.md`: detail sentences.
- `references/equations.md`: displayed equations; `textbook.md` is loaded with it.
- `references/figures.md`: figures, plots, or tables.
- `references/structure.md`: reorganizing text, or a new outline above about 300 words; also a descriptive opening (S7A) and the accretion gauge (S11).
- `references/business.md`: a business document.
- `references/ste100.md`: only when STE100 is requested.
- `references/ai-check.md`: a revision or check pass; `references/examples.md` is loaded with it.
- `references/drafting.md`: a new STEM paper or report from results or a fact base.
- `references/significance.md`: a title, abstract, or opening for readers outside the subfield; with `drafting.md`.
- `references/exemplars.md` and `references/lexicon.md`: a STEM paper or report, with `drafting.md`; also at a check pass, with `ai-check.md`.
- `references/exemplars-extended.md`: a model or theory paper, or a combined-evidence closing, with `drafting.md`.

`references/evidence.md` holds the evidence and limits of every rule; it is not loaded for writing. Multi-round review lives in the separate `local-editorial-loop` skill.

Precedence, highest first: an explicit instruction for the piece; the target journal's or publisher's guidelines; this package. User-given or user-corrected wording stands as given, and outranks every pattern rule.

## Genre

The genre of a document is its `document_type` value, stated in its fact base: `stem_paper`, `technical_report`, `essay`, `tutorial`, `business_memo`, and `explainer_guide`. 

| `document_type` | Clauses that relax |
|---|---|
| `stem_paper` | None under this table. |
| `technical_report` | None under this table. |
| `essay` | None under this table. |
| `tutorial` | None under this table; direct address stands as stated in rule 23. |
| `business_memo` | None under this table; a business document follows the persuasion screen in rule 1. |
| `explainer_guide` | Exactly three relaxations, and no others: the imperative at task steps under rule 23, with narration impersonal; rule 11's opening variation suspended for step sentences; and rule 8's sparing use of "we" relaxed where the author operates it. |

Rules 1, 2, 3, 25, and 38, as amended, never relax, for any genre.

## Core rules

1. Register: journal-formal, unemotional, impersonal. STEM and instructional text explains and does not persuade: no argumentative framing, rhetorical connectives, hype, or anthropomorphizing, and no second-person aside outside tutorials (rule 23). Business documents follow `business.md`.
2. Words: plain, and the most specific that fits: a reduction where a procedure produced the change, a decrease where a value went down, never a figurative "fall". A term is the term its field uses, explained in plain language at first use.
3. Source fidelity: no fact or consequence is stated that the source does not state. A derived figure is stated as derived, with its derivation. Omitting a safeguard or decision, so implying more than the source supports, is a fidelity defect, as is a restatement changing the source's names or a boundary-case outcome.
4. Notation: every symbol is defined at or before first use, with SI units where a unit applies, and every abbreviation is expanded at first use.
5. Depth: operational depth for a bachelor-level engineering reader; a document derives only what it computes. Derivation steps are shown with their physical meaning, and a computed quantity by what is computed and from what data.
6. A document opens with its title and then its content: no passage states who prepared or requested it, and none contains prompt framing. Compliance is never pointed out. Order follows importance to the reader: content, basis, and limits stand before production.
7. Headings are nominal, impersonal, short, state the content; at most three levels, and a performing heading fails the magazine-title test (S7A in `references/structure.md`). More than about 10 symbols adds a nomenclature table; each symbol is still defined in place.
8. A sentence opens with the noun it is about; a participle frame is a minority opening, and "we" is used sparingly. For `explainer_guide`, that sparing use is relaxed where the author operates the procedure (genre table).
9. Explicit connectives are sparse and spent on contrast; "However" is the default marked transition. Addition and sequence stay unmarked unless the relation would otherwise be missed.
10. One object keeps one name and one reference form; a sentence that must stand on its own restates the name, not a bare category noun. Within one passage the full name is stated once; successive mentions take the established short form.
11. Sentence openings vary: sentences do not open with the same word, "The" least of all. Where rule 10 requires a name to be restated, the construction varies, not the term. For `explainer_guide`, this variation is suspended for one procedure's step sentences (genre table).
12. Phrase and sentence lengths vary; a paragraph mixes short and long sentences and closes on shorter ones. A results passage is not fragmented into single-datum sentences, and variety never costs a definition or a bundled number.
13. Data values stand in parentheses inside the sentence, not in a clause of their own.
14. A frame sentence does not mark its inference with "thus", "therefore", "hence", "accordingly", or a causal "so". Derivation steps in detail sentences are marked (`textbook.md`).
15. No meta-signpost announces the text's own moves; the interpretation, example, or limit is stated. A result is restated only where it adds scope, a condition, or a limit.
16. Opening order for STEM text: setting, established knowledge, gap (stated as missing knowledge where that is the case), aim, method preview.
17. Abstract order: setting, aim or approach, method, principal result (qualitative, then quantitative), interpretation, implication. No limitation stands in the abstract; limitations go in the closing.
18. Interpretation stands next to the result it interprets. A results sentence includes a number by default.
19. Figures are referred to in the order the results need them.
20. The closing claim is held at or below the abstract claim, raised only where the closing combines evidence strands. The closing states the principal claim at its tested scope, with limitations named, and restates content, not moves.
21. A tutorial states its goal in its opening sentences and its outcome, with values, near the start.
22. A worked example has inputs, a result, and what the result shows or how it is checked.
23. A tutorial addresses the reader; an explainer does not, and prerequisites are stated where assumed. For a task explainer, the imperative may be used at task steps (genre table).
24. Checkpoints, expected outputs, and warnings stand at the point of risk. A set-up procedure inventories every channel and setting affecting the result, gives each an explicit step in order, and ends with a short trial.
25. The limit stands inside the claim sentence, before the number it qualifies: a concession clause first, or the exception, condition, or scope in the same sentence.
26. A number is bundled in its sentence with its qualifier: denominator and named baseline or contrast. A scored or predicted result states its baseline's name and value; a denominator is fixed in its defining sentence.
27. A null result is a detection statement: what was not detected, under what conditions, over what range, or against which reference; never an absence.
28. A term is defined at its first dependent use, parenthetically or appositively; where that form cannot carry it, an operational definition at the first reported value, or a henceforth sentence fixing a short name, is used instead.
29. A choice or threshold is keyed to its condition in a condition-first sentence.
30. A confirmation names the independent route: the second device, technique, phenomenon, or laboratory.
31. An analogy or simplification is followed, within that sentence or the next, by where it stops holding.
32. Limit and inclusion wording: the law, equation, relation, model, or criterion is the subject of "applies (only) to" or "is limited to", the condition in the same sentence, the outside case as what changes. A result or figure is never the subject of "holds"; it "is valid at" a point or "for" a range. The omitted term is named, as "can be neglected" or "is omitted", with its reason stated.
33. Numbers and units: an en dash for a range (10–20 m), and a non-breaking thin space between number and unit. Each quantity keeps one unit form, and SI usage follows ISO 80000.
34. A caption is a noun phrase followed by conditions and sample size, and states the finding when the figure is the evidence. The caption fixes what the text leaves open: method, threshold, baseline, error-bar provenance, replication count, conditions, or spread.
35. Every modelling or algorithmic choice is cited. Every citation resolves to one bibliography entry, every entry is cited, and entry data are checked against the publisher record or Crossref. A book citation gives page numbers.
36. A covering message contains what rule 6 keeps out of the document: the request, status, and caveats, what was verified and how, and what was not. It opens with the result or the decision it needs.
37. A commit message opens with a subject line of at most about 72 characters stating the change with no closing full stop. A body, after a blank line, states what changed and why.
38. Accretion: a document is written as one account, and every claim has exactly one authoritative home: the passage stating it in full. A claim is not stated again in full; a later passage refers to it by name (rule 10), or restates it only under rule 15 or a type frame. Every fix is a rewrite of the whole paragraph or passage it touches, never an inserted clause. The full statement of this rule is homed in `references/structure.md` (S7A, S11, the recap conditions, the gloss conditions, and the item-inventory check).
39. Standpoint: the problem is described as a person meets it, and the content as an answer to observation. The author's presence is retained; removing every plain connective, until no author is detectable, is authorial erasure, a defect the AI-pattern check tests for.

## Progression pass

After drafting, and before delivery, the finished text is read in order as its intended reader. The knowledge a passage may assume is the reader's stated starting knowledge plus what the text has already established. Two flag classes: a passage that assumes knowledge not yet established, and one that explains what the assumed reader already knows. Detail increases along the document; no load-bearing idea is introduced later than its first use. Both are corrected and the pass re-run until neither occurs. The same reading runs the unity check against rule 38, stated in full in `references/structure.md`.

## AI-writing patterns

Drafts avoid clusters of the patterns listed in `references/ai-check.md`: inflated importance, trailing participle analysis, promotional wording, vague attribution, the overused word set, copula avoidance, stock negative parallelisms, decorative lists of three, filler and canned framing, mechanical boldface, default "**Term:**" lists, emoji, dense em dashes, and universal (template) metaphors. Position weighting binds every threshold: an instance in a title, first line, standfirst, or closing sentence is a finding despite the density rule.

## Visual audit of a produced document

A document delivered as pages is also audited visually, under `local-slide-visual-review` with its `document` surface profile: pages judged on renders, a basis locked before the first cycle, triage, regression, and that skill's stopping rule.

## Completion check

A document is complete when each item below holds:

- Abbreviations are expanded and symbols defined at or before first use (rule 4); terms are the field's own (rule 2); no fact is added beyond the source (rule 3).
- Content is ordered by reader importance, and no passage points out compliance (rule 6).
- Limits stand inside their claim sentences (rule 25); scored results state their baseline (rule 26).
- A tutorial opening states its outcome with values (rule 21); the closing restates content (rule 20).
- Citations resolve to one entry each, and every entry is cited (rule 35); a covering message states what was and was not verified (rule 36).
- The progression pass reports neither flag class; the unity check reports no claim without exactly one home (rule 38).
- The standpoint check is met across the document; the text shows no authorial erasure (rule 39).
- Each loaded reference's completion check passes, and a document of consequence has had the independent check pass in `references/ai-check.md`.
