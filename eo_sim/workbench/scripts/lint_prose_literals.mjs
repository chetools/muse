#!/usr/bin/env node
// lint_prose_literals.mjs — literal regression gate for student-facing prose.
//
// Why: numbers, unit tags and stream ids typed into prose are snapshots.
// When the model, registry or config changes, the prose silently goes
// stale (the seam-audit literals inventory, 2026-12-30, found exactly
// this class of defect). This gate does not judge whether a literal is
// correct; it freezes the classified inventory as a baseline and fails
// when a NEW literal occurrence appears, so adding one is a deliberate,
// reviewed act (classify it, then refresh the baseline) instead of an
// accident.
//
// Baseline: generated from the workbench tree on 2026-12-30. It is the
// classified inventory of that date (classes a-d in the audit ledger:
// a = derived snapshot, b = duplicated config/registry fact,
// c = structural count, d = constant/illustrative/allowlisted).
// Every literal in the baseline was classified; anything beyond it is
// unclassified by definition and fails the gate.
//
// Sources scanned (student-facing prose only):
//   content/*.json        string values of the parsed JSON (not keys)
//   data/scenarios.js     string literals (prose fields as text)
//   onboarding-w15.js     string literals
//   drawer-v4.js          string literals
//   index.html            visible text approximated by regex: script and
//                         style blocks removed, tags stripped, plus
//                         title/aria-label/placeholder/alt attributes
// JS extraction is a small state machine: comments and code are skipped,
// template-literal ${...} expressions are skipped (nested strings inside
// an expression are not scanned). This is an approximation, but it is
// the same approximation for baseline and check, so diffs are real.
//
// Comparison is a multiset diff per file and kind: for each literal,
// occurrences beyond the baseline count are reported. Removing literals
// never fails; it only makes the baseline stale (refresh it).
//
// Also asserts known-wrong strings stay absent from the rendered
// strings of verification-v5.js (fixed seam defects; do not regress).
//
// Usage:
//   node scripts/lint_prose_literals.mjs [workbenchRoot]
//   node scripts/lint_prose_literals.mjs --print-baseline [workbenchRoot]
// Exit 0 = no new literals and no known-wrong strings; 1 = violations;
// 2 = a source could not be read/parsed.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const printBaseline = args.includes("--print-baseline");
const rootArg = args.find((a) => !a.startsWith("--"));
const ROOT = rootArg || join(dirname(fileURLToPath(import.meta.url)), "..");

// --- literal patterns -------------------------------------------------------

const PATTERNS = {
  // Numeric value with a physical/economic unit, e.g. 270 °C, 75 bar,
  // $449MM/yr, 1,050 t/day, 60 stages, 30 units.
  number_unit:
    /\$?\d[\d,]*(?:\.\d+)?\s*(?:°C|°F|mol%|wt%|%|MW|kW|GW|kJ\/mol|MJ\/kg|MMBtu(?:\/hr)?|t\/day|tpd|kmol\/h|kg\/h|t\/h|m3\/h|m³\/h|lbmol\/h|mol\/s|bar|psia|psig|kPa|MPa|Pa|(?:MM|M)\/(?:yr|day|hr)|\/hr|\/day|\/yr|hr\/yr|stages?|days?|hours?|hrs?|minutes?|mins?|seconds?|units?|K)\b/g,
  // Equipment tag, e.g. R-403, T-402, VLV-101. Stream ids (S-##) are
  // their own kind below; three digits keeps ISO-10628 etc. out.
  unit_tag: /\b(?!S-\d)[A-Z]{1,3}-\d{3}[A-Z]?\b/g,
  // Stream id, e.g. S-12 or the compact s12 form used in prose.
  stream_id: /\bS-\d{1,2}\b|\bs\d{1,2}\b/g,
};

// Canonical form so respacing (270°C vs 270 °C, $449MM/yr) is not a
// "new" literal: collapse whitespace, one space between number and unit.
function canonical(literal) {
  return literal
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(\d)\s*(°|%|[A-Za-z$])/g, "$1 $2");
}

function scanText(text, into) {
  for (const [kind, re] of Object.entries(PATTERNS)) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const lit = canonical(m[0]);
      into[kind][lit] = (into[kind][lit] || 0) + 1;
    }
  }
}

function emptyCounts() {
  return { number_unit: {}, unit_tag: {}, stream_id: {} };
}

// --- prose extraction -------------------------------------------------------

function jsonStrings(text) {
  const out = [];
  const walk = (v) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(JSON.parse(text));
  return out;
}

// Extract string-literal contents from JS source, skipping comments and
// code. Template literals contribute their static parts only.
function jsStrings(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (c === "/" && next === "/") {
      while (i < n && src[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
    } else if (c === "'" || c === '"' || c === "`") {
      const quote = c;
      i++;
      let buf = "";
      while (i < n) {
        const ch = src[i];
        if (ch === "\\") {
          const esc = src[i + 1];
          buf += esc === "n" || esc === "t" || esc === "r" ? " " : esc ?? "";
          i += 2;
        } else if (quote === "`" && ch === "$" && src[i + 1] === "{") {
          // Skip the ${...} expression, tracking brace depth and any
          // nested strings/templates so braces inside them don't count.
          let depth = 1;
          i += 2;
          while (i < n && depth > 0) {
            const e = src[i];
            if (e === "'" || e === '"' || e === "`") {
              const q = e;
              i++;
              while (i < n && src[i] !== q) {
                if (src[i] === "\\") i++;
                i++;
              }
              i++;
            } else {
              if (e === "{") depth++;
              else if (e === "}") depth--;
              i++;
            }
          }
          buf += " ";
        } else if (ch === quote) {
          i++;
          break;
        } else if (quote !== "`" && ch === "\n") {
          break; // unterminated string; resync at the newline
        } else {
          buf += ch;
          i++;
        }
      }
      out.push(buf);
    } else {
      i++;
    }
  }
  return out;
}

// Visible text of index.html, approximated by regex.
function htmlVisibleText(html) {
  const parts = [];
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ");
  for (const m of s.matchAll(
    /\b(?:title|aria-label|placeholder|alt)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
  )) {
    parts.push(m[1] ?? m[2] ?? "");
  }
  s = s.replace(/<[^>]+>/g, " ");
  s = s
    .replace(/&nbsp;/gi, " ")
    .replace(/&deg;/gi, "°")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
  parts.push(s);
  return parts;
}

const SOURCES = [
  ...readdirSync(join(ROOT, "content"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({ rel: `content/${f}`, extract: jsonStrings })),
  { rel: "data/scenarios.js", extract: jsStrings },
  { rel: "onboarding-w15.js", extract: jsStrings },
  { rel: "drawer-v4.js", extract: jsStrings },
  { rel: "index.html", extract: htmlVisibleText },
];

function collect() {
  const perFile = {};
  for (const { rel, extract } of SOURCES) {
    const text = readFileSync(join(ROOT, rel), "utf8");
    const counts = emptyCounts();
    for (const chunk of extract(text)) scanText(chunk, counts);
    perFile[rel] = counts;
  }
  return perFile;
}

// --- baseline (classified inventory, 2026-12-30) ----------------------------
// Regenerate only after classifying the new literals (classes a-d in the
// audit ledger): node scripts/lint_prose_literals.mjs --print-baseline

const BASELINE = {
 "content/output-docs.json": {
  "number_unit": {
   "$0 MM/yr": 1,
   "$0.88 M/day": 2,
   "$1,000/hr": 1,
   "$1.805 M/day": 1,
   "$13.3 M/yr": 1,
   "$19.9 M/yr": 1,
   "$2,100/hr": 1,
   "$2,370/hr": 1,
   "$2,505/hr": 2,
   "$2,940/hr": 2,
   "$2.85 M/yr": 1,
   "$21 M/yr": 1,
   "$24,000/day": 1,
   "$24.7 M/yr": 1,
   "$3,400/hr": 1,
   "$340/hr": 2,
   "$36,500/day": 1,
   "$4.0 M/yr": 1,
   "$449 MM/yr": 1,
   "$478/hr": 1,
   "$56,880/day": 1,
   "$60,000/day": 1,
   "$70,560/day": 1,
   "$75,208/hr": 1,
   "$8,160/day": 1,
   "$8.4 MM/yr": 1,
   "$83.9 M/yr": 1,
   "$9,600/day": 1,
   "$9,994/hr": 1,
   "10 bar": 1,
   "149.6 MW": 1,
   "150 MW": 1,
   "18 °C": 1,
   "204 MW": 1,
   "250 °C": 1,
   "262.0 °C": 1,
   "270 °C": 2,
   "3,100 t/day": 1,
   "300 °C": 2,
   "31 MMBtu": 1,
   "35 MW": 1,
   "35.0 MW": 1,
   "350 days": 1,
   "39.5 MW": 2,
   "4.5 MW": 2,
   "404 MW": 1,
   "5,000 t/day": 2,
   "5,200 t/day": 2,
   "8,400 hr/yr": 4,
   "80 bar": 2,
   "90.6 kJ/mol": 1
  },
  "unit_tag": {
   "C-403": 5,
   "C-404": 16,
   "E-411": 3,
   "R-401": 1,
   "R-403": 15,
   "SP-401": 5,
   "T-402": 12,
   "V-402": 6
  },
  "stream_id": {
   "S-01": 1,
   "S-26": 1,
   "S-43": 2,
   "S-46": 1
  }
 },
 "content/scenario-guides.json": {
  "number_unit": {
   "$0 MM/yr": 1,
   "$0.7 MM/yr": 3,
   "$0.88 M/day": 23,
   "$1,226/hr": 5,
   "$1,230/hr": 1,
   "$1,471/hr": 1,
   "$1,500/hr": 3,
   "$1,520/hr": 3,
   "$1,763/hr": 2,
   "$1.28 M/day": 1,
   "$1.805 M/day": 2,
   "$1.9 MM/yr": 2,
   "$10 M/yr": 1,
   "$10,078/hr": 1,
   "$10.2 MM/yr": 2,
   "$10.3 M/yr": 5,
   "$11,000/hr": 1,
   "$11.38 MM/yr": 1,
   "$11.4 MM/yr": 2,
   "$118/hr": 2,
   "$12,188/hr": 2,
   "$12.7 MM/yr": 2,
   "$12.8 M/yr": 4,
   "$135.3 MM/yr": 1,
   "$14,278/hr": 2,
   "$14.8 MM/yr": 3,
   "$140.9 MM/yr": 2,
   "$15.0 M/yr": 1,
   "$15.0 MM/yr": 2,
   "$16.6 MM/yr": 3,
   "$17.0 MM/yr": 1,
   "$17.6 M/yr": 1,
   "$171,100/day": 1,
   "$2,100/hr": 7,
   "$2,197/hr": 2,
   "$2,370/hr": 1,
   "$2,441/hr": 3,
   "$2,480/hr": 1,
   "$2,494/hr": 4,
   "$2,500/hr": 5,
   "$2,501/hr": 2,
   "$2,505/hr": 3,
   "$2,646/hr": 1,
   "$2,734/hr": 2,
   "$2,940/hr": 9,
   "$20 M/yr": 1,
   "$21 M/yr": 6,
   "$21,700/hr": 1,
   "$21.0 M/yr": 1,
   "$22,063/hr": 1,
   "$233/hr": 3,
   "$24,000/hr": 1,
   "$24.7 M/yr": 1,
   "$244/hr": 2,
   "$264.6 MM/yr": 2,
   "$270/hr": 1,
   "$292,500/day": 1,
   "$293.5 MM/yr": 1,
   "$3,000/hr": 1,
   "$3,100/hr": 1,
   "$3,360/hr": 4,
   "$3,542/hr": 1,
   "$3,720/hr": 2,
   "$3,731/hr": 1,
   "$3,746/hr": 3,
   "$3.4 MM/yr": 2,
   "$3.9 MM/yr": 3,
   "$30.8 MM/yr": 3,
   "$303.1 MM/yr": 2,
   "$308.0 MM/yr": 1,
   "$31 M/yr": 3,
   "$31.0 MM/yr": 1,
   "$31.5 MM/yr": 1,
   "$317.3 MM/yr": 2,
   "$324.5 MM/yr": 3,
   "$327.3 MM/yr": 1,
   "$33.4 MM/yr": 1,
   "$330.8 MM/yr": 1,
   "$344.2 MM/yr": 2,
   "$345.5 MM/yr": 1,
   "$347.1 MM/yr": 1,
   "$349.9 MM/yr": 2,
   "$350.5 MM/yr": 1,
   "$352.9 MM/yr": 2,
   "$354.4 MM/yr": 3,
   "$36,000/day": 1,
   "$36,500/day": 1,
   "$361.5 MM/yr": 1,
   "$362.3 MM/yr": 1,
   "$362.9 MM/yr": 3,
   "$377.9 MM/yr": 2,
   "$4,200/hr": 8,
   "$4,257/hr": 3,
   "$4,393/hr": 1,
   "$4,620/hr": 1,
   "$4.5 MM/yr": 1,
   "$4.9 MM/yr": 2,
   "$400/hr": 2,
   "$405.3 MM/yr": 2,
   "$41.5 MM/yr": 2,
   "$413 MM/yr": 1,
   "$415.6 MM/yr": 2,
   "$42.2 MM/yr": 2,
   "$422 MM/yr": 1,
   "$423.6 MM/yr": 2,
   "$425.0 MM/yr": 2,
   "$426 MM/yr": 2,
   "$426.8 MM/yr": 1,
   "$431.2 MM/yr": 2,
   "$431.6 MM/yr": 2,
   "$435.2 MM/yr": 4,
   "$437.0 MM/yr": 2,
   "$441.4 MM/yr": 2,
   "$441.5 MM/yr": 1,
   "$442.5 MM/yr": 1,
   "$443.0 MM/yr": 2,
   "$443.8 MM/yr": 1,
   "$443.9 MM/yr": 7,
   "$444.0 MM/yr": 3,
   "$444.4 MM/yr": 3,
   "$446.3 MM/yr": 3,
   "$446.4 MM/yr": 20,
   "$446.7 MM/yr": 3,
   "$446.8 MM/yr": 3,
   "$447.1 MM/yr": 2,
   "$449 MM/yr": 4,
   "$450.9 MM/yr": 4,
   "$456.1 MM/yr": 1,
   "$462.3 MM/yr": 4,
   "$463.0 MM/yr": 2,
   "$475.2 MM/yr": 2,
   "$5,000/hr": 4,
   "$5.0 MM/yr": 2,
   "$500/hr": 1,
   "$51.0 M/yr": 1,
   "$51.0 MM/yr": 3,
   "$529,500/day": 1,
   "$59.9 M/yr": 2,
   "$59.9 MM/yr": 4,
   "$6,071/hr": 1,
   "$6,500/day": 1,
   "$6,804/hr": 2,
   "$6.3 MM/yr": 1,
   "$60,000/day": 3,
   "$64,000/day": 1,
   "$7,129/hr": 3,
   "$7,560/hr": 2,
   "$7.2 MM/yr": 1,
   "$8,871/hr": 1,
   "$840/hr": 6,
   "$89,900/day": 1,
   "$9,600/day": 1,
   "$9,744/hr": 3,
   "$9.7 MM/yr": 2,
   "$93.2 MM/yr": 3,
   "$99/hr": 2,
   "1,000 t/day": 2,
   "1,050 t/day": 8,
   "1,200 t/day": 3,
   "1.0 MMBtu": 3,
   "1.1 bar": 5,
   "1.4 MW": 3,
   "1.5 MW": 3,
   "1.5 bar": 7,
   "1.6 MW": 2,
   "1.8 MW": 3,
   "10 bar": 6,
   "10 °C": 3,
   "100 bar": 2,
   "105 bar": 2,
   "11.6 °C": 4,
   "130 days": 3,
   "14 °C": 1,
   "140 MW": 2,
   "150 MW": 4,
   "150 t/day": 1,
   "150.0 MW": 2,
   "164 MW": 4,
   "175 MW": 1,
   "18 °C": 2,
   "18.7 °C": 1,
   "2,500 t/day": 1,
   "2,763 t/day": 1,
   "2,800 t/day": 5,
   "2.0 MMBtu": 2,
   "2.2 MW": 1,
   "2.2 bar": 6,
   "2.4 MMBtu": 1,
   "2.43 MMBtu": 3,
   "20 °C": 5,
   "200 t/day": 2,
   "220 MW": 1,
   "220 °C": 2,
   "23.3 °C": 3,
   "237 °C": 2,
   "250 MW": 2,
   "250 t/day": 1,
   "250 °C": 5,
   "250.0 °C": 13,
   "250.4 °C": 9,
   "250.5 °C": 7,
   "253.9 °C": 1,
   "254.0 °C": 4,
   "255 °C": 6,
   "255.0 °C": 2,
   "257.7 °C": 1,
   "258 °C": 2,
   "260 °C": 10,
   "260.2 °C": 2,
   "262 °C": 1,
   "262.0 °C": 5,
   "264.0 °C": 3,
   "266 °C": 4,
   "268 °C": 1,
   "27.57 MMBtu": 5,
   "270 °C": 29,
   "271 °C": 2,
   "275 °C": 2,
   "278 °C": 1,
   "28 °C": 5,
   "28.0 °C": 4,
   "28.7 °C": 1,
   "280 °C": 3,
   "285 °C": 1,
   "29.5 MMBtu": 1,
   "298 K": 2,
   "3 °C": 1,
   "3,000 t/day": 1,
   "3,100 t/day": 6,
   "3,132 t/day": 1,
   "3.8 °C": 5,
   "30.0 MMBtu": 4,
   "300 °C": 15,
   "31 MMBtu": 1,
   "31.0 MMBtu": 4,
   "32 °C": 6,
   "32.0 MMBtu": 2,
   "34.7 °C": 1,
   "35 MW": 1,
   "35.5 MW": 2,
   "350 days": 1,
   "36 °C": 9,
   "36.0 °C": 5,
   "36.9 MW": 2,
   "37.7 MW": 3,
   "38 °C": 6,
   "38.0 MW": 2,
   "38.0 °C": 3,
   "38.3 MW": 1,
   "38.6 MW": 3,
   "39.5 MW": 6,
   "39.5 °C": 3,
   "39.9 MW": 6,
   "4,500 t/day": 6,
   "4.0 MW": 1,
   "4.5 MW": 2,
   "40 °C": 1,
   "40.4 MW": 2,
   "400 t/day": 2,
   "42 MW": 1,
   "44.7 °C": 1,
   "45 °C": 5,
   "45.0 °C": 3,
   "5 °C": 6,
   "5,000 t/day": 9,
   "5,200 t/day": 10,
   "5,300 t/day": 2,
   "5,500 t/day": 3,
   "5.0 °C": 1,
   "5.2 °C": 2,
   "50 °C": 1,
   "500 t/day": 4,
   "55 °C": 2,
   "64.7 °C": 4,
   "65 bar": 1,
   "650 t/day": 1,
   "7 °C": 1,
   "7.3 °C": 2,
   "70 bar": 2,
   "75 bar": 15,
   "750 t/day": 1,
   "8 °C": 1,
   "8,400 hr/yr": 12,
   "80 bar": 11,
   "80.0 bar": 4,
   "85 bar": 4,
   "90 bar": 14,
   "90.6 kJ/mol": 1,
   "900 t/day": 3
  },
  "unit_tag": {
   "C-401": 1,
   "C-403": 10,
   "C-404": 71,
   "E-401": 1,
   "E-402": 2,
   "E-403 B": 3,
   "E-404": 5,
   "E-407": 2,
   "E-410": 6,
   "E-411": 13,
   "MX-401": 3,
   "MX-402": 1,
   "R-401": 7,
   "R-402": 3,
   "R-403": 64,
   "SP-401": 29,
   "T-401": 2,
   "T-402": 74,
   "V-402": 18
  },
  "stream_id": {
   "s01": 2,
   "s02": 1,
   "s03": 1,
   "s04": 1,
   "s05": 3,
   "s06": 2,
   "s09": 3,
   "s14": 2,
   "s15": 2,
   "s16": 4,
   "s17": 2,
   "s18": 10,
   "s19": 7,
   "s20": 4,
   "s21": 4,
   "s22": 3,
   "s23": 5,
   "s25": 1,
   "s26": 7,
   "s27": 8,
   "s28": 2,
   "s35": 6,
   "s36": 5,
   "s37": 3,
   "s41": 1
  }
 },
 "content/system-guides.json": {
  "number_unit": {
   "250 °C": 1,
   "270 °C": 1,
   "300 °C": 1,
   "31 unit": 1,
   "5,000 t/day": 2,
   "80 bar": 1
  },
  "unit_tag": {
   "R-403": 1,
   "T-402": 2
  },
  "stream_id": {
   "S-43": 2
  }
 },
 "data/scenarios.js": {
  "number_unit": {
   "$0 MM/yr": 1,
   "$0.88 M/day": 3,
   "$1,226/hr": 2,
   "$1,500/hr": 1,
   "$10.3 M/yr": 1,
   "$2,100/hr": 1,
   "$2,500/hr": 1,
   "$2,505/hr": 1,
   "$3,731/hr": 1,
   "$423.6 MM/yr": 1,
   "$426 MM/yr": 1,
   "$435.2 MM/yr": 1,
   "$443.9 MM/yr": 2,
   "$450.9 MM/yr": 1,
   "$462.3 MM/yr": 1,
   "$475.2 MM/yr": 1,
   "$60,000/day": 1,
   "$7,129/hr": 1,
   "1,050 t/day": 3,
   "1,200 t/day": 1,
   "1.0 MMBtu": 1,
   "1.5 bar": 1,
   "10 bar": 2,
   "130 days": 1,
   "165 MW": 1,
   "20 °C": 1,
   "23.3 °C": 1,
   "237 °C": 1,
   "250.0 °C": 1,
   "250.4 °C": 1,
   "255 °C": 1,
   "260 °C": 1,
   "266 °C": 1,
   "270 °C": 9,
   "28.0 °C": 1,
   "280 °C": 1,
   "3,100 t/day": 2,
   "300 °C": 5,
   "31 MMBtu": 1,
   "32 °C": 1,
   "36 °C": 3,
   "36.0 °C": 1,
   "39.5 °C": 1,
   "4,500 t/day": 1,
   "400 t/day": 1,
   "45 °C": 2,
   "5 °C": 3,
   "5,200 t/day": 2,
   "5,500 t/day": 1,
   "64.7 °C": 1,
   "75 bar": 3,
   "750 t/day": 1,
   "80 bar": 1,
   "90 bar": 2,
   "90.6 kJ/mol": 1
  },
  "unit_tag": {
   "C-401": 1,
   "C-403": 3,
   "C-404": 21,
   "E-401": 1,
   "E-402": 2,
   "E-403 B": 2,
   "E-404": 4,
   "E-407": 1,
   "E-410": 1,
   "E-411": 3,
   "MX-401": 2,
   "MX-402": 1,
   "R-401": 5,
   "R-402": 3,
   "R-403": 29,
   "SP-401": 16,
   "T-401": 2,
   "T-402": 34,
   "V-402": 8
  },
  "stream_id": {
   "s01": 3,
   "s02": 1,
   "s03": 1,
   "s04": 1,
   "s05": 3,
   "s06": 3,
   "s07": 1,
   "s08": 1,
   "s09": 4,
   "s10": 1,
   "s14": 2,
   "s15": 5,
   "s16": 3,
   "s17": 3,
   "s18": 13,
   "s19": 12,
   "s20": 15,
   "s21": 2,
   "s22": 4,
   "s23": 7,
   "s24": 3,
   "s25": 1,
   "s26": 11,
   "s27": 11,
   "s28": 8,
   "s35": 7,
   "s36": 5,
   "s37": 4,
   "s38": 4,
   "s39": 4,
   "s40": 4,
   "s41": 5,
   "s42": 2,
   "s43": 8,
   "s46": 3
  }
 },
 "drawer-v4.js": {
  "number_unit": {
   "$0 MM/yr": 1,
   "270 °C": 1,
   "300 °C": 1,
   "31 units": 1,
   "8,400 hr/yr": 1
  },
  "unit_tag": {
   "C-404": 2,
   "E-411": 2,
   "R-403": 3,
   "T-402": 2,
   "V-402": 1
  }
 },
 "index.html": {
  "number_unit": {
   "$2,494/hr": 3,
   "$446.4 MM/yr": 1,
   "238 °C": 3,
   "250.0 °C": 7,
   "268 °C": 1,
   "40 °C": 3,
   "880 °C": 4
  },
  "unit_tag": {
   "C-401": 3,
   "C-402": 3,
   "C-403": 3,
   "C-404": 3,
   "E-401": 3,
   "E-402": 3,
   "E-403 A": 3,
   "E-403 B": 3,
   "E-404": 3,
   "E-405": 3,
   "E-407": 3,
   "E-408": 3,
   "E-409": 3,
   "E-410": 3,
   "E-411": 3,
   "MX-401": 3,
   "MX-402": 3,
   "P-401": 3,
   "P-402": 3,
   "P-403": 3,
   "R-401": 4,
   "R-402": 3,
   "R-403": 11,
   "SP-401": 3,
   "T-401": 23,
   "T-402": 28,
   "V-401": 3,
   "V-402": 3,
   "V-403": 3,
   "V-404": 3,
   "VLV-401": 3
  },
  "stream_id": {
   "S-01": 5,
   "S-02": 2,
   "S-03": 2,
   "S-04": 2,
   "S-05": 2,
   "S-06": 2,
   "S-07": 2,
   "S-08": 2,
   "S-09": 2,
   "S-10": 2,
   "S-11": 2,
   "S-12": 2,
   "S-13": 2,
   "S-14": 2,
   "S-15": 14,
   "S-16": 2,
   "S-17": 2,
   "S-18": 2,
   "S-19": 2,
   "S-20": 2,
   "S-21": 2,
   "S-22": 2,
   "S-23": 2,
   "S-24": 2,
   "S-25": 12,
   "S-26": 2,
   "S-27": 2,
   "S-28": 4,
   "S-29": 4,
   "S-30": 2,
   "S-31": 2,
   "S-32": 2,
   "S-33": 2,
   "S-34": 2,
   "S-35": 2,
   "S-36": 2,
   "S-37": 2,
   "S-38": 2,
   "S-39": 2,
   "S-40": 2,
   "S-41": 2,
   "S-42": 2,
   "S-43": 2,
   "S-44": 2,
   "S-45": 2,
   "S-46": 5
  }
 },
 "onboarding-w15.js": {
  "unit_tag": {
   "C-404": 3,
   "E-403 A": 2,
   "E-403 B": 1,
   "E-407": 3,
   "R-401": 2,
   "R-402": 2,
   "R-403": 13,
   "SP-401": 3,
   "T-401": 3,
   "T-402": 5,
   "V-402": 3
  },
  "stream_id": {
   "S-23": 2,
   "S-27": 2,
   "S-28": 2,
   "s23": 1,
   "s27": 1,
   "s28": 1
  }
 }
};

// Known-wrong strings that must not reappear in verification-v5.js
// rendered strings.
const KNOWN_WRONG = [
  "S-01 to S-43",
  "30 units",
  "fromopen_literature",
  "model_difference_labelled",
];

// --- main -------------------------------------------------------------------

let current;
try {
  current = collect();
} catch (err) {
  console.error(`lint_prose_literals: cannot scan sources: ${err.message}`);
  process.exit(2);
}

if (printBaseline) {
  // Sorted keys, empty kinds dropped, so the embedded baseline is stable.
  const sorted = {};
  for (const rel of Object.keys(current).sort()) {
    sorted[rel] = {};
    for (const kind of Object.keys(PATTERNS)) {
      const lits = current[rel][kind];
      const keys = Object.keys(lits).sort();
      if (keys.length) {
        sorted[rel][kind] = Object.fromEntries(keys.map((k) => [k, lits[k]]));
      }
    }
  }
  console.log(JSON.stringify(sorted, null, 1));
  process.exit(0);
}

const violations = [];
let totalCurrent = 0;
let totalBaseline = 0;
let removed = 0;

for (const rel of Object.keys(current).sort()) {
  for (const kind of Object.keys(PATTERNS)) {
    const cur = current[rel][kind];
    const base = BASELINE[rel]?.[kind] ?? {};
    for (const [lit, count] of Object.entries(cur)) {
      totalCurrent += count;
      const allowed = base[lit] ?? 0;
      if (count > allowed) {
        violations.push({ rel, kind, lit, excess: count - allowed, count, allowed });
      }
    }
    for (const [lit, count] of Object.entries(base)) {
      totalBaseline += count;
      if ((cur[lit] ?? 0) < count) removed += count - (cur[lit] ?? 0);
    }
  }
}

// A baseline file that vanished from the source list is stale, not a pass
// to keep silently: its literals would no longer be checked at all.
for (const rel of Object.keys(BASELINE)) {
  if (!(rel in current)) {
    violations.push({
      rel, kind: "(source)", lit: "baseline source no longer scanned",
      excess: 1, count: 0, allowed: 0,
    });
  }
}

try {
  const rendered = jsStrings(
    readFileSync(join(ROOT, "verification-v5.js"), "utf8"),
  ).join("\n");
  for (const bad of KNOWN_WRONG) {
    if (rendered.includes(bad)) {
      violations.push({
        rel: "verification-v5.js", kind: "known_wrong", lit: bad,
        excess: 1, count: 1, allowed: 0,
      });
    }
  }
} catch (err) {
  console.error(`lint_prose_literals: cannot read verification-v5.js: ${err.message}`);
  process.exit(2);
}

if (violations.length) {
  console.error(
    `lint_prose_literals: FAIL — ${violations.length} new literal(s) beyond the 2026-12-30 classified baseline:`,
  );
  for (const v of violations) {
    console.error(
      `  ${v.rel} [${v.kind}] ${JSON.stringify(v.lit)} x${v.excess} new (current ${v.count}, baseline ${v.allowed})`,
    );
  }
  console.error(
    "Classify each new literal (audit ledger classes a-d), fix or derive it if it is a snapshot, then refresh BASELINE via --print-baseline.",
  );
  process.exit(1);
}

console.log(
  `lint_prose_literals: OK — ${totalCurrent} literal occurrence(s) across ${Object.keys(current).length} prose sources, none beyond the 2026-12-30 classified baseline (${totalBaseline} baseline occurrence(s)${removed ? `, ${removed} removed since baseline — refresh BASELINE` : ""}); known-wrong strings absent from verification-v5.js.`,
);
