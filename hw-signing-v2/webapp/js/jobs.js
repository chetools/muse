// Grading jobs (SPEC, Webapp section): payload validation, the
// localStorage job entries, and the Worker job calls. Validation and
// the storage helpers are pure (storage and fetch are injectable);
// the API helpers take fetch as a parameter, as in package.js.
//
// The job carries the scrubbed transcript and no name, no Canvas
// identity and no YouTube link. Retrieval is by code only; the
// Worker stores a lookup hash of the code, never the code itself.

import { normaliseWorkerBase } from './config.js';

export const JOBS_STORAGE_KEY = 'hw-signing.jobs.v2';
export const TRANSCRIPT_MAX_CHARS = 200000;

// The retrieval code creation rule, identical to the Worker's
// validation: letters and numbers only, at least 8 characters — the
// code is the only credential for retrieving the grade, so a short
// code is guessable. The rule is applied only when a job is created
// (validateJobPayload); status, finalize and retrieved calls do not
// apply it, so jobs created before 2.4.1 with shorter codes remain
// retrievable.
export const RETRIEVAL_CODE_RE = /^[A-Za-z0-9]{8,128}$/;

/* ---------------- recovery token generation (2.5.4) ----------------
 * Since 2.5.4 the student no longer picks a retrieval code: the
 * page generates one at send time and keeps it in the job entry, as
 * before. The generated value IS the retrieval code on the wire —
 * the Worker protocol is unchanged. The page offers no manual
 * retrieval: a job is listed only on the browser that sent it (or
 * that holds an entry for it).
 * The token is 24 characters drawn uniformly from the 62-character
 * code alphabet (about 143 bits), so an unused token is not
 * guessable and a collision with another job's code is not a
 * practical event. Bytes are drawn from crypto.getRandomValues and
 * mapped by rejection sampling (bytes >= 248 are discarded, since
 * 248 is the largest multiple of 62 not exceeding 256), so every
 * alphabet character is equally likely. The byte source is
 * injectable so the mapping is testable without real randomness.
 */
export const RECOVERY_TOKEN_LENGTH = 24;
const TOKEN_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function generateRetrievalToken(randomBytes) {
  const draw = randomBytes || ((n) => {
    const buf = new Uint8Array(n);
    globalThis.crypto.getRandomValues(buf);
    return buf;
  });
  let out = '';
  while (out.length < RECOVERY_TOKEN_LENGTH) {
    const bytes = draw(RECOVERY_TOKEN_LENGTH - out.length);
    for (const b of bytes) {
      if (b >= 248) continue;
      out += TOKEN_ALPHABET[b % 62];
      if (out.length === RECOVERY_TOKEN_LENGTH) break;
    }
  }
  return out;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

// Parse the video ID out of a YouTube URL in any of the forms the
// Worker accepts (watch, youtu.be, shorts, live, embed, /v/, and
// any of those on the music. subdomain — YouTube Music names the
// same videos under its own host, and the Worker accepts it), and,
// since 2.6.16, out of a YouTube Studio edit address
// (studio.youtube.com/video/<id>/edit): the student sets the video
// to Unlisted in Studio, so the Studio address is the one in their
// browser, and the page converts it to the canonical watch form
// instead of refusing it. Returns the 11-character ID, or null.
// The Worker re-parses the canonical watch URL on /youtube-check
// and is the authority.
export function parseYouTubeVideoId(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/^(?:www\.|m\.|music\.)/, '');
  let id = null;
  if (host === 'youtu.be') {
    id = u.pathname.split('/').filter(Boolean)[0] || null;
  } else if (host === 'studio.youtube.com') {
    const m = u.pathname.match(/^\/video\/([^/?#]+)/);
    if (m) id = m[1];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);
      if (m) id = m[1];
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function canonicalWatchUrl(videoId) {
  return 'https://www.youtube.com/watch?v=' + videoId;
}

/* ---------------- duration comparison ----------------
 * Removed in 2.6.18: the page no longer compares the video's
 * length with the recording's. The comparison depended on a cued
 * player reporting a duration, which it often does not, and it
 * was only ever a proxy for sameness of recording — which the
 * teacher audit's acoustic cross-check on the submitted ZIP
 * establishes directly. The Worker's /stats/duration endpoint
 * remains, but the page no longer reports to it.
 */

/* ---------------- fingerprint-form submissions ----------------
 * Since webapp 2.7.0 the fingerprint form is the only submission
 * ZIP form: there is no audio (WAV) form. A bundle graded under
 * Worker 2.7.0 carries a signed chromaprint_sha256 — the SHA-256
 * of the raw Chromaprint bytes — when the job had a fingerprint,
 * and the submission ZIP holds the fingerprint bytes. The string
 * "none" (the job had no fingerprint) and a missing field (the job
 * was graded before Worker 2.7.0) mean no fingerprint form can be
 * built for that job.
 */
export function bundleChromaprintSha(bundle) {
  const v = bundle && bundle.chromaprint_sha256;
  return typeof v === 'string' && SHA256_HEX.test(v) ? v : null;
}

// The fingerprint form's verification (2.7.0): the only re-hash
// left before packaging is the locally held fingerprint bytes
// against the signed chromaprint_sha256. The critique is not
// re-hashed, and Worker-supplied parts (the fallback transcript)
// are not re-hashed either. Returns ['fingerprint'] on a mismatch,
// [] when the bytes match. Pure; the caller supplies the hash.
export function verifyFingerprintContents(bundle, actual) {
  if (!bundle || !actual) return ['fingerprint'];
  return actual.fingerprintSha256 !== bundle.chromaprint_sha256
    ? ['fingerprint'] : [];
}

// Client-side mirror of the Worker's POST /jobs validation. Returns
// { ok: true } or { ok: false, reason } — the reason of the FIRST
// failed check, in the Worker's order of concern.
export function validateJobPayload(body) {
  const fail = (reason) => ({ ok: false, reason });
  if (!body || typeof body !== 'object') return fail('No job to submit.');
  if (!body.pkg || String(body.pkg).length > 128) return fail('No prompt package in this link.');
  if (!SHA256_HEX.test(body.pkg_content_sha256 || '')) {
    return fail('This link is incomplete. Use the link your teacher put in Canvas.');
  }
  if (typeof body.transcript !== 'string' || !body.transcript.trim()) {
    return fail('Your transcript is empty.');
  }
  if (body.transcript.length > TRANSCRIPT_MAX_CHARS) {
    return fail('Your transcript is longer than 200,000 characters.');
  }
  if (!SHA256_HEX.test(body.audio_sha256 || '')) return fail('Your recording’s hash is missing.');
  if (!SHA256_HEX.test(body.transcript_sha256 || '')) return fail('Your transcript’s checksum is missing.');
  const v = body.versions || {};
  if (!v.webapp || !v.model || !v.glossary) return fail('Component versions are missing.');
  if (typeof body.retrieval_code !== 'string' ||
      !RETRIEVAL_CODE_RE.test(body.retrieval_code)) {
    return fail('This job could not be prepared for sending. Reload the page and send again.');
  }
  return { ok: true };
}

// Assemble the POST /jobs body from page state (2.7.0): no kind
// and no YouTube fields are sent. chromaprint is the raw
// Chromaprint as base64; the send flow blocks when no fingerprint
// was computed, so in practice it is always present.
// 2.8.0 (Worker 2.9.0): run_id — the per-transcription-run
// identifier from the recording's cache record — is sent when
// known. 2.9.0 (Worker 2.10.0): the proof of work rides as
// pow_chain — { count, chunk_hashes, nonces }, the per-chunk
// proof the page built during the transcription (see pow.js) —
// when a completed chain is presented. Both are optional in the
// body: the Worker treats a missing run_id as the empty
// identifier and, in its permissive phase, a missing proof as
// no proof presented. (The 2.8.x single-shot token fields are
// no longer sent, and Worker 2.10.0 no longer accepts them
// either — the old proof is eliminated on both sides.)
// 2.9.5: when a chain is presented, its nonces carry one extra
// element past the chunk count — the binding link's nonce,
// solved at send time over the final chunk digest, the as-sent
// transcript's hash and the package label (see pow.js). count
// and chunk_hashes still describe the chunk links alone; the
// binding nonce is never part of the stored chain.
export function buildJobPayload(state) {
  const body = {
    pkg: state.pkg,
    pkg_content_sha256: state.pkgContentSha256,
    transcript: state.transcript,
    audio_sha256: state.audioSha256,
    transcript_sha256: state.transcriptSha256,
    versions: { ...state.versions },
    retrieval_code: state.retrievalCode,
  };
  if (state.chromaprint) body.chromaprint = state.chromaprint;
  if (state.runId) body.run_id = state.runId;
  if (state.powChain && Number.isInteger(state.powChain.count) &&
      Array.isArray(state.powChain.chunk_hashes) &&
      Array.isArray(state.powChain.nonces)) {
    body.pow_chain = {
      count: state.powChain.count,
      chunk_hashes: [...state.powChain.chunk_hashes],
      nonces: [...state.powChain.nonces],
    };
  }
  return body;
}

/* ---------------- localStorage job entries ----------------
 * A list of { pkg, course, asg, retrieval_code, finalised,
 * youtube_link, youtube_title, youtube_checked_at, created_at,
 * expires_at }.
 * finalised (2.7.0) is a boolean set when finalizeJob succeeds in
 * this browser (finalize is idempotent, so a repeat success sets
 * it the same way).
 * Entries stored by older versions carry kind instead: on load,
 * kind 'final' is read as finalised true (see loadJobEntries).
 * youtube_title is the title the Worker returned at the link check,
 * kept locally so the student can recognise the video again at ZIP
 * time; it is never sent with the job. youtube_checked_at (2.4.4) is
 * the link check's time, kept locally for the same reason: the ZIP
 * download name carries it. It is never sent with the job either —
 * at send and finalize time it travels only inside the check token
 * the Worker verifies. youtube_link is held only
 * here, on the student's own browser, so the HTML can be built at ZIP
 * creation on a later visit; it is never sent to the Worker with the
 * job. (SPEC names the other fields; the link field is the local
 * keeping the SPEC's packaging step requires.)
 */

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

// 2.6.12: an entry is polled only against the Worker that created
// it. Entries record their Worker address at creation; an entry
// from before 2.6.12 has none and is polled only against the
// production Worker. Without this, any link naming another Worker
// address would send every stored retrieval code — the sole
// retrieval credential — to that address on page load.
export const CANONICAL_WORKER_HOST = 'hw-grading.carloscomail.workers.dev';

export function entryPollable(entry, workerBase) {
  const base = normaliseWorkerBase(workerBase);
  if (!base) return false;
  if (entry && entry.worker) {
    return normaliseWorkerBase(entry.worker) === base;
  }
  try {
    return new URL(base).hostname === CANONICAL_WORKER_HOST;
  } catch {
    return false;
  }
}

export function loadJobEntries(storage) {
  const store = storage || defaultStorage();
  if (!store) return [];
  try {
    const parsed = JSON.parse(store.getItem(JOBS_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    // 2.7.0 compat: an entry stored by an older version carries
    // kind instead of finalised; kind 'final' reads as finalised.
    return parsed.map((e) => {
      if (!e || typeof e !== 'object') return e;
      const { kind, ...rest } = e;
      return { ...rest, finalised: e.finalised === true || kind === 'final' };
    });
  } catch { return []; }
}

export function saveJobEntries(entries, storage) {
  const store = storage || defaultStorage();
  if (!store) return;
  try { store.setItem(JOBS_STORAGE_KEY, JSON.stringify(entries || [])); } catch { /* full/blocked: entries are a convenience */ }
}

export function addJobEntry(entry, storage) {
  const entries = loadJobEntries(storage)
    .filter((e) => !(e.pkg === entry.pkg && e.retrieval_code === entry.retrieval_code));
  entries.push(entry);
  saveJobEntries(entries, storage);
  return entries;
}

export function removeJobEntry(pkg, retrievalCode, storage) {
  const entries = loadJobEntries(storage)
    .filter((e) => !(e.pkg === pkg && e.retrieval_code === retrievalCode));
  saveJobEntries(entries, storage);
  return entries;
}

// Storage helper: drop entries at or past their stored expiry. The
// stored expiry is a cache of the Worker's governing expiry, so this
// is not the liveness test — renderJobs asks the Worker about every
// entry and drops it on an "expired" report, because an entry written
// before 2.4.1 can carry an expiry (creation + 48 h) that the Worker
// no longer applies to a still-ungraded job.
export function pruneExpiredEntries(entries, nowMs) {
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  return (entries || []).filter((e) => {
    const t = Date.parse(e.expires_at || '');
    return Number.isNaN(t) || t > now;
  });
}

/* ---------------- the job a sent sketch belongs to (2.9.4) ----------------
 * Since 2.9.4 a stored sent sketch carries the identity of the
 * job its send created (job_id, and the retrieval code when the
 * send created the job — a duplicate response creates none, so
 * its sketch carries the job_id only). entryForSentSketch finds
 * that job's entry in the stored list: a retrieval-code match
 * first (it is the list's own key), then a job_id match. Returns
 * null when the sketch predates 2.9.4 (no identity stored) or
 * the entry is no longer in the list, in which case a refusal
 * can only speak generically. Pure.
 */
export function entryForSentSketch(entries, sketch) {
  if (!sketch) return null;
  const samePkg = (entries || []).filter((e) => e && e.pkg === sketch.pkg);
  if (sketch.retrieval_code) {
    const byCode = samePkg.find((e) => e.retrieval_code === sketch.retrieval_code);
    if (byCode) return byCode;
  }
  if (sketch.job_id) {
    return samePkg.find((e) => e.job_id === sketch.job_id) || null;
  }
  return null;
}

/* ---------------- one row per underlying job (2.5.3) ----------------
 * Local entries are keyed by retrieval code, but several codes can
 * retrieve the SAME underlying job: the Worker's duplicate path
 * (2.6.0) stores each submitted code as an alias for the existing
 * job, and the page files one entry per alias code. Rendering one
 * row per entry then showed one job two or three times, each row
 * with its own ZIP button — and only the entry that happened to
 * carry the locally kept YouTube link could pass ZIP verification,
 * so the other rows' buttons always failed. (Student report,
 * 2026-11-24: up to three ZIP buttons, only one of which worked.)
 *
 * collapseSameJobEntries(items) takes [{ entry, jobId }] — jobId is
 * the Worker's job_id for the entry's job, from the entry itself
 * (entries filed since 2.5.3 carry it) or from its ready result
 * bundle, and may be null when neither is known yet — and returns
 * the items to keep: at most one per distinct job. Entries with
 * no known jobId are always kept (nothing proves they are the same
 * job). Within a same-job group the survivor is the entry most
 * able to build the ZIP — one carrying a YouTube link first, then
 * a finalised entry, then the earliest created — so the surviving
 * row is the working one. The survivor's entry gains job_id.
 * Pure: the caller persists the kept entries, so the collapsed
 * state is what the next visit loads.
 *
 * Two refinements in 2.9.5. The group key is (worker, pkg,
 * jobId), not the jobId alone: the list is browser-wide and
 * holds entries for other packages and other grading services,
 * whose job identifiers are not this job's. And the locally
 * kept YouTube fields (link, title, check time) are never merged
 * field-by-field: a link, the title returned when it was
 * checked, and that check's time belong to one check of one
 * video, so the survivor keeps its own three as a set; when it
 * carries no link, the three are taken together from the
 * best-ranked dropped entry that has a link, and the other
 * entries' fields are discarded with their entries. (Before
 * 2.9.5 the survivor could end up pairing one entry's link with
 * another's title and a third's check time, and its ZIP then
 * carried the surviving link under a different video's check
 * time.)
 */
export function collapseSameJobEntries(items) {
  const groups = new Map(); // (worker, pkg, jobId) -> [indices]
  (items || []).forEach((item, i) => {
    if (!item || !item.jobId) return;
    const e = item.entry || {};
    const key = (normaliseWorkerBase(e.worker) || '') + '|' +
      (e.pkg || '') + '|' + item.jobId;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  const dropped = new Set();
  for (const idxs of groups.values()) {
    if (idxs.length < 2) {
      const only = items[idxs[0]];
      if (only.entry && !only.entry.job_id) only.entry.job_id = only.jobId;
      continue;
    }
    const score = (entry) =>
      (entry.youtube_link ? 4 : 0) + (entry.finalised ? 2 : 0) +
      (entry.youtube_title ? 1 : 0);
    const ranked = [...idxs].sort((a, b) => {
      const d = score(items[b].entry) - score(items[a].entry);
      if (d) return d;
      const ta = Date.parse(items[a].entry.created_at || '') || 0;
      const tb = Date.parse(items[b].entry.created_at || '') || 0;
      return ta - tb || a - b;
    });
    const keep = items[ranked[0]];
    if (!keep.entry.youtube_link) {
      for (const i of ranked.slice(1)) {
        const e = items[i].entry;
        if (!e.youtube_link) continue;
        for (const f of ['youtube_link', 'youtube_title', 'youtube_checked_at']) {
          keep.entry[f] = e[f] || '';
        }
        break;
      }
    }
    for (const i of ranked.slice(1)) {
      if (items[i].entry.finalised) keep.entry.finalised = true;
      dropped.add(i);
    }
    keep.entry.job_id = keep.jobId;
  }
  return (items || []).filter((_, i) => !dropped.has(i));
}

/* ---------------- package base names (2.9.13) ----------------
 * A package's name with its trailing version removed: "hw1 v2"
 * and "hw1 v1" share the base "hw1". Since Worker 2.13.0 a link
 * naming any version resolves to the newest open version of the
 * same package, so two entries whose package names differ only
 * in the version suffix are the SAME assignment (SPEC: a job
 * graded under an earlier version stays graded under it, and its
 * ZIP is built from its own assignment's page — which, after the
 * page adopts the newest version, is this page). The
 * cross-assignment ZIP guard therefore compares base names: an
 * exact-name comparison hid the Generate ZIP button on
 * already-graded earlier-version takes after an upgrade. Pure.
 */
export function pkgBaseName(pkg) {
  return String(pkg || '').replace(/\s+v\d+$/, '');
}

/* ---------------- the queued row's liveness cue (2.10.0, A2) ----
 * Worker 2.15.0 serves, at the top level of every /jobs/status
 * answer, the database's queue_depth and last_grader_seen_s
 * (whole seconds since the grader last polled /grading/pending,
 * or null when no grader has ever polled it), and a queued
 * job's answer also carries its 1-based queue_position. The
 * queued row's status text is built from those fields by
 * queueCueText, so a waiting student can tell a grader working
 * through a backlog from a grading machine asleep or stuck:
 *   "Queued (#3 in line) · grader active 15 s ago"
 *   "Queued (#3 in line) · Grader offline for 15 min — your take is saved"
 * The grader part is present only when the Worker reported a
 * liveness value: null (never seen) and an absent field (an
 * older Worker) both omit it rather than guess, and without a
 * position there is no cue at all — the caller then keeps its
 * queue_ahead wording, so an older Worker changes nothing on
 * the row. A grader seen within GRADER_FRESH_S reads as active;
 * past it, the row says the grader is offline and reassures
 * the student that the take itself is safely held. Pure.
 */
export const GRADER_FRESH_S = 120;

// A duration in the cue's units: bare seconds under a minute,
// whole minutes under an hour, whole hours past it.
export function humanizeAgoSeconds(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return s + ' s';
  if (s < 3600) return Math.floor(s / 60) + ' min';
  return Math.floor(s / 3600) + ' h';
}

export function queueCueText(job, graderSeenS) {
  const pos = job ? job.queue_position : undefined;
  if (!Number.isInteger(pos) || pos < 1) return null;
  let text = 'Queued (#' + pos + ' in line)';
  if (typeof graderSeenS === 'number' && Number.isFinite(graderSeenS) &&
      graderSeenS >= 0) {
    if (graderSeenS <= GRADER_FRESH_S) {
      text += ' · grader active ' + humanizeAgoSeconds(graderSeenS) + ' ago';
    } else {
      text += ' · Grader offline for ' + humanizeAgoSeconds(graderSeenS) +
        ' — your take is saved';
    }
  }
  return text;
}

/* ---------------- the jobs table render fingerprint (2.9.13) ----------------
 * The fingerprint of what the jobs table renders for these
 * entries: the page's current package (an adoption under
 * Worker 2.13.0's latest-version resolution changes what every
 * row's guard compares against, so it must re-render), the
 * highlighted job (2.9.4: without it, a refusal that changed
 * nothing else would hit the poll rebuild skip and the highlight
 * would never paint), and per entry its label fields, its kept
 * link, its finalised flag, its last-seen status and queue
 * position, its unreachable flag, and its ready bundle's grades,
 * critique and receipt. Draft text typed in a row is excluded:
 * the input handler paints those changes in place. `view` carries
 * the page's render state as Maps keyed by "pkg|code" (states,
 * bundles, failures).
 * 2.10.0 (A2): a queued entry's segment also carries its
 * liveness cue text (queueCueText over the entry's state and
 * the view's graderSeenS), so the poll rebuilds exactly when
 * the words on the row would change — and only then. The cue
 * TEXT is fingerprinted, never the raw seconds: the wording
 * ticks each poll while the grader is fresh ("15 s" → "20 s"),
 * once a minute once it reads in minutes, and a raw value that
 * humanises to the same words (61 s and 65 s both read
 * "1 min") rebuilds nothing. Without the cue in the
 * fingerprint the row would sit at a stale "15 s ago" until
 * some other field happened to change. Pure.
 */
export function jobsRenderFingerprint(survivors, view) {
  const v = view || {};
  const states = v.states || new Map();
  const bundles = v.bundles || new Map();
  const failures = v.failures || new Map();
  const hl = v.highlightedKey || '';
  const cfgPkg = v.cfgPkg || '';
  return hl + '§' + cfgPkg + '§' + (survivors || []).map((entry) => {
    const key = entry.pkg + '|' + entry.retrieval_code;
    const st = states.get(key);
    const b = bundles.get(key);
    return [
      key, entry.course || '', entry.asg || '',
      entry.youtube_link || '', entry.finalised ? '1' : '0',
      st ? st.status : '', st && st.queue_ahead != null ? st.queue_ahead : '',
      st && st.status === 'queued' ? (queueCueText(st, v.graderSeenS) || '') : '',
      (failures.get(key) || 0) >= 3 ? 'unreachable' : '',
      b ? [b.completeness, b.accuracy, b.critique || '', b.receipt || ''].join('/') : '',
    ].join('|');
  }).join('\n');
}

/* ---------------- merging a poll's deltas onto fresh entries (2.9.13) ----
 * renderJobsOnce polls from a snapshot of the stored entries and
 * used to save its (possibly collapsed) survivors back over the
 * whole list: anything that landed in storage while the poll's
 * fetches were in flight — a job submitted in another flow, a
 * YouTube link edit, a finalise, a removal — was overwritten by
 * the stale copy, and a wiped submitted entry took its retrieval
 * code with it (the job orphaned). The save now re-reads the
 * stored list and applies ONLY the poll's deltas onto it:
 * - an entry the Worker reported expired is dropped;
 * - an entry the poll saw but the same-job collapse dropped is
 *   dropped (the collapse persists, as before);
 * - a surviving entry keeps its FRESH local fields (link,
 *   finalised flag, labels) and takes the poll's Worker-side
 *   deltas: the corrected expires_at and a job_id the collapse
 *   filled in;
 * - an entry the poll never saw (it landed during the poll) is
 *   kept exactly as it stands, and an entry removed during the
 *   poll stays removed, because only fresh entries are written.
 * `poll` is { polledKeys, expiredKeys }: Sets of "pkg|code".
 * Pure: inputs are not mutated.
 */
export function mergePolledEntries(freshEntries, survivors, poll) {
  const p = poll || {};
  const polledKeys = p.polledKeys || new Set();
  const expiredKeys = p.expiredKeys || new Set();
  const keyOf = (e) => (e && e.pkg || '') + '|' + (e && e.retrieval_code || '');
  const byKey = new Map((survivors || []).map((e) => [keyOf(e), e]));
  const out = [];
  for (const fresh of freshEntries || []) {
    if (!fresh) continue;
    const key = keyOf(fresh);
    if (expiredKeys.has(key)) continue;
    const polled = byKey.get(key);
    if (!polled) {
      if (polledKeys.has(key)) continue; // collapsed away by the poll
      out.push(fresh); // landed during the poll: untouched
      continue;
    }
    const merged = { ...fresh };
    if (polled.expires_at && polled.expires_at !== fresh.expires_at) {
      merged.expires_at = polled.expires_at;
    }
    if (polled.job_id && !fresh.job_id) merged.job_id = polled.job_id;
    out.push(merged);
  }
  return out;
}

/* ---------------- recovery keys (2.10.0, A1) ----------------
 * A recovery key is a compact, self-contained token a student
 * copies at send time (or later, from the job's row) and
 * imports on another browser or computer to restore the job's
 * row there:
 *   BT1.<base64url of the UTF-8 JSON {worker, pkg, retrieval_code}>
 * It carries no name, no Canvas identity and nothing else: the
 * retrieval code is the only credential a job has ever had, and
 * the key is exactly the triple a status poll needs. The Worker
 * address is normalised on encode and on decode
 * (normaliseWorkerBase), so a key names the service exactly as
 * the page's own configuration does.
 * Decoding is strict and total: any malformation — a missing
 * or wrong prefix, a character outside the base64url alphabet,
 * content that is not UTF-8 JSON, a JSON value that is not an
 * object, a missing or empty field, or a Worker address that
 * is not a usable grading-service address — returns null,
 * never a throw and never a partial result. Surrounding
 * whitespace from a paste is trimmed. A code is required only
 * to be a non-empty string: codes created before 2.4.1 may be
 * shorter than the creation rule (see RETRIEVAL_CODE_RE), and
 * a recovery key must restore those jobs too.
 */
export const RECOVERY_KEY_PREFIX = 'BT1.';

function base64UrlEncodeText(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function base64UrlDecodeText(body) {
  const b64 = body.replaceAll('-', '+').replaceAll('_', '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

// Encode the key for an entry (or any {worker, pkg,
// retrieval_code} triple). The entry's own Worker address wins;
// fallbackWorker — the page's configured service — stands in
// for an entry that names none (entries stored before 2.6.12
// carry no worker field; on the production page, the only
// place such entries live, the page's service is theirs).
// Returns null when any part is missing or unusable.
export function recoveryKeyEncode(entry, fallbackWorker) {
  if (!entry) return null;
  const worker = normaliseWorkerBase(entry.worker || fallbackWorker || '');
  if (!worker || typeof entry.pkg !== 'string' || !entry.pkg ||
      typeof entry.retrieval_code !== 'string' || !entry.retrieval_code) {
    return null;
  }
  return RECOVERY_KEY_PREFIX + base64UrlEncodeText(JSON.stringify({
    worker, pkg: entry.pkg, retrieval_code: entry.retrieval_code,
  }));
}

export function recoveryKeyDecode(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim();
  if (!t.startsWith(RECOVERY_KEY_PREFIX)) return null;
  const body = t.slice(RECOVERY_KEY_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return null;
  let parsed;
  try { parsed = JSON.parse(base64UrlDecodeText(body)); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const worker = normaliseWorkerBase(
    typeof parsed.worker === 'string' ? parsed.worker : '');
  if (!worker || typeof parsed.pkg !== 'string' || !parsed.pkg ||
      typeof parsed.retrieval_code !== 'string' || !parsed.retrieval_code) {
    return null;
  }
  return { worker, pkg: parsed.pkg, retrieval_code: parsed.retrieval_code };
}

/* Merging an imported recovery key into the stored entries:
 * the imported entry is built in the shape the send flow
 * writes (addJobEntry's entry in main.js) — its Worker
 * address, package and code from the key, the page's course
 * and assignment labels when the caller supplies them (the
 * caller supplies them only for the page's own package: a key
 * for another assignment of the same service imports with no
 * labels, and its row falls back to the package name), and
 * empty for everything only a local submission or a later
 * poll can know (the poll fills expires_at from the Worker's
 * answer, as it does for any entry). An entry with the same
 * pkg and retrieval_code already stored is a duplicate: the
 * list is returned unchanged and the existing entry is named,
 * so the caller can say the job is already there. `labels` is
 * { course, asg } or null. Pure: inputs are not mutated.
 */
export function mergeRecoveryImport(entries, decoded, labels) {
  const list = entries || [];
  const existing = list.find((e) => e && e.pkg === decoded.pkg &&
    e.retrieval_code === decoded.retrieval_code);
  if (existing) return { added: false, entries: list, entry: existing };
  const entry = {
    worker: decoded.worker,
    pkg: decoded.pkg,
    course: (labels && labels.course) || '',
    asg: (labels && labels.asg) || '',
    retrieval_code: decoded.retrieval_code,
    job_id: '',
    finalised: false,
    youtube_link: '',
    youtube_title: '',
    youtube_checked_at: '',
    created_at: '',
    expires_at: '',
  };
  return { added: true, entries: [...list, entry], entry };
}

/* ---------------- Worker calls (fetch injectable) ---------------- */

async function postJson(workerBase, path, body, fetchFn) {
  const base = normaliseWorkerBase(workerBase);
  if (!base) throw new Error('no grading service address configured');
  const doFetch = fetchFn || globalThis.fetch;
  const res = await doFetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON error body */ }
  return { status: res.status, ok: res.ok, data };
}

// GET / — service info, including vapid_public_key when configured.
export async function fetchWorkerInfo(workerBase, fetchFn) {
  const base = normaliseWorkerBase(workerBase);
  if (!base) throw new Error('no grading service address configured');
  const doFetch = fetchFn || globalThis.fetch;
  const res = await doFetch(base + '/');
  if (!res.ok) throw new Error('the grading service answered HTTP ' + res.status);
  return res.json();
}

// POST /package/homework {pkg, pkg_content_sha256} →
// {pkg, homework, content_sha256} (Worker 2.12.0, webapp 2.9.9;
// the content_sha256 field and the return shape since Worker
// 2.13.0 / webapp 2.9.11). The homework is ONLY the package's
// Homework description section, so the page can show the
// homework questions at the top. Since 2.13.0 the answering
// package is the newest open version of the named package, so
// the returned pkg and content_sha256 may name a newer version
// than the link's: the caller adopts them as its configuration
// (see loadHomework in js/main.js). Returns an object
// {homework, pkg, content_sha256}. Throws with the Worker's
// error message on failure (unknown package, hash mismatch, no
// open version, or a package with no homework section) — on a
// throw nothing is returned, so no adoption happens on failure.
export async function fetchHomework(workerBase, pkg, pkgContentSha256, fetchFn) {
  const { status, ok, data } = await postJson(workerBase, '/package/homework',
    { pkg, pkg_content_sha256: pkgContentSha256 }, fetchFn);
  if (!ok || !data || typeof data.homework !== 'string' || !data.homework) {
    throw new Error((data && data.error) || ('homework request failed (HTTP ' + status + ')'));
  }
  return {
    homework: data.homework,
    pkg: typeof data.pkg === 'string' && data.pkg ? data.pkg : pkg,
    content_sha256: typeof data.content_sha256 === 'string' && data.content_sha256
      ? data.content_sha256 : pkgContentSha256,
  };
}

// POST /youtube-check {url} → {video_id, status, checked_at, token}.
export async function requestYouTubeCheck(workerBase, url, fetchFn) {
  const { status, ok, data } = await postJson(workerBase, '/youtube-check', { url }, fetchFn);
  if (!ok || !data) throw new Error('YouTube check failed (HTTP ' + status + ').');
  return data;
}

// POST /jobs → {job_id, created_at, expires_at}. Throws with the
// Worker's error message on failure (e.g. duplicate code). A
// duplicate response (2.6.0) is returned as-is, not thrown: it
// carries job_id and duplicate:true, and the caller shows the
// existing job through the normal jobs-list path.
export async function submitJob(workerBase, payload, fetchFn) {
  const { status, ok, data } = await postJson(workerBase, '/jobs', payload, fetchFn);
  if (data && data.duplicate) return data;
  if (!ok || !data || !data.job_id) {
    throw new Error((data && data.error) || ('job submission failed (HTTP ' + status + ')'));
  }
  return data;
}

/* ---------------- duplicate responses ----------------
 * When the submitted transcript is a byte-identical resubmission
 * of a live job (Worker 2.9.0: same package, recording,
 * transcript and transcription run), POST /jobs returns the
 * existing job instead of creating one:
 *   {duplicate:true, job_id, created_at, expires_at, pkg, status,
 *    queue_ahead?, result?}
 * `result` is the existing result bundle when the job is ready;
 * `queue_ahead` is present while it is queued or claimed. The
 * submitted code does NOT retrieve the existing job (no alias is
 * created — the Worker has never created one since 2.8.0), so the
 * page stores no entry for a duplicate: the send handler shows
 * the queue state or grades from the response in the status line
 * beside the Send button. (The pre-2.8.0 alias entry builder was
 * removed in webapp 2.8.0; it expected an alias_created field the
 * Worker no longer sends, so every duplicate took its null path.)
 */

// POST /jobs/status → {status, data} where data is the status body
// (the result bundle when ready; queue_ahead — how many jobs are
// ahead in the grading queue — while waiting), or null on 403: the
// Worker returns the same 403 for every wrong code, and the page
// preserves that indistinguishability. For a ready job the body
// also carries the Worker's stored transcript text and chromaprint
// (Worker 2.7.0) as top-level fields beside the result bundle; they
// reach the caller through data unchanged and feed the
// fingerprint-form ZIP path. Since Worker 2.9.0 the body also
// carries the grader's injection_flags at the top level for a
// ready job; the page copies them into the submission package
// (see package.js), which is how the teacher's audit app receives
// them — the audit app does not scan for them itself. Since
// Worker 2.15.0 the body also carries, at the top level, the
// database's queue_depth and last_grader_seen_s on every answer
// and a queued job's queue_position (see the liveness cue
// above); they reach the caller through data unchanged, and an
// older Worker sends none of them.
export async function fetchJobStatus(workerBase, creds, fetchFn) {
  const { status, ok, data } = await postJson(workerBase, '/jobs/status', {
    pkg: creds.pkg,
    retrieval_code: creds.retrieval_code,
  }, fetchFn);
  if (status === 403) return { status: 'forbidden', data: null };
  if (!ok || !data) throw new Error('status check failed (HTTP ' + status + ')');
  return { status: data.status, data };
}

// POST /jobs/finalize → marks an existing job final (the Canvas
// submission job). Since 2.6.19 the call carries no YouTube fields:
// no video is bound to the job, and any youtube fields a caller
// still passes are dropped here rather than sent. The call is
// idempotent: finalising a job that already stands final returns
// the same success (Worker 2.9.0 removed the one-final rule
// entirely — there is no "already final" conflict response; the
// pre-2.8.0 page branch that recognised one was removed in webapp
// 2.8.0). Throws with the Worker's error message on failure.
export async function finalizeJob(workerBase, payload, fetchFn) {
  const { status, ok, data } = await postJson(workerBase, '/jobs/finalize', {
    pkg: payload.pkg,
    retrieval_code: payload.retrieval_code,
  }, fetchFn);
  if (!ok || !data || !data.ok) {
    throw new Error((data && data.error) || ('finalize failed (HTTP ' + status + ')'));
  }
  return data;
}

