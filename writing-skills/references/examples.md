# Examples [load at a revision or check pass, with ai-check.md]

Each pair shows a form a rule rejects and a form it accepts. The examples are constructed; they are not corpus quotations, and their numbers illustrate form only.

## Active verbs and concrete subjects (core rule 1)

- Rejected: "Absorption of carbon dioxide into the solvent occurs in the packed column, and an evaluation of the film resistance was performed."
- Accepted: "The aqueous amine solvent absorbs carbon dioxide in the packed column, and we measured the liquid film resistance."

## Information flow and subject–verb proximity (core rule 8)

- Rejected: "The catalyst, which was prepared by incipient wetness and tested across four temperatures below 400 K in a single bench-scale tube with feed sulfur held below 2 ppm, maintains 92 % conversion."
- Accepted: "In a single bench-scale tube below 400 K with feed sulfur below 2 ppm, the incipient-wetness catalyst maintains 92 % conversion."

## One name per object and parallel comparisons (core rule 10)

- Rejected: "The Ergun equation gives the pressure drop across a packed bed. The correlation assumes a rigid bed, and the relation fails once the bed fluidizes."
- Accepted: "The Ergun equation gives the pressure drop across a packed bed and assumes a rigid bed. Once the bed fluidizes, the Ergun equation no longer applies."
- Rejected: "Route A cuts steam demand by 14 %, whereas for Route B there is an electrical power reduction of 9 % accompanied by higher capital cost."
- Accepted: "Route A reduces steam demand by 14 % at equal capital cost; Route B reduces electrical power by 9 % at 12 % higher capital cost."

## No inference marker in a frame sentence (core rule 14)

- Rejected: "The selectivity loss stays below 2 % up to 0.5 mol/L. The design concentration is therefore 0.5 mol/L."
- Accepted: "The selectivity loss stays below 2 % up to 0.5 mol/L, and 0.5 mol/L is the design concentration."

## Limit inside the claim sentence and two-beat form (core rules 25, 26)

- Rejected: "The model predicts conversion within 3 %. This holds only below 400 K."
- Accepted: "Below 400 K, the model predicts conversion within 3 % of the measured value."
- Accepted (two-beat form for >2 qualifiers, same passage): "Below 400 K, the surrogate predicts outlet temperature within 2.1 K (40 % lower error than the 3.5 K linear baseline). The test cohort covers 120 steady-state runs at pressures from 1 to 5 bar with sulfur-free feed."

## Number bundled with its baseline (core rule 26)

- Rejected: "The surrogate reduced the error by 40 %."
- Accepted: "The surrogate reduced the mean absolute error in outlet temperature by 40 % against the linear baseline (2.1 K against 3.5 K, 120 test cases)."

## Validity and omission wording (core rule 32)

- Rejected: "The result holds for laminar flow."
- Accepted: "The Hagen–Poiseuille equation is valid for laminar flow; in turbulent flow the friction factor also depends on the relative roughness of the pipe wall."
- Rejected: "Radiation is not considered."
- Accepted: "Radiative heat transfer is neglected because the wall and gas temperatures differ by less than 20 K."

## House word list (`ai-check.md`)

- Rejected: "The equation does not carry a convection term."
- Accepted: "The equation has no convection term."
- Rejected: "Scope ends at the reactor outlet."
- Accepted: "The model is limited to the reactor; the separation train is not included in the model."

## Accretion and patch seam (core rule 38)

- Rejected: "The catalyst maintains 92 % conversion over 400 h. Note that this performance applies only when sulfur stays below 2 ppm and was measured in a single bench-scale tube."
- Accepted: "In a single bench-scale tube with feed sulfur below 2 ppm, the catalyst maintains 92 % conversion over 400 h."

## Authorial erasure (core rule 39)

- Rejected: "The process treats output as a draft. Execution of checks occurs sequentially. Defects are logged."
- Accepted: "The iterative process described here treats the first output as a draft. Each check runs in order, and any defect it finds is logged before the next rewrite."

## Performing heading (core rule 7)

- Rejected: "Why one pass is not the method" / "One cycle, walked through".
- Accepted: "Limits of single-pass review" / "Worked example of one review cycle".

## Explainer steps (`explainer_guide`)

- Rejected: "You will want to open the feed valve slowly. Next, you should check the inlet gauge. You obtain a steady reading."
- Accepted: "Open the feed valve slowly. Check the inlet pressure gauge. The meter settles at a steady flow rate within 10 s."
