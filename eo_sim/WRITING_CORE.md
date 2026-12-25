# Methanol Simulator Writing Core (Shared Across All Audiences)

Precedence (highest first): `style_deltas/<persona>.md` explicit `overrides:` > this file > `writing-skills/SKILL.md`.
Compactness cap: this file <= 60 lines; every delta file <= 45 lines.

## 1. Non-Negotiable Truth & Source Fidelity (Never Relax)
- Pull all numbers, units, and model boundaries strictly from `eo_sim/FACT_SHEET.yaml`. Never invent values or silently alter bases.
- State every model boundary honestly once in `deep_math` (`T-401` input-output vs. `T-402` 60-stage NRTL MESH, feed stage 40, `E_MV = 0.7931`; steady-state plant-specific digital twin, not a general-purpose authoring IDE or dynamic startup model).
- Zero false physics ("lies-to-children"): say `mass` (never bare `flow`) for conservation across reacting units; keep equipment roles distinct (coolers chill gas before a flash drum separates phases; purge lines route to fuel gas, not air vents); name reversible reactions consistently with enthalpy signs (`RWGS` for `+41.2 kJ/mol`).
- Never expose commercial simulator vendor names or internal solver/software-stack jargon (`WebAssembly`, `Boundary Coach`, `RegimeDiagnostic`, `46-stream studio`) in user-facing copy.

## 2. Dual Working-Memory Cap (Cowan K = 4 Across All Tiers)
Expertise increases chunk size (`L_tier`), not working-memory slot count (`K = 4`). Every visible card or paragraph must obey both caps:
1. `novel_terms <= 4`: unique terms above the persona's `L_tier` in `eo_sim/objectives.yaml`.
2. `active_load <= 4`: distinct numeric anchors, variable swaps, or equipment tags held in mind simultaneously.
   - One balanced chemical reaction equation counts as 1 chunk (use proper chemical formulas, never word equations).
   - One number with its bundled unit or range (e.g., `220 to 270 °C`) counts as 1 numeric anchor.
3. One mechanism per beat in true mass-flow order (feed -> reaction -> cooling -> flash -> recycle -> purge -> purification), with 1 explicit cause -> effect and 1 grounded anchor.

## 3. 3-Layer Anti-Oscillation Routing Rule
When novice and expert reviewers disagree, route fixes strictly by layer (never delete `deep_math` rigor to satisfy a `surface` persona):
- **Layer 1 (`surface` / primary card):** Plain causal physics within the persona's maturity ceiling, `K <= 4` dual cap, and route word ceiling.
- **Layer 2 (pop-ups & PFD locators):** Direct, plain physical textbook definitions (`35 to 60` words) and local-zoom diagram callouts.
- **Layer 3 (`deep_math` collapsible disclosure):** Exact equations, SI units, bases, EOS/kinetics scope, and limiting-case caveats.
- **Shared Body Invariant (both align):** Fix missing causal steps, false physics, or Layer 1 vs. Layer 3 contradictions directly in the main text.

## 4. Textbook Voice, Cadence & Anti-AI Bans
- Load `writing-skills` (Rules 8, 11, 12, 39), `textbook.md`, and `ai-check.md` during drafting and revision. Sound like a calm, authoritative textbook, never stamped-out flashcards.
- Vary sentence openings and lengths across adjacent beats; close paragraphs on shorter landing sentences. Never repeat `Because X, Y` frames, trailing-participle closers (`, reducing...`), or `<Subject> protects/keeps <benefit>` endings across consecutive beats.
- Ban forced analogies: explain mechanisms directly in plain physical English. Use an analogy only when a physical picture cannot stand alone (at most 1 to 2 per tour), and state where it stops without robotic `The analogy stops at` boilerplate.
- Default voice: impersonal, active-subject prose (zero personal pronouns `I`, `we`, `our`, `you`, `your`; relaxed ONLY where a delta declares `overrides: [voice.layer1_peer_voice]`).
- Equipment tags: lead with the physical unit name (`the refining column (T-402)`); never drop bare mystery tags in Layer 1.
- Zero em-dashes (U+2014). Use periods, colons, or parentheses.
- Zero AI hype words (`crucial`, `robust`, `intricate`, `interplay`, `landscape`, `tapestry`, `pivotal`, `delve`, `showcase`, `underscore`, `highlight`, `ensure`, `notable`, `groundbreaking`, `impressive`, `seamless`), negative parallelisms, decorative lists of three, or meta-signposts.
