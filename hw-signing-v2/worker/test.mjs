// Tests for the hw-grading Worker (HW Signing v2), run locally in Node:
//   node test.mjs
// Exercises the Worker's fetch handler directly against an in-memory
// D1 shim implemented below, with a stubbed global fetch for the
// YouTube oEmbed calls and the push service. No network access.
import { readFileSync } from "node:fs";
import worker from "./worker.js";

// ------------------------------------------------- schema columns
// The authoritative column lists, parsed from schema.sql (Wave 1
// fix C2): the D1 shim below throws on an INSERT or UPDATE that
// names a column schema.sql does not create, so a Worker statement
// writing a dropped column (as handleJobCreate and
// handleJobFinalize did for the 2.8.0 drops) fails the suite
// instead of failing only on a freshly provisioned database.
const SCHEMA_COLUMNS = (() => {
  const sql = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
  const out = {};
  const re = /CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\n\);/g;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const cols = [];
    for (const line of m[2].split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("--")) continue;
      const first = t.split(/\s+/)[0].replace(/,$/, "");
      if (/^(PRIMARY|UNIQUE|CONSTRAINT|FOREIGN|CHECK)$/i.test(first)) continue;
      cols.push(first);
    }
    out[m[1]] = cols;
  }
  return out;
})();

function assertSchemaColumns(table, cols, sql) {
  const known = SCHEMA_COLUMNS[table];
  if (!known) throw new Error("no such table in schema.sql: " + table);
  for (const c of cols) {
    if (!known.includes(c)) {
      throw new Error(`no column named ${c} in schema.sql table ${table}: ` + sql);
    }
  }
}

// ------------------------------------------------------- D1 shim
// Minimal SQL engine covering exactly the statement shapes worker.js
// uses: INSERT with ?/NULL values; SELECT (*, column list, COUNT(*),
// MAX(col), LENGTH(col) AS alias, and GROUP BY with COUNT(*) AS
// alias — 2.14.2) with AND-combined =, <>, <, <=, >, >=, IS [NOT]
// NULL conditions and ORDER BY; UPDATE ... SET
// col = ?/NULL/col + n ... WHERE ...; DELETE ... WHERE ... . INSERT
// also enforces the schema's uniqueness rules: the primary keys,
// UNIQUE(pkg, code_lookup) on jobs, the jobs_one_per_recording
// partial unique index (2.9.0: one live job per pkg + audio
// fingerprint + transcript hash + run identifier), the spent_tokens
// primary key and the job_creation_counts primary key.
function createDb() {
  const tables = { packages: [], jobs: [], db_meta: [], spent_tokens: [], job_creation_counts: [] };

  function resolveToken(tok, args, ptr) {
    tok = tok.trim();
    if (tok === "?") return args[ptr.i++];
    if (/^NULL$/i.test(tok)) return null;
    if (/^'.*'$/.test(tok)) return tok.slice(1, -1);
    const n = Number(tok);
    return Number.isNaN(n) ? tok : n;
  }

  function evalConds(row, condStr, args, ptr) {
    if (!condStr) return true;
    return condStr.split(/\s+AND\s+/i).every((c) => {
      c = c.trim();
      let m = /^(\w+)\s+IS\s+NOT\s+NULL$/i.exec(c);
      if (m) return row[m[1]] !== null && row[m[1]] !== undefined;
      m = /^(\w+)\s+IS\s+NULL$/i.exec(c);
      if (m) return row[m[1]] === null || row[m[1]] === undefined;
      m = /^(\w+)\s+IN\s+\(SELECT\s+(\w+)\s+FROM\s+(\w+)\s+WHERE\s+(\w+)\s*=\s*\?\)$/i.exec(c);
      if (m) {
        const val = args[ptr.i++];
        const set = new Set(
          tables[m[3]].filter((r) => r[m[4]] === val).map((r) => r[m[2]]),
        );
        return set.has(row[m[1]]);
      }
      m = /^(\w+)\s+IN\s+\(([^)]*)\)$/i.exec(c);
      if (m && !/SELECT/i.test(m[2])) {
        // A literal value list, e.g. status IN ('queued', 'claimed')
        // (2.14.1, audit H4's guarded UPDATE).
        const vals = m[2].split(",").map((tok) => resolveToken(tok, args, ptr));
        return vals.includes(row[m[1]]);
      }
      m = /^(\w+)\s*(=|<>|<=|>=|<|>)\s*(.+)$/.exec(c);
      if (!m) throw new Error("unsupported condition: " + c);
      const val = resolveToken(m[3], args, ptr);
      const rv = row[m[1]];
      switch (m[2]) {
        case "=": return rv === val;
        case "<>": return rv !== val;
        case "<": return rv !== null && rv !== undefined && rv < val;
        case "<=": return rv !== null && rv !== undefined && rv <= val;
        case ">": return rv !== null && rv !== undefined && rv > val;
        case ">=": return rv !== null && rv !== undefined && rv >= val;
      }
      return false;
    });
  }

  function execSelect(sql, args) {
    const m = /^SELECT\s+(.+?)\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+))?$/is.exec(sql.trim());
    if (!m) throw new Error("unsupported SELECT: " + sql);
    const [, list, table, where, groupBy, order] = m;
    // Bind arguments are consumed per row: each row's condition
    // evaluation starts from a fresh pointer.
    let rows = tables[table].filter((r) => evalConds(r, where, args, { i: 0 }));
    if (groupBy) {
      // GROUP BY (2.14.2, for handlePackageList's grouped job
      // counts): group the filtered rows by the named columns,
      // then project the select list per group — a plain column
      // takes the group's value, COUNT(*) AS alias the group's
      // size. Groups surface in first-encounter order.
      const gcols = groupBy.split(",").map((s) => s.trim());
      const groups = new Map();
      for (const r of rows) {
        const key = gcols.map((c) => String(r[c])).join("\u0000");
        if (!groups.has(key)) groups.set(key, { rep: r, n: 0 });
        groups.get(key).n++;
      }
      const cols = list.split(",").map((s) => s.trim());
      let out = [...groups.values()].map((g) => {
        const o = {};
        for (const c of cols) {
          const cm = /^COUNT\(\*\)\s+AS\s+(\w+)$/i.exec(c);
          if (cm) o[cm[1]] = g.n;
          else o[c] = g.rep[c];
        }
        return o;
      });
      if (order) {
        const terms = order.split(",").map((s) => s.trim());
        out = [...out].sort((a, b) => {
          for (const t of terms) {
            const [col, dir] = t.split(/\s+/);
            const desc = dir && dir.toUpperCase() === "DESC";
            if (a[col] < b[col]) return desc ? 1 : -1;
            if (a[col] > b[col]) return desc ? -1 : 1;
          }
          return 0;
        });
      }
      return out;
    }
    if (order) {
      const terms = order.split(",").map((s) => s.trim());
      rows = [...rows].sort((a, b) => {
        for (const t of terms) {
          const [col, dir] = t.split(/\s+/);
          const desc = dir && dir.toUpperCase() === "DESC";
          if (a[col] < b[col]) return desc ? 1 : -1;
          if (a[col] > b[col]) return desc ? -1 : 1;
        }
        return 0;
      });
    }
    const agg = /^COUNT\(\*\)\s+AS\s+(\w+)$/i.exec(list.trim());
    if (agg) return [{ [agg[1]]: rows.length }];
    const mx = /^MAX\((\w+)\)\s+AS\s+(\w+)$/i.exec(list.trim());
    if (mx) {
      return [{ [mx[2]]: rows.length ? Math.max(...rows.map((r) => r[mx[1]])) : null }];
    }
    if (list.trim() === "*") return rows.map((r) => ({ ...r }));
    const cols = list.split(",").map((s) => s.trim());
    return rows.map((r) => {
      const o = {};
      for (const c of cols) {
        const lm = /^LENGTH\((\w+)\)\s+AS\s+(\w+)$/i.exec(c);
        if (lm) {
          o[lm[2]] = r[lm[1]] == null ? null : Array.from(String(r[lm[1]])).length;
        } else {
          o[c] = r[c];
        }
      }
      return o;
    });
  }

  function execWrite(sql, args) {
    sql = sql.trim();
    let m = /^INSERT\s+INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)$/is.exec(sql);
    if (m) {
      const [, table, colStr, valStr] = m;
      const cols = colStr.split(",").map((s) => s.trim());
      assertSchemaColumns(table, cols, sql);
      const toks = valStr.split(",").map((s) => s.trim());
      const ptr = { i: 0 };
      const row = {};
      cols.forEach((c, i) => { row[c] = resolveToken(toks[i], args, ptr); });
      if (table === "jobs") {
        if (tables.jobs.some((r) => r.job_id === row.job_id)) {
          throw new Error("UNIQUE constraint failed: jobs.job_id");
        }
        if (row.code_lookup != null &&
            tables.jobs.some((r) => r.pkg === row.pkg && r.code_lookup === row.code_lookup)) {
          throw new Error("UNIQUE constraint failed: jobs.pkg, jobs.code_lookup");
        }
        // Partial unique index jobs_one_per_recording (2.9.0):
        // among non-expired jobs of any kind, (pkg, audio_sha256,
        // transcript_sha256, run_id) is unique. A missing run_id
        // reads as the empty string, as the Worker stores it.
        if (row.status !== "expired" &&
            tables.jobs.some((r) => r.status !== "expired" &&
              r.pkg === row.pkg && r.audio_sha256 === row.audio_sha256 &&
              r.transcript_sha256 === row.transcript_sha256 &&
              (r.run_id ?? "") === (row.run_id ?? ""))) {
          throw new Error("UNIQUE constraint failed: index 'jobs_one_per_recording'");
        }
      }
      if (table === "spent_tokens") {
        if (tables.spent_tokens.some((r) => r.token_key === row.token_key)) {
          throw new Error("UNIQUE constraint failed: spent_tokens.token_key");
        }
      }
      if (table === "job_creation_counts") {
        if (tables.job_creation_counts.some(
          (r) => r.pkg === row.pkg && r.day === row.day)) {
          throw new Error("UNIQUE constraint failed: job_creation_counts.pkg, job_creation_counts.day");
        }
      }
      if (table === "packages") {
        if (tables.packages.some((r) => r.pkg === row.pkg && r.version === row.version)) {
          throw new Error("UNIQUE constraint failed: packages.pkg, packages.version");
        }
      }
      if (table === "db_meta") {
        if (tables.db_meta.some((r) => r.key === row.key)) {
          throw new Error("UNIQUE constraint failed: db_meta.key");
        }
      }
      tables[table].push(row);
      return 1;
    }
    m = /^UPDATE\s+(\w+)\s+SET\s+(.+?)\s+WHERE\s+(.+)$/is.exec(sql);
    if (m) {
      const [, table, setStr, where] = m;
      const rawAssigns = setStr.split(",").map((s) => {
        const am = /^(\w+)\s*=\s*(.+)$/.exec(s.trim());
        if (!am) throw new Error("unsupported SET: " + s);
        return [am[1], am[2].trim()];
      });
      assertSchemaColumns(table, rawAssigns.map(([c]) => c), sql);
      // SET values are resolved per row: a token of the form
      // "col + n" reads the row's current value (the ceiling's
      // conditional increment); every other token resolves as
      // before. Bind arguments are consumed in SET order first,
      // identically for every row, then by the WHERE conditions.
      let changes = 0;
      for (const row of tables[table]) {
        const ptr = { i: 0 };
        const assigns = rawAssigns.map(([c, tok]) => {
          const im = /^(\w+)\s*\+\s*(\d+)$/.exec(tok);
          if (im) return [c, (row[im[1]] || 0) + Number(im[2])];
          return [c, resolveToken(tok, args, ptr)];
        });
        if (evalConds(row, where, args, ptr)) {
          for (const [c, v] of assigns) row[c] = v;
          changes++;
        }
      }
      return changes;
    }
    m = /^DELETE\s+FROM\s+(\w+)\s+WHERE\s+(.+)$/is.exec(sql);
    if (m) {
      const [, table, where] = m;
      const before = tables[table].length;
      tables[table] = tables[table].filter(
        (row) => !evalConds(row, where, args, { i: 0 }));
      return before - tables[table].length;
    }
    throw new Error("unsupported statement: " + sql);
  }

  function prepare(sql) {
    let bound = [];
    const stmt = {
      bind(...a) { bound = a; return stmt; },
      async first() {
        const r = execSelect(sql, bound);
        return r.length ? r[0] : null;
      },
      async all() {
        if (/^\s*(INSERT|UPDATE)/i.test(sql)) {
          execWrite(sql, bound);
          return { results: [] };
        }
        return { results: execSelect(sql, bound) };
      },
      async run() {
        const changes = execWrite(sql, bound);
        return { success: true, meta: { changes } };
      },
    };
    return stmt;
  }

  // D1 batch (2.14.1): the statements run in order as one
  // atomic unit — a failure anywhere restores every table to
  // its pre-batch state and rethrows, as D1 does.
  async function batch(stmts) {
    const snapshot = JSON.parse(JSON.stringify(tables));
    try {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    } catch (e) {
      for (const k of Object.keys(tables)) tables[k] = snapshot[k];
      throw e;
    }
  }

  return { prepare, batch, _tables: tables };
}

// ------------------------------------------------------- setup

const b64u = (u8) => Buffer.from(u8).toString("base64url");
const enc = (s) => new TextEncoder().encode(s);

function concatBytes(...parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

async function hkdf(ikm, salt, info, bytes) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8);
  return new Uint8Array(bits);
}

async function sha256Hex(text) {
  const d = await crypto.subtle.digest("SHA-256", enc(text));
  return Buffer.from(d).toString("hex");
}

async function hmacB64u(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc(text));
  return Buffer.from(sig).toString("base64url");
}

// The claimed_at a job's row currently holds (2.8.0: a grading
// result must name it). Reads the shim rows directly.
function claimAt(id) {
  const row = db._tables.jobs.find((j) => j.job_id === id) ||
    db2._tables.jobs.find((j) => j.job_id === id);
  return row ? row.claimed_at : undefined;
}

// VAPID keys (worker's identity) and a user-agent push subscription.
const vapidKeys = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const vapidPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", vapidKeys.publicKey));
const vapidJwk = await crypto.subtle.exportKey("jwk", vapidKeys.privateKey);

const uaKeys = await crypto.subtle.generateKey(
  { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeys.publicKey));
const uaAuth = crypto.getRandomValues(new Uint8Array(16));
const pushSub = {
  endpoint: "https://fcm.googleapis.com/send/ua1",
  keys: { p256dh: b64u(uaPubRaw), auth: b64u(uaAuth) },
};
const pushSubGone = {
  endpoint: "https://fcm.googleapis.com/send/gone",
  keys: { p256dh: b64u(uaPubRaw), auth: b64u(uaAuth) },
};

// Stubbed fetch: YouTube oEmbed and the push service. No network.
const pushRequests = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://www.youtube.com/oembed")) {
    const decoded = decodeURIComponent(u);
    if (decoded.includes("private0001")) return new Response("no", { status: 404 });
    return new Response(JSON.stringify({ title: "x", author_name: "y" }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  }
  if (u.startsWith("https://fcm.googleapis.com/")) {
    pushRequests.push({ url: u, opts });
    if (u.includes("gone")) return new Response("", { status: 410 });
    return new Response("", { status: 201 });
  }
  throw new Error("unexpected fetch in test: " + u);
};

const db = createDb();
const db2 = createDb();
const env = {
  DB: db,
  DB_2027SP: db2,
  SIGNING_SECRET: "test-signing-secret-0123456789abcdef",
  ADMIN_TOKEN: "test-admin-token-0123456789",
  GRADING_TOKEN: "test-grading-token-0123456789",
  VAPID_PUBLIC_KEY: b64u(vapidPubRaw),
  VAPID_PRIVATE_KEY: vapidJwk.d,
};

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name); }
}

async function call(path, { method = "POST", body, token, e = env } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = "Bearer " + token;
  const req = new Request("https://hw-grading.test" + path, {
    method,
    headers,
    body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
  });
  const res = await worker.fetch(req, e);
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed, headers: res.headers };
}

async function callH(path, { method = "POST", body, headers = {} } = {}) {
  const req = new Request("https://hw-grading.test" + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
  });
  const res = await worker.fetch(req, env);
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed, headers: res.headers };
}

const ADMIN = env.ADMIN_TOKEN;
const GRADING = env.GRADING_TOKEN;
const AUDIO_SHA = "a".repeat(64);
const AUDIO2_SHA = "b".repeat(64);
const AUDIO3_SHA = "c".repeat(64);
const AUDIO_FINAL_SHA = "1".repeat(64);
const AUDIO4_SHA = "d".repeat(64);
// The Worker verifies transcript_sha256 against the transcript at
// intake (review fix F3), so the fixture hash is the genuine SHA-256
// of the fixture transcript string.
const JOB_TRANSCRIPT = "This is my explanation of the thing, in full sentences.";
const TRANS_SHA = await sha256Hex(JOB_TRANSCRIPT);
const VERSIONS = { webapp: "hw-signing-webapp 2.0.0", model: "parakeet-tdt-0.6b-v2-int8", glossary: "bundle-1" };
const PKG_TEXT = [
  "pkg: test-package",
  "",
  "## Homework description",
  "Explain the thing, part 1 only.",
  "",
  "## Lecture transcript portions",
  "Lecture words about the thing.",
  "",
  "## Grading basis",
  "Holistic completeness and accuracy, 0-5 each.",
].join("\n");
const PKG_TEXT_V2 = PKG_TEXT + "\nRevised basis line for version 2.\n";

// ------------------------------------------------------- health / CORS
{
  const r = await call("/", { method: "GET" });
  check("health: hw-grading with d1 storage", r.status === 200 &&
    r.body.service === "hw-grading" && r.body.storage === "d1");
  check("health: no vapid key advertised (Web Push removed, 2.8.0)",
    r.status === 200 && !("vapid_public_key" in r.body));
}
{
  const req = new Request("https://hw-grading.test/jobs", { method: "OPTIONS" });
  const res = await worker.fetch(req, env);
  const text = await res.text();
  check("OPTIONS preflight returns 204 with CORS headers and no body",
    res.status === 204 && text === "" &&
    res.headers.get("access-control-allow-origin") === "*" &&
    (res.headers.get("access-control-allow-headers") || "").includes("authorization"));
}

// ------------------------------------------------------- packages
const pkgHash1 = await sha256Hex(PKG_TEXT);
const pkgHash2 = await sha256Hex(PKG_TEXT_V2);
let r = await call("/admin/packages", { body: { pkg_name: "test-package", text: PKG_TEXT } });
check("admin without token rejected", r.status === 401);
r = await call("/admin/packages", { body: { pkg_name: "test-package", text: PKG_TEXT }, token: "wrong" });
check("admin with wrong token rejected", r.status === 401);
r = await call("/admin/packages", { body: { pkg_name: "test-package", text: PKG_TEXT }, token: ADMIN });
check("package v1 created as draft", r.status === 200 &&
  r.body.pkg === "test-package v1" && r.body.version === 1 &&
  r.body.content_sha256 === pkgHash1 && r.body.status === "draft");
r = await call("/admin/packages", { body: { pkg_name: "test-package", text: PKG_TEXT }, token: ADMIN });
check("identical package text rejected", r.status === 409);
r = await call("/admin/packages", { body: { pkg_name: "test-package", text: PKG_TEXT_V2 }, token: ADMIN });
check("revised text creates v2", r.status === 200 && r.body.version === 2 &&
  r.body.content_sha256 === pkgHash2 && r.body.status === "draft");
r = await call("/admin/packages", { method: "GET", token: ADMIN });
check("package list has both versions, metadata only", r.status === 200 &&
  Array.isArray(r.body) && r.body.length === 2 &&
  r.body.every((p) => !("text" in p)) &&
  r.body[0].pkg === "test-package v1" && r.body[0].jobs.total === 0);
r = await call("/admin/packages/" + encodeURIComponent("test-package v1"), { method: "GET", token: ADMIN });
check("package show returns full text", r.status === 200 && r.body.text === PKG_TEXT);

// Text slicing (2.3.0): slices counted in code points reassemble
// the full text exactly; the unparameterised show above is
// unchanged.
{
  const full = Array.from(PKG_TEXT);
  let joined = "";
  let offset = 0;
  for (;;) {
    const s = await call(
      "/admin/packages/" + encodeURIComponent("test-package v1")
        + "?text_offset=" + offset + "&text_length=10",
      { method: "GET", token: ADMIN });
    check("slice at offset " + offset + " reports the total",
      s.status === 200 && s.body.text_total === full.length &&
        s.body.text_offset === offset);
    joined += s.body.text;
    offset += Array.from(s.body.text).length;
    if (offset >= full.length) break;
  }
  check("slices reassemble the package text exactly",
    joined === PKG_TEXT);
  let s = await call(
    "/admin/packages/" + encodeURIComponent("test-package v1")
      + "?text_offset=0&text_length=20001",
    { method: "GET", token: ADMIN });
  check("slice length above the cap rejected", s.status === 400);
  s = await call(
    "/admin/packages/" + encodeURIComponent("test-package v1")
      + "?text_offset=-1&text_length=10",
    { method: "GET", token: ADMIN });
  check("negative slice offset rejected", s.status === 400);
  s = await call(
    "/admin/packages/" + encodeURIComponent("test-package v1")
      + "?text_offset=0&text_length=10",
    { method: "GET" });
  check("slice without admin token rejected", s.status === 401);
}

// Dedicated token headers (the teacher skills' scripts send these
// instead of Authorization: Bearer) must work on both route families.
r = await callH("/admin/packages", { method: "GET", headers: { "x-admin-token": ADMIN } });
check("admin route accepts X-Admin-Token header", r.status === 200 && Array.isArray(r.body));
r = await callH("/admin/packages", { method: "GET", headers: { "x-admin-token": "wrong" } });
check("admin route rejects wrong X-Admin-Token", r.status === 401);
r = await callH("/grading/pending", { method: "GET", headers: { "x-grading-token": GRADING } });
check("grading route accepts X-Grading-Token header", r.status === 200 && Array.isArray(r.body));
r = await callH("/grading/pending", { method: "GET", headers: { "x-grading-token": "wrong" } });
check("grading route rejects wrong X-Grading-Token", r.status === 401);
r = await callH("/grading/pending", { method: "GET", headers: { "x-admin-token": ADMIN } });
check("admin token does not open grading routes via its header", r.status === 401);

// Status transitions and the trial gate (on v1)
const pkgPath = "/admin/packages/" + encodeURIComponent("test-package v1") + "/status";
r = await call(pkgPath, { body: { status: "open" }, token: ADMIN });
check("draft cannot jump to open", r.status === 409);
r = await call(pkgPath, { body: { status: "trialled" }, token: ADMIN });
check("trialled without trial rejected", r.status === 400);
r = await call(pkgPath, { body: { status: "trialled", trial: { completeness: 4, accuracy: 5 } }, token: ADMIN });
check("trial below 5/5 without override rejected", r.status === 400);
r = await call(pkgPath, { body: { status: "trialled", trial: { completeness: 5, accuracy: 5 } }, token: ADMIN });
check("trial 5/5 moves to trialled", r.status === 200 && r.body.status === "trialled" &&
  r.body.trial.completeness === 5 && r.body.trial.accuracy === 5);
r = await call(pkgPath, { body: { status: "open" }, token: ADMIN });
check("trialled moves to open", r.status === 200 && r.body.status === "open");

// Homework description route (2.12.0): student-facing, no token;
// the link's content hash binds the request. Only the Homework
// description section is returned — never the lecture portions
// or the grading basis.
r = await call("/package/homework", { body: { pkg: "test-package v1", pkg_content_sha256: pkgHash1 } });
check("homework: open package returns only its homework description",
  r.status === 200 && r.body.pkg === "test-package v1" &&
  r.body.homework === "Explain the thing, part 1 only." &&
  !("text" in r.body) &&
  !JSON.stringify(r.body).includes("Lecture words") &&
  !JSON.stringify(r.body).includes("Grading basis"));
r = await call("/package/homework", { body: { pkg: "test-package v1", pkg_content_sha256: pkgHash2 } });
check("homework: hash mismatch refused", r.status === 400);
r = await call("/package/homework", { body: { pkg: "no-such v1", pkg_content_sha256: pkgHash1 } });
check("homework: unknown package refused", r.status === 404);
r = await call("/package/homework", { body: { pkg: "test-package v1" } });
check("homework: missing hash refused", r.status === 400);

// Override path and closing (on v2)
const pkg2Path = "/admin/packages/" + encodeURIComponent("test-package v2") + "/status";
r = await call(pkg2Path, { body: { status: "trialled", trial: { completeness: 4, accuracy: 5 }, override_reason: "HW requires a derivation beyond the lecture" }, token: ADMIN });
check("trial below 5/5 with override accepted", r.status === 200 && r.body.status === "trialled");
r = await call("/admin/packages/" + encodeURIComponent("test-package v2"), { method: "GET", token: ADMIN });
check("override reason stored on package", r.body.override_reason === "HW requires a derivation beyond the lecture");
r = await call(pkg2Path, { body: { status: "open" }, token: ADMIN });
check("v2 opens", r.status === 200 && r.body.status === "open");
r = await call(pkg2Path, { body: { status: "retired" }, token: ADMIN });
check("open cannot jump to retired", r.status === 409);
r = await call(pkg2Path, { body: { status: "closed" }, token: ADMIN });
check("open moves to closed", r.status === 200 && r.body.status === "closed");

r = await call("/package/homework", { body: { pkg: "test-package v2", pkg_content_sha256: pkgHash2 } });
check("homework: closed package link resolves to the latest open version (2.13.0)",
  r.status === 200 && r.body.pkg === "test-package v1" &&
  r.body.homework === "Explain the thing, part 1 only." &&
  r.body.content_sha256 === pkgHash1);

// draft -> retired directly (throwaway package)
r = await call("/admin/packages", { body: { pkg_name: "throwaway", text: "draft text" }, token: ADMIN });
check("throwaway draft created", r.status === 200);
r = await call("/admin/packages/" + encodeURIComponent("throwaway v1") + "/status", { body: { status: "retired" }, token: ADMIN });
check("draft moves directly to retired", r.status === 200 && r.body.status === "retired");

// A package with no Homework description section fails closed.
r = await call("/admin/packages", { body: { pkg_name: "no-homework-section", text: "plain text, no sections" }, token: ADMIN });
check("no-section package created", r.status === 200);
const nhHash = r.body.content_sha256;
const nhPath = "/admin/packages/" + encodeURIComponent("no-homework-section v1") + "/status";
r = await call(nhPath, { body: { status: "trialled", trial: { completeness: 5, accuracy: 5 } }, token: ADMIN });
check("no-section package trialled", r.status === 200);
r = await call(nhPath, { body: { status: "open" }, token: ADMIN });
check("no-section package opened", r.status === 200);
r = await call("/package/homework", { body: { pkg: "no-homework-section v1", pkg_content_sha256: nhHash } });
check("homework: package with no homework section refused, nothing returned",
  r.status === 422 && !("homework" in r.body) && !("text" in r.body));

// ------------------------------------------------------- youtube check
const ytOk = await call("/youtube-check", { body: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
check("youtube-check ok for a public video", ytOk.status === 200 &&
  ytOk.body.video_id === "dQw4w9WgXcQ" && ytOk.body.status === "ok");
check("youtube-check returns no token (2.8.0)", !("token" in ytOk.body));
const ytShort = await call("/youtube-check", { body: { url: "https://youtu.be/dQw4w9WgXcQ?t=3" } });
check("youtu.be form parses", ytShort.status === 200 && ytShort.body.video_id === "dQw4w9WgXcQ");
const ytShorts = await call("/youtube-check", { body: { url: "https://www.youtube.com/shorts/dQw4w9WgXcQ" } });
check("shorts form parses", ytShorts.status === 200 && ytShorts.body.video_id === "dQw4w9WgXcQ");
const ytPriv = await call("/youtube-check", { body: { url: "https://www.youtube.com/watch?v=private0001" } });
check("youtube-check reports private_or_missing on oEmbed 404",
  ytPriv.status === 200 && ytPriv.body.status === "private_or_missing");
const ytBad = await call("/youtube-check", { body: { url: "https://example.com/watch?v=dQw4w9WgXcQ" } });
check("non-YouTube URL rejected", ytBad.status === 400);
const ytBadId = await call("/youtube-check", { body: { url: "https://www.youtube.com/watch?v=tooshort" } });
check("bad video id rejected", ytBadId.status === 400);
check("youtube-check returns the video title for recognition, stores nothing",
  ytOk.body.title === "x" && ytPriv.body.title === null &&
  !("title" in (db._tables.jobs[0] || {})));

// ------------------------------------------------------- duration stats (removed, 2.8.0)
{
  const r1 = await call("/stats/duration", {
    body: { pkg: "test-package v1", context: "send", audio_s: 600, video_s: 600.4 },
  });
  check("POST /stats/duration is gone (404)", r1.status === 404);
  const r2 = await call("/admin/duration-stats", { method: "GET", token: ADMIN });
  check("GET /admin/duration-stats is gone (404)", r2.status === 404);
}

// ------------------------------------------------------- job creation
const jobBase = {
  pkg: "test-package v1",
  pkg_content_sha256: pkgHash1,
  kind: "practice",
  transcript: JOB_TRANSCRIPT,
  audio_sha256: AUDIO_SHA,
  transcript_sha256: TRANS_SHA,
  versions: VERSIONS,
  retrieval_code: "correcthorsebattery7",
};
r = await call("/jobs", { body: jobBase });
check("practice job created queued with 7-day ungraded expiry", r.status === 200 &&
  typeof r.body.job_id === "string" &&
  Date.parse(r.body.expires_at) - Date.parse(r.body.created_at) === 7 * 24 * 3600 * 1000);
const practiceJob = r.body.job_id;

r = await call("/jobs", { body: { ...jobBase, retrieval_code: "short99" } });
check("retrieval code under 8 characters rejected at creation", r.status === 400);

r = await call("/jobs", { body: { ...jobBase, retrieval_code: "bad code" } });
check("retrieval code with spaces rejected", r.status === 400);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "" } });
check("empty retrieval code rejected", r.status === 400);
r = await call("/jobs", { body: { ...jobBase, audio_sha256: AUDIO2_SHA } });
check("duplicate retrieval code for the package rejected", r.status === 409);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "redfox99", pkg_content_sha256: "f".repeat(64) } });
check("package content hash mismatch rejected", r.status === 400);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "redfox99", pkg: "nope v1" } });
check("unknown package rejected", r.status === 404);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "redfox99", pkg: "test-package v2", pkg_content_sha256: pkgHash2 } });
check("job via a closed package link resolves to the latest open version (2.13.0): duplicate of the v1 job",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === practiceJob &&
  r.body.pkg === "test-package v1");
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "redfox99", transcript: "" } });
check("empty transcript rejected", r.status === 400);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "redfox99", audio_sha256: "xyz" } });
check("non-hex audio hash rejected", r.status === 400);

// Kind elimination at creation (2.8.0): kind and youtube_* fields
// are not read. A job sent with kind "final" and no YouTube fields
// is created as a practice job; bogus youtube fields are ignored.
const finalBase = {
  ...jobBase, kind: "final", retrieval_code: "finalone9",
  audio_sha256: AUDIO_FINAL_SHA,
  youtube_token: "bogus-token", youtube_video_id: "not-a-video",
  youtube_checked_at: "not-a-date",
};
r = await call("/jobs", { body: finalBase });
check("job with kind final and bogus youtube fields created as practice (fields ignored)",
  r.status === 200 && !r.body.duplicate);
const finalJob = r.body.job_id;
{
  const row = db._tables.jobs.find((j) => j.job_id === finalJob);
  check("created row is kind practice with no video hash stored",
    row.kind === "practice" && row.youtube_video_sha256 === null);
}
r = await call("/jobs", { body: { ...finalBase, retrieval_code: "finaltwo9" } });
check("second job for one audio fingerprint returns the existing job as a status-only duplicate",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === finalJob &&
  r.body.status === "queued" && r.body.queue_ahead === 1 &&
  !("alias_created" in r.body) && !("result" in r.body));
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "finaltwo9" } });
check("duplicate submission code does not retrieve the job (no alias, 2.8.0)",
  r.status === 403);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "practicetwo9" } });
check("second practice job for the same fingerprint returns the existing practice job as a duplicate",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === practiceJob &&
  r.body.status === "queued" && r.body.queue_ahead === 0 && !("alias_created" in r.body));
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "practicethree9", audio_sha256: AUDIO4_SHA } });
check("practice job for a different fingerprint created",
  r.status === 200 && !r.body.duplicate && typeof r.body.job_id === "string");
const thirdPracticeJob = r.body.job_id;

// ------------------------------------------------------- code hashing / status auth
{
  const row = db._tables.jobs.find((j) => j.job_id === practiceJob);
  const expectedLookup = await sha256Hex("test-package v1\ncorrecthorsebattery7");
  check("retrieval code stored only as its code_lookup hash (no salt/hash, 2.8.0)",
    row.code_lookup === expectedLookup &&
    // C2: the dropped code_salt / code_hash columns are no longer
    // written at all, so the row carries neither key.
    !("code_salt" in row) && !("code_hash" in row) &&
    !JSON.stringify(row).includes("correcthorsebattery7"));
}
const wrongCode = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "wrongcode9" } });
const unknownCode = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "nosuchcode9" } });
check("wrong code returns 403", wrongCode.status === 403);
check("unknown code returns the identical 403 body",
  unknownCode.status === 403 && JSON.stringify(unknownCode.body) === JSON.stringify(wrongCode.body));
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "correcthorsebattery7" } });
check("status with correct code reports queued", r.status === 200 && r.body.status === "queued");
check("queued status carries a jobs-ahead count", Number.isInteger(r.body.queue_ahead) && r.body.queue_ahead >= 0);
// Queue order is global FIFO by created_at (the /grading/pending
// order): at this point the queued jobs are, in order, the practice
// job, the final job, and the second practice job, and none is claimed.
check("first queued job has 0 jobs ahead", r.body.queue_ahead === 0);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "finalone9" } });
check("second queued job has 1 job ahead", r.status === 200 && r.body.queue_ahead === 1);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "practicethree9" } });
check("third queued job has 2 jobs ahead", r.status === 200 && r.body.queue_ahead === 2);

// A job created before 2.4.1 with a short code remains retrievable:
// lookup does not re-validate length. Simulate the old row by
// pointing its lookup hash at a 6-character code.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "legacycode9", audio_sha256: "6".repeat(64) } });
const legacyJob = r.body.job_id;
{
  const row = db._tables.jobs.find((j) => j.job_id === legacyJob);
  row.code_lookup = await sha256Hex("test-package v1\ntiny9x");
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "tiny9x" } });
check("pre-2.4.1 short code still retrieves its job", r.status === 200 && r.body.status === "queued");

// ------------------------------------------------------- grading flow
r = await call("/grading/pending", { method: "GET" });
check("pending without grading token rejected", r.status === 401);
r = await call("/grading/pending", { method: "GET", token: GRADING });
check("pending lists queued jobs with transcript sizes", r.status === 200 &&
  Array.isArray(r.body) &&
  r.body.some((j) => j.job_id === practiceJob && j.transcript_chars === jobBase.transcript.length) &&
  r.body.some((j) => j.job_id === finalJob) &&
  r.body.every((j) => !("kind" in j)));

r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: finalJob, claimed_at: "2026-01-01T00:00:00.000Z", completeness: 5, accuracy: 5, critique: "Fine." },
});
check("result without a live claim rejected", r.status === 409);

r = await call("/grading/claim", { token: GRADING, body: { job_id: practiceJob } });
check("claim returns transcript and full package", r.status === 200 &&
  r.body.transcript === jobBase.transcript &&
  r.body.package.text === PKG_TEXT &&
  r.body.package.content_sha256 === pkgHash1 &&
  r.body.versions.model === VERSIONS.model);
r = await call("/grading/claim", { token: GRADING, body: { job_id: practiceJob } });
check("second claim while the lease is live rejected", r.status === 409);
r = await call("/grading/pending", { method: "GET", token: GRADING });
check("claimed job leaves the pending list", r.status === 200 &&
  !r.body.some((j) => j.job_id === practiceJob));

r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: practiceJob, claimed_at: claimAt(practiceJob), completeness: 6, accuracy: 5, critique: "Too high." },
});
check("score above 5 rejected", r.status === 400);
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: practiceJob, claimed_at: claimAt(practiceJob), completeness: 4, accuracy: 5, critique: "" },
});
check("empty critique rejected", r.status === 400);

// ------------------------------------------------------- no push (2.8.0) + signed result
// A push_subscription field at creation is ignored (even a malformed
// one), and grading a job sends no push.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "pushone9", audio_sha256: AUDIO2_SHA, push_subscription: pushSub } });
check("job with a push subscription field created (field ignored)", r.status === 200);
const pushJob = r.body.job_id;
{
  const row = db._tables.jobs.find((j) => j.job_id === pushJob);
  check("no push subscription is stored", row.push_json === null);
}
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "pushbad99", audio_sha256: "ab".repeat(32), push_subscription: { endpoint: "https://evil.example/x" } } });
check("job with a malformed push subscription still created (not validated, 2.8.0)",
  r.status === 200 && !r.body.duplicate);
await call("/grading/claim", { token: GRADING, body: { job_id: pushJob } });
const pushesBefore = pushRequests.length;
r = await call("/grading/result", {
  token: GRADING,
  body: {
    job_id: pushJob, claimed_at: claimAt(pushJob), completeness: 4, accuracy: 5,
    critique: "Covered most of it. The derivation step was missing.",
    injection_flags: [{ pattern: "instruction-like text", at_s: 42 }],
  },
});
check("result accepted and returns a receipt", r.status === 200 && r.body.ok === true &&
  /^[A-Za-z0-9_-]{43}$/.test(r.body.receipt));
const pushReceipt = r.body.receipt;
check("no push was sent at result time (2.8.0)", pushRequests.length === pushesBefore);

// Result bundle through /jobs/status, then /verify-grade round trip
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "pushone9" } });
check("status ready returns the result bundle without injection flags",
  r.status === 200 && r.body.status === "ready" && r.body.result &&
  r.body.result.receipt === pushReceipt &&
  r.body.result.completeness === 4 && r.body.result.accuracy === 5 &&
  r.body.result.youtube_video_sha256 === "none" &&
  !("injection_flags" in r.body.result));
const bundle = r.body.result;
r = await call("/verify-grade", { body: bundle });
check("verify-grade accepts the signed bundle", r.status === 200 && r.body.valid === true);
for (const [name, mod] of [
  ["completeness", { completeness: 5 }],
  ["accuracy", { accuracy: 4 }],
  ["critique hash", { critique_sha256: "e".repeat(64) }],
  ["audio fingerprint", { audio_sha256: "f".repeat(64) }],
  ["transcript fingerprint", { transcript_sha256: "d".repeat(64) }],
  ["package content hash", { pkg_content_sha256: "0".repeat(64) }],
  ["time", { t: "2020-01-01T00:00:00.000Z" }],
]) {
  const rr = await call("/verify-grade", { body: { ...bundle, ...mod } });
  check("verify-grade rejects tampered " + name, rr.status === 200 && rr.body.valid === false);
}
{
  const row = db._tables.jobs.find((j) => j.job_id === pushJob);
  check("injection flags are stored on the job record for the audit",
    JSON.stringify(JSON.parse(row.result_json).injection_flags) ===
    JSON.stringify([{ pattern: "instruction-like text", at_s: 42 }]));
}

// Retrieved route removed (2.8.0): its only effect was stamping
// the write-only retrieved_at column.
r = await call("/jobs/retrieved", { body: { pkg: "test-package v1", retrieval_code: "pushone9" } });
check("POST /jobs/retrieved is gone (404)", r.status === 404);

// A second graded job also sends no push (2.8.0).
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "pushgone9", audio_sha256: AUDIO3_SHA, push_subscription: pushSubGone } });
const goneJob = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: goneJob } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: goneJob, claimed_at: claimAt(goneJob), completeness: 3, accuracy: 3, critique: "Partial." },
});
check("result for a job created with a push field succeeds, still no push sent",
  r.status === 200 && r.body.ok === true && pushRequests.length === pushesBefore);

// ------------------------------------------------------- claim lease expiry
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "leaseone9", audio_sha256: "9".repeat(64) } });
const leaseJob = r.body.job_id;
r = await call("/grading/claim", { token: GRADING, body: { job_id: leaseJob } });
check("lease job claimed", r.status === 200);
{
  const row = db._tables.jobs.find((j) => j.job_id === leaseJob);
  row.claim_expires = new Date(Date.now() - 1000).toISOString();
}
r = await call("/grading/pending", { method: "GET", token: GRADING });
check("job with an expired claim returns to pending", r.status === 200 &&
  r.body.some((j) => j.job_id === leaseJob));
r = await call("/grading/claim", { token: GRADING, body: { job_id: leaseJob } });
check("job with an expired claim can be claimed again", r.status === 200);

// ------------------------------------------------ job expiry (2.4.1)
// An ungraded job survives past 48 h: simulate a pre-2.4.1 queued job
// created 49 h ago whose stored expires_at (creation + 48 h) is past.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "weekend99", audio_sha256: "8".repeat(64) } });
const weekendJob = r.body.job_id;
{
  const row = db._tables.jobs.find((j) => j.job_id === weekendJob);
  const created = Date.now() - 49 * 3600 * 1000;
  row.created_at = new Date(created).toISOString();
  row.expires_at = new Date(created + 48 * 3600 * 1000).toISOString();
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "weekend99" } });
check("queued job aged 49 h is not expired", r.status === 200 && r.body.status === "queued");
{
  const row = db._tables.jobs.find((j) => j.job_id === weekendJob);
  check("queued status reports the 7-day ungraded expiry", r.status === 200 &&
    Date.parse(r.body.expires_at) - Date.parse(row.created_at) === 7 * 24 * 3600 * 1000);
}
r = await call("/grading/pending", { method: "GET", token: GRADING });
check("queued job aged 49 h is still pending", r.status === 200 &&
  r.body.some((j) => j.job_id === weekendJob));
{
  const row = db._tables.jobs.find((j) => j.job_id === weekendJob);
  check("queued job aged 49 h keeps its transcript", row.transcript === jobBase.transcript);
}
// Grading it starts the 180-day graded lifetime.
r = await call("/grading/claim", { token: GRADING, body: { job_id: weekendJob } });
check("queued job aged 49 h can be claimed", r.status === 200);
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: weekendJob, claimed_at: claimAt(weekendJob), completeness: 5, accuracy: 4, critique: "Graded after the weekend." },
});
check("result for the aged job succeeds", r.status === 200 && r.body.ok === true);
{
  const row = db._tables.jobs.find((j) => j.job_id === weekendJob);
  check("grading resets expiry to graded_at + 180 days",
    Date.parse(row.expires_at) - Date.parse(row.graded_at) === 180 * 24 * 3600 * 1000);
  check("grading keeps the transcript text and its hash (2.7.0)",
    row.transcript === JOB_TRANSCRIPT && row.transcript_sha256 === TRANS_SHA);
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "weekend99" } });
check("ready status reports the graded expiry", r.status === 200 && r.body.status === "ready" &&
  Date.parse(r.body.expires_at) - Date.now() <= 180 * 24 * 3600 * 1000);
// An ungraded job past the 7-day cap does expire.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "staleone99", audio_sha256: "7".repeat(64) } });
const staleJob = r.body.job_id;
{
  const row = db._tables.jobs.find((j) => j.job_id === staleJob);
  const created = Date.now() - 8 * 24 * 3600 * 1000;
  row.created_at = new Date(created).toISOString();
  row.expires_at = new Date(created + 7 * 24 * 3600 * 1000).toISOString();
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "staleone99" } });
check("ungraded job aged 8 days reports status expired", r.status === 200 && r.body.status === "expired");
{
  const row = db._tables.jobs.find((j) => j.job_id === staleJob);
  check("expiry deletes the transcript and result",
    row.status === "expired" && row.transcript === null && row.result_json === null);
}
r = await call("/grading/pending", { method: "GET", token: GRADING });
check("expired job is not pending", r.status === 200 &&
  !r.body.some((j) => j.job_id === staleJob));
// A job graded before 2.6.0 (stored expires_at = graded_at + 48 h,
// here in the past) is governed by graded_at + 180 days, not the
// stored value: graded 10 h ago, it is still live.
{
  const row = db._tables.jobs.find((j) => j.job_id === weekendJob);
  row.graded_at = new Date(Date.now() - 10 * 3600 * 1000).toISOString();
  row.expires_at = new Date(Date.now() - 1000).toISOString();
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "weekend99" } });
check("pre-2.6.0 graded job is governed by graded_at, not the stored expiry",
  r.status === 200 && r.body.status === "ready" &&
  Date.parse(r.body.expires_at) - Date.now() > 179 * 24 * 3600 * 1000);
// A graded job expires 180 days after grading.
{
  const row = db._tables.jobs.find((j) => j.job_id === weekendJob);
  row.graded_at = new Date(Date.now() - 181 * 24 * 3600 * 1000).toISOString();
  row.expires_at = new Date(Date.now() - 1000).toISOString();
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "weekend99" } });
check("graded job past its graded expiry reports expired", r.status === 200 && r.body.status === "expired");
{
  const row = db._tables.jobs.find((j) => j.job_id === weekendJob);
  check("graded expiry deletes the result",
    row.status === "expired" && row.result_json === null);
}

// Final-job uniqueness versus an expired final: an expired final no
// longer blocks a fresh final for the same fingerprint.
{
  const row = db._tables.jobs.find((j) => j.job_id === finalJob);
  // Past every governing expiry: the stored graded expiry, and the
  // 7-day ungraded cap measured from an 8-day-old creation.
  row.created_at = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString();
  row.expires_at = new Date(Date.now() - 1000).toISOString();
  await call("/grading/pending", { method: "GET", token: GRADING }); // 2.8.1: pending no longer sweeps; the creation call below does
  const rr = await call("/jobs", { body: { ...finalBase, retrieval_code: "finalthree9" } });
  check("expired final frees the fingerprint for a new final", rr.status === 200);
}

// ------------------------------------------------------- review fixes F1–F3
// F1: the claim is the guarded UPDATE, not the preceding status
// check — two pollers racing one job cannot both win.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "raceclaim9", audio_sha256: "7".repeat(64) } });
check("F1 setup: race target job created", r.status === 200);
const raceJob = r.body.job_id;
{
  const [c1, c2] = await Promise.all([
    call("/grading/claim", { token: GRADING, body: { job_id: raceJob } }),
    call("/grading/claim", { token: GRADING, body: { job_id: raceJob } }),
  ]);
  const statuses = [c1.status, c2.status].sort((a, b) => a - b);
  check("F1: concurrent claims — exactly one wins, the loser gets 409",
    statuses[0] === 200 && statuses[1] === 409);
  const winner = c1.status === 200 ? c1 : c2;
  check("F1: the winning claim received the transcript",
    winner.body.transcript === JOB_TRANSCRIPT);
}

// F3: a transcript hash that does not match the transcript is
// rejected at intake, not signed later.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "hashliar9", transcript_sha256: "e".repeat(64) } });
check("F3: job whose transcript hash does not match its transcript rejected",
  r.status === 400 && /transcript/i.test((r.body && r.body.error) || ""));

// F2: one live job per audio fingerprint, enforced by the
// jobs_one_per_recording partial unique index — two concurrent jobs
// under different retrieval names cannot both land, and the loser
// is told it is a duplicate of the winner (2.6.0: the duplicate
// response, not a 409).
{
  const raceFinal = { ...finalBase, retrieval_code: "racefinala9", audio_sha256: "5".repeat(64) };
  const [f1, f2] = await Promise.all([
    call("/jobs", { body: raceFinal }),
    call("/jobs", { body: { ...raceFinal, retrieval_code: "racefinalb9" } }),
  ]);
  const winner = f1.body && f1.body.duplicate ? f2 : f1;
  const loser = f1.body && f1.body.duplicate ? f1 : f2;
  check("F2: concurrent creates for one fingerprint — exactly one is created, the loser gets the status-only duplicate",
    f1.status === 200 && f2.status === 200 &&
    winner.body && !winner.body.duplicate && typeof winner.body.job_id === "string" &&
    loser.body && loser.body.duplicate === true &&
    loser.body.job_id === winner.body.job_id && !("alias_created" in loser.body));
  const rows = db._tables.jobs.filter(
    (j) => j.audio_sha256 === "5".repeat(64));
  check("F2: exactly one row is stored for the fingerprint", rows.length === 1);
}

// ------------------------------------------------------- fail closed
{
  const noSecret = { ...env };
  delete noSecret.SIGNING_SECRET;
  const r1 = await call("/verify-grade", { body: bundle, e: noSecret });
  const r2 = await call("/youtube-check", { body: { url: "https://youtu.be/dQw4w9WgXcQ" }, e: noSecret });
  const r3 = await call("/jobs", { body: jobBase, e: noSecret });
  check("no signing secret: verify-grade fails closed", r1.status === 500);
  check("no signing secret: youtube-check still works (no token is signed, 2.8.0)", r2.status === 200 && !("token" in r2.body));
  check("no signing secret: job creation fails closed", r3.status === 500);
  const noAdmin = { ...env };
  delete noAdmin.ADMIN_TOKEN;
  const r4 = await call("/admin/packages", { method: "GET", e: noAdmin });
  check("no admin token configured: admin route fails closed", r4.status === 500);
  const noGrading = { ...env };
  delete noGrading.GRADING_TOKEN;
  const r5 = await call("/grading/pending", { method: "GET", e: noGrading });
  check("no grading token configured: grading route fails closed", r5.status === 500);
}

// ------------------------------------------------------- finalize (turn a graded job into the submission)
// 2.7.4: finalize binds no video. It marks the job final and
// holds the graded bundle in the no-video form
// (youtube_video_sha256 "none"). youtube_* fields an older page
// still sends are accepted and ignored: the token is not
// verified. (2.9.0: the one-final-per-recording enforcement this
// section originally also covered is eliminated — see (c) below
// and the 2.9.0 section.)
{
  const finBody = {
    pkg: "test-package v1", retrieval_code: "pushone9",
    youtube_video_id: "dQw4w9WgXcQ",
    youtube_token: ytOk.body.token,
    youtube_checked_at: ytOk.body.checked_at,
  };
  r = await call("/jobs/finalize", { body: { ...finBody, retrieval_code: "wrongcode9" } });
  check("finalize with wrong code returns 403", r.status === 403);
  const before = db._tables.jobs.find((j) => j.job_id === pushJob);
  const oldReceipt = before.receipt;
  // (a) Finalize carrying youtube fields succeeds and binds
  // nothing; the token is ignored, so even a bogus one passes.
  r = await call("/jobs/finalize", { body: { ...finBody, youtube_token: "bogus" } });
  check("(a) finalize with youtube fields succeeds; the token is ignored, not verified",
    r.status === 200 && r.body.ok === true);
  const after = db._tables.jobs.find((j) => j.job_id === pushJob);
  const bundle2 = JSON.parse(after.result_json);
  check("(a) finalize marks the job final and binds nothing (no-video form everywhere)",
    after.kind === "final" && after.youtube_video_sha256 === null &&
    // C2: finalize no longer writes the dropped youtube_status
    // column (the shim row, created by the C2 INSERT, has none).
    !("youtube_status" in after) &&
    bundle2.youtube_video_sha256 === "none" && after.receipt === oldReceipt &&
    bundle2.receipt === after.receipt && bundle2.t === JSON.parse(before.result_json).t);
  check("(a) finalize writes no binding history (the shim has no job_bindings table, 2.8.0)",
    !("job_bindings" in db._tables));
  const { injection_flags, ...verifyBody } = bundle2;
  r = await call("/verify-grade", { body: verifyBody });
  check("(a) the no-video bundle verifies after finalize", r.status === 200 && r.body.valid === true);
  // Already-final re-finalize (same job, same recording) is
  // idempotent: the new page calls finalize on every Generate ZIP
  // confirm, including for a job an earlier ZIP generation already
  // marked final, and that succeeds with the same receipt.
  r = await call("/jobs/finalize", { body: finBody });
  check("re-finalize of an already-final job succeeds idempotently (200, same receipt)",
    r.status === 200 && r.body.ok === true && r.body.receipt === oldReceipt);
  r = await call("/jobs/finalize", { body: { pkg: "test-package v1", retrieval_code: "pushone9" } });
  check("(b) finalize without youtube fields works identically (already-final job)",
    r.status === 200 && r.body.ok === true && r.body.receipt === oldReceipt);
  // (b) The same on a fresh graded job: no youtube fields at all.
  r = await call("/jobs", { body: { ...jobBase, retrieval_code: "finnofields9", audio_sha256: "d8".repeat(32) } });
  check("(b) setup: fresh practice job created", r.status === 200 && !r.body.duplicate);
  const noFieldsJob = r.body.job_id;
  await call("/grading/claim", { token: GRADING, body: { job_id: noFieldsJob } });
  r = await call("/grading/result", {
    token: GRADING,
    body: { job_id: noFieldsJob, claimed_at: claimAt(noFieldsJob), completeness: 4, accuracy: 4, critique: "No-fields finalize grade." },
  });
  check("(b) setup: fresh job graded", r.status === 200 && r.body.ok === true);
  const noFieldsReceipt = r.body.receipt;
  r = await call("/jobs/finalize", { body: { pkg: "test-package v1", retrieval_code: "finnofields9" } });
  check("(b) finalize without youtube fields succeeds on a graded job",
    r.status === 200 && r.body.ok === true && r.body.receipt === noFieldsReceipt);
  {
    const row = db._tables.jobs.find((j) => j.job_id === noFieldsJob);
    const bundle = JSON.parse(row.result_json);
    check("(b) the field-less finalize produces the same no-video form",
      row.kind === "final" && row.youtube_video_sha256 === null &&
      bundle.youtube_video_sha256 === "none");
    const { injection_flags: _dropNF, ...verifyNF } = bundle;
    r = await call("/verify-grade", { body: verifyNF });
    check("(b) the field-less finalize bundle verifies", r.status === 200 && r.body.valid === true);
  }
  // A job for a fingerprint with a live job is a status-only
  // duplicate of it, not a new job: the live job for
  // AUDIO_FINAL_SHA is the one created after the first one expired
  // (finalthree9).
  const liveFinal = db._tables.jobs.find(
    (j) => j.audio_sha256 === AUDIO_FINAL_SHA && j.status !== "expired");
  r = await call("/jobs", { body: { ...finalBase, retrieval_code: "finconflict9" } });
  check("job for a fingerprint with a live job returns it as a status-only duplicate",
    r.status === 200 && r.body.duplicate === true && r.body.job_id === liveFinal.job_id &&
    !("result" in r.body));
  r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "finconflict9" } });
  check("duplicate submission code does not retrieve the job (no alias, 2.8.0)",
    r.status === 403);
  // (c) 2.9.0: the one-final guard is eliminated — a different
  // final job for the same recording no longer blocks a finalize.
  // Set up the second final by direct row edit.
  r = await call("/jobs", { body: { ...jobBase, retrieval_code: "finpractice9", audio_sha256: "e5".repeat(32) } });
  check("practice job for the finalize-conflict recording created",
    r.status === 200 && !r.body.duplicate);
  r = await call("/jobs", { body: { ...finalBase, retrieval_code: "finother999", audio_sha256: "f6".repeat(32) } });
  check("second final job for the finalize-conflict setup created",
    r.status === 200 && !r.body.duplicate);
  const finOtherJob = r.body.job_id;
  {
    const row = db._tables.jobs.find((j) => j.job_id === finOtherJob);
    row.audio_sha256 = "e5".repeat(32);
    row.kind = "final";
  }
  r = await call("/jobs/finalize", { body: { ...finBody, retrieval_code: "finpractice9" } });
  check("(c) finalize succeeds although a different final job exists for the recording (one-final rule eliminated, 2.9.0)",
    r.status === 200 && r.body.ok === true);
  {
    const row = db._tables.jobs.find((j) => j.audio_sha256 === "e5".repeat(32) && j.kind === "final");
    check("(c) both jobs for the recording now stand final", !!row);
  }
}

// ------------------------------------------------------- binding eliminated (2.7.4)
// The 2.7.3 binding routes are removed entirely and /jobs/status
// carries no binding field. pushJob above is a graded (ready),
// final job, so its status response is the ready form.
{
  r = await call("/jobs/binding", { body: { job_id: pushJob } });
  check("(d) POST /jobs/binding returns 404 (route removed)", r.status === 404);
  r = await call("/admin/jobs/release-binding", { body: { job_id: pushJob }, token: ADMIN });
  check("(d) POST /admin/jobs/release-binding returns 404 (route removed)", r.status === 404);
  r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "pushone9" } });
  check("(e) ready status response has no binding key",
    r.status === 200 && r.body.status === "ready" && !("binding" in r.body));
}

// ------------------------------------------------------- version resolution (2.13.0)
// A job is created under the newest OPEN version of the package
// name its link verifies against (2.13.0, reversing the 2.8.0
// rule). The link's own version and hash must still match each
// other; a link whose version is closed creates under the
// latest open version instead of failing, when one is open.
const RP_TEXT_1 = PKG_TEXT + "\nReplacement package, version 1.\n";
const RP_TEXT_2 = PKG_TEXT + "\nReplacement package, version 2.\n";
const RP_TEXT_3 = PKG_TEXT + "\nReplacement package, version 3.\n";
const rpHash1 = await sha256Hex(RP_TEXT_1);
const rpHash2 = await sha256Hex(RP_TEXT_2);
async function rpStatus(id, body) {
  return call("/admin/packages/" + encodeURIComponent(id) + "/status",
    { body, token: ADMIN });
}
r = await call("/admin/packages", { body: { pkg_name: "replace-package", text: RP_TEXT_1 }, token: ADMIN });
check("replacement package v1 created", r.status === 200 && r.body.version === 1);
await rpStatus("replace-package v1", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
r = await rpStatus("replace-package v1", { status: "open" });
check("replacement package v1 opens", r.status === 200 && r.body.status === "open");
const rpBase = { ...jobBase, pkg: "replace-package v1", pkg_content_sha256: rpHash1 };
r = await call("/jobs", { body: { ...rpBase, retrieval_code: "rpfirst001", audio_sha256: "2a".repeat(32) } });
check("no newer open version: job stays on the requested version",
  r.status === 200 && r.body.pkg === "replace-package v1");
r = await call("/admin/packages", { body: { pkg_name: "replace-package", text: RP_TEXT_2 }, token: ADMIN });
check("replacement package v2 created as draft", r.status === 200 && r.body.version === 2);
r = await call("/jobs", { body: { ...rpBase, retrieval_code: "rpsecond02", audio_sha256: "2b".repeat(32) } });
check("newer version still draft: job stays on the requested version",
  r.status === 200 && r.body.pkg === "replace-package v1");
await rpStatus("replace-package v2", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
r = await rpStatus("replace-package v2", { status: "open" });
check("replacement package v2 opens", r.status === 200 && r.body.status === "open");
r = await call("/jobs", { body: { ...rpBase, retrieval_code: "rpthird003", audio_sha256: "2c".repeat(32) } });
check("newer open version exists: job is created under the latest open version (2.13.0)",
  r.status === 200 && r.body.pkg === "replace-package v2");
const rpJob = r.body.job_id;
check("job row stored under the latest open version",
  db._tables.jobs.find((j) => j.job_id === rpJob).pkg === "replace-package v2");
r = await call("/grading/pending", { method: "GET", token: GRADING });
check("pending list names the latest open version",
  r.body.some((j) => j.job_id === rpJob && j.pkg === "replace-package v2"));
r = await call("/grading/claim", { token: GRADING, body: { job_id: rpJob } });
check("claim returns the latest open version's text and hash",
  r.status === 200 && r.body.package.pkg === "replace-package v2" &&
  r.body.package.text === RP_TEXT_2 && r.body.package.content_sha256 === rpHash2);
r = await call("/jobs/status", { body: { pkg: "replace-package v1", retrieval_code: "rpthird003" } });
check("status lookup under the old link finds the job created under the latest version (2.13.0)",
  r.status === 200 && r.body.status === "claimed");
r = await call("/jobs/status", { body: { pkg: "replace-package v2", retrieval_code: "rpthird003" } });
check("status lookup under the latest label also finds the job (2.13.0)",
  r.status === 200 && r.body.status === "claimed");
r = await call("/jobs", { body: { ...rpBase, retrieval_code: "rpthird003", audio_sha256: "2d".repeat(32) } });
check("same code under the link again rejected", r.status === 409);
r = await call("/jobs", { body: { ...rpBase, retrieval_code: "rpfourth04", pkg_content_sha256: "f".repeat(64) } });
check("wrong hash for the requested version rejected", r.status === 400);
r = await rpStatus("replace-package v1", { status: "closed" });
check("replacement package v1 closes", r.status === 200 && r.body.status === "closed");
r = await call("/jobs", { body: { ...rpBase, retrieval_code: "rpfifth005", audio_sha256: "2e".repeat(32) } });
check("requested version closed, newer open: job is created under the latest open version (2.13.0)",
  r.status === 200 && !r.body.duplicate && r.body.pkg === "replace-package v2");
r = await call("/admin/packages", { body: { pkg_name: "replace-package", text: RP_TEXT_3 }, token: ADMIN });
check("replacement package v3 created as draft", r.status === 200 && r.body.version === 3);
r = await call("/jobs", { body: { ...rpBase, pkg: "replace-package v2", pkg_content_sha256: rpHash2, retrieval_code: "rpseventh7", audio_sha256: "3a".repeat(32) } });
check("job sent under the open v2 link stays on v2",
  r.status === 200 && r.body.pkg === "replace-package v2");

// ------------------------------------------------------- latest-open resolution (2.13.0)
// A dedicated package whose versions carry DISTINCT homework
// descriptions, so the answering version is visible in the
// returned text as well as in the label and hash.
function lpText(hw, marker) {
  return [
    "pkg: latest-package",
    "",
    "## Homework description",
    hw,
    "",
    "## Lecture transcript portions",
    "Lecture words " + marker + ".",
    "",
    "## Grading basis",
    "Holistic completeness and accuracy, 0-5 each.",
  ].join("\n");
}
const LP_TEXT_1 = lpText("Latest question, version 1.", "one");
const LP_TEXT_2 = lpText("Latest question, version 2.", "two");
const LP_TEXT_3 = lpText("Latest question, version 3.", "three");
const lpHash1 = await sha256Hex(LP_TEXT_1);
const lpHash2 = await sha256Hex(LP_TEXT_2);
const lpHash3 = await sha256Hex(LP_TEXT_3);
async function lpOpen(name, version, text) {
  const c = await call("/admin/packages", { body: { pkg_name: name, text }, token: ADMIN });
  await rpStatus(name + " v" + version, { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
  return rpStatus(name + " v" + version, { status: "open" });
}
r = await call("/admin/packages", { body: { pkg_name: "latest-package", text: LP_TEXT_1 }, token: ADMIN });
check("latest: v1 created", r.status === 200 && r.body.version === 1);
await rpStatus("latest-package v1", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
r = await rpStatus("latest-package v1", { status: "open" });
check("latest: v1 opens", r.status === 200 && r.body.status === "open");
r = await call("/package/homework", { body: { pkg: "latest-package v1", pkg_content_sha256: lpHash1 } });
check("latest: homework via the only open version returns its homework, label and hash",
  r.status === 200 && r.body.pkg === "latest-package v1" &&
  r.body.homework === "Latest question, version 1." && r.body.content_sha256 === lpHash1);
r = await lpOpen("latest-package", 2, LP_TEXT_2);
check("latest: v2 opens (v1 still open)", r.status === 200 && r.body.status === "open");
r = await call("/package/homework", { body: { pkg: "latest-package v1", pkg_content_sha256: lpHash1 } });
check("latest: homework via an open-but-superseded v1 link returns the latest open homework, label and hash",
  r.status === 200 && r.body.pkg === "latest-package v2" &&
  r.body.homework === "Latest question, version 2." && r.body.content_sha256 === lpHash2);
r = await call("/package/homework", { body: { pkg: "latest-package v2", pkg_content_sha256: lpHash2 } });
check("latest: homework via the v2 link returns the same latest homework",
  r.status === 200 && r.body.pkg === "latest-package v2" &&
  r.body.homework === "Latest question, version 2." && r.body.content_sha256 === lpHash2);
r = await call("/package/homework", { body: { pkg: "latest-package v1", pkg_content_sha256: "f".repeat(64) } });
check("latest: homework with a wrong hash is refused even though a newer open version exists (P3)",
  r.status === 400);
r = await call("/jobs", { body: { ...jobBase, pkg: "latest-package v1", pkg_content_sha256: "f".repeat(64), retrieval_code: "latestbad1", audio_sha256: "4a".repeat(32) } });
check("latest: job creation with a wrong hash is refused even though a newer open version exists (P3)",
  r.status === 400);
r = await rpStatus("latest-package v1", { status: "closed" });
check("latest: v1 closes", r.status === 200 && r.body.status === "closed");
r = await call("/package/homework", { body: { pkg: "latest-package v1", pkg_content_sha256: lpHash1 } });
check("latest: homework via the closed v1 link returns the latest open homework, label and hash",
  r.status === 200 && r.body.pkg === "latest-package v2" &&
  r.body.homework === "Latest question, version 2." && r.body.content_sha256 === lpHash2);
r = await call("/jobs", { body: { ...jobBase, pkg: "latest-package v1", pkg_content_sha256: lpHash1, retrieval_code: "latest001", audio_sha256: "4b".repeat(32) } });
check("latest: job creation via the closed v1 link is created under the latest open version",
  r.status === 200 && !r.body.duplicate && r.body.pkg === "latest-package v2");
const lpJob = r.body.job_id;
check("latest: the created job row is stored under the latest open version",
  db._tables.jobs.find((j) => j.job_id === lpJob).pkg === "latest-package v2");
r = await call("/jobs/status", { body: { pkg: "latest-package v1", retrieval_code: "latest001" } });
check("latest: status with the old (v1) label retrieves the job created under the latest version",
  r.status === 200 && r.body.status === "queued");
r = await call("/jobs/status", { body: { pkg: "latest-package v2", retrieval_code: "latest001" } });
check("latest: status with the latest (v2) label also retrieves the job",
  r.status === 200 && r.body.status === "queued");
r = await call("/jobs/finalize", { body: { pkg: "latest-package v1", retrieval_code: "latest001" } });
check("latest: finalize with the old (v1) label retrieves the job created under the latest version",
  r.status === 200 && r.body.ok === true);
r = await lpOpen("latest-package", 3, LP_TEXT_3);
check("latest: v3 opens", r.status === 200 && r.body.status === "open");
await rpStatus("latest-package v2", { status: "closed" });
r = await call("/package/homework", { body: { pkg: "latest-package v1", pkg_content_sha256: lpHash1 } });
check("latest: homework via the closed v1 link now returns v3, the newest open version",
  r.status === 200 && r.body.pkg === "latest-package v3" &&
  r.body.homework === "Latest question, version 3." && r.body.content_sha256 === lpHash3);
r = await call("/jobs", { body: { ...jobBase, pkg: "latest-package v2", pkg_content_sha256: lpHash2, retrieval_code: "latest002", audio_sha256: "4c".repeat(32) } });
check("latest: job creation via the closed v2 link is created under v3",
  r.status === 200 && !r.body.duplicate && r.body.pkg === "latest-package v3");
// No open version of the name: both endpoints fail closed (P4).
const SEALED_TEXT = lpText("Sealed question.", "sealed");
const sealedHash = await sha256Hex(SEALED_TEXT);
r = await lpOpen("sealed-package", 1, SEALED_TEXT);
check("latest: sealed package v1 opens", r.status === 200 && r.body.status === "open");
r = await rpStatus("sealed-package v1", { status: "closed" });
check("latest: sealed package v1 closes (no version of the name is open)",
  r.status === 200 && r.body.status === "closed");
r = await call("/package/homework", { body: { pkg: "sealed-package v1", pkg_content_sha256: sealedHash } });
check("latest: homework with no open version is refused 409 (P4)",
  r.status === 409 && /closed/.test(r.body.error || ""));
r = await call("/jobs", { body: { ...jobBase, pkg: "sealed-package v1", pkg_content_sha256: sealedHash, retrieval_code: "sealed001", audio_sha256: "4d".repeat(32) } });
check("latest: job creation with no open version is refused 409 naming the version closed (P4)",
  r.status === 409 && /closed/.test(r.body.error || "") &&
  /sealed-package v1/.test(r.body.error || ""));

// ------------------------------------------------------- dedup (exact SHA only, 2.8.0)
function fpBase64(items) {
  const buf = Buffer.alloc(items.length * 4);
  items.forEach((v, i) => buf.writeUInt32LE(v >>> 0, i * 4));
  return buf.toString("base64");
}
function makeFp(seed, n = 100) {
  let x = seed >>> 0;
  const out = [];
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out.push(x);
  }
  return out;
}
const FP_A = makeFp(12345, 100);
const FP_A64 = fpBase64(FP_A);
const FP_B = FP_A.map((v, i) => (i % 10 === 0 ? v ^ 1 : v)); // a few bits flipped: similarity ~0.998
const FP_C = makeFp(999, 100); // unrelated recording: similarity ~0.5
const FP_D = makeFp(31337, 80);
const FP_E = makeFp(4242, 90);
const FP_F = makeFp(5151, 60);
const FP_A_SHIFTED = [...makeFp(777, 3), ...FP_A];

r = await call("/", { method: "GET" });
check("health: version is 2.16.1", r.status === 200 && r.body.version === "2.16.1");
check("health: the root response serves the chain difficulty only (2.10.0)",
  r.body.pow && r.body.pow.chain_difficulty_bits === 16 &&
  !("difficulty_bits" in r.body.pow) && !("bucket_ms" in r.body.pow) &&
  typeof r.body.server_time === "string");
check("health: only the current semester database is used",
  r.body.databases === 1);

// A duplicate of a graded job returns STATUS ONLY (2.8.0): no
// result bundle, no transcript, no alias. The submitted kind is
// ignored. A job created with no kind key at all is also covered
// here (queue counts are not asserted in this section).
const DEDUP_A = "a1".repeat(32);
const DEDUP_B = "b2".repeat(32);
const DEDUP_C = "c3".repeat(32);
const DEDUP_D = "d4".repeat(32);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "deduppa01", audio_sha256: DEDUP_A, chromaprint: FP_A64 } });
check("dedup setup: practice job with a fingerprint created", r.status === 200 && !r.body.duplicate);
const dedupJob = r.body.job_id;
{
  const row = db._tables.jobs.find((j) => j.job_id === dedupJob);
  check("fingerprint stored on the job row", row.chromaprint === FP_A64);
}
await call("/grading/claim", { token: GRADING, body: { job_id: dedupJob } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: dedupJob, claimed_at: claimAt(dedupJob), completeness: 4, accuracy: 5, critique: "Dedup graded critique." },
});
check("dedup setup: graded job returns a receipt", r.status === 200 && r.body.ok === true);
const dedupReceipt = r.body.receipt;
{
  const row = db._tables.jobs.find((j) => j.job_id === dedupJob);
  check("transcript retention (a): graded job row keeps the transcript text",
    row.transcript === JOB_TRANSCRIPT);
  check("transcript retention (b): graded job keeps transcript_sha256 and the fingerprint",
    row.transcript_sha256 === TRANS_SHA && row.chromaprint === FP_A64);
  check("graded expires_at is graded_at + 180 days",
    Date.parse(row.expires_at) - Date.parse(row.graded_at) === 180 * 24 * 3600 * 1000);
}
{
  const noKind = { ...jobBase, retrieval_code: "dedupnk00", audio_sha256: "9a".repeat(32) };
  delete noKind.kind;
  const nk = await call("/jobs", { body: noKind });
  check("job with the kind key absent is created as practice (2.8.0)",
    nk.status === 200 && !nk.body.duplicate &&
    db._tables.jobs.find((j) => j.job_id === nk.body.job_id).kind === "practice");
}
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "deduppb02", audio_sha256: DEDUP_A, chromaprint: FP_A64 } });
check("duplicate of a graded job returns status only — no result, grades, critique, transcript or alias (2.8.0)",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === dedupJob &&
  r.body.status === "ready" && !("result" in r.body) && !("transcript" in r.body) &&
  !("alias_created" in r.body) && !("chromaprint" in r.body));
r = await call("/jobs", { body: { ...jobBase, kind: "final", retrieval_code: "deduppc03", audio_sha256: DEDUP_A, chromaprint: FP_A64 } });
check("duplicate final job without a YouTube token still returns the duplicate (kind and token ignored)",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === dedupJob);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "deduppd04", audio_sha256: DEDUP_B, chromaprint: FP_A64 } });
check("same fingerprint under a different audio hash is a NEW job (similarity dedup removed, 2.8.0)",
  r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "deduppe05", audio_sha256: DEDUP_C, chromaprint: fpBase64(FP_A_SHIFTED) } });
check("fingerprint shifted by 3 items is a NEW job (no offset search, 2.8.0)",
  r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "deduppf06", audio_sha256: DEDUP_D, chromaprint: fpBase64(FP_C) } });
check("different fingerprint is a new job", r.status === 200 && !r.body.duplicate);
const dedupOtherJob = r.body.job_id;
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "deduppg07", audio_sha256: DEDUP_A, pkg: "replace-package v2", pkg_content_sha256: rpHash2 } });
check("same audio under a different package is a new job (dedup is per package)",
  r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "dedupph08", audio_sha256: DEDUP_D, chromaprint: fpBase64(FP_C) } });
check("duplicate of a queued job carries queue_ahead",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === dedupOtherJob &&
  r.body.status === "queued" && Number.isInteger(r.body.queue_ahead));
// No aliases (2.8.0): the duplicate submission code does not
// retrieve the job; only the original code does.
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "deduppb02" } });
check("duplicate submission code does not retrieve the graded job (403)",
  r.status === 403);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "deduppa01" } });
check("original code retrieves the graded job with its bundle",
  r.status === 200 && r.body.status === "ready" && r.body.result &&
  r.body.result.receipt === dedupReceipt);
r = await call("/jobs/retrieved", { body: { pkg: "test-package v1", retrieval_code: "deduppa01" } });
check("retrieved route is gone even for a valid code (404)", r.status === 404);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "deduppf06", audio_sha256: DEDUP_A, chromaprint: FP_A64 } });
check("duplicate with a code already used by a different job: status-only duplicate still returned, no alias field",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === dedupJob &&
  !("alias_created" in r.body));
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "deduppf06" } });
check("code used by another job still retrieves that job, not the duplicate",
  r.status === 200 && r.body.status === "queued");
r = await call("/jobs/finalize", {
  body: { pkg: "test-package v1", retrieval_code: "deduppa01" },
});
check("original code finalizes the graded job", r.status === 200 && r.body.ok === true);
{
  const row = db._tables.jobs.find((j) => j.job_id === dedupJob);
  check("finalize sets kind final on the original job",
    row.kind === "final" &&
    // C2: youtube_status is a dropped column and is not written.
    !("youtube_status" in row) &&
    row.youtube_video_sha256 === null);
}

// Transcript retention (c): a queued job still returns its
// transcript on claim; grading it then keeps the transcript.
r = await call("/grading/claim", { token: GRADING, body: { job_id: dedupOtherJob } });
check("transcript retention (c): queued job returns its transcript on claim",
  r.status === 200 && r.body.transcript === JOB_TRANSCRIPT);
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: dedupOtherJob, claimed_at: claimAt(dedupOtherJob), completeness: 3, accuracy: 4, critique: "Queued claim transcript check." },
});
check("transcript retention (c): result for the claimed job succeeds", r.status === 200 && r.body.ok === true);
{
  const row = db._tables.jobs.find((j) => j.job_id === dedupOtherJob);
  check("transcript retention (c): transcript is kept after grading",
    row.transcript === JOB_TRANSCRIPT && row.transcript_sha256 === TRANS_SHA);
}

// Same audio under a new prompt version re-grades.
const RG_TEXT_1 = PKG_TEXT + "\nRegrade package, version 1.\n";
const RG_TEXT_2 = PKG_TEXT + "\nRegrade package, version 2.\n";
const rgHash1 = await sha256Hex(RG_TEXT_1);
const rgHash2 = await sha256Hex(RG_TEXT_2);
r = await call("/admin/packages", { body: { pkg_name: "regrade-package", text: RG_TEXT_1 }, token: ADMIN });
check("regrade package v1 created", r.status === 200 && r.body.version === 1);
await rpStatus("regrade-package v1", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
r = await rpStatus("regrade-package v1", { status: "open" });
check("regrade package v1 opens", r.status === 200 && r.body.status === "open");
const REGRADE_A = "a9".repeat(32);
const rgBase = { ...jobBase, pkg: "regrade-package v1", pkg_content_sha256: rgHash1, audio_sha256: REGRADE_A, chromaprint: FP_A64 };
r = await call("/jobs", { body: { ...rgBase, retrieval_code: "regradea1" } });
check("regrade setup: job under v1 created", r.status === 200 && r.body.pkg === "regrade-package v1");
const regradeV1Job = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: regradeV1Job } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: regradeV1Job, claimed_at: claimAt(regradeV1Job), completeness: 5, accuracy: 5, critique: "First version grade." },
});
check("regrade setup: v1 job graded", r.status === 200 && r.body.ok === true);
r = await call("/admin/packages", { body: { pkg_name: "regrade-package", text: RG_TEXT_2 }, token: ADMIN });
check("regrade package v2 created", r.status === 200 && r.body.version === 2);
await rpStatus("regrade-package v2", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
r = await rpStatus("regrade-package v2", { status: "open" });
check("regrade package v2 opens", r.status === 200 && r.body.status === "open");
r = await call("/jobs", { body: { ...rgBase, retrieval_code: "regradeb2" } });
check("same audio under the v1 link again resolves to the latest open version: a NEW job under v2, not a duplicate of the v1 job (2.13.0)",
  r.status === 200 && !r.body.duplicate && r.body.job_id !== regradeV1Job &&
  r.body.pkg === "regrade-package v2");
const regradeResolvedJob = r.body.job_id;
r = await call("/jobs", { body: { ...rgBase, pkg: "regrade-package v2", pkg_content_sha256: rgHash2, retrieval_code: "regradeb2" } });
check("same audio under the v2 link is a status-only duplicate of the job the v1 link created under v2 (2.13.0)",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === regradeResolvedJob);
const regradeV2Job = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: regradeV2Job } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: regradeV2Job, claimed_at: claimAt(regradeV2Job), completeness: 3, accuracy: 4, critique: "Second version grade." },
});
check("regrade: v2 job graded with its own grade", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", { body: { pkg: "regrade-package v2", retrieval_code: "regradeb2" } });
check("regrade: status under the v2 link returns the v2 grade",
  r.status === 200 && r.body.status === "ready" && r.body.result &&
  r.body.result.completeness === 3 && r.body.result.critique === "Second version grade.");
r = await call("/jobs/status", { body: { pkg: "regrade-package v1", retrieval_code: "regradea1" } });
check("regrade: status under the v1 link still returns the v1 grade",
  r.status === 200 && r.body.status === "ready" && r.body.result &&
  r.body.result.critique === "First version grade.");
r = await call("/jobs/status", { body: { pkg: "regrade-package v1", retrieval_code: "regradeb2" } });
check("regrade: status under the v1 label also retrieves the job created under v2 (cross-version retrieval, 2.13.0)",
  r.status === 200 && r.body.status === "ready" && r.body.result &&
  r.body.result.critique === "Second version grade.");
r = await call("/jobs", { body: { ...rgBase, pkg: "regrade-package v2", pkg_content_sha256: rgHash2, retrieval_code: "regradec3" } });
check("same audio under v2 again is a status-only duplicate of the v2 job",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === regradeV2Job &&
  !("result" in r.body));

// Bad, oversize and missing fingerprints are ignored, never reject.
const BADFP = "!!!not-base64!!!";
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "badfp001", audio_sha256: "b1".repeat(32) } });
check("missing fingerprint: job created normally", r.status === 200 && !r.body.duplicate);
{
  const row = db._tables.jobs.find((j) => j.job_id === r.body.job_id);
  check("missing fingerprint stored as NULL", row.chromaprint === null || row.chromaprint === undefined);
}
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "badfp002", audio_sha256: "c1".repeat(32), chromaprint: BADFP } });
check("malformed fingerprint: job created normally", r.status === 200 && !r.body.duplicate);
{
  const row = db._tables.jobs.find((j) => j.job_id === r.body.job_id);
  check("malformed fingerprint stored as NULL", row.chromaprint === null);
}
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "badfp003", audio_sha256: "c2".repeat(32), chromaprint: Buffer.from([1, 2, 3]).toString("base64") } });
check("fingerprint of 3 bytes (not a whole item): job created normally", r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "badfp004", audio_sha256: "c4".repeat(32), chromaprint: fpBase64(makeFp(42, 87201)) } });
check("oversize fingerprint (87201 items): job created normally", r.status === 200 && !r.body.duplicate);
{
  const row = db._tables.jobs.find((j) => j.job_id === r.body.job_id);
  check("oversize fingerprint stored as NULL", row.chromaprint === null);
}
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "badfp007", audio_sha256: "c7".repeat(32), chromaprint: fpBase64(makeFp(43, 87200)) } });
check("3-hour fingerprint (87200 items): job created normally", r.status === 200 && !r.body.duplicate);
{
  const row = db._tables.jobs.find((j) => j.job_id === r.body.job_id);
  check("3-hour fingerprint stored in full", row.chromaprint === fpBase64(makeFp(43, 87200)));
}
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "badfp005", audio_sha256: "c5".repeat(32), chromaprint: "" } });
check("empty fingerprint: job created normally", r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "badfp006", audio_sha256: "c6".repeat(32), chromaprint: BADFP } });
check("same bad fingerprint on a different recording is not a duplicate",
  r.status === 200 && !r.body.duplicate);

// Expired jobs allow fresh grading, and the sweep deletes aliases.
const EXP_A = "d1".repeat(32);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "expa0001", audio_sha256: EXP_A, chromaprint: fpBase64(FP_D) } });
check("expiry setup: ungraded job created", r.status === 200 && !r.body.duplicate);
{
  const row = db._tables.jobs.find((j) => j.job_id === r.body.job_id);
  const created = Date.now() - 8 * 24 * 3600 * 1000;
  row.created_at = new Date(created).toISOString();
  row.expires_at = new Date(created + 7 * 24 * 3600 * 1000).toISOString();
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "expa0001" } });
check("ungraded job aged 8 days reports expired", r.status === 200 && r.body.status === "expired");
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "expa0002", audio_sha256: EXP_A, chromaprint: fpBase64(FP_D) } });
check("expired ungraded job frees the fingerprint for a fresh job",
  r.status === 200 && !r.body.duplicate);
const EXP_B = "d2".repeat(32);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "expb0001", audio_sha256: EXP_B, chromaprint: fpBase64(FP_E) } });
check("expiry setup: graded job created", r.status === 200 && !r.body.duplicate);
const expBJob = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: expBJob } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: expBJob, claimed_at: claimAt(expBJob), completeness: 4, accuracy: 4, critique: "Expiry test grade." },
});
check("expiry setup: job graded", r.status === 200 && r.body.ok === true);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "expb0002", audio_sha256: EXP_B, chromaprint: fpBase64(FP_E) } });
check("duplicate of the graded job returns status only (no bundle, no alias, 2.8.0)",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === expBJob &&
  !("result" in r.body) && !("alias_created" in r.body));
{
  const row = db._tables.jobs.find((j) => j.job_id === expBJob);
  row.graded_at = new Date(Date.now() - 181 * 24 * 3600 * 1000).toISOString();
  row.expires_at = new Date(Date.now() - 1000).toISOString();
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "expb0001" } });
check("graded job past 180 days reports expired", r.status === 200 && r.body.status === "expired");
{
  const row = db._tables.jobs.find((j) => j.job_id === expBJob);
  check("graded expiry deletes the result",
    row.status === "expired" && row.result_json === null);
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "expb0002" } });
check("duplicate submission code never retrieved the job (403 before and after expiry)", r.status === 403);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "expb0003", audio_sha256: EXP_B, chromaprint: fpBase64(FP_E) } });
check("expired graded job frees the fingerprint for fresh grading",
  r.status === 200 && !r.body.duplicate);

// Race safety (2.6.0): two concurrent creates for the same
// fingerprint and version — exactly one job, the loser gets the
// duplicate response.
{
  const RACE_A = "e1".repeat(32);
  const raceBody = { ...jobBase, retrieval_code: "racea001", audio_sha256: RACE_A, chromaprint: fpBase64(FP_F) };
  const [r1, r2] = await Promise.all([
    call("/jobs", { body: raceBody }),
    call("/jobs", { body: { ...raceBody, retrieval_code: "raceb002" } }),
  ]);
  const winner = r1.body && r1.body.duplicate ? r2 : r1;
  const loser = r1.body && r1.body.duplicate ? r1 : r2;
  check("race: concurrent creates for one fingerprint — exactly one job, loser gets the duplicate",
    r1.status === 200 && r2.status === 200 &&
    winner.body && !winner.body.duplicate && typeof winner.body.job_id === "string" &&
    loser.body && loser.body.duplicate === true &&
    loser.body.job_id === winner.body.job_id && !("alias_created" in loser.body));
  const rows = db._tables.jobs.filter(
    (j) => j.audio_sha256 === RACE_A && j.pkg === "test-package v1" && j.status !== "expired");
  check("race: exactly one live row is stored for the fingerprint", rows.length === 1);
  r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "raceb002" } });
  check("race: the loser's code does not retrieve the winning job (no alias, 2.8.0)",
    r.status === 403);
}

// ------------------------------------------------------- 2.7.0
// Retrieval payload (transcript + chromaprint), the signed
// chromaprint hash, and one database per semester.
async function sha256HexBytes(bytes) {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return Buffer.from(d).toString("hex");
}

// (1) Status of a ready job returns the transcript and chromaprint;
// (2) its bundle carries the signed chromaprint hash.
const FP_G = makeFp(2027, 120);
const FP_G64 = fpBase64(FP_G);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "ret270001", audio_sha256: "a7".repeat(32), chromaprint: FP_G64 } });
check("2.7.0 setup: job with a fingerprint created", r.status === 200 && !r.body.duplicate);
const retJob = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: retJob } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: retJob, claimed_at: claimAt(retJob), completeness: 5, accuracy: 4, critique: "Retrieval payload grade." },
});
check("2.7.0 setup: job graded", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "ret270001" } });
check("ready status returns the transcript text and the chromaprint",
  r.status === 200 && r.body.status === "ready" &&
  r.body.transcript === JOB_TRANSCRIPT && r.body.chromaprint === FP_G64);
const retBundle = r.body.result;
const fpHashExpected = await sha256HexBytes(Buffer.from(FP_G64, "base64"));
check("graded bundle carries chromaprint_sha256 of the raw fingerprint bytes",
  retBundle && retBundle.chromaprint_sha256 === fpHashExpected);
r = await call("/verify-grade", { body: retBundle });
check("verify-grade accepts the bundle with the fingerprint hash",
  r.status === 200 && r.body.valid === true);
r = await call("/verify-grade", { body: { ...retBundle, chromaprint_sha256: "0".repeat(64) } });
check("verify-grade rejects a tampered chromaprint_sha256",
  r.status === 200 && r.body.valid === false);
r = await call("/verify-grade", { body: { ...retBundle, chromaprint_sha256: "none" } });
check("verify-grade rejects chromaprint_sha256 replaced by none",
  r.status === 200 && r.body.valid === false);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "ret270002", audio_sha256: "a7".repeat(32), chromaprint: FP_G64 } });
check("duplicate response for a ready job is status only — no transcript or chromaprint (2.8.0)",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === retJob &&
  !("transcript" in r.body) && !("chromaprint" in r.body) && !("result" in r.body));

// (3) A pre-2.7.0 bundle (old canonical, no chromaprint_sha256)
// still verifies; adding the field to it breaks the receipt.
{
  const legacyBundle = {
    v: 2,
    job_id: "legacy-job-2700",
    audio_sha256: "1a".repeat(32),
    transcript_sha256: TRANS_SHA,
    pkg: "test-package v1",
    pkg_content_sha256: pkgHash1,
    completeness: 4,
    accuracy: 5,
    critique_sha256: await sha256Hex("Legacy critique."),
    youtube_video_sha256: "none",
    t: "2026-11-20T00:00:00.000Z",
  };
  const legacyCanonical = [
    "2", legacyBundle.job_id, legacyBundle.audio_sha256,
    legacyBundle.transcript_sha256, legacyBundle.pkg,
    legacyBundle.pkg_content_sha256, "4", "5",
    legacyBundle.critique_sha256, "none", legacyBundle.t,
  ].join("\n");
  legacyBundle.receipt = await hmacB64u(env.SIGNING_SECRET, legacyCanonical);
  const rr = await call("/verify-grade", { body: legacyBundle });
  check("pre-2.7.0 bundle in the old form still verifies",
    rr.status === 200 && rr.body.valid === true);
  const rr2 = await call("/verify-grade", {
    body: { ...legacyBundle, chromaprint_sha256: "0".repeat(64) },
  });
  check("pre-2.7.0 bundle with an added chromaprint_sha256 rejected",
    rr2.status === 200 && rr2.body.valid === false);
}

// (3b) Finalize preserves a pre-2.7.0 bundle's form: rewrite the
// retrieval job's stored bundle in the old form (old canonical, no
// chromaprint_sha256, already in the no-video form), then finalize
// it — the bundle must verify unchanged and must not gain the
// field (2.7.4: finalize does not re-sign a no-video bundle).
{
  const row = db._tables.jobs.find((j) => j.job_id === retJob);
  const legacyStored = {
    v: 2,
    job_id: retJob,
    audio_sha256: "a7".repeat(32),
    transcript_sha256: TRANS_SHA,
    pkg: "test-package v1",
    pkg_content_sha256: pkgHash1,
    completeness: 5,
    accuracy: 4,
    critique: "Retrieval payload grade.",
    critique_sha256: retBundle.critique_sha256,
    youtube_video_sha256: "none",
    t: retBundle.t,
    injection_flags: [],
  };
  const legacyCanonical = [
    "2", legacyStored.job_id, legacyStored.audio_sha256,
    legacyStored.transcript_sha256, legacyStored.pkg,
    legacyStored.pkg_content_sha256, "5", "4",
    legacyStored.critique_sha256, "none", legacyStored.t,
  ].join("\n");
  legacyStored.receipt = await hmacB64u(env.SIGNING_SECRET, legacyCanonical);
  row.result_json = JSON.stringify(legacyStored);
  row.receipt = legacyStored.receipt;
  const rr = await call("/jobs/finalize", {
    body: {
      pkg: "test-package v1", retrieval_code: "ret270001",
      youtube_video_id: "dQw4w9WgXcQ",
      youtube_token: ytOk.body.token,
      youtube_checked_at: ytOk.body.checked_at,
    },
  });
  check("finalize of a pre-2.7.0 graded job succeeds", rr.status === 200 && rr.body.ok === true);
  const bundle2 = JSON.parse(row.result_json);
  check("finalize keeps the pre-2.7.0 bundle's form (no chromaprint_sha256 added, still no-video)",
    !("chromaprint_sha256" in bundle2) &&
    bundle2.youtube_video_sha256 === "none" &&
    bundle2.receipt === legacyStored.receipt);
  const { injection_flags, ...verifyBody } = bundle2;
  const rv = await call("/verify-grade", { body: verifyBody });
  check("pre-2.7.0 bundle still verifies in the old form after finalize",
    rv.status === 200 && rv.body.valid === true);
}

// (3c) A bundle bound under an earlier version is brought to the
// no-video form by finalize: rewrite a graded job's bundle with a
// video hash (signed correctly in its own 2.7.0 form) and mark the
// row bound, then finalize — the bundle must come back "none",
// re-signed, and verify, with nothing else signed changed.
{
  r = await call("/jobs", { body: { ...jobBase, retrieval_code: "boundconv9", audio_sha256: "c8".repeat(32) } });
  check("(3c) setup: job created", r.status === 200 && !r.body.duplicate);
  const convJob = r.body.job_id;
  await call("/grading/claim", { token: GRADING, body: { job_id: convJob } });
  r = await call("/grading/result", {
    token: GRADING,
    body: { job_id: convJob, claimed_at: claimAt(convJob), completeness: 3, accuracy: 5, critique: "Bound-bundle conversion grade." },
  });
  check("(3c) setup: job graded", r.status === 200 && r.body.ok === true);
  const row = db._tables.jobs.find((j) => j.job_id === convJob);
  const bound = JSON.parse(row.result_json);
  const vidSha = await sha256Hex("dQw4w9WgXcQ");
  bound.youtube_video_sha256 = vidSha;
  const boundCanonical = [
    "2", bound.job_id, bound.audio_sha256, bound.transcript_sha256,
    bound.pkg, bound.pkg_content_sha256, "3", "5",
    bound.critique_sha256, vidSha, bound.chromaprint_sha256, bound.t,
  ].join("\n");
  bound.receipt = await hmacB64u(env.SIGNING_SECRET, boundCanonical);
  row.result_json = JSON.stringify(bound);
  row.receipt = bound.receipt;
  row.youtube_video_sha256 = vidSha;
  row.youtube_status = "ok";
  const rr = await call("/jobs/finalize", { body: { pkg: "test-package v1", retrieval_code: "boundconv9" } });
  check("(3c) finalize of a job with a bound bundle succeeds", rr.status === 200 && rr.body.ok === true);
  const bundle2 = JSON.parse(row.result_json);
  check("(3c) finalize converts the bound bundle to the no-video form and re-signs it",
    row.kind === "final" && row.youtube_video_sha256 === null &&
    // C2: finalize no longer writes the dropped youtube_status
    // column; the value planted above on this simulated legacy
    // row is left untouched.
    row.youtube_status === "ok" && bundle2.youtube_video_sha256 === "none" &&
    bundle2.receipt !== bound.receipt && bundle2.receipt === row.receipt &&
    bundle2.t === bound.t && bundle2.critique_sha256 === bound.critique_sha256);
  const { injection_flags, ...verifyBody } = bundle2;
  const rv = await call("/verify-grade", { body: verifyBody });
  check("(3c) converted bundle verifies", rv.status === 200 && rv.body.valid === true);
}

// (4) A job graded without a fingerprint gets chromaprint_sha256
// "none", and its status chromaprint is null.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "nofp27001", audio_sha256: "b7".repeat(32) } });
check("2.7.0 setup: job without a fingerprint created", r.status === 200 && !r.body.duplicate);
const noFpJob = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: noFpJob } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: noFpJob, claimed_at: claimAt(noFpJob), completeness: 4, accuracy: 4, critique: "No fingerprint grade." },
});
check("2.7.0 setup: fingerprint-less job graded", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "nofp27001" } });
check("fingerprint-less bundle carries chromaprint_sha256 none and a null chromaprint",
  r.status === 200 && r.body.result &&
  r.body.result.chromaprint_sha256 === "none" && r.body.chromaprint === null);
{
  const rr = await call("/verify-grade", { body: r.body.result });
  check("fingerprint-less bundle verifies", rr.status === 200 && rr.body.valid === true);
  // 2.7.1: the submission package for a fingerprint-less job carries
  // no Chromaprint SHA-256 line, so the audit app's verify body omits
  // the field entirely; the receipt (signed over the "none" line)
  // must still verify, and a tampered field must still fail.
  const noField = { ...r.body.result };
  delete noField.chromaprint_sha256;
  const rn = await call("/verify-grade", { body: noField });
  check("fingerprint-less bundle verifies with the chromaprint field omitted (2.7.1)",
    rn.status === 200 && rn.body.valid === true);
  const rt = await call("/verify-grade", { body: { ...noField, accuracy: 5 } });
  check("field-omitted verify still rejects a tampered grade (2.7.1)",
    rt.status === 200 && rt.body.valid === false);
  // 2.7.1: a second result post for the same job is refused, so a
  // stored grade and its receipt can never be silently replaced.
  const rr2 = await call("/grading/result", {
    token: env.GRADING_TOKEN,
    body: { job_id: noFpJob, claimed_at: claimAt(noFpJob), completeness: 1, accuracy: 1, critique: "Second post." },
  });
  check("second result post for one job is refused (2.7.1)",
    rr2.status === 409);
  // 2.9.0: dedup is narrowed — the same recording with a
  // DIFFERENT transcript is a new job, not a duplicate (the
  // student's penalty is the re-transcription that produced the
  // different transcript). Only a byte-identical resubmission
  // (same audio, same transcript, same run identifier) is a
  // duplicate, answered status only, and its code does not
  // retrieve the earlier job.
  const alienTranscript = "A completely different explanation of the same recording, spoken again in other words.";
  const alienHash = await sha256Hex(alienTranscript);
  const ra = await call("/jobs", { body: { ...jobBase, retrieval_code: "alien27101",
    audio_sha256: "b7".repeat(32), transcript: alienTranscript, transcript_sha256: alienHash } });
  check("same recording with a different transcript is a NEW job (dedup narrowed, 2.9.0)",
    ra.status === 200 && !ra.body.duplicate && typeof ra.body.job_id === "string" &&
    ra.body.job_id !== noFpJob);
  const rs = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "alien27101" } });
  check("the new job's own code retrieves it", rs.status === 200 && rs.body.status === "queued");
  const ro = await call("/jobs", { body: { ...jobBase, retrieval_code: "owner27101",
    audio_sha256: "b7".repeat(32) } });
  check("duplicate with the job's own transcript is also status only (2.8.0)",
    ro.status === 200 && ro.body.duplicate === true &&
    !("alias_created" in ro.body) && !("result" in ro.body));
  const rs2 = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "owner27101" } });
  check("same-transcript duplicate code does not retrieve the job either (2.8.0)",
    rs2.status === 403);
}

// (5) Current semester only (2.8.0): a package creation naming a
// non-current binding is refused; when db_meta's current pointer
// moves to DB_2027SP, packages and jobs live there and the primary
// database is not queried.
r = await call("/admin/packages", { body: { pkg_name: "spring-package", text: "x", binding: "DB_2027SP" }, token: ADMIN });
check("package create naming a non-current binding is refused (2.8.0)", r.status === 400);
check("no spring package row was written anywhere",
  !db._tables.packages.some((x) => x.pkg === "spring-package") &&
  !db2._tables.packages.some((x) => x.pkg === "spring-package"));
const SP_TEXT = PKG_TEXT + "\nSpring package, version 1.\n";
const spHash = await sha256Hex(SP_TEXT);
db._tables.db_meta.push({ key: "current_binding", value: "DB_2027SP" });
r = await call("/admin/packages", { body: { pkg_name: "spring-package", text: SP_TEXT }, token: ADMIN });
check("with the current pointer at DB_2027SP, package creation lands there",
  r.status === 200 && r.body.pkg === "spring-package v1" &&
  db2._tables.packages.some((x) => x.pkg === "spring-package") &&
  !db._tables.packages.some((x) => x.pkg === "spring-package"));
await rpStatus("spring-package v1", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
r = await rpStatus("spring-package v1", { status: "open" });
check("spring package opens in the current database", r.status === 200 && r.body.status === "open");
const FP_SP64 = fpBase64(makeFp(60606, 70));
const springBase = {
  ...jobBase, pkg: "spring-package v1", pkg_content_sha256: spHash,
  audio_sha256: "c7".repeat(32), retrieval_code: "spring2701",
  chromaprint: FP_SP64,
};
r = await call("/jobs", { body: springBase });
check("job under the spring package created in the current database",
  r.status === 200 && !r.body.duplicate);
const springJob = r.body.job_id;
check("spring job row lives in the second database only",
  db2._tables.jobs.some((j) => j.job_id === springJob) &&
  !db._tables.jobs.some((j) => j.job_id === springJob));
r = await call("/grading/pending", { method: "GET", token: GRADING });
check("pending lists the spring job tagged with the current binding, and no primary-database jobs",
  r.body.some((j) => j.job_id === springJob && j.db === "DB_2027SP") &&
  r.body.every((j) => j.db === "DB_2027SP"));
r = await call("/grading/claim", { token: GRADING, body: { job_id: springJob } });
check("claim finds the job in the current database",
  r.status === 200 && r.body.transcript === JOB_TRANSCRIPT &&
  r.body.package.text === SP_TEXT);
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: springJob, claimed_at: claimAt(springJob), completeness: 5, accuracy: 5, critique: "Spring grade." },
});
check("result for the current-database job succeeds", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", { body: { pkg: "spring-package v1", retrieval_code: "spring2701" } });
check("status returns bundle, transcript and chromaprint from the current database",
  r.status === 200 && r.body.status === "ready" && r.body.result &&
  r.body.result.critique === "Spring grade." &&
  r.body.transcript === JOB_TRANSCRIPT && r.body.chromaprint === FP_SP64);
r = await call("/", { method: "GET" });
check("health: one (current) database reported", r.body.databases === 1);
// A job that exists only in the primary database is invisible
// while the pointer is at DB_2027SP.
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "deduppa01" } });
check("status for a primary-database job is 403 while another semester is current (other DBs unqueried)",
  r.status === 403);
r = await call("/admin/packages", { method: "GET", token: ADMIN });
check("package list shows only the current database's packages",
  r.status === 200 &&
  r.body.some((x) => x.pkg === "spring-package v1" && x.db === "DB_2027SP") &&
  !r.body.some((x) => x.pkg === "test-package v1"));
db._tables.db_meta.length = 0;
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "deduppa01" } });
check("with the pointer back at the primary database, its jobs are visible again",
  r.status === 200 && r.body.status === "ready");

// (9) Package creation without a binding follows db_meta's
// current_binding in the primary database.
db._tables.db_meta.push({ key: "current_binding", value: "DB_2027SP" });
r = await call("/admin/packages", { body: { pkg_name: "defaulted-package", text: "Defaulted text." }, token: ADMIN });
check("package create without a binding follows db_meta current_binding",
  r.status === 200 && r.body.pkg === "defaulted-package v1" &&
  db2._tables.packages.some((x) => x.pkg === "defaulted-package") &&
  !db._tables.packages.some((x) => x.pkg === "defaulted-package"));
db._tables.db_meta.length = 0;

// (10) 2.7.2 regressions from the scenario campaign.
// C-3 (as changed by 2.8.0): a repeat duplicate under the same
// code is still status only — no alias field, and the code does
// not retrieve the job.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "owner27101",
  audio_sha256: "b7".repeat(32) } });
check("repeat duplicate is status only with no alias field (2.8.0)",
  r.status === 200 && r.body.duplicate === true && !("alias_created" in r.body) &&
  !("result" in r.body));
// C-1: a result is bound to its claim instance. Claim, let the
// lease lapse (row reset as the sweep leaves it), claim again,
// then the stale instance's result is refused and the live
// instance's result lands.
const FP_C1 = fpBase64(makeFp(71717, 60));
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "claimbind1",
  audio_sha256: "d1".repeat(32), chromaprint: FP_C1 } });
const c1Job = r.body.job_id;
check("claim-binding setup: job created", r.status === 200 && !!c1Job);
r = await call("/grading/claim", { token: GRADING, body: { job_id: c1Job } });
const c1FirstClaim = r.body.claimed_at;
check("claim response carries claimed_at (2.7.2)", r.status === 200 && typeof c1FirstClaim === "string");
{
  const row = db._tables.jobs.find((j) => j.job_id === c1Job);
  row.status = "queued"; row.claimed_at = null; row.claim_expires = null;
}
// The instance binding is the claimed_at string, stamped to
// the millisecond; a real re-claim follows a 15-minute lease,
// never the same millisecond. Pause so the two instances are
// distinct on a fast machine as they always are in production.
await new Promise((res) => setTimeout(res, 5));
r = await call("/grading/claim", { token: GRADING, body: { job_id: c1Job } });
const c1SecondClaim = r.body.claimed_at;
check("re-claim after the lease lapses issues a new claimed_at",
  r.status === 200 && typeof c1SecondClaim === "string" && c1SecondClaim !== c1FirstClaim);
r = await call("/grading/result", { token: env.GRADING_TOKEN,
  body: { job_id: c1Job, completeness: 1, accuracy: 1, critique: "No claim named." } });
check("result naming no claimed_at is rejected (claim binding mandatory, 2.8.0)", r.status === 400);
r = await call("/grading/result", { token: env.GRADING_TOKEN,
  body: { job_id: c1Job, claimed_at: c1FirstClaim, completeness: 1, accuracy: 1, critique: "Stale claim result." } });
check("stale claim instance's result is refused (2.7.2)", r.status === 409);
r = await call("/grading/result", { token: env.GRADING_TOKEN,
  body: { job_id: c1Job, claimed_at: c1SecondClaim, completeness: 5, accuracy: 5, critique: "Live claim result." } });
check("live claim instance's result lands (2.7.2)", r.status === 200 && r.body.ok === true);
// C-2: a status change naming a database that does not hold the
// package is refused and changes nothing.
r = await rpStatus("spring-package v1", { status: "closed", db: "DB" });
check("package status naming the wrong database is refused (2.7.2)", r.status === 404);
{
  const row = db2._tables.packages.find((p) => p.pkg === "spring-package");
  check("the spring copy is untouched by the refused status change", row && row.status === "open");
}
// C-5: an oversized body sent without a Content-Length header
// (streamed) is refused by the byte-counting cap.
{
  const big = JSON.stringify({ ...jobBase, retrieval_code: "streamed27",
    audio_sha256: "e2".repeat(32), transcript: "x".repeat(1600000) });
  const stream = new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); },
  });
  const req = new Request("https://hw-grading.test/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: stream, duplex: "half",
  });
  const res = await worker.fetch(req, env);
  check("oversized streamed body without Content-Length is refused (2.7.2)",
    res.status === 400);
}
// C-4 (as changed by 2.8.0): dedup does NOT cross semester
// databases — only the current database is queried. Identical
// package text in both databases; a job created under the fall
// copy is not a duplicate when the same recording is submitted
// after the current-semester pointer moves to spring: a new job
// is created in the spring database.
const XD_TEXT = PKG_TEXT + "\nCross-semester dedup package.\n";
const xdHash = await sha256Hex(XD_TEXT);
r = await call("/admin/packages", { body: { pkg_name: "crossdup-package", text: XD_TEXT }, token: ADMIN });
await rpStatus("crossdup-package v1", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
await rpStatus("crossdup-package v1", { status: "open" });
const FP_XD = fpBase64(makeFp(81818, 60));
const xdBase = { ...jobBase, pkg: "crossdup-package v1", pkg_content_sha256: xdHash,
  audio_sha256: "f3".repeat(32), chromaprint: FP_XD };
r = await call("/jobs", { body: { ...xdBase, retrieval_code: "crossdup01" } });
const xdJob = r.body.job_id;
check("cross-semester setup: fall job created", r.status === 200 && !!xdJob && !r.body.duplicate);
db._tables.db_meta.push({ key: "current_binding", value: "DB_2027SP" });
r = await call("/admin/packages", { body: { pkg_name: "crossdup-package", text: XD_TEXT }, token: ADMIN });
await rpStatus("crossdup-package v1", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
await rpStatus("crossdup-package v1", { status: "open" });
r = await call("/jobs", { body: { ...xdBase, retrieval_code: "crossdup02" } });
check("same recording in the new semester is a NEW job (no cross-database dedup, 2.8.0)",
  r.status === 200 && !r.body.duplicate && r.body.job_id !== xdJob &&
  db2._tables.jobs.some((j) => j.job_id === r.body.job_id));
db._tables.db_meta.length = 0;

// ------------------------------------------------------- 2.9.0
// Friction-based resubmission control: narrowed dedup with the
// run identifier, the 10-word minimum, the proof-of-work token
// (dedup-first order, replay, bucket window), the per-package
// daily creation ceiling, two finals for one recording, the
// pending transcript_length, and the status injection flags.
const LONG_A = "The first full explanation of the process, given in complete sentences throughout the recording.";
const LONG_B = "The second full explanation of the process, reworded and spoken again from the beginning here.";
const LONG_A_SHA = await sha256Hex(LONG_A);
const LONG_B_SHA = await sha256Hex(LONG_B);
const M290 = "aa29".repeat(16);

// Root carries server time and the proof-of-work parameters.
r = await call("/", { method: "GET" });
check("2.10.0: root carries server_time and the chain difficulty only",
  r.status === 200 && typeof r.body.server_time === "string" &&
  r.body.pow && r.body.pow.chain_difficulty_bits === 16 &&
  !("difficulty_bits" in r.body.pow) && !("bucket_ms" in r.body.pow));

// Dedup matrix.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290a001", audio_sha256: M290, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-A" } });
check("2.9.0 dedup: first job created", r.status === 200 && !r.body.duplicate);
const m290Job = r.body.job_id;
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290a002", audio_sha256: M290, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-A" } });
check("2.9.0 dedup: identical resubmission (same audio, transcript, run) is a duplicate",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === m290Job);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290a003", audio_sha256: M290, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-B" } });
check("2.9.0 dedup: same transcript from a NEW transcription run is a new job",
  r.status === 200 && !r.body.duplicate && r.body.job_id !== m290Job);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290a004", audio_sha256: M290, transcript: LONG_B, transcript_sha256: LONG_B_SHA, run_id: "run-A" } });
check("2.9.0 dedup: same recording, different transcript is a new job",
  r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290a005", audio_sha256: "bb29".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-A" } });
check("2.9.0 dedup: same transcript under different audio is a new job (Component C dropped)",
  r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290a006", audio_sha256: M290, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "bad run id" } });
check("2.9.0: a malformed run identifier is rejected", r.status === 400);

// 10-word minimum (whitespace-separated tokens of the canonical
// transcript).
const NINE = "one two three four five six seven eight nine";
const TEN = "one two three four five six seven eight nine ten";
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290w001", audio_sha256: "cc29".repeat(16), transcript: NINE, transcript_sha256: await sha256Hex(NINE) } });
check("2.9.0: a 9-word transcript is refused in plain language",
  r.status === 400 && /too short/.test(r.body.error || ""));
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290w002", audio_sha256: "cc29".repeat(16), transcript: TEN, transcript_sha256: await sha256Hex(TEN) } });
check("2.9.0: a 10-word transcript is accepted", r.status === 200 && !r.body.duplicate);

// Pending carries transcript_length (SQL LENGTH, characters).
const UNICODE_T = "café 🔥 one two three four five six seven eight";
const UNICODE_SHA = await sha256Hex(UNICODE_T);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290u001", audio_sha256: "dd29".repeat(16), transcript: UNICODE_T, transcript_sha256: UNICODE_SHA } });
check("2.9.0 setup: unicode transcript job created", r.status === 200 && !r.body.duplicate);
const unicodeJob = r.body.job_id;
r = await call("/grading/pending", { method: "GET", token: GRADING });
{
  const entry = r.body.find((j) => j.job_id === unicodeJob);
  // 2.14.2 (audit A7): handlePending no longer transfers the
  // transcript text to measure its JavaScript (UTF-16) length,
  // so transcript_chars carries the SQL character count too —
  // the two fields differed only for astral characters (the
  // fire emoji below: 1 character, 2 UTF-16 units), and the
  // character count is the one the audit cross-check uses.
  check("2.9.0: pending entry carries transcript_length in characters (not UTF-16 units); transcript_chars is the same SQL count since 2.14.2 (A7)",
    !!entry && entry.transcript_length === Array.from(UNICODE_T).length &&
    entry.transcript_chars === entry.transcript_length);
}

// Proof of work (2.10.0): the chain is the only proof. The
// legacy single-shot token (2.9.0) is eliminated — the teacher's
// decision of 2026-11-28 — so a submission carrying the old
// token fields is treated exactly like one carrying no proof:
// accepted while POW_REQUIRED is off, refused when it is on.
// solvePow below still mints genuinely valid old tokens, to
// prove they are ignored; solveChain mirrors the page's chain
// exactly (webapp js/pow.js): link i's seed is
// "chain:<audio>:<run>:<i>:<chunk hash>:<prev digest hex>".
// Since 2.11.0 the chain carries one more link, the binding
// link: its seed is the same construction with index = the
// chunk count, the transcript SHA-256 in the chunk-hash
// position and the canonical package label appended, and its
// nonce rides as the nonces array's extra final element. The
// returned digests include the binding digest last — that is
// the spent-store key.
const { createHash } = await import("node:crypto");
function lzBits(buf) {
  let n = 0;
  for (const b of buf) { if (b === 0) { n += 8; continue; } n += Math.clz32(b) - 24; break; }
  return n;
}
function solvePow(audio, tSha, runId, bucket, bits) {
  for (let nonce = 0; ; nonce++) {
    const d = createHash("sha256").update(`${audio}:${tSha}:${runId}:${bucket}:${nonce}`).digest();
    if (lzBits(d) >= bits) return String(nonce);
  }
}
const bucketNow = Math.floor(Date.now() / (30 * 60 * 1000));
const CHAIN_BITS = 12;
const CHAIN_GENESIS = "0".repeat(64);
function solveChain(audio, runId, chunkHashes, bits, pkg, transcriptSha256) {
  let prev = CHAIN_GENESIS;
  const nonces = [];
  const digests = [];
  const solve = (seed) => {
    for (let nonce = 0; ; nonce++) {
      const d = createHash("sha256").update(`${seed}:${nonce}`).digest();
      if (lzBits(d) >= bits) {
        nonces.push(String(nonce)); digests.push(d.toString("hex"));
        prev = d.toString("hex");
        return;
      }
    }
  };
  for (let i = 0; i < chunkHashes.length; i++) {
    solve(`chain:${audio}:${runId}:${i}:${chunkHashes[i]}:${prev}`);
  }
  solve(`chain:${audio}:${runId}:${chunkHashes.length}:${transcriptSha256}:${prev}:${pkg}`);
  return { chain: { count: chunkHashes.length, chunk_hashes: chunkHashes, nonces }, digests };
}
function verifyChainLocal(audio, runId, chain, bits) {
  let prev = CHAIN_GENESIS;
  for (let i = 0; i < chain.count; i++) {
    const seed = `chain:${audio}:${runId}:${i}:${chain.chunk_hashes[i]}:${prev}`;
    const d = createHash("sha256").update(`${seed}:${chain.nonces[i]}`).digest();
    if (lzBits(d) < bits) return false;
    prev = d.toString("hex");
  }
  return true;
}
const CHUNK_TEXTS = ["alpha chunk of the explanation", "bravo chunk follows on", "charlie chunk in the middle", "delta chunk at the end"];
const CHUNK_HASHES = [];
for (const t of CHUNK_TEXTS) CHUNK_HASHES.push(await sha256Hex(t));
const envPow = { ...env, POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const POW_AUDIO = "ee29".repeat(16);
const powBody = { ...jobBase, retrieval_code: "m290p001", audio_sha256: POW_AUDIO, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-P" };
r = await call("/jobs", { body: powBody, e: envPow });
check("2.10.0 pow: no proof under enforcement is refused", r.status === 400);
r = await call("/jobs", { body: { ...powBody, pow_bucket: bucketNow, pow_nonce: solvePow(POW_AUDIO, LONG_A_SHA, "run-P", bucketNow, 10) }, e: envPow });
check("2.10.0 pow: a valid legacy token is NOT a proof under enforcement (treated as no proof)",
  r.status === 400);
r = await call("/jobs", { body: { ...powBody, pow_bucket: bucketNow, pow_nonce: solvePow(POW_AUDIO, LONG_A_SHA, "run-P", bucketNow, 10) } });
check("2.10.0 pow: in the permissive phase the same token-carrying body is accepted — as a no-proof creation",
  r.status === 200 && !r.body.duplicate);
const powJob = r.body.job_id;
r = await call("/jobs", { body: { ...powBody, retrieval_code: "m290p002" }, e: envPow });
check("2.10.0 pow: a duplicate is answered before any proof work (no proof needed)",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === powJob);

// Creation ceiling: creations only, per package per day.
async function openPkg(name, text) {
  const h = await sha256Hex(text);
  await call("/admin/packages", { body: { pkg_name: name, text }, token: ADMIN });
  await rpStatus(name + " v1", { status: "trialled", trial: { completeness: 5, accuracy: 5 } });
  await rpStatus(name + " v1", { status: "open" });
  return h;
}
const CEIL_TEXT = PKG_TEXT + "\nCeiling package.\n";
const ceilHash = await openPkg("ceiling-package", CEIL_TEXT);
const envCeil = { ...env, JOB_CREATION_CEILING: "3" };
const ceilBase = { ...jobBase, pkg: "ceiling-package v1", pkg_content_sha256: ceilHash, transcript: LONG_A, transcript_sha256: LONG_A_SHA };
for (let i = 1; i <= 3; i++) {
  r = await call("/jobs", { body: { ...ceilBase, retrieval_code: "ceil000" + i, audio_sha256: ("c" + i).repeat(32) }, e: envCeil });
  check("2.9.0 ceiling: creation " + i + " of 3 succeeds", r.status === 200 && !r.body.duplicate);
}
r = await call("/jobs", { body: { ...ceilBase, retrieval_code: "ceil0009", audio_sha256: "c9".repeat(32) }, e: envCeil });
check("2.9.0 ceiling: the fourth creation is refused in plain language",
  r.status === 429 && /limit/.test(r.body.error || ""));
r = await call("/jobs", { body: { ...ceilBase, retrieval_code: "ceil0010", audio_sha256: "c1".repeat(32) }, e: envCeil });
check("2.9.0 ceiling: a duplicate response does not consume the ceiling (still answered as a duplicate)",
  r.status === 200 && r.body.duplicate === true);
// A refused proof does not consume the ceiling either.
const CEIL2_TEXT = PKG_TEXT + "\nCeiling proof package.\n";
const ceil2Hash = await openPkg("ceiling-proof-package", CEIL2_TEXT);
const envCeilPow = { ...env, JOB_CREATION_CEILING: "1", POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const ceil2Base = { ...jobBase, pkg: "ceiling-proof-package v1", pkg_content_sha256: ceil2Hash, transcript: LONG_A, transcript_sha256: LONG_A_SHA, audio_sha256: "d1".repeat(32) };
r = await call("/jobs", { body: { ...ceil2Base, retrieval_code: "ctok0001" }, e: envCeilPow });
check("2.10.0 ceiling: a proof-less creation under enforcement is refused", r.status === 400);
r = await call("/jobs", { body: { ...ceil2Base, retrieval_code: "ctok0002", pow_chain: solveChain("d1".repeat(32), "", CHUNK_HASHES, CHAIN_BITS, "ceiling-proof-package v1", LONG_A_SHA).chain }, e: envCeilPow });
check("2.10.0 ceiling: the refused proof did not consume the ceiling — a valid creation still lands",
  r.status === 200 && !r.body.duplicate);

// Proof of work, chain form (2.10.0), under an enforcing env.
// The solver and verifier are defined in the proof section
// above.
const envChain = { ...env, POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const CHAIN_AUDIO = "c210".repeat(16);
const chainBody = { ...jobBase, audio_sha256: CHAIN_AUDIO, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-C" };
r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100001" }, e: envChain });
check("2.10.0 chain: no proof under enforcement is refused", r.status === 400);
const goodChain = solveChain(CHAIN_AUDIO, "run-C", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100002", pow_chain: goodChain.chain }, e: envChain });
check("2.10.0 chain: a valid chain creates the job", r.status === 200 && !r.body.duplicate);
// An invalid link: a chain solved for a fresh audio, with the
// nonce at position 1 replaced by one that does not meet the
// difficulty for its seed (chosen, and the whole chain confirmed
// invalid, with the test's own verifier before submitting). A
// fresh audio carries the submission past dedup, so the refusal
// is the chain verification's own.
{
  const invAudio = "c211".repeat(16);
  const solved = solveChain(invAudio, "run-C", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
  const seed1 = `chain:${invAudio}:run-C:1:${CHUNK_HASHES[1]}:${solved.digests[0]}`;
  let bad = "0";
  for (let n = 0; ; n++) {
    const d = createHash("sha256").update(`${seed1}:${n}`).digest();
    if (lzBits(d) < CHAIN_BITS && String(n) !== solved.chain.nonces[1]) { bad = String(n); break; }
  }
  const broken = { ...solved.chain, nonces: [...solved.chain.nonces] };
  broken.nonces[1] = bad;
  if (verifyChainLocal(invAudio, "run-C", broken, CHAIN_BITS)) throw new Error("test setup: mutated chain still verifies");
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100003", audio_sha256: invAudio, pow_chain: broken }, e: envChain });
  check("2.10.0 chain: an invalid link is refused", r.status === 400);
}
// A broken chain: a chain solved for a fresh audio, with one
// chunk hash replaced — every later link's seed shifts, and the
// presented nonces no longer verify.
{
  const brkAudio = "c212".repeat(16);
  const solved = solveChain(brkAudio, "run-C", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
  const broken = { ...solved.chain, chunk_hashes: [...CHUNK_HASHES] };
  let k = 0;
  do {
    broken.chunk_hashes[1] = await sha256Hex("a different chunk text " + k++);
  } while (verifyChainLocal(brkAudio, "run-C", broken, CHAIN_BITS));
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100004", audio_sha256: brkAudio, pow_chain: broken }, e: envChain });
  check("2.10.0 chain: a broken chain (chunk hash replaced) is refused", r.status === 400);
}
// A malformed shape: the count disagrees with the arrays.
r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100005", audio_sha256: "c213".repeat(16), pow_chain: { count: 3, chunk_hashes: CHUNK_HASHES, nonces: goodChain.chain.nonces } }, e: envChain });
check("2.10.0 chain: a malformed chain (count mismatch) is refused", r.status === 400);
// Per-chunk difficulty is enforced: a chain whose first link
// meets exactly 12 bits does not pass a 14-bit deployment.
{
  const envChain14 = { ...env, POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: "14" };
  let prev = CHAIN_GENESIS;
  const nonces = [];
  for (let i = 0; i < CHUNK_HASHES.length; i++) {
    const seed = `chain:${CHAIN_AUDIO}:run-C14:${i}:${CHUNK_HASHES[i]}:${prev}`;
    const want = i === 0 ? (d) => lzBits(d) === CHAIN_BITS : (d) => lzBits(d) >= 14;
    for (let nonce = 0; ; nonce++) {
      const d = createHash("sha256").update(`${seed}:${nonce}`).digest();
      if (want(d)) { nonces.push(String(nonce)); prev = d.toString("hex"); break; }
    }
  }
  // The binding nonce (2.11.0) is solved properly at 14 bits,
  // so the refusal below is the weak first link's own.
  const bindSeed = `chain:${CHAIN_AUDIO}:run-C14:${CHUNK_HASHES.length}:${LONG_A_SHA}:${prev}:test-package v1`;
  for (let nonce = 0; ; nonce++) {
    const d = createHash("sha256").update(`${bindSeed}:${nonce}`).digest();
    if (lzBits(d) >= 14) { nonces.push(String(nonce)); break; }
  }
  const weak = { count: CHUNK_HASHES.length, chunk_hashes: CHUNK_HASHES, nonces };
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100006", audio_sha256: "c214".repeat(16), run_id: "run-C14", pow_chain: weak }, e: envChain14 });
  check("2.10.0 chain: a link below the per-chunk difficulty is refused", r.status === 400);
}
// The legacy token fields are not read at all (2.10.0): a valid
// chain carrying them creates on the chain; an invalid chain
// carrying a valid token is refused — the token does not rescue
// it; and a valid token alone under enforcement is refused,
// exactly like no proof (also covered in the proof section
// above, in both phases).
{
  const bothAudio = "c215".repeat(16);
  const ch = solveChain(bothAudio, "run-B", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100007", audio_sha256: bothAudio, run_id: "run-B", pow_chain: ch.chain, pow_bucket: bucketNow, pow_nonce: "0" }, e: envChain });
  check("2.10.0 legacy: a valid chain with token fields riding creates the job (fields ignored)", r.status === 200 && !r.body.duplicate);
  const bothAudio2 = "c216".repeat(16);
  const badChain = { ...solveChain(bothAudio2, "run-B2", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA).chain, nonces: ["0", "0", "0", "0", "0"] };
  const goodNonce = solvePow(bothAudio2, LONG_A_SHA, "run-B2", bucketNow, 10);
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100008", audio_sha256: bothAudio2, run_id: "run-B2", pow_chain: badChain, pow_bucket: bucketNow, pow_nonce: goodNonce }, e: envChain });
  check("2.10.0 legacy: an invalid chain with a valid token is refused (the token is not a proof)", r.status === 400);
  const legacyAudio = "c217".repeat(16);
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100010", audio_sha256: legacyAudio, run_id: "run-L", pow_bucket: bucketNow, pow_nonce: solvePow(legacyAudio, LONG_A_SHA, "run-L", bucketNow, 10) }, e: envChain });
  check("2.10.0 legacy: a legacy token alone is refused under enforcement (treated as no proof)", r.status === 400);
}
// Replay: a chain is single-use. Its second presentation — under
// a different package, where dedup cannot answer — is refused by
// the spent store, and no job is created.
const CHAIN_PKG_TEXT = PKG_TEXT + "\nChain package.\n";
const chainPkgHash = await openPkg("chain-package", CHAIN_PKG_TEXT);
const replayChain = solveChain(CHAIN_AUDIO, "run-R", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100011", run_id: "run-R", pow_chain: replayChain.chain }, e: envChain });
check("2.10.0 chain: first use of the replay-test chain creates its job", r.status === 200 && !r.body.duplicate);
check("2.11.0 chain: the spent store holds the chain's binding digest under the sentinel bucket",
  db._tables.spent_tokens.some((row) => row.token_key === replayChain.digests[replayChain.digests.length - 1] && row.bucket === 999999999999));
r = await call("/jobs", { body: { ...jobBase, pkg: "chain-package v1", pkg_content_sha256: chainPkgHash, retrieval_code: "c2100012", audio_sha256: CHAIN_AUDIO, transcript: LONG_B, transcript_sha256: LONG_B_SHA, run_id: "run-R", pow_chain: replayChain.chain }, e: envChain });
check("2.10.0 chain: a spent chain cannot be replayed under another package", r.status === 400);
check("2.10.0 chain: the refused replay created no job",
  !db._tables.jobs.some((j) => j.pkg === "chain-package v1"));
// A duplicate presentation does not consume the chain: dedup
// answers first, and the same chain then creates a genuinely new
// job under another package.
{
  const envDup = { ...env, POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
  const dupAudio = "c218".repeat(16);
  const first = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100013", audio_sha256: dupAudio, run_id: "run-D" }, e: envDup });
  check("2.10.0 chain setup: tokenless creation in the permissive phase", first.status === 200 && !first.body.duplicate);
  const dupChain = solveChain(dupAudio, "run-D", CHUNK_HASHES, CHAIN_BITS, "chain-package v1", LONG_A_SHA);
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "c2100013", audio_sha256: dupAudio, run_id: "run-D", pow_chain: dupChain.chain }, e: envDup });
  check("2.10.0 chain: a duplicate is answered before any chain work", r.status === 200 && r.body.duplicate === true && r.body.job_id === first.body.job_id);
  r = await call("/jobs", { body: { ...jobBase, pkg: "chain-package v1", pkg_content_sha256: chainPkgHash, retrieval_code: "c2100014", audio_sha256: dupAudio, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-D", pow_chain: dupChain.chain }, e: envDup });
  check("2.10.0 chain: the duplicate presentation left the chain unspent — it creates under another package", r.status === 200 && !r.body.duplicate);
}

// ------------------------------------------------------- 2.11.0
// The 2026-11-28 fresh-review fixes: the chain binding link,
// duplicate-resubmission fingerprint persistence, canonical
// package identity, and the creation order (a ceiling refusal
// or a failed INSERT leaves the chain unspent and the ceiling
// unconsumed).

// --- Binding link: the chain is bound to the package and the
// graded transcript.
const envBind = { ...env, POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const BIND_AUDIO = "b211".repeat(16);
const boundChain = solveChain(BIND_AUDIO, "run-BIND", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
r = await call("/jobs", { body: { ...chainBody, retrieval_code: "b2110001", audio_sha256: BIND_AUDIO, run_id: "run-BIND", pow_chain: boundChain.chain }, e: envBind });
check("2.11.0 binding: a correctly bound chain creates the job", r.status === 200 && !r.body.duplicate);
check("2.11.0 binding: the spent key is the binding digest (2.14.1, audit H2: the final chunk digest is spent too — before, only the binding digest was recorded, leaving the chunk links reusable)",
  db._tables.spent_tokens.some((row) => row.token_key === boundChain.digests[boundChain.digests.length - 1]) &&
  db._tables.spent_tokens.some((row) => row.token_key === boundChain.digests[boundChain.digests.length - 2]));
r = await call("/jobs", { body: { ...jobBase, pkg: "chain-package v1", pkg_content_sha256: chainPkgHash, retrieval_code: "b2110002", audio_sha256: BIND_AUDIO, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-BIND", pow_chain: boundChain.chain }, e: envBind });
check("2.11.0 binding: the same chain presented under a different package is refused", r.status === 400);
r = await call("/jobs", { body: { ...chainBody, retrieval_code: "b2110003", audio_sha256: BIND_AUDIO, transcript: LONG_B, transcript_sha256: LONG_B_SHA, run_id: "run-BIND", pow_chain: boundChain.chain }, e: envBind });
check("2.11.0 binding: the same chain presented with a different transcript is refused", r.status === 400);
{
  const nbSolved = solveChain("b212".repeat(16), "run-BIND", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
  const unbound = { ...nbSolved.chain, nonces: nbSolved.chain.nonces.slice(0, CHUNK_HASHES.length) };
  r = await call("/jobs", { body: { ...chainBody, retrieval_code: "b2110004", audio_sha256: "b212".repeat(16), run_id: "run-BIND", pow_chain: unbound }, e: envBind });
  check("2.11.0 binding: a chain without the binding nonce is refused", r.status === 400);
}

// --- Binding under latest-open resolution (2.13.0, P1): the
// latest-package link names v1 (closed; v3 is the newest open
// version — see the 2.13.0 section above). A chain bound to the
// NAMED label is accepted, and so is a chain bound to the
// RESOLVED label; both jobs are created under v3.
{
  const lbBase = { ...jobBase, pkg: "latest-package v1", pkg_content_sha256: lpHash1, transcript: LONG_A, transcript_sha256: LONG_A_SHA };
  const namedAudio = "1b13".repeat(16);
  const namedChain = solveChain(namedAudio, "run-LB1", CHUNK_HASHES, CHAIN_BITS, "latest-package v1", LONG_A_SHA);
  r = await call("/jobs", { body: { ...lbBase, retrieval_code: "lb130001", audio_sha256: namedAudio, run_id: "run-LB1", pow_chain: namedChain.chain }, e: envBind });
  check("2.13.0 chain: a chain bound to the NAMED label creates the job under the latest open version (P1)",
    r.status === 200 && !r.body.duplicate && r.body.pkg === "latest-package v3");
  const resolvedAudio = "2b13".repeat(16);
  const resolvedChain = solveChain(resolvedAudio, "run-LB2", CHUNK_HASHES, CHAIN_BITS, "latest-package v3", LONG_A_SHA);
  r = await call("/jobs", { body: { ...lbBase, retrieval_code: "lb130002", audio_sha256: resolvedAudio, run_id: "run-LB2", pow_chain: resolvedChain.chain }, e: envBind });
  check("2.13.0 chain: a chain bound to the RESOLVED label creates the job under the latest open version (P1)",
    r.status === 200 && !r.body.duplicate && r.body.pkg === "latest-package v3");
  const otherAudio = "3b13".repeat(16);
  const otherChain = solveChain(otherAudio, "run-LB3", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
  r = await call("/jobs", { body: { ...lbBase, retrieval_code: "lb130003", audio_sha256: otherAudio, run_id: "run-LB3", pow_chain: otherChain.chain }, e: envBind });
  check("2.13.0 chain: a chain bound to a different package name is still refused",
    r.status === 400);
}

// --- Duplicate resubmission: a valid fingerprint the stored
// job lacks is persisted onto it; one it holds is kept.
const FP_D64 = fpBase64(FP_D);
const FP_E64 = fpBase64(FP_E);
const FP_F64 = fpBase64(FP_F);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "fp2110001", audio_sha256: "f211".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-FP1" } });
check("2.11.0 fingerprint setup: job without a fingerprint created", r.status === 200 && !r.body.duplicate);
const fpJob = r.body.job_id;
check("2.11.0 fingerprint setup: the stored job holds no fingerprint",
  db._tables.jobs.find((j) => j.job_id === fpJob).chromaprint == null);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "fp2110002", audio_sha256: "f211".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-FP1", chromaprint: FP_D64 } });
check("2.11.0 fingerprint: the resubmission is answered as a duplicate of the same job",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === fpJob);
check("2.11.0 fingerprint: the duplicate's valid fingerprint is persisted onto the stored job",
  db._tables.jobs.find((j) => j.job_id === fpJob).chromaprint === FP_D64);
await call("/grading/claim", { token: GRADING, body: { job_id: fpJob } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: fpJob, claimed_at: claimAt(fpJob), completeness: 5, accuracy: 5, critique: "Fingerprint persistence grade." },
});
check("2.11.0 fingerprint setup: job graded", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "fp2110001" } });
const fpPersistHash = await sha256HexBytes(Buffer.from(FP_D64, "base64"));
check("2.11.0 fingerprint: grading signs the persisted fingerprint, not \"none\"",
  r.status === 200 && r.body.result && r.body.result.chromaprint_sha256 === fpPersistHash &&
  r.body.chromaprint === FP_D64);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "fp2110003", audio_sha256: "f212".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-FP2", chromaprint: FP_E64 } });
const fpJob2 = r.body.job_id;
check("2.11.0 fingerprint setup: job with a fingerprint created", r.status === 200 && !!fpJob2);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "fp2110004", audio_sha256: "f212".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-FP2", chromaprint: FP_F64 } });
check("2.11.0 fingerprint: a duplicate carrying a different fingerprint is still a duplicate",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === fpJob2);
check("2.11.0 fingerprint: the stored fingerprint is kept untouched",
  db._tables.jobs.find((j) => j.job_id === fpJob2).chromaprint === FP_E64);

// --- Canonical package identity: "v01" is "v1" end to end.
const RESP_TEXT = PKG_TEXT + "\nRespell package.\n";
const respHash = await openPkg("respell-package", RESP_TEXT);
r = await call("/jobs", { body: { ...jobBase, pkg: "respell-package v01", pkg_content_sha256: respHash, retrieval_code: "rsp211001", audio_sha256: "a211".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-RSP" } });
check("2.11.0 respell: creation under the v01 spelling succeeds under the canonical label",
  r.status === 200 && !r.body.duplicate && r.body.pkg === "respell-package v1");
const respJob = r.body.job_id;
check("2.11.0 respell: the job row is stored under the canonical label",
  db._tables.jobs.find((j) => j.job_id === respJob).pkg === "respell-package v1");
r = await call("/jobs", { body: { ...jobBase, pkg: "respell-package v1", pkg_content_sha256: respHash, retrieval_code: "rsp211002", audio_sha256: "a211".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-RSP" } });
check("2.11.0 respell: a byte-identical resubmission under the v1 spelling is a duplicate of the v01 job",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === respJob);
r = await call("/jobs/status", { body: { pkg: "respell-package v01", retrieval_code: "rsp211001" } });
check("2.11.0 respell: the code retrieves the job under the v01 spelling",
  r.status === 200 && r.body.status === "queued");
const respStatusV01 = r.body;
r = await call("/jobs/status", { body: { pkg: "respell-package v1", retrieval_code: "rsp211001" } });
check("2.11.0 respell: the same code under the v1 spelling retrieves the same job",
  r.status === 200 && r.body.status === respStatusV01.status &&
  r.body.expires_at === respStatusV01.expires_at &&
  r.body.queue_ahead === respStatusV01.queue_ahead);
r = await call("/jobs/status", { body: { pkg: "respell-package v01", retrieval_code: "rsp211999" } });
check("2.11.0 respell: a wrong code under the v01 spelling is still refused", r.status === 403);
const RESPC_TEXT = PKG_TEXT + "\nRespell ceiling package.\n";
const respcHash = await openPkg("respell-ceiling-package", RESPC_TEXT);
const envRespc = { ...env, JOB_CREATION_CEILING: "1" };
r = await call("/jobs", { body: { ...jobBase, pkg: "respell-ceiling-package v01", pkg_content_sha256: respcHash, retrieval_code: "rsp211003", audio_sha256: "a212".repeat(16) }, e: envRespc });
check("2.11.0 respell ceiling setup: first creation under the v01 spelling succeeds",
  r.status === 200 && !r.body.duplicate);
r = await call("/jobs", { body: { ...jobBase, pkg: "respell-ceiling-package v1", pkg_content_sha256: respcHash, retrieval_code: "rsp211004", audio_sha256: "a213".repeat(16) }, e: envRespc });
check("2.11.0 respell: the daily ceiling bucket is shared across spellings", r.status === 429);

// --- Creation order (a): a ceiling refusal leaves the chain
// unspent and the ceiling unconsumed; the same transcription
// retried the next day succeeds.
const ORD_TEXT = PKG_TEXT + "\nOrder ceiling package.\n";
const ordHash = await openPkg("order-ceiling-package", ORD_TEXT);
const envOrd = { ...env, JOB_CREATION_CEILING: "1", POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const ordBase = { ...jobBase, pkg: "order-ceiling-package v1", pkg_content_sha256: ordHash, transcript: LONG_A, transcript_sha256: LONG_A_SHA };
const ordChainA = solveChain("0a11".repeat(16), "run-OA", CHUNK_HASHES, CHAIN_BITS, "order-ceiling-package v1", LONG_A_SHA);
r = await call("/jobs", { body: { ...ordBase, retrieval_code: "ord211001", audio_sha256: "0a11".repeat(16), run_id: "run-OA", pow_chain: ordChainA.chain }, e: envOrd });
check("2.11.0 order setup: first creation lands and fills the ceiling", r.status === 200 && !r.body.duplicate);
const ordChainB = solveChain("0b11".repeat(16), "run-OB", CHUNK_HASHES, CHAIN_BITS, "order-ceiling-package v1", LONG_A_SHA);
const ordBKey = ordChainB.digests[ordChainB.digests.length - 1];
r = await call("/jobs", { body: { ...ordBase, retrieval_code: "ord211002", audio_sha256: "0b11".repeat(16), run_id: "run-OB", pow_chain: ordChainB.chain }, e: envOrd });
check("2.11.0 order: the second creation is refused at the ceiling", r.status === 429);
check("2.11.0 order: the ceiling refusal left the chain unspent",
  !db._tables.spent_tokens.some((row) => row.token_key === ordBKey));
check("2.11.0 order: the ceiling refusal consumed nothing and created no job",
  db._tables.job_creation_counts.find((c) => c.pkg === "order-ceiling-package v1").n === 1 &&
  !db._tables.jobs.some((j) => j.audio_sha256 === "0b11".repeat(16)));
// The day rolls over: today's count row is gone (the sweep
// deletes rows older than 31 days; a new day simply has no row
// yet). The same transcription, chain and code now succeed.
db._tables.job_creation_counts = db._tables.job_creation_counts.filter((c) => c.pkg !== "order-ceiling-package v1");
r = await call("/jobs", { body: { ...ordBase, retrieval_code: "ord211002", audio_sha256: "0b11".repeat(16), run_id: "run-OB", pow_chain: ordChainB.chain }, e: envOrd });
check("2.11.0 order: retried the next day, the same chain creates the job",
  r.status === 200 && !r.body.duplicate);
check("2.11.0 order: the retry spent the chain exactly once and counted once",
  db._tables.spent_tokens.filter((row) => row.token_key === ordBKey).length === 1 &&
  db._tables.job_creation_counts.find((c) => c.pkg === "order-ceiling-package v1").n === 1);

// --- Creation order (b): a failed INSERT leaves the chain
// unspent and the ceiling unconsumed.
const ORDI_TEXT = PKG_TEXT + "\nOrder insert package.\n";
const ordiHash = await openPkg("order-insert-package", ORDI_TEXT);
const envOrdi = { ...env, POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const ordiChain = solveChain("0c11".repeat(16), "run-OI", CHUNK_HASHES, CHAIN_BITS, "order-insert-package v1", LONG_A_SHA);
const ordiKey = ordiChain.digests[ordiChain.digests.length - 1];
const ordiBody = { ...jobBase, pkg: "order-insert-package v1", pkg_content_sha256: ordiHash, retrieval_code: "ord211003", audio_sha256: "0c11".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-OI", pow_chain: ordiChain.chain };
const origPrepare = db.prepare;
db.prepare = (sql) => {
  const stmt = origPrepare(sql);
  if (/^INSERT INTO jobs \(/.test(sql)) {
    return { bind: () => ({
      run: async () => { throw new Error("simulated INSERT failure"); },
      first: async () => null,
      all: async () => ({ results: [] }),
    }) };
  }
  return stmt;
};
r = await call("/jobs", { body: ordiBody, e: envOrdi });
db.prepare = origPrepare;
check("2.11.0 order: a failed INSERT refuses the creation (2.14.1, audit H5: a non-UNIQUE INSERT error is a 500, not a false 409)", r.status === 500);
check("2.11.0 order: the failed INSERT left the chain unspent, the ceiling unconsumed and no job behind",
  !db._tables.spent_tokens.some((row) => row.token_key === ordiKey) &&
  !db._tables.job_creation_counts.some((c) => c.pkg === "order-insert-package v1") &&
  !db._tables.jobs.some((j) => j.audio_sha256 === "0c11".repeat(16)));
r = await call("/jobs", { body: ordiBody, e: envOrdi });
check("2.11.0 order: the same submission succeeds once the INSERT works again",
  r.status === 200 && !r.body.duplicate);
check("2.11.0 order: the successful retry spent and counted exactly once",
  db._tables.spent_tokens.filter((row) => row.token_key === ordiKey).length === 1 &&
  db._tables.job_creation_counts.find((c) => c.pkg === "order-insert-package v1").n === 1);

// --- Creation order: when the spend itself fails after the
// INSERT (the chain was spent by an earlier creation whose job
// has since expired), the just-created job is rolled back and
// nothing is consumed.
const ORDE_TEXT = PKG_TEXT + "\nOrder expire package.\n";
const ordeHash = await openPkg("order-expire-package", ORDE_TEXT);
const envOrde = { ...env, POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const ordeChain = solveChain("0d11".repeat(16), "run-OE", CHUNK_HASHES, CHAIN_BITS, "order-expire-package v1", LONG_A_SHA);
const ordeBody = { ...jobBase, pkg: "order-expire-package v1", pkg_content_sha256: ordeHash, audio_sha256: "0d11".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-OE", pow_chain: ordeChain.chain };
r = await call("/jobs", { body: { ...ordeBody, retrieval_code: "ord211004" }, e: envOrde });
check("2.11.0 order setup: creation spends its chain", r.status === 200 && !r.body.duplicate);
const ordeJobRow = db._tables.jobs.find((j) => j.job_id === r.body.job_id);
ordeJobRow.status = "expired"; ordeJobRow.transcript = null; // as the sweep leaves an expired job
r = await call("/jobs", { body: { ...ordeBody, retrieval_code: "ord211005" }, e: envOrde });
check("2.11.0 order: resubmission of an expired job's transcription is refused — its chain stands spent",
  r.status === 400);
check("2.11.0 order: the refused resubmission left no new job and consumed no ceiling",
  !db._tables.jobs.some((j) => j.audio_sha256 === "0d11".repeat(16) && j.status !== "expired") &&
  db._tables.job_creation_counts.find((c) => c.pkg === "order-expire-package v1").n === 1);

// Two finals for one recording, and the status injection flags.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290f001", audio_sha256: "e929".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-F1" } });
const finA = r.body.job_id;
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "m290f002", audio_sha256: "e929".repeat(16), transcript: LONG_B, transcript_sha256: LONG_B_SHA, run_id: "run-F2" } });
const finB = r.body.job_id;
check("2.9.0 finals setup: two jobs for one recording created", !!finA && !!finB && finA !== finB);
for (const [id, code] of [[finA, "m290f001"], [finB, "m290f002"]]) {
  await call("/grading/claim", { token: GRADING, body: { job_id: id } });
  const flags = id === finA ? [{ pattern: "award_marks", at_s: 12 }] : [];
  const rr = await call("/grading/result", {
    token: GRADING,
    body: { job_id: id, claimed_at: claimAt(id), completeness: 4, accuracy: 4, critique: "Finals test grade.", injection_flags: flags },
  });
  check("2.9.0 finals setup: job graded", rr.status === 200 && rr.body.ok === true);
  const rf = await call("/jobs/finalize", { body: { pkg: "test-package v1", retrieval_code: code } });
  check("2.9.0: finalize succeeds for each of two jobs for one recording",
    rf.status === 200 && rf.body.ok === true);
}
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "m290f001" } });
check("2.9.0: status carries the grader's injection flags at the top level, not in the bundle",
  r.status === 200 && Array.isArray(r.body.injection_flags) &&
  r.body.injection_flags.length === 1 &&
  r.body.injection_flags[0].pattern === "award_marks" &&
  !("injection_flags" in r.body.result));

// ------------------------------------------------------- Wave 1: C2, C3, C5
// C3: claim and result for an unknown job_id return 404, not a
// 500 from dereferencing the null findJobDb result.
r = await call("/grading/claim", { token: GRADING, body: { job_id: "no-such-job-c3" } });
check("C3: claim for an unknown job_id returns 404, not 500",
  r.status === 404 && r.body.error === "unknown job");
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: "no-such-job-c3", claimed_at: "2026-01-01T00:00:00.000Z", completeness: 4, accuracy: 4, critique: "Unknown job grade." },
});
check("C3: result for an unknown job_id returns 404, not 500",
  r.status === 404 && r.body.error === "unknown job");

// C2: the D1 shim enforces the schema.sql column lists, so a
// statement naming a dropped column throws here instead of
// failing on a freshly provisioned database.
{
  let threw = false;
  try {
    await db.prepare("INSERT INTO jobs (job_id, retrieval_name) VALUES (?, ?)")
      .bind("c2-bogus", "").run();
  } catch { threw = true; }
  check("C2: the D1 shim rejects an INSERT naming a column schema.sql dropped", threw);
  threw = false;
  try {
    await db.prepare("UPDATE jobs SET youtube_status = ? WHERE job_id = ?")
      .bind("none", "c2-bogus").run();
  } catch { threw = true; }
  check("C2: the D1 shim rejects an UPDATE naming a column schema.sql dropped", threw);
}

// C5: grading with non-empty injection flags signs their hash
// into the bundle; the receipt verifies, tampering with the hash
// fails, and a bundle signed in the pre-upgrade form (no
// injection_flags_sha256 field) still verifies.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "c5flags001", audio_sha256: "5c".repeat(32), run_id: "run-C5" } });
check("C5 setup: job created", r.status === 200 && !r.body.duplicate);
const c5Job = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: c5Job } });
const c5Flags = [{ pattern: "award_marks", at_s: 65 }];
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: c5Job, claimed_at: claimAt(c5Job), completeness: 4, accuracy: 4, critique: "C5 flags grade.", injection_flags: c5Flags },
});
check("C5 setup: job graded with non-empty injection flags", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "c5flags001" } });
const c5Bundle = r.body.result;
const c5Hash = await sha256Hex(JSON.stringify(c5Flags));
check("C5: the graded bundle carries injection_flags_sha256 of the grader's flags",
  !!c5Bundle && c5Bundle.injection_flags_sha256 === c5Hash);
r = await call("/verify-grade", { body: c5Bundle });
check("C5: a bundle with non-empty injection flags verifies via /verify-grade",
  r.status === 200 && r.body.valid === true);
r = await call("/verify-grade", { body: { ...c5Bundle, injection_flags_sha256: "0".repeat(64) } });
check("C5: a tampered injection_flags_sha256 is rejected",
  r.status === 200 && r.body.valid === false);
r = await call("/verify-grade", { body: { ...c5Bundle, injection_flags_sha256: "none" } });
check("C5: injection_flags_sha256 replaced by none is rejected",
  r.status === 200 && r.body.valid === false);
r = await call("/verify-grade", { body: { ...c5Bundle, injection_flags_sha256: "not-a-hash" } });
check("C5: a malformed injection_flags_sha256 is a 400", r.status === 400);
{
  const preBundle = {
    v: 2,
    job_id: "pre-c5-job",
    audio_sha256: "2b".repeat(32),
    transcript_sha256: TRANS_SHA,
    pkg: "test-package v1",
    pkg_content_sha256: pkgHash1,
    completeness: 3,
    accuracy: 4,
    critique_sha256: await sha256Hex("Pre-C5 critique."),
    youtube_video_sha256: "none",
    chromaprint_sha256: "none",
    t: "2026-12-01T00:00:00.000Z",
  };
  const preCanonical = [
    "2", preBundle.job_id, preBundle.audio_sha256,
    preBundle.transcript_sha256, preBundle.pkg,
    preBundle.pkg_content_sha256, "3", "4",
    preBundle.critique_sha256, "none", "none", preBundle.t,
  ].join("\n");
  preBundle.receipt = await hmacB64u(env.SIGNING_SECRET, preCanonical);
  const rr = await call("/verify-grade", { body: preBundle });
  check("C5: a bundle signed in the pre-upgrade form (no injection_flags_sha256) still verifies",
    rr.status === 200 && rr.body.valid === true);
}

// ------------------------------------------------------- Wave 2A: H1–H5
// Helpers: a job (or a spent key) may live in either database.
const jobRowAny = (id) =>
  db._tables.jobs.find((j) => j.job_id === id) ||
  db2._tables.jobs.find((j) => j.job_id === id);
const spentCountAny = (key) =>
  db._tables.spent_tokens.filter((row) => row.token_key === key).length +
  db2._tables.spent_tokens.filter((row) => row.token_key === key).length;

// H1: a chain shorter than the canonical transcript does not
// verify, however well solved; a chain covering every line does.
const H1_T5 = [
  "[00:00] alpha chunk of the explanation",
  "[00:25] bravo chunk follows on from there",
  "[00:50] charlie chunk in the middle here",
  "[01:15] delta chunk at the end now",
  "[01:40] echo chunk finishes the talk",
].join("\n");
const H1_T5_SHA = await sha256Hex(H1_T5);
const H1_AUDIO = "a141".repeat(16);
const h1Body = { ...jobBase, audio_sha256: H1_AUDIO, transcript: H1_T5, transcript_sha256: H1_T5_SHA, run_id: "run-H1" };
const h1Short = solveChain(H1_AUDIO, "run-H1", CHUNK_HASHES, CHAIN_BITS, "test-package v1", H1_T5_SHA);
r = await call("/jobs", { body: { ...h1Body, retrieval_code: "h1410001", pow_chain: h1Short.chain }, e: envChain });
check("H1: a validly solved 4-link chain for a 5-line transcript is refused under POW_REQUIRED=1",
  r.status === 400);
const H1_HASHES5 = [...CHUNK_HASHES, await sha256Hex("echo chunk finishes the talk")];
const h1Full = solveChain(H1_AUDIO, "run-H1", H1_HASHES5, CHAIN_BITS, "test-package v1", H1_T5_SHA);
r = await call("/jobs", { body: { ...h1Body, retrieval_code: "h1410002", pow_chain: h1Full.chain }, e: envChain });
check("H1: an honest 5-link chain covering the 5-line transcript creates the job under POW_REQUIRED=1",
  r.status === 200 && !r.body.duplicate);

// H2: both digests are spent, and re-solving only the cheap
// binding link over the same solved chunks (for a different
// transcript) is refused — the chunk links are spent too.
const H2_AUDIO = "b141".repeat(16);
const h2Chain = solveChain(H2_AUDIO, "run-H2", CHUNK_HASHES, CHAIN_BITS, "test-package v1", LONG_A_SHA);
const h2ChunkKey = h2Chain.digests[h2Chain.digests.length - 2];
const h2BindKey = h2Chain.digests[h2Chain.digests.length - 1];
r = await call("/jobs", { body: { ...jobBase, audio_sha256: H2_AUDIO, transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-H2", retrieval_code: "h2410001", pow_chain: h2Chain.chain }, e: envChain });
check("H2 setup: the original chain creates its job", r.status === 200 && !r.body.duplicate);
check("H2: the spend records the binding digest and the final chunk digest",
  spentCountAny(h2BindKey) === 1 && spentCountAny(h2ChunkKey) === 1);
let h2BindNonce = null;
for (let n = 0; ; n++) {
  const d = createHash("sha256").update(`chain:${H2_AUDIO}:run-H2:4:${LONG_B_SHA}:${h2ChunkKey}:test-package v1:${n}`).digest();
  if (lzBits(d) >= CHAIN_BITS) { h2BindNonce = String(n); break; }
}
const h2Rebound = { count: 4, chunk_hashes: CHUNK_HASHES, nonces: [...h2Chain.chain.nonces.slice(0, 4), h2BindNonce] };
r = await call("/jobs", { body: { ...jobBase, audio_sha256: H2_AUDIO, transcript: LONG_B, transcript_sha256: LONG_B_SHA, run_id: "run-H2", retrieval_code: "h2410002", pow_chain: h2Rebound }, e: envChain });
check("H2: a fresh binding link over already-spent chunk links is refused as already spent",
  r.status === 400);

// H2 invariant (the 2.11.0 order, kept): a creation refused at
// the ceiling — after its chain verified — leaves BOTH keys
// unspent, and the same chain then retries cleanly.
const W2C_TEXT = PKG_TEXT + "\nWave 2A ceiling package.\n";
const w2cHash = await openPkg("wave2a-ceiling-package", W2C_TEXT);
const envW2c = { ...env, JOB_CREATION_CEILING: "1", POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: String(CHAIN_BITS) };
const w2cBase = { ...jobBase, pkg: "wave2a-ceiling-package v1", pkg_content_sha256: w2cHash, transcript: LONG_A, transcript_sha256: LONG_A_SHA };
const w2cChainA = solveChain("c141".repeat(16), "run-W2A", CHUNK_HASHES, CHAIN_BITS, "wave2a-ceiling-package v1", LONG_A_SHA);
r = await call("/jobs", { body: { ...w2cBase, retrieval_code: "h2410003", audio_sha256: "c141".repeat(16), run_id: "run-W2A", pow_chain: w2cChainA.chain }, e: envW2c });
check("H2 retry setup: the first creation lands and fills the ceiling", r.status === 200 && !r.body.duplicate);
const w2cChainB = solveChain("c142".repeat(16), "run-W2B", CHUNK_HASHES, CHAIN_BITS, "wave2a-ceiling-package v1", LONG_A_SHA);
const w2cBChunk = w2cChainB.digests[w2cChainB.digests.length - 2];
const w2cBBind = w2cChainB.digests[w2cChainB.digests.length - 1];
r = await call("/jobs", { body: { ...w2cBase, retrieval_code: "h2410004", audio_sha256: "c142".repeat(16), run_id: "run-W2B", pow_chain: w2cChainB.chain }, e: envW2c });
check("H2 retry: the second creation is refused at the ceiling", r.status === 429);
check("H2 retry: the ceiling refusal left both of the chain's keys unspent",
  spentCountAny(w2cBBind) === 0 && spentCountAny(w2cBChunk) === 0);
for (const d of [db, db2]) {
  d._tables.job_creation_counts = d._tables.job_creation_counts.filter((c) => c.pkg !== "wave2a-ceiling-package v1");
}
r = await call("/jobs", { body: { ...w2cBase, retrieval_code: "h2410004", audio_sha256: "c142".repeat(16), run_id: "run-W2B", pow_chain: w2cChainB.chain }, e: envW2c });
check("H2 retry: the same chain succeeds once the ceiling clears",
  r.status === 200 && !r.body.duplicate);
check("H2 retry: the successful retry spent both keys exactly once",
  spentCountAny(w2cBBind) === 1 && spentCountAny(w2cBChunk) === 1);

// H5: a non-UNIQUE INSERT error surfaces as 500 and leaves
// nothing behind; the same submission then succeeds. (The
// 2.11.0 order test above carries the companion assertion for
// its own simulated failure.)
const W2F_TEXT = PKG_TEXT + "\nWave 2A fault package.\n";
const w2fHash = await openPkg("wave2a-fault-package", W2F_TEXT);
const w2fBody = { ...jobBase, pkg: "wave2a-fault-package v1", pkg_content_sha256: w2fHash, retrieval_code: "h5410001", audio_sha256: "f141".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-H5" };
function breakJobInsert(targetDb) {
  const orig = targetDb.prepare;
  targetDb.prepare = (sql) => {
    const stmt = orig(sql);
    if (/^INSERT INTO jobs \(/.test(sql)) {
      return { bind: () => ({
        run: async () => { throw new Error("simulated disk failure"); },
        first: async () => null,
        all: async () => ({ results: [] }),
      }) };
    }
    return stmt;
  };
  return () => { targetDb.prepare = orig; };
}
const unbreak1 = breakJobInsert(db);
const unbreak2 = breakJobInsert(db2);
r = await call("/jobs", { body: w2fBody });
unbreak1(); unbreak2();
check("H5: a non-UNIQUE INSERT error surfaces as 500, not a false 409",
  r.status === 500);
check("H5: the failed creation left no job behind",
  !db._tables.jobs.some((j) => j.audio_sha256 === "f141".repeat(16)) &&
  !db2._tables.jobs.some((j) => j.audio_sha256 === "f141".repeat(16)));
r = await call("/jobs", { body: w2fBody });
check("H5: the same submission succeeds once the INSERT works again",
  r.status === 200 && !r.body.duplicate);

// H4: a duplicate's fingerprint is NOT persisted onto a job
// that is already graded — its receipt signed "none" for the
// fingerprint, and the stored fingerprint must keep matching
// it. (The 2.11.0 section above covers the ungraded case,
// which still persists.)
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "h4410001", audio_sha256: "e141".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-H4" } });
const h4Job = r.body.job_id;
check("H4 setup: job without a fingerprint created", r.status === 200 && !!h4Job);
await call("/grading/claim", { token: GRADING, body: { job_id: h4Job } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: h4Job, claimed_at: claimAt(h4Job), completeness: 4, accuracy: 4, critique: "H4 ready-job grade." },
});
check("H4 setup: job graded (ready, no fingerprint)", r.status === 200 && r.body.ok === true);
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "h4410002", audio_sha256: "e141".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-H4", chromaprint: FP_D64 } });
check("H4: the resubmission is answered as a duplicate of the graded job",
  r.status === 200 && r.body.duplicate === true && r.body.job_id === h4Job);
check("H4: the graded job's chromaprint is left unchanged (still none)",
  jobRowAny(h4Job).chromaprint == null);

// H3 (a): finalizing an ungraded (claimed) job touches only
// the kind and video columns — result_json and receipt stay
// exactly as stored (null), and the status is untouched.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "h3410001", audio_sha256: "d141".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-H3a" } });
const h3aJob = r.body.job_id;
check("H3 setup: job created", r.status === 200 && !!h3aJob);
await call("/grading/claim", { token: GRADING, body: { job_id: h3aJob } });
r = await call("/jobs/finalize", { body: { pkg: "test-package v1", retrieval_code: "h3410001" } });
check("H3: finalize of a claimed job succeeds", r.status === 200 && r.body.ok === true);
{
  const row = jobRowAny(h3aJob);
  check("H3: the claimed job's finalize wrote only kind/youtube — result, receipt and status untouched",
    row.kind === "final" && row.result_json == null && row.receipt == null &&
    row.status === "claimed" && row.youtube_video_sha256 == null);
}

// H3 (b): the legacy re-sign race. A graded job is put in the
// legacy video-bound form; a NEWER grading result is then
// committed (by direct row write, standing in for a
// handleResult that lands between finalize's read and its
// write, triggered from inside the finalize UPDATE itself);
// finalize must not overwrite the newer result.
r = await call("/jobs", { body: { ...jobBase, retrieval_code: "h3410002", audio_sha256: "d142".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-H3b" } });
const h3bJob = r.body.job_id;
await call("/grading/claim", { token: GRADING, body: { job_id: h3bJob } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: h3bJob, claimed_at: claimAt(h3bJob), completeness: 4, accuracy: 4, critique: "H3 original grade." },
});
check("H3 race setup: job graded", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "h3410002" } });
const h3Bundle0 = r.body.result;
const canonicalFor = (b) => {
  const lines = [
    "2", b.job_id, b.audio_sha256, b.transcript_sha256, b.pkg,
    b.pkg_content_sha256, String(b.completeness), String(b.accuracy),
    b.critique_sha256, b.youtube_video_sha256,
  ];
  if (typeof b.chromaprint_sha256 === "string") lines.push(b.chromaprint_sha256);
  if (typeof b.injection_flags_sha256 === "string") lines.push(b.injection_flags_sha256);
  lines.push(b.t);
  return lines.join("\n");
};
const h3Legacy = { ...h3Bundle0, youtube_video_sha256: "ab".repeat(32) };
h3Legacy.receipt = await hmacB64u(env.SIGNING_SECRET, canonicalFor(h3Legacy));
const h3Row = jobRowAny(h3bJob);
h3Row.result_json = JSON.stringify(h3Legacy);
h3Row.receipt = h3Legacy.receipt;
h3Row.youtube_video_sha256 = "ab".repeat(32);
const h3Newer = {
  ...h3Legacy,
  completeness: 5,
  critique_sha256: await sha256Hex("H3 newer grade."),
  youtube_video_sha256: "none",
};
h3Newer.receipt = await hmacB64u(env.SIGNING_SECRET, canonicalFor(h3Newer));
const h3NewerJson = JSON.stringify(h3Newer);
function wrapKindUpdate(targetDb, onUpdate) {
  const orig = targetDb.prepare;
  let done = false;
  targetDb.prepare = (sql) => {
    const stmt = orig(sql);
    if (!/^UPDATE jobs SET kind/.test(sql)) return stmt;
    const w = {
      bind: (...a) => { stmt.bind(...a); return w; },
      run: async () => { if (!done) { done = true; onUpdate(); } return stmt.run(); },
      first: (...a) => stmt.first(...a),
      all: (...a) => stmt.all(...a),
    };
    return w;
  };
  return () => { targetDb.prepare = orig; };
}
const commitNewer = () => { h3Row.result_json = h3NewerJson; h3Row.receipt = h3Newer.receipt; };
const unwrap1 = wrapKindUpdate(db, commitNewer);
const unwrap2 = wrapKindUpdate(db2, commitNewer);
r = await call("/jobs/finalize", { body: { pkg: "test-package v1", retrieval_code: "h3410002" } });
unwrap1(); unwrap2();
check("H3: finalize succeeds across the race", r.status === 200 && r.body.ok === true);
check("H3: the result committed after finalize's read is NOT overwritten by the re-sign",
  h3Row.result_json === h3NewerJson && h3Row.receipt === h3Newer.receipt);
check("H3: finalize still marked the job final and answered the stored (newer) receipt",
  h3Row.kind === "final" && r.body.receipt === h3Newer.receipt);

// ------------------------------------------------------- Wave 3A: M1–M6, A7
// Static source reads for the query-shape items, following the
// schema.sql pattern at the top of this file.
const WORKER_SRC = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
const SCHEMA_SRC = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");

// M2 (schema part): the pruning indexes exist in schema.sql.
check("M2: schema.sql creates the spent_tokens(created_at) pruning index",
  /CREATE INDEX IF NOT EXISTS spent_tokens_created_at\s+ON spent_tokens \(created_at\)/.test(SCHEMA_SRC));
check("M2: schema.sql creates the job_creation_counts(day) pruning index",
  /CREATE INDEX IF NOT EXISTS job_creation_counts_day\s+ON job_creation_counts \(day\)/.test(SCHEMA_SRC));

// M1 (static): all three code_lookup lookups carry the pkg
// prefix of the jobs_code_lookup index; no bare lookup remains.
check("M1: all three code_lookup lookups in worker.js are prefixed with pkg = ?",
  (WORKER_SRC.match(/WHERE pkg = \? AND code_lookup = \?/g) || []).length === 3 &&
  !/FROM jobs WHERE code_lookup = \?/.test(WORKER_SRC));

// M2 (behavioural): a /jobs/status poll executes no pruning
// DELETEs, and rows the pruning pass would retire survive the
// poll untouched. Statements are recorded by wrapping prepare,
// the suite's established interception pattern.
db._tables.spent_tokens.push({
  token_key: "m2-ancient-spent", bucket: 999999999999,
  created_at: "2020-01-01T00:00:00.000Z",
});
db._tables.job_creation_counts.push({ pkg: "m2-ancient-pkg v1", day: "2020-01-01", n: 3 });
function recordStatements(targetDb) {
  const orig = targetDb.prepare;
  const seen = [];
  targetDb.prepare = (sql) => { seen.push(sql); return orig(sql); };
  return { seen, restore: () => { targetDb.prepare = orig; } };
}
const recM2a = recordStatements(db);
const recM2b = recordStatements(db2);
r = await call("/jobs/status", { body: { pkg: "test-package v1", retrieval_code: "m290f001" } });
recM2a.restore(); recM2b.restore();
check("M2: the status poll answers as before", r.status === 200 && r.body.status === "ready");
check("M2: a /jobs/status poll executes no pruning DELETEs",
  ![...recM2a.seen, ...recM2b.seen]
    .some((s) => /DELETE FROM (spent_tokens|job_creation_counts)/.test(s)));
check("M2: ancient spent/ceiling rows survive the poll (pruning is off the poll path)",
  db._tables.spent_tokens.some((row) => row.token_key === "m2-ancient-spent") &&
  db._tables.job_creation_counts.some((c) => c.pkg === "m2-ancient-pkg v1"));
{
  const sweepStart = WORKER_SRC.indexOf("async function sweep(db, nowIso)");
  const sweepBody = WORKER_SRC.slice(
    sweepStart, WORKER_SRC.indexOf("\nasync function ", sweepStart + 1));
  check("M2: the pruning DELETEs live in pruneStores, reached hourly by the Cron Trigger's scheduled() handler — sweep() itself holds none",
    /async function pruneStores\(db, nowIso\)/.test(WORKER_SRC) &&
    /await pruneStores\(cur\.db, new Date\(\)\.toISOString\(\)\)/.test(WORKER_SRC) &&
    !/async function maybePruneStores/.test(WORKER_SRC) &&
    !/await maybePruneStores\(/.test(WORKER_SRC) &&
    !/DELETE FROM (spent_tokens|job_creation_counts)/.test(sweepBody));
}

// M3: blank difficulty values fall back to the default; a valid
// value still parses; and a chain solved at the test difficulty
// is refused under a blanked setting (the proof is not silently
// disabled).
r = await call("/", { method: "GET", e: { ...env, POW_CHAIN_DIFFICULTY_BITS: "" } });
check("M3: an empty POW_CHAIN_DIFFICULTY_BITS falls back to the default 16, not 0",
  r.status === 200 && r.body.pow.chain_difficulty_bits === 16);
r = await call("/", { method: "GET", e: { ...env, POW_CHAIN_DIFFICULTY_BITS: "   " } });
check("M3: a whitespace-only POW_CHAIN_DIFFICULTY_BITS falls back to the default 16",
  r.status === 200 && r.body.pow.chain_difficulty_bits === 16);
r = await call("/", { method: "GET", e: { ...env, POW_CHAIN_DIFFICULTY_BITS: "7" } });
check("M3: a valid numeric POW_CHAIN_DIFFICULTY_BITS still parses",
  r.status === 200 && r.body.pow.chain_difficulty_bits === 7);
const M3_TEXT = PKG_TEXT + "\nWave 3A M3 package.\n";
const m3Hash = await openPkg("wave3a-m3-package", M3_TEXT);
const m3Chain = solveChain("a314".repeat(16), "run-M3", CHUNK_HASHES, CHAIN_BITS, "wave3a-m3-package v1", LONG_A_SHA);
r = await call("/jobs", {
  body: { ...jobBase, pkg: "wave3a-m3-package v1", pkg_content_sha256: m3Hash, retrieval_code: "m3140001", audio_sha256: "a314".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-M3", pow_chain: m3Chain.chain },
  e: { ...env, POW_REQUIRED: "1", POW_CHAIN_DIFFICULTY_BITS: "" },
});
check("M3: a 12-bit chain is refused when the difficulty setting is blank (PoW not silently disabled)",
  r.status === 400);

// M4: the link cap is 1000, and an over-cap chain is refused
// before any hashing.
check("M4: POW_CHAIN_MAX_LINKS is 1000",
  /const POW_CHAIN_MAX_LINKS = 1000;/.test(WORKER_SRC));
const bigChain = {
  count: 1001,
  chunk_hashes: Array.from({ length: 1001 }, () => CHUNK_HASHES[0]),
  nonces: Array.from({ length: 1002 }, () => "0"),
};
r = await call("/jobs", {
  body: { ...jobBase, retrieval_code: "m4140001", audio_sha256: "a414".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-M4", pow_chain: bigChain },
  e: envChain,
});
check("M4: a chain longer than the 1000-link cap is refused", r.status === 400);
check("M4: the chunk links are verified once and only the binding link per label (verifyPowChainLinks/verifyPowBinding)",
  /async function verifyPowChainLinks/.test(WORKER_SRC) &&
  /async function verifyPowBinding/.test(WORKER_SRC) &&
  !/verifyPowChain\(/.test(WORKER_SRC));

// M5: malformed percent-encoding on /admin/packages/* is a 400
// answered before auth, not an uncaught URIError.
r = await call("/admin/packages/%zz", { method: "GET" });
check("M5: malformed percent-encoding in /admin/packages/* is a 400 (before auth, no token sent)",
  r.status === 400 && r.body.error === "malformed package id");
r = await call("/admin/packages/%E0%A4%A/status", { body: { status: "retired" } });
check("M5: malformed percent-encoding on the status route is a 400",
  r.status === 400 && r.body.error === "malformed package id");

// M6 (job creation): a chained creation lands the job INSERT
// and both spend INSERTs in ONE batch.
const M6B_TEXT = PKG_TEXT + "\nWave 3A M6 batch package.\n";
const m6bHash = await openPkg("wave3a-batch-package", M6B_TEXT);
const m6bChain = solveChain("a614".repeat(16), "run-M6B", CHUNK_HASHES, CHAIN_BITS, "wave3a-batch-package v1", LONG_A_SHA);
const batchSizes = [];
const origBatch = db.batch;
db.batch = async (stmts) => { batchSizes.push(stmts.length); return origBatch(stmts); };
r = await call("/jobs", {
  body: { ...jobBase, pkg: "wave3a-batch-package v1", pkg_content_sha256: m6bHash, retrieval_code: "m6140001", audio_sha256: "a614".repeat(16), transcript: LONG_A, transcript_sha256: LONG_A_SHA, run_id: "run-M6B", pow_chain: m6bChain.chain },
  e: envChain,
});
db.batch = origBatch;
check("M6: a chained creation lands job and both spend keys in ONE batch of 3 statements",
  r.status === 200 && !r.body.duplicate &&
  batchSizes.length === 1 && batchSizes[0] === 3 &&
  spentCountAny(m6bChain.digests[m6bChain.digests.length - 1]) === 1 &&
  spentCountAny(m6bChain.digests[m6bChain.digests.length - 2]) === 1);

// M6 (package creation): a creation losing the MAX(version)
// race retries once at the fresh maximum.
function racePackageInsert(targetDb, pkgName) {
  const orig = targetDb.prepare;
  let done = false;
  targetDb.prepare = (sql) => {
    const stmt = orig(sql);
    if (!/^INSERT INTO packages /.test(sql)) return stmt;
    return {
      bind: (...a) => {
        const bound = stmt.bind(...a);
        return {
          run: async () => {
            if (!done && a[0] === pkgName) {
              done = true;
              // A racing creation lands the same (pkg, version)
              // first, with different text.
              targetDb._tables.packages.push({
                pkg: a[0], version: a[1], text: "racing text",
                content_sha256: "0".repeat(64), status: "draft",
                trial_json: null, override_reason: null, created_at: a[7],
              });
            }
            return bound.run();
          },
          first: (...x) => bound.first(...x),
          all: (...x) => bound.all(...x),
        };
      },
    };
  };
  return () => { targetDb.prepare = orig; };
}
const unrace1 = racePackageInsert(db, "wave3a-race-package");
const unrace2 = racePackageInsert(db2, "wave3a-race-package");
r = await call("/admin/packages", { body: { pkg_name: "wave3a-race-package", text: PKG_TEXT + "\nWave 3A M6 race package.\n" }, token: ADMIN });
unrace1(); unrace2();
check("M6: a package creation losing the version race retries at the fresh maximum",
  r.status === 200 && r.body.version === 2 && r.body.pkg === "wave3a-race-package v2");
check("M6: both the racing version and the retried version stand",
  db._tables.packages.filter((p) => p.pkg === "wave3a-race-package").length === 2);

// M6 (package status): the UPDATE is CAS-guarded on the status
// read; a concurrent change landing first is a 409 and stands.
r = await call("/admin/packages", { body: { pkg_name: "wave3a-cas-package", text: PKG_TEXT + "\nWave 3A M6 CAS package.\n" }, token: ADMIN });
check("M6 CAS setup: package created", r.status === 200 && r.body.version === 1);
function racePackageStatus(targetDb, pkgName) {
  const orig = targetDb.prepare;
  let done = false;
  targetDb.prepare = (sql) => {
    const stmt = orig(sql);
    if (!/^UPDATE packages SET status/.test(sql)) return stmt;
    return {
      bind: (...a) => {
        const bound = stmt.bind(...a);
        return {
          run: async () => {
            if (!done) {
              done = true;
              const row = targetDb._tables.packages.find((p) => p.pkg === pkgName);
              if (row) row.status = "closed";
            }
            return bound.run();
          },
          first: (...x) => bound.first(...x),
          all: (...x) => bound.all(...x),
        };
      },
    };
  };
  return () => { targetDb.prepare = orig; };
}
const uncas1 = racePackageStatus(db, "wave3a-cas-package");
const uncas2 = racePackageStatus(db2, "wave3a-cas-package");
r = await call("/admin/packages/" + encodeURIComponent("wave3a-cas-package v1") + "/status", { body: { status: "retired" }, token: ADMIN });
uncas1(); uncas2();
check("M6: a package status change racing a concurrent change is a 409",
  r.status === 409);
check("M6: the concurrent status stands (the stale transition did not overwrite it)",
  db._tables.packages.find((p) => p.pkg === "wave3a-cas-package").status === "closed");
r = await call("/admin/packages/" + encodeURIComponent("wave3a-cas-package v1") + "/status", { body: { status: "retired" }, token: ADMIN });
check("M6: the same transition succeeds when retried against the new state",
  r.status === 200 && r.body.status === "retired");

// A7 (package list): job counts come from the grouped query
// and match the per-status truth.
const A7_TEXT = PKG_TEXT + "\nWave 3A A7 package.\n";
const a7Hash = await openPkg("wave3a-a7-package", A7_TEXT);
const a7Base = { ...jobBase, pkg: "wave3a-a7-package v1", pkg_content_sha256: a7Hash, transcript: LONG_A, transcript_sha256: LONG_A_SHA };
r = await call("/jobs", { body: { ...a7Base, retrieval_code: "a7140001", audio_sha256: "a714".repeat(16), run_id: "run-A7a" } });
const a7Job1 = r.body.job_id;
r = await call("/jobs", { body: { ...a7Base, retrieval_code: "a7140002", audio_sha256: "a715".repeat(16), run_id: "run-A7b" } });
check("A7 setup: two jobs created under the A7 package",
  r.status === 200 && !!a7Job1 && !!r.body.job_id);
await call("/grading/claim", { token: GRADING, body: { job_id: a7Job1 } });
r = await call("/grading/result", {
  token: GRADING,
  body: { job_id: a7Job1, claimed_at: claimAt(a7Job1), completeness: 5, accuracy: 5, critique: "A7 grouped count grade." },
});
check("A7 setup: one of the two jobs graded", r.status === 200 && r.body.ok === true);
r = await call("/admin/packages", { method: "GET", token: ADMIN });
{
  const meta = r.body.find((p) => p.pkg === "wave3a-a7-package v1");
  check("A7: the package list counts jobs by status from the grouped query",
    !!meta && meta.jobs.total === 2 && meta.jobs.ready === 1 && meta.jobs.queued === 1);
}
check("A7: handlePending selects no transcript column (lengths are computed in SQL)",
  !/SELECT job_id, pkg, created_at, transcript,/.test(WORKER_SRC) &&
  (WORKER_SRC.match(/LENGTH\(transcript\) AS transcript_length/g) || []).length === 2);

// A2 (2.15.0): grader liveness and queue depth. The block runs
// against a fresh database so the heartbeat starts unrecorded
// and the queue counts are exactly this block's jobs: the
// shared suite database has a long grading history by now.
const dbA2 = createDb();
const envA2 = { ...env, DB: dbA2 };
const A2_TEXT = PKG_TEXT + "\nWave A2 liveness package.\n";
const a2Hash = await sha256Hex(A2_TEXT);
await call("/admin/packages", { body: { pkg_name: "a2-package", text: A2_TEXT }, token: ADMIN, e: envA2 });
await call("/admin/packages/" + encodeURIComponent("a2-package v1") + "/status",
  { body: { status: "trialled", trial: { completeness: 5, accuracy: 5 } }, token: ADMIN, e: envA2 });
await call("/admin/packages/" + encodeURIComponent("a2-package v1") + "/status",
  { body: { status: "open" }, token: ADMIN, e: envA2 });
const a2Base = {
  ...jobBase, pkg: "a2-package v1", pkg_content_sha256: a2Hash,
  transcript: LONG_A, transcript_sha256: LONG_A_SHA,
};
const a2Jobs = [];
for (let i = 1; i <= 3; i++) {
  r = await call("/jobs", {
    body: { ...a2Base, retrieval_code: "a215000" + i, audio_sha256: ("a" + i).repeat(32), run_id: "run-A2-" + i },
    e: envA2,
  });
  a2Jobs.push(r.body.job_id);
}
check("A2 setup: three jobs created in the fresh database",
  a2Jobs.every((j) => typeof j === "string"));
// The position counts are by created_at, and back-to-back
// creations can land in the same millisecond; stamp the three
// rows a second apart (the suite's direct-row fixture pattern)
// so the order under test is the order intended.
a2Jobs.forEach((id, i) => {
  const row = dbA2._tables.jobs.find((j) => j.job_id === id);
  row.created_at = new Date(Date.now() - (3 - i) * 1000).toISOString();
});

r = await call("/", { method: "GET", e: envA2 });
check("A2: GET / counts the queued jobs and has never seen a grader",
  r.status === 200 && r.body.queue_depth === 3 && r.body.last_grader_seen_s === null);

// An unauthenticated pending probe is not grader liveness.
r = await call("/grading/pending", { method: "GET", e: envA2 });
check("A2: an unauthenticated pending probe is refused and records no heartbeat",
  r.status === 401 &&
  !dbA2._tables.db_meta.some((row) => row.key === "last_grader_poll_at"));
r = await call("/", { method: "GET", e: envA2 });
check("A2: the grader is still unseen after the unauthenticated probe",
  r.body.last_grader_seen_s === null);

// An authenticated poll records the heartbeat...
const recA2a = recordStatements(dbA2);
r = await call("/grading/pending", { method: "GET", token: GRADING, e: envA2 });
recA2a.restore();
const a2Beat1 = dbA2._tables.db_meta.find((row) => row.key === "last_grader_poll_at");
check("A2: an authenticated pending poll answers and records the heartbeat",
  r.status === 200 && Array.isArray(r.body) && r.body.length === 3 &&
  !!a2Beat1 && Math.abs(Date.parse(a2Beat1.value) - Date.now()) < 10000 &&
  recA2a.seen.some((s) => /^INSERT INTO db_meta/.test(s)));
r = await call("/", { method: "GET", e: envA2 });
check("A2: GET / reports the grader seen seconds ago",
  Number.isInteger(r.body.last_grader_seen_s) && r.body.last_grader_seen_s >= 0 &&
  r.body.last_grader_seen_s <= 10 && r.body.queue_depth === 3);

// ...and a second poll inside the 30 s throttle window does
// not rewrite it.
const recA2b = recordStatements(dbA2);
r = await call("/grading/pending", { method: "GET", token: GRADING, e: envA2 });
recA2b.restore();
check("A2: a poll inside the throttle window writes nothing",
  r.status === 200 &&
  !recA2b.seen.some((s) => /^(INSERT INTO|UPDATE) db_meta/.test(s)) &&
  dbA2._tables.db_meta.find((row) => row.key === "last_grader_poll_at").value === a2Beat1.value);

// Status answers carry the pair, and queued jobs their
// 1-based positions in creation order.
for (let i = 0; i < 3; i++) {
  r = await call("/jobs/status", {
    body: { pkg: "a2-package v1", retrieval_code: "a215000" + (i + 1) },
    e: envA2,
  });
  check(`A2: queued job ${i + 1} reports position ${i + 1} of a 3-deep queue, grader just seen`,
    r.status === 200 && r.body.status === "queued" &&
    r.body.queue_position === i + 1 && r.body.queue_depth === 3 &&
    Number.isInteger(r.body.last_grader_seen_s) && r.body.last_grader_seen_s >= 0);
}

// Grading the first job drops the depth to the two still
// queued, and the graded job carries no position.
await call("/grading/claim", { token: GRADING, body: { job_id: a2Jobs[0] }, e: envA2 });
const a2ClaimedAt = dbA2._tables.jobs.find((j) => j.job_id === a2Jobs[0]).claimed_at;
r = await call("/grading/result", {
  token: GRADING, e: envA2,
  body: { job_id: a2Jobs[0], claimed_at: a2ClaimedAt, completeness: 5, accuracy: 5, critique: "A2 liveness grade." },
});
check("A2 setup: the first job graded", r.status === 200 && r.body.ok === true);
r = await call("/jobs/status", {
  body: { pkg: "a2-package v1", retrieval_code: "a2150001" }, e: envA2,
});
check("A2: a graded job carries the pair but no queue_position (queue_depth counts only queued)",
  r.status === 200 && r.body.status === "ready" &&
  !("queue_position" in r.body) && r.body.queue_depth === 2 &&
  Number.isInteger(r.body.last_grader_seen_s));
r = await call("/", { method: "GET", e: envA2 });
check("A2: GET / queue_depth counts only queued jobs", r.body.queue_depth === 2);

// Once the stored heartbeat ages past the throttle window, the
// next poll rewrites it, and the seen-seconds age tracks the
// stored value until then.
const a2Row = dbA2._tables.db_meta.find((row) => row.key === "last_grader_poll_at");
a2Row.value = new Date(Date.now() - 45000).toISOString();
r = await call("/", { method: "GET", e: envA2 });
check("A2: last_grader_seen_s ages with the stored heartbeat",
  Number.isInteger(r.body.last_grader_seen_s) && r.body.last_grader_seen_s >= 44);
const recA2c = recordStatements(dbA2);
r = await call("/grading/pending", { method: "GET", token: GRADING, e: envA2 });
recA2c.restore();
check("A2: a poll after the throttle window rewrites the heartbeat",
  r.status === 200 &&
  recA2c.seen.some((s) => /^UPDATE db_meta/.test(s)) &&
  Date.parse(a2Row.value) > Date.now() - 10000);
r = await call("/", { method: "GET", e: envA2 });
check("A2: the rewritten heartbeat reads as just seen",
  Number.isInteger(r.body.last_grader_seen_s) && r.body.last_grader_seen_s <= 10);

// ------------------------------------------------------------
// 2.16.0: the Cron Trigger's scheduled() handler prunes the
// current-semester database's housekeeping stores directly —
// no job creation, no isolate gate — and nothing else's.
{
  const dbCron = createDb();
  const dbOther = createDb();
  const envCron = { ...env, DB: dbCron, DB_2027SP: dbOther };
  dbCron._tables.spent_tokens.push({
    token_key: "cron-ancient-spent", bucket: 1,
    created_at: "2020-01-01T00:00:00.000Z",
  });
  dbCron._tables.spent_tokens.push({
    token_key: "cron-fresh-spent", bucket: 2,
    created_at: new Date().toISOString(),
  });
  dbCron._tables.job_creation_counts.push({ pkg: "cron-pkg v1", day: "2020-01-01", n: 1 });
  dbCron._tables.job_creation_counts.push({
    pkg: "cron-pkg v1", day: new Date().toISOString().slice(0, 10), n: 1,
  });
  dbOther._tables.spent_tokens.push({
    token_key: "cron-other-db-spent", bucket: 3,
    created_at: "2020-01-01T00:00:00.000Z",
  });
  check("2.16.0: the Worker exports a scheduled() handler",
    typeof worker.scheduled === "function");
  await worker.scheduled({ cron: "0 * * * *", scheduledTime: Date.now() }, envCron, {});
  check("2.16.0: scheduled() prunes ancient spent tokens from the current database",
    !dbCron._tables.spent_tokens.some((row) => row.token_key === "cron-ancient-spent"));
  check("2.16.0: scheduled() keeps fresh spent tokens",
    dbCron._tables.spent_tokens.some((row) => row.token_key === "cron-fresh-spent"));
  check("2.16.0: scheduled() prunes ancient creation-ceiling rows and keeps today's",
    dbCron._tables.job_creation_counts.length === 1 &&
    dbCron._tables.job_creation_counts[0].day !== "2020-01-01");
  check("2.16.0: scheduled() leaves the non-current semester database unpruned (2.8.0 routing)",
    dbOther._tables.spent_tokens.some((row) => row.token_key === "cron-other-db-spent"));
  let cronThrew = false;
  try {
    await worker.scheduled({ cron: "0 * * * *" }, {}, {});
    await worker.scheduled({ cron: "0 * * * *" }, { DB: { prepare() { throw new Error("boom"); } } }, {});
  } catch { cronThrew = true; }
  check("2.16.0: scheduled() never throws — no database, or a failing one, is a logged no-op",
    !cronThrew);
  check("2.16.0: wrangler.toml records the hourly cron trigger",
    /\[triggers\]\s*\n\s*crons\s*=\s*\[\s*"0 \* \* \* \*"\s*\]/.test(
      readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8")));
  check("2.16.1: the maybePruneStores stopgap is gone — no definition, no call, no gate state",
    !/async function maybePruneStores/.test(WORKER_SRC) &&
    !/await maybePruneStores\(/.test(WORKER_SRC) &&
    !/lastPruneMs|PRUNE_INTERVAL_MS/.test(WORKER_SRC));
}

// Unknown route
r = await call("/nope", { method: "GET" });
check("unknown route is 404", r.status === 404);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
