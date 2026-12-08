# Build log — steam ejector WASM page (v1)

Built 2026-11-18. Not pushed to GitHub, not published.

## Design basis (reproduced by the model)

Suction 2 kPa abs; dry gas 50 kg/h air; condensable vapour 100 kg/h
water; motive steam 0.8 MPa abs saturated; cooling water 25 °C;
3 stages; discharge 101.325 kPa abs; 8000 h/yr.

- Stage compression ratio 3.70; intermediate pressures 7.39 kPa,
  27.38 kPa.
- Stage entrainment ratios 1.856 / 2.245 / 2.723; stage motive steam
  278.3 / 205.2 / 151.6 kg/h.
- Total motive steam 635.2 kg/h (band 508–794 kg/h, ±25%).
- Stage condenser duties 231.3 / 173.5 / 118.8 kW; total 523.6 kW.
- Cooling water 45.1 m3/h; vent 51.4 kg/h; condensate 733.8 kg/h.
- Equipment USD 104,000; installed capital USD 166,400.
- Annual steam USD 152,443; annual cooling water USD 18,036;
  annual total USD 170,479; USD 0.142 per kg suction load.
- Nozzle diagnostic (first stage, ideal-gas limit): exit velocity
  1078 m/s, Mach 4.3, exit static temperature 100 K.

## Tests

`python3 -m pytest python/test_balance.py -q` — 11 passed in 0.17 s.
Includes overall mass closure, stage/condenser closure, steam
properties, validation errors, whole-range sweep (1215 runs over
suction pressure × dry gas × vapour × motive pressure × stages),
single-stage flagged case, five-stage low-Cr flagged case,
cold-water limit, economics design basis, nozzle diagnostic,
entrainment monotonicity. Both warning paths (correlation outside
range; condenser condensing nothing) are exercised by the sweep.

## Build checks (all passed at the final build)

- `build_page.py` exit 0; page written
  `dist/steam-ejector-v1.html` (4,327,268 bytes).
- Mathematics: 531 expressions extracted, 531 KaTeX elements in the
  page, 0 rendered KaTeX errors (the one `katex-error` string in the
  file is inside vendored KaTeX JavaScript, not rendered output).
- No `@@` placeholder remains; no literal `$...$` span holding a
  TeX command remains in panel HTML; no `[[...]]` token remains.
- Citations: cited keys {1,2,3,4,5,6,7,8} equal bibliography keys
  {1,2,3,4,5,6,7,8}; no orphans either way. The check caught two
  orphan entries ([7] White, [8] Smith) before the final build;
  both were cited in Theory (§T2, §T7, §T11) and the build then
  passed.
- Model listing in the Code panel is byte-identical to
  `python/balance.py` on disk (asserted in the builder).
- Prestart payload verified in the built file: all 17 keys present,
  total motive 635.2 kg/h, capital USD 166,400, annual USD 170,479,
  12-point suction-pressure sweep, 3 stage rows, warnings list.
- Tables computed from the model, never hand-typed: stage table
  (Process), capital table N=1–5 and sensitivity table 1/2/5 kPa ×
  20/30/40 USD/t (Economics).
- 26 `<details>` blocks on the page; 5 panel tables of contents
  (Process, Theory, Economics, Safety, Code); sheet SVG inlined;
  MoLab link and `?selftest=1` support present in the page.

## Notebook

`make_molab.py` generates `notebook/walkthrough_molab.py`
(25,382 bytes) from `python/walkthrough.py` STEPS. PEP 723 header
declares marimo, numpy, plotly; installer cell present; model
source inlined and verified by literal-eval round-trip against
`python/balance.py`. Verification (marimo not installed locally,
so cells were executed in order with a stubbed marimo module):
20 cells, design-basis values reproduced (total motive 635.2 kg/h,
stage-1 Ra 1.856, capital USD 166,400), step-8 anchor assertions
passed.

## Bugs found and fixed during this build

1. `build_page.py` inline-math extraction did not span line breaks:
   a four-line equation in Theory §T1 was left literal. Fixed by
   allowing multi-line spans (non-greedy, 600-character cap).
2. The literal-math check scanned the whole page including inlined
   Plotly/KaTeX JavaScript, which legitimately contains dollar
   signs. The check now scans panel HTML only.
3. The banned-phrase check likewise tripped on vendored JavaScript
   ("as requested" inside Plotly.js). It now scans panel and
   template text only.
4. `make_molab.py` counted comprehension variables (e.g. `p` in
   `[round(p, 2) for p in p_stage]`) as cell-level definitions,
   producing `return (cr_stage, overall_cr, p, p_stage,)` and a
   `NameError` at run time. Comprehension and lambda variables are
   now excluded from cell definitions and loads.

## Not verified (parent's steps)

- Browser QA: desktop/phone screenshots, sticky tab bar,
  precomputed display replaced by the first live Pyodide run,
  live Pyodide boot, `?selftest=1` in a real browser, auto-run and
  stale-note behaviour, chart rendering.
- Independent review (Tier 3) of the page, its numbers, and its
  figures.
- Published-page check (not pushed, not published).
- The MoLab notebook has not been opened in MoLab; the installer
  cell is untested there.

## v2 (2026-11-18) — fixes from independent review (Briefs A, B, C) and browser QA

All 20 adjudicated findings implemented; v1 file untouched
(`dist/steam-ejector-v1.html`, 4,327,268 bytes). New output
`dist/steam-ejector-v2.html` (4,386,590 bytes).

Model (`python/balance.py`, tests 11 → 14):

- `tsat_c` bisection bracket extended to −10 °C; `tsat_c(0.5 kPa)`
  now −2.59 °C (was 0.00 °C).
- `entrainment_ratio` warns when `T_ev <= 10 °C` (suction below
  about 1.22 kPa); the warning reaches the App warnings list and
  §T10 text.
- `run_model` gains `motive_scale` (default 1.0) and hot-well
  outputs: `leg_flows_kg_h`, `barometric_cw_kg_h`,
  `hot_well_overflow_kg_h`, `aftercondenser_cw_return_m3_h`,
  `cooling_water_in_kg_h`. Design basis: legs 20,259.1 and
  15,180.2 kg/h; overflow 35,595.2 kg/h; aftercondenser return
  10.23 m3/h; cooling-water in 45,091.1 kg/h; full balance
  45,876.3 = 45,876.3 kg/h.
- New `band_annual_costs()`: full re-runs with motive scaled
  0.8/1.25, duties and cooling water recomputed. Design basis:
  136,871 / 212,490 USD/yr (printed band values were 136,000 /
  209,000, from scaling the total only).
- `psat_kpa` docstring corrected: at 100 °C the low-temperature
  Antoine set gives 760.09 mmHg and the high-temperature set
  about 765 mmHg.
- Orphan `w` docstring removed (w is used nowhere).

Text corrections (all values recomputed from the model, not
hand-typed): §T5 area–Mach at k = 1.33 is 1.75 / 4.83 / 13.95 for
M = 2 / 3 / 4; §T8 shock p0,2/p0,1 ≈ 0.71 at M1 = 2; §T12 warmer
cooling water raises the attainable suction pressure; hot well at
atmospheric pressure with vent to atmosphere (the "vented back to
the suction of the third stage" claim removed); §T7 throat-entry
pressure renamed p_{m,2}; §T9 equal-ratio Lagrange proof replaced
by the near-optimal statement (grid optimum 1022.3 kg/h at
(3.91, 3.69, 3.51) against 1023.5 kg/h equal-ratio, about 0.1%
better, no condensation); §T10 worked check 1.85 (model 1.856),
motive 1.856 × 150 = 278 kg/h; §T11 worked check p_sat(30 °C) =
4.23 kPa, p1 = 7.40 kPa, vapour out 41.4 kg/h; Antoine T_sat list
17.6 / 40.1 / 67.1 / 99.8 / 170.7 / 188.1 °C; condenser-duty
approximations both named with net effect −11.3 / −0.8 / +5.1 kW
per stage, about 7 kW (1.3%) understated, about 240 USD/yr;
economics rounding uses ≈ or unrounded inputs (0.63518 × 8000 ×
30 = 152,443; 45.0911 × 8000 × 0.05 = 18,036); intermediate
pressure 7.40 kPa throughout; stage-2 R_a corrected 2.25 → 2.24
(model 2.2445); "Fig. E1/E2" relabelled Table E1/E2; "specific
steam consumption" defined (635.18/150 = 4.23 kg/kg).

Citation (fix 12): the 0.296 R_a-form correlation is re-cited to
El-Dessouky & Ettouney, Fundamentals of Salt Water Desalination
(Elsevier, 2002), new bibliography entry [9]
(ISBN 978-0-444-50810-2; Elsevier shop record verified by web
search). [1] is cited for w = 1/R_a and its W-form correlations,
with R² = 0.85/0.78 attached to those. Valid range stated as
R_a < 4, 100 ≤ p_m ≤ 3500 kPa, 1.81 ≤ C_r ≤ 6,
10 °C < T_ev < 500 °C. The C_r lower bound 1.81 is the value
stated in [9]; other secondary summaries state 1.89. [1]'s fit
range w ∈ [0.2, 1] (R_a ∈ [1, 5]) is stated; the page keeps the
conservative R_a > 4 warning. One secondary source reproducing
the book states diagram ranges w ≤ 10, conflicting with
w ∈ [0.2, 1] — not yet resolved against the book itself.

Near-misses stated in one sentence each: C_r 1.81 vs 1.89;
R_a ≤ 4 vs < 4 strictness (model warns only above 4); duty
exactly 0 in the no-condensation branch omits the small sensible
cooling of the discharge gas; T_ev < 500 °C cannot bind (at most
about 93 °C across the model range, at suction 30 kPa, N = 5,
stage 5); no independent-dataset comparison of the correlation
beyond the R² values in [1].

Sheet (`sheet.svg`): C-101 label 7.40 kPa; leg-flow labels
corrected to 20,259 and 15,180 kg/h (condensate parts shown);
aftercondenser cooling-water return drawn (10.23 m3/h); hot-well
vent arrow to atmosphere added.

Template (`template.html`): captions added to both App charts;
pressure-chart legend "Pressure" → "Stage pressures"; all tables
in scrollable `.tablewrap` wrappers (template stage table,
`build_page.py` markdown tables, Process stage table, economics
tables). Leg heights stated in Safety: 9.6 m at 7.40 kPa,
7.5 m at 27.38 kPa.

Verification (v2 build): pytest 14 passed; build exit 0 with
all internal checks passing (placeholders, citation mechanical
check cited == bibliography keys [1]–[9], KaTeX 566 rendered =
566 elements, listing byte-identity, prestart payload);
design-basis App central values unchanged (635.2 kg/h,
523.6 kW, 170,479 USD/yr, 3.70); v1 byte-identical
(sha256 273795f57bbd79f4d178d1a35260c75e02a582e458fd24ae2efab8722ba99792).
Browser QA of v2 is the parent's step, not done here.

Deviations from the adjudicated brief, for the parent's record:

- §T5 M = 2 area ratio printed as 1.75, not 1.74: independent
  recomputation gives 1.74529, which rounds to 1.75 at 2 d.p.
- §T9 grid optimum found at (3.91, 3.69, 3.51) with 0.115%
  improvement, against the brief's (4.0, 3.71, 3.41) and
  0.08–0.1%; the verified values are printed.
- §T11 duty deltas are −11.3 / −0.8 / +5.1 kW (net −7.05 kW,
  1.3%, about 240 USD/yr), against the brief's −11.3 / −1.4 /
  +4.6 kW (net −8.1 kW, 1.5%, about 270 USD/yr). The brief's
  stages 2–3 match a recomputation with the entering gas at
  T_sat(p_in); the printed values use the condenser outlet
  temperature 30 °C as the entering-gas temperature.
- Symbols-table footnote: velocity v is defined in the §T1 detail
  block, not in §T2 as the brief stated; the printed footnote
  gives the verified location.
- T_ev upper bound: the brief's "T_ev ≤ ~69 °C" is wrong for
  later stages; the verified maximum over the model range is
  about 93 °C, and that is what is printed.

## Publication (v4, 2026-11-18)

- Sources pushed to chetools/muse `main` under `steam-ejector/` (21 files):
  remote head d242299 (from 543bebc); compare shows 21 added files, all
  in scope; sampled blob SHAs match local hash-object values.
- Built page and MoLab notebook pushed to `gh-pages` under `steam-ejector/`:
  `steam-ejector/index.html` (= dist/steam-ejector-v4.html) and
  `steam-ejector/walkthrough_molab.py`; root `index.html` lists the page.
  Remote head c7ef02a (from 6d1fa14); compare shows exactly 3 files.
  Note: the root index.html edit was applied on a stale base; the remote
  had gained a skogestad-column-a entry, which was restored into the local
  copy before pushing (its `</li>` was closed in the process).
- Served bytes verified 2026-11-18: https://chetools.github.io/muse/steam-ejector/
  HTTP 200, 4,386,687 bytes, sha256 ca1959c1f2eb5dc2357f6e187cf96c86aa482c7b7292e6563b27c1f9aee43cb3,
  identical to dist/steam-ejector-v4.html; walkthrough_molab.py served
  29,355 bytes, sha256 7775512e195ef6aac384ab2f6f81fcaabdcad4254e4d4e3f622f7ce1629891c4,
  identical to notebook/walkthrough_molab.py.
- Published-page browser check 2026-11-18 ~07:17-07:20 EST: page loads,
  design basis reproduced live (635.2 kg/h, 523.6 kW, 170479 USD/yr),
  precomputed labels replaced by the live run, Theory tab renders,
  no errors or defects. Self-test: pass verified locally on the
  byte-identical file (window.SELFTEST, 635.179 kg/h, 523.558 kW); on the
  published page the live run reproduces the design basis and the Code tab
  states "Anchor checks passed", but no verdict string is rendered in the
  page UI (console only).
- Not verified: the MoLab notebook has not been opened in MoLab and its
  installer cell is untested there.

## v5 (2026-11-22) — teaching revision (not published)

Approved plan of 2026-11-22: intuition-first rewrite for a BS
chemical engineer learning from scratch. Model and design basis
unchanged; `python/test_balance.py` 14 passed; build exit 0
(placeholders, citation mechanical check cited == bibliography
[1]-[9], KaTeX 581 = 581, listing byte-identity, prestart payload).

- `text/process.md` 1,025 -> 3,746 words. New opening section
  "Follow the gas through the system" (job, suction load, motive
  steam, entrainment, non-condensable, staging, intercondenser
  load cut, hot well; every term defined in plain words at first
  use, plus a words list). Every subunit section rewritten as
  what enters / what happens inside and why / what leaves and
  where it goes. Barometric intercondensers traced stream by
  stream: direct contact, vapour condensing into the cooling
  water, dry gas passing on with saturation vapour at 30 °C,
  combined liquid down the barometric leg; leg height derived,
  h = Δp/(ρg) = 9.6 m at 7.40 kPa and 7.5 m at 27.38 kPa (model
  pressures 7.400/27.383 kPa; hydrostatic values recomputed).
  Surface aftercondenser: indirect, cooling water returns
  separately (10.23 m3/h), condensate recovered clean (155.9 kg/h).
- New section "Inside one stage" with Fig. P10, a schematic
  normalized pressure/velocity/temperature profile generated by
  `build_page.py` (`pvt_figure`): the double-choking figure was
  not present in the page sources (it existed only in the user's
  screenshot of 2026-11-22), so the figure was built from the
  screenshot's curve shapes — nozzle 0-22%, mixing 22-51%, throat
  51-65%, shock at 57%, diffuser 65-100% — and is captioned
  schematic. Zone-by-zone text: nozzle (P, T fall, V rises),
  mixing (momentum sharing), shock (V 56% -> 22% of maximum,
  T 38% -> 59%), diffuser (V traded for P); double-choking /
  critical, single-choking, and break modes defined in words.
- Sub-process diagrams added (skill §5): Figs. P2-P9 are cropped
  viewBox windows of sheet.svg embedded by `build_page.py`
  (`crop_figure`, CROP_WINDOWS). Windows placed from measured
  label bounding boxes (getBBox on every sheet text element);
  edges sit in the gaps between equipment boxes (vessel 30-140,
  E-101 210-290, C-101 330-410, E-102 470-550, C-102 590-670,
  E-103 730-810, C-103 850-930, hot well 300-660). Known
  least-bad trade-offs, verified on screenshots: stream labels
  cross window edges exactly as they cross box edges on the
  issued sheet; small tails of neighbouring name labels appear
  at two crop left edges; stage figures include a sliver of the
  following condenser, named in the caption.
- `text/theory.md`: all derivations retained in full; a
  plain-language intuition paragraph added at the head of each
  of T1-T14 (water aspirator as the T1 anchor). No symbol is
  used in the new paragraphs.
- `build_page.py`: VERSION v5; the sheet is now wrapped in a
  <figure> so the template's figure CSS constrains it — this
  fixes a phone-width overflow (document scroll width 976 px at
  390 px before, 375 px after, measured in Chromium).
- Verified numbers (text vs model at the design basis): stage
  discharges 428.3 / 296.7 / 207.3 kg/h; loads after condensers
  91.4 and 55.7 kg/h; condensed 336.9 / 241.0 / 155.9 kg/h;
  vapour carried on 41.4 / 5.7 / 1.4 kg/h; duties 231.3 / 173.5 /
  118.8 kW; cooling water 19.92 / 14.94 / 10.23 m3/h; leg flows
  20,259.1 / 15,180.2 kg/h; hot-well overflow 35,595.2 kg/h of
  which condensate 733.8 and barometric cooling water
  34,861.4 kg/h; saturation pressure at 30 °C 4.23 kPa; nozzle
  exit velocity order 1,000 m/s (model ideal-gas diagnostic
  1,078 m/s). All agree with the plan's quoted values.
- Browser check (local Chromium, file URL): Process and Theory
  rendered; all 10 figures screenshot-inspected at desktop
  width; phone width 390 px scroll width 375 px, no page errors.
  Element screenshots are partly overpainted by the sticky
  contents bar (harness artefact; bounding boxes verified).
- Not done (parent's steps): full Pyodide live-run QA,
  independent review, publication. dist/steam-ejector-v5.html
  built locally (4,473,280 bytes); v4 file untouched.

## v6 — delta-fix pass on the three independent reviews of v5 (2026-11-22, not published)

All twelve adjudicated findings applied; model and design basis
unchanged. Built dist/steam-ejector-v6.html (4,500,483 bytes);
v5 file untouched.

- text/process.md: full balance now enumerates the vent gas
  (51.4 kg/h) among the outflows; Products lists three delivered
  streams and no pure-condensate stream leaves the system.
  Both barometric intercondensers rewritten countercurrent:
  gas leaves the top saturated at 30 °C, mixed liquid leaves
  the bottom at 35 °C down the leg; hot well at about 35 °C
  (flow-weighted mean 35.0 °C). Barometric-leg height renamed
  H_leg. Specific enthalpy defined at first use as h = u + p*nu
  with the nu/v distinction stated. Aftercondenser condensate
  wording corrected (no boiler-quality claim). Figure-section
  shock percentages carry a schematic qualifier; stagnation
  defined isentropically and adiabatically; entropy pointer
  now points at the §T4 definition.
- text/theory.md: T12 over/underexpanded passage reversed to
  match §T5 (motive 600 kPa -> exit 1.5 kPa, overexpanded;
  1000 kPa -> 2.5 kPa, underexpanded). T9: unrealizable
  no-condensation optimum removed; no-condensation series
  recomputed from the correlation (loads 150 -> 428.3 ->
  1389.7 kg/h; motive 278.3 + 961.4 + 3784.2 = 5024.0 kg/h);
  ratio-split search for the actual condensing system (grid
  over intermediate pressures, model condenser balances)
  finds 630.1 kg/h at 7.63/24.64 kPa (ratios 3.82/3.23/4.11)
  against 635.2 kg/h for equal ratios — equal ratios
  near-optimal, stated with those numbers. T2 density wording
  "factor of more than forty". Five cross-references fixed
  (T1->T3, T3->T4 x2, T5->T12, T8->T12). Entropy defined in
  T4 (ds = dq_rev/T). Symbol collisions removed: streamline
  path length l in the T2 derivation; p_{s,0} renamed
  p_{ev,1} in T9/T13; Symbols table updated. T14 reframed as
  a consistency check that cannot detect a correlation or
  saturation-fit error.
- build_page.py: VERSION v6; PVT_CURVES V and T rescaled so
  each maximum is exactly 100.
- Sheet flag (not redrawn): sheet.svg labels the hot-well
  outlet "Condensate out 733.8 kg/h at about 30 °C", which
  contradicts the corrected text on both points (the stream
  is the mixed overflow; the temperature is about 35 °C).
  The generated stream table carries no temperatures.
- Verification: python/test_balance.py passes (exit 0);
  build_page.py passes all build checks (617 KaTeX elements,
  citation and placeholder assertions); browser render of v6
  in headless Chromium: page loads with no page errors,
  Process and Theory content present, document scroll width
  375 px at a 390 px viewport.

## v7 — sheet hot-well label correction (2026-11-22, not published)

Sheet-only correction closing the v6 sheet flag. Model, design
basis, and all panel text unchanged; v5 and v6 dist files
untouched (sha256 re-verified after the build).

- `sheet.svg`: the hot-well label "Condensate out 733.8 kg/h at
  about 30 °C" replaced by "Hot-well overflow 35,595.2 kg/h at
  about 35 °C", matching the v6 text (the stream leaving the
  hot well is the mixed overflow: 733.8 kg/h condensate plus
  34,861.4 kg/h barometric cooling water, at about 35 °C).
  No other sheet content changed (single-line diff); no
  equipment, stream line, or other label moved.
- Label fit (measured in Chromium, getBBox on the rendered
  sheet): new label bbox x 310.0–557.9, y 504–518 (width
  247.9 units, was 224.6), inside the hot-well box
  (x 300–660, y 470–530). Clearances: 10.0 units to the box
  left edge, 102.1 units to the box right edge and the outlet
  pipe at x = 660, 12 units to the box bottom edge, and the
  "V-101 Hot well" tag line above is unchanged (baseline
  separation 20 units, as before). No repositioning of the
  label was needed; x = 310, y = 515 and the start anchor are
  unchanged. Screenshot inspection of the hot-well region
  (shots/v7-hotwell-sheet.png from the sheet, and
  shots/v7-hotwell-page.png from the built page's Process
  panel at 1280 px width) shows the label legible, fully
  inside the box, and clear of the outlet pipe, the
  "Condensate" outlet label, and the vent arrow.
- `build_page.py`: VERSION v6 -> v7. Built
  dist/steam-ejector-v7.html (4,500,537 bytes); the new label
  appears in the built page (9 embedded sheet/crop copies)
  and the old label appears nowhere.
- Verification: python/test_balance.py 14 passed;
  build_page.py exit 0 with all build checks passing
  (617 KaTeX elements = 617 expressions, citation and
  placeholder assertions, listing byte-identity, prestart
  payload; design basis total motive steam 635.2 kg/h).
  Built page loads in headless Chromium with no page errors.
- Not published.

## v8 — final minor text fixes (2026-11-22, not published)

Four small text corrections only; model, design basis, and sheet
unchanged. Built dist/steam-ejector-v8.html (4,500,676 bytes);
v5–v7 dist files untouched (sha256 re-verified after the build).

- `text/process.md`, Hot well: flow-weighted-mean numerator
  35,439.4 -> 35,439.3 kg/h (the two leg flows, 20,259.1 +
  15,180.2 kg/h, sum to 35,439.3 kg/h; the mean stays 35.0 °C).
- `text/theory.md`, §T12: the two off-design modes are now named
  where they are described — "single-choking" where the shock
  reaching the mixing throat leaves only the motive nozzle
  choked and entrainment falls steeply as discharge pressure
  rises, and "break mode" where the stage has broken down —
  making the Process figure section's cross-reference to §T12
  true. T12 not restructured.
- `text/theory.md`, Symbols note: velocity $v$ and enthalpy $h$
  now stated to appear first in §T1 (not "the §T1 detail block").
- `text/theory.md`, §T4: stray article removed — "The One more
  definition is needed" -> "One more definition is needed".
- `build_page.py`: VERSION v7 -> v8.
- Verification: python/test_balance.py 14 passed; build_page.py
  exit 0 with all build checks passing (617 KaTeX elements =
  617 expressions, citation and placeholder assertions, listing
  byte-identity, prestart payload). Grep verification: "35,439.4"
  (plain and TeX forms) absent from text/process.md and from the
  built v8 page (KaTeX annotation reads 35{,}439.3); "single-
  choking" and "break mode" present in §T12 of text/theory.md
  and in the built page; the old Symbols-note wording and "The
  One more definition" absent from both source and built page.
- Not published.

## v9 — Theory-first restructure (2026-11-22)

- Panel order Theory; App; Process; Economics; Safety; Code;
  References; the page opens on Theory. Model, numbers, sheet,
  economics and safety content unchanged.
- `text/theory.md`: relevance passage, "Key points" (five
  numbered key points, each with a guided experiment whose
  numbers were verified against `python/balance.py` first),
  "How the demonstration is done" roadmap, and a closing
  "Conclusion and discussion". Derivations T1–T14 unchanged.
- `template.html`: App panel restructured — grouped parameters
  in a left column, results and charts right, App panel width
  min(1120px, 100vw-32px); one native popover guidance element
  per control group with an inline-section fallback; section
  deep links open their owning panel.
- `build_page.py`: VERSION v9; numbered-list support in
  md_to_html.
- Verification: test_balance.py 14 passed; build checks pass
  (622 KaTeX expressions); browser QA at desktop, 2560 px and
  390 px widths (shots/v9-*.png); live run verified through the
  local CDN mirror — SELFTEST pass, precomputed display replaced,
  auto-run on change reproduces the key point 1 figure
  (946.1 kg/h at two stages).

## v10 — side table of contents (2026-11-22)

- Layout only; no text, model, number, or panel-order changes.
- Every contents-bearing panel (Theory, Process, Economics,
  Safety, Code) now lays its contents out as a sticky,
  scrollable side column (240px, 32px gap) beside the reading
  column on wide screens (min-width 1100px); the reading
  column keeps its v9 width of 546px. On phones the Contents
  block sits above the text as before. A scrollspy script
  (IntersectionObserver) now sets aria-current on the current
  contents link. Full record: progress-v10.md.
- Verification: test_balance.py 14 passed; build checks pass
  (622 KaTeX expressions); browser QA at 1440px, 2560px and
  390px (shots/v10-*.png); live-run SELFTEST pass through the
  local CDN cache.

## v11 — header aligned with the full reading region (2026-11-22)

- Layout only; no text, model, number, or panel-order changes.
- Defect (user screenshot of v10): the header block (title,
  intro, runtime status, tab bar) was capped at the reading
  measure and lined up with the reading column alone, leaving
  the side contents hanging off-center to the left. Per
  AGENTS.md Hard Rule 13, header and tab bar now widen inside
  the min-width:1100px block to var(--measure) + 240px — the
  full reading region (contents column + gap + reading
  column) as one centered block. Reading column unchanged at
  546px. Full record: progress-v11.md.
- Verification: test_balance.py 14 passed; build checks pass
  (622 KaTeX expressions); measured header edges equal to the
  reading-region edges exactly at 2560px (863.5 / 1681.5) and
  1280px (223.5 / 1041.5); 390px scrollWidth 375, no sideways
  scroll (shots/v11-*.png); live-run SELFTEST pass through
  the local CDN cache.

## v12 — Theory framing wording fixes (2026-11-22)

- Text only (text/theory.md), from an independent review of
  the v9 Theory framing. No model, number, structure or
  layout changes. Full record: progress-v12.md.
- Key point 4 and the Conclusion now state the condenser
  equilibrium cap correctly (surviving vapour is the entering
  vapour or the equilibrium amount at the outlet temperature,
  whichever is smaller); the Key points preamble now excepts
  the motive steam pressure (MPa absolute, the App's unit)
  from the kPa statement; Key point 5's heading drops the
  "strongest" superlative; the Conclusion drops the
  cooling-water/suction-pressure cross-comparison; the
  uncertainty band is listed as its own metric card; the
  opening derivation claim is qualified for the cost
  relations (Economics panel).
- Verification: test_balance.py 14 passed; build checks pass
  (622 KaTeX expressions); live-run SELFTEST pass through
  the local CDN cache; desktop and 390px layout spot-checks
  unchanged (shots/v12-*.png).
- Published: main 0038dad pushed as remote head 8e6a60b
  (steam-ejector scope only, blob-verified); gh-pages
  a7a5052 -> 5ebf257 (only steam-ejector/index.html). Pages
  run completed/success; served bytes byte-identical to the
  v11 build (SHA-256 ca79038d…).

## v13 — Derivation display formatting (2026-11-22)

- Presentation only (text/theory.md, text/economics.md):
  every step relation in the collapsible derivation blocks
  now stands as a displayed equation on its own line, prose
  between steps, per the user's textbook-layout rule. 21 of
  26 detail blocks reformatted, 86 equations moved to
  display form; the TeX span multiset is identical before
  and after, so no mathematics changed. Full record:
  progress-v13.md.
- Verification: test_balance.py 14 passed; build checks
  pass (622 KaTeX expressions = 622 elements); SELFTEST
  pass on the local build (635.18 kg/h, 523.56 kW);
  document scroll width 375 px at 390 px; wide displays
  scroll inside their own strip under the template's
  existing .katex-display overflow rule (widest: the T1
  whole-stage balance, 674 px against the 516 px desktop
  column).
- Published: main 5c0aad9 pushed be83e33 -> 153d014
  (steam-ejector scope only, blob-verified); gh-pages
  e0ac0b6 -> cb8dac0 (only steam-ejector/index.html).
  Served bytes byte-identical to the v13 build (SHA-256
  4dc75fca…).

## v14 — Viewer-reasonableness audit and crop fix (2026-11-22)

- Every figure audited as a first-time viewer (absurd /
  confusing / unnecessary) at desktop and 390 px, against
  getBBox-measured sheet geometry. Crop windows rebuilt:
  stage windows now run past the next condenser's interior
  texts and condenser windows start past their ejector's
  labels, eliminating every sliced-text fragment found in
  v13 (Figs. P3-P8 all carried at least one). Fig. P8's
  window is cut at the condenser's left face (x 856): the
  incoming label ink ends at 856.05 and the interior ink
  starts at 856.00, a zero measured gap, so no rectangle
  shows label, unit name, and interior texts all whole;
  the caption states the cut and Fig. P7 shows the label.
- Scale: crop diagrams capped at 2.0x the full sheet's
  magnification (was 4.64-7.27x for the single-unit
  crops), centred, captions at full column width.
  Measured post-fix: P3-P8 all 2.00x vs Fig. P1.
- Captions now name every stream crossing a window edge.
- No sheet, text, number, or model change. Full record:
  progress-v14.md.
- Verification: test_balance.py 14 passed; build checks
  pass (622 KaTeX = 622); every figure re-inspected at
  desktop and 390 px, zero clipped fragments; phone
  scroll width 375 px; SELFTEST pass on the local build
  (635.18 kg/h, 523.56 kW).
- Published: main aed5610 pushed e2bec12 -> 175490a
  (steam-ejector scope only, 23 files, blob-verified);
  gh-pages c44ff8c -> 8ed9495 (only steam-ejector/index.html).
  Pages run completed/success; served bytes byte-identical
  to the v14 build (SHA-256 e662a7a1...).

## v15 — sheet revision r2: three sheet-level label defects fixed (2026-11-22)

Sheet redraw under PFD-SPEC-001, label placement only. The
issued sheet.svg (r1) is not overwritten: the new revision is
sheet-r2.svg, and build_page.py now reads sheet-r2.svg.
Topology, stream values, equipment, and layout structure are
unchanged — verified by graph comparison (all 32 geometry
elements byte-identical between r1 and r2; all 48 text strings
identical as a multiset; only the position/anchor attributes
of 10 text elements changed) and by balance closure on the
displayed values, which is the same proposition as r1 (7 of 9
unit/overall balances close exactly; E-102 discharge and the
hot-well overflow sit within the displayed rounding, 0.1 and
0.3 kg/h, the latter from the two integer leg labels).

The three defects, measured with getBBox before and after:

1. Discharge label tail vs next condenser's pressure text.
   Before: ink overlap 10.05 x 10 units at C-101 ("428.3 kg/h"
   x 292-348.05, y 217-231, against "7.40 kPa" from x 338),
   overlap 6.05 x 10 at C-102, a point touch at C-103
   (gap -0.05). Fix: each discharge label is right-aligned
   ending 9 units before its condenser face, raised to ink
   y 192-206. After: rectangular gaps 22.67 / 22.67 / 21.21
   units to the pressure texts; 9.00 units to the condenser
   face; 9.00 units to the ejector top edge.
2. Condenser name struck through by its leg/condensate line
   (line x 370 / 630 / 890 through name ink; distance 0).
   Fix: each name is right-aligned ending left of its line,
   baselines lowered to clear the ejector steam labels, and
   the "155.9 kg/h" label lowered 8 units for clearance.
   After: name ink ends 8.51 / 9.00 units (C-101), 8.51 /
   9.00 (C-102), 9.00 / 8.34 (C-103) left of the line; no
   line passes through any name text.
3. "207.3 kg/h" overlaying the E-103 outline tip (the slant
   from (810,215) passed through the label's first glyphs).
   Fixed by the defect-1 move: after, the label ink bottom
   (y 206) is 9.00 units above the slant's top corner.

Crop windows: every window re-measured against the r2 ink;
no edge changed. Each moved label is whole inside or whole
outside every window it meets (names' second lines end at
ink y 345, above the condenser windows' 365 bottom edge;
names' first lines now fall below the stage windows' 313
bottom edge and are excluded whole; the stage 3 discharge
label, ink ending x 841, is now excluded whole from Fig.
P8, whose caption already states that cut). The v14 scale
rule is unchanged (crops at 2.0x Fig. P1, capped, centred).

Three-class figure audit (Figs. P1-P10, desktop and 390 px,
screenshots in shots/v15-audit/): zero clipped fragments,
zero label collisions among the moved labels; the three
fixed locations inspected at full size on the new Fig. P1
(shots/v15-audit/fullsize-c101/c102/c103.png). Residual
sheet-level items measured on r2, all pre-existing in r1
and outside the three assigned defects, recorded for a
future sheet revision: the cooling-water drop at x 890
passes through the "g" glyph of the "Vent 51.4 kg/h" label
(glyph ink x 885-892.3, y 128-143); the motive-steam drop
at x 520 passes through the "/" glyph of the cooling-water
header text (glyph ink x 517.3-520.9, y 93-108); C-103
interior texts sit 7.81 / 6.00 units from the end of the
stage 3 discharge pipe; the "CW return 10.23 m3/h" label
sits 4.00 units above its return line.

Verification: test_balance.py 14 passed; build checks pass
(622 KaTeX = 622); phone scroll width 375 px at 390 px;
SELFTEST pass on the local build (635.18 kg/h, 523.56 kW).

- Published: main ce3322f pushed 9328204 -> be32335
  (steam-ejector scope only, 28 files, blob-verified);
  gh-pages 994e2b3 -> 194c590 (only steam-ejector/index.html).
  Pages run for 194c590 completed/success; served bytes
  byte-identical to the v15 build (4,527,858 bytes,
  SHA-256 7d398ddf...).

## v16 — sheet revision r3: the four v15 residuals fixed (2026-11-22)

Sheet redraw under PFD-SPEC-001, label placement only. The
issued sheet.svg (r1) and sheet-r2.svg (r2) are not
overwritten: the new revision is sheet-r3.svg, and
build_page.py now reads sheet-r3.svg. Topology, stream
values, equipment, and all text strings are unchanged —
verified by graph comparison (all 32 geometry elements
byte-identical between r2 and r3; no line was rerouted, so
nodes, edges, and ports are trivially the same; all 48 text
strings identical as a multiset; only the position/anchor
attributes of 14 text elements changed) and by balance
closure on the displayed values, which is the same
proposition as r1/r2 (7 of 9 unit/overall balances close
exactly; E-102 discharge and the hot-well overflow sit
within the displayed rounding, 0.1 and 0.3 kg/h).

The four residuals recorded at v15, measured with getBBox
(glyph-level where the defect was glyph-level) before and
after:

1. Cooling-water drop at x 890 through the "g" glyph of
   the "Vent 51.4 kg/h" label (glyph ink x 885-892.3,
   y 128-143; distance 0, a strike). Fix: the label is
   right-aligned ending at x 876 (ink x 772.88-876).
   After: 14.00 units clear of the x 890 lines; 15.65
   units from the vent pipe top; the sheet-wide
   line-through-glyph scan finds zero strikes.
2. Motive-steam drop at x 520 through the "/" glyph of
   the cooling-water header text (glyph ink x 517.3-520.9,
   y 93-108; distance 0, a strike). Fix: the header label
   is shifted left to start at x 270 (ink x 270-496.43),
   so it sits between the x 250 and x 520 drops. Label
   placement alone clears it, so no line was rerouted.
   After: 23.57 units from the label ink box to the
   x 520 drop; nearest glyph 23.67 units.
3. C-103 interior texts 7.81 / 6.00 units from the end of
   the stage 3 discharge pipe (and 6 units inside their
   own box outline). Fix: both texts moved from x 856 to
   x 860. After: 11.18 / 10.00 units from the pipe end;
   10 units inside the box outline.
4. "CW return 10.23 m3/h" label 4.00 units above its
   return line, and touching its own arrowhead (0.0).
   Fix: baseline raised from y 438 to y 427. After:
   15.00 units above the return line; 9.00 units from
   the arrowhead.

The full-sheet geometric scan was run on r3, not only at
the four locations. Further sub-8 clearances of the same
class (label placement) surfaced and were fixed in the
same pass: the three ejector tags sat 7.00 units above
their outlines (moved to baselines y 202 and x +6; after:
10.00); the "91.4 kg/h" and "55.7 kg/h" flow labels sat
0.62 units from the next ejector's outline (raised to
baseline y 203, the discharge-label row, the "150 kg/h"
label raised with them for a uniform row; after: 9.02);
the vessel readout "50 dry + 100 vap." sat 4.92 units
inside the vessel's right edge (the three vessel readouts
moved to x 38; after: 8.00 left, 8.92 right).

Scan result on r3: zero line-through-glyph strikes; zero
text-text overlaps; every text-to-glyph and text-to-line
clearance at or above 8 units. The scan's minimum
clearance is 8.00 units, occurring at the leg labels
against their leg lines (x 378 / 638 labels against the
x 370 / 630 legs), the intercondenser duty labels against
their inlet pipes, the "Vent 51.4 kg/h" label against the
cooling-water header line, and several interior readouts
sitting exactly 8 units inside their equipment outlines.
The minimum inter-unit text-to-text gap is 8.62 units
(E-102 tag against the "91.4 kg/h" label). Two measured
items are recorded as residuals, not fixed:

- Intra-unit line pitch: the two lines of one label or
  readout group sit 1-6 units apart (minimum 1.0, between
  the two lines of each condenser name). That is the
  sheet's lettering pitch, identical in r1, r2, and r3;
  the 8-unit rule governs clearance between a label and
  other objects, and re-pitching every label group is a
  re-typesetting outside this revision's scope.
- "Vent to atmosphere" sits 3.00 units above its own
  vent arrowhead (arrowhead apex y 426; label ink
  y 409-423). Label placement cannot clear it: the
  baseline would have to be at most y 415 for 8 units
  above the arrowhead and at least y 418 to stay 8 units
  below the leg readout ink ending at y 399 — an empty
  window. Clearing it requires moving the vent pipe or
  arrowhead geometry, which is outside a label-placement
  revision; recorded here for a future sheet revision.

Crop windows: every window re-measured against the r3
ink; no edge changed. A wholeness check over all 48 text
ink boxes against all eight windows finds no text
partially cut by any window (each moved label is whole
inside or whole outside every window it meets). The v14
scale rule is unchanged (crops at 2.0x Fig. P1, capped,
centred).

Three-class figure audit (Figs. P1-P10, desktop and
390 px, screenshots in shots/v16-audit/, the four fixed
locations at full size): zero clipped fragments, zero
strikes or collisions at the fixed locations; ABSURD —
no scale change, all crops remain at 2.00x; UNNECESSARY —
none found. Phone scroll width 375 px at 390 px.

Verification: test_balance.py 14 passed; build checks
pass (622 KaTeX = 622); SELFTEST pass on the local build
(635.18 kg/h, 523.56 kW).

- Published: main 9fb36f1 pushed 177742c -> c50fc39
  (steam-ejector scope only, 28 files, blob-verified);
  gh-pages 710715b -> f680bc0 (only steam-ejector/index.html).
  Pages run for f680bc0 completed/success; served bytes
  byte-identical to the v16 build (4,528,020 bytes,
  SHA-256 27e49fdd...).

## v17 — writing-skill prose rewrite (2026-11-22)

Prose rewrite of the Process, Theory, Economics and Safety
panels under the writing skill (rewrite programme). Model,
numbers, sheet and design basis unchanged. A previous build
run stopped on a formatting defect — the closing marker of
the detail block at theory.md line 617 stood at the end of a
paragraph line; fixed as formatting only (detail openings
and standalone closings in theory.md count 24 and 24).

- Verification: test_balance.py 14 passed; build checks pass
  (624 KaTeX = 624); browser QA at 1280, 2560 and 390 px,
  every panel screenshot-inspected (shots/v17-*.png), no
  absurd, confusing or unnecessary elements; header edges
  at 2560 px equal the reading-region edges exactly
  (863.5 / 1681.5); phone scroll width 375 px on every
  panel; precomputed display replaced in place by the first
  live run; auto-run reproduces 437.2 kg/h at 5 kPa and
  635.2 kg/h at the design basis; SELFTEST pass on the
  local build (635.18 kg/h, 523.56 kW).
- Published: main ccd64b7 pushed 13c241b -> 9402a3e
  (steam-ejector scope only, 23 files, compare checked);
  gh-pages 79c39ac pushed bcfd5eb -> 173cb0c (only
  steam-ejector/index.html). Pages run completed/success;
  served bytes byte-identical to the v17 build
  (4,560,375 bytes, SHA-256 a070a869...). Published-page
  SELFTEST not run in a browser: sandbox Chromium cannot
  reach the public internet; the verdict stands on the
  byte-identical local build.

## v18 — sheet revision r4: hot-well vent geometry (2026-11-22)

The last v16 residual is fixed. "Vent to atmosphere" sat
3.00 units above its own vent arrowhead on r3, and label
placement could not clear it: 8 units above the arrowhead
needed the baseline at most y 415, while 8 units below the
barometric-leg readout ink ending at y 399 needed it at
least y 418 — an empty window. Revision r4
(sheet-r4.svg, issued fresh; r1, r2 and r3 untouched)
makes one geometry change, to the vent pipe only: the
pipe is shortened by 8 units, so the arrowhead moves down
8 units (apex y 426 -> 434, base y 438 -> 446) and the
pipe runs y 446 -> 470 from the hot-well top. The label
does not move. The vent keeps its source (the V-101 top
port at (500, 470)), its destination (the atmosphere
terminal at the arrowhead), its upward arrow direction
and its orthogonal routing; no other element changes.

Measured on the issued files (getBBox ink, Chromium):

- Label to arrowhead apex: 3.00 -> 11.00 units.
- Label to leg readout ink ("336.9 kg/h condensate",
  ink y 385-399, x to 499.76): 10.00 units, unchanged —
  both clearances now sit in the 9-12 band.
- Full-sheet scan on r4 (all 48 texts, per-text ink, all
  lines, rects and polygons): zero line-through-text
  strikes; zero text-text overlaps; every text-to-object
  clearance at or above 8 units. The scan minimum is
  8.00 units, at the same locations as r3 (leg labels
  against their legs, duty labels against their inlet
  pipes, the Vent label against the cooling-water header
  line, interior readouts 8 inside their outlines); the
  inter-unit text-text minimum is 8.62 (E-102 tag against
  "91.4 kg/h"). Run on r3 first, the same scan reproduces
  the recorded r3 state exactly (3.00 at the vent, 8.00
  elsewhere), so the r4 result is measured against a
  validated instrument. The one remaining recorded item
  is the intra-unit lettering pitch (1-6 units between
  the lines of one label group, minimum 1.0), unchanged
  since r1 and outside the clearance rule's scope.
- Graph comparison r3 -> r4: 21 of 22 line elements and
  4 of 5 polygons byte-identical; the differing two are
  the vent pipe and its arrowhead (translated +8 in y,
  same shape). All 5 rects identical; all 48 text strings
  and positions identical — topology, ports, values and
  labels unchanged, so balance closure on displayed
  values is the r1-r3 proposition (7 of 9 close exactly;
  E-102 discharge 0.1 kg/h and hot-well overflow
  0.3 kg/h within displayed rounding per A5).
- Connectivity audit (PFD skill Sections 9.9-9.11,
  classes C1-C8, checker checks/connectivity_check.py
  with check_passes=True; declaration derived from the
  drawn geometry — ports are the points where drawn
  segments meet drawn glyph outlines, outlines are the
  drawn rect and polygon edges): 0 defects. The
  checker's planted-defect selftest passes 11 of 11.
- Crop windows: re-measured against the r4 ink; no edge
  changed (wholeness check over all 48 text ink boxes
  against all 8 windows: no text partially cut; the
  moved arrowhead, y 434-446, stays whole inside the
  hotwell window, y 405-545). Scale rule unchanged (2.0x).
- Three-class figure audit (Figs. P1-P10, desktop and
  390 px, shots/v18-audit/, the vent at full size in
  fullsize-vent.png): ABSURD — no scale or emphasis
  change; CONFUSING — zero fragments, zero collisions,
  the vent label now clear of its arrowhead and of the
  leg readout; UNNECESSARY — none found. Phone scroll
  width 375 px at 390 px.

Verification: test_balance.py 14 passed; build checks
pass (624 KaTeX = 624); SELFTEST pass on the local build
(635.18 kg/h, 523.56 kW), no page errors.

- Published: main 0a7c112 pushed ed98372 -> 2e99274
  (steam-ejector scope only, 25 files in the compare
  view, all in scope, blob-verified); gh-pages 6d743a8 ->
  16c2fd3 (only steam-ejector/index.html). Pages run for
  16c2fd3 completed (built); served bytes byte-identical
  to the v18 build (4,560,375 bytes, SHA-256 20c87b6c...).
  Published-page SELFTEST not run in a browser: sandbox
  Chromium cannot reach the public internet; the verdict
  stands on the byte-identical local build.

## v19 — Fig. P11: ejector cross-section (2026-11-22)

The page showed no figure of what a steam ejector itself
looks like: the sheet and its crops show ejectors as
flowsheet symbols and Fig. P10 shows profiles along a
stage, but the apparatus was never drawn. Fig. P11
remedies this under the clarifying-figures rule
(2026-11-22, as amended: real photographs and 3D cutaways
preferred where their licence permits use).

Research first (full record in progress-v19.md): the
section layout follows Spirax Sarco TI-P493-02 [10] and
Schutte & Koerting Bulletin 5E-H [11] (nozzle in the steam
chest, side suction entry, three-part construction —
nozzle / body / venturi tail), both added to References
and cited where the figure is introduced. Photograph and
cutaway candidates (Croll Reynolds, Spirax Sarco, Schutte
& Koerting, social-media renderings, Wikimedia Commons,
Kerr 1918) were each assessed for clarity and licence:
none satisfied both — manufacturer material carries no
reuse licence, Commons holds no industrial steam-jet
ejector image, and the public-domain 1918 halftones fail
the clarity standard. Fig. P11 is therefore the page's
own drawing, informed by those sources.

The figure (xsection_figure() in build_page.py):
longitudinal section on Fig. P10's axial scale — nozzle
0-22%, mixing 22-51%, throat 51-65%, diffuser 65-100%,
normal shock dashed at 57% — with an axial strip under
the section carrying the zone ticks, so the mapping to
Fig. P10 is read off the figure itself. Label boxes were
placed programmatically and checked pairwise (at least
8 units apart) and against the body outline before first
render; no leader crosses another leader and no line
passes through any text. Element trace (progress-v19.md):
every element is a part the text names — motive inlet,
converging-diverging nozzle, jet cone, suction chamber,
suction inlet, mixing chamber, throat, normal shock,
diffuser, discharge — and removing any one removes a
named part.

Placement: Fig. P11 in both panels (Theory has no figure
series of its own; renumbering P1-P10 was rejected, as
those numbers are cited throughout the text). Process,
at the first-stage ejector walk, introduced by two
sentences citing [10][11], before the Fig. P3 crop;
Theory section T5, after its first paragraph. One build
defect found and fixed during verification: the two
placements initially shared arrowhead marker IDs and the
Process copy's motive arrow did not paint; each placement
now carries unique marker IDs (ahMp/ahSp/ahXp and
ahMt/ahSt/ahXt, all present in the built file).

Verification: test_balance.py 14 passed; build checks
pass (624 KaTeX = 624); citations [10] and [11] resolve
and are listed; three-class audit of Fig. P11
(shots/v19-audit/, both placements, desktop and 390 px):
ABSURD — none, the section is the same width and
lettering size as Fig. P10's strip; CONFUSING — none
after the marker-ID fix, every label whole and every
leader traceable to one part; UNNECESSARY — none.
Phone scroll width 375 px at 390 px; SELFTEST pass on
the local build (635.18 kg/h, 523.56 kW), no page errors.

- Published: main 30dcf17 pushed 0be55c3 -> 21a86e7
  (steam-ejector scope only, 11 files in the compare
  view, all in scope, blob-verified); gh-pages b30f9fb ->
  6f0d57a (only steam-ejector/index.html). Pages run for
  6f0d57a completed (success); served bytes byte-identical
  to the v19 build (4,573,626 bytes, SHA-256 7e13def4...).
  Published-page SELFTEST not run in a browser: sandbox
  Chromium cannot reach the public internet; the verdict
  stands on the byte-identical local build.

## v20 — Panel reorder: Process first (2026-11-22)

Applies the standing process-page panel-order rule
(2026-11-22; Linde v15) to this page, the last process
page still in the Theory-first order. Panel order is
now Process, Theory, App, Economics, Safety, Code,
References, and a hash-less load opens on Process.
Changes are in template.html only: tab bar order with
aria-selected on Process, panel sections re-emitted in
the same DOM order (panel-process unhidden,
panel-theory hidden), the PANELS array, and the
default/fallback panel ("#theory" -> "#process",
showPanel("theory") -> showPanel("process")). No
section identifier, URL fragment, figure number, or
cross-reference changed.

Process introduction audit (progress-v20.md): plain
terms, characterised principle, and features/challenges
were already present in the System overview opening;
qualitative economics as motivation was missing and was
added to its first paragraph, qualitative only: a
machine with no moving parts is cheap to buy and cheap
to maintain, and nearly all of what it costs to run is
the motive steam itself, so steam consumption, not
purchase price, is what the design has to keep down.
Order-dependent wording audit: every cross-panel
reference in the texts is by panel name or section
number and stays true in the new order; no wording edit
was needed. Theory keeps its introduction, key points,
guided experiments, and closing discussion; only its
position changed.

Verification: test_balance.py 14 passed; build checks
pass (624 KaTeX = 624); hash-less landing on Process at
1280 px and 390 px; all seven panels reachable by tab
and by panel fragment; deep-link sample (two Process,
two Theory, one each App, Economics, Safety, Code)
lands in the v19 panel with the target at the top of
the reading area; header alignment re-measured —
863.5-1681.5 px at 2560 px and 223.5-1041.5 px at
1280 px, reading column 546 px, identical to v11;
side contents present (Process 13 links, Theory 19,
Economics 5, Safety 10); phone scroll width 375 px at
390 px; three-class audit (shots/v20-audit/) clean at
both widths; SELFTEST pass on the local build
(635.18 kg/h, 523.56 kW), no page errors.

- Published: main 951ab2e pushed 99708c3 -> 56f77ac
  (compare view: one commit, 9 files, all in
  steam-ejector/); gh-pages 8e00db9 -> a6b0b51 (compare
  view: only steam-ejector/index.html; walkthrough
  untouched). Pages run for a6b0b51 completed (success);
  served bytes byte-identical to the v20 build
  (4,573,907 bytes, SHA-256 7440c733...). Published-page
  SELFTEST not run in a browser: sandbox Chromium cannot
  reach the public internet; the verdict stands on the
  byte-identical local build.

## v21 — Fig. P10 redesign: real-unit profiles, double choking marked (2026-11-22)

The normalized P/V/T figure was replaced after the user's
finding that it showed neither real values nor the
double-choking mode. The new Fig. P10 repeats the Fig. P11
cross-section as a geometry strip on the shared axial scale
and stacks three real-unit panels below it: static pressure
in kPa abs (logarithmic, 1–1000), Mach number (0–5, dashed
M = 1 reference), static temperature in K (0–500). Curves
are schematic between anchor values computed from the model
and the Theory relations (anchor table and research record
in progress-v21.md; anchor check 14 of 14 within
tolerance): 800 kPa and 444 K at the inlet; 432 kPa, 381 K,
M = 1 at the nozzle throat; 2.0 kPa, M = 4.34, 100 K
(ideal-gas limit) at the nozzle exit; mixed M = 1.75 at
260 K from the §T7 balances; normal-shock jump at 57% to
6.7 kPa, 368 K, M = 0.62 (§T8 relations); recovery to the
model's stage-1 discharge, 7.40 kPa at 390 K. Both chokes
are marked with callouts above the strip — "Motive nozzle
choked" and "Mixing section choked" — and the shock keeps
its dashed line through the strip and all panels.

Text: the Process walk of the figure now defines the Mach
number at first use in the panel, walks both chokes, the
computed shock jumps, and the diffuser recovery in real
values; one sentence each added in Theory §T5 (throat state
marked on Fig. P10) and §T12 (Fig. P10 draws the
double-choked state). References gains [12] Eames,
Aphornratana & Haider (1995), DOI verified, cited at the
mixing-choke passage. Model unchanged.

Verification: anchor check PASS (14 of 14); test_balance.py
14 passed; build checks pass (625 KaTeX = 625); citation
check passes ([12] cited and listed); consistency with
Fig. P11 (same zones 0/22/51/65/100%, shock 57%, throat at
16%); three-class audit (shots/v21-audit/) — desktop PASS
on all classes; phone 390 px: labels whole, no collisions,
document scroll width 375 px, lettering small at full-column
width as recorded for Fig. P11, with every anchor value
carried in the caption text; SELFTEST pass on the local
build (635.18 kg/h, 523.56 kW), no page errors.

- Published: main 14b3461 pushed 6c4100a -> 28afebf
  (compare view: 9 files, all in steam-ejector/);
  gh-pages ac5188d -> d6a45e5 (compare view: only
  steam-ejector/index.html; walkthrough untouched).
  Pages run for d6a45e5 completed (built); served bytes
  byte-identical to the v21 build (4,582,573 bytes,
  SHA-256 f1a8f3b6...). Published-page SELFTEST not run
  in a browser: sandbox Chromium cannot reach the public
  internet; the verdict stands on the byte-identical
  local build.

## v22 — sheet revision r5: PFD iterative loop (2026-12-06)

The new PFD iterative loop was applied to the sheet. Gauge: direct
work first (single train, no recycle, one gauge criterion only), then
escalated when the rendered inspection found connectivity-class
defects the numeric battery had passed. Five blind critics, three
cycles. Sheet r5 (sheet-r5.svg; r1-r4 untouched) fixes, in order:
the three motive-steam drops extended to the ejector top edges
(they ended 105 units short, in open air); the aftercondenser
condensate leg routed through a steam trap into the hot well (it
ended blunt at y 430; the Process text already stated the trap
route and the hot-well balance already counted the flow); the
cooling-water return rerouted off the C-103 right edge down the
right margin to a downward terminal arrow (it ended in a
left-pointing arrowhead in open space, pointing at the hot well
the return never enters); the C-103 cooling-water drop moved off
the vent line's alignment (x 890 to 915); tags moved clear of the
extended drops, and drop 3 moved to x 745; drain labels gained
"total", the outlet gained its flow value and a terminal
arrowhead, and arrowheads were added on the main chain and the
drains. Two crossings (steam drops over the cooling-water header)
are recorded as justified: connectivity outranks the crossing
score. No stream value, tag, count, or phase changed, and no page
text changed: every fact the revised sheet states was already
stated in the Process text. build_page.py reads sheet-r5.svg;
VERSION v22. Full record: ~/workspace/ejector-pfd-loop-2026-12-06/
(compliance-record.md, decision-log.md, reports/).

## v24 — wall-pages Round 2C fix (2026-12-07)

From the Round 3A regression of v23 (wall-pages review): (1) the
Fig. P11 caption in build_page.py now defines "normal shock" at its
first use — a thin front perpendicular to the flow, across which a
stream moving faster than sound slows abruptly to below the speed of
sound while its pressure and temperature jump up — alongside the
double-choking definition already there; the same caption serves
the Process and Theory instances of the figure. (2) The Theory
Symbols first-use notes are scoped: the paragraph now states that
its locations are within the Theory panel, and records that ρ is
defined earlier in the Process panel (barometric-leg height
calculation, First barometric intercondenser section) and h earlier
in the Process panel (First stage ejector section); the specific-
volume note is scoped to the panel on the same basis.
Tests: pytest python/test_balance.py — 14 passed. Build: exit 0,
dist/steam-ejector-v24.html (4,596,130 bytes), 629 mathematics
expressions extracted and 629 KaTeX elements. Caption screenshot-
checked at 2560 px and 390 px (shots/v24-check/): no page-level
overflow (scroll widths 2545 / 375 px), no console or page errors.
Not published.
