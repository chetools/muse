# Linde ASU page — flow records for the v33 revision (project record; not on the page)

Locked 2026-12-03, before drafting, per the chemical-process WASM page skill §1 item 4 and §2A.
Revision scope: v32 → v33. No change to the model, design basis, sheet, numbers, equations or citations.

## Audience contract

- Reader first served: a bachelor of science (BS) student in chemical engineering who has completed material and energy balances and an introductory thermodynamics course.
- Floor: the student above who has not yet taken a separations course; no concept of rectification, vapour–liquid equilibrium beyond boiling points, or cryogenics is assumed before the page introduces it.
- Working band: the same student part-way through a separations course; can read a process flow diagram (PFD), follow a component balance, and use a logarithm and an integral.
- Ceiling: the instructor assigning the page; judges whether the sequence teaches, whether every quantity used is defined before use, and whether the page can be assigned without supplementary explanation of order or basis.
- Starting knowledge assumed: component balances, mole fractions, ideal-gas law, logarithms, the meaning of pressure, temperature and flow rate in SI units.

## Panel map (reading sequence; panel order unchanged from v32)

| Step | Panel | Question it answers | Question it hands to the next panel |
|---|---|---|---|
| 0 | Landing (new in v33) | What is this plant, why does it matter, what does it cost in outline, what hazard governs it, and what does the calculation show on the design basis? | What are the five results the page demonstrates, and how are they derived? |
| 1 | Theory | What does the model compute, from which balances and relations, and what are the five key points? | What happens when the inputs move away from the design basis? |
| 2 | App | What do the balances, power and cost become across the full input ranges, sweeps and interpretations? | How is the calculated plant actually arranged, unit by unit? |
| 3 | Process | How does the sheet arrange the units, in diagram order, and where does each stream change phase? | What do the scale, energy and cost amount to in money and market terms? |
| 4 | Economics | What are the production scale, energy consumption, capital cost and trade-offs in quantitative terms? | What can go wrong, and which hazards govern operation and design in full? |
| 5 | Safety | What are the hazards in full, and which codes and industry guidance govern them? | How is every number on the page computed, in code the reader can run and edit? |
| 6 | Code | How do the model, walkthrough and notebook compute the page's results? | Which published sources stand behind the facts, relations and data used? |
| 7 | References | Which source supports each cited claim, and where can it be checked? | (Sequence closes; the reader returns to any panel by its fragment.) |

Notes: the tab bar order and the default panel are unchanged from v32, as instructed for this revision; the reading sequence above is the sequence the landing states and every panel transition enforces. The App is met twice: the guided first look in the landing (design basis only, one named input) and the App panel in depth (full ranges, capacity sweep, feasibility interpretation). Economics and Safety are each met twice on the same split: qualitative in the landing, quantitative and full in their panels.

## Prerequisite ledger (first introduction → later uses)

| Concept / symbol / value | First introduced | Later uses |
|---|---|---|
| Air separation unit (ASU); cryogenic rectification in plain terms | Landing, paragraph 1 | Theory Introduction; Process overview |
| Products: oxygen, nitrogen, crude argon and their uses | Landing, paragraph 1 | Theory Introduction; Process Products and battery limits; Economics |
| Qualitative economics: power as largest operating cost; capital cost per tonne falling with scale | Landing, paragraph 2 | Theory Key points 2 and 5 and cost derivation; Economics panel (quantitative) |
| Principal hazard stated qualitatively: oxygen enrichment makes ordinarily non-flammable materials burn; governs materials and cleaning choices | Landing, paragraph 3 | Safety panel, Oxygen enrichment and materials compatibility (full treatment) |
| Whole-process picture: compress, purify, cool, expand, distil in coupled columns, products return through the main heat exchanger | Landing, paragraph 4 | Theory Introduction with Fig. T0 (diagram map, in depth); Process panel unit by unit |
| Design basis: feed flow rate 1000 kmol/h (kmol/h defined in landing), contained oxygen 151.8 t/d, total power 1582 kW, specific power 250.2 kWh/t, unit cost 61.8 USD/t in 2018 dollars | Landing, guided first look (values as stated in Theory Key points at v32) | Theory Key points and worked examples; App default run; Code walkthrough anchor |
| Guided first-look input: oxygen recovery, defined in the landing as the fraction of the feed oxygen that leaves in the oxygen product; change 0.943 to 0.97; effect: contained oxygen 151.8 → 156.1 t/d, specific power falls | Landing, guided first look | Theory Key point 1 (same change, with full balance consequences); App panel in depth |
| Minimum work of separation; second-law efficiency; specific power; unit cost; saturation temperature estimate (definitions) | Theory, Key points preamble | Theory derivations; App outputs; Economics |
| Feed flow rate F (kmol/h); recoveries R_O2, R_N2, R_Ar; purities x_O2 (mol percent) | Theory, Component balances | Theory worked examples; App inputs; Code listings |
| Compressor power P_MAC (kW); total power P (kW); isothermal efficiency | Theory, Compressor power section | Theory worked example; App; Economics energy section |
| Minimum work W_min (kW); second-law efficiency (dimensionless) | Theory, Minimum work section | App cards; Conclusion |
| Capital cost C (USD); capacity exponent 0.70; capital recovery factor | Theory, Capital cost section | App sweep chart; Economics capital cost |
| Stream numbers, phases, unit tags (C-101, E-101, V-101, E-102, X-101, T-101, E-103, T-102, T-103, E-105, subcoolers, valves) | Theory Introduction (Fig. T0 map, flow order) and Process overview | Process unit sections; hover data; Economics and Safety mentions |
| Sample basis label for sheet stream values (basis 1000 kmol/h feed air) | Process panel caption (unchanged) and Theory worked example rounding note | Process sections; Code anchor check |

## Decision log

Filled per traversal under §2A triage; see the Traversals section appended during the v33 build.

## Traversal 1 (2026-12-03) — three blind readers on the built v33 page

Readers: floor student, working-band student, professor; each given the built page text alone, in reading order.

### Accepted (all verified against src/asu_model.py, the sole source of truth for numbers)
- A1 Nitrogen recovery default: Theory 0.638 vs model DEFAULTS 0.573 (v31 change never carried into Theory). Fixes: preamble default, Key point 4 start value and gaseous nitrogen rate 337.0 → 302.6 t/d (model value at 0.573; the 449.0 t/d end value at 0.85 was already model-correct).
- A2 Waste definition: Theory "feed minus the three product flow rates" vs model five product streams. Waste oxygen at defaults 9.0 → 8.2 kmol/h; at oxygen recovery 0.97, 3.3 → 2.6 kmol/h; both-recoveries-1.0 waste components −2.6/−4.4 → −51.1/−5.4 kmol/h (all recomputed from the model).
- A3 Liquid products absent from Theory: the two liquid inputs, the oxygen gas/liquid split and the liquid nitrogen stream are now described in the Component balances section, the demonstration input list and the minimum-work product sum (six streams).
- A4 Saturation pressure basis: 97.4 K at 600 kPa (discharge; Key point 2, App, Code) vs 96.4 K at 560 kPa (column; saturation section, Fig. T1) — both model/source-correct at their own pressures; defect was the missing reconciliation. One reconciling sentence added; Validation wording corrected so it does not claim the model runs at 560 kPa.
- A5 Fig. P8 caption: "Stream 7 enters … after throttling in VLV-101" contradicts the section text and the sheet (stream 7 enters T-101 directly; VLV-101 throttles rich liquid to stream 17). Caption corrected in build_page.py.
- A6 Symbol $P$ in walkthrough Step 4 used for compressor power; Theory defines $P$ as total power and $P_{MAC}$ as compressor power. Step 4 corrected to $P_{MAC}$.
- A7 Code citation: asu_model.py saturation comment cited latent-heat data as [39]; [39] is the exchange-rate source, the data source is [40]. Comment corrected.
- A8 Use before introduction: "rectification" and "dew point" used in the Theory Introduction before their Process-panel explanation. Plain definitions added at first use in Theory; the full physical treatment remains in Process, as §2 of the skill directs.
- A9 Repetition without added depth: Theory Introduction paragraph 2 and Process overview paragraph 1 restated the new landing's economics and product uses at the same depth. Both trimmed; the landing now carries those statements once.
- A10 Term used undefined: "perlite" in Safety. Gloss added at first use.

### Rejected (with reason)
- R1 "References panel is empty" (floor reader): extraction artefact of the text file given to that reader; the built page carries all 44 entries (build citation check; the other two readers read the entries). Not a page defect.
- R2 "Default plant sits below the pressure swing adsorption threshold, undercutting the sizing task" (professor): the page states the threshold and the trade-off explicitly in the App and Economics panels; the design basis is a labelled sample basis for teaching. A stated trade-off is not an inconsistency.
- R3 "Compressor discharge states 175 °C (sheet sample) vs 367 K stage estimate unreconciled" (professor): sheet values are labelled sample values; the Process text already states the stage calculation is not separate machines/states on the drawing. No basis inconsistency proven; numbers unchanged per the revision constraint.
- R4 "Key points state results before derivations" (floor, professor): the panel form of §2 — key points are the roadmap, each derived in the sections that follow within the same panel. Not a defect.
- R5 "Code panel assumes Python literacy" (floor): the Code panel is the last panel and the page's model is Python throughout; the walkthrough explains each step in prose. Outside the audience contract's floor for the Code panel.
- R6 "Walkthrough Step 8 names only the negative nitrogen component" (professor): Step 8 does not claim exclusivity; with A2 corrected, Theory and Code agree that both components are negative at recoveries of 1.0.
- R7 "App opens with a raw input list before the Task" (working band): the calculation-panel layout (inputs left, results right) is a standing rule; the Task heading follows in the results column. Not a flow defect.
- R8 Safety/Economics "detail jumps" (MAC table, business models) (floor, working band): both panels are the full-treatment end of the gradient by design (§2A split: qualitative early, full later); values are cited limits and defined contract terms. Not defects.
- R9 "Electricity share denominator defined only in Code" (professor): Economics states both denominators in its own sentences. Not a defect.
- R10 "52 megawatts stated without working" (working band): the inputs stand in the same sentence's context (5000 t/d, 250 kWh/t); Economics is not the worked-example panel. Not a material defect.
- R11 "Turbine refrigeration unexplained in the landing" (floor): the landing is qualitative by design (§2A); the mechanism is treated in Process. The landing states the effect only, as specified.
- R12 "GOX/GAN defined after Fig. P0 discussion begins" (floor): the working-band reader found the terms defined in the Process overview before use; the template caption paragraph does not use them. Not a defect.

## Writing-loop addendum (user correction, 2026-12-03) — condescension defect class

Added at the user's direction, binding on this revision: "condescending explanation of what the reader already knows" is an explicit defect class in BOTH the writing loop and the §2A traversal for this page. It is the progression pass's second flag class (explaining what the assumed reader already knows) applied at the audience contract's floor: a BS chemical engineering student is assumed to know what oxygen, nitrogen and argon are used for, that air is a mixture of gases, and the ordinary vocabulary of mixtures; text that explains such matter at school level, or that uses a coined non-field term where the field term exists ("unmix/unmixing" for separation/separating), is a material defect in either loop. The user's originating finding: the passage "Customers buy the components apart because each does a job the mixture cannot. Oxygen supports combustion and oxidation, in steelmaking..." and the "unmix" formulation, present since v19.

Writing-loop invariants for v33 (locked before the writing readers ran): all numbers, equations, citations and the design basis of the §2A triage stand unchanged; the mandatory corrections are (i) every "unmix/unmixing" instance removed, field terms used; (ii) the elementary catalogue of component uses removed as an opening explanation from the landing and the Process overview; relevance pitched as industrial scale and separation at purity and scale. Loops and outcomes are logged below as they complete.

## §2A Traversal 2 (regression, on the post-triage build) — outcome

The regression reader confirmed every Traversal-1 accepted fix (recoveries, waste definition and values, saturation bases distinguished, symbols, transitions all present, no repetition without added depth, no moved section). It reported four remaining material defects, all caption/comment class, verified by the coordinator against the sheet text and the model code and ACCEPTED for correction in the writing-loop writer pass:
- T2-1 Code, Listing 1 comment: "the decrease, feed minus products, of the mixing sum" reverses the sign of Theory Eq. (12) and of the code itself (products minus feed). Comment to be corrected in asu_model.py.
- T2-2 Fig. P5 caption: assigns E-103 to Fig. P8; Fig. P8 is the pressure column T-101 and the condenser/reboiler section carries no figure. Caption to be corrected.
- T2-3 Fig. P3 caption: "begins on stream 3 from the C-101 compressor" contradicts Fig. P2 and the section text (stream 4 at the purification inlet). Caption to be corrected.
- T2-4 Fig. P10 caption: routes VLV-102's outlet to the E-105 condenser; its outlet is stream 14 to the low-pressure column. Caption to be corrected.
Minor (not material): Economics transition promises Safety "beginning with the oxygen-enrichment hazard" while Safety opens with the hazard inventory; the transition wording will be aligned in the same pass.
Because the user's writing-loop correction then superseded the sequence, the final §2A traversal is re-run on the post-writing-loop build (see below).

## Writing loop, Pass 1 (2026-12-03) — readers, triage, brief

Readers (blind, full page text, JSON diagnostics per the iterative-loop wrapper, with Condescension and Field_Terminology as explicit classes): floor student ISSUES_FOUND, working-band student ISSUES_FOUND, professor ISSUES_FOUND. Blind comprehension was complete and accurate for all three personas (core claim, steps and limits restated correctly), so no comprehension edits arose.

Accepted into the edit brief: (W1) landing paragraph 1 — delete the component-uses catalogue, the "unmixes" verb and the liquids-distillation analogy; relevance pitched at scale and purity. (W2) Process overview paragraph 1 — delete the "air is already a mixture of the products / unmix it" restatement. (W3) Process overview paragraph 2 — "Unmixing air is difficult" rewritten on the field term separation; "mixed molecule by molecule" deleted; the approximate 78/21/1 composition clause deleted (exact fractions stand in Theory and on the sheet). (W4) "contained oxygen" defined at first use in the landing. (W5) Safety oxygen-enrichment opening compressed to one clause. (W6) The four Traversal-2 caption/comment corrections and the Economics→Safety transition alignment. (W7) Theory Introduction: "the arrangement shown on the diagram in the Process panel" corrected to Fig. T0, which stands in the Theory panel itself.

Rejected (decision log, oscillation guard): removal of the one-clause definitions of rectification, dew point and reflux (professor and working-band Floor_Violation items) — the locked audience contract floor is balances and introductory thermodynamics with no separations course, so those terms are not floor knowledge; the floor governs definitions, and each gloss is a single parenthetical at first use. The entropy-of-mixing phrase in Key point 4 — the key points are the §2 roadmap and the sum is derived later in the same panel. The declared deferral of physical explanation to Process — directed by the process skill §2 and accepted at §2A triage. The landing zoom-whiplash items — the guided first look with design-basis values is mandated by the §2A landing specification. Further saturation-pressure reconciliation beyond the saturation section — decided at A4. The PSA item was a Nitpick, dropped under the loop rules.

## Writing loop, Pass 2 and regression (2026-12-03)

Pass-2 readers on the revised text: professor PASS (no issues), working-band PASS (no issues), floor ISSUES_FOUND with one Friction — "rectifying it" in the new landing paragraph is used before its Theory definition. Accepted: the landing sentence now reads "for distillation in coupled columns"; the term rectification is introduced, with its one-clause definition, in Theory. Fresh-writer repair applied and rebuilt.

Regression verifier (prior vs revised draft, invariants + decision log): three regressions found, all verified by the coordinator and accepted for patch:
- G1 Landing: "product purities of 99 mol percent and above" contradicts the crude argon purity of 90.0 mol percent in the design basis. Patch: qualify to oxygen and nitrogen at 99 mol percent and above, crude argon at 90 mol percent.
- G2 Safety opening: "ordinarily slow-burning materials" narrows the prior scope (materials that burn slowly, or not at all, in ordinary air). Patch restores the un-narrowed scope within the compressed form.
- G3 Fig. P5 caption: "the condenser/reboiler section follows it in the text" is wrong — the E-103 section precedes the subcoolers and low-pressure column sections. Patch states the condenser/reboiler has no figure of its own and names its actual position.
Deterministic gate: lint_prose.py and check_draft.py exit 0 on all panel sources; candidate flags adjudicated (the i/k symbol flags are definitions present in prose in forms the checker does not match; all predate this pass).

## §2A Traversal 3 (final text after the writing loop) — triage

Floor, working-band and professor readers on the post-writing-loop text, each briefed with the condescension class. Accepted:
- Q1 Landing contradiction (working band): "The products leave through the same large heat exchanger" — the two liquid products leave cold without passing through it (Process, Products and battery limits). Landing corrected to the gaseous products, with the liquids stated to leave cold to storage.
- Q2 Pressure stations unreconciled (all three readers): one sentence added in the Process compressor section — sample basis stream 3 at 625 kPa, stream 4 at 600 kPa, stream 5 at 590 kPa, stream 6 at 568 kPa, column at approximately 560 kPa; the model's 600/560 kPa are the same two stations at rounded values. All values from the sheet's stream table.
- Q3 Minimum work not numerically reproduced (floor, working band, professor): bridge sentence (second law: least work = ambient temperature × entropy increase) and the worked example now states the mixing sums computed from the model — feed −564.0 kmol/h, products and waste −77.4 kmol/h, increase 486.6 kmol/h giving 330 kW.
- Q4 Code Step 5 (professor): "from feed to products" omitted waste from the sum the code computes — corrected to "the product and waste streams"; and the difference of the discharge-pressure nitrogen estimate and the 130 kPa oxygen estimate was called "the driving force available to the main condenser/reboiler", contradicting the Theory/Process operating difference (3.7 K pure-component at 560/130 kPa, 1–2 K operating) — corrected to state the two estimates stand at different pressures and the exchanger difference is evaluated at the column pressures in Theory.
- Q5 Waste identity (professor): Theory balance section now states the model's waste stream is stream 19 of the diagram (waste nitrogen), its computed total 291.2 kmol/h differing from the diagram's 290 kmol/h by the renormalisation of the feed composition (the pre-existing difference recorded at v31).
- Q6 Fig. P9 (professor): caption "takes the vapour from 0.40 to 0.71" misstated the tie line — corrected to a liquid of 0.40 to a vapour of 0.71; the T-101 text now states the lenses are drawn at 130 kPa because the low-pressure column makes the final separation and the lens widths there set its contact count.
- Q7 App forward reference (floor, working band, professor): "pressure swing adsorption" in the App sweep note now carries a one-clause gloss, with the full treatment in Economics.
Rejected: the deferral of physical explanation to Process (all three readers, third raising) — directed by the process skill §2, declared in Theory's Scope, and the panel form's standing structure; the Process overview opening sentences as condescension (working band) — a panel's opening restatement of its subject and a load-bearing premise (no liquid phase at ordinary temperatures motivates the cryogenic range), not the uses catalogue the user directed removed; Economics same-depth repetition of the unit-cost split — the panel adds project points, contract models and sourced ranges, and restates the split as the denominator basis for its own percentages; App opening form (controls before Task prose) — the standing calculation-panel layout.
After this patch, a fresh regression traversal (Traversal 4, the §2A regression step) re-reads the whole page.

## §2A Regression re-traversal (on the Q-patch build)

Professor regression reader: NO MATERIAL DEFECT (all numbers, captions, transitions, saturation bases and pressure stations confirmed consistent). Floor regression reader: three findings. Accepted: (S1) Key point 2's sentence "Discharge pressure also sets the nitrogen saturation temperature at which the main condenser/reboiler operates" conflates the discharge station with the column station — reworded so the discharge pressure fixes the pressure level of the pressure column, and with it the saturation temperature at the column pressure. (S2) "Two liquid products" (landing Q1 patch and the Process Products section) omits the crude argon product, stream 27, which is also liquid (sheet phase legend: streams 25–27 all liquid) — both passages corrected to name all three liquid products, and the landing's "directly to storage" narrowed to the Process panel's own statement. Rejected: (S3) the mixing sums are "asserted with no breakdown" — the worked example states both sums, their increase (486.6 kmol/h) and the full arithmetic to 330 kW; the sums are intermediate values of Eq. (12) applied to the component flows the App table and Code listing state, as other worked examples state intermediates. Not a material defect.
