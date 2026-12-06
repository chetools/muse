---
name: writing-skills
description: Writing rules for scientific, engineering, instructional and business text in English (papers, reports, tutorials, theory text on pages, notebook prose, captions, memos, executive summaries, slide storylines, covering messages, commit messages), measured from highly cited Nature and Science papers, AI-lab instructional writing, chemical-engineering textbooks and consulting documents. Load before drafting, revising, or reorganizing such text (reordering an essay or report by importance and logical order, and sizing its opening and closing to its length), and at a check pass.
---

# Writing skills

## Use

This core governs all writing under the package. A reference file is loaded only when its condition holds, and a loaded reference governs its stated scope over the core.

- `references/textbook.md`: detail sentences (a derivation, definition, assumption, procedure step, caveat, or worked calculation).
- `references/equations.md`: a document with displayed equations; `textbook.md` is loaded with it.
- `references/figures.md`: a document with figures, plots, or tables.
- `references/structure.md`: a request to reorganize, reorder, or restructure existing text, or the outline of a new document whose body exceeds about 300 words; also when the opening of a descriptive document (S7A) is drafted or revised, and when the accretion gauge (S11) is met for any passage.
- `references/business.md`: a business document (recommendation memo or report, executive summary, slide storyline).
- `references/ste100.md`: only when a percentage of technical style, or STE100, is requested.
- `references/ai-check.md`: a revision or check pass.
- `references/iterative-loop.md`: optional, only when multi-perspective iteration is requested, or when the invocation gauge in that reference is met, for a document undergoing multi-round revision; `tools/run_loop.py` is its runner, and this package and its deterministic checkers remain authoritative.
- `references/examples.md`: a revision or check pass, with `ai-check.md`.
- `references/drafting.md`: a new STEM paper or report is drafted from results or a fact base.
- `references/significance.md`: a title, abstract, or opening is drafted for readers outside the document's subfield, or for a general-science journal; loaded with `drafting.md` when both conditions hold.
- `references/exemplars.md`: a STEM paper or report is drafted, with `drafting.md`; also at a revision or check pass, with `ai-check.md`.
- `references/exemplars-extended.md`: a model or theory paper is drafted, or a closing that combines evidence strands, with `drafting.md`.
- `references/lexicon.md`: a STEM paper or report is drafted, with `drafting.md`; also at a revision or check pass, with `ai-check.md`. Word choice where the corpora differentiate the choices.

`references/evidence.md` holds the evidence and limits of every rule and is not loaded for writing.

Precedence, highest first: an explicit instruction for the piece; the author guidelines of the target journal or publisher, for work prepared for them; this package.

## Register and audience

1. Register: journal-formal, unemotional, impersonal. In STEM and instructional writing the text explains and does not persuade: no argumentative framing and no rhetorical connectives ("the decisive point is"). Business documents follow the persuasion screen in `business.md` instead. No hype, no clickbait title, no conversational fragment as a heading, no anthropomorphizing, and no second-person aside outside tutorials (rule 23).
2. Words: plain words, and the most specific word that fits the observation: a reduction where a procedure produced the change, a decrease where a recorded value went down, never a figurative "fall". A single specific word stands over a wordy phrase that says the same thing: "unknown" over "is not known". A technical word the reader may not know is explained in plain language at first use. A term is the term its field uses: in STEM text the usage of the field's textbooks and standards, in business text the usage of business practice. A word or compound that the field's sources do not use is not a term and is not used; where a term is in doubt, the field's usage is checked before the term is written. Brevity comes from cutting words and clauses, never qualifications, ranges, or evidence.
3. Source fidelity: no fact, consequence, or causal link is stated that the source material does not state. A derived figure is stated as derived, with its derivation. Verified fact is kept apart from inference, and what was not verified is said in place of speculation. A true statement that omits, in the same passage, a safeguard, a contextual reading, or a human decision that bounds it, and so implies a harsher consequence than the source supports, is a fidelity defect on the same footing as an added fact.
4. Notation: every mathematical symbol is defined at or before first use, with SI units where a unit applies, and every abbreviation is expanded at first use, a letter abbreviation for a compound or mixture (MEA) included.
5. Depth: an explanation is written to full operational depth for a reader with a bachelor degree in engineering. Every derivation step is shown with its physical meaning. A computed quantity is defined by what is computed, from what data, and in what steps; "normalised" is stated as divided by exactly what. A document derives only what it computes.

## Document structure

6. A document opens with its title and then its content. No passage states who prepared or requested it, why, its status, or its distribution; no passage contains prompt framing ("as requested"), engineering caveats, or fallback commentary; no heading or note calls out extra effort. Compliance with an instruction is never pointed out: no passage states that a requirement has been met — that every symbol is defined at or before first use, that SI units are used throughout, or the like. A heading or lead-in over a list of definitions is the list's name only ("Symbols"), with no compliance clause. These belong in the covering message. Within the content, order follows importance to the reader: what a passage states or computes, its basis, and its limits stand before how it was produced; an implementation detail, such as the language or runtime a model is computed in, stands last, or in the part of the document that documents the implementation.
7. Headings are nominal, impersonal, short, and state the content, in sentence case unless the target style differs; at most three heading levels. Prose is the default form: bullets for genuinely parallel items, tables for comparisons across shared attributes, and no small table where prose is clearer. A document with more than about 10 symbols adds a nomenclature table, and still defines each symbol in place.

## Sentences and paragraphs

8. A sentence opens with the noun it is about. A participle frame ("Using …") is a minority opening, and "we" is used sparingly.
9. Explicit connectives are sparse and spent on contrast; "However" is the default marked transition. Addition and sequence stay unmarked unless the relation would otherwise be missed.
10. One object keeps one name and one reference form ("this skill" stays "this skill"); continuity comes from repeating the term, with no synonym cycling and no signpost chains. A sentence that must stand on its own (a validity statement, a closing, the first sentence of a section or paragraph) restates the object's name, not a bare category noun: "Fick's law holds for a stagnant medium", not "The law holds…". Within one passage, the full name is stated once; mentions that follow in successive sentences take the short form the passage has established ("the equation", "it", or the equation number), and the full name repeated in successive sentences is a defect. Closeness, not repetition, is the constraint; occurrences far apart take the full name. Components introduced as a pair are defined in parallel form, each by its subject or object, before the mechanics of either are given.
11. Sentence openings vary. Sentences in a passage do not open with the same word, "The" least of all, except as deliberate emphasis; "The" opens a sentence only where no better opening serves. Peer items of one type (five tutorials, a set of abstracts) do not open with the same word or phrase. Where rule 10 requires a name to be restated, the construction varies (a prepositional or conditional opening, a fronted object), not the term. The check lists the first word of each sentence, within each item and across peer items.
12. Phrase and sentence lengths vary; a paragraph mixes short and long sentences and closes on shorter sentences than it develops with. A results passage is not fragmented into single-datum sentences. Constructions and paragraph shapes vary where a varied form costs nothing; variety never costs a definition in place, a bundled number, a named owner, or claim strength.
13. Data values stand in parentheses inside the sentence, not in a clause of their own.
14. A frame sentence (a closing or finding sentence that rests a claim or a decision on grounds stated before it) does not mark its inference with "thus", "therefore", "hence", "accordingly", or a causal "so". Derivation steps in detail sentences are marked (`textbook.md`).
15. No meta-signpost announces the text's own moves; the interpretation, the example, or the limit is stated. A result is restated only where the restatement adds scope, a condition, or a limit.

## STEM structure

16. Opening order: setting, established knowledge, gap (stated as missing knowledge where that is the case), aim, method preview.
17. Abstract order: setting, aim or approach, method, principal result (qualitative, then quantitative), interpretation, implication. No limitation stands in the abstract; limitations go in the closing.
18. Interpretation stands next to the result it interprets. A results sentence includes a number by default.
19. Figures are referred to in the order the results need them.
20. The closing claim is held at or below the abstract claim, and is raised only where the closing combines evidence strands explicitly. The closing states the principal claim at its tested scope with the limitations named, and restates content (the claim, the relation, the finding), not the document's moves. A closing that states a limitation alone is used only where no scoped claim is available.

## Instructional text

21. A tutorial states its goal in its opening sentences and its outcome, with values, near the start.
22. A worked example has inputs, a result, and what the result shows or how it is checked.
23. A tutorial addresses the reader; an explainer does not. Audience and prerequisites are stated where the item assumes them. In an impersonal explainer, collegiality comes from sections named for their readers by role, plain explanation, and the reason placed inside the step that needs it, not from direct address.
24. Checkpoints, expected outputs, and warnings stand at the point of risk. A code block is preceded by a purpose sentence and followed by a statement of the output. A set-up procedure inventories every channel and setting that affects the result, gives each an explicit step in order, and ends with a short trial that verifies each channel.

## Claims, numbers, and definitions

25. The limit stands inside the claim sentence, before the number it qualifies: a concession clause first with the bounded claim as main clause, or the exception, condition, or scope in the same sentence.
26. A number is bundled in its sentence with its qualifier: denominator or cohort, interval, and named baseline or contrast, in parentheses where the syntax requires. A denominator is fixed in the sentence that defines the quantity. A scored or predicted result states its baseline's name and the baseline's value at the scored point.
27. A null result is a detection statement: what was not detected, under what conditions, over what range, or against which reference; never an absence.
28. A term is defined in place at its first dependent use, by default with a parenthetical or appositive definition. Where that form cannot carry the definition, an operational definition attached to the first reported value, or a henceforth sentence fixing a short name, is used instead. A composite notation is defined symbol by symbol, in symbol order. A quantity named as a model output or part of a result (a prediction and its uncertainty) is a term under this rule.
29. A choice or threshold is keyed to its condition in a condition-first sentence.
30. A confirmation names the independent route: the second device, technique, phenomenon, or laboratory.
31. An analogy or simplification is followed, within that sentence or the next, by where it stops holding.
32. Limit and inclusion wording, in any text:
    - Validity: the law, equation, relation, model, or criterion is the subject of "applies (only) to", "is valid for", "holds for", or "is limited to", with the condition in the same sentence and the case outside stated as what changes (a moving medium adds a convection term). A result or reported figure is never the subject of "holds"; it "is valid at" a point or "for" a range.
    - Omission: the omitted term or effect is named, as the subject of "can be neglected" or "is neglected", the object of "neglect" or "omit", or with "is not included in" a named model, and the reason stands in the same or the next sentence.
    - Closing limit: the conditions are restated, or the limited thing is the subject of "is limited to". Words that may not frame a limit or an inclusion are in the house word list in `references/ai-check.md`.
33. Numbers and units: an en dash for a range (10–20 m), a true minus sign (−3), the multiplication sign (×), and a non-breaking thin space between number and unit (5 m/s). SI usage follows ISO 80000 and NIST SP 811. Significant figures are consistent, and each quantity keeps one unit form.

## Captions and citations

34. A caption is a noun phrase followed by conditions and sample size, and states the finding when the figure is the evidence for the claim; "Fig. N | Takeaway sentence." is used where a house or journal style requires it. The caption fixes what the text leaves open: method, threshold, baseline, error-bar provenance, replication count, conditions, spread, or the computation behind the plotted quantity. A trend sentence in the text states its values. Figure rules: `figures.md`.
35. Every modelling or algorithmic choice is cited. Every in-text citation resolves to exactly one bibliography entry, every entry is cited, and entry data (authors, year, title, venue, volume and pages, or DOI) are checked against the publisher record or Crossref. A book citation gives page numbers.

## Covering messages and commit messages

36. A covering message (a chat reply, or a note sent with a document) contains what rule 6 keeps out of the document: the request, status, runtime and availability caveats, what was verified and how, and what was not verified. It opens with the result or the decision it needs from the reader, keeps verified fact apart from inference, and does not restate the document.
37. A commit message opens with a subject line of at most about 72 characters that states the change, in the imperative or as a nominal statement, with no closing full stop. A body, after a blank line, states what changed and why; it does not narrate the diff. Numbers in the body follow rules 26 and 33.

38. Accretion: a document is written as one account, not assembled from blocks. A text that has grown by successive appended blocks or patch edits — a new paragraph added to an existing passage, a qualification appended in a later round, a section revised while its neighbours stand — is a defect risk, not a drafting method. Every claim has exactly one home: the passage where it is stated in full, with all its qualifiers. A claim is not stated again in a second passage; a later passage that needs the claim refers to it by name (core rule 10) or restates it only where the restatement adds scope, a condition, or a limit (core rule 15), or where a type frame requires the restatement — the abstract's principal result (rule 17), the closing's principal claim (rule 20) — at the same scope and with the same qualifiers; such a required restatement is part of the claim's one home, not a second home. A forward reference that names a subject or a later passage without stating a claim about it is not a statement and not a second home; a preview sentence that states a claim is a statement, and its home is the passage it previews or the preview itself, not both. A qualification stands in the same passage as the claim it bounds (core rule 25), and is stated once, at its claim. A subject is introduced once; a passage that opens by introducing a subject the document has already introduced is a defect. How a document, system, or skill came to be — its provenance, its development, the order of its versions — is not its operation: in a document that describes a thing, what the thing is and how it operates stand before how it was produced (core rule 6), and provenance is stated at the length its bearing on the reader's judgement requires, which is short unless the provenance is itself evidence for a claim. The same ordering holds at section scale in a descriptive document: sections describing the subject as it stands stand before sections recording work done on an instance, and a section title states the section's content as it stands, not the stage of its production (`references/structure.md` S7A). A paragraph does not open with a heading fragment — a noun phrase or label standing as a sentence ("How the work is done.") — that announces the paragraph's topic instead of stating its first claim; the topic is carried by the heading, and the paragraph opens with a sentence. Where the unity check in the progression pass, or a reader under `references/iterative-loop.md`, finds a passage in breach of this rule at section scale, the passage is rewritten whole under `references/structure.md` S11; sentence patches are not applied to it.

## Progression pass

After drafting, and before delivery, the finished text is read in order, from the start to the end, as its intended reader. The knowledge a passage may assume is the reader's stated starting knowledge plus what the text itself has already established by that point. Two flag classes: a passage that assumes knowledge not yet established, and a passage that explains what the assumed reader already knows. Detail increases along the document: an opening overview carries the least detail, later sections deepen ideas already introduced, and no load-bearing idea is introduced later than its first use. Both flag classes are corrected and the pass is re-run until neither occurs.

The same reading runs a third check, the **unity check**, against core rule 38. The reader lists, for the front matter and for each section, every claim that is stated in full more than once, every subject introduced more than once, every qualification that stands in a different passage from its claim or is stated twice, every passage in which how a thing was produced stands before what it is or how it operates, every section of a descriptive document that records work done on an instance and stands before the sections describing the subject as it stands, and every paragraph that opens with a heading fragment. The unity check is run on the whole document, not passage by passage: its defects exist only between passages. Findings are corrected under `references/structure.md` S11 where the trigger there is met, and where it is not, by merging the second statement into the home — the union of both statements' qualifiers standing at the home first — and then deleting the second statement; the check is re-run after correction, and a correction that removes a second home is verified against the claim inventory (S11, step 2) so that no qualifier the second home carried is lost.

## AI-writing patterns

Drafts avoid clusters of the patterns listed in `references/ai-check.md`: inflated importance, trailing participle analysis, promotional wording, vague attribution, the overused word set, copula avoidance, stock negative parallelisms, decorative lists of three, filler and canned framing, mechanical boldface, default "**Term:**" lists, emoji, dense em dashes, and placeholder text. One listed item is not a defect; density is.

## Visual audit of a produced document

A document this skill produces that is delivered as pages —
a report, brief, manuscript or handout — is also audited
visually, under
`local-slide-visual-review` with its `document` surface
profile (`references/surface-profiles.md` in that skill):
pages judged on renders, a per-document basis locked before
the first cycle, blind critics, triage, regression, and that
skill's stopping rule, gauged there (full loop for a document
that will be filed, submitted or published). The progression
pass and the rendered-notation check in
`references/ai-check.md` are text-level instruments; neither
counts as a visual pass, and a visual pass does not discharge
them.

## Completion check

A document is complete when: abbreviations are expanded (rule 4); terms are the field's own (rule 2); content is ordered by reader importance and no passage points out compliance (rule 6); no fact is added and every source fact the brief requires is included (rule 3); limits carry their safeguards in place; scored results state their baseline (rule 26); a tutorial opening states its outcome with values (rule 21); the closing restates content (rule 20); citations resolve (rule 35); a covering message states what was and was not verified (rule 36); the progression pass reports neither flag class and the unity check reports no claim without exactly one home (rule 38); and the completion check of each loaded reference passes. A document of consequence also gets the independent check pass in `references/ai-check.md`, run by a checker that did not write it.
