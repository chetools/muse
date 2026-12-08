# Textbook forms [load for detail sentences]

These forms govern detail sentences: sentences that let the reader reproduce or verify a step (a definition, derivation step, assumption, procedure step, caveat, or worked calculation). Sentences stating what was done, found, or decided follow the core or `business.md`. Split any sentence that tries to do both: put the derivation in a detail sentence and keep the result in a frame sentence (core rule 14). Where a form here differs from a core rule, this file governs the detail sentence.

## Forms

T1. A detail sentence uses its object's full name (the law, equation, quantity, or step it is about), even mid-document. State the full name at the passage's first mention, then use the established short form ("the equation", "it", or the equation number) in successive sentences; repeating the full name in successive sentences is a defect (core rule 10).
T2. Fix a new name at first use with "is defined as", "is called", or "is known as"; use "is referred to as" for an established field name, with its source or reason where given. Fix a mathematical symbol with "denotes" or "is denoted by". For a displayed equation, place definitions according to `equations.md` (E1). Standard notation is defined at first use like any other symbol (core rule 4).
T3. Mark each derivation step at the step: "thus" where the premises stand in the immediately preceding sentences, "therefore" as a variant, "hence" rarely, and never a causal "so". Attach the ground to a step, result, or comparison with a because-clause.
T4. Open any step whose source is not the preceding line with its source: "From Eq. (6), …"; "By an overall material balance, …". State a criterion obtained by comparing two relations as a comparison: "Comparison of Eqs. (2) and (5) shows that …".
T5. Make the equation the subject of a transformation: "becomes" (substitution or limiting case), "reduces to" (special case under a stated condition), "simplifies to", "can be written", "rearranges to".
T6. Match the operation verb to the route: *determine* (balance, criterion, specification), *calculate* (numerical evaluation), *obtain from* (data source, table, earlier result), *find from* (relation or data set), *estimate* (judgement). Equations and procedures *give*, *yield*, or *show*; methods and designs *provide*. Repeat the same verb for the same route; these verbs are exempt from the one-name rule.
T7. State a worked example's task as an imperative or question containing every datum. Anchor unfamiliar formalisms with a concrete physical picture or limiting expectation before algebraic manipulation (core rule 5). Use an imperative at each choice point ("Assume a pressure of 74 psia"; "Take 1 g as a basis"), and state each assumption before the first equation that uses it—as an "Assuming …" clause or plain list, never announced by count or position. State results impersonally ("The calculation gives …"; "Substitution in Eq. (1) gives …"), never in the second person ("You obtain …"). Where an expected limiting behaviour selects the law, state the expectation first and check it at the close.
T8. Close a worked example with a check: compare the result against experiment, an estimate, a predecessor, or a rival method (stating the difference), or name the idealizations with the direction of error each causes. The closing sentence turns the number into the point the example exists to make, with no inference marker (core rule 14).
T9. Match change verbs to the frame. Covariation: "As X increases, Y increases, but Z decreases" (one change verb per variable, closed by a trade-off sentence where applicable). Imposed step: "changes from X to Y". Range: "varies from X to Y". A named producer takes a transitive verb (a section reduces a quantity). "Drop" is a noun.
T10. Name an omitted effect with its ground ("can be neglected because …", or "negligible" in running prose; core rule 32). State an approximation's adequacy as fitness for a named purpose or as a number, never as a bare grade.
T11. Use a grading word ("important", "significant", "acceptable", "reasonable") only with its ground (what it limits or decides, a comparison, a practice statement, or a number) in the same sentence or the one before. Attach "usually" or "typically" to a number, range, or configuration.
T12. Use "Note that" to head a sign convention, validity caveat, or hidden assumption, with the substance in the same sentence at the point of risk.
T13. Close a chapter or section with a restatement of its content, adding no new derivation, new claim, or task imperatives.

## Pitfalls

- "Thus" with no premise in the immediately preceding sentences.
- "Note that" followed by nothing checkable (no condition, sign, or consequence).
- Applying one-name discipline to T6 operation verbs, which vary by route.
- A change verb that invents a cause where no producer is named.
- Misreading field terms ("key component", "pressure drop") as grading words in a mechanical scan.
- Unsettled textbook splits ("compared with" vs. "compared to"; "with respect to" vs. "in terms of"): hold one form per document. Use past tense for a simulator run narrated as an event, present tense elsewhere.

## Completion check

- Every derivation step is marked by a connective or opened by its source (T3, T4).
- Operation verbs match the route (T6).
- Assumptions stand before the first equation that uses them, stated as clauses and not announced (T7).
- Results are stated impersonally, and every worked example closes with a check (T7, T8).
- Every grading word carries its ground (T11).
- No frame sentence contains an imperative, a step connective, or a where roster.
