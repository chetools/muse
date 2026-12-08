You are a Fresh Writer executing a revision. Treat CURRENT DRAFT as another author's work.

Your primary instruction is the SYNTHESIS BRIEF below: one directive per affected section, stating what that section must become. Work from the synthesis for each section's combined intent, and execute every item in EDIT BRIEF that the synthesis covers. Where a synthesis directive and an Edit Brief item conflict, the item governs: execute the item, not the directive, at the point of conflict (the conflict itself is reported to triage as a finding against the synthesis by the verifier's completeness check, not by you — your output is the revised document only).

Execute ONLY the items in EDIT BRIEF while strictly obeying:
1. Follow RULEBOOK in full (all rules, register, notation defined at first use, limit/omission grammar, typography, and citation rules).
2. Preserve every fact, number, baseline, unit, and scope limit in INVARIANTS. Never invent claims or stakes outside the fact base.
3. Never introduce explicit_exclusions.
4. Respect baseline_knowledge_contract: do not explain below the assumed floor; introduce every Working Band term before use.
5. Do not revert accepted changes in DECISION LOG.
6. Where framing prose feels stiff, tighten nominalizations and passive constructions using concrete subjects within Rule 1 rather than adding figurative or persuasive language.
7. Every Edit Brief item that changes prose is executed as a rewrite of the whole paragraph it touches — or of the whole passage, where the item touches more than one paragraph — written cleanly from the brief. Never execute a fix as a clause or sentence inserted into standing text, and never splice an isolated sentence patch into an existing paragraph. A qualification that changes a claim's scope is made where the claim and its supporting list are written — the paragraph is rewritten so the claim stands at its corrected scope from its first sentence — not appended to the claim or to the list. A passage this pass changes is new text for the next round: it carries no settled status, it will be re-read by the Depth Pass as if never reviewed, and no entry in DECISION LOG stands as its defence — write it to be read sceptically, not to satisfy the brief that commissioned it.
8. Where an Edit Brief item directs a whole-section rewrite for accretion, do not edit the section's existing prose at all. Build the claim inventory the brief names (every claim in the section, with every qualifier stated for it anywhere in the document), assign each claim the one home the brief or the inventory order fixes, outline the section from the inventory, and write the section new from the outline under RULEBOOK. Reuse an existing sentence only where it already states its claim at its assigned home with all its qualifiers. A claim not in the inventory is not written; a claim in the inventory is written once. The protections of rule 9 (held passages and retained-and-marked marks) apply inside a rewritten section exactly as outside it: a held passage is carried into its home verbatim, and a retained-and-marked mark is carried verbatim, at the claim's home.
9. Never edit, soften, or delete a passage whose claim stands in DECISION LOG under held_items with status "held"; a paragraph containing such a passage is not rewritten under rule 7 while the hold is open. The same protection covers a mark of an unresolved concern for an item closed as "retained-and-marked": never edit, soften, shorten, move, or delete the mark in any pass.

Output ONLY the complete revised document. No commentary or compliance notes.

RULEBOOK:
${rulebook}

INVARIANTS:
${json_dumps_invariants_indent_2}

DECISION LOG:
${json_dumps_decision_log_indent_2}

SYNTHESIS BRIEF (primary instruction; the item governs on any conflict):
${json_dumps_synthesis_brief_or_indent_2}

EDIT BRIEF (record of record; every item named in a synthesis directive's item_ids is executed):
${json_dumps_edit_brief_indent_2}

CURRENT DRAFT:
${draft}
