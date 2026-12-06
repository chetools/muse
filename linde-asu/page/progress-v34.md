# Linde ASU page — progress v34 (2026-12-06)

Combined revision directed by the user on 2026-12-06: (A) PFD sheet Revision 11 from the PFD iterative loop, (B) the full v34 text proposal from the improved iterative writing loop plus the domain-rigor addendum, (C) the writing changes the sheet changes force. Proposal and addendum: ~/workspace/goals/linde-asu-educational-page/files/linde-asu-v34-proposal-2026-12-06.md and linde-asu-v34-domain-rigor-addendum-2026-12-06.md. PFD loop record: ~/workspace/linde-pfd-loop-2026-12-06/report.md; compliance record pfd/compliance-record-v11.md.

## Sheet Revision 11 (as received; SHA-256 verified against the loop report)
- New stream 32 (400 kmol/h, −178 °C, 555 kPa, 97.0/2.0/1.0 mol percent, liquid): the E-103 condensate segment to the stream 31 takeoff; stream 11 redefined as the junction-to-E-104 segment (values unchanged). Balances [10]→[32,12] and [32]→[11,31].
- Stream 10 pressure 560 → 555 kPa; stream 12 550 → 555 kPa; stream 24 124 → 120 kPa; stream 15 −174 → −173 °C; streams 21–23 20 → 15 °C (E-102 warm-end approach 0 → 5 K).
- Page build now reads linde-asu-pfd-v11.svg and streams_hover-v11.json (32 streams; build assertion updated 31 → 32).

## Sheet-driven writing changes (beyond the proposal)
- Stream count 31 → 32 in the Process overview.
- E-103 passage rewritten: stream 10 condenses to stream 32 out; the 600 kmol/h condensate divides at the outlet into reflux stream 12 (200) and stream 32 (400), and stream 32 divides at the junction into the stream 31 product (50) and stream 11 (350) to E-104. Numbers checked against the v11 stream table.
- Stream phases: the all-liquid list gains stream 32; the phase sentence for the condenser/reboiler outlet rewritten (streams 32 and 12, then stream 32 dividing); the two-phase sentence aligned to the report wording (stream 14, the outlet of VLV-102, and stream 17, the outlet of VLV-101).
- MHE section: products leave 5 K below the entering air (streams 21–23 at 15 °C against 20 °C in); the actual warm-end approach is stated as 5 K; the 3 K / 24 kW loss estimate is now labelled a stated hypothetical slip, in the text and in the Fig. P6 passage. Fig. P6 regenerated (make_figures.py): products out at 288 K, approach annotation 5 K, 293 K against 288 K; caption in build_page.py corrected to 5 K.
- Subcoolers section: the waste-nitrogen pass order now carries the tags (E-104 first, E-106 second), matching the sheet note "Waste nitrogen (stream 19) cools E-104, then E-106"; the existing text order was already correct.
- Sheet-context search for the changed values (560/550/124 kPa, −174 °C) across all panels, captions, walkthrough and notebook: the only occurrences are the sheet/hover data themselves, now v11; every 560/600 kPa in Theory/App text is a model station and is unchanged.

## Citation work
- Bernstein (1999) was already entry [42]; the T-103 duty-limit statement now cites it at the point of use.
- New entry [45]: US 5,019,144, "Cryogenic air separation system with hybrid argon column" (Victor, Lockett and Dray; Union Carbide Industrial Gases Technology Corp.), granted 28 May 1991 — verified against the PubChem patent record (title, inventors, assignee, dates). Cited at the T-103 no-reboiler sentence and at the approximately 0.7 kelvin minimum condenser approach. Build citation check: 45 entries, all cited, no orphans.

## §8 battery
- Step 1: model anchors reproduce (total power 1582 kW, unit cost 61.8 USD/t, contained oxygen 151.8 t/d at defaults); corner sweep 27 runs, 0 failures. Model code unchanged.
- Step 2: build assertions pass (placeholders, KaTeX count 99, citation mechanical check 45/45, listing byte-identity, boot guard parity and plain-language errors).
- Step 4 browser (Playwright, local serve): screenshots inspected at 1440 px for every panel, at 390 px for every panel, header at 2560 px (header and body edges identical, 680/1880, matching v33); phone document scroll width 390 = 390 on landing and App; sticky tab bar top 0 after a 1500 px scroll at desktop (phone behaviour identical to v33 under the same test); Fig. P6 inspected (288 K, 5 K approach, caption correct); the v11 sheet renders in the Process panel with stream 32 hover data embedded. Console errors are only the KaTeX font files, served from the host's asset paths in publication (same as v33 local serve).
- Live run, precomputed replacement and ?selftest: NOT verified in this sandbox — the headless Chromium cannot reach the Pyodide CDN; the page shows "Python runtime failed to load. The precomputed run remains displayed; live runs are unavailable." and window.SELFTEST is undefined, exactly as at v33. The runtime, boot code and app JavaScript are unchanged from v33 except the embedded sheet/hover data; the build-time boot guard verifies the embedded Python's parity with the model.
