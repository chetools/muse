# Writing skills

## Contents

- `SKILL.md`: the core rules (rules 1–39), loaded for all writing under the package. It states which reference file loads under which condition.
- `references/`: `textbook.md` (detail sentences), `equations.md` (displayed equations), `figures.md` (figures and tables), `business.md` (business documents), `structure.md` (reorganizing existing text by importance and dependency, and sizing the opening and closing to the body length), `drafting.md` (the order in which a new STEM paper or report is drafted from its results: fact base, advance sentence, claim sentence per figure, results, closing, opening, abstract, title), `significance.md` (stating the advance, the title, and the abstract for readers outside the subfield), `exemplars.md` (complete passages in accepted form, each with its move sequence), `exemplars-extended.md` (the model-paper and combined-evidence-closing passages, loaded on their own condition), `lexicon.md` (word choice where the corpora differentiate the choices), `ste100.md` (the Simplified Technical English dial, on request only), `ai-check.md` (the revision and check passes, the AI-writing patterns, and the house word list), `iterative-loop.md` (the iterative multi-perspective review loop: the commitments ledger, the reader roster, triage, and its prompts), `examples.md` (rejected and accepted forms for the rules most often broken), and `evidence.md` (evidence and limits; not loaded for writing).
- `tools/`: `lint_prose.py` (mechanical scan of a draft, used in the revision pass), `check_draft.py` (deterministic draft checks: baseline values, abstract-against-closing strength, display symbols, abstract move order), `run_loop.py` (the zero-dependency runner for the iterative loop in `iterative-loop.md`), `check_package.py` (cross-reference check of the package), and `sync_skill.py` (installs or compares the package in another repository).
- `APPENDIX.md`: two chief executive officer letter patterns held out of the main rules because they rest on one corpus.

## Worked examples on the web

Paired samples, with and without the rules, are rendered on a published page with the differing forms highlighted and a difference line under each pair; each sample is labelled by its document type and by the files that type loads.

[Writing skill: paired samples](https://chetools.github.io/muse/writing-skill-paired-samples/)

A second worked example carries a set of dated research-notebook notes into a report. The notes and the report stand side by side, with the organisation record, the writing changes, the points the transformation could not settle, an account of the transformation method, and the key components of the skill itself.

[Notebook notes to a report](https://chetools.github.io/muse/notebook-to-paper-comparison/)

## Use with an AI assistant

Install the folder as a skill (for Claude Code, `.claude/skills/writing-skills/`), or give the assistant `SKILL.md` as a standing instruction file, and name the document type in each request: a paper, a report, a tutorial, an executive summary, a recommendation memo. Ask for the revision pass in `references/ai-check.md` before delivery: "Revise this draft under writing-skills as a STEM report, and run the revision pass." To reorder an existing essay without rewriting it: "Reorganize this essay under writing-skills; keep the body wording and give the move list." For a document of consequence, ask a separate session, one that did not write the draft, to run the independent check pass against the source material, and adjudicate its findings before delivery.

## Use without an assistant

Draft first. Revise with the revision pass in `references/ai-check.md`, reading the rule each item cites.

## Scope

STEM denotes science, technology, engineering, and mathematics; SI denotes the International System of Units. The core governs all writing by default. `business.md` governs only when a business document is requested; in a mixed document, technical sections follow the core and non-technical sections follow `business.md`.

## Sharing

Copy and adapt the package freely. Keep `references/evidence.md` with it: the limits stated there are part of the rules, and a copy without them overstates what the rules rest on.
