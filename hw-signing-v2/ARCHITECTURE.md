# HW Signing v2 — architecture and workflow

HW Signing v2 collects spoken homework: a student records an explanation of
a homework problem, the recording is transcribed and signed in the student's
own browser, a grader grades the transcript against a frozen prompt package,
and the teacher audits the submissions against what was submitted to the
learning management system (Canvas). The system is deliberately
framework-free: every component is plain JavaScript or Python, with no web
framework and no build step anywhere.

## Components

### Student submission web app — JavaScript, in the browser

`webapp/`. HTML, CSS, and vanilla JavaScript written as ES modules, served
exactly as written from GitHub Pages. Speech recognition runs entirely on
the student's machine: the NVIDIA Parakeet model executes through ONNX
Runtime Web (WebAssembly). Two vendored libraries sit beside it: Chromaprint,
which computes the acoustic fingerprint of the recording, and MP4Box, which
reads recording files. Transcripts are corrected as they are produced by an
embedded copy of the ChemEScribe correction tables and context rules
(`webapp/chemescribe-base/`). The proof-of-work chain that signs a submission
is computed in a Web Worker so the page stays responsive. The only server
the app talks to is the Worker.

### Worker — JavaScript, on Cloudflare

`worker/worker.js`. A single JavaScript file running on Cloudflare's
Workers runtime (a V8 isolate, not Node.js), with Cloudflare D1 (SQLite) as
its database. It holds the prompt packages, the submitted jobs, and the
grading results. It verifies proof-of-work chains and binding links,
enforces the per-package job-creation ceiling, applies the duplicate rule
(a submission is a duplicate only when package, recording, transcript, and
transcription run all match), and serves the application programming
interfaces (APIs) that the web app, the grader, and the audit app use.
Routing and SQL are written by hand.

### Muse grader — Node.js transport, a language model grades

The grading poll (`grade_jobs.mjs`, in the `local-grading-poll` skill) is a
Node.js script: it claims queued jobs from the Worker, and for each job a
clean-context Muse sub-agent does the grading, reading the frozen prompt
package — the homework text, teacher-approved lecture transcript excerpts,
scope limits, and the standing grading rules — against the student's
transcript. Scores are completeness and accuracy, 5 points each. The script
posts the result back to the Worker and appends a row to the tracking
spreadsheet. The code is transport and bookkeeping; the judgement is the
model's.

### Teacher audit app — Python, on the teacher's PC

`audit-app/`. Two Python programs. `audit.py` downloads submissions from
Canvas, hashes and compares them against the Worker's records, and runs the
Chromaprint similarity comparison that identifies whether the recording a
student submitted is the recording that was signed. `web.py` serves a local
web interface (HTML and JavaScript in the browser), including the video
wall, for which it launches Chrome under a dedicated profile. The app is a
standalone folder on the teacher's Windows machine, started from a `.bat`
launcher and updated by ZIP packages containing only the changed files. Its
Canvas token never leaves that machine.

### ChemEScribe — Python, teacher-side transcription

The `local-chemescribe` skill transcribes the teacher's own recordings
(model takes, answer keys) with the same Parakeet model, run locally through
`onnx-asr`; the audio never leaves the machine. Its correction pipeline —
certain pairs, scored context rules for uncertain pairs, a document-level
second pass, and a dictionary pass — is the reference implementation from
which the web app's embedded correction engine is generated.

## The workflow, end to end

1. The teacher builds a prompt package for an assignment with the
   prompt-package-builder skill and uploads it to the Worker; a package
   version is opened for submissions and closed or retired afterwards.
2. A student opens the web app, records an explanation (or loads a
   recording), and pastes the video link. The app transcribes and corrects
   the speech locally, computes the recording's fingerprint and the
   proof-of-work chain, and the student reviews the final transcript — the
   text they sign is the text that is graded.
3. The app submits the job to the Worker, which stores it, applies the
   duplicate rule, and queues it for grading.
4. The grading poll claims the job; a Muse sub-agent grades it against the
   frozen package; the score and critique are posted back to the Worker.
5. The teacher runs the audit app, which downloads the Canvas submissions,
   matches them against the signed jobs, and flags any whose recording does
   not match the signed fingerprint — the submitted ZIP is the artefact that
   counts.

## Testing

- `webapp/tests/run-tests.mjs` — the web app suite (Node.js).
- `worker/test.mjs` — the Worker suite (Node.js), against an in-memory
  imitation of D1. This file holds the maintained copy of that imitation.
- `integration/e2e.mjs` — the cross-component test: the real web app
  submission path, the real Worker, the grading scripts, and the audit
  checks wired together over a loopback bridge. Its D1 imitation is a
  verbatim copy of the one in `worker/test.mjs` (importing is impossible:
  the test file is a runnable suite whose top level executes on import);
  the copy must be re-copied from there, never edited independently.
