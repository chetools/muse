#!/usr/bin/env node
// Phase A PFD gate: verbatim eo_sim/web SVG identity, zones, scope inventory.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const fails = [];
const check = (name, ok, detail = "") => {
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " " + detail : ""));
  if (!ok) fails.push(name);
};

const out = join(mkdtempSync(join(tmpdir(), "msq-gate-")), "harness.html");
execFileSync("python3", [join(ROOT, "scripts/build_shell_harness.py"), out]);
const html = readFileSync(out, "utf8");

// 1. closed-world data-zone allowlist: exactly the 8 contract zones
const zones = [...new Set([...html.matchAll(/data-zone="([^"]+)"/g)].map((m) => m[1]))].sort();
const wantZones = ["clue-popover", "eo-native-workbench", "landing-grid", "pfd-stage",
  "quest-dock", "topbar", "viewport-gate", "workbench"];
check("zones_exactly_8", JSON.stringify(zones) === JSON.stringify(wantZones), zones.join(","));

// 2. verbatim 3-band SVG identity (eo_sim/web flowsheet, not a redraw)
check("pfd_root_testid", /<svg data-testid="pfd-root" class="pfd"/.test(html), "");
check("pfd_viewbox_verbatim", html.includes('viewBox="8 18 2464 1539"'), "");
for (const band of ["A: Reformer / syngas preparation", "B: Synthesis loop", "C: Purification"])
  check("band_" + band[0], html.includes(band), "");
check("no_synthetic_svg", !html.includes("STREAM_PATHS") && !html.includes('viewBox="0 0 1000 340"'), "");

// 3. canonical inventory: 31 unit tags + 46 streams, zero omissions/renames
const gloss = JSON.parse(readFileSync(join(ROOT, "contracts/glossary.locked.json"), "utf8"));
const inv = gloss.canonical_pfd_inventory;
const tags = [...html.matchAll(/data-equipment-tag="([^"]+)"/g)].map((m) => m[1]);
const wantTags = [...inv.primary_units_18, ...inv.aux_glyphs_13].sort();
check("unit_inventory_31", JSON.stringify([...new Set(tags)].sort()) === JSON.stringify(wantTags),
  `found={${tags.length}/${new Set(tags).size}}`);
const streams = [...html.matchAll(/data-stream-id="(s\d\d)"/g)].map((m) => m[1]);
const wantStreams = inv.streams_46.map((s) => s.toLowerCase().replace("-", ""));
check("stream_inventory_46", wantStreams.every((s) => streams.includes(s)),
  `found=${new Set(streams).size}`);

// 4. shell-lock fixtures: full-plant toggle, reserved EO slot, graduation prompt
for (const [name, pat] of [
  ["show_full_plant", /data-testid="pfd-show-full"/],
  ["eo_native_reserved", /data-zone="eo-native-workbench"[^>]*data-reserved="true"/],
  ["graduation_prompt_el", /data-testid="graduation-prompt"/],
  ["mock_solver_adapter", /MockSolverAdapter/],
  ["pfd_stage_mount", /data-zone="pfd-stage"[^>]*>[\s\S]{0,200}<svg data-testid="pfd-root"/],
]) check(name, pat.test(html), "");

// 5. forbidden shell patterns
check("no_raw_100vh", !/100vh/.test(html), "");
check("no_infinite_idle_animation", !/animation-iteration-count:\s*infinite/.test(html), "");
check("no_uc_logo", !/uc-logo|university-of-cincinnati-logo/i.test(html), "");

console.log("check_pfd: " + (fails.length ? "FAIL " + fails.join(",") : "PASS"));
process.exit(fails.length ? 1 : 0);
