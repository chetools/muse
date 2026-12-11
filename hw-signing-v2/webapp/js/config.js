// Configuration link handling. Pure functions.
//
// The teacher's link carries the webapp configuration as query parameters:
//   w      grading Worker base address
//   pkg    prompt package identifier and version ("<name> v<version>")
//   ph     prompt package CONTENT SHA-256: the page passes it to the
//          Worker as pkg_content_sha256 on job creation, and the
//          Worker grades only when it matches the stored package
//   course course label shown to the student
//   asg    assignment label shown to the student
// setup=1 opens the teacher setup mode. Students type no addresses.
//
// v2 difference from v1: the prompt package is never published and
// the page never fetches it, so v1's pkgurl parameter is gone; ph
// takes its place as the link's binding to the exact package text.
// Since webapp 2.9.9 the page does fetch ONE part of the package
// from the Worker — the Homework description section only, through
// POST /package/homework (Worker 2.12.0) — so the student can check
// at the top of the page that this is the homework they recorded.
// The lecture portions and the grading basis are never returned.
// Since webapp 2.9.11 (Worker 2.13.0) the homework response also
// names the newest open package version and its content hash,
// and the page adopts them as its configuration (see
// loadHomework in js/main.js), so a link naming an older version
// displays, binds and submits under the latest version.
// Webapp 2.9.12 (Worker 2.14.0), Wave 1 of the 2026-12-10 audit:
// the normalized WAV writer emits a valid 'fmt ' header chunk
// (it previously wrote four zero bytes, so the WAVs were
// rejected by standard decoders; a restored pre-fix recording
// still decodes, because the reader skips the header), the
// submission package prints the bundle's signed
// injection_flags_sha256 line, and a YouTube link is emitted as
// a link only when its scheme is http: or https:.
// Webapp 2.9.13, Wave 2C of the same audit (H6–H13): the
// cross-assignment ZIP guard compares package base names and a
// send stores the Worker's resolved versioned package name, so
// a job graded under an earlier version of the same assignment
// keeps its ZIP button after a version upgrade; adopting a
// newer version in loadHomework re-renders the jobs table, and
// the package name is part of the table's render fingerprint;
// the 5-second poll saves by merging its deltas onto a fresh
// read of the stored entries, so a submission, link edit,
// finalise or removal made during a poll is never wiped; a
// recording generation counter stops an in-flight transcription
// when the student chooses, restores or deletes a recording,
// and the Transcribe button's state is recomputed after a run
// instead of blanket-enabled; the picker counts and the
// selective scrub run on the document-resolved chunks, the same
// texts the highlight renders and the full scrub sends; a
// mid-window resume first trims the interrupted window's cached
// chunks (persisted, with the chain rebuilt over the trimmed
// prefix), so no chunk stands twice; a chain already building
// when the Worker's served difficulty arrives restarts at that
// difficulty; and the service-worker tombstone deletes only
// this app's legacy 'hw-signing-v2' caches, never a sibling
// app's on the shared origin.
// Webapp 2.9.14, Wave 3C of the same audit (M9–M13): the
// chain's next-unsolved test is the frontier only, so a sparse
// chain state can no longer hand the solver a link that cannot
// be adopted and spin it forever, and the send's chain wait
// and binding solve take a cancellation predicate — deleting
// or swapping the recording mid-send settles them with no
// proof instead of hanging the send; a lone '=' before the
// final base64 quartet is no longer accepted as fingerprint
// padding; the video ID the Worker returns from /youtube-check
// is shape-checked before the canonical link is built from it
// and it is stored, and the ZIP busy flag is a count, so two
// rows building ZIPs at once cannot clear each other's pause
// of the jobs poll; the tier-2 AudioDecoder is closed on its
// error paths as well as its success path (and the standalone
// transcriber's AudioContext likewise), the demux fallback
// timer is cleared when the demux settles, a tier-2 timestamp
// gap is honoured only up to ten seconds of silence with the
// rest rebased away, and the native decode copies the file
// buffer only when tier 2 could still need the original; and
// the YouTube link parser accepts the music. host and /v/
// links, the forms the Worker already accepted.
// Webapp 2.10.0, Section 6 of the same audit (A1 and A2;
// Worker 2.15.0): a queued job's row now says where the job
// stands and whether the grader has been seen lately —
// "Queued (#3 in line) · grader active 15 s ago", or, when the
// grader has been silent past two minutes, that the grader is
// offline and the take is saved — built from the
// queue_position and last_grader_seen_s the Worker serves
// with each status answer; an older Worker serves neither,
// and the row then keeps its queue_ahead wording, with the
// grader part omitted rather than guessed. And a student can
// copy a recovery key — a compact token carrying the grading
// service address, the package name and the retrieval code,
// and nothing else — from the send confirmation or from any
// job's row, and import it in the jobs panel on another
// browser or computer to restore the job's row there; the
// import validates the token strictly, never duplicates a
// listed job, and polls at once. A key for a different
// grading service imports as a foreign entry, listed but not
// checked from this page, as such entries have always been.

// The one webapp version string (2.10.0). js/package.js derives
// its package version from this constant; model and glossary
// version strings live in package.js and are unchanged (they are
// cache keys).
export const VERSION = '2.10.0';

// Google Chrome only (2.9.10), the same gate as the ClickRec /
// ClickCut recording and editing app: a non-Chrome browser stops
// at a first screen stating that the app works only in Google
// Chrome, before any model load, fetch or transcription. The
// detection is the recording app's own rule, applied to the
// browser's user-agent string (the string the browser sends
// identifying itself): a Chrome token is required, and the
// Chromium-based browsers that also carry one — Edge, Opera,
// Samsung Internet and Yandex Browser — are excluded by their
// own tokens. Chrome on iOS carries a CriOS token, not a Chrome
// token, so it is excluded as well. *(Pure.)*
export function isGoogleChrome(userAgent) {
  const ua = String(userAgent || '');
  return /Chrome\//.test(ua) && !/Edg\/|OPR\/|SamsungBrowser|YaBrowser/.test(ua);
}

export function parseConfig(search) {
  const q = new URLSearchParams(search || '');
  const get = (k) => {
    const v = q.get(k);
    return v && v.trim() ? v.trim() : null;
  };
  return {
    worker: normaliseWorkerBase(get('w')),
    pkg: get('pkg'),
    ph: get('ph'),
    course: get('course'),
    asg: get('asg'),
    setup: q.get('setup') === '1',
  };
}

export function normaliseWorkerBase(w) {
  if (!w) return null;
  // 2.6.12: the Worker address comes from the teacher's link, and
  // the page sends retrieval codes and transcripts to it. Accept
  // only a plain https address: no http (codes would travel in
  // clear), no embedded credentials, and no query string or
  // fragment (which would be smuggled into every API path). An
  // address that fails is treated as no address.
  let u;
  try {
    u = new URL(String(w).trim());
  } catch {
    return null;
  }
  // http is accepted for a loopback address only (local testing of
  // a Worker on the same machine); codes never travel in clear
  // over a network.
  const loopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost'
    || u.hostname === '[::1]';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    return null;
  }
  if (u.username || u.password || u.search || u.hash) return null;
  return (u.origin + u.pathname).replace(/\/+$/, '');
}

export function buildConfigLink(baseUrl, cfg) {
  const u = new URL(baseUrl);
  u.search = '';
  u.hash = '';
  if (cfg.worker) u.searchParams.set('w', cfg.worker);
  if (cfg.pkg) u.searchParams.set('pkg', cfg.pkg);
  if (cfg.ph) u.searchParams.set('ph', cfg.ph);
  if (cfg.course) u.searchParams.set('course', cfg.course);
  if (cfg.asg) u.searchParams.set('asg', cfg.asg);
  return u.href;
}
