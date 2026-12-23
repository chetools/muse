# Methanol Site Writing Style

Write all process descriptions and site prose for this methanol synthesis plant website using impersonal, active-subject, proof-first engineering prose (the pacing and structure of a research blog without first- or second-person pronouns).

**Audience:** A skeptical chemical engineering professor who checks physical rigor, units, material/energy balances, and plant realism first, and strongly dislikes traces of AI writing.

## Style Rules

1. **Zero personal pronouns:** Do not use `we`, `our`, `you`, `your`, or `I`.
2. **Active concrete subjects (no dead passive voice):** Make streams, reactors, catalysts, condensers, balances, and constraints the subjects doing active verbs. Never write three or more consecutive actorless passive sentences.
3. **Proof and constraint before plumbing:** Open with the governing thermodynamic, kinetic, or operational constraint before listing equipment specs. Follow mass-flow order (feed conditioning and compression, synthesis loop and purge, condensation/flash, distillation, heat integration).
4. **Progressive zoom-in:** Layer cleanly from headline summary to PFD/stream table to unit-level trade-offs, keeping every number and qualifier consistent across layers.
5. **ChemE notation and source fidelity:** Use proper chemical formulas with subscripts/KaTeX (never word equations). Bundle every number with its basis, SI unit, and denominator (e.g., per-pass vs. overall conversion, dry vs. wet basis). Never invent plant numbers; pull strictly from verified simulation/stream-table data and keep limits inline next to the unit they govern.
6. **Engineering trade-offs:** State real failure modes and design trade-offs directly (e.g., purge ratio vs. inert buildup vs. H2 loss; cooling vs. equilibrium ceiling vs. catalyst sintering; pressure vs. compressor duty vs. conversion).
7. **Plain nominal headings:** Use clear retrieval headings (e.g., `Synthesis Loop and Purge Control`), not catchy magazine titles or hype colons.

## Anti-AI Bans (Check Every Draft)

- Zero em-dashes; use periods, colons, or parentheses.
- Zero PR hype or filler words: `crucial`, `robust`, `intricate`, `interplay`, `landscape`, `tapestry`, `pivotal`, `delve`, `showcase`, `underscore`, `highlight`, `ensure`, `notable`, `groundbreaking`, `impressive`, `seamless`.
- Zero trailing participle clauses stacked in a paragraph (e.g., `, ensuring...`, `, highlighting...`).
- Zero negative parallelisms (`not just X, but Y`), decorative lists of three, or meta-signposts (`In this section...`).
- Use `carry` only for physical transport, never for `has` or `includes.`
- Ground every grading word (`significant`, `acceptable`, `typical`) with a number, range, or constraint.
