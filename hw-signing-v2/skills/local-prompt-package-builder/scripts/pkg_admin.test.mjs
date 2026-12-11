#!/usr/bin/env node
// Tests for scripts/pkg_admin.mjs against a local stub of the grading
// worker's /admin/packages endpoints, implementing the SPEC's
// transitions minimally (draft -> trialled gated on a 5/5 + 5/5 trial
// or an override reason; trialled -> open; open -> closed; closed or
// draft -> retired; identical text under one name rejected). The
// stub's status codes, error strings, and response fields mirror
// worker.js's handlers (handlePackageCreate/List/Show/Status and
// packageMeta) — synced in Wave 3C (audit M22), after the stub had
// drifted (400 for the duplicate create the Worker answers 409, a
// numeric jobs field where packageMeta returns a counts object, a
// trial_json response field the Worker calls trial, 400 for the
// illegal transition the Worker answers 409, and a two-field status
// response where the Worker returns the full packageMeta).
// No dependencies (Node 18+).
//   node scripts/pkg_admin.test.mjs
// The test writes its config into a temporary directory and points
// the helper at it through PKG_ADMIN_CONFIG, so the live config.json
// in the skill folder is never opened for writing (a killed run once
// could leave the stub config in its place, clobbering the live
// admin token). The helper runs as a child process, as the skill's
// procedures do, and the suite asserts the live config is untouched.
// Exit code 0 when every check passes, 1 otherwise.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const skillDir = new URL("../", import.meta.url);
const configUrl = new URL("config.json", skillDir);
const scriptUrl = new URL("scripts/pkg_admin.mjs", skillDir);
const TOKEN = "test-admin-token-7f3a";

const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");

// ---- stub worker -----------------------------------------------------
const store = new Map(); // pkg identifier -> record
const seenUrls = [];
// packageMeta's shape in worker.js: the parsed trial (never the raw
// trial_json), a job-counts object, and — in the list only — the
// semester binding under `db`. The stub holds no jobs, so every
// package counts {total: 0}, and its single binding is "DB".
const meta = (r) => ({
  pkg: r.pkg,
  version: r.version,
  content_sha256: r.content_sha256,
  status: r.status,
  trial: r.trial_json
    ? {
        completeness: r.trial_json.completeness,
        accuracy: r.trial_json.accuracy,
      }
    : null,
  jobs: { total: 0 },
  created_at: r.created_at,
});
const stub = createServer((req, res) => {
  seenUrls.push(req.url);
  const json = (code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (req.headers["x-admin-token"] !== TOKEN) {
    return json(401, { error: "unauthorized" });
  }
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const data = body ? JSON.parse(body) : {};
    const url = new URL(req.url, "http://stub");
    const parts = url.pathname.split("/").filter(Boolean); // admin/packages[/<pkg>[/status]]
    if (req.method === "POST" && url.pathname === "/admin/packages") {
      const { pkg_name, text } = data;
      if (
        typeof pkg_name !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(pkg_name) ||
        typeof text !== "string" ||
        text.length < 1
      ) {
        return json(400, { error: "invalid request body" });
      }
      const versions = [...store.values()].filter((r) => r.name === pkg_name);
      if (versions.some((r) => r.text === text)) {
        return json(409, { error: "identical package text already stored" });
      }
      const version = versions.length
        ? Math.max(...versions.map((r) => r.version)) + 1
        : 1;
      const rec = {
        pkg: pkg_name + " v" + version,
        name: pkg_name,
        version,
        text,
        content_sha256: sha256(text),
        status: "draft",
        trial_json: null,
        override_reason: null,
        created_at: "2026-11-09T00:00:00Z",
      };
      store.set(rec.pkg, rec);
      return json(200, {
        pkg: rec.pkg,
        version,
        content_sha256: rec.content_sha256,
        status: "draft",
      });
    }
    if (req.method === "GET" && url.pathname === "/admin/packages") {
      return json(
        200,
        [...store.values()].map((r) => ({ ...meta(r), db: "DB" })),
      );
    }
    if (parts.length >= 3 && parts[0] === "admin" && parts[1] === "packages") {
      // M22 fixture: a 200 whose body is the JSON literal null, to
      // prove the helper discards a non-object answer instead of
      // treating it as a record.
      if (
        req.method === "GET" &&
        parts.length === 3 &&
        decodeURIComponent(parts[2]) === "nulljson v1"
      ) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end("null");
      }
      const rec = store.get(decodeURIComponent(parts[2]));
      if (!rec) return json(404, { error: "unknown package" });
      if (req.method === "GET" && parts.length === 3) {
        return json(200, {
          ...meta(rec),
          text: rec.text,
          override_reason: rec.override_reason,
        });
      }
      if (
        req.method === "POST" &&
        parts.length === 4 &&
        parts[3] === "status"
      ) {
        const to = data.status;
        if (typeof to !== "string") {
          return json(400, { error: "invalid request body" });
        }
        const legal = {
          draft: ["trialled", "retired"],
          trialled: ["open"],
          open: ["closed"],
          closed: ["retired"],
          retired: [],
        };
        if (!(to in legal)) {
          return json(400, { error: "unknown status" });
        }
        if (!legal[rec.status].includes(to)) {
          return json(
            409,
            { error: "cannot move " + rec.status + " to " + to },
          );
        }
        if (to === "trialled") {
          const t = data.trial;
          const isScore = (n) =>
            Number.isInteger(n) && n >= 0 && n <= 5;
          if (!t || !isScore(t.completeness) || !isScore(t.accuracy)) {
            return json(400, {
              error: "trial with completeness and accuracy required",
            });
          }
          const perfect = t.completeness === 5 && t.accuracy === 5;
          if (!perfect && !data.override_reason) {
            return json(400, {
              error: "trial below 5/5 requires an override reason",
            });
          }
          rec.trial_json = t;
          rec.override_reason = data.override_reason || null;
        }
        rec.status = to;
        return json(200, meta(rec));
      }
    }
    return json(404, { error: "no such route" });
  });
});
await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
const worker = "http://127.0.0.1:" + stub.address().port;

// ---- harness ----------------------------------------------------------
let passed = 0,
  failed = 0;
function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log("PASS  " + name);
  } else {
    failed++;
    console.log("FAIL  " + name + (detail ? " — " + detail : ""));
  }
}
const allOutput = [];
function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptUrl.pathname, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PKG_ADMIN_CONFIG: testConfigPath },
    });
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) =>
      resolve({ status: 1, stdout, stderr: stderr + String(e) }),
    );
    child.on("close", (code) => {
      allOutput.push(stdout, stderr);
      resolve({ status: code === null ? 1 : code, stdout, stderr });
    });
  });
}

// Isolation (H23): the suite's config lives in a temp directory and
// reaches the helper only through PKG_ADMIN_CONFIG. The live config
// in the skill folder is snapshotted (bytes only, never printed) so
// the suite can prove at the end that it was never written.
const liveConfigBefore = existsSync(configUrl)
  ? readFileSync(configUrl, "utf8")
  : null;

const work = mkdtempSync(join(tmpdir(), "pkg-admin-test-"));
const testConfigPath = join(work, "config.json");
writeFileSync(
  testConfigPath,
  JSON.stringify({ worker, adminToken: TOKEN }) + "\n",
  "utf8",
);
const pkgText =
  "# Prompt package (pkg: widget-flow v1)\n\nStatus: test fixture.\n\n" +
  "## Homework description\n\nExplain the widget.\n\n" +
  "## Lecture transcript portions\n\nWidgets flow.\n\n" +
  "## Grading basis\n\nHolistic.\n";
const pkgFile = join(work, "widget-flow.md");
writeFileSync(pkgFile, pkgText, "utf8");
const pkgText2 = pkgText.replace("widget-flow v1", "gadget-flow v1");
const pkgFile2 = join(work, "gadget-flow.md");
writeFileSync(pkgFile2, pkgText2, "utf8");
const pkgText3 = pkgText.replace("widget-flow v1", "my_widget_flow v1");
const pkgFile3 = join(work, "my_widget_flow.md");
writeFileSync(pkgFile3, pkgText3, "utf8");

try {
  // create: name parsed from the header line (version ignored), draft.
  let r = await run(["create", pkgFile]);
  check("create exits 0", r.status === 0, r.stderr);
  let rec = JSON.parse(r.stdout);
  check(
    "create returns server-assigned pkg id and hash",
    rec.pkg === "widget-flow v1" &&
      rec.status === "draft" &&
      rec.content_sha256 === sha256(pkgText),
    r.stdout,
  );

  // identical text under the same name is refused.
  r = await run(["create", pkgFile]);
  check("duplicate create exits non-zero", r.status !== 0);

  // list: metadata only.
  r = await run(["list"]);
  const list = JSON.parse(r.stdout);
  check(
    "list shows the draft without its text",
    Array.isArray(list) &&
      list.length === 1 &&
      list[0].pkg === "widget-flow v1" &&
      !("text" in list[0]),
    r.stdout,
  );

  // show: full record with text.
  r = await run(["show", "widget-flow v1"]);
  rec = JSON.parse(r.stdout);
  check("show returns the full text", rec.text === pkgText);

  // trial gate: 4/5 without an override reason is refused...
  r = await run(["trial", "widget-flow v1", "4", "5"]);
  check("trial 4/5 without override exits non-zero", r.status !== 0);
  r = await run(["show", "widget-flow v1"]);
  check(
    "package stays draft after refused trial",
    JSON.parse(r.stdout).status === "draft",
  );

  // ...and accepted with one, the reason stored.
  r = await run([
    "trial",
    "widget-flow v1",
    "4",
    "5",
    "Part 2 derivation is beyond the lecture by design.",
  ]);
  check("trial 4/5 with override exits 0", r.status === 0, r.stderr);
  r = await run(["show", "widget-flow v1"]);
  rec = JSON.parse(r.stdout);
  check(
    "override reason and trial are recorded",
    rec.status === "trialled" &&
      rec.override_reason ===
        "Part 2 derivation is beyond the lecture by design." &&
      // worker.js returns the parsed trial under `trial`;
      // `trial_json` is the storage column and never a response
      // field (the stub used to diverge here — M22 stub sync).
      rec.trial.completeness === 4 &&
      !("trial_json" in rec),
    r.stdout,
  );

  // a perfect trial needs no override (second package).
  await run(["create", pkgFile2]);
  r = await run(["trial", "gadget-flow v1", "5", "5"]);
  check("trial 5/5 without override exits 0", r.status === 0, r.stderr);

  // H24: a package name containing underscores is taken in full —
  // the header regex must not truncate at the first underscore.
  r = await run(["create", pkgFile3]);
  check("underscore-name create exits 0", r.status === 0, r.stderr);
  check(
    "underscore package name is not truncated",
    JSON.parse(r.stdout).pkg === "my_widget_flow v1",
    r.stdout,
  );

  // M22 stub sync: the duplicate-create refusal carries the
  // Worker's 409 answer (the helper surfaces its error text).
  r = await run(["create", pkgFile]);
  check(
    "duplicate create is refused with the worker's 409 text",
    r.status !== 0 &&
      r.stderr.includes("identical package text already stored"),
    r.stderr,
  );

  // M22 stub sync: list entries carry packageMeta's shape — a
  // job-counts object (not the stub's old numeric 0) and the
  // semester binding under `db`.
  r = await run(["list"]);
  const listNow = JSON.parse(r.stdout);
  check(
    "list entries carry a jobs counts object and a db binding",
    listNow.length > 0 &&
      listNow.every(
        (e) =>
          e.jobs &&
          typeof e.jobs === "object" &&
          e.jobs.total === 0 &&
          typeof e.db === "string",
      ),
    r.stdout,
  );

  // M22 stub sync: an illegal transition is the Worker's 409
  // "cannot move ... to ...", not a 400.
  r = await run(["close", "my_widget_flow v1"]);
  check(
    "illegal transition is refused with the worker's 409 text",
    r.status !== 0 && r.stderr.includes("cannot move draft to closed"),
    r.stderr,
  );

  // M22: trial scores are validated as text. Number("") is 0, so
  // an empty score used to be recorded as a 0; "5.0" and "6" were
  // only caught by range checks after coercion.
  for (const [c, a] of [["", "5"], ["5", ""], ["6", "5"], ["5.0", "5"]]) {
    r = await run(["trial", "my_widget_flow v1", c, a]);
    check(
      "trial rejects score pair " + JSON.stringify([c, a]),
      r.status !== 0,
      r.stderr,
    );
  }
  r = await run(["show", "my_widget_flow v1"]);
  check(
    "package stays draft after the rejected trials",
    JSON.parse(r.stdout).status === "draft",
  );

  // M22: a 200 with a null JSON body is discarded, not treated
  // as a record.
  r = await run(["show", "nulljson v1"]);
  check(
    "show discards a null JSON answer",
    r.status !== 0 && r.stderr.includes("without a JSON body"),
    r.stderr,
  );

  // M22: fetch calls carry the 30 s abort timeout. The signal
  // cannot be observed by the stub, so the wiring is asserted
  // statically on the source.
  check(
    "pkg_admin fetch calls use AbortSignal.timeout(30000)",
    readFileSync(scriptUrl, "utf8").includes("AbortSignal.timeout(30000)"),
  );

  // open, then link.
  r = await run(["open", "widget-flow v1"]);
  check("open exits 0", r.status === 0, r.stderr);
  const pageBase = "https://chetools.github.io/muse/hw-signing-v2/";
  r = await run([
    "link",
    "widget-flow v1",
    "CHE1234",
    "HW1",
    pageBase,
  ]);
  check("link exits 0", r.status === 0, r.stderr);
  const linkLine = r.stdout.trim();
  const u = new URL(linkLine);
  check(
    "link parses back with every parameter",
    linkLine.split("\n").length === 1 &&
      u.origin + u.pathname === pageBase &&
      u.searchParams.get("w") === worker &&
      u.searchParams.get("pkg") === "widget-flow v1" &&
      u.searchParams.get("ph") === sha256(pkgText) &&
      u.searchParams.get("course") === "CHE1234" &&
      u.searchParams.get("asg") === "HW1",
    linkLine,
  );

  // M22: an unparseable page base is refused before any link is
  // built or printed (the base is validated with new URL()).
  r = await run([
    "link",
    "widget-flow v1",
    "CHE1234",
    "HW1",
    "not a url",
  ]);
  check(
    "link refuses an invalid page base",
    r.status !== 0 &&
      r.stdout.trim() === "" &&
      r.stderr.includes("not a valid URL"),
    r.stderr,
  );

  // close, then link is refused; retire from closed.
  r = await run(["close", "widget-flow v1"]);
  check("close exits 0", r.status === 0, r.stderr);
  r = await run(["link", "widget-flow v1", "CHE1234", "HW1", pageBase]);
  check("link for a closed package exits non-zero", r.status !== 0);
  r = await run(["retire", "widget-flow v1"]);
  check("retire exits 0", r.status === 0, r.stderr);
  r = await run(["show", "widget-flow v1"]);
  check(
    "package is retired",
    JSON.parse(r.stdout).status === "retired",
  );

  // token hygiene.
  check(
    "admin token never appears in any output",
    !allOutput.join("").includes(TOKEN),
  );
  check(
    "admin token never appears in a requested URL",
    !seenUrls.some((u) => u.includes(TOKEN)),
  );

  // H23 isolation: every child run read the temp config, and the
  // live config in the skill folder is exactly as the suite found
  // it (byte-identical when present, still absent when it was not).
  check(
    "suite config was written at the temp path, not the live one",
    existsSync(testConfigPath) &&
      JSON.parse(readFileSync(testConfigPath, "utf8")).worker === worker,
  );
  check(
    "live config.json untouched by the suite",
    liveConfigBefore === null
      ? !existsSync(configUrl)
      : existsSync(configUrl) &&
          readFileSync(configUrl, "utf8") === liveConfigBefore,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
  stub.close();
}

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
