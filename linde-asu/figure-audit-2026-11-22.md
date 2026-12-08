# Figure and viewer-reasonableness audit — Linde ASU page v25, sheet Revision 8

Date: 2026-11-22. Scope: the two standing rules directed for all
current WASM work — the viewer-reasonableness pass (Hard Rule 8)
and the clarifying-figures rule — applied to the Linde build before
its next publication. This record is project record only; it does
not appear on the page.

## A. Viewer-reasonableness pass

Sheet Revision 8 (linde-asu-pfd-v8), rendered regions inspected at
magnification: feed end (west), centre (columns and expander),
south (E-106 and stream table), argon end (east), and the full
sheet. Page v25 inspected at desktop (1500 px) and phone (390 px)
widths.

Findings: none blocking in any of the three classes.

- Absurd: no element out of proportion or misplaced. The Revision 8
  centre region reads in the order the streams flow.
- Confusing: no clipped fragments, colliding labels, or unexplained
  connections found in this pass; the connections and numbers were
  the subject of Revisions 4 to 8 and their records. Minor note:
  on a phone the full sheet is small; the Process panel's detail
  views carry the reading there, as designed.
- Unnecessary: no element identified whose removal loses nothing.
- The "Python runtime failed to load" line seen in the local
  screenshot is an artefact of the local file check (the sandbox
  cannot reach the runtime CDN); the served page is byte-identical
  to the build and the runtime loads there. Not a page defect.

## B. Figure inventory of the page

- Process flow diagram PFD-102 (sheet Revision 8): the page's one
  schematic. Every element traced end to end — pass trace
  (compliance record v4), flow trace of compositions, pressures
  and temperatures (record v7), number and arrow placement
  (record v8).
- App and Code panels: charts computed by the model (feed and
  product bars, balance verification, power, minimum work and
  saturation temperatures, costs, capacity sweep, limiting cases).
- Theory panel: text and displayed equations only. No schematic,
  no chart, no photograph anywhere on the page.

## C. Concepts explained in words only where a figure would clarify

1. **The condenser/reboiler coupling (strongest candidate).**
   Theory, "Saturation temperature at the condenser/reboiler
   pressures", and Process, "Main condenser/reboiler (E-103)":
   the whole double column rests on one fact — at the pressure
   column's pressure, nitrogen condenses a few kelvin above the
   temperature at which oxygen boils at the low-pressure column's
   pressure, so one exchanger can do both. It is currently carried
   by prose and one equation. Figure proposed: saturation
   temperature against pressure for nitrogen and for oxygen,
   computed from the page model's own Clausius–Clapeyron relation,
   with the two operating points marked (nitrogen condensing at
   555 kPa; oxygen boiling at 130 kPa) and the temperature
   difference between them. Every quantity in it is one the page
   already computes.
2. **The double column as one unit.** Theory's key points name
   the stacked columns and the streams that cross between them
   (streams 10, 12, 15 and 17); a reader meets the arrangement
   first inside the full flowsheet, among 13 units. Figure
   proposed: a small schematic of the two columns and E-103 only,
   with the crossing streams numbered as on the sheet. Second
   priority: the Process panel's detail view already isolates
   this region of the flowsheet.
3. **Considered and declined.** Main heat exchanger temperature
   profiles and column stage-by-stage profiles: the page's model
   computes neither, so either figure would be illustrative only
   and could disagree with the model's numbers. Not proposed,
   under the rule that a page's theory derives only what the page
   computes.

## D. Sources searched, and licence decisions for every image considered

Diagrams searched 2026-11-22. The strongest existing treatment is
Linde Engineering's brochure "Air separation plants: history and
technological progress" (assets.linde.com), whose figures show
the single and double column side by side and the vapour-pressure
curves of nitrogen and oxygen with the two column pressures and
the condenser/reboiler temperature difference of 1.4 K marked.
The proposed figures in C1 and C2 follow that treatment's
selection of what to draw, drawn as this page's own figures from
its own model values; the brochure is a cited source, not copied.

| Image | Source | Licence | Decision |
|---|---|---|---|
| Coldbox.JPG — distillation column of a cryogenic air separation plant (photograph, 3488 × 2616) | Wikimedia Commons, uploaded by Engineer09, 2009; used on Wikipedia's Air separation and Industrial gas articles | Creative Commons Attribution-Share Alike 3.0 Unported | Embedding permitted. Embed unmodified apart from scaling, credited with the licence link, in the Process panel beside the flowsheet. To be viewed and element-traced before embedding. |
| Linde brochure plant and fabrication photographs | Linde Engineering brochure (assets.linde.com) | © Linde, all rights reserved; no reuse licence | Do not embed. The brochure is cited as a source for the drawn figures. |
| Air separation plant at Leuna (photograph) | Essential Chemical Industry, "by kind permission of The Linde Group" | Permission limited to that site | Do not embed. |
| LOX80.JPG, GAN1800.jpg (plant photographs) | Wikimedia Commons via Wikipedia's Cryogenic gas plant article | Not verified in this audit | Not used. Verify on the Commons file page before any future use. |

## E. Status

Audit complete. No publication is blocked by Section A. The
additions in C1, C2 and D (Coldbox photograph) await the user's
choice; each is prepared as specified above and, if chosen, is
built, checked and published as page v26.

## F. Addendum (2026-11-22, later the same day): the audit's miss

The audit inventoried the figures the build contains and missed
the figures the prose specifies. The Process and Theory text
(writing-skill rewrite, page v19) describes six figures that the
build never delivered: Fig. P1 (the cold box photograph, Process
overview), Fig. P4 (purification arrangement), Fig. P6 (main heat
exchanger temperature profiles), Fig. P7 (temperature–entropy
paths of turbine and valve), Fig. P9 (the two equilibrium lenses)
and Fig. P11 (low-pressure column vapour profile), and Fig. T1
(Section C1 of this audit, independently identified there). Two of
the prose references (P4, P6) pointed at flowsheet crops of other
subjects in the built numbering. A figure audit must inventory
prose references as well as built figures; Section B is corrected
by this addendum.

Disposition: a parallel line of work in the standing clone is
building page v26 with all six Process figures, Fig. T1 and the
photograph (as Fig. P1, matching the prose), with rendered QA
shots for each figure; that build was in progress, uncommitted,
when this addendum was written, and this chat did not build or
publish against it. The one audit candidate not in that set is
C2, the double-column schematic (Fig. T2), which remains open.
