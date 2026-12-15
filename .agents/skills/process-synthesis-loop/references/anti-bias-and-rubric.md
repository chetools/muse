# Anti-Bias Protocol, Schemas, and Capstone Coach Rubric

## 1. Clean-Room Subagent Prompt Firewall

Paste this block verbatim at the top of every Wave 1 research subagent prompt:

```text
CRITICAL ANTI-BIAS FIREWALL:
- DO NOT search for, read, or quote any commercial techno-economic analysis (TEA),
  production cost ($/t product), CAPEX comparison, or commercial route ranking.
- Extract ONLY verified physical, chemical, reaction-engineering, separation,
  metallurgy, and waste-stream fundamentals from chemistry/chemical-engineering
  references (Ullmann's, Kirk-Othmer, NIST, DIPPR, patents, peer-reviewed papers).
- Return all yields, selectivities, conversions, and consumption ratios as
  [low, base, high] uncertainty envelopes with citations.
```

## 2. Route Engineering Sheet JSON Schema

Every Wave 1 route subagent must populate these fields so the shared Python engine can cost all routes symmetrically:

- `route_id`: Short identifier (e.g., `Route_A_...`)
- `reactions`: Main reaction(s) and major side reactions with stoichiometry
- `reactor_conditions`: Reactor type, phase, `temperature_C` `[low, base, high]`, `pressure_bar_abs`, residence time or WHSV, single-pass conversion, recycle ratio
- `selectivity_and_yields`: Molar selectivities to target product, marketable co-products, and waste byproducts `[low, base, high]`
- `specific_consumptions_per_t_product`: Net raw materials, catalysts/solvents makeup, and aqueous/organic waste streams per metric ton of product
- `major_separation_units`: Ordered list of columns, flash drums, decanters, extractors, and scrubbers with operating pressure and key binary splits
- `metallurgy_and_corrosion`: Required alloy or lining per process zone (`CS`, `304L`, `316L`, `Duplex`, `Ti`, `FRP_Brick`, `Hastelloy`)

## 3. Physical Property Provenance Tiers

Tag every physical property used in energy balances or column sizing:

| Tier Tag | Meaning | Monte Carlo Perturbation Rule |
| :--- | :--- | :--- |
| `MEASURED_DIPPR` | Critically evaluated experimental data (DIPPR, NIST WebBook, IAPWS) | Fixed (or +/-2% if near critical point) |
| `NIST_TDE` | ThermoData Engine / vetted experimental literature | +/-5% on vapor pressure / dHvap |
| `GROUP_CONTRIB` | Joback, Constantinou-Gani, Marrero-Gani pure-component estimate | +/-15% on dHvap / liquid density |
| `UNIFAC_COSMO` | Predicted VLE/LLE activity coefficients (UNIFAC, COSMO-SAC/RS) | +/-20 to 30% on relative volatility alpha |
| `ML_EST` | Machine-learning or unvalidated surrogate property | +/-30% and flag in Value-of-Information list |

## 4. Co-Product Battery-Limit and Marketability Rule

Whenever a candidate route generates a stoichiometric co-product:

1. Check the annual co-product tonnage at plant scale against regional/global merchant market size.
2. If the co-product exceeds 10% of the addressable merchant market (or requires upgrading to enter a commodity pool, such as TBA to MTBE), include the upgrading unit's CAPEX, feedstock, and utilities inside battery limits.
3. In Monte Carlo sensitivity, model the **co-product minus feedstock margin spread** explicitly (correlated sampling) rather than sampling feedstock and co-product prices independently.

## 5. Capstone Coach / Critique Mode Rubric

When reviewing a student capstone team's PFD, stream table, or TEA spreadsheet, audit these seven high-frequency failure modes in order and pose targeted Socratic questions rather than rewriting their project:

1. **Mass and Elemental Closure:** Do C, H, O, N, Cl balances close within 0.5% across reactors and the overall plant envelope?
2. **Inert and Trace Buildup:** Does every recycle loop have a quantified purge stream for inerts (N2, Ar, propane, heavy oligomers)?
3. **Thermodynamic Feasibility of Splits:** Are any distillation columns crossing an azeotrope, ignoring a liquid-liquid miscibility gap, or running thermal-polymerization-prone species above stability limits without vacuum?
4. **Pricing Sanity:** Are any raw materials priced from retail/lab catalogs instead of bulk commodity benchmarks? Are co-product credits realistic at plant volume?
5. **Metallurgy and Corrosion:** Did the team cost wet acid, halide, peroxide, or high-temperature H2 zones in carbon steel instead of 316L, Ti, FRP/brick, or Cr-Mo?
6. **Solids and Waste Omissions:** Are crystallization, filtration, slurry handling, brine disposal, and hazardous-waste incineration actually included in CAPEX and OPEX?
7. **Decision-Boundary Awareness:** Can the team state which 2 to 3 assumptions (feedstock spread, selectivity, separation alpha, CAPEX factor) would flip their chosen route?


## 6. Sizing, Costing, and Uncertainty Gotchas

- **Corrosion and Solids-Handling Traps:** Wet halides, organic acids, and slurries require Ti, Hastelloy, FRP/brick lining, or duplex alloys; carbon-steel Lang factors understate these routes by 2 to 4x. Always verify metallurgy before costing.
- **High-Traffic Solvent Columns:** Solvent-recycle columns (e.g., methanol/water or carrier-recycle vacuum concentrators) can dominate utility OPEX. Check whether industrial practice uses double-effect or MVR heat integration before declaring a route uncompetitive on steam.
- **Absolute vs. Relative CAPEX:** Major-equipment-only Turton sums get relative route ordering right but understate grassroots complex FCI by roughly 2x unless the uniform P&ID completeness factor (default 1.85x) is applied. State the AACE class (Class 4/5, +/-30 to 50%) explicitly on every estimate.
- **Unverified Estimated Properties:** A +/-20% error in relative volatility near alpha = 1.1 to 1.4 can double column CAPEX and reboiler duty. Perturb every `GROUP_CONTRIB` or `UNIFAC_COSMO` separation bottleneck in Monte Carlo rather than trusting a single point estimate.
