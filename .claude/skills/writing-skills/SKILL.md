---
name: writing-skills
description: Writing rules for scientific, engineering, instructional and business text in English (papers, reports, tutorials, theory text on pages, notebook prose, memos, executive summaries, covering messages, commit messages), measured from highly cited Nature and Science papers, AI-lab instructional writing, chemical-engineering textbooks and consulting documents. Load before drafting, revising, or reorganizing such text, and at a check pass.
---

# Writing skills

## Use

This core governs writing under the package; a reference is loaded only when its condition holds.

- `references/textbook.md`: detail sentences.
- `references/equations.md`: displayed equations; loaded with `textbook.md`.
- `references/figures.md`: figures, plots, or tables.
- `references/structure.md`: reorganizing text, a new outline above about 300 words, a descriptive opening (S7A), or the accretion gauge (S11).
- `references/business.md`: a business document.
- `references/ste100.md`: only when STE100 is requested.
- `references/ai-check.md` and `references/examples.md`: a revision or check pass.
- `references/drafting.md`: a new STEM paper or report.
- `references/significance.md`: a title, abstract, or opening outside the subfield; with `drafting.md`.
- `references/exemplars.md` and `references/lexicon.md`: a STEM paper or report, with `drafting.md`; also at a check pass.
- `references/exemplars-extended.md`: a model or theory paper or a combined-evidence closing, with `drafting.md`.

`references/evidence.md` holds each rule's evidence and limits; not loaded for writing. Multi-round review lives in `local-editorial-loop`.

Precedence, highest first: an explicit instruction for the piece; journal or publisher guidelines; this package. User-given wording stands as given and outranks every pattern rule.

## Genre

A document's genre is its `document_type` value, stated in its fact base: `stem_paper`, `technical_report`, `essay`, `tutorial`, `business_memo`, and `explainer_guide`. 

| `document_type` | Clauses that relax |
|---|---|
| `stem_paper`, `technical_report`, `essay` | None. |
| `tutorial` | None; direct address stands as stated in rule 23. |
| `business_memo` | None; a business document follows the persuasion screen in rule 1. |
| `explainer_guide` | Exactly three relaxations, and no others: the imperative at task steps under rule 23, with narration impersonal; rule 11's opening variation suspended for step sentences; and rule 8's sparing use of "we" relaxed where the author operates it. |

Rules 1, 2, 3, 25, and 38 never relax, for any genre.

## Core rules

1. Register: journal-formal, unemotional, impersonal. STEM and instructional text explains and does not persuade: no argumentative framing, rhetorical connectives, hype, or anthropomorphizing, and no second-person aside outside tutorials (rule 23). Sentences use active verbs with concrete subjects, not passive nominalisations. Business documents follow `business.md`.
2. Words: plain, the most specific that fits: a reduction where a procedure produced the change, a decrease where a value went down, never a figurative "fall". A field's own term is used, explained in plain language at first use.
3. Source fidelity: no fact or consequence is stated beyond the source. A derived figure is stated as derived, with its derivation. Omitting a safeguard or decision is a fidelity defect, as is a restatement changing the source's names or a boundary-case outcome.
4. Notation: every symbol is defined at or before first use, with SI units where applicable, and every abbreviation expanded at first use.
5. Depth: operational depth for a bachelor-level engineering reader; a document derives only what it computes. A formalism, taxonomy, or equation is anchored first by a concrete instance, physical picture, or limiting case. Derivation steps are shown with their physical meaning, and a computed quantity by what is computed and from what data.
6. A document opens with its title, then its content: no passage states who prepared or requested it; none contains prompt framing. Compliance is never pointed out. Order follows importance to the reader: content, basis, and limits before production. Each section answers a question the reader has there. Words go where reader uncertainty is highest: surprising findings, non-obvious mechanisms, and thresholds where a recommendation or regime flips; routine setup is compressed.
7. Headings are nominal, impersonal, short, state the content; at most three levels, and a performing heading fails the magazine-title test (S7A in `references/structure.md`). Over about 10 symbols a nomenclature table is added; each symbol is still defined in place.
8. A sentence opens on ground given in the sentence before it; new information stands at its end. Subject and main verb stand close: a long qualifying clause goes before the subject or after the verb, never between. Participle frames and "we" are used sparingly. For `explainer_guide`, that sparing use is relaxed where the author operates the procedure.
9. Explicit connectives are sparse and spent on contrast, "However" the default. Addition and sequence stay unmarked unless the relation would be missed.
10. One object keeps one name and reference form; a standalone sentence restates the name, not a bare category noun. Within one passage the full name is stated once; later mentions take the short form. Methods, regimes, or options in contrast take parallel grammatical structure, so the differences stand out.
11. Sentence openings vary: sentences do not open with the same word, "The" least of all. Where given-before-new cohesion (rule 8) requires it, cohesion prevails over variation. Where rule 10 requires restatement, the construction varies, not the term. For `explainer_guide`, variation is suspended for one procedure's step sentences.
12. Phrase and sentence lengths vary; a paragraph mixes short and long sentences and closes on shorter. Results are not fragmented into single-datum sentences; variety never costs a definition or a bundled number. A dense, number-carrying sentence is followed, where the passage allows, by a short plain landing sentence: the physical or practical takeaway.
13. Data values stand in parentheses inside the sentence, not in a separate clause.
14. A frame sentence does not mark its inference with "thus", "therefore", "hence", "accordingly", or a causal "so". Derivation steps in detail sentences are marked (`textbook.md`).
15. No meta-signpost announces the text's own moves; the interpretation, example, or limit is stated. A result is restated only where it adds scope, a condition, or a limit.
16. Opening order for STEM text: setting, established knowledge, gap (as missing knowledge, where applicable), aim, method preview.
17. Abstract order: setting, aim or approach, method, principal result (qualitative, then quantitative), interpretation, implication. Limitations go in the closing, not the abstract.
18. Interpretation stands next to its result. A results sentence includes a number by default.
19. Figures are referred to in the order the results require.
20. The closing claim is held at or below the abstract claim, raised only where evidence strands are combined. It states the principal claim at its tested scope, with limitations named; it restates content, not moves.
21. A tutorial states its goal in its opening sentences, its outcome with values near the start.
22. A worked example has inputs, a result, and what it shows or how it is checked.
23. A tutorial addresses the reader; an explainer does not. Prerequisites are stated where assumed. For a task explainer, the imperative may be used at task steps.
24. Checkpoints, expected outputs, and warnings stand at the point of risk. A set-up procedure inventories every channel and setting affecting the result, gives each a step in order, and ends with a trial.
25. The limit stands inside the claim sentence, before the number it qualifies: a concession clause first, or the exception, condition, or scope in the same sentence. Two-beat form: where more than two qualifiers would separate subject and verb by more than about 15 words, the primary limit and number stand in the first sentence, the secondary conditions in the adjacent second, both in one passage (rule 38).
26. A number is bundled in its sentence with its qualifier: denominator, named baseline or contrast. A scored or predicted result states its baseline's name and value; a denominator is fixed in its defining sentence. Secondary cohort or baseline bounds follow under the two-beat form (rule 25), adjacent in that passage.
27. A null result is a detection statement: what was not detected, under what conditions, over what range, or against which reference; never an absence.
28. A term is defined at its first dependent use, parenthetically or appositively; failing that, by an operational definition at the first reported value, or a henceforth sentence fixing a short name.
29. A choice or threshold is keyed to its condition in a condition-first sentence.
30. A confirmation names the independent route: second device, technique, phenomenon, or laboratory.
31. An analogy or simplification is followed, in that sentence or the next, by where it stops.
32. Limit and inclusion wording: the law, equation, relation, model, or criterion is the subject of "applies (only) to" or "is limited to", its condition in the same sentence, the outside case as what changes. A result or figure never "holds"; it "is valid at" a point or "for" a range. The omitted term is named, as "can be neglected" or "is omitted", with its reason.
33. Numbers and units: an en dash for a range (10–20 m); a non-breaking thin space between number and unit. Each quantity keeps one unit form, to ISO 80000.
34. A caption is a noun phrase with conditions and sample size, and states the finding when the figure is the evidence. It fixes what the text leaves open: method, threshold, baseline, error-bar provenance, replication count, conditions, or spread.
35. Every modelling or algorithmic choice is cited. Citations and entries resolve one to one; entry data are checked against the publisher record or Crossref. A book citation gives page numbers.
36. A covering message holds what rule 6 keeps out of the document: request, status, caveats, what was verified and how, and what was not. It opens with the result or decision needed.
37. A commit message's subject line, at most about 72 characters, states the change, no closing full stop. A body, after a blank line, states what changed and why.
38. Accretion: a document is written as one account; every claim has exactly one authoritative home: the passage stating it in full. A two-beat statement (rule 25), its sentences adjacent in one passage, is stated in full at that home. A claim is not stated again in full; a later passage refers to it by name (rule 10), or restates it only under rule 15 or a type frame. Every fix rewrites the whole paragraph or passage it touches, never an inserted clause. The full statement is homed in `references/structure.md` (S7A, S11, recap and gloss conditions, item-inventory check).
39. Standpoint: the problem is described as a person meets it, the content as an answer to observation. The author's presence is retained; removing every plain connective, until no author is detectable, is authorial erasure, a defect under the AI-pattern check.

## Progression pass

After drafting, and before delivery, the finished text is read in order as its intended reader. A passage may assume the reader's starting knowledge plus what the text has established. Two flag classes: a passage that assumes knowledge not yet established, and one that explains what the assumed reader already knows. Detail increases along the document; no load-bearing idea appears after its first use. Both are corrected and the pass re-run until neither occurs; the same reading runs the unity check against rule 38, in full in `references/structure.md`.

## AI-writing patterns

Drafts avoid clusters of the patterns listed in `references/ai-check.md`: inflated importance, trailing participle analysis, promotional wording, vague attribution, stock negative parallelisms, filler, mechanical boldface, emoji, em dashes, and template metaphors. An instance in a title, first line, standfirst, or closing sentence is a finding despite the density rule.

## Visual audit of a produced document

A document delivered as pages is audited visually under `local-slide-visual-review`, `document` profile: pages judged on renders, a locked basis, triage, regression, and the skill's stopping rule.

## Completion check

A document is complete when each item below holds:

- Abbreviations are expanded and symbols defined at or before first use (rule 4); terms are the field's own (rule 2); no fact is added beyond the source (rule 3).
- Content is ordered by reader importance; no passage points out compliance (rule 6).
- Limits stand inside their claim sentences, or in an adjacent two-beat sentence in the same passage (rules 25, 38); scored results state their baseline (rule 26).
- A tutorial opening states its outcome with values (rule 21); the closing restates content (rule 20).
- Citations resolve one to one (rule 35); a covering message states what was and was not verified (rule 36).
- The progression pass reports neither flag class; the unity check reports no claim without exactly one home (rule 38).
- The standpoint check is met; the text shows no authorial erasure (rule 39).
- Each loaded reference's completion check passes; a document of consequence has had the independent check in `references/ai-check.md`.
