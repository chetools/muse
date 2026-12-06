# PFD-102 Revision 11 — compliance record (2026-12-06)

Change: Revision 11 arises from the PFD iterative loop run of
2026-12-06 on Revision 10 (run directory
~/workspace/linde-pfd-loop-2026-12-06/). The supplied process result
for the loop's invariants lock was this sheet's own design basis as
recorded in compliance-record-v10.md together with the stream data
in build_pfd_v10.py. Nothing was published; the page under page/ was
not edited.

## Gauge decision

The loop was run. Precondition met: topology and stream values
locked in the supplied process result. Grounds: 15 equipment items
and 31 streams; recycle and detour features, an exchanger network,
and template groups with internal streams leaving and returning;
the sheet is published on a GitHub Pages page; prior single-pass
misses on sheets of this type.

## Invariants as locked

15 equipment items (F-101, C-101, E-101, V-101, E-102, X-101, T-101,
E-103, T-102, E-104, E-106, VLV-101, VLV-102, T-103, E-105) and the
31-stream topology and values of Revision 10, on a 1000 kmol/h air
basis, labelled sample values on the sheet. Simplicity budget: the
stream 6 split, the waste-nitrogen detour (continuation pairs
WN1–WN3), the rich-liquid detour (RL1–RL2), the E-103 condensate
split, the argon condensate split, and the stream 30 sump takeoff
are each justified; cooling water to E-101 is the only external
utility. Full text: supplied-process-result.md in the run directory
(v11 state: supplied-process-result-v11.md).

## Skeleton audit

Topology Critic on the provisional extraction: PASS, no issues.
The invariants were then locked.

## Sheet changes (Revision 10 → Revision 11)

Stream values and topology:
- New stream 32: 400 kmol/h, −178 °C, 555 kPa, 97.0/2.0/1.0 mol %
  nitrogen/oxygen/argon, Liquid — the E-103 condensate segment from
  E-103 to the stream 31 takeoff junction. In Revision 10 that
  segment was labelled stream 11 at 350 kmol/h while also carrying
  the 50 kmol/h stream 31 takeoff, so no table stream carried the
  segment's 400 kmol/h and the condensate split did not close.
  Stream 11 is now the junction-to-E-104 segment (350 kmol/h,
  values unchanged). Stream count 31 → 32; the stream table is set
  as two blocks of 16 rows; the phase note's all-liquid list gains
  stream 32 (19 all vapour, 12 all liquid, 2 two-phase).
- Stream 10 pressure 560 → 555 kPa; stream 12 pressure 550 →
  555 kPa (the reflux entered T-101 against a 10 kPa adverse
  difference with no pump).
- Stream 24 pressure 124 → 120 kPa (the reflux entered T-103
  against a 4 kPa adverse difference).
- Streams 21, 22, 23 temperature 20 → 15 °C (the E-102 hot-end
  approach was 0 K against stream 5 at 20 °C; it is now 5 K).
- Stream 15 temperature −174 → −173 °C (bubble point of the
  59/40/1 mol % mixture at 558 kPa is −173.36 °C by CoolProp; the
  displayed value is 0.4 K subcooled).

Routing and geometry:
- Stream 11's vertical moved from x = 1165 to x = 1185 drawing
  units; the stream 31 takeoff junction dot moved to (1185, 310);
  stream 32's diamond sits on its horizontal at (1157, 420), and
  stream 11's diamond on-segment at (1206, 150).
- E-105 raised 20 units; its rich-liquid inlet stub at y = 125
  units clears stream 13's line at y = 150 units by 25 units.
- Stream 25 rerouted at y = 125 units with a downward arrowhead at
  (1560, 168); stream 26's arrowhead moved (1495, 200) →
  (1460, 200), clear of its diamond; stream 29's arrowhead moved
  (1210, 390) → (1210, 360), clear of stream 30's line; new
  arrowheads on stream 32's vertical (1185, 360), stream 30's
  takeoff horizontal (1150, 383), and stream 7's vertical
  (895, 450); diamond 28 moved (1200, 285) → (1250, 285), clear of
  the rerouted stream 11/32 vertical; the E-105 top stub shortened
  to end at y = 90 units, its arrowhead removed (it touched the
  cold-box dashed border at y = 85 units).

Labels, tags and notes (no equipment tag text and no product label
text changed):
- E-104 tag moved (1218, 262) → (1220, 130), beside its glyph;
  E-105 tag at (1412, 178); T-102 tag and name moved west
  (x = 1050 → 940), clear of the stream 17 stubs.
- "Crude argon" at (1545, 160), anchor end; "Liquid nitrogen"
  (1545, 530) → (1545, 545) and "Liquid oxygen" (1545, 600) →
  (1545, 615), each 25 units above its own line.
- Detour stub labels made explicit with host stream numbers:
  "19 to E-104" (992, 208); "Stream 19 from E-106" (895, 182);
  "19 return" (972, 712); "Stream 19 from E-104" (972, 784);
  "Stream 19 to E-106" (1262, 108); "From stream 19" (1262, 190),
  unchanged; "Stream 17 to E-105" (938, 240); "Stream 17 from
  E-105" (968, 215); "From stream 17" (1350, 140); "Stream 17
  return" (1395, 98).
- Sheet note now reads "Waste nitrogen (stream 19) cools E-104,
  then E-106." The stream-phases note now names each two-phase
  stream with its valve: stream 14, the outlet of throttling valve
  VLV-102, and stream 17, the outlet of throttling valve VLV-101.
- Title strip: Revision 11. The builder exports the hover data to
  streams_hover-v11.json (32 streams); the page still reads the
  Revision 10 streams_hover.json, so publishing Revision 11
  requires a page-side update.

## Quality scores (Revision 11, deterministic battery)

Crossings 10; bends total 19, maximum 2; total routed length
7576.7 drawing units; minimum parallel spacing 25 units
(6.25 mm at final scale); connectivity audit C1–C10: 0 defects;
rendered gap check: 0 defects over 20 connections. All 16 unit and
overall balances close on displayed values, including the new
condensate split [10]→[32,12] and [32]→[11,31].

## Loop record

Per-cycle critic status and finding counts:
- Cycle 1: Topology ISSUES_FOUND (1 Material, accepted); Process
  ISSUES_FOUND (2 Material accepted, 1 Friction upgraded to
  Material and accepted, 1 Friction accepted in part, 1 Material
  rejected); Routing PASS; Cold Reader ISSUES_FOUND (1 Material
  accepted, legibility items accepted); Visual ISSUES_FOUND
  (legibility and spacing items accepted, 1 item rejected).
- Cycle 2: Topology PASS; Routing PASS; Process ISSUES_FOUND
  (1 Material, accepted — stream 15 to −173 °C); Cold Reader
  ISSUES_FOUND (2 Material rejected as factual errors, 2 rejected
  in demand and accepted in part as label wording, Frictions
  rejected or already fixed); Visual ISSUES_FOUND (1 Blocker
  rejected, the remaining items accepted and fixed).
- Cycle 3: Topology PASS; Routing PASS; Process ISSUES_FOUND
  (2 Material, both rejected — one stale brief value, one Task
  Owner extraction error in the pass order, corrected in the
  invariants); Cold Reader not a pass (6 Material, all rejected on
  measured or primary-source evidence); Visual PASS WITH FRICTION
  (2 Friction accepted and fixed, 1 Friction rejected on
  measurement, 2 Nitpicks dropped).
- Regression pass: PASS (battery re-run clean; topology re-derived
  with no mismatch; accepted fixes 1–13 each confirmed present,
  none reverted; all 32 streams traced).
- Simplicity pass: 2 Friction findings, both rejected (a
  zero-length junction node in the re-derived geometry, which
  renders nothing; and the streams 29/30 double crossing,
  pre-existing since Revision 10 and fixed by the equipment
  placement).
- Stopping rule: 3 cycles (the maximum). No Material or Friction
  finding stands accepted-but-unfixed or unresolved. The strict
  form of the rule — a fresh cycle returning no Material and no
  Friction finding at all — was not met, because the Cold Reader
  re-raises each cycle the objection to continuation pairs, which
  Section 9.11 of the skill sanctions; that objection is answered
  by the specification, not by a sheet change.

The full decision log, with the evidence and rationale for every
accepted and rejected finding, is decision-log.md in the run
directory.

## Final Cold Reader trace list (Regression Verifier, Revision 11)

1: Feed terminal → F-101. 2: F-101 → C-101. 3: C-101 → E-101.
4: E-101 → V-101. 5: V-101 → E-102. 6: E-102 → split point.
7: Split point → T-101. 8: Split point → X-101. 9: X-101 → T-102.
10: T-101 overhead → E-103. 11: Junction on the stream 32 path →
E-104. 12: E-103 → T-101 (reflux). 13: E-104 → VLV-102.
14: VLV-102 → T-102. 15: T-101 bottoms → E-106. 16: E-106 →
VLV-101. 17: VLV-101 → T-102, with a detour branch through the
E-105 cooling pass (pairs RL1, RL2) returning to stream 17.
18: T-102 sump, through the E-103 reboiler side → E-102.
19: T-102 upper side outlet → E-102, with a detour through the
E-104 cooling pass and then the E-106 cooling pass (pairs WN1,
WN2, WN3) returning to stream 19. 20: T-102 overhead → E-102.
21: E-102 → gaseous oxygen terminal. 22: E-102 → waste nitrogen
terminal. 23: E-102 → gaseous nitrogen terminal. 24: T-103
overhead → E-105. 25: E-105 → junction. 26: Junction → T-103
(reflux). 27: Junction → crude argon terminal. 28: T-102 side
draw → T-103. 29: T-103 bottoms → T-102. 30: Junction on the
T-102 sump bottoms bridge → liquid oxygen terminal. 31: Junction
on the stream 32 path → liquid nitrogen terminal. 32: E-103 →
junction (splitting to streams 11 and 31). Flagged as untraceable:
none.

## Files

- build_pfd_v11.py; linde-asu-pfd-v11.svg; linde-asu-pfd-v11.pdf;
  linde-asu-pfd-v11.png; streams_hover-v11.json — in this folder.
- SHA-256: SVG 8de5ebbeda207b6440471aa226d8a6da78a40ee1b3f3992eeaff343a6a5ba72c;
  PDF 0441ba91d018e2f29197b3480dfebb13b35e4aa8a8e97caec553de8d6b30939a;
  PNG 4f15c196a9b4ea90350625772319b2b4f83538c28fb93b62869297817029fbf5.
