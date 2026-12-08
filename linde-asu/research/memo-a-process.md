# Research Memo A — Process description and subunits (subagent, 2026-10-24; full text in chat handoff)

Verified headline values (multiply sourced):
- Boiling points at 1 atm: nitrogen 77.4 K (NIST WebBook 77.34/77.4 K), argon 87.3 K, oxygen 90.2 K — page values VERIFIED.
- Double column (Linde, 1910): pressure column 5.6 bar [Linde Cryogenic Separation Plants brochure], LP column 1.5 bar; ChemSep ~6 bar / ~1.2 bar; Intech 5-6 bar / ~1.3 bar.
- Rich liquid 35-40% oxygen [Linde-Cryo].
- Condenser/reboiler temperature difference only 1-2 K [Castle-type review]; 1-1.5 K [PPlus secondary].
- MHE: brazed aluminium plate-fin; air cooled to ~-172/-173 C; approach 1-3 K [PPlus secondary].
- Adsorber (PPU): layered bed — activated alumina first (water), then molecular sieve 13X (CO2) [EP 3352884 B1 para 0015]; TSA regeneration with heated waste nitrogen; on-line period 4-10 h [EP para 0016]; vendor-typical outlet H2O <= 1 ppmv, CO2 <= 1 ppmv, regeneration 180-320 C (indicative).
- MAC discharge 5-8 bar [PPlus]; ~6 bar consistent for the 5.6 bar HP column design.
- Aftercooler/direct-contact washing removes SO2, SO3, NH3 [Linde-Pack]; precooler outlet 5-8 C in simulation study (indicative).
- Expander: patent example withdrawal 140-220 K, inlet 6-10.7 bar(a) [US10816263]; efficiency UNVERIFIED.
- Crude argon column: feed 8-20% Ar (patent US4822395), argon band peak 7-12% [Shreve]; 40-50 equilibrium stages for crude product [EP1195563A2]; reflux ratio ~30 [Castle-type]; condenser cooled by vaporising rich liquid [ChemSep].
- Crude argon product: generally 95-98% Ar [EP1195563A2]; 95-99.5% [US4822395]; 93-96% [Shreve]. Page/PFD sample value of 90% is BELOW the typical range — flag on page as low-end sample value.
- GOX purity 97.5-99.5% [ChemSep; Castle-type]; GAN specified by residual O2 at ppm level (<=5-10 ppm vendor; <1 ppm HP nitrogen in review text).
- Argon refining (outside battery limit): O2 removed by catalytic hydrogenation with H2, then drying, then N2 removal by distillation; refined Ar impurities <2 ppm each [EP1195563A2]. Catalyst identity UNVERIFIED — do not name a metal.
- Recoveries rest on weak sources (PPlus secondary: O2 >98%, N2 85-95%, Ar up to 85%) — label design-dependent.
- UNVERIFIED (do not publish): filter efficiency/pressure drop; HP/LP stage counts; expander efficiency; subcooler outlet temperatures; tank design values; adsorbent service life; front-end catalytic oxidation as standard Linde equipment.
Sources added to page: EP 3352884 B1 (adsorber), ChemSep casebook (Kooijman 2006), EP 1195563 A2 (argon system).
Correction (2026-12-07, Round 2B fact check): EP 1195563 A2 does NOT state a reflux ratio — its full text mentions reflux only for nitrogen reflux in the double column; it supports the 40-50 stages and 95-98% composition only. The "~30" value is verified instead in KLM Technology Group, Kolmetz Handbook, Engineering Design Guideline: Air Separation Units, Rev 01, Jan 2013 (Argon Production: "the high reflux ratio required (about 30) in the argon column"; Definitions: reflux ratio = ratio of the reflux stream to the distillate), added to the page as reference [46]. The "[Castle-type]" shorthand above was not a page source and is superseded by [46] for this value.
