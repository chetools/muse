// Master catalog of selectable calculated (free) plant responses
import { fmt, fmtUSD } from "./formatters.js";

export const OUTPUT_CATALOG = [
    { id: "margin",   label: "Gross Margin ($/hr)",    short: "Margin $/hr",   fn: s => s.margin_hr,     fmt: v => fmtUSD(v),               cFmt: v => `${v < 0 ? "-" : ""}$${Math.round(Math.abs(v)/1000)}k`, step: 2000, sub: s => `${fmtUSD(s.margin_hr*24/1000,"k/d")}`, st: s => s.margin_hr < 0 ? "bad" : "" },
    { id: "hotspot",  label: "R-403 Hot-Spot (°C)",    short: "Hot-Spot °C",   fn: s => s.T_hotspot,     fmt: v => `${fmt(v,1)} °C`,        cFmt: v => `${Math.round(v)}°`,  step: 5,    warn: 270, bad: 300, sub: () => "SOL: 270 / 300 °C", st: s => s.sol.hotspot === "ok" ? "" : s.sol.hotspot },
    { id: "conv",     label: "Single-Pass Conv. (%)",  short: "Conv. %",       fn: s => s.conv_sp,       fmt: v => `${fmt(v,1)}%`,          cFmt: v => `${Math.round(v)}%`,  step: 2,    sub: s => `Cat ~${fmt(s.cat_life_yr,1)} yr`, st: () => "" },
    { id: "inerts",   label: "Loop Inerts (mol%)",     short: "Inerts %",      fn: s => s.y_inerts,      fmt: v => `${fmt(v,1)} mol%`,      cFmt: v => `${Math.round(v)}%`,  step: 3,    warn: 20, bad: 24, sub: () => "Limit: 20 / 24%", st: s => s.sol.inerts === "ok" ? "" : s.sol.inerts },
    { id: "surge",    label: "C-404 Surge Margin (%)", short: "Surge %",       fn: s => s.surge_margin,  fmt: v => `${fmt(v,1)}%`,          cFmt: v => `${Math.round(v)}%`,  step: 3,    warnLow: 12, badLow: 10, sub: s => `${fmt(s.c404_MW,1)} MW · >=10%`, st: s => s.sol.surge === "ok" ? "" : s.sol.surge },
    { id: "flood",    label: "T-402 Jet Flood (%)",    short: "Jet Flood %",   fn: s => s.jet_flood,     fmt: v => `${fmt(v,1)}%`,          cFmt: v => `${Math.round(v)}%`,  step: 5,    warn: 80, bad: 85, sub: s => `R=${fmt(s.RR,2)}`, st: s => s.sol.flood === "ok" ? "" : s.sol.flood },
    { id: "purity",   label: "S-43 MeOH Purity (wt%)", short: "Purity wt%",    fn: s => s.x_MeOH_wt,     fmt: v => `${fmt(v,2)} wt%`,       cFmt: v => `${v.toFixed(2)}`,    step: 0.05, badLow: 99.85, sub: s => `H2O ${fmt(s.x_H2O_wt,3)}%`, st: s => s.sol.spec === "bad" ? "bad" : "" },
    { id: "water",    label: "Distillate Water (wt%)", short: "H2O wt%",       fn: s => s.x_H2O_wt,      fmt: v => `${fmt(v,3)} wt%`,       cFmt: v => `${v.toFixed(2)}`,    step: 0.03, warn: 0.085, bad: 0.100, sub: () => "IMPCA <= 0.100%", st: s => s.x_H2O_wt > 0.100 ? "bad" : "" },
    { id: "steam",    label: "T-402 Steam Cost ($/hr)",short: "Steam $/hr",    fn: s => s.t402_steam_hr, fmt: v => fmtUSD(v),               cFmt: v => `$${(v/1000).toFixed(1)}k`, step: 400, sub: s => `${fmt(s.Q_reb_MW,0)} MW`, st: s => s.t402_steam_hr > 3400 ? "warn" : "" },
    { id: "ngcost",   label: "NG Feed Cost ($/hr)",    short: "NG $/hr",       fn: s => s.ng_cost_hr,    fmt: v => fmtUSD(v),               cFmt: v => `$${Math.round(v/1000)}k`, step: 2500, sub: s => `${fmt(s.sec,2)} MMBtu/t`, st: () => "" },
    { id: "compMW",   label: "Compression Power (MW)", short: "Comp. MW",      fn: s => s.c404_MW + s.makeup_MW, fmt: v => `${fmt(v,1)} MW`, cFmt: v => `${Math.round(v)}`, step: 3, sub: s => `C-404: ${fmt(s.c404_MW,1)} MW`, st: () => "" },
    { id: "purgeLoss",label: "Purge Gas Loss ($/hr)",  short: "Purge $/hr",    fn: s => s.purge_loss_hr, fmt: v => fmtUSD(v),               cFmt: v => `$${(v/1000).toFixed(1)}k`, step: 1000, sub: s => `φ=${fmt(s.phi,1)}%`, st: () => "" }
  ];
export const OUT_BY_ID = Object.fromEntries(OUTPUT_CATALOG.map(o => [o.id, o]));
