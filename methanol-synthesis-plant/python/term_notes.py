"""Curiosity-driven glossary notes and Dual-View PFD unit locator captions.

Injected by build_page.py and checked by lint_style.py.
Every TERM_NOTES entry stays within 35 to 60 words; every UNIT_LOCATORS
summary stays within 20 words.
"""

TERM_NOTES = {
    "syngas": {
        "term": "Syngas",
        "aliases": ["syngas", "synthesis gas"],
        "section": "Overview",
        "note": (
            "Synthesis gas (syngas) is a pressurized mixture of H₂, CO, and CO₂ manufactured from "
            "natural gas in Section A. Unlike refinery fuel gas, methanol syngas supplies exact "
            "carbon-to-hydrogen stoichiometry and sub-ppm purity. Carl Bosch and Matthias Pier "
            "first scaled catalytic syngas conversion at BASF Leuna in 1923, replacing destructive "
            "wood distillation."
        ),
    },
    "stoichiometric-number": {
        "term": "Stoichiometric Number",
        "aliases": ["stoichiometric number", "module"],
        "section": "Overview",
        "note": (
            "Defined as S_N = (n_H2 - n_CO2) / (n_CO + n_CO2), this ratio targets 2.0 to 2.1 in "
            "conditioned make-up syngas entering the synthesis loop. Exact stoichiometry equals 2.0 "
            "because CO requires 2 H₂ and CO₂ requires 3 H₂ per mole of CH₃OH. Values below 2.0 "
            "starve conversion; excess H₂ inflates recycle compression duty."
        ),
    },
    "combined-reforming": {
        "term": "Combined Reforming",
        "aliases": ["combined reforming"],
        "section": "A",
        "note": (
            "Combined reforming pairs a fired primary steam reformer (R-401) with an oxygen-blown "
            "autothermal reformer (R-402). Pure steam reforming yields excess H₂ (S_N near 3.0), "
            "whereas autothermal reforming alone falls short of 2.0. Splitting conversion between "
            "both vessels cuts furnace size roughly fourfold and hits S_N near 2.05 at capacities "
            "above 1,500 t/d."
        ),
    },
    "steam-to-carbon-ratio": {
        "term": "Steam-to-Carbon Ratio",
        "aliases": ["steam-to-carbon ratio", "S/C"],
        "section": "A",
        "note": (
            "Molar ratio of feed steam to hydrocarbon carbon entering reforming. Industrial combined "
            "reformers split natural gas between the primary steam reformer (R-401) and autothermal "
            "reformer (R-402), keeping local S/C near 1.8 inside fired tubes; this simplified series "
            "basis uses overall S/C = 0.703. Excess steam prevents coking but inflates boiler, "
            "reformer furnace, and syngas cooling loads."
        ),
    },
    "boudouard-coking": {
        "term": "Boudouard Coking",
        "aliases": ["Boudouard coking", "carbon formation", "coking"],
        "section": "A",
        "note": (
            "Carbon deposition occurs when 2 CO decomposes into solid carbon and CO₂, or when "
            "hydrocarbons crack on hot nickel catalyst inside the primary steam reformer (R-401). "
            "Carbon whiskers fracture pellets, block tubes, and create localized hot spots that "
            "rupture alloy walls. Maintaining adequate steam-to-carbon ratio and upstream "
            "desulfurization keeps nickel surfaces clean."
        ),
    },
    "sulfur-chloride-guard-beds": {
        "term": "Sulfur and Chloride Guard Beds",
        "aliases": ["guard bed", "guard beds", "feed desulfurisation", "desulfurization"],
        "section": "A",
        "note": (
            "Upstream polishing beds strip sulfur below 0.1 ppmv (as H₂S) and HCl near 1 ppbv "
            "before the primary steam reformer (R-401). Organic sulfur hydrogenates to H₂S and "
            "reacts irreversibly with consumable ZnO at 350 to 380 °C. Chloride guards sit "
            "upstream because ZnO cannot stop HCl from forming low-melting CuCl₂ in the methanol "
            "converter (R-403)."
        ),
    },
    "autothermal-reforming": {
        "term": "Autothermal Reforming",
        "aliases": ["autothermal reforming", "ATR"],
        "section": "A",
        "note": (
            "In the autothermal reformer (R-402), partial combustion of gas with 22,000 kg/h O₂ "
            "supplies internal heat inside a refractory-lined shell, eliminating fired tubes and "
            "permitting higher pressure than steam reforming. Exit temperatures reach 1,050 °C "
            "over graded nickel catalyst. An air separation unit adds up to 40% of capital cost "
            "but pays back at large scale."
        ),
    },
    "methane-slip": {
        "term": "Methane Slip",
        "aliases": ["methane slip"],
        "section": "A",
        "note": (
            "Unconverted CH₄ leaving the primary steam reformer (R-401) and autothermal reformer "
            "(R-402) passes intact into the synthesis loop as a non-reacting inert. Every extra "
            "percent of CH₄ dilutes H₂ and CO partial pressures in the methanol converter (R-403), "
            "forcing higher purge losses or heavier recycle compression. Higher exit temperature "
            "suppresses slip at greater refractory stress."
        ),
    },
    "metal-dusting": {
        "term": "Metal Dusting",
        "aliases": ["metal dusting"],
        "section": "A",
        "note": (
            "Metal dusting is catastrophic carburization of iron- and nickel-base alloys into "
            "metal dust and graphite inside CO-rich syngas between 450 and 800 °C. In the "
            "waste-heat boiler (E-402), shell-side boiling water keeps tube-wall metal below the "
            "dusting window, while rapid gas cooling and high-chromium, high-nickel alloys "
            "prevent carbide flaking."
        ),
    },
    "saturator-water": {
        "term": "Saturator Water",
        "aliases": ["saturator water"],
        "section": "A",
        "note": (
            "Process condensate separated in the condensate separator (V-401) still holds "
            "dissolved organics and sensible heat. Industrial plants pump this water into a "
            "direct-contact humidifier column (saturator) where hot natural gas evaporates water "
            "into process steam using low-grade syngas cooling heat, cutting fresh boiler feedwater "
            "demand and wastewater treatment load."
        ),
    },
    "reverse-water-gas-shift": {
        "term": "Reverse Water-Gas Shift",
        "aliases": ["reverse water-gas shift", "RWGS"],
        "section": "B",
        "note": (
            "Endothermic reaction CO₂ + H₂ ⇌ CO + H₂O (+41.2 kJ/mol) equilibrates rapidly over "
            "copper catalyst inside the methanol converter (R-403), coupling CO and CO₂ "
            "hydrogenation. Modest CO₂ (0.5 to 6 vol%) maintains copper oxidation state, but "
            "excess CO₂ consumes extra H₂ and generates water that inhibits copper sites, "
            "lowering per-pass conversion and raising crude water."
        ),
    },
    "ici-low-pressure-catalyst": {
        "term": "ICI Low-Pressure Catalyst",
        "aliases": ["ICI low-pressure catalyst", "copper/zinc oxide/alumina"],
        "section": "B",
        "note": (
            "Introduced by Imperial Chemical Industries in 1966, the Cu/ZnO/Al₂O₃ catalyst "
            "(roughly 60/30/10 atomic ratio) lowered synthesis pressure from 30 MPa over early "
            "ZnO/Cr₂O₃ beds down to 5 to 10 MPa at 200 to 300 °C. Deep upstream sulfur removal "
            "enabled this shift, cutting compression power dramatically while raising methanol "
            "selectivity above 99%."
        ),
    },
    "quench-converter": {
        "term": "Quench Converter",
        "aliases": ["quench converter"],
        "section": "B",
        "note": (
            "An adiabatic multibed reactor option for the methanol converter (R-403) that injects "
            "cold, unreacted syngas between catalyst beds to absorb exothermic reaction heat. "
            "Because no internal heat-transfer tubes exist, mechanical fabrication is simple and "
            "inexpensive. However, bypassing cold feed lowers average driving force and catalyst "
            "utilization, requiring larger recycle rates than steam-raising designs."
        ),
    },
    "tube-cooled-converter": {
        "term": "Tube-Cooled Converter",
        "aliases": ["tube-cooled converter", "gas-cooled"],
        "section": "B",
        "note": (
            "A gas-cooled reactor design for the methanol converter (R-403) where incoming cold "
            "syngas flows inside tubes embedded in the catalyst bed, preheating feed while "
            "removing reaction heat. Temperature falls along the catalyst path down to 220 °C at "
            "the outlet, tracking the equilibrium ceiling closely and pushing per-pass conversion "
            "higher when paired downstream of a water-cooled bed."
        ),
    },
    "boiling-water-converter": {
        "term": "Boiling-Water Converter",
        "aliases": ["boiling-water converter", "steam-raising"],
        "section": "B",
        "note": (
            "One of three standard industrial designs for the methanol converter (R-403), packing "
            "catalyst inside vertical tubes bathed in pressurized shell-side boiling water. "
            "Adjusting steam drum pressure holds the catalyst bed near-isothermal at 240 to 270 °C "
            "to prevent hot spots while exporting about 0.8 tonne of 40 bar medium-pressure steam "
            "per tonne of methanol."
        ),
    },
    "approach-to-equilibrium": {
        "term": "Approach to Equilibrium",
        "aliases": ["approach to equilibrium"],
        "section": "B",
        "note": (
            "Measures how closely effluent leaving the methanol converter (R-403) reaches "
            "thermodynamic equilibrium. Plant engineers track temperature approach ΔT_app = "
            "T_eq - T_out (typically 10 to 25 °C, meaning outlet composition matches "
            "equilibrium evaluated 10 to 25 °C above actual outlet temperature), which widens "
            "as catalyst ages; the loop model uses a fractional approach factor."
        ),
    },
    "thermal-sintering": {
        "term": "Thermal Sintering",
        "aliases": ["thermal sintering", "sintering"],
        "section": "B",
        "note": (
            "Metallic copper crystallites lose active surface area as atoms migrate and merge "
            "at elevated temperature. Bulk copper reaches its Tammann temperature at 406 °C (half "
            "its 1,358 K melting point), yet nanometer copper crystallites sinter well below 406 °C, "
            "accelerating above 290 to 300 °C in steam and driving irreversible catalyst "
            "deactivation in the methanol converter (R-403)."
        ),
    },
    "carbonyl-methanation": {
        "term": "Carbonyl Methanation",
        "aliases": ["carbonyl methanation", "iron carbonyl", "nickel carbonyl"],
        "section": "B",
        "note": (
            "Carbon monoxide attacks steel piping at 7.2 MPa loop pressure to form volatile "
            "Fe(CO)₅ and Ni(CO)₄, which decompose onto copper pellets inside the methanol "
            "converter (R-403). Deposited iron and nickel catalyze methanation above 250 °C, "
            "releasing more than twice the heat of methanol synthesis and risking rapid "
            "temperature runaway unless carbon steel surfaces are protected."
        ),
    },
    "compressor-surge": {
        "term": "Compressor Surge",
        "aliases": ["compressor surge", "surge protection"],
        "section": "B",
        "note": (
            "Aerodynamic instability in centrifugal machines such as the synthesis gas compressor "
            "(C-403) and recycle compressor (C-404) when throughput drops too low for the discharge "
            "pressure ratio. Flow reverses violently every few seconds, risking rotor and thrust "
            "bearing failure. Antisurge recycle lines route discharge gas back to suction whenever "
            "flow approaches the low-flow limit."
        ),
    },
    "recycle-ratio": {
        "term": "Recycle Ratio",
        "aliases": ["recycle ratio"],
        "section": "B",
        "note": (
            "Ratio of unreacted loop gas returned by the recycle compressor (C-404) to fresh "
            "make-up syngas entering from Section A, counting how many times gas circles the "
            "loop before converting or purging. At the design basis (260,000 kg/h recycle over "
            "90,000 kg/h fresh feed), mass recycle ratio is ~2.9, balancing low per-pass conversion "
            "against compression power."
        ),
    },
    "purge-gas": {
        "term": "Purge Gas",
        "aliases": ["purge gas", "purge stream"],
        "section": "B",
        "note": (
            "A continuous bleed of 16,000 kg/h vapor withdrawn downstream of the methanol "
            "separator (V-402) to reject non-reacting CH₄, N₂, and Ar. Without purge, inerts "
            "accumulate without bound and stall the loop; excessive purge wastes valuable H₂ and "
            "CO. Commercial plants recover H₂ by membrane or PSA and burn residue as reformer fuel."
        ),
    },
    "crude-methanol": {
        "term": "Crude Methanol",
        "aliases": ["crude methanol"],
        "section": "B",
        "note": (
            "Unrefined liquid condensed at 40 °C and 7,000 kPa inside the methanol separator "
            "(V-402) at 74,000 kg/h. Typical industrial crude contains 88 to 90 wt% CH₃OH, 9 to "
            "11 wt% H₂O, dissolved synthesis gases, 0.5 to 0.8 wt% ethanol, and trace ethers, "
            "ketones, and higher alcohols that require pressure let-down and two-column distillation."
        ),
    },
    "light-ends": {
        "term": "Light Ends",
        "aliases": ["light ends"],
        "section": "C",
        "note": (
            "Volatile species boiling below methanol (64.7 °C at 101 kPa), including dissolved "
            "CO₂, CO, H₂, CH₄, dimethyl ether, methyl formate, and acetone. Reducing pressure "
            "across the crude methanol let-down valve (VLV-401) flashes part of this vapor; the "
            "topping column (T-401) strips the remaining 4,000 kg/h overhead to fuel so refined "
            "methanol meets odor and purity limits."
        ),
    },
    "dimethyl-ether": {
        "term": "Dimethyl Ether",
        "aliases": ["dimethyl ether", "DME"],
        "section": "C",
        "note": (
            "Low-boiling byproduct (CH₃OCH₃, normal boiling point -24.8 °C) formed by methanol "
            "dehydration on acidic alumina sites inside the methanol converter (R-403). Zinc oxide "
            "in the catalyst suppresses acidity and limits formation to parts per million. Any "
            "dimethyl ether slipping into crude methanol is stripped overhead in the topping "
            "column (T-401) to fuel gas."
        ),
    },
    "topping-column": {
        "term": "Topping Column",
        "aliases": ["topping column"],
        "section": "C",
        "note": (
            "Dedicated refluxed stripper, the topping column (T-401), operating at 160 to 190 kPa "
            "to remove 4,000 kg/h of light ends before main purification. Venting light ends off "
            "the refining column (T-402) condenser instead would lose excess methanol vapor and "
            "contaminate distillate odor. Topping consumes roughly 20% of total purification steam "
            "duty."
        ),
    },
    "fusel-oil": {
        "term": "Fusel Oil",
        "aliases": ["fusel oil"],
        "section": "C",
        "note": (
            "A middle-boiling side draw of ethanol, propanol, butanol, ketones, and esters "
            "withdrawn below the feed tray of the refining column (T-402). Named from German "
            "'Fusel' (bad liquor), these heavier alcohols accumulate in the middle trays between "
            "overhead methanol and bottoms water. Removing fusel oil prevents ethanol breakthrough "
            "into Grade AA product."
        ),
    },
    "tangent-pinch": {
        "term": "Minimum Reflux and Tangent Pinch",
        "aliases": ["tangent pinch", "minimum reflux"],
        "section": "C",
        "note": (
            "Methanol and water form no azeotrope, yet their vapor-liquid equilibrium curve bends "
            "close to the 45-degree diagonal near pure methanol. This tangent pinch fixes minimum "
            "reflux near R_min = 1.24 in the refining column (T-402) at 145 kPa. Dropping reflux "
            "below R_min collapses overhead purity below 99.85 wt% regardless of tray count."
        ),
    },
    "grade-aa-methanol": {
        "term": "Grade AA Methanol",
        "aliases": ["Grade AA methanol", "Grade AA"],
        "section": "C",
        "note": (
            "High-purity chemical-grade methanol requiring at least 99.85 wt% CH₃OH and at most "
            "0.10 wt% water, with strict caps on ethanol, acetone, and acidity (IMPCA and O-M-232K). "
            "Unlike historic wood alcohol, synthetic Grade AA protects silver and rhodium "
            "catalysts in downstream formaldehyde and acetic acid plants; off-spec product drops "
            "to fuel value."
        ),
    },
}

UNIT_LOCATORS = {
    "C-401": {
        "name": "Natural gas compressor",
        "section": "A",
        "streams": [1, 2],
        "summary": "Compresses 38,000 kg/h natural gas from 2,800 to 4,200 kPa (25 to 80 °C), setting Section A operating pressure.",
    },
    "E-401": {
        "name": "Feed preheater",
        "section": "A",
        "streams": [2, 3],
        "summary": "Preheats 38,000 kg/h compressed natural gas to 380 °C before mixing with 30,000 kg/h steam ahead of reforming.",
    },
    "R-401": {
        "name": "Primary reformer",
        "section": "A",
        "streams": [5, 6],
        "summary": "Fired nickel tubes reform 68,000 kg/h gas-steam feed (380 to 850 °C, 4,050 to 3,800 kPa); creep caps wall temperature.",
    },
    "C-402": {
        "name": "Oxygen compressor",
        "section": "A",
        "streams": [7, 8],
        "summary": "Compresses 22,000 kg/h O₂ from 101 to 3,900 kPa (25 to 150 °C) for autothermal reforming; requires oxygen-clean seals.",
    },
    "R-402": {
        "name": "Autothermal reformer",
        "section": "A",
        "streams": [6, 8, 9],
        "summary": "Burns 22,000 kg/h O₂ with 68,000 kg/h primary effluent to yield 90,000 kg/h syngas at 1,050 °C, 3,600 kPa.",
    },
    "E-402": {
        "name": "Waste-heat boiler",
        "section": "A",
        "streams": [9, 10],
        "summary": "Cools 90,000 kg/h syngas from 1,050 to 300 °C raising steam; traverses the 450 to 800 °C metal-dusting window.",
    },
    "E-403": {
        "name": "Syngas cooler",
        "section": "A",
        "streams": [10, 11],
        "summary": "Cools 90,000 kg/h reformed gas from 300 to 40 °C at 3,400 kPa, condensing unreacted steam before phase separation.",
    },
    "V-401": {
        "name": "Condensate separator",
        "section": "A",
        "streams": [11, 12, 13],
        "summary": "Separates 78,000 kg/h syngas from 12,000 kg/h process condensate at 40 °C, 3,350 kPa ahead of CO₂ trim.",
    },
    "C-403": {
        "name": "Synthesis gas compressor",
        "section": "B",
        "streams": [15, 16],
        "summary": "Compresses 90,000 kg/h syngas (78,000 reformed plus 12,000 CO₂) from 40 °C, 3,300 kPa to 130 °C, 7,500 kPa.",
    },
    "E-404": {
        "name": "Compressor aftercooler",
        "section": "B",
        "streams": [16, 17],
        "summary": "Cools 90,000 kg/h compressed make-up syngas from 130 to 45 °C at 7,400 kPa before joining the recycle loop.",
    },
    "E-405": {
        "name": "Synthesis feed preheater",
        "section": "B",
        "streams": [18, 19, 20, 21],
        "summary": "Preheats 350,000 kg/h loop feed to 220 °C against converter effluent, cooling effluent from 270 to 120 °C.",
    },
    "R-403": {
        "name": "Methanol converter",
        "section": "B",
        "streams": [19, 20],
        "summary": "Converts 350,000 kg/h loop gas over Cu/ZnO/Al₂O₃ (220 to 270 °C, 7,300 to 7,150 kPa); equilibrium caps yield.",
    },
    "E-406": {
        "name": "Effluent cooler",
        "section": "B",
        "streams": [21, 22],
        "summary": "Cools 350,000 kg/h converter effluent from 120 to 40 °C at 7,050 kPa to condense crude methanol and water.",
    },
    "V-402": {
        "name": "Methanol separator",
        "section": "B",
        "streams": [22, 23, 24],
        "summary": "Splits 350,000 kg/h cooled effluent at 40 °C, 7,000 kPa into 74,000 kg/h crude liquid and 276,000 kg/h vapor.",
    },
    "C-404": {
        "name": "Recycle compressor",
        "section": "B",
        "streams": [27, 28],
        "summary": "Recompresses 260,000 kg/h vapor (mass recycle ratio ~2.9) from 6,950 to 7,450 kPa (40 to 55 °C) around loop.",
    },
    "VLV-401": {
        "name": "Crude methanol let-down valve",
        "section": "C",
        "streams": [24, 25],
        "summary": "Throttles 74,000 kg/h crude methanol from 7,000 to 190 kPa, flashing dissolved synthesis gases before topping distillation.",
    },
    "T-401": {
        "name": "Topping column",
        "section": "C",
        "streams": [25, 29, 34, 35, 45],
        "summary": "Strips 4,000 kg/h light ends (160 kPa overhead, 190 kPa bottoms), sending 70,000 kg/h topped methanol to refining.",
    },
    "E-407": {
        "name": "Topping condenser",
        "section": "C",
        "streams": [29, 30],
        "summary": "Condenses topping overhead vapor from 75 to 55 °C at 170 kPa, separating liquid reflux from uncondensed light ends.",
    },
    "V-403": {
        "name": "Topping reflux drum",
        "section": "C",
        "streams": [30, 31, 32],
        "summary": "Splits cooled topping overhead at 55 °C (160 to 165 kPa) into liquid reflux and 4,000 kg/h fuel gas.",
    },
    "E-408": {
        "name": "Topping reboiler",
        "section": "C",
        "streams": [33, 34],
        "summary": "Supplies stripping boilup at 95 to 105 °C, 190 kPa (~20% of purification heat) without driving methanol overhead.",
    },
    "P-403": {
        "name": "Topping reflux pump",
        "section": "C",
        "streams": [31, 45],
        "summary": "Returns condensed reflux at 55 °C from the topping drum to column top at 200 kPa to retain methanol.",
    },
    "T-402": {
        "name": "Refining column",
        "section": "C",
        "streams": [35, 36, 41, 42, 46],
        "summary": "Splits 70,000 kg/h feed (130 kPa overhead, 160 kPa bottoms) into 65,000 kg/h Grade AA methanol and 5,000 kg/h water.",
    },
    "E-409": {
        "name": "Refining condenser",
        "section": "C",
        "streams": [36, 37],
        "summary": "Condenses refining overhead methanol vapor at 70 °C, 140 kPa into saturated liquid distillate for reflux and product.",
    },
    "V-404": {
        "name": "Refining reflux drum",
        "section": "C",
        "streams": [37, 38, 39],
        "summary": "Collects condensed methanol at 70 °C (130 to 135 kPa), feeding 65,000 kg/h product and 20,000 kg/h drawing-basis reflux.",
    },
    "E-410": {
        "name": "Refining reboiler",
        "section": "C",
        "streams": [40, 41],
        "summary": "Provides main distillation boilup at ~112 °C, 160 kPa; dominates purification steam demand and limits tray flooding.",
    },
    "E-411": {
        "name": "Refined methanol cooler",
        "section": "C",
        "streams": [39, 43],
        "summary": "Cools 65,000 kg/h Grade AA methanol from 70 to 40 °C at 125 kPa for safe storage transfer.",
    },
    "P-402": {
        "name": "Aqueous bottoms pump",
        "section": "C",
        "streams": [42, 44],
        "summary": "Pumps 5,000 kg/h hot aqueous bottoms from the refining column (155 to 900 kPa) to wastewater treatment.",
    },
    "P-404": {
        "name": "Refining reflux pump",
        "section": "C",
        "streams": [38, 46],
        "summary": "Pumps 20,000 kg/h drawing-basis reflux at 70 °C to refining top at 170 kPa (thermodynamic model uses R = 1.45).",
    },
}
