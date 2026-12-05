#!/usr/bin/env python3
"""Browser front end for the teacher audit app (HW Signing).

Runs on the teacher's own machine and serves a web page on
http://127.0.0.1:8766 (loopback only; not reachable from other
machines). The page is the interface to the audit functions in
audit.py: settings, automatic scanning of the teacher's published
courses (no course/assignment picker), submission
download, integrity checks, coded export, final-grade entry, Canvas Gradebook CSV
export, and cleanup. There is no re-grade: the teacher decides
flagged or appealed cases from the video wall and enters the
grade of record.

The Canvas token is entered in the page's Setup form, stored only in
config.json beside this file (permissions 0600 where the OS supports
it), and never sent back to the browser: the API reports only whether
a token is set. Canvas access is read-only except for nothing at all:
grades return to Canvas as a CSV file the teacher uploads in the
Gradebook (Grades -> Import), in the format of Instructure's
"How do I import grades in the Gradebook?" article.

Python 3 standard library only.

v23: this is the single audit app, for HW Signing v2 submissions
only. A submission is one ZIP file (submission.zip holding
submission.html + submission-audio.wav); integrity means the v2
checks in audit.py — fingerprints, transcript and critique hashes,
and the grading Worker's grade receipt, which signs the grades.
The v1 two-file submission form was eliminated at the teacher's
direction (2026-11-09): v1 is outdated and such submissions will
never occur. The Setup Worker address is the grading Worker; a
saved config still carrying the v1 signing Worker address is
migrated to it on load (see load_web_config).

v24: the Packages page (/packages) lists and manages all the HW
Signing v2 prompt packages held on the grading Worker — every
version with its status, trial, job counts and content hash; the
full text of a version; the lifecycle (record trial, open, close,
retire); upload of a new version as a draft; and the verified
student link for an open package. The page proxies the Worker's
admin API with an admin token stored only in the local config
file, never returned to the browser.

v25: Build-and-verify link on the Packages page fetched the
package's full text twice (once to build, once to confirm) —
tens of seconds on a connection that drops calls, or an outright
failure when a retry budget ran out. It now fetches metadata
only (hw_package_meta: a one-character slice of the show
endpoint), as does the status-change reconciliation. Show still
reads the full text, in slices, as in v24.

v26: errors appear where the user can see them — beside the
control that was used, in the part of the window on screen
(teacher's rule). On the dashboard, Cleanup and Packages pages
the single error element moves next to the last activated
control for action errors and returns to the top for page-load
and background errors; on the video wall, a tile's download
error is written beside its button as well as in the header
line.

v27: the wall zoom view's critique panel preserves the
critique's line breaks (white-space: pre-line), so the numbered
points appear on separate lines, as they do in the student's
submission HTML and on the student page.

v28: the canonical transcript of a package from webapp 2.4.2
or later carries each chunk's [mm:ss] start marker (the
teacher's direction: time markers in future transcripts), and
the transcript checksum is verified against that marked form;
packages from earlier webapp versions keep verifying against
the markerless form, chosen by the package's own webapp
version field.

v29: the submissions table and the video wall (the collage)
share one set of view controls: select a course or a homework,
filter by student text, a submitted-date range, examined or
not, and graded or not; sort by course, student, date,
homework, examined or grade; and group by any of those.
"Graded" means a grade is present — the signed grade from the
package or a teacher final grade. The wall data now carries
course, homework and submitted date as separate fields, and
the table gains a Submitted column. The chosen view is kept
in the browser (localStorage) and applies on both pages, so a
selection made in the table is the selection on the wall.

v31: both views are local-first, and the Canvas scan is
parallel. Previously the submissions table and the video wall
waited on a live Canvas scan before showing anything: the
scan is one courses call, an assignments call per scanned
course, then a submissions call for every published
assignment in those courses, and it ran sequentially with a
120 s cache, so most page loads re-walked Canvas on a
connection that drops calls. Now /api/submissions and
/api/wall accept ?local=1 and answer from disk only — the
downloaded packages, the stored checks, finals and examined
marks, and the names, labels and submitted dates in
package-index.json (which now also stores submitted_at) —
and each page paints that first, then replaces it with the
full view. The scan itself fetches assignments and
submissions SCAN_WORKERS calls at a time, its cache lasts
600 s (the automatic pass interval), the wall's roster calls
are cached with the scan, the wall parses each package's
HTML once, and the table parses a package's grades only when
no stored check already holds them.

v36: integrity checks are incremental. Each stored check now
carries a "check_inputs" fingerprint of everything its result
depends on — the package ZIP's watermark SHA-256, the HTML
file's SHA-256, the size and modification time of the audio,
ZIP and downloaded YouTube video files, the acoustic
threshold, the grading Worker address and the app version. An
automatic pass skips a package whose fingerprint still matches
its stored check (no recomputation, no Worker call, no
fingerprinting); when only the video or the threshold changed
it re-runs just the acoustic cross-check and merges it;
anything else — a changed package, an error entry, or a stored
check from before v36, which carries no fingerprint — gets one
full check. A stored acoustic result that never measured
anything (the video was present but Chromaprint was
unavailable, so no similarity exists) is not final either: it
is owed the acoustic part again on later passes, so fixing the
tooling takes effect without a forced re-check. The manual Run integrity checks button
keeps its established meaning and forces a full re-check of
every downloaded package (POST /api/check-all with
{"force": false} asks for the incremental pass instead). The
automatic pass's follow-up stage, which completes the acoustic
checks of videos downloaded in the same pass, now runs only the
packages that owe one instead of the full sweep again.

v37: three fixes from the teacher's report (2026-11-22).
(1) The browser no longer opens before the app is ready: the
launchers opened it before starting the server, so it showed
a cannot-connect error; main() now opens it from a thread
that waits until /api/status answers, and the launchers no
longer open it at all (--no-browser suppresses it).
(2) The download log states how an unchanged submission was
decided: "checked against the local record, 0 bytes
downloaded" for the normal pre-fetch skip, or the fetched
byte count when the ZIP hash had to settle it — the v36
wording read as if every submission was downloaded first.
(3) A degraded acoustic result (video present, no similarity
measured) is no longer retried on every automatic pass: the
check fingerprint now also records the acoustic tooling
(the ffmpeg program found, or None), and the retry is owed
only when that changes; a pre-v37 fingerprint, which has no
tooling entry, earns a degraded result exactly one retry.

v38: four efficiency changes, none of which alters what a
check measures. (1) Chromaprint fingerprints are cached in
audit.py, so the YouTube video shared by every package of an
assignment is decoded once per run of the app, not once per
package. (2) The check fingerprint records a check-schema
number instead of the app version, so a release that does not
change check semantics no longer re-checks every package.
(3) The media files (audio, ZIP, video) are guarded by size
plus a sample hash — the first and last megabyte — instead of
size plus modification time, so copying the installation to
another folder or drive (which rewrites every modification
time) changes no fingerprint and triggers no re-check wave; a
stored fingerprint written before v38, whose media signatures
have the old form, is migrated without a full check when the
package's content hashes (ZIP watermark, HTML) still match,
earning at most the acoustic re-check. (4) A check run writes
the results file at checkpoints and once at the end, not once
per finished package.

v39: wall videos are downloaded in standard dynamic range
(SDR). The old selector (bv*[height<=480]) ranks HDR formats
first, so a take a student recorded in HDR on a phone came
down as the HDR encode; YouTube's own player tone-maps that
encode for an ordinary display, but a browser playing the
downloaded MP4 file directly does not, and the picture on
the wall was excessively bright, with the whiteboard blown
out to white. The selector now filters to SDR formats,
keeping the old selector only as a last-resort fallback so
a video that exists in no SDR format still downloads. A
registry (video-format.json in the data folder's state
files) records the format tag of each downloaded video;
the automatic pass re-downloads, once, any video whose
recorded tag is not the current one — which covers every
video downloaded before v39, none of which has an entry —
and the replacement earns the acoustic cross-check again
through the ordinary changed-video rule.

v40: Back from the zoom (single-video) view preserves the
time position on the wall. The Back handler already carried
the zoom player's fraction back and sought every tile to
it, but it rebuilt the tiles first (render()), and a fresh
tile has no metadata — duration 0 — so the seek was
silently dropped and every tile landed at 0. setFracAll
now goes through seekFrac: a seek aimed at a tile whose
metadata has not loaded yet is remembered on the element
and applied when loadedmetadata fires. The followed
student's tile likewise resumes playing at that fraction
once its metadata arrives, instead of from the start.

v41: the zoom (single-video) view scrubs by right-button
drag, like the wall. A right-button press on the zoom video
starts the drag; horizontal motion moves the video to that
fraction of its own length (one video width of travel =
the whole take), the position bar follows, and the
right-click menu is suppressed on the video area. The
left button and the other zoom controls are untouched.

v42: returning from the zoom view to the wall is robust.
Three faults combined. The v40 deferred seek lands after
Back has already called play() on the followed student's
tile, and a seek that lands while a play() request is
still pending cancels that request, so the tile came back
paused (and, at a mid-file position nothing was playing
to pull its frame in, some tiles stayed black; a click
then opened the zoom view paused, because no tile was
playing). The wall's own playing set — Play all, a
hover — was discarded by the zoom view, so every other
video came back stopped too. And opening the zoom view
marks the student examined, render() sorts unexamined
students first, so on Back the followed student rotated
off the screen and a different, paused tile rotated in.
Now the zoom view records the playing set when it opens
(WALLPLAY), tile plays go through playTile (a play asked
for while a deferred seek is pending is honoured by the
metadata listener after the seek lands), Back restores
the recorded set alongside the followed student's
resume, and Back first lands on the screen that holds
the followed student.

v43: seeking is made storm-proof. A scrub drag (either
view) or a seek-bar drag issued one seek per pointer
movement; each seek to an unbuffered position aborted
the fetch the previous one had started, so under load
no seek completed and playback hung in the seeking
state, in the zoom view and again on the wall after
Back. Drag seeks now pass through a gate (seekGate) that
issues at most one seek per 200 ms, always delivers the
latest position, and flushes on release. A drag whose
button was released outside the window is ended by the
next button-free mouse movement or by the window losing
focus, instead of seeking on every later movement. The
media server supports the load better: HTTP/1.1
keep-alive (every response carries a content-length),
a listen backlog of 128 instead of 5, and 1 MB stream
chunks instead of 256 KB.

v44: the Zoom (tile-size) slider no longer rebuilds the
wall per input step. refit() rebuilt every tile on every
slider movement, discarding each video element and with
it every position and playing state — the wall came back
black, stopped and reset to 0 (the teacher's screenshot,
2026-11-23: ten tiles black at 0%). The slider now
resizes the tiles live through the grid's column width
alone, and refit runs once the drag settles: with the
per-screen count unchanged it touches nothing else, and
when the count changes it captures each tile's position
and playing state before the rebuild and restores them
after. The wall panel's transcript now follows the
selected tile while it plays, as the zoom view's does:
the chunk being spoken is marked and kept visible in
the transcript section.

v45: a Privacy toggle on the dashboard and the video
wall hides student names, student IDs and grades for
sharing the screen. Every rendering of a name, an ID
or a grade carries the priv class; while privacy is on
(a class on the root element, applied before first
paint from the stored choice), those elements show as
grey bars — the text is transparent, unselectable and
the grade fields are disabled, so nothing can be read,
copied from the selection, or edited blind. The toggle
acts at once on everything already rendered, and later
renders inherit it from the root class. The choice is
kept in this browser (ta-privacy-v1) and shared by both
pages, and a change in another tab applies through the
storage event. Covered: the submissions table (name,
ID, signed grade, final-grade field and its signed
note, previous-attempt grades), the Gradebook preview
(student, ID, score), the wall tiles and attempt tiles
(name, grade badge), the wall side panel (name, grade
line) and the zoom view (title, student grade, final-
grade field). Transcripts, course and homework names
are not student identifiers and stay visible; the
Cleanup page and file downloads (marks, Gradebook
CSV) are outside the toggle.

v46: two leaks reported against v45 are closed. The
critique text is free text and can itself state the
grades, and the dashboard's Activity log lines name
students (downloads, checks, video downloads). Neither
can be redacted word by word on the client, so both
are treated as whole blocks: the critique panels (wall
side panel and zoom view) and the Activity log carry
the privblock class, and while privacy is on the whole
block shows as a grey surface — every line of its text
transparent and unselectable — and returns when
privacy is turned off.

v47: the teacher asked for the two v46 blocks to be
redacted in part instead of hidden whole, and both
mechanisms are now in place, replacing the privblock
treatment (the privblock class and its CSS are gone).
(1) Critique: the text is rendered through
critiqueHtml, which wraps only numerical grades in
priv spans — the fraction forms (4/5, 9/10, 4 out of
5) wherever they appear, and a number that follows
completeness, accuracy, score, grade, mark, earned or
awarded within a short gap, with an optional /5, /10,
out-of or % suffix. The rest of the critique, content
numbers included, stays readable while privacy is on.
A grade written as words is not caught. (2) Activity
log: the page keeps the raw entries and re-renders
them through activityMsgNode, which wraps exact
occurrences of the known student names and IDs — the
roster the submissions table already holds (each
student's name, its "Last, First" form, and the
student ID) — in priv spans, so the rest of each line
stays readable. The log re-renders when the roster
arrives or changes and when privacy is toggled, so a
line written before the roster loaded is covered
too. A name the roster does not hold is not caught.

v48: packages arrive in two forms, and the checks cover
both (the audit functions are in audit.py; the check schema
rises to 2, so every stored check is re-done under the new
semantics on the next pass). A package whose signed bundle
carries a chromaprint_sha256 (Worker 2.7.0) is submitted as
submission.html + submission-fingerprint.bin — the raw
Chromaprint bytes in place of the WAV — and the form is
decided by the ZIP's entry set alone. In that form the
fingerprint check is the SHA-256 of the submitted bytes
against the signed value (the result's audio_fingerprint_ok
keeps its name and meaning), the receipt is offered to
/verify-grade with the new field included, and the YouTube
cross-check compares the submitted fingerprint against the
video's per 30-second block, each block at its own best
offset, passing on a median block similarity of at least
0.90 with at least 90% of blocks at or above 0.85; the
claimed duration is the fingerprint span, checked against
the package's duration line within 1 s as well as against
the video. Old packages keep the WAV form and every check
they had. And a WAV whose "fmt " chunk identifier was
zeroed in transit — intact PCM, unreadable header — is
decoded through a one-off repaired copy for the YouTube
cross-check, so the five packages that silently recorded
no YouTube result in the 2026-11-26 check record one now;
hash checks still run over the submitted bytes, never the
repair. The front end discovers both forms on disk: a
downloaded package is found by its HTML plus either media
entry, its record's media path naming the fingerprint file
for a fingerprint package (the audit checks decide the
form from that name), and the redownload presence test
accepts the fingerprint file in the WAV's place, so a
fingerprint package is listed, counted, checked and left
alone like an audio one. Nothing in the front end serves
or plays a package's own media — the wall and the single
view play the downloaded YouTube take — so a fingerprint
package appears there exactly as an audio package does.

v49: writing corrections only, from the 2026-11-26 audit of
the displayed texts (no behaviour or check changes, and the
check schema stays 2): the section 2 guidance is set as four
paragraphs, one per topic, with "Submissions are not
re-graded" for "There is no re-grade" and the Examined
paragraph's "listed first" qualified to the default sort;
"carry" no longer stands for "has" (the Packages messages
and the Cleanup table's "Contains" heading); the gradebook
preview warnings name the student's YouTube video (not
"portfolio video") and use the em dash like the rest of the
app; the Final grade note drops its "(audit v2)" tag; the
activity log's skip line drops its "(v36)" tag; the
Redownload note says the automatic passes "still fetch
current attempts only"; the Packages lifecycle paragraph is
split so the frozen-text rule stands first; the package-text
mismatch message says "the stored text", not "the frozen
text"; and the Cleanup introduction reads "There is no
waiting period: you decide when material is deleted."

v50: each submission's prompt package — the name and version
in its signed verification section, the value the stored
check already records — is shown wherever the submission
itself is shown: a line under the course and homework in
the submissions table (and on each previous-attempt row),
and on the wall in the tile, the attempt tiles, the side
panel's student card and the zoom view's student card.
The table takes it from the stored check when one has run
and parses it from the package otherwise, like the grades;
the wall reads it from the package it already parses. A
package name is not a student identifier, so the line
stays visible under Privacy. Display only: no check
changes, and the check schema stays 2.

v51: the package-match gate. In the Grades back to Canvas
section each assignment gains an Expected package selector
(the versions on the Worker, or Not set); the choice is
stored per course and assignment in expected-packages.json.
Where an expected package is set, a submission whose known
package — the stored check's, or the package's own parsed
value — differs is treated as misplaced, not gradable: the
submissions table shows the mismatch in its Flags column
and no final-grade field; the final-grade endpoint refuses
the save with the mismatch named; the zoom view shows no
grade field; the wall tile, attempt tiles and student cards
carry a package-mismatch badge; and the gradebook build
exports no score for it, with the mismatch in the preview
warnings — a final grade already stored stands in the store
but is not exported while the mismatch lasts. An assignment
with no expected package set is not gated, and a submission
whose package is unknown (not downloaded, not checked) is
never mismatched: the gate acts on what is known. Display
and gate only: no check changes, and the check schema
stays 2.

v52: the gate matches by package name, and its default is
the majority. The comparison ignores the version: a
submission graded under an earlier or later version of the
same package is the same homework, not a mismatch (the
teacher's choice). The selector gains a third state: Auto,
which is where an assignment with no stored choice sits —
the package most of the assignment's downloaded submissions
were graded under (counted by name; a tie means no
majority and no gate) is in force, and the selector shows
it. "Not set" is now an explicit stored choice that
switches the gate off, distinct from Auto. Everything the
gate touches reads the package in force — stored choice,
majority, or none — through effective_expected_package.
Also in v52: table headers never wrap mid-word (the
overflow-wrap rule no longer applies to th, which is
nowrap at a smaller size, on the dashboard, Packages and
Cleanup pages); the wall page fills the screen at 100%
zoom (its centred 1500px cap is gone); and the wall's
deferred play waits for the seek to complete before
playing (a play issued while the seek was in flight could
be cancelled by the seek landing, leaving the tile stopped
or black on a long take), the deferred seek also lands on
durationchange, and the wall loop revives a tile whose
frame fetch has stopped with no frame to show. Display,
gate and playback only: no check changes, and the check
schema stays 2.

v53: the selector loses its Auto and Not set entries (the
teacher's direction). It lists the Worker's packages only,
and the selection it opens on is the stored choice or —
with none stored — the default in force: the latest
version of the package most of the assignment's downloaded
submissions were graded under (the majority count is by
name, as in v52, and the exemplar is now that name's
latest version rather than the first seen). Matching is
unchanged: every version of the selected package's name
is accepted. There is no off state; an assignment whose
submissions show no majority yet is ungated until one
exists. A stored "" left by v52 reads as no stored choice.

v54: a one-character repair with a new guard. The v53
selector's empty-list line opened its string with a single
quote and closed it with a double quote; the dashboard's
whole script block then failed to parse in the browser,
so the page rendered but loaded nothing — no settings, no
submissions, no activity — while every Python-side check
passed, the string checks included. The line is fixed,
and the web test suite now parses every page's script
blocks with node --check where node is available, so a
JavaScript syntax error fails the suite from here on.

v55: the 2026-11-26 security audit. The local server now
refuses requests whose Host is not a loopback name and
POSTs whose Origin is not its own (loopback binding alone
let any web page the teacher visited POST to the app, and
a DNS-rebinding host read it). The student-controlled
YouTube link is validated to a video ID and downloaded as
a canonical watch address behind "--", so it can no longer
reach yt-dlp as an option or as an arbitrary address.
Extraction deletes the other package form's media file, so
a stale WAV can no longer stand in for a fingerprint
package's media. A submission ZIP is refused on its
declared size before its bytes are fetched. The package
parser rejects duplicated transcript, critique or
verification entries instead of hashing the last one, and
a non-numeric grade span fails the package instead of
raising. Gradebook CSV text cells that would open as
spreadsheet formulas are quote-prefixed.

v56: the 2026-11-26 scenario campaign. The local-server
guard parses the Host and Origin authorities and compares
hostnames exactly (the v55 prefix test passed
127.0.0.1.evil.com and rebinding-shaped Host+Origin pairs),
accepts any loopback spelling in an Origin, and checks an
Origin on every method, since some GETs write files. The
package parser counts sections and grade spans, counts a
critique block in any section, and compares the grades in
every section that shows them against the signed pair (a
summary edited to 5/5 over a signed 4/4 passed before);
shown grades outside 0-5 fail the receipt check instead of
raising on the Worker's 400. The audit app's YouTube link
parser mirrors the Worker's exactly, so a link form the
Worker signed is no longer flagged as a different video.
Settings and final-grade inputs are validated instead of
coerced (no more "false" saved as true, 7.9 stored as 7, a
NaN acoustic threshold, dict tokens, or arbitrary URL
strings), the Gradebook CSV formula test looks past leading
whitespace and control characters, and a non-numeric
declared ZIP size no longer stops the download pass.

v62: the simplification pass (the audit changes are in
audit.py; see README.md). youtube_id_ok and grades_match
are gone everywhere — check report, suggested-final gates,
flag displays and gradebook warnings — and the duplicated
receipt fields collapse to grade_receipt_ok. suggested_final
keeps internally_consistent as its only receipt-related
gate. The check schema rises to 4. Check invalidation has
one diff classification, _classify_check_diff, called by
both _check_mode and the /api/youtube-check handler.
Downloads are current-attempt only: download_packages has
no include_history form, and the download-rate calibration
is removed, so the redownload tool estimates counts and
bytes only and every scope downloads current attempts.
The acoustic_threshold setting remains (settings validation
and the check-input fingerprint still consume it) but
decides no verdict; the cross-check's displayed similarity
is the per-block median from audit.py.

v63: display only; no check changes and the check schema
stays 4. The app version is the single APP_VERSION constant
below: every page header shows it small beside its title
(Teacher Audit — HW Signing · v63, and likewise on the
wall, Cleanup and Packages pages), and /api/status reports
it as app_version. The dashboard, Cleanup and Packages
pages widen to 96% of the window, capped at 1760px, with
prose capped at 80ch. The dashboard's long explanations
move into collapsed "How this works" details blocks
(Sections 1–3; Section 4 keeps one line per tool), and the
submissions table's single Integrity column splits into
four: Package, Signature, YouTube and Flags — one short
token per cell. The repeated per-row "acoustic check not
available" sentence is gone: the YouTube cell shows
"unavailable" and one notice above the table states the
system-level fact once. A package mismatch now stands in
the Flags column (it stood in the Integrity cell).

v64: the four check columns are renamed for what they
hold — Package integrity, Grade signature, YouTube match
and Warnings (the package mismatch stands in Warnings) —
and the submissions table gains fixed column widths, so
the empty Warnings column no longer takes the slack; the
Final grade header loses its sub-label to a tooltip. The
YouTube cross-check stores a machine-readable reason
whenever no comparison could be made (audit.py), and the
dashboard cell names that state — "old format", "no
fingerprint" or "video fingerprint failed" — instead of
the blanket "unavailable"; the notice above the table
aggregates the states actually shown. The check schema
rises to 5: the check-input fingerprint gains an
app-check-era entry, so a degraded result stored before
v64 is owed exactly one acoustic re-check under v64 and
then stands until its inputs or tooling change, as
before. On the wall, render() and renderAttemptTiles()
now tear down the grid's videos (pause, mute, unload)
before replacing the grid, and a registry of every video
element created lets claimAudio() and the stall watchdog
reach elements a rebuild has detached — a tile playing
when the grid was rebuilt (a Group by change, a sort, a
filter) no longer keeps sounding off-screen.

v65 (2026-11-27): two teacher-reported defects. (1) The
Redownload tool honours "Include previous attempts" again:
the v62 form planned and ran that scope as current attempts
only while the panel still offered the scope and the table
still directed the teacher to it, so a redownload could
report "0 downloaded, 12 unchanged" beside a note saying a
previous attempt was not downloaded. The plan and the run
fetch previous attempts through the submission_history
machinery (audit.download_packages include_history), the
estimate counts them (packages, to-fetch and bytes), and
previous attempts with no ZIP or a rejected ZIP are
reported again (not_in_format / rejected); automatic
passes stay current-attempt only. The YouTube cross-check
measures an audio-form package from its WAV (audit.py), so
the "old format" cell state disappears for those packages;
the check schema rises to 6 so a stored "old format"
result is re-done once under v65. (2) On the wall, a quick
scrub no longer strands tiles black at 0%: a tile's
intended fraction is recorded (seekFrac) and shown by its
badge while unlanded (effFrac, with badges paired to tiles
by media file name, not position), and the stall watchdog
owes a tile carrying an unlanded target a longer, growing
patience window and no retry cap — the v64 watchdog
reloaded a tile whose far-seek fetch was still in flight
at 3 s, discarding the fetch and the frame, and after
three cycles left it at 0% for the session (reproduced in
tests/wall_regression_v65.py against the v64 code, which
fails it, and the v65 code, which passes).

v66 (2026-11-27): four teacher-reported defects. (1) A
previous attempt fetched by the Redownload tool was never
checked: the check machinery itself was whole (enumeration,
the "<unit>::a<n>" store key and the table's lookup all
agree, and the automatic pass does check attempts), but
the Redownload run triggered no check pass at all, so a
fetched attempt sat "not checked" until the next automatic
pass, up to ten minutes later, with nothing saying so. A
Redownload run now ends with the incremental check pass,
so what it fetched — current and previous attempts alike —
is checked by the same run. (2) The Redownload tool's
always-visible lines enumerated every not-in-format
attempt by student name; they now carry counts only, and
the enumeration lives in a collapsed details block under
the tool. (3) Privacy coverage completed: the enumeration
in that details block wraps names in priv spans, the
Activity log re-renders when the roster arrives (a line
written before it loaded is covered too), dashboard error
text is rendered through the same name-wrapping, the wall
hover panel's and the zoom view's transcript blocks carry
the priv class (free text is barred whole, as the
critique was before v47), and the Cleanup page — which
had no privacy machinery at all — gains the toggle, the
root class and priv-wrapped student names in its item
labels and loose-video file names. (4) Wall playback is
fraction-true and stall-resuming: tiles playing together
advance at the same fraction rate (each tile's
playbackRate is the wall speed scaled by its duration
against the longest showing tile, clamped to
0.25x–3x the wall speed), a tile the wall wants playing
records that intent (_wantPlay, cleared by every user
pause action) and the stall watchdog resumes it after a
stall instead of leaving it stopped, and an ended tile
no longer counts in the master position average while
others still play (tests/wall_regression_v66.py fails on
the v65 code and passes on this).

v67 (2026-11-27): two teacher-reported defects. (1) Some
healthy packages showed YouTube match "no fingerprint"
beside OK Package integrity and Grade signature. The
cause is in audit.py: those packages are in the audio
form and their WAV's "fmt " chunk identifier is zeroed
(the corruption documented at v48 — intact PCM, a header
ffmpeg cannot open), so the hash checks, which run over
the submitted bytes, pass while the fingerprint decode
fails; the WAV repair the v62 simplification removed is
restored for the cross-check, and such a package now
measures (wav_repaired in the result). Two neighbouring
defects are fixed with it: a downloaded package's record
named the FIRST audio file found in its folder as the
media, so a stray audio file beside a fingerprint
package stood in for the package's own media (the record
now names the fingerprint file whenever the folder holds
one — the package's form decides, as at extraction), and
the YouTube cell rendered only the short token, so the
stored fingerprint diagnostic never reached the teacher;
the token now carries it as a tooltip. The check schema
rises to 7, so stored results are re-done once under the
new semantics. (2) On the wall, tiles still stopped and
stayed black while others played: a tile whose video
element errors (a fatal fetch or decode failure — the
state concurrent playback on many tiles can produce) had
no recovery at all: no 'error' handler existed, and every
watchdog branch passes an errored tile by (the target
branch needs an unlanded target, the intent branch and
the generic branch both need a duration, which an early
error destroys). A tile now recovers from its error
event — reloaded at its accounted fraction with its play
intent preserved, a bounded number of times with growing
delays, the budget restored when a frame arrives — and
the stall watchdog routes an errored tile to the same
recovery as a backstop. The intent branch also escalates
now: a tile left paused by a scrub while playing, with
data ready and its intent set, was observed standing
across many watchdog visits whose plain play() calls did
not restart it (intermittently, in the v67 browser
probes); after three such visits the branch takes the
reload path instead of repeating the ineffective call
(tests/wall_regression_v67.py fails on the v66 code and
passes on this).

v68 (2026-11-27): two teacher-reported defects, both in
this file. (1) The Setup section's two columns were
coupled and wasteful. The Save settings row, the course
details and the status line sat below the two-column row
as full-width siblings, so expanding the "How this works"
details in the Activity column pushed all of them down
by the details' height (measured on v67: 82 px), and the
flex row's default stretch sized the settings column's
box by the Activity column's content, leaving a void
under the settings fields. The buttons, the course
details and the status line now live inside the settings
column, the row aligns its columns to the start (each
column is as tall as its own content), and the Activity
log's height rises from 190 px to 360 px, so more of the
log is visible at once. The Final grade number input
widens from 52 px to 76 px: two digits and the spinner
crowded at 52 px. (2) On the wall, the audible tile now
plays at exactly the wall speed. Fraction-true playback
(v66) rates every tile differently, so the tile the
teacher was listening to — the hover-audio owner —
sounded sped up or slowed down. The differing rates are
the app's own scaling (a recording's frame rate does not
drive HTML5 playback timing), and the fix is in the sync
reference: while a tile owns the audio, refDuration
returns that tile's duration, so its rate is the wall
speed itself and the muted tiles are rated relative to
it; with no audible tile the reference stays the longest
showing tile. claimAudio — the one choke point every
unmute passes through — records the owner (AUDIOOWNER)
and re-rates through setSpeed; hover leave releases the
ownership and re-rates the same way; and preservesPitch
is set explicitly on the tiles (Chrome's default, made
deliberate): pitch is preserved, tempo follows the rate.
The zoom view still plays at the plain wall speed
(tests/wall_regression_v68.py covers the rate switch;
tests/layout_regression_v68.py covers the Setup
geometry).

v69 (2026-11-27): the wall's durability rebuild, from
the teacher's report that every video plays at first
and develops problems over a session — under sustained
many-tile load, in the teacher's default browser
(Firefox; every wall harness to date runs Chromium).
Three workstreams. (1) The app now opens in Chrome
when Chrome is installed: the opener (web.py's, since
v37 — the launchers deliberately no longer open the
browser, which was the v37 cannot-connect defect)
resolves Chrome from the App Paths registry or the
standard install paths and starts it with a dedicated
profile stored in the app folder (browser-profile),
so the teacher's own profile and its extensions
cannot interfere; with no Chrome installed the
default browser opens, as before. The wall also
reports the browser's user-agent to the Activity log
once per load, so a future report names the browser
without the teacher having to say it. (2) The wall's
playback supervision is rebuilt around one desired
state and one reconciler. The v64–v68 stall watchdog
had accreted a branch per failure state — a target
branch, an intent branch with an escalation counter,
an error branch — and tiles still stranded in states
no branch covered. Now WALLSTATE holds the wall's
desired state in one place (the master fraction,
wall-level playing, the tiles individually set
playing or paused by the teacher, the speed; the
grouping/filter selection stays in the persisted
shared VIEW it has lived in since v29), persisted to
localStorage, and a single periodic reconciler
compares each showing tile with the desired state
and applies the one matching correction from a single
decision table: an errored element is reloaded at
its accounted fraction (the v67 recovery, bounded
retries with growing delays), an unlanded seek target
is owed recovery with the v65 growing patience, a
seek stuck with no frame is re-issued (v60), a tile
that should be playing but is paused is played —
escalating to a reload after three ineffective plays
(v67) — or reloaded at its position when starved, a
tile that should be paused but is playing is paused,
a tile away from the master fraction is sought to
it, and a tile that never got its frame is nudged
(v52). The seek and play helpers express intent in
WALLSTATE and give it a head start; correction is
the reconciler's alone. A deferred play replaced
by a pause no longer fires. The desired state is
restored after the zoom round trip and across page
loads: the wall returns at the persisted fraction —
before v69 Back sought every tile to the zoom
video's fraction, so a zoom whose video never loaded
(fraction 0) reset the whole wall to 0%; the zoom's
position now replaces the persisted fraction only
when the zoom video actually has one. (3) Wall proxy
files cut the sustained load: at video-download time,
and for videos already downloaded in the background
pass, the app's ffmpeg makes a low-resolution proxy
of each wall video (at most 640 px wide, frame rate
capped at 30, H.264/AAC in MP4, audio at 48 kbit/s)
beside the original; the wall's tiles play the proxy
when one exists and the original otherwise, and the
zoom view always plays the original. Generation is
background work — it never blocks a download or a
check, a failure leaves the original in use, and the
check fingerprint still covers the original file
only, so a proxy appearing invalidates no stored
check. Without ffmpeg everything degrades to the
pre-v69 behaviour (tests/wall_regression_v69.py
covers the reconciler's correction of a tile stranded
with no legacy flags, the zoom round-trip fraction
restore, and the proxy wiring and size effect).
v70 (2026-11-28, the workflow-review decisions): the Packages
page is read-only - packages are listed and shown with their
full text, and the student link is built from the package
record (no course information is typed); creating versions
and every lifecycle step go through pkg_admin.mjs only. The
YouTube acoustic similarity is display only: the 0.85
threshold, its Setup setting, the flag and the grade-blanking
are removed, and final grades pre-fill for every submission
whose integrity verifies (a similarity that was not computed
shows as a dash). Injection flags are the grader's: the app
displays the flags carried in the submission package
(audit.py reads them from its verification section) and no
longer scans transcripts itself. The check schema rises to
8: the cross-check result no longer carries a threshold or a
verdict, so stored checks are re-done once.
v71 (2026-11-28): the download log collapses a target's
unchanged skips into one summary line. Before v71 every
pre-fetch skip (the Canvas listing matched the local
download record, 0 bytes fetched) wrote its own Activity
line, so an automatic pass over many assignments logged
a line per submission and read as if every video had
been examined, when nothing had been fetched. Now
_DownloadLogSummary counts a target's unchanged skips as
its records are produced, and flush() — called when the
target is done — logs one line: "[course / assignment]
N submissions listed, M unchanged — 0 bytes downloaded".
Everything that actually happened keeps its individual
line, exactly as before: a download, a not-in-format
attempt, a rejected package, an error, and the fallback
skip that did fetch the ZIP and matched its hash.
Scanning, downloading and checking are unchanged.
v72 (2026-11-28): refresh and download are one action.
Before v72 the dashboard offered "Refresh list from
Canvas" and "Download new / changed submissions" as two
buttons, and a pass reported its phases separately, as
if listing and fetching were two operations the teacher
chose between. They are not: a pass lists, compares
against the local record, and fetches only the
differences, and the teacher always wants all three.
The two buttons are now one "Check Canvas" button, which
runs the whole pass and reports one outcome sentence —
"Check Canvas: N new downloaded, M changed downloaded,
K unchanged, E errors." — in the result span, in the
Activity log, and as the automatic pass's summary. A
download counts as changed when its watermark key was
already in the download state when the pass began, and
as new otherwise. The phases underneath (scan_targets,
the watermark comparison, download_target) are untouched,
as are the routes: the button still posts to
/api/download, whose response gains the new/changed/
unchanged counts and the outcome sentence itself.
v73 (2026-11-28): a downloaded video is stale when its
source link has changed. Before v73 the wall video of a
submission unit was downloaded once, from the first
submission's YouTube link, and was replaced only when
the file was missing or its format tag had changed: a
later attempt carrying a different video was still
cross-checked — and played — against the first video.
Measured on the teacher's machine: a corrected
resubmission whose package and link were both right
scored the earlier video's similarity (0.5458, the
recording-1 pairing) on two successive attempts. Now
every download records the video ID it came from
(video-source.json, beside video-format.json); a file
whose recorded source differs from the link it would
be checked against — or which has no source record, as
every pre-v73 download has not — is deleted and
fetched again, in the automatic pass and in the resume
scan alike, for the current attempt and for previous
attempts alike. The check-input fingerprint gains the
package's YouTube video ID, and a move confined to the
video, its ID or the acoustic tooling stays an
acoustic-side move, so a link change earns the acoustic
re-check, not a full one, once the right video is on
disk.
v74 (2026-11-28): the v73 fix did not take effect in the
pass that fetched the replacement video. The automatic
pass runs its check stage and its video stage in
parallel: the check stage planned its input fingerprint
at pass start and measured the cross-check against the
stale video still on disk, storing the old similarity
(0.5458) again under the new link's video ID, and the
pass's follow-up stage re-ran only packages whose stored
cross-check was "not downloaded" (available False) — a
measured result, however stale, was excluded, so the
pass finished with the wrong similarity standing. The
follow-up now owes a re-check to every package whose
stored check no longer matches its current inputs under
the same _check_mode decision the check stage itself
uses, so a video replaced during the pass earns its
acoustic re-check in that same pass, whichever way the
parallel race fell.
v75 (2026-11-28), from a fresh review of the whole
workflow for stale-artefact errors — five further fixes.
(1) A store lookup no longer falls back to the pre-v16
bare user-id key: a surviving legacy entry was read as
every assignment's entry for that student, so another
assignment's check, final grade and examined mark could
be displayed for a submission, and shipped for it in
the Gradebook CSV. (2) The check-input fingerprint now
hashes the package ZIP itself instead of carrying the
download watermark's recorded hash, and a moved audio
or ZIP input is a full-check move: before, media bytes
replaced on disk were classified media-only while the
watermark and HTML hash matched, the integrity check
never re-ran, and the manual YouTube check restamped
the stale verdict as current. (3) A download that
installs the current attempt — the wall's attempts
fetch and the redownload run, both scopes — works from
a fresh Canvas listing; under the shared caches a
resubmission inside the ten-minute TTL was downloaded
from the older listing over the newer package already
on disk. (4) The media signature is a full-file SHA-256:
before, it hashed only the first and last megabyte, so
a same-size change confined to the middle of a large
file left the signature, and the verdict it guards,
unchanged. (5) Cleanup now forgets the unit's
attempt-format record and its time marks with the rest
of its records, and a loose video's wall proxy is
deleted with the video instead of being left behind
as an unclaimed loose video.
v75 (2026-11-28): the Section 2 "How this works" text
is rewritten shorter, laid out in a responsive grid
instead of a single 80-character column on a wide
page, and now explains the Warnings column (injection
flag, check error, package mismatch), which no text
described before.
v76 (2026-11-30): the wall's two transcript blocks are
redacted in part instead of hidden whole, superseding
the v66 treatment of these two blocks (in v66 the wall
hover panel's transcript, #hptrans, and the zoom view's
transcript, #ztrans, carried the priv class, so the
whole transcript was barred while privacy was on).
Neither container carries the priv class now. Each
transcript chunk is rendered through transcriptHtml,
which wraps only specific names in priv spans — one
regular expression built from the wall roster (the
STUDENTS data the wall page already holds), cached and
rebuilt when the roster changes, as the dashboard's
activityRegex is: for each student the full name, its
"Last, First" form, each individual name part (first
name and last name separately), and the student ID
(the user_id and the unit id, as present in the wall
payload), longest first and regex-escaped, matched
case-insensitively with the transcript's original
casing preserved inside the span. A match flanked by
more letters (a name) or more digits (an ID) is not a
match, the same flank guard as activityMsgNode. The
rest of each transcript stays readable while privacy
is on. A name the roster does not hold is not caught.
v77 (2026-12-02): display rename only. The system is
named Best Take in every user-visible place — this
app's page titles and headers, the student page, and
the README — following the Best Take README. No
behaviour changes: no face anonymization (the v77/v78
face builds of 2026-12-01 were rejected and are not
this version), and every internal identifier is
unchanged (the Worker name, the database names, the
repository path, the webapp storage keys and version
string prefix, and this app's user agent), so jobs,
packages and graded ZIPs from v76 and earlier verify
exactly as before.

v78 (2026-12-05): board keyframes on the video wall, for
takes that carry none. A downloaded video with no stored
keyframes gains a "Detect keyframes" button — in the zoom
view's new Keyframes panel and in the wall hover panel's
Keyframes section — which runs the detector in
keyframes.py as a background job (the page polls its
status): the reference score series, sustained-fall peak
finding and content-novelty filter of the Best Take
keyframes contract, in standard-library Python over ffmpeg
decodes. Results are cached under data/keyframes/, keyed
by the video file's identity (resolved path, size,
modification time), so detection runs once per video
file; a replaced video is a new key and is offered
detection again. When keyframes exist, both views show
them as a rightmost column of stills: clicking a still
seeks the video to its moment, the ⤢ on a still opens it
large, and during playback the still nearest the current
time is highlighted and kept in view, following the
transcript's sync pattern. No submission currently
carries keyframes into this app (the package format has
no stills), so "stored keyframes" means this cache; the
detector is offered for every downloaded video without a
cache entry. No check, grading or download behaviour
changes, and the check schema stays where v77 left it.

v79 (2026-12-05): four teacher-directed changes around
the keyframes and the Activity panel. (1) The Activity
panel keeps its contents across page loads: the log
lives server-side (a 400-line store served at
/api/activity), but since v61 the page's first poll
answer only set the baseline and the backlog was never
replayed into the panel, so going to the wall and back
showed an empty panel. The first answer now loads the
backlog the server still holds, up to the same 400
lines, and live lines follow as before. What is logged
is unchanged. (2) Section 2 gains a bulk "Detect
keyframes" action for the downloaded videos that lack
keyframes: it states how many videos will be processed
before it starts, and while it runs it shows the count
done of the total, the video being processed and a time
estimate for the remainder — processing seconds per
second of video measured over the jobs completed in
this run, falling back to a stated default ratio of
0.25 before the first job completes. (3) The wall hover
panel no longer offers detection: its Keyframes section
shows the stills, or a plain "No keyframes detected
yet." note; detection starts from the single (zoom)
view or the bulk action. (4) Detection runs on one
server-side queue shared by both entry points, one job
at a time: single-view jobs are processed before queued
bulk jobs, in the order they were selected, a job
already running is never interrupted, and a bulk video
the teacher opens and detects is promoted ahead of the
rest of the bulk queue. The single view shows a queued
job as queued, with the number of jobs ahead of it.
"""

import argparse
import csv
import hashlib
import http.client
import html
import io
import json
import math
import os
import re
import shutil
import subprocess
import zipfile
import sys
import threading
import time
import webbrowser
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PureWindowsPath

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audit  # noqa: E402
import keyframes as board_kf  # noqa: E402

HERE = Path(__file__).resolve().parent
APP_VERSION = "v79"
CONFIG_PATH = Path(os.environ.get("TEACHER_AUDIT_CONFIG",
                                  HERE / "config.json"))

DEFAULTS = {
    "canvas_base_url": "https://uc.instructure.com",
    "canvas_token": "",
    "worker_base_url": "https://hw-grading.carloscomail.workers.dev",
    "grading_admin_token": "",
    "course_id": 0,
    "assignment_id": 0,
    "appeal_period_passed": False,
    "data_dir": "data",
}


# ---------------------------------------------------------------- config

V1_WORKER_URL = "https://hw-signing.carloscomail.workers.dev"


def load_web_config():
    cfg = dict(DEFAULTS)
    if CONFIG_PATH.exists():
        saved = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        cfg.update({k: v for k, v in saved.items() if v is not None})
    if (HERE / "runtime" / "python" / "python.exe").exists():
        # Portable install only (the bundled runtime is the marker):
        # a config carried over from a fixed installation holds
        # data_dir as that installation's absolute path, which names
        # the old computer's folder, not this one. The transferred
        # data folder sits beside this file, so point data_dir at
        # it (stored relative, so the folder stays movable) and
        # persist. The correction is made only when that local
        # folder actually holds transferred state (downloads,
        # videos or a state file): an absolute data_dir in any
        # other use, with an empty local folder, is a deliberate
        # setting and is left as it stands, as is a data_dir
        # already naming this folder, or any relative value.
        _dd = cfg.get("data_dir") or ""
        _win = PureWindowsPath(_dd)
        _is_abs = Path(_dd).is_absolute() or _win.is_absolute()
        _name = _win.name if _win.is_absolute() else Path(_dd).name
        _local = HERE / "data"
        _has_state = any((_local / _m).exists() for _m in (
            "downloads", "videos", "download-state.json",
            "audit-results.json", "final-grades.json",
            "package-index.json"))
        if _dd and _is_abs and _name == "data" \
                and Path(_dd) != _local and _has_state:
            cfg["data_dir"] = "data"
            save_web_config(cfg)
    if (cfg.get("worker_base_url") or "").rstrip("/") == V1_WORKER_URL:
        # v23 migration: the v1 signing Worker verifies nothing in
        # this app any more (the v1 receipt check was eliminated
        # with the v1 package form), so a config still carrying the
        # old default address would fail every grade-receipt
        # verification. Point it at the grading Worker and persist,
        # so the Setup field shows the address actually in use.
        cfg["worker_base_url"] = DEFAULTS["worker_base_url"]
        save_web_config(cfg)
    return cfg


def save_web_config(cfg):
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    try:
        os.chmod(CONFIG_PATH, 0o600)
    except OSError:
        pass


# ------------------------------------------------------- settings input
#
# v56: the settings and final-grade routes used to coerce whatever
# JSON arrived — bool("false") saved as true, int(7.9) stored as 7,
# int(True) as 1, float("NaN") persisted as the acoustic threshold
# (silently disabling every acoustic comparison), a dict stored as
# a token, and URL fields accepting any string at all, including
# a link-local address or a loopback URL that steals the app's own
# port. These helpers accept the shapes the pages actually send
# and refuse the rest, so a malformed or hostile body fails the
# request instead of quietly rewriting the configuration.

def _whole_number(value, what, lo, hi):
    """A whole number in [lo, hi]: a JSON int, an exactly-whole
    float, or a decimal string. Bools and fractions are refused —
    int() would truncate or reinterpret them silently."""
    if isinstance(value, bool):
        raise ValueError(f"{what} must be a whole number {lo}-{hi}")
    if isinstance(value, int):
        n = value
    elif isinstance(value, float) and value.is_integer():
        n = int(value)
    elif isinstance(value, str) and re.fullmatch(r"[+-]?\d+", value.strip()):
        n = int(value.strip())
    else:
        raise ValueError(f"{what} must be a whole number {lo}-{hi}")
    if not lo <= n <= hi:
        raise ValueError(f"{what} must be a whole number {lo}-{hi}")
    return n


def _setting_bool(value, what):
    """A boolean setting: a JSON bool, or the strings
    "true"/"false". Anything else (including the string "false"
    under Python truthiness) is refused."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ("true", "false"):
        return value.strip().lower() == "true"
    raise ValueError(f"{what} must be true or false")


def _setting_url(value, what):
    """A service base URL: http(s) with a host, https anywhere
    except a loopback address (local test Workers and a local
    Canvas stub are loopback). The saved form has no trailing
    slash, as before."""
    if not isinstance(value, str):
        raise ValueError(f"{what} must be a URL")
    v = value.strip().rstrip("/")
    u = urllib.parse.urlparse(v)
    host = (u.hostname or "").lower()
    if u.scheme not in ("http", "https") or not host:
        raise ValueError(f"{what} must be an http(s) URL with a host")
    if u.scheme != "https" and host not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError(
            f"{what} must use https (http is allowed only for a "
            f"loopback address)")
    return v


_YTDLP_STATE = {"status": "not checked yet (checked when the app starts)"}


# ---------------------------------------------------------------- activity
#
# A running log of the background work (package downloads, integrity
# checks, YouTube video downloads), shown in the scrolling Activity
# panel beside Setup and served at /api/activity. The work itself
# runs in server threads, never in the page: closing or reloading
# the page does not stop it, and anything left incomplete when the
# app itself is stopped is picked up again by the next pass (see
# auto_pipeline's pending-work scan).

_ACTIVITY = deque(maxlen=400)
_ACTIVITY_LOCK = threading.Lock()
_ACTIVITY_SEQ = [0]


def log_activity(kind, msg):
    with _ACTIVITY_LOCK:
        _ACTIVITY_SEQ[0] += 1
        _ACTIVITY.append({
            "seq": _ACTIVITY_SEQ[0],
            "ts": datetime.now().strftime("%H:%M:%S"),
            "kind": kind, "msg": str(msg)})


def activity_entries(since=0):
    with _ACTIVITY_LOCK:
        return [e for e in _ACTIVITY if e["seq"] > since]


def _find_uv():
    """uv, located on PATH or in the per-user install location
    (~/.local/bin, where the uv installer puts uv.exe on Windows).
    None when uv cannot be found."""
    found = shutil.which("uv")
    if found:
        return found
    for cand in (Path.home() / ".local" / "bin" / "uv.exe",
                 Path.home() / ".local" / "bin" / "uv"):
        if cand.exists():
            return str(cand)
    return None


def _ytdlp_env_python(ytdlp_path):
    """The Python of the environment the found yt-dlp belongs to.

    Signs, in order: a python beside the script (a venv's Scripts
    folder holds python.exe next to yt-dlp.exe); a python in the
    folder above the script's folder (a base install: python.exe
    beside the Scripts folder); the script's shebang interpreter
    (POSIX pip scripts name their environment's python there).
    Falls back to the Python running this app — in the standalone
    portable install that is the bundled runtime Python, the
    environment the portable's yt-dlp belongs to."""
    p = Path(ytdlp_path)
    for cand in (p.parent / "python.exe", p.parent / "python",
                 p.parent.parent / "python.exe",
                 p.parent.parent / "python"):
        if cand.exists():
            return str(cand)
    try:
        head = p.read_bytes()[:256]
    except OSError:
        head = b""
    if head.startswith(b"#!"):
        words = head.splitlines()[0][2:].decode(
            "utf-8", "replace").strip().split()
        if words:
            target = words[-1] if Path(words[0]).name == "env" \
                else words[0]
            if Path(target).name.startswith("python"):
                resolved = target if Path(target).exists() \
                    else shutil.which(target)
                if resolved:
                    return resolved
    return sys.executable


def ytdlp_update_check():
    """At app start: upgrade yt-dlp with uv in the background and
    record the outcome for the Setup section. The app is
    developed only as the standalone portable install, so the
    case that matters is the portable's own: the found yt-dlp
    belongs to a Python environment (in the portable, the
    bundled runtime Python), and uv upgrades yt-dlp inside that
    environment (uv pip install --python <that python>). uv is
    always used, never pip; yt-dlp is never asked to update
    itself — a pip-installed yt-dlp refuses `yt-dlp -U`, and its
    refusal line was logged at every start. Best-effort: any
    failure is reported, never fatal."""
    path = find_ytdlp()
    if not path:
        _YTDLP_STATE["status"] = (
            "yt-dlp is not installed — the video wall cannot download "
            "YouTube takes. Install it with: uv tool install yt-dlp, "
            "then restart this app.")
        log_activity("system", _YTDLP_STATE["status"])
        return
    _YTDLP_STATE["status"] = "yt-dlp update check running..."
    try:
        uv = _find_uv()
        if not uv:
            _YTDLP_STATE["status"] = (
                "uv was not found, so yt-dlp was not updated. "
                "Install uv (https://docs.astral.sh/uv/) and restart "
                "this app to keep yt-dlp updated.")
            log_activity("system", _YTDLP_STATE["status"])
            return
        python = _ytdlp_env_python(path)
        proc = subprocess.run(
            [uv, "pip", "install", "--python", python,
             "--upgrade", "yt-dlp"],
            capture_output=True, text=True, timeout=300)
        out = ((proc.stdout or "") + (proc.stderr or "")).strip()
        last = out.splitlines()[-1] if out else ""
        if proc.returncode != 0:
            _YTDLP_STATE["status"] = "yt-dlp: " + (
                last or f"uv upgrade exited {proc.returncode}")
        else:
            ver = subprocess.run([path, "--version"],
                                 capture_output=True, text=True,
                                 timeout=60)
            vlines = (ver.stdout or "").strip().splitlines()
            version = vlines[0].strip() if vlines else ""
            updated = any(
                line.strip().startswith("+") and "yt-dlp" in line
                for line in out.splitlines())
            if version and updated:
                _YTDLP_STATE["status"] = (
                    f"yt-dlp updated with uv: now at {version}")
            elif version:
                _YTDLP_STATE["status"] = (
                    f"yt-dlp is current at {version}")
            else:
                _YTDLP_STATE["status"] = "yt-dlp: " + (
                    last or "uv upgrade completed")
    except Exception as e:  # noqa: BLE001
        _YTDLP_STATE["status"] = f"yt-dlp update check failed: {e}"
    log_activity("system", _YTDLP_STATE["status"])


def public_status(cfg):
    """Config as the browser may see it: no token value, ever."""
    root = audit.data_dir(cfg)
    n_downloaded = len(downloaded_packages(cfg))
    return {
        "app_version": APP_VERSION,
        "canvas_base_url": cfg["canvas_base_url"],
        "token_set": bool(cfg.get("canvas_token")),
        "admin_token_set": bool(cfg.get("grading_admin_token")),
        "worker_base_url": cfg["worker_base_url"],
        "course_id": cfg.get("course_id") or 0,
        "assignment_id": cfg.get("assignment_id") or 0,
        "courses_auto": not isinstance(cfg.get("course_ids"), list),
        "appeal_period_passed": bool(cfg.get("appeal_period_passed")),
        "ffmpeg_available": bool(audit.find_ffmpeg()),
        "auto": AUTO_STATE["summary"],
        "auto_last": AUTO_STATE["last"],
        "auto_running": AUTO_STATE["running"],
        "activity_seq": _ACTIVITY_SEQ[0],
        "data_dir": str(root),
        "downloaded_count": n_downloaded,
        "demo_count": demo_state(cfg)["count"],
        "demo_generated": demo_state(cfg)["generated"],
        "demo_generating": _DEMO_GEN["running"],
        "config_file": str(CONFIG_PATH),
        "ytdlp": _YTDLP_STATE["status"],
    }


def require_canvas(cfg):
    if not cfg.get("canvas_token"):
        raise ValueError("no Canvas token saved yet (Setup step 1)")


# ------------------------------------------------- HW prompt packages
#
# The grading prompt packages held on the grading Worker (HW
# Signing v2), viewed from the Packages page (/packages). The
# page is read-only (v70): the app proxies the Worker's admin
# API for the list and the show, and builds the student link
# from the package record; creating versions and every
# lifecycle step (draft -> trialled -> open -> closed ->
# retired, with the trial gate) belong to pkg_admin.mjs only.
# The admin token is entered once on that page, stored only in
# config.json beside this file (the same treatment as the
# Canvas token), sent only as the X-Admin-Token header to the
# configured Worker, and never sent back to the browser — the
# status reports only whether one is set.
# Transport follows audit.py (requests when installed, else urllib,
# with retries for connections dropped mid-body — the show response
# carries a whole package text, so a cut body is the common case
# there, not an edge case).

STUDENT_PAGE_BASE = "https://chetools.github.io/muse/hw-signing-v2/"


def require_admin_token(cfg):
    if not cfg.get("grading_admin_token"):
        raise ValueError(
            "no grading admin token saved yet — save one at the top "
            "of the Packages page")


class _WorkerRefused(ValueError):
    """The Worker answered with an error status. `transient_seen`
    records that an earlier attempt of the same call was dropped
    mid-connection, so the request may already have been applied —
    a wrapper can reconcile instead of reporting a refusal the
    teacher's own click caused."""

    def __init__(self, msg, transient_seen=False):
        super().__init__(msg)
        self.transient_seen = transient_seen


def _admin_transient(e):
    """A connection-level failure that a retry can plausibly fix,
    as in audit.py: calls to the Worker are occasionally dropped
    mid-connection (RemoteDisconnected, or IncompleteRead when the
    body is cut short), while an HTTP status is an answer and is
    never retried."""
    return isinstance(e, (urllib.error.URLError,
                          http.client.HTTPException,
                          ConnectionError, TimeoutError)) \
        and not isinstance(e, urllib.error.HTTPError)


def worker_admin(cfg, method, path, body=None):
    """One call to the grading Worker's /admin API. Returns the
    parsed JSON; a refusal is raised as a ValueError carrying the
    Worker's own error text (and, for a 401, the plain cause).
    The transport follows audit.py: `requests` when it is
    installed, otherwise urllib; a dropped connection is retried
    (up to 6 attempts in all)."""
    require_admin_token(cfg)
    base = (cfg.get("worker_base_url") or "").rstrip("/")
    if not base:
        raise ValueError("no grading Worker address is configured")
    url = base + path
    headers = {"User-Agent": audit.USER_AGENT,
               "X-Admin-Token": cfg["grading_admin_token"]}
    transient_seen = False
    last_error = None
    for _attempt in range(6):
        try:
            if audit.requests is not None:
                r = audit.requests.request(
                    method, url, json=body, headers=headers,
                    timeout=60)
                if r.status_code == 401:
                    raise _WorkerRefused(
                        "the grading Worker refused the admin token "
                        "(401) — check the token saved on the "
                        "Packages page",
                        transient_seen=transient_seen)
                if not r.ok:
                    try:
                        detail = (r.json() or {}).get("error") or ""
                    except Exception:  # noqa: BLE001
                        detail = ""
                    raise _WorkerRefused(
                        "the grading Worker refused the request "
                        f"(HTTP {r.status_code})"
                        + (f": {detail}" if detail else ""),
                        transient_seen=transient_seen)
                return r.json()
            data = json.dumps(body).encode("utf-8") \
                if body is not None else None
            req = urllib.request.Request(
                url, data=data, method=method,
                headers={**headers,
                         **({"Content-Type": "application/json"}
                            if data is not None else {})})
            with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310
                return json.loads(resp.read().decode("utf-8"))
        except _WorkerRefused:
            raise
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = (json.loads(e.read().decode("utf-8"))
                          .get("error") or "")
            except Exception:  # noqa: BLE001
                detail = ""
            if e.code == 401:
                raise _WorkerRefused(
                    "the grading Worker refused the admin token "
                    "(401) — check the token saved on the Packages "
                    "page", transient_seen=transient_seen) from e
            raise _WorkerRefused(
                "the grading Worker refused the request "
                f"(HTTP {e.code})"
                + (f": {detail}" if detail else ""),
                transient_seen=transient_seen) from e
        except Exception as e:  # noqa: BLE001 - classified below
            if audit.requests is not None and isinstance(
                    e, audit.requests.exceptions.HTTPError):
                raise _WorkerRefused(
                    f"the grading Worker refused the request: {e}",
                    transient_seen=transient_seen) from e
            if not _admin_transient(e) and not (
                    audit.requests is not None and isinstance(
                        e, audit.requests.exceptions.ConnectionError)):
                raise
            transient_seen = True
            last_error = e
    raise ValueError(
        "could not reach the grading Worker after 6 attempts "
        f"({type(last_error).__name__}: {last_error}). The request "
        "may or may not have been applied — refresh the package "
        "list to see the current state before trying again.")


def hw_packages_list(cfg):
    return worker_admin(cfg, "GET", "/admin/packages")


TEXT_SLICE = 2500


def hw_package_show(cfg, pkg):
    """The full record of one package version, including its text.

    The text is fetched in slices of TEXT_SLICE code points (the
    Worker's ?text_offset / ?text_length parameters, 2.3.0): a
    whole-text response for a large package is the response most
    often cut short by a dropped connection. The assembled text
    is verified against the record's content SHA-256 before it is
    returned. A Worker too old to slice answers the first request
    with the full text and no text_total; that answer is used as
    it stands (and is likewise hash-verified)."""
    path = ("/admin/packages/"
            + urllib.parse.quote(str(pkg), safe=""))

    def fetch_slice(offset):
        # worker_admin already retries a dropped connection; a
        # slice that still fails is fetched again here, as a whole
        # — on a connection that drops a large share of calls (the
        # pattern audit.py documents for the Worker), a 45,000-char
        # text needs both layers before some slice's retries all
        # land on dropped calls. A refusal (a _WorkerRefused) is an
        # answer and is never retried at this layer.
        for round_ in range(3):
            try:
                return worker_admin(
                    cfg, "GET",
                    f"{path}?text_offset={offset}"
                    f"&text_length={TEXT_SLICE}")
            except _WorkerRefused:
                raise
            except ValueError:
                if round_ == 2:
                    raise
        raise AssertionError("unreachable")

    first = fetch_slice(0)
    total = first.get("text_total")
    if total is None:
        rec = first
    else:
        parts = [first.get("text") or ""]
        got = len(parts[0])
        while got < total:
            nxt = fetch_slice(got)
            if nxt.get("text_total") != total:
                raise ValueError(
                    "the package text changed while it was being "
                    "read — try Show again")
            chunk = nxt.get("text") or ""
            if not chunk:
                raise ValueError(
                    "the package text stopped arriving before it "
                    "was complete — try Show again")
            parts.append(chunk)
            got += len(chunk)
        rec = {**first, "text": "".join(parts)}
        rec.pop("text_offset", None)
        rec.pop("text_total", None)
    sha = hashlib.sha256(
        (rec.get("text") or "").encode("utf-8")).hexdigest()
    if rec.get("content_sha256") and rec["content_sha256"] != sha:
        raise ValueError(
            "the package text fetched from the Worker does not "
            "match its content SHA-256 — the copy read is not the "
            "stored text; try Show again")
    return rec


def hw_package_meta(cfg, pkg):
    """One package version's record without its text: status,
    content hash, trial, job counts. A one-character slice of the
    show endpoint carries the whole metadata in a small response
    (Worker 2.3.0); against an older Worker the same request
    returns the full record and the text is simply dropped here.
    Callers that need only the metadata (the student link) use
    this — fetching the full text to
    check a hash made Build-and-verify link download the package
    twice, which on a connection that drops calls took tens of
    seconds or failed outright (teacher's report, 2026-11-09)."""
    rec = worker_admin(
        cfg, "GET",
        "/admin/packages/" + urllib.parse.quote(str(pkg), safe="")
        + "?text_offset=0&text_length=1")
    rec.pop("text", None)
    rec.pop("text_offset", None)
    rec.pop("text_total", None)
    return rec


def hw_package_link(cfg, pkg, course=None, asg=None, page_base=None):
    """Build the student link for an open package and verify it the
    way pkg_admin.mjs does: the record is fetched, the link is
    parsed back and every parameter recovered, and the record is
    fetched again to confirm the package is still open with the
    same content hash. Returns {"link": ...}.

    The labels need no typing (2026-11-28, decision 7): the
    assignment label defaults to the package's base name (the
    pkg without its " v<n>" version suffix) and the course label
    is omitted when not supplied — the values come from the
    package record / the selected homework, not from typed
    course information."""
    pkg = str(pkg)
    course = str(course or "").strip()
    asg = str(asg or "").strip() or pkg.rsplit(" v", 1)[0]
    base = (page_base or "").strip() or STUDENT_PAGE_BASE
    rec = hw_package_meta(cfg, pkg)
    if rec.get("status") != "open":
        raise ValueError(
            f'package "{pkg}" is not open (status: '
            f'{rec.get("status")}); a student link is issued only '
            "for an open package")
    if not rec.get("content_sha256"):
        raise ValueError(
            f'the Worker record for "{pkg}" carries no content hash')
    params = {"w": (cfg.get("worker_base_url") or "").rstrip("/"),
              "pkg": pkg, "ph": rec["content_sha256"], "asg": asg}
    if course:
        params["course"] = course
    link = base + "?" + urllib.parse.urlencode(params)
    got = dict(urllib.parse.parse_qsl(
        urllib.parse.urlparse(link).query))
    for k, v in params.items():
        if got.get(k) != v:
            raise ValueError(
                f"link verification failed: parameter {k} did not "
                "round-trip; no link was issued")
    confirm = hw_package_meta(cfg, pkg)
    if confirm.get("status") != "open" \
            or confirm.get("content_sha256") != params["ph"]:
        raise ValueError(
            "link verification failed: the Worker no longer reports "
            f'"{pkg}" as open with the same content hash; no link '
            "was issued")
    return {"link": link, "pkg": pkg, "course": course or None,
            "asg": asg}


# ---------------------------------------------------------------- http

def http_json(url, token=None, params=None):
    """GET JSON following Canvas Link pagination. Returns a list."""
    out = []
    if params:
        url = url + "?" + urllib.parse.urlencode(params, doseq=True)
    while url:
        headers = {"User-Agent": audit.USER_AGENT}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=120) as resp:  # noqa: S310
            page = json.loads(resp.read().decode("utf-8"))
            link = resp.headers.get("Link") or ""
        if isinstance(page, list):
            out.extend(page)
        else:
            return page
        url = None
        for part in link.split(","):
            if 'rel="next"' in part:
                url = part.split(";")[0].strip().strip("<>")
    return out


class _StripCrossHostAuth(urllib.request.HTTPRedirectHandler):
    """Canvas file downloads redirect to a signed CDN URL, and the CDN
    rejects the request (401) if the Canvas Bearer token is forwarded
    to it. Drop the Authorization header when a redirect changes the
    host. (Verified against the real submission file, 2026-11-08:
    default opener 401 at the CDN host, stripped opener 200.)"""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and \
                urllib.parse.urlparse(newurl).netloc != \
                urllib.parse.urlparse(req.full_url).netloc:
            new.remove_header("Authorization")
        return new


_OPENER = urllib.request.build_opener(_StripCrossHostAuth())


def http_bytes(url, token=None):
    headers = {"User-Agent": audit.USER_AGENT}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers)
    with _OPENER.open(req, timeout=300) as resp:  # noqa: S310
        return resp.read()


# ---------------------------------------------------------------- canvas

def api_base(cfg):
    return cfg["canvas_base_url"].rstrip("/") + "/api/v1"


def fetch_courses(cfg):
    """Courses the scan considers — all active courses, plus sandbox
    courses (the teacher's direction, 2026-11-08, superseding the
    same day's published-only rule). Active enrollments are
    requested. Every course is returned except a deleted one:
    since v18 the Setup page lists all of them with checkboxes,
    so unpublished courses are shown (badged) rather than hidden —
    which is also how the teacher can see that a course exists but
    is not being scanned, and why."""
    rows = http_json(f"{api_base(cfg)}/courses",
                     token=cfg["canvas_token"],
                     params={"per_page": 100,
                             "enrollment_state": "active",
                             "state[]": ["available", "completed",
                                         "unpublished"]})
    out = []
    for c in rows:
        if c.get("workflow_state") == "deleted":
            continue
        if not (c.get("name") or c.get("course_code")):
            continue
        out.append({"id": c["id"],
                    "name": c.get("name") or c.get("course_code")
                    or str(c["id"]),
                    "course_code": c.get("course_code"),
                    "workflow_state": c.get("workflow_state"),
                    "enrollments": c.get("enrollments") or []})
    return out


def course_role(c):
    """"teacher", "ta", another enrolment type, or None when Canvas
    did not report the user's enrolments for the course."""
    types = [(e.get("type") or "").lower()
             for e in c.get("enrollments") or []]
    roles = [(e.get("role") or "") for e in c.get("enrollments") or []]
    if "teacher" in types or "TeacherEnrollment" in roles:
        return "teacher"
    if "ta" in types or "TaEnrollment" in roles:
        return "ta"
    return types[0] if types else None


def course_sandbox(c):
    return "sandbox" in ((c.get("name") or "") + " "
                         + (c.get("course_code") or "")).lower()


def course_published(c):
    return c.get("workflow_state") in ("available", "completed")


def course_auto(c):
    """Auto-checked in the Setup course list: the user is a teacher
    or TA/grader in the course, and the course is published — or a
    sandbox course, which is included in any state (sandbox
    courses are often left unpublished). A course whose enrolments
    Canvas did not report counts as a teaching course, as before:
    dropping a real course silently would be worse than scanning
    an extra one."""
    role = course_role(c)
    if role is not None and role not in ("teacher", "ta"):
        return False
    return course_published(c) or course_sandbox(c)


def teaching_courses(cfg):
    """The automatically scanned courses (see course_auto)."""
    return [c for c in fetch_courses(cfg) if course_auto(c)]


def scan_courses(cfg):
    """The courses a pass actually scans: the teacher's saved
    checkbox selection when one exists in the config, otherwise
    the automatic set (teaching_courses)."""
    wanted = cfg.get("course_ids")
    courses = fetch_courses(cfg)
    if isinstance(wanted, list):
        ids = {int(x) for x in wanted}
        return [c for c in courses if c["id"] in ids]
    auto = {c["id"] for c in courses if course_auto(c)}
    return [c for c in courses if c["id"] in auto]


def test_connection(cfg):
    if not cfg.get("canvas_token"):
        raise ValueError("no Canvas token saved yet (Setup step 1)")
    me = http_json(f"{api_base(cfg)}/users/self",
                   token=cfg["canvas_token"])
    return {"id": me.get("id"), "name": me.get("name")}


def fetch_assignments(cfg, course_id):
    rows = http_json(f"{api_base(cfg)}/courses/{course_id}/assignments",
                     token=cfg["canvas_token"], params={"per_page": 100})
    return [{"id": a["id"], "name": a.get("name"),
             "points_possible": a.get("points_possible"),
             "published": a.get("published"),
             "submission_types": a.get("submission_types")}
            for a in rows]


def fetch_assignment(cfg):
    return fetch_assignment_for(cfg, cfg.get("course_id"),
                                cfg.get("assignment_id"))


def fetch_assignment_for(cfg, course_id, assignment_id):
    return http_json(
        f"{api_base(cfg)}/courses/{course_id}"
        f"/assignments/{assignment_id}", token=cfg["canvas_token"])


def fetch_submissions_web(cfg):
    return fetch_submissions_for(cfg, cfg.get("course_id"),
                                 cfg.get("assignment_id"))


def fetch_submissions_for(cfg, course_id, assignment_id):
    url = (f"{api_base(cfg)}/courses/{course_id}"
           f"/assignments/{assignment_id}/submissions")
    return http_json(url, token=cfg["canvas_token"],
                     params={"include[]": "user", "per_page": 100})


def fetch_submissions_for_history(cfg, course_id, assignment_id):
    """Submissions with their submission_history (v32): every
    attempt of each student, each history entry a submission
    object with its own attempt, submitted_at and attachments.
    On demand only — the ordinary fetch stays latest-only."""
    url = (f"{api_base(cfg)}/courses/{course_id}"
           f"/assignments/{assignment_id}/submissions")
    return http_json(url, token=cfg["canvas_token"],
                     params={"include[]": ["user", "submission_history"],
                             "per_page": 100})


def fetch_bytes_web(cfg, url):
    return http_bytes(url, token=cfg["canvas_token"])


# ------------------------------------------------- history cache
#
# v34: one submission_history walk per assignment target serves
# the redownload estimate, the redownload run and the wall's
# attempts fetch. Before v34 each of the three fetched the history
# separately — three slow walks per target (each bounded by the
# 120 s HTTP timeout) inside what looked like one button press.
# The cache lives for the scan cache's TTL and is dropped wherever
# the scan cache is dropped (tests swap the fetchers per phase).

_HIST = {}
_HIST_LOCK = threading.Lock()


def fetch_history_cached(cfg, course_id, assignment_id):
    """fetch_submissions_for_history through the shared cache."""
    key = (str(course_id), str(assignment_id))
    now = time.time()
    with _HIST_LOCK:
        hit = _HIST.get(key)
        if hit and now - hit[0] < SCAN_TTL_S:
            return hit[1]
    subs = fetch_submissions_for_history(cfg, course_id, assignment_id)
    with _HIST_LOCK:
        _HIST[key] = (now, subs)
    return subs


def fetch_history_fresh(cfg, course_id, assignment_id):
    """fetch_submissions_for_history without the cache, and
    refresh the cache with the result (v75). A download that
    installs a package as the CURRENT attempt must work from
    a fresh listing: under the shared cache, a resubmission
    inside the TTL was downloaded from the older listing,
    over the newer package a fresh pass had already fetched.
    Previous-attempt enumeration keeps the cache
    (fetch_history_cached); only current-attempt downloads
    pay for the fresh walk."""
    subs = fetch_submissions_for_history(cfg, course_id, assignment_id)
    with _HIST_LOCK:
        _HIST[(str(course_id), str(assignment_id))] = (time.time(), subs)
    return subs


def clear_history_cache():
    with _HIST_LOCK:
        _HIST.clear()


def fetch_roster_maps(cfg, course_id=None):
    """user_id -> {sis_user_id, sis_login_id, section} from enrollments
    and sections, for the Gradebook CSV identity columns."""
    course_id = course_id or cfg.get("course_id")
    base = api_base(cfg)
    sections = http_json(f"{base}/courses/{course_id}/sections",
                         token=cfg["canvas_token"], params={"per_page": 100})
    sec_names = {s["id"]: s.get("name") for s in sections}
    enrollments = http_json(
        f"{base}/courses/{course_id}/enrollments",
        token=cfg["canvas_token"],
        params={"type[]": "StudentEnrollment", "per_page": 100,
                "include[]": "user"})
    out = {}
    for e in enrollments:
        user = e.get("user") or {}
        uid = str(e.get("user_id") or user.get("id") or "")
        if not uid:
            continue
        out[uid] = {
            "sis_user_id": user.get("sis_user_id") or "",
            "sis_login_id": user.get("login_id") or "",
            "email": user.get("email") or "",
            "section": sec_names.get(e.get("course_section_id")) or "",
            "sortable_name": user.get("sortable_name") or "",
        }
    return out


# ---------------------------------------------------------------- scan
#
# There is no course or assignment picker (the teacher's direction,
# 2026-11-08): the app scans every published course in which the
# user is a teacher or TA/grader (sandbox courses included, as
# before) and every published assignment in those courses, and
# works on whatever submissions it finds. A submission's identity
# everywhere below — downloads folder, result/final/examined
# stores, video file — is its unit key:
# "<course_id>_<assignment_id>_<user_id>" (filename-safe).

def unit_key(course_id, assignment_id, user_id):
    return f"{course_id}_{assignment_id}_{user_id}"


_SCAN = {"at": 0.0, "targets": [], "subs": {}, "rosters": {}}
_SCAN_LOCK = threading.Lock()
# Seconds a discovery scan is reused by the views. 600 matches
# the automatic pass interval: a view never needs Canvas data
# fresher than the last pass, and the previous 120 s made most
# page loads re-walk every course and assignment on Canvas.
SCAN_TTL_S = 600
# How many Canvas calls a scan runs at once (v31). The scan is a
# fan-out of independent per-course / per-assignment calls; run
# sequentially, its wall-clock time was the sum of every call's
# latency on a connection that drops calls.
SCAN_WORKERS = 6


def scan_targets(cfg, force=False):
    """[{course_id, course_name, assignment_id, assignment_name,
    points_possible}] for every published assignment in every
    scanned course. Cached for SCAN_TTL_S so the page's views do
    not re-walk Canvas on every poll; the passes and the manual
    download pass force=True. Per-course failures are logged and
    skipped, never fatal."""
    if not cfg.get("canvas_token"):
        return []
    now = time.monotonic()
    with _SCAN_LOCK:
        if not force and _SCAN["targets"] \
                and now - _SCAN["at"] < SCAN_TTL_S:
            return list(_SCAN["targets"])
    courses = scan_courses(cfg)

    def assignments_of(c):
        try:
            return c, fetch_assignments(cfg, c["id"])
        except Exception as e:  # noqa: BLE001 - logged, course skipped
            log_activity("auto", f"course {c.get('name')}: assignment "
                                 f"list failed — {type(e).__name__}: {e}")
            return c, []

    if len(courses) > 1:
        with ThreadPoolExecutor(max_workers=SCAN_WORKERS) as pool:
            per_course = list(pool.map(assignments_of, courses))
    else:
        per_course = [assignments_of(c) for c in courses]
    targets = []
    for c, assignments in per_course:
        for a in assignments:
            if a.get("published") is False:
                continue
            targets.append({
                "course_id": c["id"], "course_name": c.get("name"),
                "assignment_id": a["id"],
                "assignment_name": a.get("name"),
                "points_possible": a.get("points_possible")})
    with _SCAN_LOCK:
        _SCAN["targets"] = targets
        _SCAN["at"] = now
        _SCAN["subs"] = {}
        _SCAN["rosters"] = {}
    return list(targets)


def scan_submissions(cfg, target):
    """Raw Canvas submissions for one target, cached with the scan."""
    key = (target["course_id"], target["assignment_id"])
    with _SCAN_LOCK:
        if key in _SCAN["subs"]:
            return _SCAN["subs"][key]
    subs = fetch_submissions_for(cfg, target["course_id"],
                                 target["assignment_id"])
    with _SCAN_LOCK:
        _SCAN["subs"][key] = subs
    return subs


def prefetch_submissions(cfg, targets):
    """Fill the scan's submission cache for every target at once,
    SCAN_WORKERS calls in flight (v31). Failures are not cached:
    the caller's sequential pass retries that target and applies
    its own per-target skip, exactly as before."""
    with _SCAN_LOCK:
        missing = [t for t in targets
                   if (t["course_id"], t["assignment_id"])
                   not in _SCAN["subs"]]
    if len(missing) <= 1:
        return

    def fetch(t):
        try:
            return t, fetch_submissions_for(cfg, t["course_id"],
                                            t["assignment_id"])
        except Exception:  # noqa: BLE001 - retried by the caller
            return t, None

    with ThreadPoolExecutor(max_workers=SCAN_WORKERS) as pool:
        for t, subs in pool.map(fetch, missing):
            if subs is not None:
                with _SCAN_LOCK:
                    _SCAN["subs"][(t["course_id"],
                                   t["assignment_id"])] = subs


def roster_map_cached(cfg, course_id):
    """fetch_roster_maps with the scan's cache (v31): the wall
    asked Canvas for sections + enrollments on every load. The
    cache lives and dies with the scan (see scan_targets)."""
    with _SCAN_LOCK:
        hit = _SCAN["rosters"].get(course_id)
    if hit is not None:
        return hit
    roster = fetch_roster_maps(cfg, course_id)
    with _SCAN_LOCK:
        _SCAN["rosters"][course_id] = roster
    return roster


def store_get(store, key, user_id=None):
    """Store lookup by unit key only (v75). Before v75 a miss
    fell back to the pre-v16 bare user_id key, so a surviving
    legacy entry was read as every assignment's entry for
    that student: another assignment's check, final grade
    and examined mark could be displayed for this one, and
    shipped for it in the Gradebook CSV. A miss now returns
    None; every consumer already handles an absent unit
    entry, which is the ordinary state of an unchecked
    submission. (The user_id argument is retained for the
    call sites; it no longer takes part in the lookup.)"""
    return store.get(key)


def store_has(store, key, user_id=None):
    return store_get(store, key, user_id) is not None


# ---------------------------------------------------------------- state

def _state_file(cfg, name):
    return audit.data_dir(cfg) / name


def read_json_file(path, fallback):
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            return fallback
    return fallback


def write_json_atomic(path, obj):
    """Write JSON via a temp file + rename, so a reader in another
    thread (or a restart after a crash mid-write) never sees a
    truncated file."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def package_index(cfg):
    """Locally stored names and labels: {unit key: {user_name,
    course_id, course_name, assignment_id, assignment_name}},
    written whenever Canvas data is seen (see
    update_package_index). Disk-only views — the Cleanup page
    above all — read this instead of asking Canvas: cleanup is
    about local files and must not depend on the network, and
    the names of already-downloaded packages do not change."""
    return read_json_file(_state_file(cfg, "package-index.json"), {})


def update_package_index(cfg, rows):
    idx = package_index(cfg)
    changed = False
    for r in rows:
        key = r.get("key")
        if not key:
            continue
        entry = {"user_name": r.get("user_name"),
                 "course_id": r.get("course_id"),
                 "course_name": r.get("course_name"),
                 "assignment_id": r.get("assignment_id"),
                 "assignment_name": r.get("assignment_name"),
                 # Carried since v31 so the local-first prefill can
                 # show the submitted date without asking Canvas.
                 "submitted_at": r.get("submitted_at")}
        if idx.get(key) != entry:
            idx[key] = entry
            changed = True
    if changed:
        write_json_atomic(_state_file(cfg, "package-index.json"),
                          idx)
    return idx


def results_store(cfg):
    return read_json_file(_state_file(cfg, "audit-results.json"), {})


def finals_store(cfg):
    return read_json_file(_state_file(cfg, "final-grades.json"), {})


# ---------------------------------------------------------------- examined
#
# The teacher's work is examining the videos. A student counts as
# examined when the teacher hovers the wall tile (its audio plays),
# opens the zoom view, or ticks the Examined box in the submissions
# list. Unexamined students are marked and sorted first in both the
# list and the wall.

def examined_store(cfg):
    return read_json_file(_state_file(cfg, "examined.json"), {})


def set_examined(cfg, uid, examined, via="manual"):
    store = examined_store(cfg)
    if examined:
        store[str(uid)] = {"at": datetime.now(timezone.utc).isoformat(),
                           "via": via}
    else:
        store.pop(str(uid), None)
    _state_file(cfg, "examined.json").write_text(
        json.dumps(store, indent=2), encoding="utf-8")
    return store


# ---------------------------------------------------------------- time marks

def marks_store(cfg):
    return read_json_file(_state_file(cfg, "marks.json"), {})


def save_marks(cfg, store):
    _state_file(cfg, "marks.json").write_text(
        json.dumps(store, indent=2), encoding="utf-8")


def _mmss(t):
    t = int(round(float(t)))
    return f"{t // 60}:{t % 60:02d}"


def marks_text(cfg):
    """The combined marks file: grouped by student (name, email),
    marks in time order, each as mm:ss (percent of the take)."""
    store = marks_store(cfg)
    lines = ["Video wall time marks",
             "Exported " + datetime.now().astimezone().strftime(
                 "%Y-%m-%d %H:%M %Z"), ""]
    groups = sorted(store.values(),
                    key=lambda g: (g.get("name") or "").lower())
    if not groups:
        lines.append("(no marks yet)")
    for g in groups:
        head = g.get("name") or "(unknown student)"
        if g.get("email"):
            head += f" <{g['email']}>"
        lines.append(f"== {head} ==")
        for m in sorted(g.get("marks") or [], key=lambda m: m["t"]):
            entry = "  " + _mmss(m["t"])
            if m.get("note"):
                entry += f" - {m['note']}"
            lines.append(entry)
        lines.append("")
    return "\n".join(lines)


def downloaded_packages(cfg):
    """Every downloaded package on disk. Current layout is nested —
    downloads/<course_id>/<assignment_id>/<user_id>/ — and each
    record carries its unit key. Packages downloaded by earlier
    versions sit flat in downloads/<user_id>/; those are reported
    against the course/assignment the config still names (the pair
    the teacher last used), so existing work carries over."""
    root = audit.data_dir(cfg) / "downloads"
    nested, flat = [], []

    def add(into, folder, user_id, course_id, assignment_id):
        wavs = list(folder.glob("*.wav")) + list(folder.glob("*.mp3")) \
            + list(folder.glob("*.m4a")) + list(folder.glob("*.webm"))
        htmls = list(folder.glob("*.html"))
        # The media entry is an audio file in the audio form and
        # the fingerprint file in the fingerprint form (v48); the
        # record's audio_path names the package's own media, and
        # the audit checks decide the form from that file's
        # name — the same convention as the records the download
        # code itself builds.
        # The package's form decides which file that is (v67):
        # the fingerprint file whenever the folder holds one.
        # Before v67 the first audio file found won, so a stray
        # audio file beside a fingerprint package — a leftover
        # from an earlier download, a file placed in the folder
        # by hand — stood in for the package's media: the
        # acoustic check fingerprinted the wrong file, and the
        # integrity check, reading the package as the audio
        # form from that file's name, failed a healthy package
        # (or passed it only when the stray file happened to
        # be the original WAV). An audio file is the media
        # only in a folder holding no fingerprint file: the
        # audio form, or a legacy flat folder.
        fp_file = folder / audit.FINGERPRINT_ENTRY_NAME
        media = fp_file if fp_file.exists() else \
            (wavs[0] if wavs else fp_file)
        if (wavs or media.exists()) and htmls:
            key = unit_key(course_id, assignment_id, user_id) \
                if course_id and assignment_id else str(user_id)
            zip_file = folder / "package.zip"
            into.append({"user_id": str(user_id), "key": key,
                         "course_id": course_id,
                         "assignment_id": assignment_id,
                         "audio_path": str(media),
                         "html_path": str(htmls[0]),
                         "zip_path": str(zip_file)
                         if zip_file.exists() else None})

    if root.exists():
        for entry in sorted(root.iterdir()):
            if not entry.is_dir():
                continue
            if entry.name.isdigit():
                # a course folder (nested layout) or a legacy flat
                # folder whose user id is numeric: decide by shape —
                # a course folder holds assignment folders, which
                # hold user folders; a flat folder holds files.
                subdirs = [d for d in sorted(entry.iterdir())
                           if d.is_dir()]
                files = [f for f in entry.iterdir() if f.is_file()]
                if subdirs and not files:
                    for asg_dir in subdirs:
                        if not asg_dir.name.isdigit():
                            continue
                        for user_dir in sorted(asg_dir.iterdir()):
                            if user_dir.is_dir():
                                add(nested, user_dir, user_dir.name,
                                    int(entry.name), int(asg_dir.name))
                    continue
            add(flat, entry, entry.name, cfg.get("course_id") or None,
                cfg.get("assignment_id") or None)
    # One record per unit key. The same package can sit in both
    # layouts (downloaded flat by an early version, nested by a
    # later scan); the nested copy is the current one and wins,
    # so the student is never listed, checked or counted twice.
    seen = {p["key"] for p in nested}
    return nested + [p for p in flat if p["key"] not in seen]


def downloaded_attempt_packages(cfg):
    """Previous-attempt packages on disk (v35): for each canonical
    unit, every attempt-<n>/ subfolder holding its own media file
    (an audio file, or the fingerprint file in the v48 form) and
    submission.html. Each record mirrors a downloaded_packages
    record and adds "attempt_no", "attempt_key" ("<unit>::a<n>",
    the audit-results key for that attempt's own check) and
    "is_attempt". These are never units in their own right: the
    canonical lists, grades and Gradebook rows ignore them; only
    the checks, the attempt views and the video downloads use
    them, so a previous attempt can be checked and watched
    without ever becoming the grade of record."""
    out = []
    for pkg in downloaded_packages(cfg):
        folder = Path(pkg["html_path"]).parent
        for sub in sorted(folder.glob("attempt-*")):
            if not sub.is_dir():
                continue
            try:
                n = int(sub.name.split("-", 1)[1])
            except (IndexError, ValueError):
                continue
            wavs = list(sub.glob("*.wav")) + list(sub.glob("*.mp3")) \
                + list(sub.glob("*.m4a")) + list(sub.glob("*.webm"))
            htmls = list(sub.glob("*.html"))
            # The package's form decides the attempt's media,
            # as in downloaded_packages (v67): the fingerprint
            # file whenever the folder holds one.
            fp_file = sub / audit.FINGERPRINT_ENTRY_NAME
            media = fp_file if fp_file.exists() else \
                (wavs[0] if wavs else fp_file)
            if (not wavs and not media.exists()) or not htmls:
                continue
            zip_file = sub / "package.zip"
            out.append({**pkg,
                        "audio_path": str(media),
                        "html_path": str(htmls[0]),
                        "zip_path": str(zip_file)
                        if zip_file.exists() else None,
                        "attempt_no": n,
                        "attempt_key": f"{pkg['key']}::a{n}",
                        "is_attempt": True})
    return out


def suggested_final(check):
    """The grade that pre-fills the final-grade column (audit v2):
    the student's estimated grades, for every submission whose
    integrity checks verify (v70, 2026-11-28: pre-fill is not
    held back by the YouTube similarity - it is display only,
    and the teacher decides). None when an integrity check
    itself fails."""
    if not check:
        return None
    if not check.get("internally_consistent"):
        return None
    if check.get("injection_suspected"):
        return None
    g = check.get("estimated_grades") or {}
    if "completeness" in g and "accuracy" in g:
        return {"completeness": g["completeness"], "accuracy": g["accuracy"]}
    return None


def grades_total(grades):
    """Composite score (0-10): completeness + accuracy from a pair."""
    if not grades:
        return None
    c, a = grades.get("completeness"), grades.get("accuracy")
    if c is None or a is None:
        return None
    return int(c) + int(a)


def final_score(entry):
    """Composite score from a stored final-grade entry; accepts the
    current {"score"} shape and the earlier pair shape."""
    if not entry:
        return None
    if entry.get("score") is not None:
        return int(entry["score"])
    return grades_total(entry)


def suggested_score(check):
    return grades_total(suggested_final(check))


def youtube_video_path(cfg, key):
    """The locally downloaded YouTube take for one submission unit
    (the video wall's file), or a path that does not exist yet."""
    return audit.data_dir(cfg) / "videos" / f"{key}.mp4"


def youtube_video_file(cfg, key, user_id=None):
    """The unit's video file as it exists on disk: the unit-key name
    (v16+), falling back to the pre-v16 bare user_id name so takes
    downloaded by earlier versions keep working."""
    canonical = youtube_video_path(cfg, key)
    if canonical.exists() or not user_id or str(user_id) == key:
        return canonical
    legacy = audit.data_dir(cfg) / "videos" / f"{user_id}.mp4"
    return legacy if legacy.exists() else canonical


def _video_file_for(cfg, pkg):
    """The downloaded YouTube video a package is cross-checked
    against: a previous attempt's own file (v35), never the
    current attempt's; the current attempt's unit file, with the
    pre-v16 bare user_id fallback."""
    if pkg.get("is_attempt"):
        return attempt_video_path(cfg, pkg["key"], pkg["attempt_no"])
    return youtube_video_file(cfg, pkg["key"], pkg["user_id"])


def _youtube_result(cfg, pkg):
    """The acoustic YouTube cross-check entry for one package.
    It needs the downloaded YouTube video, so on a first pass
    (video still downloading in parallel) it records "not
    downloaded yet" and the pass that follows the download — or
    the follow-up stage of the same pass — completes it. It uses
    ffmpeg's Chromaprint fingerprint, not transcription, so it
    is fast (seconds) and needs no re-transcription setup. A
    failure here is recorded on the YouTube entry only, never as
    the package's error (the pre-v36 behaviour, kept)."""
    try:
        parsed = audit.parse_package(
            Path(pkg["html_path"]).read_text(encoding="utf-8"))
        if (parsed["verification"] or {}).get("youtube_link"):
            return audit.youtube_cross_check(
                pkg["audio_path"], _video_file_for(cfg, pkg),
                parsed, cfg)
        return {
            "available": False, "youtube_flag": False,
            "passed": None,
            "similarity": None, "acoustic_configured": False,
            "reason": "no YouTube link in the package"}
    except Exception as ye:  # noqa: BLE001 - recorded, not fatal
        return {"error": f"{type(ye).__name__}: {ye}",
                "youtube_flag": False, "passed": None,
                "available": False, "acoustic_configured": False}


def _check_one_package(cfg, pkg, base_entry):
    """Integrity + YouTube cross-check for one package. Pure with
    respect to the store: returns the finished entry for the caller
    to save."""
    entry = dict(base_entry or {})
    try:
        rep = audit.check_package(
            pkg["audio_path"], pkg["html_path"], cfg)
        rep.pop("parsed", None)
        entry.pop("error", None)
        entry.update(rep)
        entry["youtube"] = _youtube_result(cfg, pkg)
    except Exception as e:  # noqa: BLE001 - one bad package must
        entry["error"] = f"{type(e).__name__}: {e}"  # not stop the rest
    entry["checked_at"] = datetime.now(timezone.utc).isoformat()
    return entry


def _youtube_only_entry(cfg, pkg, base_entry):
    """Re-run only the acoustic cross-check of a stored entry and
    merge it (v36): the package itself is unchanged, so its
    fingerprints, receipt verification and injection flags stand;
    only the downloaded video moved."""
    entry = dict(base_entry or {})
    entry["youtube"] = _youtube_result(cfg, pkg)
    entry["checked_at"] = datetime.now(timezone.utc).isoformat()
    return entry


# ------------------------------------------------- incremental checks (v36)
#
# A check result is a deterministic function of its inputs: the
# package files (watermarked immutable — a new submission is a new
# submitted_at / attempt / ZIP hash), the downloaded YouTube video,
# the grading Worker that verifies the
# receipt, and the semantics of the check itself. The fingerprint
# below records exactly those inputs: the package ZIP's own
# SHA-256 (v75; before v75 the download watermark's recorded
# hash stood here, so a ZIP replaced on disk left the
# fingerprint unchanged), one small content hash (the HTML
# file, which carries the grades, critique and transcript
# claims), a size-and-full-hash signature for the large media
# files, and the check-schema number — so
# deciding that a package can be skipped costs little next to
# the check itself (hash recomputation, a Worker round trip and
# two Chromaprint fingerprints). The media files are guarded
# by a SHA-256 of every byte (v75; before v75 the signature
# hashed only the first and last megabyte, so an edit that
# preserved the size and both sampled regions — a spliced
# middle segment of the downloaded video, the middle of an
# audio-form package's WAV — was not detected). The content
# signatures survive the files being copied, which a
# modification-time signature did not (v38; before v38 the
# media signature was size and modification time, and the
# fingerprint recorded the app version in place of the
# check schema).

# Raised only when a change alters what a check computes or
# what its result means — never for a release as such. A stored
# fingerprint with no schema entry predates v38 and is judged
# on its remaining inputs (see _check_mode).
# Schema 3 (v59): the binding-currency check is gone, the
# YouTube cross-check follows the fingerprint similarity only
# (duration no longer passes or flags), and youtube_id_ok is
# None when the bundle claims no video hash — stored checks
# written under the old meanings are re-done.
# Schema 4 (v62): youtube_id_ok and grades_match are gone, the
# duplicated receipt field is collapsed to grade_receipt_ok,
# the YouTube cross-check follows the per-block fingerprint
# rule only (no duration diagnostics, no global-similarity
# threshold rule) — stored checks are re-done.
# Schema 5 (v64): the check-input fingerprint gains an
# app-check-era entry (see _package_check_inputs), so a
# degraded acoustic result stored before v64 is owed exactly
# one acoustic re-check under v64 — its stored "reason" may
# predate the machine-readable reasons, and its video may
# have been only partly downloaded at the first check.
# Schema 6 (v65): the YouTube cross-check measures an
# audio-form package (its media entry is the WAV) instead of
# reporting it not-fingerprint-format — the submitted
# fingerprint is computed from the WAV and the same blockwise
# rule runs — so a stored "old format" result predates the
# measurement and is re-done once.
# Schema 7 (v67): the cross-check retries a WAV ffmpeg
# cannot decode against a repaired copy (the WAV repair
# restored in audit.py), so a stored submitted-fingerprint-
# missing result for such a package predates the
# measurement; and a package record now names the
# fingerprint file as the media whenever the folder holds
# one, so a stored check computed over a stray audio file
# beside a fingerprint package predates the correction.
# Both are re-done once.
# Schema 8 (v70): the YouTube cross-check is display only - its
# result carries no threshold and no verdict (youtube_flag and
# content_flag are always False; passed records only that a
# comparison was measured) - so stored checks written under
# the flag meanings are re-done once.
CHECK_SCHEMA = 8

_HASH_BLOCK_BYTES = 1024 * 1024


def _media_sig(path):
    """[size, full SHA-256] of one file, or None when it is
    absent. The hash covers every byte, read in blocks (v75;
    before v75 it covered only the first and last megabyte,
    so a same-size change confined to the middle of a file
    over 2 MiB left the signature — and the stored verdict
    it guards — unchanged)."""
    try:
        p = Path(path)
        size = p.stat().st_size
        h = hashlib.sha256()
        with p.open("rb") as f:
            for block in iter(lambda: f.read(_HASH_BLOCK_BYTES),
                              b""):
                h.update(block)
    except OSError:
        return None
    return [size, h.hexdigest()]


def _package_check_inputs(cfg, pkg, dl_state):
    """The fingerprint of everything one package's stored check
    depends on (v36). (The dl_state argument is retained for
    the call sites; the download watermark is no longer a
    check input — v75.)"""
    folder = Path(pkg["html_path"]).parent
    zip_path = pkg.get("zip_path") or str(folder / "package.zip")
    # v75: the ZIP's own hash, computed from package.zip on
    # disk. Before v75 this input was the download watermark's
    # recorded zip_sha256, so a package.zip replaced on disk
    # (a manual swap, a backup restore, a sync tool's
    # reconciliation) left the fingerprint unchanged while
    # the bytes it named changed, and the stored check stood
    # for a package that was never hashed.
    try:
        zip_sha = audit.sha256_file(zip_path)
    except OSError:
        zip_sha = None
    try:
        html_sha = audit.sha256_file(pkg["html_path"])
    except OSError:
        html_sha = None
    # v73: the package's YouTube video ID. Before v73 the
    # fingerprint pinned the downloaded video file but not
    # the link the package carries, so a stored check could
    # stand — or re-run — against a video fetched for a
    # different link without any input recording the change.
    video_id = None
    try:
        parsed = audit.parse_package(
            Path(pkg["html_path"]).read_text(encoding="utf-8"))
        video_id = audit.youtube_video_id(
            (parsed.get("verification") or {}).get("youtube_link"))
    except Exception:  # noqa: BLE001 - the ID is one input among many
        video_id = None
    return {
        "zip_sha256": zip_sha,
        "audio": _media_sig(pkg["audio_path"]),
        "html_sha256": html_sha,
        "zip": _media_sig(zip_path),
        "video": _media_sig(_video_file_for(cfg, pkg)),
        "video_id": video_id,
        "worker": cfg.get("worker_base_url"),
        "check_schema": CHECK_SCHEMA,
        # v64: the app-check era. A stored fingerprint written
        # before v64 has no such entry; _classify_check_diff
        # treats the missing entry as an acoustic-side move,
        # so a degraded pre-v64 result earns exactly one
        # acoustic re-check under v64 (its reason may predate
        # the machine-readable reasons, and its video may
        # have been only partly downloaded at the first
        # check) and then stands, like any other result,
        # until its inputs or tooling change. A result that
        # did measure is not re-run for the era alone.
        "app_check_era": APP_VERSION,
        # v37: the acoustic tooling itself — the ffmpeg program
        # the fingerprinting runs through, by path, or None when
        # none is found. A degraded result (video present, no
        # similarity measured) is owed one retry when this
        # changes, and only then: before v37 a degraded result
        # was retried on every pass, so a machine whose
        # fingerprinting could not run re-ran the acoustic part
        # every 10 minutes to the same outcome. A path-only
        # change (the portable folder moved, a new drive letter)
        # does not by itself re-run a measured result.
        "acoustic_tool": audit.find_ffmpeg(),
    }


def _acoustic_degraded(existing):
    """True when the stored acoustic result never measured
    anything: the YouTube video was present, but no
    similarity was computed — Chromaprint unavailable or the
    fingerprinting failed — so the result rests on nothing.
    (The no-link and not-downloaded
    states have available False and are complete as they
    stand.) Since v37 a degraded result is owed one retry
    only when the acoustic tooling in the check fingerprint
    changes (see _check_mode); it is not retried on every
    pass, as v36 retried it."""
    yt = (existing or {}).get("youtube") or {}
    return bool(yt.get("available")) \
        and not yt.get("acoustic_configured") \
        and yt.get("similarity") is None


def _sig_current_form(sig):
    """True when a stored media signature is in the current
    [size, hex-digest] form. A signature in an older form —
    the pre-v38 size-and-modification-time pair — differs
    from a current signature in form, not necessarily in
    content; _classify_check_diff judges such a move by the
    package's content hashes instead."""
    return isinstance(sig, (list, tuple)) and len(sig) == 2 \
        and isinstance(sig[1], str) and len(sig[1]) == 64 \
        and all(c in "0123456789abcdef" for c in sig[1])


def _classify_check_diff(stored, current):
    """The one classification of how a stored check's inputs
    differ from the current inputs (v62): returns (diff,
    media_only, acoustic_side). diff is the set of input keys
    that moved, with a pre-v38 fingerprint's missing check-schema
    entry set aside (not a moved input). media_only is True when
    the moved keys are only media signatures while the ZIP's
    own hash and the HTML hash still pin the same package
    content, and the move is either confined to the video or
    a signature-form move (every moved stored signature
    predates the current form — the v38 migration case).
    acoustic_side is True when the move can affect only the
    acoustic part: media_only, or a move confined to the video
    or the acoustic tooling. A missing app-check-era entry in a pre-v64
    fingerprint is likewise acoustic-side only (v64): it is
    set aside from diff and reported through acoustic_side,
    so _check_mode can owe a degraded pre-v64 result its one
    re-check without a full check. Both _check_mode and the
    /api/youtube-check fingerprint refresh judge differences
    through this one implementation.

    v75: before v75 any move confined to the media
    signatures (audio / zip / video) was media_only while
    the watermark and HTML hash matched, so media bytes
    replaced on disk — the audio or the ZIP itself — earned
    at most the acoustic re-check, and usually none: the
    stored integrity verdict stood for bytes that were
    never hashed against the signed bundle. A current-form
    signature that moved now means the bytes moved, and an
    audio or ZIP move is a full-check move, never
    media-only; only a video-only move, or the legacy
    signature-form move above, remains media-only."""
    diff = {k for k in current if stored.get(k) != current.get(k)}
    if "check_schema" in diff and "check_schema" not in stored:
        diff.discard("check_schema")
    # A pre-v64 fingerprint has no app-check-era entry (v64):
    # the era move is folded into the acoustic side below, so
    # it can earn at most the one acoustic re-check a degraded
    # result is owed, never a full check.
    era_only = "app_check_era" in diff and "app_check_era" not in stored
    if era_only:
        diff.discard("app_check_era")
    moved_media = diff & {"audio", "zip", "video"}
    form_only = bool(moved_media) and all(
        not _sig_current_form(stored.get(k)) for k in moved_media)
    media_only = bool(
        diff and diff <= {"audio", "zip", "video"}
        and stored.get("zip_sha256")
        and stored.get("zip_sha256") == current.get("zip_sha256")
        and stored.get("html_sha256") == current.get("html_sha256")
        and (form_only or diff <= {"video"}))
    acoustic_side = bool(
        media_only or diff <= {"video", "video_id", "acoustic_tool"}
        or (era_only and not diff))
    return diff, media_only, acoustic_side


def _check_mode(existing, inputs, force):
    """What one package is owed: "full" for the whole check,
    "youtube" when only the acoustic part can have changed,
    or None when the stored check stands. An entry carrying
    an error, or no fingerprint (every store written before
    v36), is always owed a full check once.

    v37: a stored check whose fingerprint still matches stands
    even when its acoustic part is degraded (video present,
    nothing measured). v36 retried that case on every pass;
    re-running unchanged tooling on an unchanged video can
    only reproduce the same unmeasured result, so the retry
    is now owed only when the fingerprint's acoustic_tool
    entry changes — ffmpeg appearing where none was found,
    for example — and a fingerprint written before v37 has
    no such entry, so a degraded pre-v37 result earns exactly
    one retry under v37 and then stands. A tooling-path-only
    change does not re-run a result that did measure: the
    fingerprint is left as stored in that case, which is
    harmless — the decision is the same on every later pass.

    v38: the fingerprint records the check schema in place of
    the app version. A stored fingerprint with no schema entry
    predates v38; the schema difference alone is not a change
    of inputs (v38 check semantics are v37's), so it is set
    aside and the entry is judged on its remaining inputs. A
    pre-v38 fingerprint also carries media signatures in the
    old size-and-modification-time form; when the package's
    content hashes — the ZIP watermark and the HTML hash —
    still match, the package is byte-identical and only the
    signature form (or a copy of the files) differs, so the
    entry earns at most the acoustic re-check for a moved
    video signature, never a full check. Without a stored ZIP
    watermark to pin the content, that shortcut is not taken
    and the entry gets its one full check.

    v64: the check-input fingerprint carries an app-check-era
    entry. A stored fingerprint with no era entry predates
    v64; the era difference alone earns a degraded result
    exactly one acoustic re-check under v64 — the first check
    may have run against a still-downloading video and the
    stored reason may predate the machine-readable reasons —
    and a result that measured is not re-run for the era
    alone. The re-check stores the era, so it is not owed
    again: this is the v37 rule (no per-pass retrying) with
    one more trigger, not an exception to it.

    v75: the fingerprint's zip_sha256 is the package ZIP's
    own hash, and the media signatures are full-file hashes
    (see _package_check_inputs and _media_sig). A stored
    fingerprint written before v75 therefore differs in the
    era entry and earns its one full check on the upgrade,
    as at every version rise. Within v75, a moved audio or
    ZIP input is a full-check move (see _classify_check_diff):
    before v75 such a move was classified media-only while
    the download watermark and HTML hash matched, so media
    bytes replaced on disk never re-ran the integrity check
    and the stored verdict stood for unmeasured bytes."""
    if force:
        return "full"
    if existing is None or existing.get("error"):
        return "full"
    stored = existing.get("check_inputs")
    if not stored:
        return "full"
    if stored == inputs:
        return None
    diff, media_only, acoustic_side = _classify_check_diff(stored, inputs)
    if not diff:
        # Nothing but the v64 app-check era moved (a stored
        # fingerprint written before v64): a degraded result
        # is owed its one acoustic re-check under v64; a
        # result that measured stands.
        if acoustic_side and _acoustic_degraded(existing):
            return "youtube"
        return None
    if media_only:
        return "youtube" if "video" in diff else None
    if diff <= {"video", "video_id", "acoustic_tool"}:
        if diff == {"acoustic_tool"} \
                and not _acoustic_degraded(existing):
            return None
        return "youtube"
    return "full"


def run_checks(cfg, force=False, only_keys=None, stats=None):
    """Check the downloaded packages that are owed one, several in
    parallel (v36: incremental). A package whose stored check's
    "check_inputs" fingerprint still matches its inputs is skipped
    — its result is a deterministic function of those inputs, so
    re-running could only reproduce it. A package owed only an
    acoustic update (its video arrived or changed, or — for
    a result that never measured — the acoustic tooling
    changed) gets that part alone. Everything else — no
    stored check, an error entry, a changed package, a pre-v36
    entry with no fingerprint, or force — gets the full check.
    only_keys, when given, restricts the run to those store keys
    (the automatic pass's follow-up stage passes the packages that
    owe an acoustic check). Finished checks are written to
    audit-results.json at checkpoints (every ten completions)
    and once at the end of the run (v38; before v38 the file was
    rewritten after every package), so if the app is stopped
    mid-run the finished checks survive apart from the last few
    and the next pass re-runs only the ones still missing or
    failed. Previous attempts on
    disk are checked too (v35): an attempt's result is stored
    under its own "<unit>::a<n>" key, so it never overwrites —
    and is never read as — the current attempt's check, which
    alone feeds the suggested grades and Gradebook."""
    store = results_store(cfg)
    pkgs = downloaded_packages(cfg) + downloaded_attempt_packages(cfg)
    if only_keys is not None:
        wanted = set(only_keys)
        pkgs = [p for p in pkgs
                if (p.get("attempt_key") or p["key"]) in wanted]
    if stats is not None:
        # Filled before any early return (v36): a caller reporting
        # the run gets the full key set even when nothing was
        # considered or everything was skipped.
        stats.update({
            "total": sum(1 for p in pkgs if not p.get("is_attempt")),
            "attempt_total": sum(1 for p in pkgs
                                 if p.get("is_attempt")),
            "checked": 0, "errors": 0,
            "attempt_checked": 0, "attempt_errors": 0,
            "skipped": 0})
    if not pkgs:
        return store
    dl_state = read_json_file(_state_file(cfg, "download-state.json"),
                              {})
    jobs, skipped = [], 0
    for pkg in pkgs:
        skey = pkg.get("attempt_key") or pkg["key"]
        existing = store.get(skey) if pkg.get("is_attempt") \
            else store_get(store, pkg["key"], pkg["user_id"])
        inputs = _package_check_inputs(cfg, pkg, dl_state)
        mode = _check_mode(existing, inputs, force)
        if mode is None:
            skipped += 1
        else:
            jobs.append((pkg, mode, inputs, existing))
    if skipped:
        log_activity("check", f"integrity checks: {skipped} "
                              "unchanged package(s) skipped — "
                              "stored checks stand")
    if stats is not None:
        stats["skipped"] = skipped
    if not jobs:
        return store
    results_path = _state_file(cfg, "audit-results.json")
    lock = threading.Lock()
    done = [0]

    def work(job):
        pkg, mode, inputs, existing = job
        key = pkg["key"]
        skey = pkg.get("attempt_key") or key
        label = f"student {pkg['user_id']}" + (
            f" ({pkg['course_id']}/{pkg['assignment_id']})"
            if pkg.get("course_id") else "") + (
            f" attempt {pkg['attempt_no']}"
            if pkg.get("is_attempt") else "")
        if mode == "youtube":
            log_activity("check", "acoustic re-check started — "
                                  f"{label}")
            entry = _youtube_only_entry(cfg, pkg, existing)
        else:
            log_activity("check", f"integrity check started — {label}")
            entry = _check_one_package(cfg, pkg, existing)
        if not entry.get("error"):
            # The fingerprint of the inputs as they stood when this
            # run was planned: if a file changed mid-check, the next
            # pass sees the mismatch and re-runs. An error entry
            # keeps no usable fingerprint, so it is always retried.
            entry["check_inputs"] = inputs
        if stats is not None:
            with lock:
                if pkg.get("is_attempt"):
                    stats["attempt_errors" if entry.get("error")
                          else "attempt_checked"] += 1
                else:
                    stats["errors" if entry.get("error")
                          else "checked"] += 1
        with lock:
            store[skey] = entry
            done[0] += 1
            if done[0] % 10 == 0:
                write_json_atomic(results_path, store)
        if entry.get("error"):
            log_activity("check",
                         f"integrity check FAILED — {label}: "
                         f"{entry['error']}")
        else:
            verdict = "clean" if entry.get("internally_consistent") \
                else "FLAGGED"
            if (entry.get("youtube") or {}).get("passed"):
                verdict += ", YouTube similarity measured"
            kind = "acoustic re-check" if mode == "youtube" \
                else "integrity check"
            log_activity("check", f"{kind} done — {label} ({verdict})")
        return entry

    if len(jobs) == 1:
        work(jobs[0])
    else:
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(work, jobs))
    with lock:
        write_json_atomic(results_path, store)
    return store


# ---------------------------------------------------------------- auto pipeline

AUTO_STATE = {"running": False, "last": None, "summary": "not run yet"}
_AUTO_LOCK = threading.Lock()
AUTO_INTERVAL_S = 600  # seconds between automatic passes


def _log_download_record(rec):
    name = rec.get("user_name") or f"student {rec.get('user_id')}"
    where = f" [{rec['target_label']}]" if rec.get("target_label") else ""
    if rec.get("not_in_format"):
        log_activity(
            "download",
            f"attempt {rec.get('attempt')} for {name}{where} is not "
            f"a package ({rec.get('holds')}) — not downloaded")
    elif rec.get("rejected") and rec.get("skipped"):
        log_activity(
            "download",
            f"attempt {rec.get('attempt')} for {name}{where}: "
            "package ZIP rejected on an earlier run — not fetched")
    elif "error" in rec:
        log_activity("download", f"submission for {name}{where}: {rec['error']}")
    elif rec.get("skipped"):
        # v37: say how the skip was decided and what it cost, so
        # the log cannot be read as a download that then turned
        # out unnecessary. A pre-fetch skip (the normal case
        # since v32) matched the Canvas listing against the
        # local download record and fetched no bytes at all;
        # the fallback fetched the ZIP and matched its hash.
        if rec.get("fetched_bytes"):
            log_activity(
                "download",
                f"submission for {name}{where} unchanged — skipped "
                f"(ZIP fetched, {rec['fetched_bytes']} bytes, and "
                "its hash matched the local record)")
        else:
            log_activity(
                "download",
                f"submission for {name}{where} unchanged — skipped "
                "(checked against the local record, 0 bytes "
                "downloaded)")
    else:
        log_activity("download", f"submission downloaded — {name}{where}")


def _is_unchanged_skip(rec):
    """True when a download record is a pre-fetch skip: the
    Canvas listing matched the local download record and no
    bytes were fetched (the v32 skip rule, decided from the
    listing alone). The other kinds _log_download_record
    renders — a download, a not-in-format attempt, a
    rejected package, an error, and the fallback skip that
    did fetch the ZIP and matched its hash — are not
    unchanged skips and keep their individual lines."""
    return (bool(rec.get("skipped"))
            and not rec.get("fetched_bytes")
            and not rec.get("rejected")
            and not rec.get("not_in_format")
            and "error" not in rec)


class _DownloadLogSummary:
    """v71: one download target's Activity log. Records are
    fed in as the target's download produces them; a record
    for something that actually happened is logged at once
    by _log_download_record, exactly as before, while an
    unchanged skip is only counted. flush(), called when
    the target is done, emits the counted skips as one
    summary line, so a pass over many assignments no longer
    writes a line per unchanged submission."""

    def __init__(self, label):
        self._label = label
        self.listed = 0
        self.unchanged = 0

    def record(self, rec):
        rec = {**rec, "target_label": self._label}
        self.listed += 1
        if _is_unchanged_skip(rec):
            self.unchanged += 1
            return
        _log_download_record(rec)

    def flush(self):
        if self.unchanged:
            log_activity(
                "download",
                f"[{self._label}] {self.listed} submissions "
                f"listed, {self.unchanged} unchanged — "
                "0 bytes downloaded")


def _download_state_keys(cfg):
    """The watermark keys in the download state, as a set:
    "<course_id>:<assignment_id>:<user_id>" (plus
    ":attempt-<n>" for earlier attempts). Read before a
    pass begins, it is what tells a download of a package
    the app already knew about (changed) from a first
    download (new)."""
    state = read_json_file(
        audit.data_dir(cfg) / "download-state.json", {})
    return set(state) if isinstance(state, dict) else set()


def _classify_download_records(records, known_keys, key_prefix):
    """v72: one pass's outcome totals from its download
    records. A record carrying an error counts as an
    error; an unchanged skip (v71's _is_unchanged_skip,
    and the fallback skip whose fetched ZIP matched the
    local record by hash) counts as unchanged; a download
    counts as changed when its watermark key —
    "<key_prefix>:<user_id>" — was already in known_keys
    when the pass began, and as new otherwise. Records
    for attempts that are not packages (not_in_format)
    and packages already on record as rejected count in
    none of the four totals; each keeps its individual
    log line, as before."""
    counts = {"new": 0, "changed": 0, "unchanged": 0, "errors": 0}
    for rec in records:
        if "error" in rec:
            counts["errors"] += 1
        elif _is_unchanged_skip(rec):
            counts["unchanged"] += 1
        elif rec.get("skipped"):
            if not rec.get("rejected"):
                counts["unchanged"] += 1
        elif rec.get("not_in_format"):
            continue
        elif key_prefix is not None and \
                f"{key_prefix}:{rec.get('user_id')}" in known_keys:
            counts["changed"] += 1
        else:
            counts["new"] += 1
    return counts


def _check_canvas_line(counts):
    """v72: the one outcome sentence of a Check Canvas
    pass, stated the same way in the dashboard result
    span, the Activity log and the automatic pass's
    summary."""
    return (f"Check Canvas: {counts['new']} new downloaded, "
            f"{counts['changed']} changed downloaded, "
            f"{counts['unchanged']} unchanged, "
            f"{counts['errors']} errors.")


def download_target(cfg, target, force=False):
    """Download the packages of one scanned assignment into its own
    nested folder, watermarked under its own key prefix. Records are
    annotated with the assignment label for the Activity log."""
    cid, aid = target["course_id"], target["assignment_id"]
    label = f"{target.get('course_name')} / {target.get('assignment_name')}"

    agg = _DownloadLogSummary(label)
    subs = fetch_submissions_for(cfg, cid, aid)
    with _SCAN_LOCK:
        _SCAN["subs"][(cid, aid)] = subs
    records = audit.download_packages(
        cfg,
        fetch_submissions_fn=lambda c: subs,
        fetch_bytes_fn=fetch_bytes_web, force=force,
        progress_fn=agg.record, subdir=f"{cid}/{aid}",
        key_prefix=f"{cid}:{aid}")
    agg.flush()
    return records


def _integrity_text(check):
    """The wall's one-line integrity state for a stored check
    (shared by wall_students and the attempts rows, v32)."""
    check = check or {}
    if check.get("injection_suspected"):
        flags = check.get("injection_flags") or []
        return ("injection flag @ " + audit.mmss(flags[0]["at_s"])
                if flags else "injection flag")
    if check and not check.get("internally_consistent", True):
        return "integrity FAILED"
    if check:
        return "clean"
    return "not checked"


# ---------------------------------------------------------------- redownload
#
# The Redownload tool (v32), in dashboard section 2: a filtered,
# on-demand download pass. Its filters reuse the shared view
# semantics (course and homework by name, student text, submitted
# date range, examined, graded); its scope adds previous attempts;
# its Force option re-fetches even present, unchanged packages.
# Before a run it shows an estimate (counts and bytes over
# the resolved selection; v62: no download-rate calibration
# and no time estimate); the run itself is
# a background thread whose progress the panel polls.

REDL_STATE = {"running": False, "done": 0, "total": 0,
              "bytes_done": 0, "bytes_total": 0, "started_at": None,
              "seconds": None, "summary": "", "estimate": None,
              "downloaded": 0, "skipped": 0, "errors": 0,
              "phase": "", "targets_done": 0, "targets_total": 0,
              "target_errors": 0, "rejected": 0, "not_in_format": []}
_REDL_LOCK = threading.Lock()


def _rd_norm_filters(body):
    body = body or {}
    return {
        "course": str(body.get("course") or ""),
        "hw": str(body.get("hw") or ""),
        "student": str(body.get("student") or "").strip().lower(),
        "from": str(body.get("from") or ""),
        "to": str(body.get("to") or ""),
        "exam": body.get("exam") if body.get("exam") in
                ("all", "examined", "unexamined") else "all",
        "graded": body.get("graded") if body.get("graded") in
                  ("all", "graded", "ungraded") else "all",
        "scope": "previous" if body.get("scope") == "previous"
                 else "current",
        "force": bool(body.get("force")),
    }


def _rd_date_ok(submitted_at, f):
    if not f["from"] and not f["to"]:
        return True
    if not submitted_at:
        return False
    day = str(submitted_at)[:10]
    if f["from"] and day < f["from"]:
        return False
    if f["to"] and day > f["to"]:
        return False
    return True


def _rd_needs(state, folder, wkey, attempt, submitted_at, sub_id,
              force):
    """Whether one package must be fetched: mirrors the download
    code's pre-fetch skip (watermark attempt + submitted_at +
    submission id, and the package files on disk — the ZIP, the
    HTML, and the media entry: the WAV, or the fingerprint file
    in its place in the v48 form)."""
    if force:
        return True
    mark = state.get(wkey)
    if not mark:
        return True
    if mark.get("attempt") != attempt \
            or mark.get("submitted_at") != submitted_at \
            or mark.get("submission_id") != sub_id:
        return True
    return not ((folder / "package.zip").exists()
                and (folder / "submission.html").exists()
                and ((folder / "submission-audio.wav").exists()
                     or (folder / audit.FINGERPRINT_ENTRY_NAME)
                     .exists()))


def _record_attempt_formats(cfg, entries):
    """Merge one history walk's non-package attempts into
    attempt-formats.json: {unit_key: {attempt_no: holds}} (v34).
    This is how the submissions table later knows a missing
    previous attempt was never in package format — knowledge the
    redownload tool already paid a history walk for, kept locally
    so the table itself never fetches."""
    if not entries:
        return
    path = _state_file(cfg, "attempt-formats.json")
    data = read_json_file(path, {})
    changed = False
    for key, att_map in entries.items():
        cur = data.setdefault(key, {})
        for att_no, holds in att_map.items():
            if cur.get(att_no) != holds:
                cur[att_no] = holds
                changed = True
    if not changed:
        return
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def redownload_plan(cfg, f):
    """Resolve a redownload selection to package items (one per
    student attempt in scope) plus the per-target student sets the
    run downloads. Examined / graded follow the stores and the
    package grades, as the views define them.

    v62: the plan covers current attempts only and its
    "not_in_format" and "rejected" lists are empty (the
    previous-attempt history machinery is removed); the keys
    are kept for the estimate and status shapes.

    v65: scope "previous" is honoured again, as before v62 —
    the history walk comes from the shared cache, and the
    plan also returns the previous attempts that are not in
    package format ("not_in_format": student, attempt, what
    the attempt holds) and those already recorded as rejected
    ("rejected"), so the estimate and the run's summary can
    show them instead of dropping them silently. The v62
    form planned a "previous" scope as the current attempts
    while the panel still offered the scope and the table
    still directed the teacher to it."""
    require_canvas(cfg)
    checks = results_store(cfg)
    finals = finals_store(cfg)
    examined = examined_store(cfg)
    state = read_json_file(_state_file(cfg, "download-state.json"), {})
    dl_root = audit.data_dir(cfg) / "downloads"
    local = {p["key"]: p for p in downloaded_packages(cfg)}
    items = []
    not_in_format = []
    rejected = []
    fmt_entries = {}
    by_target = {}
    want_prev = f["scope"] == "previous"
    for t in scan_targets(cfg):
        if f["course"] and (t.get("course_name") or "") != f["course"]:
            continue
        if f["hw"] and (t.get("assignment_name") or "") != f["hw"]:
            continue
        cid, aid = t["course_id"], t["assignment_id"]
        hist_by_user = {}
        if want_prev:
            try:
                for hs in fetch_history_cached(cfg, cid, aid):
                    huid = str(hs.get("user_id")
                               or (hs.get("user") or {}).get("id") or "")
                    if not huid:
                        continue
                    hist = hs.get("submission_history") or []
                    hist_by_user[huid] = hist
                    # Format knowledge for the table: every
                    # earlier attempt of every student in this
                    # target, not just the filtered selection.
                    cur_att = hs.get("attempt")
                    for h in hist:
                        if not isinstance(h, dict):
                            continue
                        ha = h.get("attempt")
                        if ha is None or ha == cur_att:
                            continue
                        hatts = h.get("attachments") or []
                        if any(a["filename"].lower().endswith(".zip")
                               for a in hatts):
                            continue
                        fmt_entries.setdefault(
                            unit_key(cid, aid, huid), {})[str(ha)] = \
                            audit.describe_attempt_files(hatts)
            except Exception:  # noqa: BLE001 - history is an add-on;
                hist_by_user = {}  # the estimate then covers current
        for sub in scan_submissions(cfg, t):
            user = sub.get("user") or {}
            uid = str(sub.get("user_id") or user.get("id") or "")
            if not uid:
                continue
            atts = sub.get("attachments") or []
            zip_att = next((a for a in atts
                            if a["filename"].lower().endswith(".zip")),
                           None)
            if not zip_att:
                continue
            name = user.get("name") or ""
            if f["student"] and f["student"] not in name.lower() \
                    and f["student"] not in uid.lower():
                continue
            if not _rd_date_ok(sub.get("submitted_at"), f):
                continue
            key = unit_key(cid, aid, uid)
            check = store_get(checks, key, uid)
            graded = (
                grades_total((check or {}).get("estimated_grades"))
                is not None
                or final_score(store_get(finals, key, uid)) is not None
                or (key in local and bool(_package_grades(local[key]))))
            if f["graded"] == "graded" and not graded:
                continue
            if f["graded"] == "ungraded" and graded:
                continue
            is_examined = store_has(examined, key, uid)
            if f["exam"] == "examined" and not is_examined:
                continue
            if f["exam"] == "unexamined" and is_examined:
                continue
            folder = dl_root / str(cid) / str(aid) / uid
            base = {"key": key, "course_id": cid, "assignment_id": aid,
                    "course_name": t.get("course_name"),
                    "assignment_name": t.get("assignment_name"),
                    "user_id": uid, "user_name": name}
            items.append({**base, "attempt": sub.get("attempt"),
                          "current": True,
                          "submitted_at": sub.get("submitted_at"),
                          "size": zip_att.get("size") or 0,
                          "needs_fetch": _rd_needs(
                              state, folder, f"{cid}:{aid}:{uid}",
                              sub.get("attempt"),
                              sub.get("submitted_at"), sub.get("id"),
                              f["force"])})
            entry = by_target.setdefault(
                (cid, aid), {"target": t, "user_ids": set()})
            entry["user_ids"].add(uid)
            if want_prev:
                seen = {sub.get("attempt")}
                for h in hist_by_user.get(uid) or []:
                    if not isinstance(h, dict):
                        continue
                    ha = h.get("attempt")
                    if ha is None or ha in seen:
                        continue
                    seen.add(ha)
                    hatts = h.get("attachments") or []
                    hzip = next((a for a in hatts if a["filename"]
                                 .lower().endswith(".zip")), None)
                    if not hzip:
                        # Not a package attempt: counted and
                        # listed, never downloaded (v34).
                        not_in_format.append(
                            {**base, "attempt": ha, "current": False,
                             "submitted_at": h.get("submitted_at"),
                             "holds": audit.describe_attempt_files(
                                 hatts)})
                        continue
                    wkey = f"{cid}:{aid}:{uid}:attempt-{ha}"
                    stored_h = state.get(wkey) or {}
                    if not f["force"] and stored_h.get("rejected") \
                            and stored_h.get("attempt") == ha \
                            and stored_h.get("submitted_at") \
                            == h.get("submitted_at") \
                            and stored_h.get("submission_id") \
                            == (h.get("id") or sub.get("id")):
                        # Rejected on an earlier run and on
                        # record: reported, never fetched (v34).
                        rejected.append(
                            {**base, "attempt": ha, "current": False,
                             "submitted_at": h.get("submitted_at")})
                        continue
                    items.append({**base, "attempt": ha,
                                  "current": False,
                                  "submitted_at": h.get("submitted_at"),
                                  "size": hzip.get("size") or 0,
                                  "needs_fetch": _rd_needs(
                                      state, folder / f"attempt-{ha}",
                                      wkey,
                                      ha, h.get("submitted_at"),
                                      h.get("id") or sub.get("id"),
                                      f["force"])})
    _record_attempt_formats(cfg, fmt_entries)
    targets = [{"target": v["target"],
                "user_ids": sorted(v["user_ids"])}
               for v in by_target.values()]
    return {"items": items, "targets": targets,
            "not_in_format": not_in_format, "rejected": rejected}


def redownload_estimate(cfg, body):
    """Counts and bytes for a redownload selection (v62: no
    download-rate calibration and no time estimate — the
    calibration helpers are removed from audit.py). v65: with
    scope "previous" the counts and bytes cover the previous
    attempts in scope as well, and the plan's not-in-format
    list and rejected count are reported, as before v62."""
    f = _rd_norm_filters(body)
    plan = redownload_plan(cfg, f)
    fetch = [i for i in plan["items"] if i.get("needs_fetch")]
    est = {"packages": len(plan["items"]), "to_fetch": len(fetch),
           "present": len(plan["items"]) - len(fetch),
           "bytes": sum(int(i.get("size") or 0) for i in fetch)}
    est["scope"] = f["scope"]
    est["not_in_format"] = [
        {"user_name": n.get("user_name"), "attempt": n.get("attempt"),
         "holds": n.get("holds")} for n in plan["not_in_format"]]
    est["rejected"] = len(plan["rejected"])
    return est


def start_redownload(cfg, body):
    """Start a redownload run and return at once (v34).

    Before v34 this handler ran the estimate and the plan
    synchronously — with "Include previous attempts" that is two
    full history walks (one uncached history call per target, each
    bounded by the 120 s HTTP timeout) before the run thread
    fetched the history a third time, so on a slow connection the
    button's own request hung for minutes and the panel looked
    frozen. Now the POST only arms the state and spawns the
    thread; planning (one cached walk per target, shared with the
    estimate the page already made) happens inside it, and the
    status reports a "planning" phase with the targets walked so
    far. A target whose history fetch or download fails is
    logged and counted, and the run continues with the next
    target — before v34 one such failure stopped the whole run."""
    f = _rd_norm_filters(body)
    with _REDL_LOCK:
        if REDL_STATE["running"]:
            return {"started": False, "already_running": True}
        REDL_STATE.update({
            "running": True, "phase": "planning",
            "targets_done": 0, "targets_total": 0,
            "done": 0, "total": 0,
            "bytes_done": 0, "bytes_total": 0,
            "started_at": datetime.now(timezone.utc).isoformat(),
            "t0": time.monotonic(), "seconds": None, "summary": "",
            "estimate": None,
            "downloaded": 0, "skipped": 0, "errors": 0,
            "target_errors": 0, "rejected": 0, "not_in_format": [],
            "checks": {}})

    def run():
        t0 = time.monotonic()
        nif_seen = set()
        try:
            plan = redownload_plan(cfg, f)
            with _REDL_LOCK:
                # The plan's not-in-format list covers the whole
                # selection even if a later target fails.
                REDL_STATE["not_in_format"] = [
                    {"user_name": n.get("user_name"),
                     "attempt": n.get("attempt"),
                     "holds": n.get("holds")}
                    for n in plan["not_in_format"]]
                REDL_STATE["rejected"] = len(plan["rejected"])
                nif_seen = {(n["user_name"], n["attempt"])
                            for n in REDL_STATE["not_in_format"]}
            fetch_items = [i for i in plan["items"]
                            if i.get("needs_fetch")]
            est = {"packages": len(plan["items"]),
                   "to_fetch": len(fetch_items),
                   "present": len(plan["items"]) - len(fetch_items),
                   "bytes": sum(int(i.get("size") or 0)
                                for i in fetch_items)}
            with _REDL_LOCK:
                REDL_STATE["total"] = est["to_fetch"]
                REDL_STATE["bytes_total"] = est["bytes"]
                REDL_STATE["estimate"] = {
                    k: est[k] for k in
                    ("to_fetch", "bytes", "present", "packages")}
                REDL_STATE["targets_total"] = len(plan["targets"])
                REDL_STATE["phase"] = "running"
            for entry in plan["targets"]:
                t = entry["target"]
                cid, aid = t["course_id"], t["assignment_id"]
                label = (f"{t.get('course_name')} / "
                         f"{t.get('assignment_name')}")
                agg = _DownloadLogSummary(label)

                def progress(rec, label=label, agg=agg):
                    agg.record(rec)
                    with _REDL_LOCK:
                        if rec.get("not_in_format"):
                            k = (rec.get("user_name"),
                                 rec.get("attempt"))
                            if k not in nif_seen:
                                nif_seen.add(k)
                                REDL_STATE["not_in_format"].append(
                                    {"user_name": rec.get("user_name"),
                                     "attempt": rec.get("attempt"),
                                     "holds": rec.get("holds")})
                        elif "error" in rec:
                            REDL_STATE["errors"] += 1
                            if rec.get("rejected"):
                                # Newly rejected this run; the
                                # plan's count covered only the
                                # ones already on record.
                                REDL_STATE["rejected"] += 1
                        elif rec.get("skipped"):
                            # A rejected skip was counted from
                            # the plan; it is not "unchanged".
                            if not rec.get("rejected"):
                                REDL_STATE["skipped"] += 1
                        else:
                            REDL_STATE["downloaded"] += 1
                            REDL_STATE["done"] += 1
                        REDL_STATE["bytes_done"] += \
                            rec.get("fetched_bytes", 0)

                try:
                    # v65: scope "previous" downloads the earlier
                    # attempts too, from the history walk
                    # (include_history); every other scope — and
                    # every automatic pass — downloads current
                    # attempts only, as since v62.
                    # v75: both branches fetch the listing fresh.
                    # The history walk includes each submission's
                    # current attempt, and the current scope's
                    # listing came from the scan cache; under
                    # either cache a resubmission inside the TTL
                    # was downloaded from the older listing over
                    # the newer package already on disk. The
                    # plan's enumeration keeps the cache — only
                    # the downloads pay for fresh listings.
                    if f["scope"] == "previous":
                        subs = fetch_history_fresh(cfg, cid, aid)
                        audit.download_packages(
                            cfg,
                            fetch_submissions_fn=lambda c, s=subs: s,
                            fetch_bytes_fn=fetch_bytes_web,
                            force=f["force"],
                            progress_fn=progress,
                            subdir=f"{cid}/{aid}",
                            key_prefix=f"{cid}:{aid}",
                            user_ids=entry["user_ids"],
                            include_history=True)
                    else:
                        # v75: a fresh listing, as download_target
                        # fetches for the automatic pass; the
                        # fresh listing replaces the scan cache's
                        # copy, so the views that follow the run
                        # see what the run saw.
                        subs = fetch_submissions_for(cfg, cid, aid)
                        with _SCAN_LOCK:
                            _SCAN["subs"][(cid, aid)] = subs
                        audit.download_packages(
                            cfg,
                            fetch_submissions_fn=lambda c, s=subs: s,
                            fetch_bytes_fn=fetch_bytes_web,
                            force=f["force"],
                            progress_fn=progress,
                            subdir=f"{cid}/{aid}",
                            key_prefix=f"{cid}:{aid}",
                            user_ids=entry["user_ids"])
                except Exception as e:  # noqa: BLE001 - one target
                    # must not stop the run (v34)
                    log_activity(
                        "download",
                        f"redownload: {label} failed — "
                        f"{type(e).__name__}: {e}; continuing")
                    with _REDL_LOCK:
                        REDL_STATE["target_errors"] += 1
                agg.flush()
                with _REDL_LOCK:
                    REDL_STATE["targets_done"] += 1
            # v66: the run ends by checking what it fetched —
            # current attempts and previous attempts alike.
            # Before v66 the run only downloaded, and no check
            # pass was tied to it: a fetched package (above all
            # a previous attempt, which no other path fetches)
            # sat "not checked" until the next automatic pass,
            # up to ten minutes later, with nothing in the
            # panel saying so. The incremental pass is the
            # automatic pass's own: unchanged packages are
            # skipped on their stored fingerprints, so the
            # cost is the newly fetched work.
            chk_stats = {}
            try:
                run_checks(cfg, stats=chk_stats)
            except Exception as e:  # noqa: BLE001 - reported, not fatal
                log_activity(
                    "check", "redownload follow-up checks stopped "
                             f"early: {type(e).__name__}: {e}")
                chk_stats = {}
            with _REDL_LOCK:
                REDL_STATE["checks"] = chk_stats
            secs = time.monotonic() - t0
            with _REDL_LOCK:
                REDL_STATE["seconds"] = secs
                REDL_STATE["phase"] = "finished"
                summary = (
                    f"{REDL_STATE['downloaded']} downloaded, "
                    f"{REDL_STATE['skipped']} unchanged, "
                    f"{REDL_STATE['errors']} failed")
                if REDL_STATE["target_errors"]:
                    summary += (f"; {REDL_STATE['target_errors']} "
                                "assignment(s) could not be read")
                if REDL_STATE["not_in_format"]:
                    summary += (f"; {len(REDL_STATE['not_in_format'])} "
                                "previous attempt(s) not in package "
                                "format")
                if REDL_STATE["rejected"]:
                    summary += (f"; {REDL_STATE['rejected']} previous "
                                "attempt(s) rejected (ZIP on record)")
                if chk_stats:
                    summary += (
                        f"; integrity checks: "
                        f"{chk_stats.get('checked', 0)} submission(s)"
                        f" and {chk_stats.get('attempt_checked', 0)} "
                        f"previous attempt(s) checked"
                        + (f", {chk_stats.get('errors', 0) + chk_stats.get('attempt_errors', 0)} "
                           "failed" if (chk_stats.get("errors")
                                        or chk_stats.get(
                                            "attempt_errors"))
                           else ""))
                REDL_STATE["summary"] = summary
                nbytes = REDL_STATE["bytes_done"]
        except Exception as e:  # noqa: BLE001 - reported in the panel
            with _REDL_LOCK:
                REDL_STATE["phase"] = "finished"
                REDL_STATE["summary"] = (
                    f"redownload stopped early: {type(e).__name__}: {e}")
        finally:
            with _REDL_LOCK:
                REDL_STATE["running"] = False
            log_activity("download", "redownload finished — "
                                     f"{REDL_STATE['summary']}")

    threading.Thread(target=run, daemon=True).start()
    return {"started": True}


def redownload_status():
    with _REDL_LOCK:
        st = {k: v for k, v in REDL_STATE.items() if k != "t0"}
        t0 = REDL_STATE.get("t0")
    if st.get("running") and t0 is not None:
        elapsed = time.monotonic() - t0
        st["elapsed_s"] = elapsed
        bd, bt = st.get("bytes_done", 0), st.get("bytes_total", 0)
        if bd > 0 and elapsed > 0 and bt > bd:
            st["remaining_s"] = (bt - bd) / (bd / elapsed)
        elif bt <= bd:
            st["remaining_s"] = 0.0
        else:
            st["remaining_s"] = 0.0
    elif st.get("seconds") is not None:
        st["elapsed_s"] = st["seconds"]
    return st


# ---------------------------------------------------------------- wall attempts


def attempt_video_path(cfg, key, attempt_no):
    """The wall video file of one previous attempt (v32): the
    current attempt's is youtube_video_path(cfg, key)."""
    return audit.data_dir(cfg) / "videos" / f"{key}-attempt-{attempt_no}.mp4"


def _split_unit_key(key):
    parts = str(key).split("_")
    if len(parts) < 3:
        return None
    return parts[0], parts[1], "_".join(parts[2:])


def wall_attempts(cfg, key):
    """Attempt rows for one submission unit, from disk (v32): the
    current attempt (canonical folder) plus every attempt-<n>
    folder, ordered by attempt number. Each row parses its own
    submission.html, so zooming an attempt tile shows that
    attempt's grades, critique and transcript. Grades of record
    and finals stay with the current attempt: previous rows carry
    no final. Since v35 a previous row carries its own stored
    check (under "<unit>::a<n>") and its real integrity text."""
    split = _split_unit_key(key)
    if not split:
        return []
    cid, aid, uid = split
    folder = audit.data_dir(cfg) / "downloads" / cid / aid / uid
    if not folder.is_dir():
        return []
    idx = package_index(cfg).get(key) or {}
    state = read_json_file(_state_file(cfg, "download-state.json"), {})
    checks = results_store(cfg)
    exp = effective_expected_package(cfg, cid, aid)[0]
    name = idx.get("user_name") or f"Student {uid}"
    context = " · ".join(x for x in (idx.get("course_name"),
                                     idx.get("assignment_name")) if x)

    def make(subfolder, attempt_no, submitted_at, current, sid):
        html_path = subfolder / "submission.html"
        if not html_path.exists():
            return None
        html_text = html_path.read_text(encoding="utf-8")
        parsed = audit.parse_package(html_text)
        ver = parsed["verification"]
        grades = parsed["grading_grades"] or parsed["summary_grades"]
        if current:
            local = youtube_video_file(cfg, key, uid)
            acheck = store_get(checks, key, uid)
            integrity = _integrity_text(acheck)
            examined = store_has(examined_store(cfg), key, uid)
            final = final_score(store_get(finals_store(cfg), key, uid))
        else:
            local = attempt_video_path(cfg, key, attempt_no)
            acheck = checks.get(f"{key}::a{attempt_no}")
            integrity = _integrity_text(acheck)
            examined = False
            final = None
        return {"id": sid, "unit_key": key, "user_id": uid,
                "name": name, "context": context,
                "course_name": idx.get("course_name"),
                "assignment_name": idx.get("assignment_name"),
                "submitted_at": submitted_at,
                "attempt": attempt_no, "attempt_no": attempt_no,
                "is_current": current,
                "attempt_label": (
                    (f"Attempt {attempt_no}" if attempt_no is not None
                     else "Current attempt")
                    + (" · current" if current else " · previous")),
                "source": "canvas",
                "video_url": f"/media/local/{local.name}"
                             if local.exists() else None,
                "video_proxy_url": _proxy_url_for(
                    local, "/media/local") if local.exists() else None,
                "youtube": ver.get("youtube_link"),
                "downloaded": local.exists(),
                "duration_s": ver.get("duration_s"),
                "completeness": grades.get("completeness"),
                "accuracy": grades.get("accuracy"),
                "score": grades_total(grades),
                "examined": examined, "final_score": final,
                "integrity": integrity,
                "check": acheck,
                "pkg": ver.get("pkg"),
                "expected_pkg": exp,
                "pkg_mismatch": pkg_mismatch(exp, ver.get("pkg")),
                "critique": _grading_text(html_text),
                "transcript": [{"t": t, "text": text}
                               for t, text in parsed["timed_lines"]
                               if t is not None]}

    rows = []
    mark = state.get(f"{cid}:{aid}:{uid}") or {}
    cur = make(folder, mark.get("attempt"),
               mark.get("submitted_at") or idx.get("submitted_at"),
               True, key)
    if cur:
        rows.append(cur)
    for sub in sorted(folder.glob("attempt-*")):
        if not sub.is_dir():
            continue
        try:
            n = int(sub.name.split("-", 1)[1])
        except (IndexError, ValueError):
            continue
        m = state.get(f"{cid}:{aid}:{uid}:attempt-{n}") or {}
        row = make(sub, n, m.get("submitted_at"), False, f"{key}::a{n}")
        if row:
            rows.append(row)
    rows.sort(key=lambda r: (r["attempt_no"] is None,
                             r["attempt_no"] or 0))
    return rows


def fetch_unit_attempts(cfg, key):
    """Download one unit's attempts on demand (v32): the history
    fetch for its assignment, restricted to this student, with
    previous attempts stored per attempt. Returns the rows.
    v75: the history fetch is fresh, not the shared cache —
    this download installs the unit's current attempt, and
    under the cache a resubmission inside the TTL was
    downloaded from the older listing over the newer package
    already on disk."""
    split = _split_unit_key(key)
    if not split:
        raise ValueError("unknown submission")
    cid, aid, uid = split
    target = next((t for t in scan_targets(cfg)
                   if str(t["course_id"]) == cid
                   and str(t["assignment_id"]) == aid), None)
    if target is None:
        raise ValueError("that course / homework is not in the "
                         "current scan")
    subs = fetch_history_fresh(cfg, int(cid), int(aid))
    audit.download_packages(
        cfg, fetch_submissions_fn=lambda c: subs,
        fetch_bytes_fn=fetch_bytes_web, subdir=f"{cid}/{aid}",
        key_prefix=f"{cid}:{aid}", user_ids={uid})
    existing = package_index(cfg).get(key) or {}
    update_package_index(cfg, [{
        "key": key,
        "user_name": existing.get("user_name"),
        "course_id": int(cid),
        "course_name": existing.get("course_name")
                       or target.get("course_name"),
        "assignment_id": int(aid),
        "assignment_name": existing.get("assignment_name")
                           or target.get("assignment_name"),
        "submitted_at": existing.get("submitted_at")}])
    return wall_attempts(cfg, key)



def pending_work(cfg):
    """What a pass still owes: submissions with no complete package
    on disk, downloaded packages with no finished integrity check
    (a failed one, or one whose inputs have moved since it was
    stored — the v36 fingerprint decision in _check_mode), wall
    videos not yet downloaded, and partial video files (.part)
    left by an interrupted download. This is the resume scan:
    work left incomplete when the page or the app was closed
    shows up here and the pass does it again."""
    root = audit.data_dir(cfg)
    local = downloaded_packages(cfg)
    local_keys = {p["key"] for p in local}
    n_dl = 0
    for s in canvas_submission_index(cfg):
        if s.get("complete") and s["key"] not in local_keys:
            n_dl += 1
    checks = results_store(cfg)
    # v36: "owed a check" is the run_checks decision itself — the
    # same fingerprint comparison — so this count and the work a
    # pass then does cannot disagree. (Before v36 the test was
    # "no entry, an error entry, or a YouTube part still marked
    # not-downloaded while its video exists"; each of those is a
    # case the fingerprint decision also catches.)
    dl_state = read_json_file(_state_file(cfg, "download-state.json"),
                              {})
    n_chk = 0
    for p in local:
        entry = store_get(checks, p["key"], p["user_id"])
        if _check_mode(entry, _package_check_inputs(cfg, p, dl_state),
                       False) is not None:
            n_chk += 1
    # Previous attempts owe the same work (v35): a check of their
    # own, and their own wall video.
    att_pkgs = downloaded_attempt_packages(cfg)
    for p in att_pkgs:
        entry = checks.get(p["attempt_key"])
        if _check_mode(entry, _package_check_inputs(cfg, p, dl_state),
                       False) is not None:
            n_chk += 1
    n_vid = 0
    try:
        # v39: a downloaded video recorded under an old format
        # tag (or with no record) is owed a re-download too.
        # v73: a downloaded video whose recorded source is not
        # the current link's video (or which has no source
        # record) is owed one too.
        n_vid = sum(1 for st in wall_students(cfg)
                    if st["source"] != "demo" and st.get("youtube")
                    and (not st.get("downloaded")
                         or not _video_format_current(
                             cfg, youtube_video_file(
                                 cfg, st["id"], st["user_id"]))
                         or not _video_source_current(
                             cfg, youtube_video_file(
                                 cfg, st["id"], st["user_id"]),
                             audit.youtube_video_id(st["youtube"]))))
        for p in att_pkgs:
            _att_vid = attempt_video_path(cfg, p["key"],
                                          p["attempt_no"])
            try:
                parsed = audit.parse_package(
                    Path(p["html_path"]).read_text(encoding="utf-8"))
                _att_link = (parsed["verification"] or {}).get(
                    "youtube_link")
            except Exception:  # noqa: BLE001 - advisory only
                _att_link = None
            if _att_vid.exists() and _video_format_current(cfg,
                                                           _att_vid) \
                    and _video_source_current(
                        cfg, _att_vid,
                        audit.youtube_video_id(_att_link)
                        if _att_link else None):
                continue
            if _att_link:
                n_vid += 1
    except Exception:  # noqa: BLE001 - the count is advisory only
        n_vid = 0
    vids_dir = root / "videos"
    parts = list(vids_dir.glob("*.part")) if vids_dir.exists() else []
    return {"packages": n_dl, "checks": n_chk, "videos": n_vid,
            "partial_videos": len(parts)}


def auto_pipeline(cfg, download_fn=None, checks_fn=None, video_fn=None):
    """One automatic pass, so new homework reaches the wall without
    the teacher pressing buttons: scan every published course the
    user teaches or TAs (sandbox courses included) and every
    published assignment in them, download new/changed packages,
    then run the integrity checks (the YouTube cross-check included)
    and the YouTube video downloads in parallel with each other.
    A pass with no Canvas token does nothing and says so in the
    Activity panel. Individual failures are counted, never fatal.
    Work left incomplete by an earlier pass (or by the app being
    closed) is not tracked as done anywhere, so this pass simply
    does it again."""
    if not cfg.get("canvas_token"):
        AUTO_STATE.update(
            {"last": datetime.now(timezone.utc).isoformat(),
             "summary": "waiting: no Canvas token saved yet"})
        log_activity("auto", "automatic pass waiting — no Canvas token "
                             "saved yet")
        return dict(AUTO_STATE)
    if not _AUTO_LOCK.acquire(blocking=False):
        return {"skipped": "a pass is already running"}
    AUTO_STATE["running"] = True
    summary = ""
    try:
        pend = pending_work(cfg)
        if any(pend.values()):
            log_activity(
                "auto",
                "Check Canvas started — work to do (new or left "
                "incomplete): "
                f"{pend['packages']} submission download(s), "
                f"{pend['checks']} integrity check(s), "
                f"{pend['videos']} video download(s)"
                + (f", {pend['partial_videos']} partial video file(s) "
                   "to resume" if pend["partial_videos"] else ""))
        else:
            log_activity("auto", "Check Canvas started — everything is "
                                 "up to date; checking for anything new")
        if download_fn is not None:
            records = download_fn()
            outcome_counts = _classify_download_records(
                records, set(), None)
        else:
            records = []
            outcome_counts = {"new": 0, "changed": 0,
                              "unchanged": 0, "errors": 0}
            known_keys = _download_state_keys(cfg)
            for t in scan_targets(cfg, force=True):
                target_records = download_target(cfg, t)
                records.extend(target_records)
                target_counts = _classify_download_records(
                    target_records, known_keys,
                    f"{t['course_id']}:{t['assignment_id']}")
                for kind in outcome_counts:
                    outcome_counts[kind] += target_counts[kind]
        video_fn = video_fn or download_youtube_medium
        outcome = {"got": 0, "failed": 0}

        def do_checks(only_keys=None):
            try:
                if checks_fn is not None:
                    checks_fn()
                else:
                    # v36: the automatic pass is incremental —
                    # unchanged packages keep their stored checks.
                    run_checks(cfg, only_keys=only_keys)
            except Exception as e:  # noqa: BLE001 - logged, videos go on
                log_activity("check", "integrity checks stopped early: "
                                      f"{type(e).__name__}: {e}")

        def do_videos():
            try:
                students = wall_students(cfg)
            except Exception as e:  # noqa: BLE001 - logged, checks go on
                log_activity("video", "video list unavailable: "
                                      f"{type(e).__name__}: {e}")
                return
            for st in students:
                if st["source"] == "demo" or not st.get("youtube"):
                    continue
                if st.get("downloaded") and not _refresh_stale_video(
                        cfg, youtube_video_file(cfg, st["id"],
                                                st["user_id"]),
                        st["youtube"]):
                    continue
                log_activity("video", "video download started — "
                                      f"{st['name']}")
                try:
                    video_fn(cfg, st["id"], st["youtube"])
                    _dl_file = audit.data_dir(cfg) / "videos" \
                        / f"{st['id']}.mp4"
                    if _dl_file.exists():
                        _record_video_format(cfg, _dl_file)
                        _record_video_source(
                            cfg, _dl_file,
                            audit.youtube_video_id(st["youtube"]))
                    outcome["got"] += 1
                    log_activity("video", "video downloaded — "
                                          f"{st['name']}")
                except Exception as e:  # noqa: BLE001 - counted, continues
                    outcome["failed"] += 1
                    log_activity("video", "video download failed — "
                                          f"{st['name']}: {e}")
            # Previous attempts' videos too (v35): each attempt's
            # own YouTube link, stored under its attempt file name
            # so its acoustic cross-check can run.
            att_rows = []
            try:
                for p in downloaded_packages(cfg):
                    att_rows.extend(
                        r for r in wall_attempts(cfg, p["key"])
                        if not r["is_current"])
            except Exception as e:  # noqa: BLE001 - logged, checks go on
                log_activity("video", "attempt video list unavailable: "
                                      f"{type(e).__name__}: {e}")
            for r in att_rows:
                if not r.get("youtube"):
                    continue
                if r.get("downloaded") and not _refresh_stale_video(
                        cfg, attempt_video_path(cfg, r["unit_key"],
                                                r["attempt_no"]),
                        r["youtube"]):
                    continue
                stem = f"{r['unit_key']}-attempt-{r['attempt_no']}"
                log_activity("video", "video download started — "
                                      f"{r['name']} "
                                      f"(attempt {r['attempt_no']})")
                try:
                    video_fn(cfg, stem, r["youtube"])
                    _dl_file = audit.data_dir(cfg) / "videos" \
                        / f"{stem}.mp4"
                    if _dl_file.exists():
                        _record_video_format(cfg, _dl_file)
                        _record_video_source(
                            cfg, _dl_file,
                            audit.youtube_video_id(r["youtube"]))
                    outcome["got"] += 1
                    log_activity("video", "video downloaded — "
                                          f"{r['name']} "
                                          f"(attempt {r['attempt_no']})")
                except Exception as e:  # noqa: BLE001 - counted, continues
                    outcome["failed"] += 1
                    log_activity("video", "video download failed — "
                                          f"{r['name']} "
                                          f"(attempt {r['attempt_no']}): {e}")

        # Integrity checks and video downloads are independent once
        # the packages are on disk, so they run at the same time.
        t_chk = threading.Thread(target=do_checks, daemon=True)
        t_vid = threading.Thread(target=do_videos, daemon=True)
        t_chk.start()
        t_vid.start()
        t_chk.join()
        t_vid.join()
        # Follow-up: the acoustic YouTube cross-check inside the
        # integrity checks needs the downloaded video, which the
        # parallel stage may only just have fetched. When this pass
        # downloaded a video, run the checks once more for every
        # package whose stored check no longer matches its current
        # inputs, so the cross-check completes in the same pass
        # instead of waiting for the next one.
        # v74: the owed set is the _check_mode decision itself,
        # not only the "not downloaded" entries (available False).
        # The parallel check stage plans its input fingerprint at
        # pass start and measures against whichever video file is
        # on disk at that moment, so for a unit whose video the
        # video stage was replacing as stale (v73) the check stage
        # re-measured the OLD video, stored its similarity again,
        # and pinned the old file's signature beside the new
        # link's video ID. That stored result is measured
        # (available True), so the pre-v74 follow-up excluded it
        # and the pass finished with the wrong video's similarity
        # standing — the 0.5458 case survived a full v73 pass.
        # Judged by _check_mode after the downloads, that same
        # entry is owed an acoustic re-check (its video input
        # moved), whichever way the parallel race fell: measured
        # against the old file, interrupted while the file was
        # missing, or measured against the new file under a
        # fingerprint planned before it arrived.
        if outcome["got"]:
            try:
                store_now = results_store(cfg)
                dl_now = read_json_file(
                    _state_file(cfg, "download-state.json"), {})
                owed = []
                for p in downloaded_packages(cfg):
                    if _video_file_for(cfg, p).exists() \
                            and _check_mode(
                                store_get(store_now, p["key"],
                                          p["user_id"]),
                                _package_check_inputs(cfg, p, dl_now),
                                False) is not None:
                        owed.append(p["key"])
                for p in downloaded_attempt_packages(cfg):
                    if _video_file_for(cfg, p).exists() \
                            and _check_mode(
                                store_now.get(p["attempt_key"]),
                                _package_check_inputs(cfg, p, dl_now),
                                False) is not None:
                        owed.append(p["attempt_key"])
            except Exception:  # noqa: BLE001 - advisory only
                owed = []
            if owed:
                log_activity("check", "YouTube videos arrived — running "
                                      "the acoustic cross-checks for "
                                      f"{len(owed)} submission(s)")
                # v36: only the owed packages run, and each is owed
                # just its acoustic part (see run_checks).
                do_checks(only_keys=set(owed))
        # v69: wall proxies for videos that lack one (downloads
        # from before v69, or a generation that failed). Queued
        # in the background; the pass does not wait for encodes.
        try:
            n_proxy = queue_missing_proxies(cfg)
            if n_proxy:
                log_activity("video", "wall proxy generation queued "
                                      f"for {n_proxy} video(s)")
        except Exception:  # noqa: BLE001 - advisory only
            pass
        # v72: the pass's summary is the one Check Canvas
        # outcome sentence. The checks and video downloads
        # that follow the downloads keep their own log
        # lines, as before.
        summary = _check_canvas_line(outcome_counts)
    except Exception as e:  # noqa: BLE001 - recorded, never fatal
        summary = f"pass stopped early: {type(e).__name__}: {e}"
    finally:
        AUTO_STATE.update(
            {"running": False,
             "last": datetime.now(timezone.utc).isoformat(),
             "summary": summary})
        log_activity("auto", f"pass finished — {summary}")
        _AUTO_LOCK.release()
    return dict(AUTO_STATE)


def kick_auto(reason):
    """Start an automatic pass now, in a background thread. Called
    the moment a Canvas token becomes available (saved in Setup),
    so the teacher does not wait for the next 10-minute pass. A
    no-op in effect when a pass is already running (auto_pipeline
    declines under its lock)."""
    log_activity("auto", f"automatic work triggered — {reason}")
    threading.Thread(
        target=lambda: auto_pipeline(load_web_config()),
        daemon=True).start()


def auto_loop():
    """Automatic passes while the app runs: one at startup, then
    every AUTO_INTERVAL_S. Started from main() only (not when the
    module is imported by tests)."""
    while True:
        try:
            auto_pipeline(load_web_config())
        except Exception:  # noqa: BLE001 - the loop must not die
            pass
        time.sleep(AUTO_INTERVAL_S)


# ------------------------------------------------------- package gate (v51)

def expected_packages(cfg):
    """The per-assignment expected prompt packages, as stored:
    a map "course_id_assignment_id" -> "name vN" (the teacher's
    explicit choice). An assignment with no entry takes the
    default: the latest version of the package most of its
    submissions were graded under. Set by the teacher in the
    Grades back to Canvas section."""
    return read_json_file(
        _state_file(cfg, "expected-packages.json"), {})


def expected_package(cfg, course_id, assignment_id):
    """The stored choice only: "name vN", or None when no
    choice is stored (the majority default applies)."""
    return expected_packages(cfg).get(
        f"{course_id}_{assignment_id}")


def save_expected_package(cfg, course_id, assignment_id, pkg):
    """Store the teacher's choice: "name vN", or None to clear
    the entry (the majority default applies again)."""
    store = expected_packages(cfg)
    key = f"{course_id}_{assignment_id}"
    if pkg is None:
        store.pop(key, None)
    else:
        store[key] = pkg
    _state_file(cfg, "expected-packages.json").write_text(
        json.dumps(store, indent=2), encoding="utf-8")
    return store


def pkg_name(pkg):
    """A prompt package's name without its version. Packages
    are "name vN", and the gate matches on the name alone
    (v52, the teacher's choice): a submission graded under an
    earlier or later version of the same package is the same
    homework, not a mismatch."""
    m = re.match(r"^(.*) v\d+$", pkg or "")
    return m.group(1) if m else (pkg or "")


def pkg_mismatch(expected, pkg):
    """True when an expected package is in force and the
    submission's known package is a different package (names
    compared, versions ignored). An unknown package (not
    downloaded, not checked) never mismatches: the gate acts
    on what is known."""
    return bool(expected and pkg
                and pkg_name(pkg) != pkg_name(expected))


def pkg_version(pkg):
    """A prompt package's version number: the N in "name vN",
    or 0 when the string carries no version."""
    m = re.match(r"^.* v(\d+)$", pkg or "")
    return int(m.group(1)) if m else 0


def majority_package(cfg, course_id, assignment_id):
    """The package most of this assignment's downloaded
    submissions were graded under: groups are counted by
    package name, and the result is the latest version of
    the winning name found among the submissions (v53 — the
    selector's default; matching itself ignores versions).
    A tie for the largest group means no majority. Each
    downloaded package counts once, by its known package
    (its stored check's, else its own parsed value)."""
    checks = results_store(cfg)
    counts, latest = {}, {}
    for p in downloaded_packages(cfg):
        if str(p.get("course_id")) != str(course_id) \
                or str(p.get("assignment_id")) != str(assignment_id):
            continue
        check = store_get(checks, p["key"], p["user_id"]) or {}
        pkg = check.get("pkg") or _package_pkg(p)
        if not pkg:
            continue
        name = pkg_name(pkg)
        counts[name] = counts.get(name, 0) + 1
        if pkg_version(pkg) >= pkg_version(latest.get(name, "")):
            latest[name] = pkg
    if not counts:
        return None
    top = max(counts.values())
    winners = [n for n, c in counts.items() if c == top]
    return latest[winners[0]] if len(winners) == 1 else None


def effective_expected_package(cfg, course_id, assignment_id):
    """The expected package actually in force for an
    assignment, as (pkg, source): the teacher's stored choice
    (source "set"), or the majority default when no choice is
    stored (source "majority"), or (None, "none") when no
    majority exists yet. There is no off state (v53): the
    gate always has the majority default behind it."""
    stored = expected_package(cfg, course_id, assignment_id)
    if stored:
        return stored, "set"
    pkg = majority_package(cfg, course_id, assignment_id)
    return (pkg, "majority") if pkg else (None, "none")


def submission_pkg(cfg, key, uid, check=None):
    """A submission's known prompt package: its stored check's
    when one has run, else the downloaded package's own parsed
    value, else None."""
    pkg = (check or {}).get("pkg")
    if pkg:
        return pkg
    local = next((p for p in downloaded_packages(cfg)
                  if p["key"] == key), None)
    return _package_pkg(local) if local else None


# ---------------------------------------------------------------- gradebook

def build_gradebook_rows(cfg, course_id=None, assignment_id=None):
    """Rows for one assignment's Canvas Gradebook CSV, plus warnings.

    Format per Instructure's grade-import article: columns in the order
    Student, ID, SIS User ID, SIS Login ID, Section, then one assignment
    column headed "<Assignment name> (<assignment id>)"; the second row
    is the Points Possible row. A blank score cell leaves the student's
    grade unchanged on import. Scores are completeness + accuracy
    (each 0-5) unless the assignment's points_possible says otherwise:
    when it is not 10, the two scales are summed and scaled to it.
    """
    require_canvas(cfg)
    course_id = course_id or cfg.get("course_id")
    assignment_id = assignment_id or cfg.get("assignment_id")
    if not course_id or not assignment_id:
        raise ValueError("a course and assignment are required")
    assignment = fetch_assignment_for(cfg, course_id, assignment_id)
    name = assignment.get("name") or f"Assignment {assignment_id}"
    points = assignment.get("points_possible")
    points = 10 if points is None else points
    subs = fetch_submissions_for(cfg, course_id, assignment_id)
    roster = fetch_roster_maps(cfg, course_id)
    checks = results_store(cfg)
    finals = finals_store(cfg)
    exp = effective_expected_package(cfg, course_id,
                                     assignment_id)[0]
    local = {p["key"]: p for p in downloaded_packages(cfg)} \
        if exp else {}
    rows, warnings = [], []
    for sub in subs:
        user = sub.get("user") or {}
        uid = str(sub.get("user_id") or user.get("id") or "")
        if not uid:
            continue
        key = unit_key(course_id, assignment_id, uid)
        rmap = roster.get(uid, {})
        student = rmap.get("sortable_name") or user.get("sortable_name") \
            or user.get("name") or uid
        _check = store_get(checks, key, uid) or {}
        _pkg = _check.get("pkg")
        if not _pkg and key in local:
            _pkg = _package_pkg(local[key])
        mismatch = pkg_mismatch(exp, _pkg)
        total = final_score(store_get(finals, key, uid))
        source = "teacher entry" if total is not None else None
        if total is None:
            total = suggested_score(_check or None)
            source = "student grade (integrity clean)" \
                if total is not None else None
        score = ""
        if mismatch:
            # The gate (v51): a submission graded under another
            # assignment's package exports no score for this
            # one, whatever grade it carries.
            total = None
            source = None
            warnings.append(
                f"{student}: prompt package mismatch — submitted "
                f"under {_pkg}; this assignment expects {exp} "
                "(score left blank)")
        elif total is not None:
            score = total if float(points) == 10 else \
                round(total * float(points) / 10, 2)
            if isinstance(score, float) and score.is_integer():
                score = int(score)
        else:
            warnings.append(f"{student}: no final grade (cell left blank; "
                            "Canvas keeps the existing grade)")
        if _check.get("injection_suspected"):
            _flags = _check.get("injection_flags") or []
            _when = (f" at {audit.mmss(_flags[0]['at_s'])}"
                     if _flags else "")
            warnings.append(f"{student}: prompt-injection flag on the "
                            f"submitted transcript{_when}")
        if _check.get("grade_receipt_ok") is False:
            warnings.append(f"{student}: grade signature FAILED — "
                            "the grades and critique in the submission "
                            "do not verify against the grading Worker")
        # Preview-only fields (v35): the signed grade from the
        # check's estimated grades, and whether a teacher entry
        # differs from it, so the preview can highlight the
        # difference. gradebook_csv_text writes named fields
        # only, so these never reach the CSV.
        student_score = grades_total(_check.get("estimated_grades"))
        rows.append({
            "Student": student, "ID": uid,
            "SIS User ID": rmap.get("sis_user_id", ""),
            "SIS Login ID": rmap.get("sis_login_id", ""),
            "Section": rmap.get("section", ""),
            "score": score, "source": source or "",
            "student_score": student_score,
            "pkg": _pkg, "expected_pkg": exp,
            "pkg_mismatch": mismatch,
            "grade_differs": bool(
                source == "teacher entry"
                and student_score is not None
                and total is not None and total != student_score),
        })
    rows.sort(key=lambda r: (str(r["Section"]).lower(),
                             r["Student"].lower()))
    header = ["Student", "ID", "SIS User ID", "SIS Login ID", "Section",
              f"{name} ({assignment_id})"]
    return {"header": header, "points_possible": points,
            "assignment_name": name, "rows": rows, "warnings": warnings}


def _csv_safe(value):
    # v55: a text cell whose first character is one of = + - @ or a
    # tab/CR is evaluated as a formula when the CSV is opened in a
    # spreadsheet. Student names come from Canvas and are not under
    # the teacher's control, so prefix such cells with a quote.
    # v56: spreadsheet applications trim leading whitespace and
    # control characters before deciding a cell is a formula, so
    # the test is made on the cell with spaces, tabs, CR/LF, VT,
    # FF and a BOM stripped from the front — " =2+5", a
    # BOM-prefixed "@SUM(...)" and the | DDE form included —
    # while the prefix is still applied to the original cell.
    v = str(value)
    stripped = v.lstrip(" \t\r\n\v\f\ufeff")
    if v and (v[0] in ("=", "+", "-", "@", "\t", "\r")
              or stripped[:1] in ("=", "+", "-", "@", "|")):
        return "'" + v
    return v


def gradebook_csv_text(built):
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow([_csv_safe(c) for c in built["header"]])
    pp = built["points_possible"]
    w.writerow(["Points Possible", "", "", "", "",
                int(pp) if float(pp).is_integer() else pp])
    for r in built["rows"]:
        w.writerow([_csv_safe(r["Student"]), _csv_safe(r["ID"]),
                    _csv_safe(r["SIS User ID"]),
                    _csv_safe(r["SIS Login ID"]), _csv_safe(r["Section"]),
                    r["score"]])
    return buf.getvalue()


def gradebook_course_zip(cfg, course_id):
    """One ZIP holding a separate Gradebook CSV per assignment of
    the course (the assignments holding HW Signing packages).
    Canvas import is per course and per assignment column, so the
    files stay separate inside the ZIP: unzip, then import each
    file into the course in turn. Returns (zip bytes, filename,
    csv count)."""
    targets = [t for t in scan_targets(cfg)
               if t["course_id"] == course_id]
    if not targets:
        raise ValueError("no assignments holding submissions "
                         "for this system in this course")
    out_dir = audit.data_dir(cfg) / "gradebook"
    out_dir.mkdir(exist_ok=True)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for t in targets:
            built = build_gradebook_rows(cfg, t["course_id"],
                                         t["assignment_id"])
            text = gradebook_csv_text(built)
            fname = (f"Grades-{t['course_id']}"
                     f"-{t['assignment_id']}.csv")
            (out_dir / fname).write_text(text, encoding="utf-8")
            z.writestr(fname, text)
    return buf.getvalue(), f"Grades-course-{course_id}.zip", \
        len(targets)


# ---------------------------------------------------------------- cleanup

def _dir_size(path):
    total = 0
    for p in Path(path).rglob("*"):
        if p.is_file():
            total += p.stat().st_size
    return total


def cleanup_inventory(cfg):
    """Everything deletable, grouped by course and assignment for
    the Cleanup page: each downloaded package with its size, its
    wall video's size, and whether it carries a check result, a
    final grade or an examined tick; plus the coded exports, the
    mapping, the download watermark, and any video files that no
    package claims."""
    root = audit.data_dir(cfg)
    checks = results_store(cfg)
    finals = finals_store(cfg)
    examined = examined_store(cfg)
    # Names and course/assignment labels come from the locally
    # stored package index (written whenever the app last saw
    # Canvas data). The inventory itself is built from what is on
    # disk and never touches Canvas — cleanup is a local task.
    idx = package_index(cfg)
    names = {k: v.get("user_name") for k, v in idx.items()}
    targets = {}
    for v in idx.values():
        if v.get("course_id") is not None \
                and v.get("assignment_id") is not None:
            targets[(v["course_id"], v["assignment_id"])] = {
                "course_name": v.get("course_name"),
                "assignment_name": v.get("assignment_name")}
    groups = {}
    claimed = set()
    for pkg in downloaded_packages(cfg):
        key, uid = pkg["key"], pkg["user_id"]
        folder = Path(pkg["audio_path"]).parent
        vfile = youtube_video_file(cfg, key, uid)
        has_video = vfile.exists()
        if has_video:
            claimed.add(vfile.name)
            # v69: the video's wall proxy is claimed with it —
            # it is not a loose video while its original is.
            claimed.add(video_proxy_path(vfile).name)
        t = targets.get((pkg["course_id"], pkg["assignment_id"])) or {}
        gkey = (pkg["course_id"], pkg["assignment_id"])
        g = groups.setdefault(gkey, {
            "course_id": pkg["course_id"],
            "course_name": t.get("course_name")
            or (f"Course {pkg['course_id']}" if pkg["course_id"]
                else "Earlier downloads"),
            "assignment_id": pkg["assignment_id"],
            "assignment_name": t.get("assignment_name")
            or (f"Assignment {pkg['assignment_id']}"
                if pkg["assignment_id"] else ""),
            "items": []})
        g["items"].append({
            "key": key, "user_id": uid,
            "name": names.get(key) or f"Student {uid}",
            "files": sorted(p.name for p in folder.iterdir()
                            if p.is_file()),
            "has_zip": (folder / "package.zip").exists(),
            "bytes": _dir_size(folder),
            "video_bytes": vfile.stat().st_size if has_video else 0,
            "has_result": store_get(checks, key, uid) is not None,
            "has_final": store_get(finals, key, uid) is not None,
            "examined": store_has(examined, key, uid)})
    videos_dir = root / "videos"
    loose = []
    if videos_dir.exists():
        for f in sorted(videos_dir.iterdir()):
            if f.is_file() and f.name not in claimed:
                loose.append({"name": f.name,
                              "bytes": f.stat().st_size})
    exports_dir = root / "exports"
    exp_files = [p for p in exports_dir.rglob("*") if p.is_file()] \
        if exports_dir.exists() else []
    state = read_json_file(_state_file(cfg, "download-state.json"), {})
    return {"groups": [groups[k] for k in sorted(
                groups, key=lambda k: (str(k[0]), str(k[1])))],
            "exports": {"files": len(exp_files),
                        "bytes": sum(p.stat().st_size
                                     for p in exp_files),
                        "mapping": (root / "mapping.json").exists()},
            "watermark_entries": len(state),
            "loose_videos": loose}


def selective_cleanup(cfg, keys, include_exports=False,
                      include_watermark=False, loose_videos=()):
    """Delete exactly what the Cleanup page selected: the packages
    named by unit key (folder, wall video, check result, final
    grade, examined tick and watermark entry each), optionally the
    coded exports + mapping, the whole watermark, and named loose
    video files. Nothing else is touched."""
    root = audit.data_dir(cfg)
    pkgs = {p["key"]: p for p in downloaded_packages(cfg)}
    uid_counts = {}
    for p in pkgs.values():
        uid_counts[p["user_id"]] = uid_counts.get(p["user_id"], 0) + 1
    removed_files = 0
    freed = 0
    units = 0
    stores = [("audit-results.json", results_store(cfg)),
              ("final-grades.json", finals_store(cfg)),
              ("examined.json", examined_store(cfg))]
    state_path = _state_file(cfg, "download-state.json")
    state = read_json_file(state_path, {})
    state_dirty = False
    # v75: the unit's attempt-format record and time marks
    # are the unit's records too; both are loaded here and
    # written back with the stores below. Before v75 cleanup
    # left them behind (see the per-unit removal in the loop).
    af_path = _state_file(cfg, "attempt-formats.json")
    attempt_formats = read_json_file(af_path, {})
    af_dirty = False
    marks = marks_store(cfg)
    marks_dirty = False
    for key in keys:
        pkg = pkgs.get(key)
        if not pkg:
            continue
        units += 1
        uid = pkg["user_id"]
        folder = Path(pkg["audio_path"]).parent
        if folder.exists():
            freed += _dir_size(folder)
            removed_files += sum(1 for p in folder.rglob("*")
                                 if p.is_file())
            shutil.rmtree(folder)
            parent = folder.parent
            while parent != root / "downloads" and parent.exists() \
                    and not any(parent.iterdir()):
                parent.rmdir()
                parent = parent.parent
        for vf in {youtube_video_path(cfg, key),
                   youtube_video_file(cfg, key, uid)}:
            if vf.exists():
                freed += vf.stat().st_size
                removed_files += 1
                vf.unlink()
                # v39: the format record goes with the file, so
                # a same-named file that appears later without
                # the app's download cannot inherit its tag.
                _forget_video_format(cfg, vf)
                # v73: the source record goes with it too.
                _forget_video_source(cfg, vf)
                # v69: the wall proxy goes with its original.
                _vp = video_proxy_path(vf)
                if _vp.exists():
                    freed += _vp.stat().st_size
                    removed_files += 1
                    _vp.unlink()
        sole = uid_counts.get(uid, 0) <= 1
        for store_name, store in stores:
            changed = False
            if key in store:
                del store[key]
                changed = True
            # Per-attempt check entries (v35) belong to the unit
            # and go with it, from the results store only.
            if store_name == "audit-results.json":
                for k in [k for k in store
                          if k.startswith(key + "::a")]:
                    del store[k]
                    changed = True
            if sole and uid in store:
                del store[uid]
                changed = True
            if changed:
                write_json_atomic(_state_file(cfg, store_name), store)
        # v75: the attempt-format record and the time marks
        # go with the unit, as its check, final and examined
        # records do. Before v75 both survived: the table
        # kept reporting the unit's previous attempts as
        # known not-in-format from a record whose packages
        # were gone, and the marks export kept the student's
        # name, email and time marks after everything else
        # of theirs had been deleted.
        if key in attempt_formats:
            del attempt_formats[key]
            af_dirty = True
        if key in marks:
            del marks[key]
            marks_dirty = True
        if sole and uid in marks:
            del marks[uid]
            marks_dirty = True
        skey = (f"{pkg['course_id']}:{pkg['assignment_id']}:{uid}"
                if pkg["course_id"] else None)
        if skey and skey in state:
            del state[skey]
            state_dirty = True
        if skey:
            # Attempt watermarks (v32) belong to the unit: the
            # attempt-<n> folders went with the folder rmtree
            # above, and their marks and wall videos go too.
            for k in [k for k in state if k.startswith(skey + ":")]:
                del state[k]
                state_dirty = True
            vids = audit.data_dir(cfg) / "videos"
            if vids.exists():
                for vf in vids.glob(f"{key}-attempt-*.mp4*"):
                    freed += vf.stat().st_size
                    removed_files += 1
                    vf.unlink()
                    _forget_video_format(cfg, vf)
                    _forget_video_source(cfg, vf)
        if sole and uid in state:
            del state[uid]
            state_dirty = True
    if units:
        idx = package_index(cfg)
        if any(k in idx for k in keys):
            for k in keys:
                idx.pop(k, None)
            write_json_atomic(
                _state_file(cfg, "package-index.json"), idx)
    if state_dirty and not include_watermark:
        write_json_atomic(state_path, state)
    if af_dirty:
        write_json_atomic(af_path, attempt_formats)
    if marks_dirty:
        save_marks(cfg, marks)
    if include_exports:
        exports_dir = root / "exports"
        if exports_dir.exists():
            freed += _dir_size(exports_dir)
            removed_files += sum(1 for p in exports_dir.rglob("*")
                                 if p.is_file())
            shutil.rmtree(exports_dir)
        mapping = root / "mapping.json"
        if mapping.exists():
            freed += mapping.stat().st_size
            removed_files += 1
            mapping.unlink()
    if include_watermark and state_path.exists():
        removed_files += 1
        state_path.unlink()
    videos_dir = root / "videos"
    for name in loose_videos:
        f = videos_dir / Path(str(name)).name
        if f.exists() and f.is_file():
            freed += f.stat().st_size
            removed_files += 1
            f.unlink()
            _forget_video_format(cfg, f)
            _forget_video_source(cfg, f)
            # v75: the wall proxy goes with the file, as in
            # the per-unit branch above — before v75 it was
            # left behind, and thereafter appeared in the
            # cleanup inventory as an unclaimed loose video
            # in its own right.
            _vp = video_proxy_path(f)
            if _vp.exists():
                freed += _vp.stat().st_size
                removed_files += 1
                _vp.unlink()
    log_activity("system", f"cleanup: deleted {units} submission(s), "
                           f"{removed_files} file(s), "
                           f"{freed} byte(s) freed")
    return {"units": units, "removed_files": removed_files,
            "freed_bytes": freed}


# ---------------------------------------------------------------- video wall

DEMO_DIR = HERE / "demo-videos"
YTDLP_CANDIDATES = [str(Path.home() / "workspace/.venvs/chemescribe/bin/yt-dlp")]


def generated_demo_dir(cfg):
    return audit.data_dir(cfg) / "demo-videos"


def demo_dir(cfg):
    """Where the wall's test examples live: the generated set in
    the data folder when one exists, else a set bundled beside
    the app (installs from before the Generate feature). The
    examples are made locally on demand — they are not shipped
    with the app and are not stored anywhere else."""
    gen = generated_demo_dir(cfg)
    if (gen / "demo-data.json").exists():
        return gen
    return DEMO_DIR


def demo_state(cfg):
    d = demo_dir(cfg)
    f = d / "demo-data.json"
    count = 0
    if f.exists():
        try:
            count = len(json.loads(f.read_text(encoding="utf-8")))
        except (ValueError, OSError):
            count = 0
    return {"count": count, "generating": _DEMO_GEN["running"],
            "generated": d == generated_demo_dir(cfg)}


_DEMO_GEN = {"running": False}
_DEMO_GEN_LOCK = threading.Lock()


def start_demo_generation(cfg):
    """Generate the test examples in the background (eight short
    ffmpeg renders; progress goes to the Activity log). Returns
    False when a generation is already running."""
    with _DEMO_GEN_LOCK:
        if _DEMO_GEN["running"]:
            return False
        _DEMO_GEN["running"] = True

    def run():
        try:
            if not audit.find_ffmpeg():
                log_activity("system", "test examples: ffmpeg not "
                                       "found — generation cannot "
                                       "run on this computer")
                return
            import make_demo_videos
            log_activity("system", "test examples: generating "
                                   "the demo set with ffmpeg")
            data = make_demo_videos.generate(
                generated_demo_dir(cfg),
                log=lambda m: log_activity(
                    "system", f"test examples: {m}"))
            log_activity("system", f"test examples: ready — "
                                   f"{len(data)} demo students "
                                   f"on the video wall")
        except Exception as e:  # noqa: BLE001 - reported, not fatal
            log_activity("system", f"test examples: generation "
                                   f"failed — {type(e).__name__}: {e}")
        finally:
            with _DEMO_GEN_LOCK:
                _DEMO_GEN["running"] = False

    threading.Thread(target=run, daemon=True).start()
    return True


def remove_demo_examples(cfg):
    """Delete the generated test examples only (the teacher's
    direction, 2026-11-09): the set in the data folder that the
    Generate feature made. A bundled set beside the app is never
    touched — it is part of an older install, not something this
    app generated. Files are named demo-*; nothing else in the
    folder is touched. Returns the number of files removed."""
    removed = 0
    d = generated_demo_dir(cfg)
    if d.exists():
        for p in sorted(d.iterdir()):
            if p.is_file() and p.name.startswith("demo-"):
                removed += 1
                p.unlink()
    return removed


def load_demo_students(cfg, finals=None, examined=None):
    d = demo_dir(cfg)
    f = d / "demo-data.json"
    if not f.exists():
        return []
    out = []
    for st in json.loads(f.read_text(encoding="utf-8")):
        if (d / st["video_file"]).exists():
            out.append({**st, "video_url": "/media/demo/" + st["video_file"],
                        "video_proxy_url": _proxy_url_for(
                            d / st["video_file"], "/media/demo"),
                        "youtube": None, "downloaded": True,
                        "score": grades_total(st),
                        # View fields (v29): test examples belong to
                        # no course or homework and carry no date,
                        # unless a future demo set supplies them.
                        "course_name": st.get("course_name"),
                        "assignment_name": st.get("assignment_name"),
                        "submitted_at": st.get("submitted_at"),
                        "examined": st["id"] in (examined or {}),
                        "final_score": final_score(
                            (finals or {}).get(st["id"]))})
    return out


def _grading_text(html_text):
    """Critique text from a package's grading section (transcript removed,
    tags stripped). Best-effort display text for the wall's zoom view."""
    try:
        section = audit.extract_section(html_text, "grading")
    except ValueError:
        return ""
    section = re.sub(r"<pre.*?</pre>", " ", section, flags=re.S)
    text = re.sub(r"<[^>]+>", " ", section)
    text = html.unescape(re.sub(r"\s+", " ", text)).strip()
    return text[:2000]


def wall_students(cfg, local_only=False):
    """Students for the video wall: real downloaded packages first
    (video = the locally downloaded YouTube file when present), then
    the demo set. With local_only=True (v31) no Canvas call is made
    at all: names, labels and dates come from the local package
    index and roster emails are left blank — the prefill the page
    paints before the live view lands."""
    checks = results_store(cfg)
    finals = finals_store(cfg)
    examined = examined_store(cfg)
    videos_dir = audit.data_dir(cfg) / "videos"
    out = []
    pkgs = downloaded_packages(cfg)
    if local_only:
        stored = package_index(cfg)
        index = [{"key": k, "user_name": v.get("user_name"),
                  "course_name": v.get("course_name"),
                  "assignment_name": v.get("assignment_name"),
                  "submitted_at": v.get("submitted_at")}
                 for k, v in stored.items()]
    else:
        index = canvas_submission_index(cfg)
    names = {r["key"]: r.get("user_name") for r in index}
    context = {r["key"]: " · ".join(x for x in (r.get("course_name"),
                                                r.get("assignment_name"))
                                    if x) for r in index}
    # Separate view fields (v29) so the wall can select, sort,
    # filter and group by course, homework and submitted date,
    # as the submissions table does.
    courses = {r["key"]: r.get("course_name") for r in index}
    assignments = {r["key"]: r.get("assignment_name") for r in index}
    submitted = {r["key"]: r.get("submitted_at") for r in index}
    attempts = {r["key"]: r.get("attempt") for r in index}
    rosters = {}
    if not local_only:
        for cid in {p["course_id"] for p in pkgs}:
            if not cid:
                continue
            try:
                rosters[cid] = roster_map_cached(cfg, cid)
            except Exception:  # noqa: BLE001 - email is decoration for marks
                rosters[cid] = {}
    _exp_cache = {}

    def _exp_for(split):
        # The gate's effective package per assignment,
        # computed once per assignment per call (the majority
        # count scans the downloaded packages).
        if not split:
            return None
        ck = (split[0], split[1])
        if ck not in _exp_cache:
            _exp_cache[ck] = effective_expected_package(
                cfg, split[0], split[1])[0]
        return _exp_cache[ck]

    for pkg in pkgs:
        uid = pkg["user_id"]
        key = pkg["key"]
        roster = rosters.get(pkg["course_id"]) or {}
        html_text = Path(pkg["html_path"]).read_text(encoding="utf-8")
        parsed = audit.parse_package(html_text)
        ver = parsed["verification"]
        grades = parsed["grading_grades"] or parsed["summary_grades"]
        check = store_get(checks, key, uid) or {}
        integrity = _integrity_text(check)
        _split = _split_unit_key(key)
        exp = _exp_for(_split)
        local = youtube_video_file(cfg, key, uid)
        out.append({
            "id": key, "user_id": uid,
            "name": names.get(key) or f"Student {uid}",
            "context": context.get(key) or "",
            "course_name": courses.get(key),
            "assignment_name": assignments.get(key),
            "submitted_at": submitted.get(key),
            "attempt": attempts.get(key),
            "email": (roster.get(uid) or {}).get("email")
                     or (roster.get(uid) or {}).get("sis_login_id") or "",
            "source": "canvas",
            "video_url": f"/media/local/{local.name}" if local.exists()
            else None,
            "video_proxy_url": _proxy_url_for(local, "/media/local")
            if local.exists() else None,
            "youtube": ver.get("youtube_link"),
            "downloaded": local.exists(),
            "duration_s": ver.get("duration_s"),
            "completeness": grades.get("completeness"),
            "accuracy": grades.get("accuracy"),
            "score": grades_total(grades),
            "examined": store_has(examined, key, uid),
            "final_score": final_score(store_get(finals, key, uid)),
            "integrity": integrity,
            "pkg": ver.get("pkg"),
            "expected_pkg": exp,
            "pkg_mismatch": pkg_mismatch(exp, ver.get("pkg")),
            "critique": _grading_text(html_text),
            "transcript": [{"t": t, "text": text}
                           for t, text in parsed["timed_lines"]
                           if t is not None],
        })
    out.extend(load_demo_students(cfg, finals, examined))
    # Unexamined first (the teacher's queue); the sort is stable, so
    # real-before-demo and the order within each group are kept.
    out.sort(key=lambda s: 1 if s.get("examined") else 0)
    return out


def find_ytdlp():
    import shutil as _sh
    found = _sh.which("yt-dlp")
    if found:
        return found
    for cand in YTDLP_CANDIDATES:
        if Path(cand).exists():
            return cand
    return None


# The format tag of the wall videos the app downloads now
# (v39). It is recorded per file in video-format.json; a file
# whose recorded tag differs — or which has no entry, as every
# pre-v39 download has not — is re-downloaded once by the
# automatic pass. Bump the tag whenever the download format
# changes in a way that makes existing files wrong.
VIDEO_FORMAT_TAG = "sdr1"

# SDR first (v39): bv* alone ranks HDR formats first, and a
# browser playing the downloaded file does not tone-map HDR
# the way YouTube's player does — the picture came out
# excessively bright. The unfiltered selector remains as the
# last resort, so a video with no SDR format still downloads.
YTDLP_FORMAT = (
    "bv*[height<=480][dynamic_range='SDR']+ba"
    "/b[height<=480][dynamic_range='SDR']"
    "/bv*[height<=480]+ba/b[height<=480]/b")


def _video_format_store(cfg):
    return read_json_file(_state_file(cfg, "video-format.json"), {})


def _video_format_current(cfg, path):
    """True when the video file at path is recorded as downloaded
    under the current format tag (v39)."""
    return _video_format_store(cfg).get(Path(path).name) \
        == VIDEO_FORMAT_TAG


def _record_video_format(cfg, path):
    store = _video_format_store(cfg)
    if store.get(Path(path).name) != VIDEO_FORMAT_TAG:
        store[Path(path).name] = VIDEO_FORMAT_TAG
        write_json_atomic(_state_file(cfg, "video-format.json"), store)


def _forget_video_format(cfg, path):
    store = _video_format_store(cfg)
    if Path(path).name in store:
        del store[Path(path).name]
        write_json_atomic(_state_file(cfg, "video-format.json"), store)


# The source record of the wall videos (v73): the YouTube
# video ID each downloaded file came from, kept in
# video-source.json beside video-format.json. Before v73 a
# unit's video was downloaded once, from the first
# submission's link, and a later attempt carrying a
# different video was still cross-checked against the
# first one, because nothing recorded which video the
# file on disk actually was.

def _video_source_store(cfg):
    return read_json_file(_state_file(cfg, "video-source.json"), {})


def _record_video_source(cfg, path, vid):
    if not vid:
        return
    store = _video_source_store(cfg)
    if store.get(Path(path).name) != vid:
        store[Path(path).name] = vid
        write_json_atomic(_state_file(cfg, "video-source.json"), store)


def _forget_video_source(cfg, path):
    store = _video_source_store(cfg)
    if Path(path).name in store:
        del store[Path(path).name]
        write_json_atomic(_state_file(cfg, "video-source.json"), store)


def _video_source_current(cfg, path, vid):
    """True when the file at path is recorded as downloaded
    from the video ID vid (v73). A link that does not parse
    to an ID makes no claim, so the file stands; a file
    with no source record — every pre-v73 download — is
    not current for any link, so it is fetched once more
    under v73 and recorded."""
    if not vid:
        return True
    return _video_source_store(cfg).get(Path(path).name) == vid


def _refresh_stale_video(cfg, path, youtube_url=None):
    """Delete a downloaded video that no longer stands for
    what it would be checked against, and report whether a
    re-download is owed: its recorded format tag is not the
    current one (v39), or — when the link it belongs to is
    given — its recorded source is not that link's video
    (v73; a file with no source record, every pre-v73
    download, is stale for any link). A failed delete is
    left alone: the file stays and the next pass tries
    again."""
    try:
        if path.exists() and (
                not _video_format_current(cfg, path)
                or not _video_source_current(
                    cfg, path,
                    audit.youtube_video_id(youtube_url)
                    if youtube_url else None)):
            path.unlink()
            _forget_video_format(cfg, path)
            _forget_video_source(cfg, path)
            # v69: the wall proxy belongs to the deleted
            # original; it goes with it, so a tile can never
            # play a stale take's proxy after a re-download.
            proxy = video_proxy_path(path)
            if proxy.exists():
                proxy.unlink()
            return True
    except OSError:
        pass
    return False


# ------------------------------------------------- wall proxies (v69)
#
# A low-resolution copy of each wall video, made by the app's
# ffmpeg (audit.find_ffmpeg): at most 640 px wide (never
# upscaled), frame rate capped at 30, H.264/AAC in MP4 for
# maximum browser compatibility, audio at 48 kbit/s (speech
# stays listenable for the tile that owns the audio). The
# wall's tiles play the proxy when one exists — a screenful
# of tiles decoding and fetching the full 480p originals for
# a whole session is the sustained load under which tiles
# degraded — and the zoom view always plays the original.
# Generation is background work: it never blocks a download
# or a check, a failed generation leaves the original in
# use, and nothing about a check changes — the check-input
# fingerprint covers the original video file only, so a
# proxy appearing invalidates no stored check. Without
# ffmpeg there are no proxies and the wall plays the
# originals, exactly as before v69.

PROXY_SUFFIX = ".proxy.mp4"
PROXY_MAX_WIDTH = 640
PROXY_MAX_FPS = 30


def video_proxy_path(video_path):
    """The proxy file belonging to one video file: the same
    folder, the same stem, a .proxy.mp4 name — so the media
    routes serve it like any other video file, and the
    cleanup attempt glob (*.mp4*) reaches it with its
    original."""
    p = Path(video_path)
    return p.with_name(p.stem + PROXY_SUFFIX)


def _video_fps(path):
    """The frame rate of a video file's first video stream,
    via ffprobe, or None when it cannot be read."""
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        return None
    try:
        proc = subprocess.run(
            [ffprobe, "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=r_frame_rate",
             "-of", "csv=p=0", str(path)],
            capture_output=True, text=True, timeout=60)
        text = (proc.stdout or "").strip().splitlines()
        if not text:
            return None
        num, _, den = text[0].partition("/")
        rate = float(num) / float(den or 1)
        return rate if rate > 0 else None
    except Exception:  # noqa: BLE001 - advisory only
        return None


def make_video_proxy(video_path, ffmpeg=None):
    """Generate one video's wall proxy synchronously; returns
    the proxy path, or None when generation is impossible or
    fails (ffmpeg missing, an unreadable source, a non-zero
    exit). An up-to-date proxy (at least as new as its
    original) is left alone and returned. The encode goes to
    a temporary name and is renamed over the destination, so
    a tile never plays a half-written proxy."""
    src = Path(video_path)
    if not src.exists() or src.name.endswith(PROXY_SUFFIX):
        return None
    ffmpeg = ffmpeg or audit.find_ffmpeg()
    if not ffmpeg:
        return None
    dst = video_proxy_path(src)
    try:
        if dst.exists() \
                and dst.stat().st_mtime >= src.stat().st_mtime:
            return dst
    except OSError:
        return None
    filters = [f"scale='min({PROXY_MAX_WIDTH},iw)':-2"]
    fps = _video_fps(src)
    if fps and fps > PROXY_MAX_FPS:
        filters.append(f"fps={PROXY_MAX_FPS}")
    filters.append("format=yuv420p")
    tmp = dst.with_name(dst.stem + ".tmp.mp4")
    cmd = [ffmpeg, "-y", "-v", "error", "-i", str(src),
           "-vf", ",".join(filters),
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "32",
           "-c:a", "aac", "-b:a", "48k",
           "-movflags", "+faststart", str(tmp)]
    try:
        proc = subprocess.run(cmd, capture_output=True,
                              text=True, timeout=3600)
        if proc.returncode != 0 or not tmp.exists() \
                or tmp.stat().st_size == 0:
            raise ValueError(
                f"ffmpeg exited {proc.returncode}: "
                f"{(proc.stderr or '')[-200:]}")
        os.replace(tmp, dst)
    except Exception:  # noqa: BLE001 - the original stays in use
        try:
            tmp.unlink()
        except OSError:
            pass
        return None
    return dst


_PROXY_INFLIGHT = set()
_PROXY_LOCK = threading.Lock()
_PROXY_SEMA = threading.Semaphore(2)


def _proxy_fresh(video_path):
    """True when a usable proxy exists for the video: present
    and at least as new as the original it was made from."""
    src = Path(video_path)
    dst = video_proxy_path(src)
    try:
        return dst.exists() \
            and dst.stat().st_mtime >= src.stat().st_mtime
    except OSError:
        return False


def ensure_video_proxy(cfg, video_path):
    """Queue background generation of one video's wall proxy
    (v69). Returns True when a generation was queued. Never
    blocks: the encode runs on a daemon thread, at most two
    at a time, and a video already queued is not queued
    twice. A failure is silent — the original stays in use
    and the next pass queues it again."""
    src = Path(video_path)
    if src.name.endswith(PROXY_SUFFIX) or not src.exists() \
            or _proxy_fresh(src):
        return False
    key = str(src)
    with _PROXY_LOCK:
        if key in _PROXY_INFLIGHT:
            return False
        _PROXY_INFLIGHT.add(key)

    def run():
        try:
            with _PROXY_SEMA:
                make_video_proxy(src)
        except Exception:  # noqa: BLE001 - background, advisory
            pass
        finally:
            with _PROXY_LOCK:
                _PROXY_INFLIGHT.discard(key)

    threading.Thread(target=run, daemon=True).start()
    return True


def queue_missing_proxies(cfg):
    """Queue proxies for every downloaded video that lacks a
    fresh one (v69): the videos folder (unit and attempt
    takes) and the demo folder. Returns how many were
    queued. Called by the automatic pass, so videos
    downloaded before v69 gain proxies without the teacher
    doing anything."""
    n = 0
    for folder in (audit.data_dir(cfg) / "videos", demo_dir(cfg)):
        try:
            files = sorted(folder.glob("*.mp4")) \
                if folder.exists() else []
        except OSError:
            files = []
        for f in files:
            if ensure_video_proxy(cfg, f):
                n += 1
    return n


def _proxy_url_for(video_path, route_prefix):
    """The media URL of a video file's wall proxy when a fresh
    one exists, else None (v69)."""
    if _proxy_fresh(video_path):
        return f"{route_prefix}/{video_proxy_path(video_path).name}"
    return None


def download_youtube_medium(cfg, user_id, youtube_url):
    """Download one YouTube video at medium resolution (at most 480 px
    high, SDR, merged to MP4) into the data folder's videos/
    directory. Tries the visionos client first, then android (the
    order verified on this network: visionos returns the full
    format list)."""
    import subprocess
    # v55: the link comes from the student's submission HTML and is
    # attacker-controlled. Accept only a link that parses as a
    # YouTube video, download the canonical watch address built
    # from its ID, and put "--" before it: a value beginning with
    # "-" would otherwise be read by yt-dlp as its own options
    # (e.g. --exec), and a non-YouTube address would be fetched by
    # its generic extractor.
    vid = audit.youtube_video_id(youtube_url)
    if not vid:
        raise ValueError(
            f"not a YouTube video link: {str(youtube_url)[:80]!r}")
    youtube_url = f"https://www.youtube.com/watch?v={vid}"
    ytdlp = find_ytdlp()
    if not ytdlp:
        raise ValueError(
            "yt-dlp is not installed on this computer. Install it "
            "with: uv tool install yt-dlp — then restart the app.")
    videos_dir = audit.data_dir(cfg) / "videos"
    videos_dir.mkdir(exist_ok=True)
    out_tmpl = str(videos_dir / f"{user_id}.%(ext)s")
    target = videos_dir / f"{user_id}.mp4"
    errors = []
    for client in ("visionos", "android"):
        cmd = [ytdlp, "--no-playlist", "--no-warnings",
               "--extractor-args", f"youtube:player_client={client}",
               "-f", YTDLP_FORMAT,
               "--merge-output-format", "mp4", "-o", out_tmpl,
               "--", youtube_url]
        proc = subprocess.run(cmd, capture_output=True, text=True,
                              timeout=1200)
        if proc.returncode == 0 and target.exists():
            _record_video_format(cfg, target)
            _record_video_source(cfg, target, vid)
            # v69: the wall proxy is queued in the background;
            # the download itself never waits for the encode.
            ensure_video_proxy(cfg, target)
            return {"file": str(target), "bytes": target.stat().st_size,
                    "client": client}
        errors.append(f"{client}: {(proc.stderr or proc.stdout)[-300:]}")
    raise ValueError("download failed — " + " | ".join(errors))


# ------------------------------------------------------- keyframes (v78, queue v79)
#
# On-demand board keyframe detection for downloaded videos
# that carry no keyframes of their own (no submission does:
# the package format has no stills). The detector lives in
# keyframes.py; results are cached on disk under
# data/keyframes/<key>/ — the key is the video file's
# identity (resolved path, size, modification time), so
# detection runs once per video file and survives restarts.
#
# v79: one server-side queue feeds both entry points — the
# single (zoom) view's Detect button and section 2's bulk
# action. A single worker thread runs one job at a time
# and is never interrupted mid-job. Single-view jobs
# ("priority") run before queued bulk jobs and, among
# themselves, strictly in the order the teacher selected
# them (FIFO); bulk jobs keep their relative order behind
# all priority jobs. A bulk video the teacher opens and
# detects is promoted out of the bulk queue into the
# priority queue. A bulk run's remaining-time estimate is
# measured over the jobs completed in the run (processing
# seconds per second of video), with KF_DEFAULT_RATE as
# the stated basis before the first job completes.

_KF_JOBS = {}              # cache key -> job dict
_KF_LOCK = threading.RLock()
_KF_COND = threading.Condition(_KF_LOCK)
_KF_PRIORITY = deque()     # keys of single-view jobs, FIFO
_KF_BULKQ = deque()        # keys of bulk jobs, FIFO
_KF_RUNNING = [None]       # key of the job running now
_KF_WORKER = [False]
_KF_BATCH = {"active": False, "total": 0, "done": 0,
             "failed": 0, "keys": [], "summary": ""}
_KF_MEAS = {"proc_s": 0.0, "video_s": 0.0, "n": 0}
_KF_CAND_CACHE = {"at": 0.0, "items": []}

# The bulk estimate's initial basis: processing seconds
# per second of video, used until the first job of the
# run completes and a measured rate exists. Deliberately
# conservative (a full-scan fallback pass runs at only a
# few times real time; the keyframe pass is far faster).
KF_DEFAULT_RATE = 0.25


def _kf_cache_root(cfg):
    return audit.data_dir(cfg) / "keyframes"


def _kf_resolve_video(cfg, video_url):
    """The local file behind a wall video_url — /media/local/
    <name> in the videos folder, /media/demo/<name> in the
    demo folder — or None. The name is reduced to its final
    component, as the media routes do."""
    if not video_url:
        return None
    for prefix, folder in (
            ("/media/local/", audit.data_dir(cfg) / "videos"),
            ("/media/demo/", demo_dir(cfg))):
        if video_url.startswith(prefix):
            name = Path(urllib.parse.unquote(
                video_url[len(prefix):])).name
            p = folder / name
            return p if p.exists() and p.is_file() else None
    return None


def _kf_index(cfg, video_path):
    """(cache key, stored index or None) for one video file."""
    key = board_kf.cache_key_for(video_path)
    f = _kf_cache_root(cfg) / key / "index.json"
    if f.exists():
        idx = read_json_file(f, None)
        if isinstance(idx, dict) and idx.get("key") == key:
            return key, idx
    return key, None


def _kf_ahead_locked(key):
    """How many jobs will run before a queued job: the job
    running now (it is never interrupted), plus — for a
    priority job — the priority jobs queued ahead of it;
    for a bulk job, every queued priority job plus the
    bulk jobs ahead of it. The caller holds _KF_LOCK."""
    job = _KF_JOBS.get(key)
    if not job or job.get("state") != "queued":
        return 0
    ahead = 1 if _KF_RUNNING[0] else 0
    if job["origin"] == "priority":
        return ahead + _KF_PRIORITY.index(key)
    return ahead + len(_KF_PRIORITY) + _KF_BULKQ.index(key)


def kf_status(cfg, video_url):
    """The keyframes state of one wall video, for the page:
    novideo / none (Detect is offered) / queued (with the
    number of jobs ahead of it) / running (with the stage)
    / error / ready (with the stills)."""
    path = _kf_resolve_video(cfg, video_url)
    if path is None:
        return {"state": "novideo", "peaks": []}
    key, idx = _kf_index(cfg, path)
    with _KF_LOCK:
        job = _KF_JOBS.get(key)
        jstate = job["state"] if job else None
        stage = job.get("stage", "scan") if job else "scan"
        error = job.get("error", "") if job else ""
        ahead = _kf_ahead_locked(key) if jstate == "queued" else 0
    if jstate == "running":
        return {"state": "running", "stage": stage, "peaks": []}
    if jstate == "queued":
        return {"state": "queued", "ahead": ahead, "peaks": []}
    if idx is not None:
        return {"state": "ready", "peaks": [
            {"t": p["t"],
             "still": f"/media/keyframes/{key}/{p['still']}"}
            for p in idx.get("peaks", [])]}
    if jstate == "error":
        return {"state": "error", "error": error, "peaks": []}
    return {"state": "none", "peaks": []}


def _kf_enqueue(cfg, video_url, origin, duration=None):
    """Put one video on the shared detection queue, or
    report the state that already stands. origin is
    "priority" (the single view) or "bulk" (a bulk run). A
    priority request for a video sitting in the bulk queue
    promotes it: it leaves the bulk queue and joins the
    priority queue, in selection order. Returns the
    kf_status dict."""
    path = _kf_resolve_video(cfg, video_url)
    if path is None:
        raise ValueError("that take has no downloaded video")
    ffmpeg = audit.find_ffmpeg()
    if not ffmpeg:
        raise ValueError("ffmpeg is not available on this machine")
    key, idx = _kf_index(cfg, path)
    if idx is not None:
        return kf_status(cfg, video_url)
    if duration is None:
        duration = board_kf.probe_duration(path)
    with _KF_COND:
        job = _KF_JOBS.get(key)
        if job and job["state"] in ("queued", "running"):
            if origin == "priority" and job["origin"] == "bulk" \
                    and job["state"] == "queued":
                _KF_BULKQ.remove(key)
                _KF_PRIORITY.append(key)
                job["origin"] = "priority"
            return kf_status(cfg, video_url)
        if job is None:
            job = {"key": key, "video": video_url, "path": path,
                   "name": path.name, "origin": origin,
                   "state": "queued", "stage": "scan", "error": "",
                   "duration": duration,
                   "cache_dir": _kf_cache_root(cfg) / key,
                   "ffmpeg": ffmpeg, "batch_settled": True}
            _KF_JOBS[key] = job
        else:
            # A finished or errored job with no stored index
            # (the cache was cleared, or detection failed):
            # queue it afresh.
            job.update({"origin": origin, "state": "queued",
                        "stage": "scan", "error": "",
                        "duration": duration,
                        "cache_dir": _kf_cache_root(cfg) / key,
                        "ffmpeg": ffmpeg})
        if _KF_BATCH["active"] and key in _KF_BATCH["keys"]:
            # This job is one of the active bulk run's slots:
            # its finish settles that slot (even if it is
            # later promoted to the priority queue).
            job["batch_settled"] = False
        (_KF_PRIORITY if origin == "priority"
         else _KF_BULKQ).append(key)
        _kf_ensure_worker()
        _KF_COND.notify_all()
    return kf_status(cfg, video_url)


def kf_start(cfg, video_url):
    """The single view's Detect button: a priority job on
    the shared queue (or the state that already stands)."""
    return _kf_enqueue(cfg, video_url, "priority")


def _kf_ensure_worker():
    if _KF_WORKER[0]:
        return
    _KF_WORKER[0] = True
    threading.Thread(target=_kf_worker_loop, daemon=True).start()


def _kf_worker_loop():
    """The one detection worker: priority jobs first (FIFO),
    then bulk jobs (FIFO); a running job is never
    interrupted — a priority job submitted mid-run goes
    next, ahead of the remaining bulk queue."""
    while True:
        with _KF_COND:
            while not _KF_PRIORITY and not _KF_BULKQ:
                _KF_COND.wait()
            key = _KF_PRIORITY.popleft() if _KF_PRIORITY \
                else _KF_BULKQ.popleft()
            job = _KF_JOBS[key]
            job["state"] = "running"
            job["stage"] = "scan"
            _KF_RUNNING[0] = key
        try:
            _kf_run_job(job)
        finally:
            with _KF_COND:
                _KF_RUNNING[0] = None
                _KF_COND.notify_all()


def _kf_job_finished_locked(job, ok, proc_s):
    """Bookkeeping for one finished job; the caller holds
    _KF_LOCK. While a bulk run is active, every completion
    (the run's own jobs and any single-view jobs alongside)
    feeds the run's measured rate, and a job belonging to
    the run settles its slot in the run's counts."""
    b = _KF_BATCH
    if b["active"]:
        if job.get("duration"):
            _KF_MEAS["proc_s"] += proc_s
            _KF_MEAS["video_s"] += job["duration"]
            _KF_MEAS["n"] += 1
        if job["key"] in b["keys"] and not job["batch_settled"]:
            job["batch_settled"] = True
            if ok:
                b["done"] += 1
            else:
                b["failed"] += 1
            if b["done"] + b["failed"] >= b["total"]:
                b["active"] = False
                b["summary"] = (
                    f"{b['done']} of {b['total']} videos detected"
                    + (f", {b['failed']} failed" if b["failed"]
                       else ""))
                log_activity("system", "bulk keyframe detection "
                                       f"finished — {b['summary']}")


def _kf_run_job(job):
    key, path = job["key"], job["path"]
    cache_dir = job["cache_dir"]
    log_activity("system", f"keyframe detection started for {path.name}")
    t0 = time.monotonic()
    try:
        def prog(stage, _frac):
            with _KF_LOCK:
                if _KF_JOBS.get(key) is job:
                    job["stage"] = stage
        result = board_kf.detect(path, cache_dir,
                                 ffmpeg=job["ffmpeg"], progress=prog)
        result["key"] = key
        tmp = cache_dir / "index.json.tmp"
        tmp.write_text(json.dumps(result, indent=1), encoding="utf-8")
        tmp.replace(cache_dir / "index.json")
        with _KF_LOCK:
            job["state"] = "done"
            _kf_job_finished_locked(job, True, time.monotonic() - t0)
        log_activity("system",
                     f"keyframes detected for {path.name}: "
                     f"{len(result['peaks'])} stills")
    except Exception as e:  # noqa: BLE001 - reported to the page
        with _KF_LOCK:
            job["state"] = "error"
            job["error"] = str(e)
            _kf_job_finished_locked(job, False, time.monotonic() - t0)
        log_activity("system",
                     f"keyframe detection failed for {path.name}: {e}")
    with _KF_LOCK:
        _KF_CAND_CACHE["at"] = 0.0


# ------------------------------------------------------------- bulk runs


def kf_eta_s(meas, remaining_video_s):
    """(seconds remaining, basis) for a bulk run: the
    measured rate — processing seconds per second of
    video over the jobs completed in this run — once at
    least one job has completed, and KF_DEFAULT_RATE
    before that. (None, "default") when no remaining
    duration is known at all."""
    if remaining_video_s is None:
        return None, "default"
    if meas["video_s"] > 0 and meas["proc_s"] > 0:
        return (remaining_video_s * meas["proc_s"] / meas["video_s"],
                "measured")
    return remaining_video_s * KF_DEFAULT_RATE, "default"


def _kf_remaining_video_s(jobs):
    """The total video seconds a list of unfinished jobs
    still represents: each job's probed duration, a job
    with no known duration counting at the mean of the
    known ones. None when no duration is known at all."""
    known = [j["duration"] for j in jobs if j.get("duration")]
    if not known:
        return None
    mean = sum(known) / len(known)
    return sum(j["duration"] if j.get("duration") else mean
               for j in jobs)


def kf_bulk_candidates(cfg, fresh=False):
    """The downloaded videos with no stored keyframes, in
    the app's display order (wall_students' order —
    unexamined first, the teacher's queue order, which the
    submissions table shares), each with its cache key and
    probed duration. The enumeration parses every
    downloaded package, so it is cached briefly; the bulk
    status poll rides the cache."""
    now = time.monotonic()
    with _KF_LOCK:
        if not fresh and _KF_CAND_CACHE["items"] \
                and now - _KF_CAND_CACHE["at"] < 20:
            return list(_KF_CAND_CACHE["items"])
    items, seen = [], set()
    for s in wall_students(cfg, local_only=True):
        url = s.get("video_url")
        if not url or not url.startswith("/media/local/"):
            continue
        path = _kf_resolve_video(cfg, url)
        if path is None:
            continue
        key, idx = _kf_index(cfg, path)
        if idx is not None or key in seen:
            continue
        seen.add(key)
        items.append({"key": key, "video": url, "name": path.name,
                      "duration": board_kf.probe_duration(path)})
    with _KF_LOCK:
        _KF_CAND_CACHE.update({"at": now, "items": items})
    return list(items)


def kf_bulk_start(cfg):
    """Queue every downloaded video that lacks keyframes,
    in display order, as bulk jobs behind any single-view
    jobs. A second start while a run is active changes
    nothing. Returns the bulk status."""
    items = kf_bulk_candidates(cfg, fresh=True)
    with _KF_COND:
        if _KF_BATCH["active"]:
            keys = None
        else:
            keys = []
            for it in items:
                job = _KF_JOBS.get(it["key"])
                if job and job["state"] in ("queued", "running"):
                    continue
                keys.append(it["key"])
            _KF_MEAS.update({"proc_s": 0.0, "video_s": 0.0, "n": 0})
            _KF_BATCH.update({"active": bool(keys),
                              "total": len(keys), "done": 0,
                              "failed": 0, "keys": keys,
                              "summary": ""})
    if keys is None:
        return kf_bulk_status(cfg)
    todo = {it["key"]: it for it in items}
    for key in keys:
        _kf_enqueue(cfg, todo[key]["video"], "bulk",
                    duration=todo[key]["duration"])
    if keys:
        log_activity("system", "bulk keyframe detection started — "
                               f"{len(keys)} videos queued")
    return kf_bulk_status(cfg)


def kf_bulk_status(cfg):
    """The bulk panel's state: how many downloaded videos
    still lack keyframes (and are not already in flight),
    and, for the active or last run, the progress — done
    of total, the video being processed (or the single-view
    job ahead of the queue), and the time estimate."""
    items = kf_bulk_candidates(cfg)
    with _KF_LOCK:
        b = dict(_KF_BATCH)
        meas = dict(_KF_MEAS)
        running = _KF_JOBS.get(_KF_RUNNING[0]) \
            if _KF_RUNNING[0] else None
        inflight = set(_KF_PRIORITY) | set(_KF_BULKQ)
        if _KF_RUNNING[0]:
            inflight.add(_KF_RUNNING[0])
        unfinished = [_KF_JOBS[k] for k in b["keys"]
                      if _KF_JOBS.get(k)
                      and _KF_JOBS[k]["state"] in ("queued", "running")]
        eta, basis = (kf_eta_s(meas, _kf_remaining_video_s(unfinished))
                      if b["active"] else (None, "default"))
        current = priority_current = None
        if running is not None:
            if b["active"] and running["key"] in b["keys"]:
                current = running["name"]
            else:
                priority_current = running["name"]
    return {"candidates": sum(1 for it in items
                              if it["key"] not in inflight),
            "active": b["active"], "total": b["total"],
            "done": b["done"], "failed": b["failed"],
            "current": current, "priority_current": priority_current,
            "eta_s": eta, "eta_basis": basis,
            "summary": b["summary"]}


# ---------------------------------------------------------------- page

PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Teacher Audit — Best Take</title>
<script>try{if(localStorage.getItem("ta-privacy-v1")==="1")document.documentElement.classList.add("privacy-on")}catch(e){}</script>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f6f6f4;color:#1c1c1a}
header{background:#243b53;color:#fff;padding:14px 20px}
header h1{font-size:19px;margin:0} header p{margin:4px 0 0;font-size:13px;opacity:.85}
header .appver{font-size:12px;font-weight:400;opacity:.75}
main{width:96%;max-width:1760px;margin:0 auto;padding:16px 20px 60px;box-sizing:border-box}
section{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px 18px;margin:14px 0}
section p.mut,section details p,section>details{max-width:80ch}
details.howitworks{margin:10px 0}
details.howitworks summary{cursor:pointer;font-size:13px;color:#243b53;font-weight:600}
details.howitworks p{max-width:none}
.hwgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:2px 26px}
.hwgrid p{margin:6px 0}
h2{font-size:16px;margin:0 0 10px} h3{font-size:14px;margin:14px 0 6px}
label{display:block;font-size:13px;margin:8px 0 3px}
input[type=text],input[type=password],input[type=number],input[type=date],select{width:100%;max-width:520px;padding:7px 9px;border:1px solid #bbb;border-radius:5px;font-size:14px;box-sizing:border-box}
#viewctl{display:flex;gap:8px 14px;flex-wrap:wrap;align-items:end;margin:12px 0 4px}
.rdctl{display:flex;gap:8px 14px;flex-wrap:wrap;align-items:end;margin:10px 0 4px}
.rdctl label{margin:0;font-size:12px;color:#555}
.rdctl select,.rdctl input{width:auto;max-width:230px;display:block;margin-top:3px}
#viewctl label{margin:0;font-size:12px;color:#555}
#viewctl select,#viewctl input{width:auto;max-width:230px;display:block;margin-top:3px}
#viewctl button{margin:0}
tr.grouprow td{background:#eef1ea;font-weight:600;border-bottom:1px solid #cfd4c8}
tr.attrow td{background:#fafaf7;color:#444}
tr.attrow td.attname{padding-left:26px}
tr.attnote td{background:#fafaf7;color:#666;font-size:12px;padding-left:26px}
td .stuname{color:#243b53;font-weight:600;text-decoration:none}
td .stuname:hover{text-decoration:underline}
#selbar2{margin:8px 0 2px}
button{background:#243b53;color:#fff;border:0;border-radius:5px;padding:8px 14px;font-size:14px;cursor:pointer;margin:4px 6px 4px 0}
button.secondary{background:#e8e8e4;color:#1c1c1a;border:1px solid #bbb}
button.danger{background:#8f2d2d}
button:disabled{opacity:.45;cursor:default}
table{border-collapse:collapse;width:100%;font-size:13px}
#substbl{table-layout:fixed}
#substbl td{overflow-wrap:anywhere}
#substbl .warncell{white-space:normal}
th,td{border-bottom:1px solid #e3e3de;padding:6px 7px;text-align:left;vertical-align:top}
th{background:#f0f0ec}
.badge{display:inline-block;padding:1px 7px;border-radius:9px;font-size:12px;background:#e8e8e4}
.ok{background:#dcefe0}.bad{background:#f6dcdc}.warn{background:#f7ecd2}
.mut{color:#666;font-size:12px}.err{color:#8f2d2d;white-space:pre-wrap}
pre.transcript{white-space:pre-wrap;background:#fafaf7;border:1px solid #e3e3de;padding:10px;max-height:380px;overflow:auto;font-size:12.5px}
.row{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}.col{flex:1;min-width:min(260px,100%)}
input.fin{width:76px}
td.fincell.diff{background:#f7ecd2}
input.fin.diff{background:#f7ecd2}
#zgrade.diff{background:#f7ecd2}
td,pre,.mut{overflow-wrap:anywhere}
th{white-space:nowrap;font-size:12px}
#spinner{display:none;color:#243b53;font-weight:600}
#activitylog{background:#14181d;color:#d7e0d7;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;line-height:1.55;height:360px;overflow-y:auto;padding:8px 10px;border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere}
#activitylog .k-download{color:#9ecbff}#activitylog .k-check{color:#ffd98a}#activitylog .k-video{color:#c3a6ff}#activitylog .k-auto{color:#8fd0a0}
#privbtn{background:#e8e8e4;color:#1c1c1a;border:1px solid #bbb;margin:8px 0 0}
#privbtn[aria-pressed="true"]{background:#f7ecd2;border-color:#8f2d2d;color:#8f2d2d;font-weight:600}
html.privacy-on .priv{color:transparent!important;background:#8b939b!important;border-radius:3px;user-select:none!important;-webkit-user-select:none!important;text-shadow:none!important}
html.privacy-on .priv *{color:transparent!important;background:transparent!important;text-shadow:none!important}
html.privacy-on input.priv{pointer-events:none}
html.privacy-on input.priv::placeholder{color:transparent!important;opacity:0!important}
</style></head><body>
<header><h1>Teacher Audit — Best Take <span class="appver">· @@APP_VERSION@@</span></h1>
<p>Runs on this computer only (127.0.0.1). Canvas is read-only here; grades go back as a Gradebook CSV you upload.</p>
<button id="privbtn" aria-pressed="false">Hide names &amp; grades</button></header>
<main>
<p id="spinner">Working…</p><p id="globalerr" class="err"></p>

<section><h2>1. Setup</h2>
<div class="row"><div class="col">
<label>Canvas address</label><input type="text" id="canvas_base_url">
<label>Canvas token <span class="mut" id="tokenstate"></span> (stored only in the local config file; leave blank to keep the saved token)</label>
<input type="password" id="canvas_token" autocomplete="off">
<label>Grading Worker address</label><input type="text" id="worker_base_url">
<p><button id="savecfg">Save settings</button>
<button class="secondary" id="testconn">Test Canvas connection</button>
<span id="connresult"></span></p>
<details id="coursedetails">
<summary style="cursor:pointer"><span class="mut" id="courseline">All your active courses are listed here once a token is saved (click to expand). The ones where you are a teacher or a teaching assistant / grader are ticked automatically (sandbox courses included); tick or untick to change which courses are scanned.</span></summary>
<div id="courselist" style="margin-top:8px"></div>
<p><button class="secondary" id="coursesauto" style="display:none">Reset course ticks to automatic</button></p>
</details>
<p class="mut" id="cfgmeta"></p>
</div><div class="col">
<h3>Activity</h3>
<div id="activitylog" aria-live="off"></div>
<p class="mut">Background work is logged here; automatic passes start once a Canvas token is saved, then repeat every 10 minutes.</p>
<details class="howitworks"><summary>How this works</summary>
<p class="mut">Package downloads, integrity checks and YouTube video downloads run in the background, in parallel, and are logged here as they happen. The automatic work starts as soon as a Canvas token is saved, then repeats every 10 minutes. Closing this page does not stop the work; if the app itself is closed, anything left incomplete is picked up again by the next pass after it restarts.</p>
</details>
</div></div>
</section>

<section><h2>2. Submissions and audit</h2>
<p><button id="checkcanvas">Check Canvas</button>
<button id="checkall">Run integrity checks</button>
<button class="secondary" id="exportcoded">Export coded grading sections</button>
<span id="exportresult"></span> <span id="dlresult"></span></p>
<h3>Redownload submissions</h3>
<p class="mut">Fetch a filtered selection again — packages missing or damaged on this computer, or everything in the selection with Force. Previous attempts are fetched only when the scope includes them; the automatic passes still fetch current attempts only. The estimate covers package download and extraction only.</p>
<div class="rdctl">
<label>Course <select id="rdcourse"><option value="">All courses</option></select></label>
<label>Homework <select id="rdhw"><option value="">All homework</option></select></label>
<label>Student <input type="text" id="rdstudent" placeholder="name or ID contains…"></label>
<label>Submitted from <input type="date" id="rdfrom"></label>
<label>to <input type="date" id="rdto"></label>
<label>Examined <select id="rdexam"><option value="all">All</option><option value="unexamined">Not examined</option><option value="examined">Examined</option></select></label>
<label>Graded <select id="rdgraded"><option value="all">All</option><option value="graded">Graded</option><option value="ungraded">Not graded</option></select></label>
</div>
<p style="margin:6px 0">Scope:
<label style="display:inline"><input type="radio" name="rdscope" value="current" checked style="width:auto"> Current attempt only</label>
<label style="display:inline"><input type="radio" name="rdscope" value="previous" style="width:auto"> Include previous attempts</label>
<label style="display:inline"><input type="checkbox" id="rdforce" style="width:auto"> Force — re-fetch even when present and unchanged</label></p>
<p><button id="rddo">Redownload selected</button> <span id="rdresult"></span></p>
<p class="mut" id="rdestimate"></p>
<details id="rddetails" style="display:none;margin:4px 0">
<summary style="cursor:pointer" class="mut">Previous attempts not in package format — detail</summary>
<p class="mut" id="rddetailsbody" style="margin:4px 0"></p>
</details>
<p id="rdprogress" style="margin:4px 0"></p>
<h3>Board keyframes</h3>
<p class="mut">Detect the board keyframes shown beside a take on the video wall, for the downloaded videos that have none yet. Detection runs in the background, one video at a time, in the order the takes are listed; a take you detect from its single view on the wall goes ahead of this queue.</p>
<p><button id="kfbulkbtn">Detect keyframes</button> <span class="mut" id="kfbulkline"></span></p>
<p id="kfbulkprog" style="margin:4px 0"></p>
<p class="mut" id="autoline"></p>
<p class="mut">Grade = completeness (0–5) + accuracy (0–5). Examined is ticked from the video wall, or here. Detail: “How this works”, below the table.</p>
<p><a href="/wall" style="color:#243b53;font-weight:600">Open the video wall →</a> <span class="mut">watch a screenful of takes at once, scrub all of them together, zoom into one to listen, with grades, critique and transcript.</span></p>
<div id="viewctl">
<label>Course <select id="fcourse"><option value="">All courses</option></select></label>
<label>Homework <select id="fhw"><option value="">All homework</option></select></label>
<label>Student <input type="text" id="fstudent" placeholder="name or ID contains…"></label>
<label>Submitted from <input type="date" id="ffrom"></label>
<label>to <input type="date" id="fto"></label>
<label>Examined <select id="fexam"><option value="all">All</option><option value="unexamined">Not examined</option><option value="examined">Examined</option></select></label>
<label>Graded <select id="fgraded"><option value="all">All</option><option value="graded">Graded</option><option value="ungraded">Not graded</option></select></label>
<label>Sort by <select id="fsort"><option value="examined">Examined</option><option value="student">Student</option><option value="date">Date submitted</option><option value="course">Course</option><option value="hw">Homework</option><option value="grade">Grade</option></select></label>
<button class="secondary" id="fdir" title="reverse the sort direction">Ascending ↑</button>
<label>Group by <select id="fgroup"><option value="none">No grouping</option><option value="course">Course</option><option value="hw">Homework</option><option value="date">Date submitted</option><option value="examined">Examined</option><option value="graded">Graded</option></select></label>
<label>Attempts <select id="fattempts"><option value="latest">Latest only</option><option value="previous">Include previous</option></select></label>
<button class="secondary" id="freset">Reset view</button>
<span class="mut" id="fcount"></span>
</div>
<p id="selbar2"><span class="mut" id="selcount">No students ticked</span> <button class="secondary" id="selview" disabled>View selected on wall</button> <button class="secondary" id="selclear" disabled>Clear ticks</button> <span class="mut">Tick students to open exactly those on the video wall; click a student's name to open the wall zoomed on that student.</span></p>
<p class="mut" id="subshint"></p>
<p class="mut" id="ytnotice" style="display:none"></p>
<table id="substbl"><colgroup><col style="width:34px"><col><col style="width:130px"><col style="width:110px"><col style="width:92px"><col style="width:110px"><col style="width:104px"><col style="width:150px"><col style="width:160px"><col style="width:76px"><col style="width:190px"><col style="width:84px"></colgroup><thead><tr><th><input type="checkbox" id="selall" style="width:auto" title="Tick / untick all submissions shown"></th><th>Student</th><th>Submitted</th><th>Canvas state</th><th>Downloaded</th>
<th>Package integrity</th><th>Grade signature</th><th>YouTube match</th><th>Warnings</th><th>Grade</th>
<th title="auto-saves · amber = differs from signed grade">Final grade</th><th>Examined</th></tr></thead><tbody id="subs"></tbody></table>
<details class="howitworks"><summary>How this works</summary>
<div class="hwgrid">
<p class="mut"><strong>Grade</strong>: one composite score out of 10 — completeness (0–5) plus accuracy (0–5); the split is in the student's submission HTML and critique, not shown here. Submissions are not re-graded: to decide a case yourself, watch it on the video wall and enter your grade there or in Final grade; an entered grade overrides the student's.</p>
<p class="mut"><strong>YouTube match</strong>: the acoustic cross-check, run as part of Run integrity checks once the video is downloaded: Chromaprint fingerprint similarity between the video's audio and the submitted recording (survives YouTube transcoding; duration is not used). Display only — nothing is flagged by it and no grade is held back by it. A dash means no comparison could be made; the notice above the table summarises those cases. A package in the older audio form is measured from its WAV in the same way.</p>
<p class="mut"><strong>Warnings</strong>: what on a row needs your attention — a prompt-injection flag on the transcript, with the time of the first flagged passage; a failed check's error; or a package mismatch, where the submission was graded under a different prompt package than the one section 3 sets for the assignment. An empty cell means none of these applies.</p>
<p class="mut"><strong>Re-checks</strong>: automatic passes skip an unchanged package, and re-run only the acoustic part when a video arrives or changes. Run integrity checks re-checks every downloaded package in full.</p>
<p class="mut"><strong>Examined</strong>: ticked once you hover or open the student's video on the wall; you can also tick or untick it here. With the default sort, students not yet examined are listed first — they are the queue.</p>
<p class="mut"><strong>The view</strong>: select, sort, filter and group with the controls above the table; the same view applies on the video wall and is kept in this browser. “Graded” means a signed grade is present, or a final grade you entered. Attempts set to “Include previous” adds a row for each earlier attempt already downloaded; use the Redownload tool above to fetch the rest.</p>
<p class="mut"><strong>Final grade</strong>: pre-filled from the student's grade when integrity is clean; it saves by itself when you change it and leave the field. A cell shaded amber differs from the signed grade, which is shown beside it. A flagged submission stays blank until you enter a final grade. Where an assignment's expected package is set (section 3) and a submission was graded under a different package, the cell shows no grade field: the mismatch stands in the Warnings column instead.</p>
</div>
</details>
</section>

<section><h2>3. Grades back to Canvas</h2>
<p>One CSV per assignment, Canvas Gradebook import format; in Canvas: Grades → Import → Upload Data → Save Changes.</p>
<details class="howitworks"><summary>How this works</summary>
<p>One CSV per assignment, in Canvas Gradebook import format (Student, ID, SIS User ID, SIS Login ID, Section, then the assignment column with its Canvas ID, and a Points Possible row). The preview table is grouped by course and, when a course has more than one section, by section. The button beside each course heading downloads all of that course's CSVs at once — as separate files inside one ZIP, since a browser cannot save several files from one click; unzip it and import each file in turn. In Canvas: Grades → Import → choose the file → Upload Data → review → Save Changes. The CSV import sets scores only — it cannot post comments or change posting policy. Beside each assignment, Expected package names the prompt package its submissions must have been graded under: it opens on the latest version of the package most of the assignment's submissions used, and grading accepts any version of that package — only a different package is a mismatch. A submission graded under a different package takes no final grade and exports no score; the mismatch is flagged in section 2, on the wall and in the preview warnings below.</p>
</details>
<div id="gbtargets"><p class="mut">The assignment list appears here once a Canvas token is saved.</p></div>
<div id="gb"></div>
</section>

<section><h2>4. Tools</h2>
<h3>Test examples</h3>
<p class="mut">Eight fictional students with generated videos, grades and transcripts, to try the wall and zoom view. <span id="demostate"></span></p>
<p><button class="secondary" id="gendemos">Generate test examples</button>
<button class="secondary" id="rmdemos">Remove test examples</button>
<span id="demoresult"></span></p>
<h3>Cleanup</h3>
<p class="mut">Delete local working material, grouped by course and assignment, with sizes shown before anything is deleted.</p>
<p><a href="/cleanup" style="color:#243b53;font-weight:600">Open the Cleanup page →</a></p>
<h3>HW prompt packages</h3>
<p class="mut">Prompt packages live on the grading Worker; the Packages page lists every version and shows its full text (read-only — the lifecycle is managed with pkg_admin.mjs).</p>
<p><a href="/packages" style="color:#243b53;font-weight:600">Open the Packages page →</a></p>
</section>
</main>
<script>
const $=id=>document.getElementById(id);
let STATUS=null, SUBS=[];
// ---- Privacy toggle (v45): hides student names, IDs and
// grades behind grey bars while the screen is shared. The
// root element's privacy-on class does the hiding in CSS,
// so the toggle acts on everything already rendered and
// on every later render; the choice is stored in this
// browser and shared with the video wall.
const PRIVKEY="ta-privacy-v1";
let PRIV=false;
try{ PRIV=localStorage.getItem(PRIVKEY)==="1"; }catch(e){}
function applyPrivacy(){
  document.documentElement.classList.toggle("privacy-on",PRIV);
  const b=$("privbtn");
  if(b){ b.setAttribute("aria-pressed",PRIV?"true":"false");
    b.textContent=PRIV? "Privacy on — names & grades hidden · Show them"
                      : "Hide names & grades"; }
  document.querySelectorAll("input.fin").forEach(i=>{ i.disabled=PRIV; });
  if(typeof renderActivity==="function") renderActivity();
}
window.addEventListener("storage",e=>{
  if(e.key===PRIVKEY){ PRIV=e.newValue==="1"; applyPrivacy(); } });
async function api(path, body){
  $("spinner").style.display="block"; $("globalerr").textContent="";
  try{
    const r=await fetch(path,{method:body?"POST":"GET",
      headers:{"content-type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    const j=await r.json();
    if(!r.ok) throw new Error(j.error||("HTTP "+r.status));
    return j;
  }catch(e){ placeErr(String(e.message||e)); throw e; }
  finally{ $("spinner").style.display="none"; }
}

// Errors belong beside the control that was used, in the part of
// the window on screen — not on a single line at the top of a long
// page (teacher's rule, 2026-11-09). The page's one error element
// moves: an api() call made within half a minute of a click or
// change puts its error directly after that control's row; any
// other error (page load, background refresh) goes back to the
// element's home at the top and does not scroll the page.
let errHome=null, lastAct=null, lastActAt=0;
function noteAct(t){ const el=t&&t.closest?t.closest("button,a,input,select,textarea,label"):null;
  if(el){ lastAct=el; lastActAt=Date.now(); } }
document.addEventListener("click",e=>noteAct(e.target),true);
document.addEventListener("change",e=>noteAct(e.target),true);
function placeErr(msg){
  const el=$("globalerr"); if(!errHome) errHome=el.parentNode;
  // v66: error strings can embed a student label (a check
  // error, a per-student download failure); render through
  // the Activity log's name wrapper so the privacy toggle
  // covers names here too.
  el.textContent="";
  if(typeof activityMsgNode==="function") el.appendChild(activityMsgNode(msg));
  else el.textContent=msg;
  const host=(lastAct&&document.contains(lastAct)
    && Date.now()-lastActAt<30000)?lastAct:null;
  if(host){ const anchor=host.closest(".row, tr, li, p")||host;
    if(anchor.parentNode) anchor.after(el);
    if(el.scrollIntoView) el.scrollIntoView({block:"nearest"});
  } else if(el.parentNode!==errHome){ errHome.append(el); }
}
function badge(ok,yes,no){return '<span class="badge '+(ok?"ok":"bad")+'">'+(ok?yes:no)+"</span>";}
const SNAP="ta20:";
function snapSave(k,v){ try{ sessionStorage.setItem(SNAP+k,JSON.stringify(v)); }catch(e){} }
function snapLoad(k){ try{ const s=sessionStorage.getItem(SNAP+k); return s?JSON.parse(s):null; }catch(e){ return null; } }
function renderStatusMeta(){
  renderDemoState();
  $("canvas_base_url").value=STATUS.canvas_base_url;
  $("worker_base_url").value=STATUS.worker_base_url;
  $("tokenstate").textContent=STATUS.token_set?"— a token is saved":"— no token saved yet";
  $("autoline").textContent="Check Canvas runs automatically (at startup, as soon as a token is saved, then every 10 min): all your published teaching courses are checked, new or changed submissions are downloaded, then integrity checks and YouTube videos run in parallel. Last: "+
    (STATUS.auto_last? new Date(STATUS.auto_last).toLocaleTimeString():"—")+" — "+STATUS.auto;
  $("cfgmeta").textContent="App "+(STATUS.app_version||"")+" · Config: "+STATUS.config_file+" · Data: "+STATUS.data_dir+
    " · Downloaded submissions: "+STATUS.downloaded_count+
    " · YouTube acoustic check: "+(STATUS.ffmpeg_available?"ffmpeg found (Chromaprint fingerprint)":"ffmpeg not found - the acoustic cross-check cannot run")+
    " · "+(STATUS.ytdlp||"");
}
async function loadStatus(){
  STATUS=await api("/api/status");
  snapSave("status",STATUS);
  renderStatusMeta();
  if(STATUS.token_set){
    try{ const me=await api("/api/test-connection");
      $("connresult").textContent="Connected as "+me.name+" (Canvas id "+me.id+").";
    }catch(e){ $("connresult").textContent="Token saved — the connection test failed (the error is shown beside the button)."; }
    await loadCourseOptions();
    await loadTargets();
  }
}
function renderCourses(cs){
    const box=$("courselist");
    box.innerHTML=cs.map(c=>{
      const tags=[];
      if(c.role==="teacher") tags.push("teacher");
      else if(c.role==="ta") tags.push("teaching assistant");
      else if(c.role) tags.push(c.role);
      if(c.workflow_state==="unpublished") tags.push("unpublished");
      if(c.sandbox) tags.push("sandbox");
      const why = c.auto ? (c.checked ? "automatic" : "automatic · unticked by you — not scanned") : (c.checked ? "ticked by you" : "not scanned");
      return '<label style="display:block;margin:3px 0;font-size:14px"><input type="checkbox" style="width:auto" data-course="'+c.id+'"'+(c.checked?" checked":"")+' onchange="saveCourseTicks()"> '+
        esc(c.name)+' <span class="mut">('+c.id+") · "+tags.join(" · ")+(tags.length?" · ":"")+why+'</span> <span class="badge warn" data-cbadge="'+c.id+'" style="display:none"></span></label>';
    }).join("");
    $("coursesauto").style.display = (STATUS && STATUS.courses_auto===false) ? "" : "none";
    const n=cs.filter(c=>c.checked).length;
    $("courseline").textContent="Scanning "+n+" of "+cs.length+" active course(s). Teacher / teaching assistant courses are ticked automatically (sandbox courses included, even unpublished); a course with no tick is listed so you can see it exists — it is simply not scanned. Untick a course to stop scanning it, or tick one to add it.";
}
async function loadCourseOptions(){
  try{
    const cs=await api("/api/courses");
    snapSave("courses",cs);
    renderCourses(cs);
  }catch(e){ /* list stays as it was until a token works */ }
}
window.saveCourseTicks=async ()=>{
  const boxes=[...document.querySelectorAll("[data-course]")];
  const ids=boxes.filter(x=>x.checked).map(x=>parseInt(x.dataset.course));
  // The summary count follows the ticks at once, from the boxes
  // as they stand (the teacher's report, 2026-11-09: the count
  // used to stay stale until an unrelated reload re-rendered
  // the list).
  $("courseline").textContent=$("courseline").textContent.replace(
    /^Scanning \d+ of \d+/,
    "Scanning "+ids.length+" of "+boxes.length);
  await api("/api/settings",{course_ids:ids});
  if(STATUS) STATUS.courses_auto=false;
  $("coursesauto").style.display="";
  await loadCourseOptions();
  await loadTargets();
};
$("coursesauto").onclick=async ()=>{
  await api("/api/settings",{courses_auto:true});
  if(STATUS) STATUS.courses_auto=true;
  await loadCourseOptions(); await loadTargets(); await refreshSubs();
};
async function updateCourseBadges(){
  try{
    const ts=await api("/api/targets");
    const pend={};
    ts.forEach(t=>{ pend[t.course_id]=(pend[t.course_id]||0)+(t.pending||0); });
    document.querySelectorAll("[data-cbadge]").forEach(b=>{
      const n=pend[b.dataset.cbadge]||0;
      b.style.display=n? "":"none";
      b.textContent=n? (n+" new submission"+(n>1?"s":"")+" to download") : "";
    });
  }catch(e){ /* badges refresh on the next pass */ }
}
function renderTargets(ts){
    window.GBTARGETS=ts;
    let lastCourse=null, out="";
    ts.forEach((t,i)=>{
      if(t.course_name!==lastCourse){ lastCourse=t.course_name;
        out+="<h3>"+esc(t.course_name)+
        ' <button class="secondary" onclick="gbDownloadCourse('+t.course_id+')">Download all CSVs for this course (separate files, one ZIP)</button></h3>'; }
      out+="<p>"+esc(t.assignment_name)+" <span class='mut'>"+t.submissions+" submission(s)"+(t.pending? " · "+t.pending+" new to download":"")+"</span> "+
      '<button class="secondary" onclick="gbPreview('+i+')">Preview gradebook rows</button> '+
      '<button class="secondary" onclick="gbDownload('+i+')">Download Gradebook CSV</button>'+
      '<br><label class="mut">Expected package <select class="expkg" data-i="'+i+'">'+expkgOptions(t)+'</select></label></p>';
    });
    $("gbtargets").innerHTML = ts.length ? out : '<p class="mut">No assignments holding submissions for this system in the scanned courses yet.</p>';
    document.querySelectorAll(".expkg").forEach(sel=>{
      sel.onchange=async ()=>{
        const t=window.GBTARGETS[Number(sel.dataset.i)];
        try{
          const r=await api("/api/expected-package",{course_id:t.course_id,assignment_id:t.assignment_id,pkg:sel.value});
          t.stored_pkg=r.stored_pkg; t.expected_pkg=r.expected_pkg;
          t.expected_source=r.expected_source;
          sel.innerHTML=expkgOptions(t);
          await refreshSubs();
        }catch(e){ loadTargets(); }
      };
    });
}
function expkgOptions(t){
  // The selector lists the Worker's packages only (v53):
  // no Auto entry and no Not set entry. The selection shown
  // is the teacher's stored choice, or — with none stored —
  // the default in force: the latest version of the package
  // most of the assignment's submissions used. Grading
  // accepts every version of the selected package's name.
  const cur=t.stored_pkg||t.expected_pkg||"";
  const opts=(window.PKGOPTS||[]).slice();
  if(cur && !opts.includes(cur)) opts.push(cur);
  if(!opts.length) return '<option value="">—</option>';
  return opts.map(p=>'<option value="'+esc(p)+'"'+(p===cur?" selected":"")+">"+esc(p)+"</option>").join("");
}
async function loadTargets(){
  try{
    if(!window.PKGOPTS){
      try{ const ps=await api("/api/hw-packages");
        window.PKGOPTS=ps.map(p=>p.pkg); }
      catch(e){ window.PKGOPTS=[]; }
    }
    const ts=await api("/api/targets");
    snapSave("targets",ts);
    renderTargets(ts);
    await updateCourseBadges();
  }catch(e){ /* the section stays as it was */ }
}
window.gbPreview=async i=>{
  const t=window.GBTARGETS[i];
  const b=await api("/api/gradebook/preview?course_id="+t.course_id+"&assignment_id="+t.assignment_id);
  const secs=[...new Set(b.rows.map(r=>r.Section||""))];
  let body="", lastSec=null;
  b.rows.forEach(r=>{
    if(secs.length>1 && r.Section!==lastSec){ lastSec=r.Section;
      body+="<tr><td colspan='5' style='background:#f0f0ec'><strong>Section "+esc(lastSec||"—")+"</strong></td></tr>"; }
    body+="<tr><td><span class=\"priv\">"+esc(r.Student)+"</span></td><td><span class=\"priv\">"+esc(r.ID)+"</span></td><td>"+esc(r.Section)+"</td>"+
      (r.grade_differs? "<td class=\"diff\" style=\"background:#f7ecd2\"><span class=\"priv\">"+esc(r.score)+"</span></td><td>"+esc(r.source)+" <span class=\"priv\">(signed grade "+esc(r.student_score)+")</span></td>"
                      : "<td><span class=\"priv\">"+esc(r.score)+"</span></td><td>"+esc(r.source)+(r.pkg_mismatch? " (package mismatch)":"")+"</td>")+"</tr>";
  });
  $("gb").innerHTML="<p class='mut'>Course: "+esc(t.course_name)+" · Assignment column: "+esc(b.header[5])+" · Points Possible: "+esc(b.points_possible)+"</p>"+
   "<table><thead><tr><th>Student</th><th>ID</th><th>Section</th><th>Score</th><th>Source</th></tr></thead><tbody>"+
   body+
   "</tbody></table>"+(b.warnings.length?"<p class='err'><span class='priv'>"+b.warnings.map(esc).join("<br>")+"</span></p>":"");
};
window.gbDownload=i=>{
  const t=window.GBTARGETS[i];
  window.location="/api/gradebook.csv?course_id="+t.course_id+"&assignment_id="+t.assignment_id;
};
window.gbDownloadCourse=cid=>{
  window.location="/api/gradebook-course.zip?course_id="+cid;
};
$("savecfg").onclick=async ()=>{
  await api("/api/settings",{canvas_base_url:$("canvas_base_url").value,
    canvas_token:$("canvas_token").value, worker_base_url:$("worker_base_url").value,
    worker_base_url:$("worker_base_url").value});
  $("canvas_token").value="";
  await loadStatus(); $("connresult").textContent="Saved.";
  await refreshSubs();
};
$("testconn").onclick=async ()=>{
  const me=await api("/api/test-connection");
  $("connresult").textContent="Connected as "+me.name+" (Canvas id "+me.id+").";
  await loadTargets(); await refreshSubs();
};
function esc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
function fmtT(s){ if(s==null||isNaN(s)) return ""; s=Math.round(s); return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0"); }
// ---- Shared submission view (v29): select / sort / filter /
// group by course, student, date, homework, examined and graded.
// The same stored view drives the video wall; "graded" means a
// grade is present (the signed grade, or a teacher final grade).
const VIEWKEY="ta-view-v1";
const VIEWDEF={course:"",hw:"",student:"",from:"",to:"",exam:"all",graded:"all",sort:"examined",dir:1,group:"none"};
let VIEW={...VIEWDEF};
try{ const v=JSON.parse(localStorage.getItem(VIEWKEY)||"null"); if(v) VIEW={...VIEWDEF,...v}; }catch(e){}
let VIEWLIST=[];
function saveView(){ try{ localStorage.setItem(VIEWKEY,JSON.stringify(VIEW)); }catch(e){} }
// ---- Table → wall selection + attempts mode (v33) ----
// Ticked unit keys are kept in this browser; "View selected on
// wall" activates the hand-off and /wall then shows exactly the
// ticked units until its Clear selection control is used.
const SELKEY="ta-wall-selection-v1";
let SEL=new Set(), SELACTIVE=false;
try{ const v=JSON.parse(localStorage.getItem(SELKEY)||"null");
  if(v&&Array.isArray(v.keys)){ SEL=new Set(v.keys); SELACTIVE=!!v.active; } }catch(e){}
function saveSel(){ try{ localStorage.setItem(SELKEY,JSON.stringify({keys:[...SEL],active:SELACTIVE})); }catch(e){} }
let ATTMODE="latest";
try{ ATTMODE=localStorage.getItem("ta-table-attempts-v1")||"latest"; }catch(e){}
if(ATTMODE!=="previous") ATTMODE="latest";
function renderSelBar(){
  const n=SEL.size;
  $("selcount").textContent= n? n+" student(s) ticked" : "No students ticked";
  $("selview").disabled=!n; $("selclear").disabled=!n;
}
window.toggleSel=(key,on)=>{ if(on) SEL.add(key); else SEL.delete(key); saveSel(); renderSelBar(); syncSelAll(); };
// Select all that appear (v34): the header tick covers exactly
// the rows the current view shows (VIEWLIST, after filters and
// grouping). Ticking when some shown rows are unticked ticks
// them all; ticking when every shown row is ticked unticks the
// shown ones. Ticks on rows outside the current view are kept.
function syncSelAll(){
  const el=$("selall"); if(!el) return;
  const shown=VIEWLIST.map(s=>s.id);
  const n=shown.filter(id=>SEL.has(id)).length;
  el.checked= shown.length>0 && n===shown.length;
  el.indeterminate= n>0 && n<shown.length;
}
window.toggleSelAll=(on)=>{
  VIEWLIST.forEach(s=>{ if(on) SEL.add(s.id); else SEL.delete(s.id); });
  saveSel(); renderSubs();
};
function isGradedS(s){ return s.student_score!=null || s.final_score!=null; }
function effGradeS(s){ return s.final_score ?? s.student_score; }
function nameOfS(s){ return s.user_name || ("Student "+s.user_id); }
function cmpRank(a,b){ return a<b?-1:a>b?1:0; }
function dayLabelS(ts){ if(!ts) return "No date"; const d=new Date(ts);
  return isNaN(d)? "No date" : d.toLocaleDateString(undefined,{weekday:"short",year:"numeric",month:"short",day:"numeric"}); }
function groupLabelS(s){
  switch(VIEW.group){
    case "course": return s.course_name || "No course";
    case "hw": return s.assignment_name || "No homework";
    case "date": return dayLabelS(s.submitted_at);
    case "examined": return s.examined? "Examined":"Not examined";
    case "graded": return isGradedS(s)? "Graded":"Not graded";
  } return "";
}
function groupRankS(s){
  switch(VIEW.group){
    case "examined": return s.examined?1:0;
    case "graded": return isGradedS(s)?1:0;
    case "date": { const t=Date.parse(s.submitted_at||"");
      return isNaN(t)? Number.POSITIVE_INFINITY : -Math.floor(t/86400000); }
    case "course": return (s.course_name||"￿").toLowerCase();
    case "hw": return (s.assignment_name||"￿").toLowerCase();
  } return 0;
}
function sortValS(s){
  switch(VIEW.sort){
    case "student": return nameOfS(s).toLowerCase();
    case "course": return (s.course_name||"").toLowerCase();
    case "hw": return (s.assignment_name||"").toLowerCase();
    case "examined": return s.examined?1:0;
    case "date": { const t=Date.parse(s.submitted_at||""); return isNaN(t)? null:t; }
    case "grade": return effGradeS(s);
  } return 0;
}
function cmpSortS(a,b){
  const va=sortValS(a), vb=sortValS(b);
  if(va==null && vb==null) return 0;
  if(va==null) return 1; if(vb==null) return -1;
  return cmpRank(va,vb)*VIEW.dir;
}
function matchesS(s){
  if(VIEW.course && (s.course_name||"")!==VIEW.course) return false;
  if(VIEW.hw && (s.assignment_name||"")!==VIEW.hw) return false;
  if(VIEW.student){ const q=VIEW.student.toLowerCase();
    if(!nameOfS(s).toLowerCase().includes(q)
       && !String(s.user_id).toLowerCase().includes(q)) return false; }
  if(VIEW.from || VIEW.to){ const t=Date.parse(s.submitted_at||"");
    if(isNaN(t)) return false;
    if(VIEW.from && t<new Date(VIEW.from+"T00:00:00").getTime()) return false;
    if(VIEW.to && t>new Date(VIEW.to+"T23:59:59.999").getTime()) return false; }
  if(VIEW.exam==="examined" && !s.examined) return false;
  if(VIEW.exam==="unexamined" && s.examined) return false;
  if(VIEW.graded==="graded" && !isGradedS(s)) return false;
  if(VIEW.graded==="ungraded" && isGradedS(s)) return false;
  return true;
}
function arrangeS(list){
  const out=list.filter(matchesS);
  out.sort((a,b)=>{
    if(VIEW.group!=="none"){ const c=cmpRank(groupRankS(a),groupRankS(b)); if(c) return c; }
    const c=cmpSortS(a,b); if(c) return c;
    return cmpRank(nameOfS(a).toLowerCase(), nameOfS(b).toLowerCase());
  });
  return out;
}
function fmtDateS(ts){ if(!ts) return "—"; const d=new Date(ts);
  return isNaN(d)? "—" : d.toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"})+
    " "+d.toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"}); }
function setOptsS(id, vals, allLabel, cur){
  const el=$(id); if(!el) return cur;
  const all=(cur && !vals.includes(cur))? [...vals,cur] : vals;
  el.innerHTML='<option value="">'+allLabel+"</option>"+
    all.map(x=>'<option value="'+esc(x)+'"'+(x===cur?" selected":"")+">"+esc(x)+"</option>").join("");
  return cur;
}
function syncViewOptionsS(){
  const courses=[...new Set(SUBS.map(s=>s.course_name).filter(Boolean))].sort();
  VIEW.course=setOptsS("fcourse",courses,"All courses",VIEW.course);
  const hws=[...new Set(SUBS.filter(s=>!VIEW.course || s.course_name===VIEW.course)
    .map(s=>s.assignment_name).filter(Boolean))].sort();
  VIEW.hw=setOptsS("fhw",hws,"All homework",VIEW.hw);
}
function paintViewControlsS(){
  const set=(id,v)=>{ const el=$(id); if(el && document.activeElement!==el) el.value=v; };
  set("fcourse",VIEW.course); set("fhw",VIEW.hw); set("fstudent",VIEW.student);
  set("ffrom",VIEW.from); set("fto",VIEW.to); set("fexam",VIEW.exam);
  set("fgraded",VIEW.graded); set("fsort",VIEW.sort); set("fgroup",VIEW.group);
  const d=$("fdir"); if(d) d.textContent=VIEW.dir===1? "Ascending ↑":"Descending ↓";
  const fa=$("fattempts"); if(fa) fa.value=ATTMODE;
}
function bindViewS(){
  $("fcourse").onchange=e=>{ VIEW.course=e.target.value; saveView(); renderSubs(); };
  $("fhw").onchange=e=>{ VIEW.hw=e.target.value; saveView(); renderSubs(); };
  $("fstudent").oninput=e=>{ VIEW.student=e.target.value; saveView(); renderSubs(); };
  $("ffrom").onchange=e=>{ VIEW.from=e.target.value; saveView(); renderSubs(); };
  $("fto").onchange=e=>{ VIEW.to=e.target.value; saveView(); renderSubs(); };
  $("fexam").onchange=e=>{ VIEW.exam=e.target.value; saveView(); renderSubs(); };
  $("fgraded").onchange=e=>{ VIEW.graded=e.target.value; saveView(); renderSubs(); };
  $("fsort").onchange=e=>{ VIEW.sort=e.target.value;
    VIEW.dir=(VIEW.sort==="date"||VIEW.sort==="grade")? -1:1; saveView(); renderSubs(); };
  $("fdir").onclick=()=>{ VIEW.dir=-VIEW.dir; saveView(); renderSubs(); };
  $("fgroup").onchange=e=>{ VIEW.group=e.target.value; saveView(); renderSubs(); };
  $("freset").onclick=()=>{ VIEW={...VIEWDEF}; saveView(); renderSubs(); };
  $("fattempts").onchange=e=>{ ATTMODE=e.target.value==="previous"? "previous":"latest";
    try{ localStorage.setItem("ta-table-attempts-v1",ATTMODE); }catch(err){}
    refreshSubs(); };
  $("selview").onclick=()=>{ if(!SEL.size) return; SELACTIVE=true; saveSel();
    window.location="/wall?sel=1"; };
  $("selclear").onclick=()=>{ SEL=new Set(); SELACTIVE=false; saveSel(); renderSubs(); };
  $("selall").onchange=e=>toggleSelAll(e.target.checked);
}
// The four check cells of a submissions-table row (v63; the
// construction is shared by the canonical row and the
// previous-attempt rows, as the single combined cell was
// from v35): Package integrity, Grade signature, YouTube
// match and Warnings, one short token each. Returns an
// array of four cell HTML strings. The mismatch text, when
// given, stands in the Warnings cell.
// The YouTube match cell is display only (v70): the
// measured similarity number, or a dash when no comparison
// was made. The stored machine-readable reason behind a
// dash (v64: "not-fingerprint-format" — the package's media
// entry is neither the fingerprint file nor a WAV;
// "submitted-fingerprint-missing"; "video-fingerprint-
// failed") is aggregated by the notice above the table, and
// the stored diagnostic behind the reason (when the
// cross-check recorded one) rides on the dash as a tooltip
// (v67).
function integCells(c, downloaded, mismatch){
  c=c||{};
  const pkg = !downloaded ? '<span class="badge">—</span>' :
    (c.error ? '<span class="badge bad">check failed</span>' :
     c.internally_consistent===undefined ? '<span class="badge warn">not checked</span>' :
     badge(c.internally_consistent,"OK","FAILED"));
  const sig = !downloaded || c.grade_receipt_ok===undefined ? '<span class="mut">—</span>' :
    badge(c.grade_receipt_ok===true,"OK","FAILED");
  const flags=[c.injection_suspected? "injection"+((c.injection_flags&&c.injection_flags.length)? " @ "+fmtT(c.injection_flags[0].at_s):"") : "", c.error?esc(c.error):""].filter(Boolean).join(", ");
  const ytSim = c.youtube && c.youtube.similarity!=null ? Number(c.youtube.similarity).toFixed(4) : null;
  const ytReason = c.youtube ? (c.youtube.reason||"") : "";
  // The stored fingerprint diagnostic rides on the token as
  // a tooltip (v67): the cross-check records WHY a fingerprint
  // could not be computed (submitted_fingerprint_error /
  // video_fingerprint_error — "ffmpeg-error:183" and its
  // kin), and before v67 the cell showed only the short
  // token, so a "no fingerprint" row beside OK integrity
  // gave the teacher no way to see that the submitted WAV's
  // header, not the package, was at fault.
  const ytDiag = c.youtube ? (c.youtube.submitted_fingerprint_error||c.youtube.video_fingerprint_error||"") : "";
  const ytTitle = ytDiag ? ' title="'+esc(ytDiag)+'"' : "";
  // Display only (v70): the cell shows the measured similarity
  // number, or a dash when no comparison was made. Nothing is
  // flagged by it. The stored reason and fingerprint diagnostic
  // ride on the dash as a tooltip, and the notice above the
  // table summarises the not-measured states.
  const yt = !downloaded || !c.youtube ? '<span class="mut">—</span>' :
    c.youtube.error ? '<span class="badge bad">error</span>' :
    ytSim!=null ? '<span class="badge">'+esc(ytSim)+"</span>" :
    '<span class="mut"'+ytTitle+'>—</span>';
  const flg = flags ? '<span class="badge warn">'+esc(flags)+"</span>" : "";
  const mis = mismatch ? '<span class="err">'+mismatch+"</span>" : "";
  return [pkg, sig, yt, (flg&&mis ? flg+"<br>"+mis : flg+mis)];
}
// The YouTube-match state of a stored check when no
// comparison was made (v64): the stored reason token, or
// "not-measured" for a degraded result stored before v64
// (which carries no reason). Null when the row is not in
// that state — not downloaded, no YouTube entry, an error,
// a measured similarity, or no video yet. The notice
// above the table aggregates these states over the shown
// rows and states them once, not once per row.
function ytNotMeasured(c, downloaded){
  c=c||{};
  if(!(downloaded && c.youtube && !c.youtube.error
    && c.youtube.similarity==null
    && c.youtube.available)) return null;
  return c.youtube.reason || "not-measured";
}
// Final-grade auto-save and difference shading (v35). The
// field's rendered value is kept in dataset.init: leaving a
// changed field saves it as the teacher's grade, in place —
// no Save button, no table refresh. An untouched field writes
// nothing, so a pre-filled clean grade is never re-labelled
// as a teacher entry. The cell is shaded while the value in
// the field differs from the signed grade.
function paintFin(inp){
  const signed=inp.dataset.signed;
  const v=inp.value.trim();
  const n=Number(v);
  const d=signed!==""&&signed!=null&&v!==""&&Number.isInteger(n)
    &&n!==Number(signed);
  const td=inp.closest("td");
  if(td) td.classList.toggle("diff",d);
  inp.classList.toggle("diff",d);
  const sg=document.getElementById("fs_"+inp.dataset.uid);
  if(sg) sg.style.display=d?"":"none";
  return d;
}
async function autoSaveFinal(inp){
  const uid=inp.dataset.uid;
  const msg=document.getElementById("fm_"+uid);
  const v=inp.value.trim();
  paintFin(inp);
  if(v===inp.dataset.init){ if(msg) msg.textContent=""; return; }
  if(v===""){ if(msg) msg.textContent="a grade is required (0–10)";
    return; }
  const score=Number(v);
  if(!Number.isInteger(score)||score<0||score>10){
    if(msg) msg.textContent="whole number 0–10"; return; }
  try{
    const r=await fetch("/api/final-grade",{method:"POST",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({user_id:uid,score:score})});
    const j=await r.json(); if(!r.ok) throw new Error(j.error||"save failed");
    inp.dataset.init=String(score);
    const row=SUBS.find(x=>x.id===uid);
    if(row) row.final_score=score;
    if(msg) msg.textContent="saved ✓";
    paintFin(inp);
  }catch(err){ if(msg) msg.textContent=String(err.message||err); }
}
function bindFin(inp){
  inp.addEventListener("input",()=>paintFin(inp));
  inp.addEventListener("change",()=>autoSaveFinal(inp));
  inp.addEventListener("keydown",e=>{
    if(e.key==="Enter"){ e.preventDefault(); inp.blur(); } });
  paintFin(inp);
}
function renderSubs(){
  syncViewOptionsS(); paintViewControlsS();
  VIEWLIST=arrangeS(SUBS);
  const gcounts={};
  if(VIEW.group!=="none") VIEWLIST.forEach(s=>{ const g=groupLabelS(s); gcounts[g]=(gcounts[g]||0)+1; });
  let lastGroup=null;
  $("subs").innerHTML=VIEWLIST.map(s=>{
    const c=s.check||{};
    const fin = s.final_score ?? s.suggested_score;
    const ctx = (s.course_name||s.assignment_name) ? '<br><span class="mut">'+esc(s.course_name||"")+(s.assignment_name? " · "+esc(s.assignment_name):"")+"</span>" : "";
    const pkgline = s.pkg ? '<br><span class="mut">package '+esc(s.pkg)+"</span>" : "";
    let ghead="";
    if(VIEW.group!=="none"){ const g=groupLabelS(s);
      if(g!==lastGroup){ lastGroup=g;
        ghead='<tr class="grouprow"><td colspan="12">'+esc(g)+' <span class="mut">· '+gcounts[g]+" shown</span></td></tr>"; } }
    const ic = integCells(c,s.downloaded, s.pkg_mismatch? 'Package mismatch — submitted under '+esc(s.pkg||"")+" · this assignment expects "+esc(s.expected_pkg||"") : "");
    const fincell = s.pkg_mismatch
      ? '<td class="fincell"><span class="mut">no grade entry — package mismatch</span></td>'
      : '<td class="fincell"><input class="fin priv" type="number" min="0" max="10" id="fc_'+s.id+'" data-uid="'+esc(s.id)+'" data-signed="'+(s.student_score??"")+'" value="'+(fin??"")+'"> '+
        '<span class="mut finsign priv" id="fs_'+s.id+'" style="display:none">signed '+(s.student_score??"")+'</span> '+
        '<span class="mut finmsg" id="fm_'+s.id+'"></span></td>';
    let out=ghead+"<tr>"+
    '<td><input type="checkbox" class="selbox" style="width:auto" data-key="'+esc(s.id)+'"'+(SEL.has(s.id)?" checked":"")+"></td>"+
    '<td><a class="stuname priv" href="/wall?focus='+encodeURIComponent(s.id)+'">'+esc(nameOfS(s))+'</a><br><span class="mut priv">'+esc(s.user_id)+"</span>"+ctx+pkgline+"</td>"+
    "<td>"+fmtDateS(s.submitted_at)+"</td>"+
    "<td>"+esc(s.workflow_state||"")+"<br><span class='mut'>attempt "+esc(s.attempt??"")+"</span></td>"+
    "<td>"+(s.downloaded?badge(true,"yes",""):'<span class="badge">no</span>')+"</td>"+
    "<td>"+ic[0]+"</td><td>"+ic[1]+"</td><td>"+ic[2]+"</td><td class=\"warncell\">"+ic[3]+"</td>"+
    "<td>"+(s.student_score==null?"—":'<span class="priv">'+s.student_score+" / 10</span>")+"</td>"+
    fincell+
    '<td><input type="checkbox" style="width:auto" '+(s.examined?"checked":"")+
    ' onchange="toggleExamined(\''+s.id+'\',this.checked)">'+
    "</td></tr>";
    if(ATTMODE==="previous"){
      // Subordinate rows for the earlier attempts on disk,
      // newest first, travelling with their unit's row (v33).
      // The canonical row above is untouched: finals and
      // examined stay with the current attempt; each attempt
      // row shows that attempt's own stored check (v35).
      const atts=[...(s.attempts||[])].sort(
        (a,b)=>(b.attempt_no||0)-(a.attempt_no||0));
      out+=atts.map(a=>'<tr class="attrow"><td></td>'+
        '<td class="attname">Attempt '+esc(a.attempt_no)+' · '+esc(fmtDateS(a.submitted_at))+(a.pkg? ' · package '+esc(a.pkg):"")+'</td>'+
        "<td>"+fmtDateS(a.submitted_at)+"</td>"+
        '<td><span class="mut">attempt '+esc(a.attempt_no)+"</span></td>"+
        "<td>"+badge(true,"yes","")+"</td>"+
        (()=>{ const aic=integCells(a.check,true, a.pkg_mismatch? 'Package mismatch — submitted under '+esc(a.pkg||"")+" · this assignment expects "+esc(s.expected_pkg||"") : ""); return "<td>"+aic[0]+"</td><td>"+aic[1]+"</td><td>"+aic[2]+"</td><td class=\"warncell\">"+aic[3]+"</td>"; })()+
        "<td>"+(a.score==null?"—":'<span class="priv">'+a.score+" / 10</span>")+"</td>"+
        '<td><span class="mut">—</span></td>'+
        '<td><a href="/wall?focus='+encodeURIComponent(s.id)+'&attempt='+esc(a.attempt_no)+'">View →</a></td></tr>').join("");
      // The not-on-disk note (v33), split by cause where the
      // local records know it (v34): still downloadable, never
      // in package format, or a rejected package ZIP.
      const noteparts=[];
      if(s.attempts_missing>0)
        noteparts.push(esc(s.attempts_missing)+
          ' previous attempt(s) not downloaded — use the Redownload tool with "Include previous attempts"');
      if(s.attempts_not_format>0)
        noteparts.push(esc(s.attempts_not_format)+
          ' previous attempt(s) not in package format (no ZIP) — cannot be downloaded');
      if(s.attempts_rejected>0)
        noteparts.push(esc(s.attempts_rejected)+
          ' previous attempt(s) with a rejected package ZIP — see the Redownload tool');
      if(noteparts.length)
        out+='<tr class="attnote"><td></td><td colspan="11">'+
          noteparts.join("; ")+'.</td></tr>';
    }
    return out;
  }).join("");
  const ytn=$("ytnotice");
  if(ytn){
    // The one-time notice (v64) aggregates the YouTube-match
    // states actually shown — canonical rows and, in
    // previous-attempts mode, attempt rows — instead of
    // asserting the tooling is unavailable.
    const counts={};
    const tally=r=>{ if(r) counts[r]=(counts[r]||0)+1; };
    VIEWLIST.forEach(s=>{ tally(ytNotMeasured(s.check,s.downloaded));
      if(ATTMODE==="previous") (s.attempts||[]).forEach(a=>tally(ytNotMeasured(a.check,true))); });
    const labels={"not-fingerprint-format":"no usable media",
      "submitted-fingerprint-missing":"no fingerprint",
      "video-fingerprint-failed":"video fingerprint failed",
      "not-measured":"not measured"};
    const parts=Object.keys(counts).map(r=>counts[r]+" × "+(labels[r]||r));
    const total=Object.values(counts).reduce((a,b)=>a+b,0);
    ytn.style.display=total?"":"none";
    ytn.textContent=total? "YouTube match could not be measured for "+total+" shown row(s): "+parts.join(", ")+"." : "";
  }
  document.querySelectorAll(".selbox").forEach(b=>
    b.onchange=()=>toggleSel(b.dataset.key, b.checked));
  document.querySelectorAll("input.fin").forEach(inp=>{
    inp.dataset.init=inp.value;
    bindFin(inp);
  });
  renderSelBar(); syncSelAll();
  applyPrivacy();
  $("fcount").textContent = SUBS.length
    ? "Showing "+VIEWLIST.length+" of "+SUBS.length+" submission(s)"+
      (VIEW.group!=="none"? " · grouped by "+VIEW.group : "")
    : "";
  $("subshint").textContent = SUBS.length
    ? (VIEWLIST.length ? "" :
       "No submissions match the current view — change the selections above, or Reset view.")
    : (!(STATUS&&STATUS.token_set)
      ? "Nothing is listed because no Canvas token is saved yet. Save one in Setup and the automatic scan of your published courses fills this list in."
      : "Canvas returned no submissions in the scanned courses yet.");
}
async function refreshSubs(local){
  // local=true asks for the disk-only prefill (v31): the
  // downloaded submissions paint at once, with no Canvas call,
  // and the full refresh that follows replaces them.
  let surl="/api/submissions"+(local?"?local=1":"");
  if(ATTMODE==="previous") surl+=(local?"&attempts=1":"?attempts=1");
  SUBS=await api(surl);
  snapSave("subs",SUBS);
  renderSubs();
  // v66: the roster is what the Activity log's name
  // wrapping matches against; a line written before the
  // roster loaded was rendered plain. Re-render the log
  // now that the names are known, so the privacy toggle
  // covers those lines too.
  if(typeof renderActivity==="function") renderActivity();
  rdSyncOptions();
  if(!RDINIT && !local){ RDINIT=true; rdEstimate(); }
  if(local && VIEWLIST.length)
    $("subshint").textContent="Showing the submissions already on this computer — refreshing from Canvas…";
}
window.toggleExamined=async (uid,on)=>{
  await api("/api/examined",{id:uid,examined:on,via:"manual"});
  await refreshSubs();
};
function renderDemoState(){
  if(!STATUS) return;
  $("demostate").textContent = STATUS.demo_generating
    ? "Generation is running — progress is in the Activity log."
    : STATUS.demo_count
      ? "Currently on the wall: "+STATUS.demo_count+" test example(s)"
        +(STATUS.demo_generated
          ? ", generated on this computer."
          : " from the set bundled with an earlier install — Remove "
            +"does not touch those; Generate replaces them with a "
            +"locally generated set.")
      : "None are on the wall at the moment.";
  $("gendemos").disabled = !!STATUS.demo_generating;
}
$("gendemos").onclick=async ()=>{
  const r=await api("/api/demos/generate",{});
  $("demoresult").textContent = r.started
    ? "Generating — watch the Activity log in Setup; the examples appear on the wall when ready."
    : "Generation is already running.";
  await loadStatus();
};
$("rmdemos").onclick=async ()=>{
  if(!confirm("Remove the generated test examples? Only the set generated on this computer is removed; examples bundled with an earlier install are left alone. The generated set can be made again at any time.")) return;
  const r=await api("/api/demos/remove",{});
  $("demoresult").textContent = r.removed
    ? "Removed "+r.removed+" generated file(s)."
    : "No generated examples to remove.";
  await loadStatus();
};
$("checkcanvas").onclick=async ()=>{ const r=await api("/api/download",{}); $("dlresult").textContent=r.outcome||""; await loadStatus(); await refreshSubs(); };
$("checkall").onclick=async ()=>{ const r=await api("/api/check-all",{}); $("dlresult").textContent="Integrity checks: "+r.checked+" OK"+(r.errors?(", "+r.errors+" failed (see the row)"):"")+" of "+r.total+" downloaded submission(s)"+(r.attempt_total?(", plus "+r.attempt_checked+" previous-attempt check(s)"+(r.attempt_errors?(", "+r.attempt_errors+" failed"):"")):"")+"."; await refreshSubs(); };
$("exportcoded").onclick=async ()=>{ const r=await api("/api/export",{}); $("exportresult").textContent=r.count+" coded files in "+r.export_dir+" (mapping stays in the data folder)."; };
// ---- Redownload tool (v32) ----
let RD={course:"",hw:""}, RDT=null, RDP=null, RDINIT=false;
function fmtDur(s){ s=Math.max(0,Math.round(s)); if(s<60) return s+" s"; const m=Math.floor(s/60), r=s%60; return m+" min"+(r? " "+r+" s":""); }
function rdFilters(){ return {course:RD.course, hw:RD.hw,
  student:$("rdstudent").value, from:$("rdfrom").value, to:$("rdto").value,
  exam:$("rdexam").value, graded:$("rdgraded").value,
  scope:(document.querySelector('input[name="rdscope"]:checked')||{}).value||"current",
  force:$("rdforce").checked}; }
function rdSyncOptions(){
  const courses=[...new Set(SUBS.map(s=>s.course_name).filter(Boolean))].sort();
  $("rdcourse").innerHTML='<option value="">All courses</option>'+courses.map(c=>'<option value="'+esc(c)+'"'+(c===RD.course?" selected":"")+">"+esc(c)+"</option>").join("");
  const hws=[...new Set(SUBS.filter(s=>!RD.course || s.course_name===RD.course).map(s=>s.assignment_name).filter(Boolean))].sort();
  $("rdhw").innerHTML='<option value="">All homework</option>'+hws.map(c=>'<option value="'+esc(c)+'"'+(c===RD.hw?" selected":"")+">"+esc(c)+"</option>").join("");
}
function rdShowDetails(nif){
  // The per-attempt enumeration (v66): the always-visible
  // Redownload lines carry counts only; the names live
  // here, in a collapsed block, each wrapped in a priv
  // span so the privacy toggle covers them like any other
  // rendering of a name.
  const d=$("rddetails"), b=$("rddetailsbody");
  if(!d||!b) return;
  if(nif&&nif.length){
    b.innerHTML=nif.map(n=>'<span class="priv">'+esc(n.user_name||"")+"</span> attempt "+esc(n.attempt)+" ("+esc(n.holds||"")+")").join(", ");
    d.style.display="";
  } else {
    b.innerHTML=""; d.style.display="none";
  }
}
async function rdEstimate(){
  if(!(STATUS&&STATUS.token_set)){ $("rdestimate").textContent="Save a Canvas token in Setup to estimate a redownload."; return; }
  try{
    const e=await api("/api/redownload-estimate", rdFilters());
    const mb=(e.bytes/1048576).toFixed(1);
    $("rdestimate").textContent="Selection: "+e.packages+" package(s) — "+e.to_fetch+" to fetch ("+mb+" MB), "+e.present+" already present."+
      ((e.not_in_format&&e.not_in_format.length)? " "+e.not_in_format.length+" previous attempt(s) not in package format (not downloaded)." : "")+
      (e.rejected? " "+e.rejected+" previous attempt(s) already rejected (ZIP on record) — not fetched." : "");
    rdShowDetails(e.not_in_format);
  }catch(err){ $("rdestimate").textContent="Estimate unavailable: "+String(err.message||err); }
}
function rdSchedule(){ clearTimeout(RDT); RDT=setTimeout(rdEstimate, 250); }
$("rdcourse").onchange=e=>{ RD.course=e.target.value; rdSyncOptions(); rdSchedule(); };
$("rdhw").onchange=e=>{ RD.hw=e.target.value; rdSchedule(); };
$("rdstudent").oninput=rdSchedule;
$("rdfrom").onchange=rdSchedule; $("rdto").onchange=rdSchedule;
$("rdexam").onchange=rdSchedule; $("rdgraded").onchange=rdSchedule;
document.querySelectorAll('input[name="rdscope"]').forEach(r=>r.onchange=rdSchedule);
$("rdforce").onchange=rdSchedule;
$("rddo").onclick=async ()=>{
  $("rddo").disabled=true; $("rdresult").textContent="";
  try{
    const r=await api("/api/redownload", rdFilters());
    $("rdresult").textContent= r.already_running? "A redownload is already running." : "Redownload started.";
    rdPoll();
  }catch(e){ $("rdresult").textContent=String(e.message||e); $("rddo").disabled=false; }
};
function rdPoll(){
  clearInterval(RDP);
  RDP=setInterval(async ()=>{
    try{
      const r=await fetch("/api/redownload/status"); const st=await r.json();
      if(st.running){
        $("rdprogress").textContent= st.phase==="planning"
          ? "Planning: reading the selected assignments (incl. previous attempts)… "+Math.round(st.elapsed_s||0)+" s elapsed"
          : "Downloading: "+st.done+" of "+st.total+" package(s) · "+
            (st.bytes_done/1048576).toFixed(1)+" of "+(st.bytes_total/1048576).toFixed(1)+" MB · "+
            Math.round(st.elapsed_s||0)+" s elapsed · ≈ "+fmtDur(st.remaining_s||0)+" remaining";
      } else {
        clearInterval(RDP);
        const e=st.estimate||{};
        $("rdprogress").textContent="";
        if(st.summary) $("rdresult").textContent="Done: "+st.summary+" — actual "+fmtDur(st.seconds||0)+".";
        if(st.not_in_format&&st.not_in_format.length) rdShowDetails(st.not_in_format);
        $("rddo").disabled=false;
        await loadStatus(); await refreshSubs(); rdEstimate();
      }
    }catch(e){ /* the next tick retries */ }
  }, 1000);
}
// ---- Bulk keyframe detection (v79): starts a bulk run
// on the server-side queue shared with the wall's
// single-view detection, and polls its progress — done of
// total, the video being processed, and the server's
// time estimate for the remainder.
let KFBULKT=null;
async function kfBulkPoll(){
  let j;
  try{ const r=await fetch("/api/keyframes/bulk"); j=await r.json(); }
  catch(e){ return; }
  const btn=$("kfbulkbtn"), line=$("kfbulkline"), prog=$("kfbulkprog");
  if(!btn) return;
  clearTimeout(KFBULKT);
  if(j.active){
    btn.disabled=true;
    line.textContent="Detecting keyframes in the background…";
    let t="Detected "+j.done+" of "+j.total+" video"+(j.total===1?"":"s");
    if(j.failed) t+=" ("+j.failed+" failed)";
    if(j.current) t+=" — now processing: "+j.current;
    else if(j.priority_current) t+=" — a single-view detection goes first: "+j.priority_current;
    if(j.eta_s!=null) t+=" — about "+fmtDur(j.eta_s)+" left"
      +(j.eta_basis==="default"?" (rough estimate, until the first video finishes)":"");
    prog.textContent=t;
    KFBULKT=setTimeout(kfBulkPoll,2000);
  } else {
    btn.disabled=!j.candidates;
    line.textContent=j.candidates
      ? j.candidates+" downloaded video"+(j.candidates===1?" has":"s have")+" no keyframes yet."
      : "Every downloaded video has keyframes.";
    prog.textContent=j.summary? "Last bulk run: "+j.summary+"." : "";
  }
}
$("kfbulkbtn").onclick=async ()=>{
  $("kfbulkbtn").disabled=true;
  try{ await api("/api/keyframes/bulk",{}); }
  catch(e){ $("kfbulkprog").textContent=String(e.message||e); }
  kfBulkPoll();
};
kfBulkPoll();
async function refreshCounts(){
  // Light status refresh after a background pass: updates only the
  // Setup counts line, never the form, so it cannot disturb
  // anything being typed. (The submissions table itself
  // is refreshed by refreshSubs at the same moment - before this,
  // a finished automatic pass left the table and the "Downloaded
  // packages" count showing their pre-pass values until a manual
  // reload, which is what the teacher's v12 screenshot showed.)
  try{
    const r=await fetch("/api/status"); const st=await r.json(); STATUS=st;
    $("cfgmeta").textContent="App "+(st.app_version||"")+" · Config: "+st.config_file+" · Data: "+st.data_dir+
      " · Downloaded submissions: "+st.downloaded_count+
      " · YouTube acoustic check: "+(st.ffmpeg_available?"ffmpeg found (Chromaprint fingerprint)":"ffmpeg not found - the acoustic cross-check cannot run")+
      " · "+(st.ytdlp||"");
  }catch(e){ /* retried after the next pass */ }
}
let ACTSEQ=0, ACTBUSY=false, ACTENTRIES=[], ACTBASED=false;
// ---- Activity name redaction (v47): log lines name
// students (downloads, checks, video downloads). The
// page keeps the raw entries and renders each message
// through activityMsgNode, which wraps exact occurrences
// of the known student names and IDs — the roster the
// submissions table already holds: each student's name,
// its "Last, First" form, and the student ID — in priv
// spans, so the rest of each line stays readable. The
// log re-renders when the roster arrives or changes and
// when privacy is toggled, so a line written before the
// roster loaded is covered too. A match flanked by more
// letters (a name) or more digits (an ID) is not a
// match, so byte counts and longer words are untouched.
let ACTRE=null, ACTREKEY="";
function activityRegex(){
  const vals=new Set();
  SUBS.forEach(s=>{ const nm=(s.user_name||"").trim();
    if(nm){ vals.add(nm);
      const parts=nm.split(/\s+/);
      if(parts.length>1) vals.add(parts[parts.length-1]+", "+parts.slice(0,-1).join(" ")); }
    if(s.user_id!=null && String(s.user_id)) vals.add(String(s.user_id)); });
  const arr=[...vals].filter(v=>v.length>1)
    .sort((a,b)=>b.length-a.length);
  const key=arr.join("\n");
  if(key!==ACTREKEY){ ACTREKEY=key;
    ACTRE=arr.length? new RegExp(arr.map(v=>
      v.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|"),"g") : null; }
  return ACTRE;
}
function activityMsgNode(msg){
  const frag=document.createDocumentFragment();
  const re=activityRegex();
  if(!re){ frag.appendChild(document.createTextNode(msg)); return frag; }
  let last=0, m; re.lastIndex=0;
  while((m=re.exec(msg))){
    const before=msg[m.index-1]||"", after=msg[m.index+m[0].length]||"";
    const bad=/^\d+$/.test(m[0])
      ? (/\d/.test(before)||/\d/.test(after))
      : (/[A-Za-z]/.test(before)||/[A-Za-z]/.test(after));
    if(bad) continue;
    if(m.index>last) frag.appendChild(
      document.createTextNode(msg.slice(last,m.index)));
    const sp=document.createElement("span");
    sp.className="priv"; sp.textContent=m[0];
    frag.appendChild(sp);
    last=m.index+m[0].length;
    if(m[0].length===0) re.lastIndex++;
  }
  if(last<msg.length) frag.appendChild(
    document.createTextNode(msg.slice(last)));
  return frag;
}
function renderActivity(){
  const box=$("activitylog"); if(!box) return;
  const stick=!box.children.length ||
    box.scrollTop+box.clientHeight>=box.scrollHeight-30;
  const top=box.scrollTop;
  box.innerHTML="";
  for(const e of ACTENTRIES){
    const d=document.createElement("div");
    const s=document.createElement("span");
    s.className="k-"+e.kind; s.textContent=e.kind;
    d.textContent=e.ts+"  ["; d.appendChild(s);
    d.appendChild(document.createTextNode("] "));
    d.appendChild(activityMsgNode(e.msg));
    box.appendChild(d);
  }
  box.scrollTop=stick? box.scrollHeight : top;
}
async function pollActivity(){
  if(ACTBUSY) return; ACTBUSY=true;
  try{
    const r=await fetch("/api/activity?since="+ACTSEQ);
    const j=await r.json();
    if(!ACTBASED){
      // v79: the first answer loads the backlog the server
      // still holds (its store keeps the last 400 lines), so
      // the panel shows what was logged before this page
      // session — returning from the wall no longer blanks
      // it. From v61 to v78 the first answer only set the
      // baseline and the backlog was never replayed into
      // the panel. The client keeps the same 400 lines the
      // server does.
      ACTBASED=true;
      for(const e of j.entries){
        ACTSEQ=Math.max(ACTSEQ,e.seq);
        ACTENTRIES.push(e);
      }
      while(ACTENTRIES.length>400) ACTENTRIES.shift();
      if(j.entries.length) renderActivity();
    } else {
      for(const e of j.entries){
        ACTSEQ=Math.max(ACTSEQ,e.seq);
        ACTENTRIES.push(e);
      }
      while(ACTENTRIES.length>400) ACTENTRIES.shift();
      if(j.entries.length) renderActivity();
      if(j.entries.some(e=>e.kind==="auto"&&e.msg.indexOf("pass finished")===0)){
        refreshSubs(); refreshCounts(); updateCourseBadges();
      }
    }
    if(j.auto) $("autoline").textContent="Check Canvas runs automatically (at startup, as soon as a token is saved, then every 10 min): all your published teaching courses are checked, new or changed submissions are downloaded, then integrity checks and YouTube videos run in parallel. Last: "+
      (STATUS&&STATUS.auto_last? new Date(STATUS.auto_last).toLocaleTimeString():"—")+" — "+j.auto+(j.running?" (a pass is running now)":"");
  }catch(e){ /* the panel retries on the next tick */ }
  ACTBUSY=false;
}
setInterval(pollActivity,2000);
// Back/forward and page revisits: paint the tables at once from
// the snapshot of the last render kept in this tab's session
// storage, then the normal loads below replace them with fresh
// data as it arrives. When the browser restores this page from
// its back/forward cache the DOM is already as it was; the
// pageshow handler then refreshes the data in place.
function restoreSnapshots(){
  const st=snapLoad("status"); if(st){ STATUS=st; renderStatusMeta(); }
  const cs=snapLoad("courses"); if(cs) renderCourses(cs);
  const ts=snapLoad("targets"); if(ts) renderTargets(ts);
  const sb=snapLoad("subs");
  if(sb){ SUBS=sb; renderSubs();
    $("subshint").textContent="Showing the submissions list as it was when you last saw this page — refreshing…"; }
}
bindViewS();
$("privbtn").onclick=()=>{ PRIV=!PRIV;
  try{ localStorage.setItem(PRIVKEY,PRIV?"1":"0"); }catch(e){}
  applyPrivacy(); };
applyPrivacy();
restoreSnapshots();
window.addEventListener("pageshow",e=>{
  if(e.persisted){ refreshSubs(); loadTargets(); updateCourseBadges(); }
});
refreshSubs(true).catch(()=>{});
loadStatus().then(()=>{ refreshSubs(); pollActivity(); }).catch(()=>{});
</script></body></html>
"""

WALL_PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Video Wall — Teacher Audit</title>
<script>try{if(localStorage.getItem("ta-privacy-v1")==="1")document.documentElement.classList.add("privacy-on")}catch(e){}</script>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#14181d;color:#eceff1}
header{background:#243b53;color:#fff;padding:12px 18px;display:flex;gap:14px;align-items:baseline;flex-wrap:wrap}
header h1{font-size:18px;margin:0} header a{color:#bcd}
header .appver{font-size:12px;font-weight:400;color:#9fb0bd}
main{padding:14px 16px 120px;max-width:none;margin:0}
.grid{display:grid;gap:12px}
.tile{background:#1e242c;border:1px solid #39424e;border-radius:8px;padding:8px;cursor:pointer}
.tile video{width:100%;aspect-ratio:16/9;background:#000;border-radius:5px;display:block}
.tile .nm{font-weight:600;font-size:14px;margin:7px 0 2px}
.badge{display:inline-block;padding:1px 7px;border-radius:9px;font-size:11.5px;background:#39424e;color:#dfe6ec;margin-right:4px}
.demo{background:#7a5a2e}.ok{background:#2e5e3a}.bad{background:#8f2d2d}.warn{background:#7a642e}
.mut{color:#9fb0bd;font-size:12px}.err{color:#ff9d9d;white-space:pre-wrap}
#master{position:fixed;left:0;right:0;bottom:0;background:#20262e;border-top:1px solid #39424e;padding:10px 16px;z-index:5}
#master input[type=range]{width:100%;height:28px}
#master .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
button{background:#33506e;color:#fff;border:0;border-radius:5px;padding:8px 13px;font-size:14px;cursor:pointer}
button.secondary{background:#39424e}
button:disabled{opacity:.45}
select{background:#39424e;color:#fff;border:1px solid #55606c;border-radius:5px;padding:6px}
#viewctl{display:flex;gap:8px 14px;flex-wrap:wrap;align-items:end;margin:4px 0 10px}
#viewctl label{font-size:12px;color:#9fb0bd}
#viewctl select,#viewctl input{display:block;margin-top:3px;background:#39424e;color:#fff;border:1px solid #55606c;border-radius:5px;padding:6px;color-scheme:dark}
#viewctl button{margin:0}
.ghead{grid-column:1/-1;background:#20262e;border:1px solid #39424e;border-radius:6px;padding:7px 12px;font-weight:600;font-size:14px}
#zoom{display:none}
#zoomwrap{display:flex;gap:16px;flex-wrap:wrap;height:calc(100vh - 185px);min-height:430px}
#zoomvid{flex:2;min-width:320px;height:100%;min-height:0;display:flex;flex-direction:column;background:#000;border-radius:8px;overflow:hidden}
#zvwrap{flex:1;min-height:0;position:relative}
#zvwrap video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
#zbar{flex:none;display:flex;gap:10px;align-items:center;background:#20262e;padding:8px 10px}
#zbar input[type=range]{flex:1;height:24px}
#zbar button{padding:5px 10px}
#zoominfo{flex:1;min-width:320px;height:100%;display:flex;flex-direction:column;gap:8px;min-height:0}
#studentcard{background:#1e242c;border:1px solid #39424e;border-radius:8px;padding:10px 14px;flex:none}
#studentcard input.fin2{background:#39424e;color:#fff;border:1px solid #55606c;border-radius:5px;padding:6px;width:64px}
#studentcard input.fin2.diff{background:#f7ecd2;color:#1c1c1a}
.panel{background:#1e242c;border:1px solid #39424e;border-radius:8px;display:flex;flex-direction:column;min-height:0;overflow:hidden}
.panel-head{flex:none;display:flex;justify-content:space-between;align-items:center;padding:7px 12px;border-bottom:1px solid #39424e}
.panel-head h3{margin:0;font-size:15px}
.pbtn{background:#39424e;padding:2px 9px;font-size:13px;margin-left:5px}
.panel-body{overflow-y:auto;padding:8px 12px 10px;min-height:0;position:relative}
@media (max-width:900px){#zoomwrap{height:auto}#zvwrap{min-height:280px}.panel-body{max-height:45vh}}
.chunk{padding:6px 8px;border-radius:5px;cursor:pointer;font-size:13.5px;line-height:1.45}
.chunk:hover{background:#2a323c}.chunk.active{background:#33506e}
.chunk .t{color:#9fc3e8;font-size:12px;margin-right:6px}
#novideo{aspect-ratio:16/9;background:#0c0f12;border-radius:5px;display:flex;align-items:center;justify-content:center;color:#9fb0bd;font-size:13px;text-align:center;padding:10px}
.tile.sel{outline:2px solid #9fc3e8;outline-offset:-2px}
#wallwrap{display:flex;gap:12px;align-items:flex-start}
#wallwrap .grid{flex:1;min-width:0}
#hoverpanel{flex:0 0 340px;width:340px;position:sticky;top:12px;height:calc(100vh - 140px);max-height:calc(100vh - 140px);display:flex;flex-direction:column;gap:8px;min-height:0}
#hoverpanel .hpanel{flex:1 1 0;background:#1e242c;border:1px solid #39424e;border-radius:8px;display:flex;flex-direction:column;min-height:0;overflow:hidden}
#hoverpanel .panel-body{flex:1}
#hoverpanel .panel-head{cursor:pointer}
#hoverpanel .hpanel.collapsed{flex:0 0 auto}
#hoverpanel .hpanel.collapsed .panel-body{display:none}
#hpcard{background:#1e242c;border:1px solid #39424e;border-radius:8px;padding:10px 14px;flex:none}
.kflist{display:flex;flex-direction:column;gap:8px}
.kfstill{position:relative;cursor:pointer;border:2px solid transparent;border-radius:5px;overflow:hidden;background:#000;flex:none}
.kfstill img{width:100%;display:block}
.kfstill .kft{position:absolute;left:0;bottom:0;background:rgba(0,0,0,.65);color:#fff;font-size:11.5px;padding:1px 6px;border-radius:0 4px 0 0}
.kfstill.active{border-color:#9fc3e8}
.kfstill .kfexp{position:absolute;top:2px;right:2px;background:rgba(0,0,0,.65);color:#fff;border:0;border-radius:4px;padding:1px 7px;font-size:13px;cursor:pointer;line-height:1.4}
#kfzoom{position:fixed;inset:0;background:rgba(0,0,0,.88);display:none;align-items:center;justify-content:center;z-index:50;flex-direction:column;gap:10px}
#kfzoom.open{display:flex}
#kfzoom img{max-width:92vw;max-height:82vh;border-radius:6px}
#kfzoom .row{display:flex;gap:10px;align-items:center;color:#fff;font-size:14px}
#znovideo{aspect-ratio:16/9;background:#0c0f12;border-radius:5px;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;color:#9fb0bd;font-size:13px;text-align:center;padding:10px}
#selbar{background:#243b53;color:#fff;border-radius:8px;padding:9px 14px;margin:0 0 10px}
#selbar button{margin-left:10px}
@media (max-width:900px){#wallwrap{flex-direction:column}#hoverpanel{flex:none;width:100%;position:static;height:auto;max-height:none}#hoverpanel .hpanel{flex:none}#hoverpanel .panel-body{max-height:40vh}}
#privbtn{background:#39424e;color:#fff}
#privbtn[aria-pressed="true"]{background:#f7ecd2;color:#8f2d2d;font-weight:600}
html.privacy-on .priv{color:transparent!important;background:#8b939b!important;border-radius:3px;user-select:none!important;-webkit-user-select:none!important;text-shadow:none!important}
html.privacy-on .priv *{color:transparent!important;background:transparent!important;text-shadow:none!important}
html.privacy-on input.priv{pointer-events:none}
html.privacy-on input.priv::placeholder{color:transparent!important;opacity:0!important}
</style></head><body>
<header><h1>Video Wall</h1><span class="appver">Teacher Audit · @@APP_VERSION@@</span><a href="/">← back to audit</a>
<button id="privbtn" aria-pressed="false">Hide names &amp; grades</button>
<span class="mut">A screenful of students at a time. All showing videos scrub together; tiles are muted — hover a tile to hear it, zoom into one to listen and mark times. To scrub with the mouse: hold the <strong>right</strong> mouse button on a video and drag left/right — every showing video moves together and the hovered one keeps the sound (one tile width of travel = the whole take). The right-click menu is off on the wall for this.</span></header>
<main>
<p id="werr" class="err"></p>
<div id="zoom">
  <p><button class="secondary" id="backbtn">← Back to wall</button> <button class="secondary" id="prevstu">← Prev student</button> <button class="secondary" id="nextstu">Next student →</button> <span id="zoomtitle"></span> <span class="mut" id="fpsinfo"></span> <span class="mut">Tab / Shift-Tab: next / previous student (a changed grade is saved on the way) · Right-button drag on the video scrubs</span></p>
  <div id="zoomwrap">
    <div id="zoomvid">
      <div id="zvwrap"><video id="zv" playsinline disablepictureinpicture></video></div>
      <div id="zbar">
        <button id="zplay" title="play / pause">▶</button>
        <input type="range" id="zseek" min="0" max="1000" value="0">
        <span id="ztime">--:-- / --:--</span>
        <button id="zmute" title="mute / unmute">🔊</button>
        <button id="zfull" title="fullscreen — the position bar stays">⛶</button>
      </div>
    </div>
    <div id="zoominfo">
      <div id="studentcard"></div>
      <section class="panel" data-panel="marks" data-state="normal">
        <div class="panel-head"><h3>Time marks</h3><span><button class="pbtn" data-expand title="expand / restore this panel">⤢</button><button class="pbtn" data-collapse title="collapse / expand this panel">▾</button></span></div>
        <div class="panel-body">
          <p style="margin-top:0"><button id="markbtn">⏱ Mark this time</button> <input id="marknote" placeholder="note (optional)" style="background:#39424e;color:#fff;border:1px solid #55606c;border-radius:5px;padding:6px;width:42%"> <span class="mut">or press M</span></p>
          <div id="zmarks"></div>
        </div>
      </section>
      <section class="panel" data-panel="critique" data-state="normal">
        <div class="panel-head"><h3>Critique</h3><span><button class="pbtn" data-expand title="expand / restore this panel">⤢</button><button class="pbtn" data-collapse title="collapse / expand this panel">▾</button></span></div>
        <div class="panel-body"><p id="zcritique" style="font-size:13.5px;line-height:1.5;margin-top:0;white-space:pre-line"></p></div>
      </section>
      <section class="panel" data-panel="transcript" data-state="normal">
        <div class="panel-head"><h3>Transcript</h3><span><button class="pbtn" data-expand title="expand / restore this panel">⤢</button><button class="pbtn" data-collapse title="collapse / expand this panel">▾</button></span></div>
        <div class="panel-body" id="transcriptbody"><div id="ztrans"></div></div>
      </section>
      <section class="panel" data-panel="keyframes" data-state="normal">
        <div class="panel-head"><h3>Keyframes</h3><span><button class="pbtn" data-expand title="expand / restore this panel">⤢</button><button class="pbtn" data-collapse title="collapse / expand this panel">▾</button></span></div>
        <div class="panel-body"><div id="zkf"></div></div>
      </section>
    </div>
  </div>
</div>
<div id="wall">
  <div id="selbar" style="display:none"></div>
  <div id="viewctl">
  <label>Course <select id="fcourse"><option value="">All courses</option></select></label>
  <label>Homework <select id="fhw"><option value="">All homework</option></select></label>
  <label>Student <input type="text" id="fstudent" placeholder="name or ID contains…"></label>
  <label>Submitted from <input type="date" id="ffrom"></label>
  <label>to <input type="date" id="fto"></label>
  <label>Examined <select id="fexam"><option value="all">All</option><option value="unexamined">Not examined</option><option value="examined">Examined</option></select></label>
  <label>Graded <select id="fgraded"><option value="all">All</option><option value="graded">Graded</option><option value="ungraded">Not graded</option></select></label>
  <label>Sort by <select id="fsort"><option value="examined">Examined</option><option value="student">Student</option><option value="date">Date submitted</option><option value="course">Course</option><option value="hw">Homework</option><option value="grade">Grade</option></select></label>
  <button class="secondary" id="fdir" title="reverse the sort direction">Ascending ↑</button>
  <label>Group by <select id="fgroup"><option value="none">No grouping</option><option value="course">Course</option><option value="hw">Homework</option><option value="date">Date submitted</option><option value="examined">Examined</option><option value="graded">Graded</option></select></label>
  <button class="secondary" id="freset">Reset view</button>
  <span class="mut" id="fcount"></span>
  </div>
  <p class="mut" style="margin-top:0">Select, sort, filter and group the takes below — the same view applies in the submissions table, and the choice is kept in this browser. “Graded” means a grade is present: the signed grade, or a final grade you entered. Sorting by Examined lists the not-yet-examined first (ascending).</p>
  <p><label>Zoom <input type="range" id="tilesize" min="220" max="680" step="20" value="340" style="vertical-align:middle;width:200px"></label> <span class="mut" id="zoomlabel"></span>
  <button class="secondary" id="prevp">← Prev</button> <span id="pageinfo"></span> <button class="secondary" id="nextp">Next →</button>
  <span class="mut" id="wallcount"></span>
  <button class="secondary" id="exportmarks">Export marks (.txt)</button> <span class="mut" id="markcount"></span>
  <button class="secondary" id="attbtn" style="display:none">All attempts</button> <span class="mut" id="attstatus"></span></p>
  <div id="wallwrap">
  <div class="grid" id="grid"></div>
  <aside id="hoverpanel" aria-label="Selected take details">
    <div id="hpcard"></div>
    <section class="hpanel" data-hpanel="marks"><div class="panel-head"><h3>Time marks</h3><span><button class="pbtn" data-hcollapse title="collapse / expand this section">▾</button></span></div><div class="panel-body"><div id="hpmarks"></div></div></section>
    <section class="hpanel" data-hpanel="critique"><div class="panel-head"><h3>Critique</h3><span><button class="pbtn" data-hcollapse title="collapse / expand this section">▾</button></span></div><div class="panel-body"><p id="hpcritique" style="font-size:13.5px;line-height:1.5;margin-top:0;white-space:pre-line"></p></div></section>
    <section class="hpanel" data-hpanel="transcript"><div class="panel-head"><h3>Transcript</h3><span><button class="pbtn" data-hcollapse title="collapse / expand this section">▾</button></span></div><div class="panel-body"><div id="hptrans"></div></div></section>
    <section class="hpanel" data-hpanel="keyframes"><div class="panel-head"><h3>Keyframes</h3><span><button class="pbtn" data-hcollapse title="collapse / expand this section">▾</button></span></div><div class="panel-body"><div id="hpkf"></div></div></section>
  </aside>
  </div>
</div>
</main>
<div id="master">
  <div class="row">
    <button id="playall">▶ Play all</button>
    <button class="secondary" id="pauseall">⏸ Pause all</button>
    <strong id="pctlabel">0%</strong>
    <span class="mut">master scrub — every showing video moves to the same fraction of its own length · Keys: Space = play/pause, ←/→ = step one frame (in zoom: one frame at the measured rate; Tab / Shift-Tab = next / previous student)</span>
    <label>Speed <select id="speed"><option>0.5</option><option selected>1</option><option>1.5</option><option>2</option></select></label>
    <span class="mut" id="syncinfo"></span>
  </div>
  <input type="range" id="scrub" min="0" max="1000" value="0">
</div>
<div id="kfzoom" role="dialog" aria-label="Keyframe still, enlarged">
  <img id="kfzoomimg" alt="Board keyframe still, enlarged">
  <div class="row"><span id="kfzoomcap"></span><button id="kfzoomgo">Go to this moment</button><button class="secondary" id="kfzoomclose">Close</button></div>
</div>
<script>
const $=id=>document.getElementById(id);
let STUDENTS=[], page=0, zoomId=null, raf=null, MARKS={}, SCRUB=null, ZSCRUB=null;
// ---- Privacy toggle (v45): same stored choice and root
// class as the dashboard (see there). Hides student names
// and grades behind grey bars on the tiles, in the side
// panel and in the zoom view, at once and on later renders.
const PRIVKEY="ta-privacy-v1";
let PRIV=false;
try{ PRIV=localStorage.getItem(PRIVKEY)==="1"; }catch(e){}
function applyPrivacy(){
  document.documentElement.classList.toggle("privacy-on",PRIV);
  const b=$("privbtn");
  if(b){ b.setAttribute("aria-pressed",PRIV?"true":"false");
    b.textContent=PRIV? "Privacy on — names & grades hidden · Show them"
                      : "Hide names & grades"; }
  document.querySelectorAll("input.fin2").forEach(i=>{ i.disabled=PRIV; });
}
window.addEventListener("storage",e=>{
  if(e.key===PRIVKEY){ PRIV=e.newValue==="1"; applyPrivacy(); } });
// WALLPLAY (v42): the ids of the wall tiles that were playing
// when the zoom view opened; Back restores exactly that set,
// so the wall comes back as it was.
let WALLPLAY=new Set();
// WALLDIRTY (v60): the full load replaced the wall's data
// while the zoom view was open (load() does not render
// then). Back rebuilds the wall in that case only; on an
// ordinary return the tiles are kept alive, frames and
// buffered ranges intact.
let WALLDIRTY=false;
// ---- The wall's desired state (v69): the one place the
// wall's playback intent lives. The master fraction every
// showing tile should sit at (or advance from, while
// playing), the wall-level play intent (Play all), the
// tiles individually set playing (a hover, the zoom
// return) or individually paused by the teacher, and the
// speed. (The grouping/filter selection is desired state
// too and stays where it has lived since v29: the
// persisted shared VIEW below.) Before v69 intent was
// scattered across per-element flags (_wantPlay,
// _autoplay) that the v64–v68 stall watchdog's case
// branches each read differently, and tiles stranded in
// states no branch covered; now the helpers below express
// intent here, and the periodic reconciler
// (reconcileWall) is the only mechanism that corrects
// tiles toward it. The state is persisted, so the zoom
// round trip and a page reload restore the wall where
// the teacher left it — the fraction always; the playing
// intent too (the tiles are muted, which both Chrome
// and Firefox allow to autoplay; a browser that refuses
// leaves the tiles paused at the right fraction, and
// the first click plays them).
const WALLSTATEKEY="ta-wallstate-v1";
const WALLSTATE={frac:0, playing:false, speed:1,
                 playIds:new Set(), pausedIds:new Set()};
function saveWallState(){
  try{ localStorage.setItem(WALLSTATEKEY, JSON.stringify({
    frac:WALLSTATE.frac, playing:WALLSTATE.playing,
    speed:WALLSTATE.speed,
    playIds:[...WALLSTATE.playIds],
    pausedIds:[...WALLSTATE.pausedIds]})); }catch(e){}
}
try{ const ws=JSON.parse(localStorage.getItem(WALLSTATEKEY)||"null");
  if(ws){
    WALLSTATE.frac=Math.min(1,Math.max(0,+ws.frac||0));
    WALLSTATE.playing=!!ws.playing;
    if(+ws.speed>0) WALLSTATE.speed=+ws.speed;
    if(Array.isArray(ws.playIds))
      WALLSTATE.playIds=new Set(ws.playIds.map(String));
    if(Array.isArray(ws.pausedIds))
      WALLSTATE.pausedIds=new Set(ws.pausedIds.map(String));
  } }catch(e){}
let _wsSavedAt=0;
function tileIdOf(v){
  const t=v && v.closest ? v.closest(".tile") : null;
  return t? t.dataset.id : null;
}
function desiredPlaying(v){
  // A tile should be playing iff it has not ended, the
  // teacher has not individually paused it, and the wall
  // wants it playing — wall-level, or the tile was
  // individually set playing. The zoom video is a single
  // persistent element, never rebuilt, so its intent
  // register lives on the element itself (_wantPlay,
  // written by its play/pause paths and playAfterSeek).
  if(v.ended) return false;
  const id=tileIdOf(v);
  if(id===null) return !!v._wantPlay;
  if(WALLSTATE.pausedIds.has(id)) return false;
  return WALLSTATE.playing || WALLSTATE.playIds.has(id);
}
function intentOn(v){
  // The desire check the deferred-play path consults when
  // it fires: a play a later pause has replaced does
  // not run.
  return v===$("zv")? !!v._wantPlay : desiredPlaying(v);
}
function projectIntent(v){
  // Write the desired state onto the element's intent
  // register, so anything that reads _wantPlay (the error
  // recovery, the harness timelines) reads the wall's one
  // desire, never a second opinion.
  const id=tileIdOf(v); if(id===null) return;
  const d=desiredPlaying(v);
  v._wantPlay=d; v._projPlay=d;
}
function syncIntent(v){
  // Fold an out-of-band write to a tile's intent register
  // (a path that still writes _wantPlay directly) into
  // WALLSTATE, then project. The wall's own writers go
  // through the state helpers, so adoption only ever
  // fires for a write that bypassed them — either way
  // there is exactly one desired state afterwards.
  const id=tileIdOf(v); if(id===null) return;
  if(v._projPlay!==undefined && !!v._wantPlay!==v._projPlay){
    if(v._wantPlay){ WALLSTATE.playIds.add(id);
                     WALLSTATE.pausedIds.delete(id); }
    else { WALLSTATE.pausedIds.add(id);
           WALLSTATE.playIds.delete(id); }
    saveWallState();
  }
  projectIntent(v);
}
// ---- Shared submission view (v29): select / sort / filter /
// group by course, student, date, homework, examined and graded.
// The same stored view drives the dashboard's submissions table;
// "graded" means a grade is present (the signed grade, or a
// teacher final grade).
const VIEWKEY="ta-view-v1";
const VIEWDEF={course:"",hw:"",student:"",from:"",to:"",exam:"all",graded:"all",sort:"examined",dir:1,group:"none"};
let VIEW={...VIEWDEF};
try{ const v=JSON.parse(localStorage.getItem(VIEWKEY)||"null"); if(v) VIEW={...VIEWDEF,...v}; }catch(e){}
let VIEWLIST=[];
// ---- Table → wall selection hand-off (v33): when the
// dashboard's "View selected on wall" activated a ticked set,
// the wall shows exactly those units; the shared view's filters
// are overridden (its sort still orders the selection) until
// Clear selection is used.
const SELKEY="ta-wall-selection-v1";
let SELMODE=false, SELSET=new Set();
try{ const v=JSON.parse(localStorage.getItem(SELKEY)||"null");
  if(v&&v.active&&Array.isArray(v.keys)&&v.keys.length){ SELMODE=true; SELSET=new Set(v.keys); } }catch(e){}
function saveSelW(){ try{ localStorage.setItem(SELKEY,JSON.stringify({keys:[...SELSET],active:SELMODE})); }catch(e){} }
function saveView(){ try{ localStorage.setItem(VIEWKEY,JSON.stringify(VIEW)); }catch(e){} }
function isGradedW(s){ return s.score!=null || s.final_score!=null; }
function effGradeW(s){ return s.final_score ?? s.score; }
function cmpRank(a,b){ return a<b?-1:a>b?1:0; }
function dayLabelW(ts){ if(!ts) return "No date"; const d=new Date(ts);
  return isNaN(d)? "No date" : d.toLocaleDateString(undefined,{weekday:"short",year:"numeric",month:"short",day:"numeric"}); }
function groupLabelW(s){
  switch(VIEW.group){
    case "course": return s.course_name || (s.source==="demo"? "Test examples":"No course");
    case "hw": return s.assignment_name || (s.source==="demo"? "Test examples":"No homework");
    case "date": return dayLabelW(s.submitted_at);
    case "examined": return s.examined? "Examined":"Not examined";
    case "graded": return isGradedW(s)? "Graded":"Not graded";
  } return "";
}
function groupRankW(s){
  switch(VIEW.group){
    case "examined": return s.examined?1:0;
    case "graded": return isGradedW(s)?1:0;
    case "date": { const t=Date.parse(s.submitted_at||"");
      return isNaN(t)? Number.POSITIVE_INFINITY : -Math.floor(t/86400000); }
    case "course": return (s.course_name || (s.source==="demo"? "￾":"￿")).toLowerCase();
    case "hw": return (s.assignment_name || (s.source==="demo"? "￾":"￿")).toLowerCase();
  } return 0;
}
function sortValW(s){
  switch(VIEW.sort){
    case "student": return (s.name||"").toLowerCase();
    case "course": return (s.course_name||"").toLowerCase();
    case "hw": return (s.assignment_name||"").toLowerCase();
    case "examined": return s.examined?1:0;
    case "date": { const t=Date.parse(s.submitted_at||""); return isNaN(t)? null:t; }
    case "grade": return effGradeW(s);
  } return 0;
}
function cmpSortW(a,b){
  const va=sortValW(a), vb=sortValW(b);
  if(va==null && vb==null) return 0;
  if(va==null) return 1; if(vb==null) return -1;
  return cmpRank(va,vb)*VIEW.dir;
}
function matchesW(s){
  if(VIEW.course && (s.course_name||"")!==VIEW.course) return false;
  if(VIEW.hw && (s.assignment_name||"")!==VIEW.hw) return false;
  if(VIEW.student){ const q=VIEW.student.toLowerCase();
    if(!(s.name||"").toLowerCase().includes(q)
       && !String(s.user_id??s.id).toLowerCase().includes(q)) return false; }
  if(VIEW.from || VIEW.to){ const t=Date.parse(s.submitted_at||"");
    if(isNaN(t)) return false;
    if(VIEW.from && t<new Date(VIEW.from+"T00:00:00").getTime()) return false;
    if(VIEW.to && t>new Date(VIEW.to+"T23:59:59.999").getTime()) return false; }
  if(VIEW.exam==="examined" && !s.examined) return false;
  if(VIEW.exam==="unexamined" && s.examined) return false;
  if(VIEW.graded==="graded" && !isGradedW(s)) return false;
  if(VIEW.graded==="ungraded" && isGradedW(s)) return false;
  return true;
}
function arrangeW(list){
  const out=list.filter(matchesW);
  out.sort((a,b)=>{
    if(VIEW.group!=="none"){ const c=cmpRank(groupRankW(a),groupRankW(b)); if(c) return c; }
    const c=cmpSortW(a,b); if(c) return c;
    return cmpRank((a.name||"").toLowerCase(), (b.name||"").toLowerCase());
  });
  return out;
}
function setOptsW(id, vals, allLabel, cur){
  const el=$(id); if(!el) return cur;
  const all=(cur && !vals.includes(cur))? [...vals,cur] : vals;
  el.innerHTML='<option value="">'+allLabel+"</option>"+
    all.map(x=>'<option value="'+esc(x)+'"'+(x===cur?" selected":"")+">"+esc(x)+"</option>").join("");
  return cur;
}
function syncViewOptionsW(){
  const courses=[...new Set(STUDENTS.map(s=>s.course_name).filter(Boolean))].sort();
  VIEW.course=setOptsW("fcourse",courses,"All courses",VIEW.course);
  const hws=[...new Set(STUDENTS.filter(s=>!VIEW.course || s.course_name===VIEW.course)
    .map(s=>s.assignment_name).filter(Boolean))].sort();
  VIEW.hw=setOptsW("fhw",hws,"All homework",VIEW.hw);
}
function paintViewControlsW(){
  const set=(id,v)=>{ const el=$(id); if(el && document.activeElement!==el) el.value=v; };
  set("fcourse",VIEW.course); set("fhw",VIEW.hw); set("fstudent",VIEW.student);
  set("ffrom",VIEW.from); set("fto",VIEW.to); set("fexam",VIEW.exam);
  set("fgraded",VIEW.graded); set("fsort",VIEW.sort); set("fgroup",VIEW.group);
  const d=$("fdir"); if(d) d.textContent=VIEW.dir===1? "Ascending ↑":"Descending ↓";
}
function bindViewW(){
  $("fcourse").onchange=e=>{ VIEW.course=e.target.value; saveView(); page=0; render(); };
  $("fhw").onchange=e=>{ VIEW.hw=e.target.value; saveView(); page=0; render(); };
  $("fstudent").oninput=e=>{ VIEW.student=e.target.value; saveView(); page=0; render(); };
  $("ffrom").onchange=e=>{ VIEW.from=e.target.value; saveView(); page=0; render(); };
  $("fto").onchange=e=>{ VIEW.to=e.target.value; saveView(); page=0; render(); };
  $("fexam").onchange=e=>{ VIEW.exam=e.target.value; saveView(); page=0; render(); };
  $("fgraded").onchange=e=>{ VIEW.graded=e.target.value; saveView(); page=0; render(); };
  $("fsort").onchange=e=>{ VIEW.sort=e.target.value;
    VIEW.dir=(VIEW.sort==="date"||VIEW.sort==="grade")? -1:1; saveView(); page=0; render(); };
  $("fdir").onclick=()=>{ VIEW.dir=-VIEW.dir; saveView(); render(); };
  $("fgroup").onchange=e=>{ VIEW.group=e.target.value; saveView(); page=0; render(); };
  $("freset").onclick=()=>{ VIEW={...VIEWDEF}; saveView(); page=0; render(); };
}
function esc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
// ---- Critique grade redaction (v47): the critique is
// free text that can itself state the grades. Only the
// numerical grades are wrapped in priv spans — the
// fraction forms (4/5, 9/10, 4 out of 5) wherever they
// appear, and a number following completeness,
// accuracy, score, grade, mark, earned or awarded
// within a short gap, with an optional fraction, out-of
// or % suffix. The rest of the text, content numbers
// included, stays readable while privacy is on. A grade
// written as words is not caught.
const GRADE_RE=/\d+(?:\.\d+)?\s*(?:\/\s*(?:5|10)\b|out of\s+(?:5|10)\b)|((?:completeness|accuracy|score|grade|marks?|earned|awarded)\b[^0-9]{0,20}?)(\d+(?:\.\d+)?)(\s*(?:\/\s*(?:5|10)\b|out of\s+(?:5|10)\b|%))?/gi;
function critiqueHtml(text){
  return esc(text).replace(GRADE_RE,(m,pre,num,suf)=>{
    if(num===undefined) return '<span class="priv">'+m+"</span>";
    return pre+'<span class="priv">'+num+(suf||"")+"</span>"; });
}
// ---- Transcript name redaction (v76): a transcript is
// free text that can itself state a student's name or
// ID. The two transcript blocks (#hptrans on the hover
// panel, #ztrans in the zoom view) no longer carry the
// priv class — the v66 whole-bar treatment of these two
// blocks no longer applies — and each chunk is rendered
// through transcriptHtml, which wraps only specific
// names in priv spans, so the rest of the transcript
// stays readable while privacy is on. One regular
// expression is built from the wall roster (STUDENTS,
// the data the wall page already holds), cached and
// rebuilt when the roster changes, as the dashboard's
// activityRegex is: for each student the full name, its
// "Last, First" form, each individual name part (first
// name and last name separately, length over 1), and
// the student ID (the user_id and the unit id, as
// present in the wall payload) — longest first, each
// alternative regex-escaped. Matching is
// case-insensitive (a name at a sentence start against
// the roster's capitalisation, and ASR lower-casing),
// and the transcript's original casing is preserved
// inside the span. A match flanked by more letters (a
// name) or more digits (an ID) is not a match, the
// same flank guard as activityMsgNode, so longer words
// and longer numbers are untouched. The helper is
// called at render time, after the roster has loaded,
// so a roster that arrives after the page does is
// covered on the next render. Every piece of the
// transcript text is escaped as it is copied out, so
// no transcript text reaches the page as markup. A
// name the roster does not hold is not caught.
let TRANSRE=null, TRANSREKEY="";
function transcriptRegex(){
  const vals=new Set();
  STUDENTS.forEach(s=>{ const nm=(s.name||"").trim();
    if(nm){ vals.add(nm);
      const parts=nm.split(/\s+/);
      if(parts.length>1) vals.add(parts[parts.length-1]+", "+parts.slice(0,-1).join(" "));
      parts.forEach(p=>{ if(p.length>1) vals.add(p); }); }
    if(s.user_id!=null && String(s.user_id)) vals.add(String(s.user_id));
    if(s.id!=null && String(s.id)) vals.add(String(s.id)); });
  const arr=[...vals].filter(v=>v.length>1)
    .sort((a,b)=>b.length-a.length);
  const key=arr.join("\n");
  if(key!==TRANSREKEY){ TRANSREKEY=key;
    TRANSRE=arr.length? new RegExp(arr.map(v=>
      v.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|"),"gi") : null; }
  return TRANSRE;
}
function transcriptHtml(text){
  const src=String(text??"");
  const re=transcriptRegex();
  if(!re) return esc(src);
  let out="", last=0, m; re.lastIndex=0;
  while((m=re.exec(src))){
    const before=src[m.index-1]||"", after=src[m.index+m[0].length]||"";
    const bad=/^\d+$/.test(m[0])
      ? (/\d/.test(before)||/\d/.test(after))
      : (/[A-Za-z]/.test(before)||/[A-Za-z]/.test(after));
    if(bad) continue;
    out+=esc(src.slice(last,m.index))
      +'<span class="priv">'+esc(m[0])+"</span>";
    last=m.index+m[0].length;
    if(m[0].length===0) re.lastIndex++;
  }
  out+=esc(src.slice(last));
  return out;
}
function fmt(s){if(s==null||isNaN(s))return "--:--";s=Math.round(s);return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");}
let CAP=6;
function capacity(){
  const wpx=parseInt($("tilesize").value||"340"), gap=12;
  const main=document.querySelector("main");
  const availW=(main? main.clientWidth:1200)-32-(window.innerWidth>900? 352:0);
  const cols=Math.max(1,Math.floor((availW+gap)/(wpx+gap)));
  const tileH=wpx*9/16+66;
  const rows=Math.max(1,Math.floor((window.innerHeight-215+gap)/(tileH+gap)));
  return cols*rows;
}
function pageSize(){return CAP;}
function pages(){return Math.max(1,Math.ceil(VIEWLIST.length/pageSize()));}
function showing(){return VIEWLIST.slice(page*pageSize(), page*pageSize()+pageSize());}
function vids(){return [...document.querySelectorAll("#grid video")];}
function frac(v){return v.duration? v.currentTime/v.duration : 0;}
// Every tile and zoom video element ever created (v64).
// Rebuilding the grid discards its elements from the
// document, and a discarded element that was playing keeps
// playing — audibly — while no document query can reach it
// (the stuck-audio defect: a Group by change, a sort, a
// filter or a page turn rebuilt the grid under a playing
// tile, and the orphan sounded on under the next hovered
// tile). The registry is the backstop: claimAudio() and
// the stall watchdog also sweep registered elements that
// are no longer in the document, muting and pausing them;
// an element found paused and detached is pruned.
const WALLVIDS=new Set();
// The video element that currently owns the audio (v68):
// claimAudio() is the wall's one audio choke point — every
// unmute is preceded by a claim — so it records the owner
// here, and refDuration() rates the tiles against the
// owner's duration, so the audible tile plays at exactly
// the wall speed. Null when no element owns the audio (or
// the owner is the zoom video, which is not a tile).
let AUDIOOWNER=null;
function registerVid(v){ if(v) WALLVIDS.add(v); return v; }
function sweepDetachedVids(except){
  WALLVIDS.forEach(v=>{
    if(v!==except && !v.isConnected){
      v.muted=true;
      if(!v.paused) v.pause();
      if(v.paused) WALLVIDS.delete(v);
    } });
}
function teardownGridVids(){
  // Stop every video the grid is about to discard (v64):
  // pause, mute and unload each one, mirroring the zoom
  // view's teardown in closeZoom. Called at the start of
  // render() and renderAttemptTiles(), before the grid's
  // innerHTML is replaced.
  if(AUDIOOWNER && vids().indexOf(AUDIOOWNER)>=0) AUDIOOWNER=null;
  vids().forEach(v=>{ v.pause(); v.muted=true; v._wantPlay=false;
    v.removeAttribute("src"); v.load(); });
}
function claimAudio(v){ AUDIOOWNER=v; document.querySelectorAll("video").forEach(o=>{ if(o!==v) o.muted=true; }); sweepDetachedVids(v); setSpeed(); }
async function markExamined(id, via){
  // Hovering a tile (its audio plays) or opening the zoom view
  // marks the student examined. The badge flips in place; the
  // unviewed-first order applies on the next load, so tiles never
  // jump around under the mouse.
  const s=STUDENTS.find(x=>x.id===id); if(!s||s.examined) return;
  s.examined=true;
  document.querySelectorAll('[data-exam="'+id+'"]').forEach(el=>{
    el.innerHTML='<span class="badge ok">examined ✓</span>'; });
  try{ await fetch("/api/examined",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({id:id,examined:true,via:via})}); }catch(e){}
}
function bindTiles(){
  // Tile bindings shared by the student wall and the attempts
  // wall (v32). Hovering a tile selects it for the side panel
  // (a tap selects it too, on the way to opening the zoom view);
  // the panel itself never touches playback or audio.
  document.querySelectorAll(".tile").forEach(t=>{
    t.addEventListener("mouseenter",()=>selectTile(t.dataset.id)); });
  document.querySelectorAll(".tile").forEach(t=>t.onclick=e=>{
    if(e.target.dataset.dl) return; openZoom(t.dataset.id);});
  document.querySelectorAll(".tile video").forEach(v=>{
    registerVid(v);
    // Seek timing for the reconciler's stuck-seek rule
    // (v60): when the current seek began, cleared when
    // one completes; a completed seek also restores the
    // tile's retry budget.
    v.addEventListener("seeking",()=>{ v._seekSince=performance.now(); });
    // v66/v69: an ended tile is out of the desired state
    // (the reconciler must not revive it) — its register
    // is projected from WALLSTATE, not written here. A
    // tile whose duration arrives re-takes its
    // fraction-true rate — the reference duration is the
    // longest showing tile, which is only known once
    // metadata lands.
    v.addEventListener("ended",()=>{ projectIntent(v); });
    // Error bookkeeping (v67, v69): the fraction is
    // captured as the error fires, before any reload can
    // reset the position; the correction itself is the
    // reconciler's error rule (recoverErroredTile),
    // applied on its tick — the event records, it does
    // not act, so no code path fights the reconciler.
    // Before v67 no 'error' handler existed and an
    // errored tile stayed black for the session. A frame
    // arriving restores the retry budget, the error
    // having proved transient.
    v.addEventListener("error",()=>{ if(v._errFrac===undefined) v._errFrac=effFrac(v); });
    v.addEventListener("loadeddata",()=>{ v._errRetries=0; v._errFrac=undefined; });
    // A duration arrival can change the reference (the
    // longest showing tile), so every tile's rate is
    // recomputed, not just this tile's: a tile whose
    // metadata landed while a longer tile was still
    // loading would otherwise keep the rate computed
    // against the shorter reference for the session.
    v.addEventListener("loadedmetadata",()=>{ setSpeed(); });
    v.addEventListener("durationchange",()=>{ setSpeed(); });
    v.addEventListener("seeked",()=>{ v._seekSince=0; v._stallRetries=0;
      // A landed scrub target is discharged (v65): the tile
      // is at the position the wall asked for, so the badge
      // and the reconciler go back to the real position.
      if(v._targetFrac!==undefined && v.duration
          && Math.abs(v.currentTime/v.duration-v._targetFrac)<=0.06){
        delete v._targetFrac; v._stallWindow=undefined; } });
    v.addEventListener("mouseenter",()=>{ if(SCRUB) return;
      claimAudio(v); v.muted=false;
      markExamined(v.closest(".tile").dataset.id,"hover");
      // A tile already slated to play (a deferred play from
      // the Back restore) is not claimed as a hover play, so
      // the pointer leaving it again does not stop it.
      if(v.paused && !desiredPlaying(v)){ v.dataset.hoverplay="1"; playTile(v); } });
    v.addEventListener("mouseleave",()=>{ if(SCRUB && SCRUB.v===v) return;
      v.muted=true;
      // Hover leave releases the audio (v68): with no
      // audible tile, the rate reference returns to the
      // longest showing tile, so the tiles re-rate here.
      if(AUDIOOWNER===v){ AUDIOOWNER=null; setSpeed(); }
      // v69: a hover play ends as an individual pause in
      // WALLSTATE (the wall-level intent is untouched);
      // the pause is immediate here and the reconciler
      // holds it from then on.
      if(v.dataset.hoverplay){ const id=tileIdOf(v);
        if(id!==null){ WALLSTATE.playIds.delete(id);
          WALLSTATE.pausedIds.add(id); saveWallState(); }
        v._autoplay=false; v.pause(); projectIntent(v);
        delete v.dataset.hoverplay; } });
    v.addEventListener("mousedown",e=>{
      // Right-button drag scrubs: horizontal motion moves every
      // showing video to the same fraction of its own length
      // (one tile width of travel = the whole take), while the
      // hovered video keeps the focus and the audio. The left
      // button is untouched: a click still opens the zoom view.
      if(e.button!==2) return;
      e.preventDefault();
      claimAudio(v); v.muted=false;
      SCRUB={v:v, x0:e.clientX, f0:frac(v),
             w:Math.max(50, v.getBoundingClientRect().width)};
      document.body.style.cursor="ew-resize";
    });
  });
  document.querySelectorAll("[data-dl]").forEach(b=>b.onclick=async e=>{
    e.stopPropagation(); b.disabled=true; b.textContent="Downloading…";
    try{ const r=await fetch("/api/videos/download",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({id:b.dataset.dl})}); const j=await r.json();
      if(!r.ok) throw new Error(j.error);
      if(ATT.on && ATT.key) await loadAttempts(ATT.key); else await load(); }
    catch(err){ const msg=String(err.message||err);
      // The error appears beside this button, where the teacher
      // is looking (and in the header line as well).
      $("werr").textContent=msg;
      let sib=b.nextElementSibling;
      if(!sib||!sib.classList.contains("err")){ sib=document.createElement("p"); sib.className="err"; b.after(sib); }
      sib.textContent=msg; if(sib.scrollIntoView) sib.scrollIntoView({block:"nearest"});
      b.disabled=false; b.textContent="Download at medium resolution (480p)"; }});
}
let HOVER={id:null, cache:{}};
let ATT={on:false, key:null, rows:[]};
// ATTKEEP (v33): a focus deep link may open the attempts view
// for a unit the shared view has not narrowed to; while it is
// set, render() does not clear the attempts view for that.
let ATTKEEP=false;
function currentTiles(){ return ATT.on? ATT.rows : showing(); }
function findTile(id){
  return STUDENTS.find(x=>x.id===id) || ATT.rows.find(x=>x.id===id) || null;
}
function selectTile(id){
  const s=findTile(id); if(!s) return;
  HOVER.id=id;
  if(!HOVER.cache[id]) HOVER.cache[id]=s;
  renderHoverPanel();
  document.querySelectorAll(".tile").forEach(t=>
    t.classList.toggle("sel", t.dataset.id===id));
}
function renderHoverPanel(){
  // The wall's side panel (v32): the selected tile's text
  // information in the zoom view's form — student card, time
  // marks, critique, transcript — while the collage stays up.
  // Text only: selecting never changes which tile plays or is
  // audible. The zoom view's per-student data (the wall payload,
  // plus the marks store) is the source, cached per student.
  const s=HOVER.id? findTile(HOVER.id):null;
  if(!s){
    $("hpcard").innerHTML='<p class="mut" style="margin:2px 0">No takes in the current view.</p>';
    $("hpmarks").innerHTML=""; $("hpcritique").textContent="—";
    $("hptrans").innerHTML=""; $("hpkf").innerHTML=""; return;
  }
  if(!HOVER.cache[s.id]) HOVER.cache[s.id]=s;
  const d=HOVER.cache[s.id];
  $("hpcard").innerHTML=
    '<p style="margin:2px 0"><strong class="priv">'+esc(d.name)+'</strong></p>'+
    (d.context? '<p class="mut" style="margin:2px 0">'+esc(d.context)+'</p>':"")+
    (d.pkg? '<p class="mut" style="margin:2px 0">package '+esc(d.pkg)+'</p>':"")+
    (d.pkg_mismatch? '<p style="margin:2px 0"><span class="badge bad">package mismatch</span> <span class="mut">submitted under '+esc(d.pkg||"")+" · this assignment expects "+esc(d.expected_pkg||"")+'</span></p>':"")+
    (d.submitted_at? '<p class="mut" style="margin:2px 0">submitted '+esc(dayLabelW(d.submitted_at))+'</p>':"")+
    (d.attempt!=null && !d.attempt_label? '<p class="mut" style="margin:2px 0">attempt '+esc(d.attempt)+'</p>':"")+
    (d.attempt_label? '<p class="mut" style="margin:2px 0">'+esc(d.attempt_label)+'</p>':"")+
    '<p style="margin:4px 0"><span class="badge '+(d.source==="demo"?"demo":"")+'">'+esc(d.source==="demo"?"DEMO":d.source)+'</span>'+
    '<span class="badge '+(d.integrity==="clean"?"ok":d.integrity==="not checked"?"":"bad")+'">'+esc(d.integrity)+'</span>'+
    (d.examined? '<span class="badge ok">examined ✓</span>':"")+"</p>"+
    "<p style='margin:4px 0'><strong>Grade:</strong> <span class='priv'>"+(d.score==null?"—":esc(d.score)+" / 10")+
    (d.completeness!=null? ' <span class="mut">(completeness '+esc(d.completeness)+", accuracy "+esc(d.accuracy)+")</span>":"")+
    (d.final_score!=null? ' · <strong>final '+esc(d.final_score)+" / 10</strong>":"")+"</span></p>"+
    (d.youtube? '<p style="margin:2px 0"><a href="'+esc(d.youtube)+'" target="_blank" rel="noopener" style="color:#9fc3e8">Open on YouTube ↗</a></p>':"");
  const marks=(MARKS[d.id]&&MARKS[d.id].marks)||[];
  $("hpmarks").innerHTML= marks.length
    ? marks.map(m=>'<div class="chunk"><span class="t">'+fmt(m.t)+'</span>'+esc(m.note||"")+"</div>").join("")
    : '<p class="mut" style="margin:0">No time marks.</p>';
  $("hpcritique").innerHTML=critiqueHtml(d.critique||"—");
  HOVER.lastAct=-1;
  $("hptrans").innerHTML=(d.transcript&&d.transcript.length)
    ? d.transcript.map((c,i)=>'<div class="chunk" data-i="'+i+'"><span class="t">'+fmt(c.t)+'</span>'+transcriptHtml(c.text)+"</div>").join("")
    : '<p class="mut" style="margin:0">No transcript.</p>';
  kfFill($("hpkf"), d, ()=>tileVideo(d.id));
}
function syncHoverTranscript(){
  // The wall panel's transcript follows the selected tile
  // while it plays (v44), as the zoom view's transcript
  // follows its video: the chunk being spoken is marked
  // and kept visible inside the transcript section.
  const id=HOVER.id; if(!id) return;
  const v=tileVideo(id); if(!v || v.paused) return;
  const s=findTile(id);
  if(!s || !s.transcript || !s.transcript.length) return;
  const t=v.currentTime; let act=-1;
  s.transcript.forEach((c,i)=>{ if(c.t<=t) act=i; });
  if(act<0 || act===HOVER.lastAct) return;
  const body=document.querySelector(
    '[data-hpanel="transcript"] .panel-body');
  // A collapsed section's body is display:none: nothing can
  // be scrolled into view, and recording the chunk as seen
  // would leave it off-screen when the section is expanded
  // again — wait for a later frame instead.
  if(body && body.clientHeight===0) return;
  HOVER.lastAct=act;
  const chunks=document.querySelectorAll("#hptrans .chunk");
  chunks.forEach((el,i)=>el.classList.toggle("active", i===act));
  const el=chunks[act]; if(!el || !body) return;
  const br=body.getBoundingClientRect(),
        er=el.getBoundingClientRect();
  if(er.top<br.top || er.bottom>br.bottom)
    body.scrollTop=Math.max(0,
      body.scrollTop+(er.top-br.top)-body.clientHeight/2);
}
// ---- Keyframes (v78; queue and wall changes v79): the
// stills of the moments a board held the most writing,
// detected on demand from the downloaded video
// (keyframes.py, cached server-side; one shared queue —
// single-view jobs ahead of bulk jobs). One renderer
// serves both columns — the wall hover panel's Keyframes
// section and the zoom view's Keyframes panel — but only
// the zoom view offers the Detect button; the hover
// panel shows the stills or a plain note:
// KF maps a video_url to its last known state, KFRENDER
// lists the columns currently on display so a poll result
// repaints whichever is showing, and the rAF loop's
// kfSync() highlights the still nearest the playing
// video's current time, as the transcript sync does.
const KF={};
let KFRENDER=[];
let KFZOOM={t:0, video:null};
function kfRegister(el, s, getVideo){
  KFRENDER=KFRENDER.filter(r=>r.el!==el && r.el.isConnected);
  KFRENDER.push({el, s, getVideo});
}
function kfRefill(){ KFRENDER.slice().forEach(r=>kfFill(r.el, r.s, r.getVideo)); }
function kfPoll(url){
  const st=KF[url]; if(!st || st._poll) return; st._poll=true;
  setTimeout(()=>{ st._poll=false; kfLoad(url); }, 1500);
}
function kfLoad(url){
  fetch("/api/keyframes?video="+encodeURIComponent(url))
    .then(r=>r.json())
    .then(j=>{ KF[url]=j; kfRefill();
      if(j.state==="running"||j.state==="queued") kfPoll(url); })
    .catch(()=>{});
}
async function kfDetect(url, el, s, getVideo){
  try{
    const r=await fetch("/api/keyframes/detect",{method:"POST",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({video:url})});
    const j=await r.json(); if(!r.ok) throw new Error(j.error);
    KF[url]=j;
  }catch(err){
    KF[url]={state:"error", error:String(err.message||err), peaks:[]};
  }
  kfFill(el, s, getVideo);
  if(KF[url].state==="running"||KF[url].state==="queued") kfPoll(url);
}
function kfShowZoom(still, t, video){
  KFZOOM={t, video};
  $("kfzoomimg").src=still;
  $("kfzoomcap").textContent="Board at "+fmt(t);
  $("kfzoom").classList.add("open");
}
function kfFill(el, s, getVideo){
  if(!el) return;
  kfRegister(el, s, getVideo);
  if(!s.video_url){
    el.innerHTML='<p class="mut" style="margin:0">No downloaded video.</p>';
    delete el.dataset.kfurl; return;
  }
  const url=s.video_url;
  const st=KF[url];
  if(!st){
    el.innerHTML='<p class="mut" style="margin:0">Loading…</p>';
    kfLoad(url); return;
  }
  if(st.state==="ready"){
    el.dataset.kfurl=url;
    if(!st.peaks.length){
      el.innerHTML='<p class="mut" style="margin:0">No keyframes found in this take.</p>';
      return;
    }
    el.innerHTML='<div class="kflist">'+st.peaks.map((p,i)=>
      '<div class="kfstill" data-kfi="'+i+'"><img loading="lazy" src="'+esc(p.still)+'" alt="board at '+fmt(p.t)+'">'
      +'<span class="kft">'+fmt(p.t)+'</span>'
      +'<button class="kfexp" title="view this still large">⤢</button></div>').join("")+"</div>";
    el.querySelectorAll(".kfstill").forEach(d=>{
      const p=st.peaks[+d.dataset.kfi];
      d.addEventListener("click",()=>{ const v=getVideo(); if(v) v.currentTime=p.t; });
      d.querySelector(".kfexp").addEventListener("click",e=>{
        e.stopPropagation(); kfShowZoom(p.still, p.t, getVideo()); });
    });
  } else if(st.state==="running"){
    el.innerHTML='<p class="mut" style="margin:0">Detecting keyframes… ('+esc(st.stage||"scan")+")</p>";
  } else if(st.state==="queued"){
    el.innerHTML='<p class="mut" style="margin:0">Queued for keyframe detection'
      +(st.ahead? " — "+st.ahead+" job"+(st.ahead===1?"":"s")+" ahead of it":"")+".</p>";
  } else if(st.state==="novideo"){
    el.innerHTML='<p class="mut" style="margin:0">No downloaded video.</p>';
  } else if(el.id==="hpkf"){
    // v79: the wall hover panel never offers detection —
    // the wall is for viewing; detection starts from the
    // single view or the main page's bulk action.
    el.innerHTML='<p class="mut" style="margin:0">No keyframes detected yet.</p>';
  } else {
    el.innerHTML=(st.state==="error"
        ? '<p class="err" style="margin:0 0 6px">'+esc(st.error||"detection failed")+"</p>" : "")
      +'<p style="margin:0"><button class="kfdetect">Detect keyframes</button></p>'
      +'<p class="mut" style="margin:6px 0 0">Finds the moments the board held the most writing, from the downloaded video. Runs once per video.</p>';
    const b=el.querySelector(".kfdetect");
    if(b) b.addEventListener("click",()=>kfDetect(url, el, s, getVideo));
  }
  if(el.id==="zkf") requestAnimationFrame(layoutPanels);
}
function kfSyncInto(el, video){
  if(!el || !video || !el.dataset.kfurl) return;
  const st=KF[el.dataset.kfurl];
  if(!st || st.state!=="ready" || !st.peaks.length) return;
  const t=video.currentTime; let act=-1;
  st.peaks.forEach((p,i)=>{ if(p.t<=t) act=i; });
  const items=el.querySelectorAll(".kfstill");
  items.forEach((d,i)=>d.classList.toggle("active", i===act));
  if(act<0) return;
  const body=el.closest(".panel-body");
  const d=items[act];
  if(!d || !body || body.clientHeight===0) return;
  const br=body.getBoundingClientRect(), er=d.getBoundingClientRect();
  if(er.top<br.top || er.bottom>br.bottom)
    body.scrollTop=Math.max(0, body.scrollTop+(er.top-br.top)-body.clientHeight/2);
}
function kfSync(){
  if(zoomId) kfSyncInto($("zkf"), $("zv"));
  else if(HOVER.id) kfSyncInto($("hpkf"), tileVideo(HOVER.id));
}
$("kfzoomclose").addEventListener("click",()=>$("kfzoom").classList.remove("open"));
$("kfzoom").addEventListener("click",e=>{
  if(e.target===$("kfzoom")) $("kfzoom").classList.remove("open"); });
$("kfzoomgo").addEventListener("click",()=>{
  if(KFZOOM.video) KFZOOM.video.currentTime=KFZOOM.t;
  $("kfzoom").classList.remove("open"); });
function syncHoverSelection(){
  const tiles=currentTiles();
  if(!tiles.length){ HOVER.id=null; renderHoverPanel(); return; }
  if(!tiles.some(s=>s.id===HOVER.id)) selectTile(tiles[0].id);
  else selectTile(HOVER.id);
}
// Collapsible hover-panel sections (v34): the same collapse the
// zoom view's panels have, in the simpler form the fixed-height
// column needs — a collapsed section is its title bar only and
// the sections still expanded share the freed height. The
// student card is not a section and never collapses. State is
// wall-local (ta-wall-hover-v1) and restored on load.
const HPKEY="ta-wall-hover-v1";
let HPCOLLAPSED=new Set();
try{ const hv=JSON.parse(localStorage.getItem(HPKEY)||"[]");
  if(Array.isArray(hv)) HPCOLLAPSED=new Set(hv); }catch(e){}
function applyHoverCollapsed(){
  document.querySelectorAll("#hoverpanel .hpanel").forEach(p=>{
    const off=HPCOLLAPSED.has(p.dataset.hpanel);
    p.classList.toggle("collapsed", off);
    const b=p.querySelector("[data-hcollapse]");
    if(b) b.textContent= off? "▸":"▾";
  });
}
function toggleHoverSection(name){
  if(HPCOLLAPSED.has(name)) HPCOLLAPSED.delete(name);
  else HPCOLLAPSED.add(name);
  try{ localStorage.setItem(HPKEY,JSON.stringify([...HPCOLLAPSED])); }catch(e){}
  applyHoverCollapsed();
}
document.querySelectorAll("#hoverpanel .hpanel").forEach(p=>{
  const head=p.querySelector(".panel-head");
  head.addEventListener("click", e=>{
    if(e.target.closest("button")) return;
    toggleHoverSection(p.dataset.hpanel);
  });
  const btn=p.querySelector("[data-hcollapse]");
  if(btn) btn.addEventListener("click", ()=>toggleHoverSection(p.dataset.hpanel));
});
applyHoverCollapsed();
function narrowedUnit(){
  // Exactly one student and one homework in the current view
  // (test examples excluded) — the attempts toggle's condition.
  if(VIEW.group!=="none") return null;
  const rows=VIEWLIST.filter(s=>s.source!=="demo");
  if(!rows.length) return null;
  if(new Set(rows.map(s=>s.user_id??s.id)).size!==1) return null;
  if(new Set(rows.map(s=>s.assignment_name)).size!==1) return null;
  return rows[0];
}
function syncAttBtn(){
  const b=$("attbtn"); if(!b) return;
  if(ATT.on){ b.style.display=""; b.textContent="Back to all students"; return; }
  const u=narrowedUnit();
  b.style.display=u? "":"none";
  b.textContent="All attempts";
}
async function openAttempts(key){
  $("attstatus").textContent="Loading attempts…";
  try{
    let r=await fetch("/api/wall/attempts?key="+encodeURIComponent(key));
    let j=await r.json();
    let rows=j.attempts||[];
    if(rows.length<=1){
      // Previous attempts are not on disk yet: fetch them on
      // demand, beside the toggle that asked.
      $("attstatus").textContent="Fetching previous attempts from Canvas…";
      r=await fetch("/api/wall/attempts/fetch",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:key})});
      j=await r.json(); if(!r.ok) throw new Error(j.error||"fetch failed");
      rows=j.attempts||[];
    }
    ATT={on:true, key:key, rows:rows};
    HOVER.id=null;
    $("attstatus").textContent=rows.length+ " attempt(s) for this homework";
    render();
  }catch(e){ $("attstatus").textContent=String(e.message||e); }
}
async function loadAttempts(key){
  const r=await fetch("/api/wall/attempts?key="+encodeURIComponent(key));
  const j=await r.json(); ATT.rows=j.attempts||[]; render();
}
$("attbtn").onclick=()=>{
  if(ATT.on){ ATT={on:false, key:null, rows:[]}; ATTKEEP=false; HOVER.id=null;
    $("attstatus").textContent=""; render(); return; }
  const u=narrowedUnit(); if(u) openAttempts(u.id);
};
function render(){
  syncViewOptionsW(); paintViewControlsW();
  if(SELMODE){
    // A ticked selection from the table overrides the shared
    // view's filters and grouping; its sort still applies (v33).
    VIEWLIST=STUDENTS.filter(s=>SELSET.has(s.id));
    VIEWLIST.sort((a,b)=>{ const c=cmpSortW(a,b); if(c) return c;
      return cmpRank((a.name||"").toLowerCase(),(b.name||"").toLowerCase()); });
    const sb=$("selbar");
    sb.style.display="";
    sb.innerHTML="Showing your "+VIEWLIST.length+" selected student(s) ticked in the submissions table"+
      (SELSET.size>VIEWLIST.length? " — "+(SELSET.size-VIEWLIST.length)+" ticked unit(s) are not on the wall (not downloaded)":"")+
      ". The view filters above are overridden while a selection is shown."+
      '<button class="secondary" id="selclearw">Clear selection</button>';
    $("selclearw").onclick=()=>{ SELMODE=false; saveSelW(); render(); };
  } else {
    VIEWLIST=arrangeW(STUDENTS);
    $("selbar").style.display="none";
  }
  if(ATT.on && !ATTKEEP){ const u=narrowedUnit();
    if(!u || u.id!==ATT.key){ ATT={on:false, key:null, rows:[]}; }
  }
  syncAttBtn();
  if(ATT.on){ renderAttemptTiles(); return; }
  CAP=capacity();
  if(page>pages()-1) page=pages()-1;
  if(page<0) page=0;
  const sh=showing();
  teardownGridVids();
  const gcounts={};
  if(VIEW.group!=="none") VIEWLIST.forEach(s=>{ const g=groupLabelW(s); gcounts[g]=(gcounts[g]||0)+1; });
  const prevLast=(page>0 && VIEWLIST.length)? VIEWLIST[Math.min(page*pageSize()-1, VIEWLIST.length-1)] : null;
  let lastGroup=null;
  $("grid").style.gridTemplateColumns = "repeat(auto-fill,minmax("+parseInt($("tilesize").value||"340")+"px,1fr))";
  $("zoomlabel").textContent=CAP+" per screen at this size";
  $("grid").innerHTML=sh.map(s=>{
    const g= s.score==null? "—" : s.score+" / 10";
    const fin= s.final_score!=null? ' · final '+s.final_score+" / 10" : "";
    let ghead="";
    if(VIEW.group!=="none"){ const gl=groupLabelW(s);
      if(gl!==lastGroup){ const cont=lastGroup===null && prevLast && groupLabelW(prevLast)===gl;
        lastGroup=gl;
        ghead='<div class="ghead">'+esc(gl)+' <span class="mut">· '+gcounts[gl]+" shown"+(cont?" · continued":"")+"</span></div>"; } }
    return ghead+'<div class="tile" data-id="'+esc(s.id)+'">'+
    (s.video_url? '<video muted preload="metadata" playsinline disablepictureinpicture src="'+esc(s.video_proxy_url||s.video_url)+'"></video>'
      : '<div id="novideo">YouTube take not downloaded yet<br><button data-dl="'+esc(s.id)+'">Download at medium resolution (480p)</button></div>')+
    '<div class="nm"><span class="priv">'+esc(s.name)+'</span></div>'+
    (s.context? '<div class="mut">'+esc(s.context)+'</div>':"")+
    (s.pkg? '<div class="mut">package '+esc(s.pkg)+'</div>':"")+
    (s.submitted_at? '<div class="mut">submitted '+esc(dayLabelW(s.submitted_at))+'</div>':"")+
    '<span class="badge '+(s.source==="demo"?"demo":"")+'">'+esc(s.source==="demo"?"DEMO":s.source)+'</span>'+
    '<span class="badge '+(s.integrity==="clean"?"ok":s.integrity==="not checked"?"":"bad")+'">'+esc(s.integrity)+'</span>'+
    (s.pkg_mismatch? '<span class="badge bad">package mismatch</span>':"")+
    '<span class="badge priv" data-gradebadge="'+esc(s.id)+'">grade '+g+fin+'</span>'+
    '<span data-exam="'+esc(s.id)+'">'+(s.examined? '<span class="badge ok">examined ✓</span>' : '')+'</span>'+
    '<span class="badge pct" id="pct_'+esc(s.id)+'">0% · '+fmt(s.duration_s)+'</span>'+
    (s.youtube? ' <a class="mut" href="'+esc(s.youtube)+'" target="_blank" rel="noopener" onclick="event.stopPropagation()">YouTube ↗</a>':"")+
    '</div>';}).join("");
  bindTiles();
  // v69: rebuilt tiles start at the wall's persisted
  // fraction (the zoom round trip's Back path, a page
  // change, a filter change) — before v69 a rebuild
  // restarted every tile at 0 and only refit's manual
  // capture/restore held positions. The deferred-seek
  // plumbing (seekFrac) lands each tile as its metadata
  // arrives; the reconciler holds the position after.
  if(WALLSTATE.frac>0 && !ATT.on)
    vids().forEach(v=>seekFrac(v,WALLSTATE.frac));
  $("pageinfo").textContent="Screen "+(page+1)+" of "+pages();
  $("wallcount").textContent=VIEWLIST.length+" of "+STUDENTS.length+" students shown ("+VIEWLIST.filter(s=>s.source==="demo").length+" demo shown)"+(SELMODE? " · selection from the table — the view filters are overridden":"");
  $("fcount").textContent=VIEWLIST.length? "" : (STUDENTS.length? "No takes match the current view — change the selections above, or Reset view." : "");
  $("prevp").disabled=page<=0; $("nextp").disabled=page>=pages()-1;
  setSpeed(); updateMaster();
  syncHoverSelection();
  applyPrivacy();
}
function renderAttemptTiles(){
  const g=$("grid");
  teardownGridVids();
  g.style.gridTemplateColumns="repeat(auto-fill,minmax("+parseInt($("tilesize").value||"340")+"px,1fr))";
  g.innerHTML=ATT.rows.map(s=>{
    const gr= s.score==null? "—" : s.score+" / 10";
    return '<div class="tile" data-id="'+esc(s.id)+'">'+
    (s.video_url? '<video muted preload="metadata" playsinline disablepictureinpicture src="'+esc(s.video_proxy_url||s.video_url)+'"></video>'
      : '<div id="novideo">YouTube take not downloaded yet<br><button data-dl="'+esc(s.id)+'">Download at medium resolution (480p)</button></div>')+
    '<div class="nm"><span class="priv">'+esc(s.name)+'</span></div>'+
    '<div><span class="badge '+(s.is_current?"ok":"warn")+'">'+esc(s.attempt_label)+'</span>'+
    '<span class="badge '+(s.integrity==="clean"?"ok":s.integrity==="not checked"?"":"bad")+'">'+esc(s.integrity)+'</span>'+
    (s.pkg_mismatch? '<span class="badge bad">package mismatch</span>':"")+
    '<span class="badge priv">grade '+gr+'</span></div>'+
    (s.pkg? '<div class="mut">package '+esc(s.pkg)+'</div>':"")+
    (s.submitted_at? '<div class="mut">submitted '+esc(dayLabelW(s.submitted_at))+'</div>':"")+
    (s.youtube? ' <a class="mut" href="'+esc(s.youtube)+'" target="_blank" rel="noopener" onclick="event.stopPropagation()">YouTube ↗</a>':"")+
    '</div>';}).join("");
  bindTiles();
  $("pageinfo").textContent="Attempts view";
  const nm=ATT.rows.length? ATT.rows[0].name : "";
  $("wallcount").innerHTML=ATT.rows.length+' attempt(s) of <span class="priv">'+esc(nm)+"</span> for this homework";
  $("fcount").textContent="";
  syncHoverSelection();
  applyPrivacy();
}
function playAfterSeek(v){
  // Play once no seek is in flight (v52): a seek that lands
  // while a play() request is pending cancels the request
  // (the promise rejects with AbortError) and leaves the
  // video paused — and on a long take, whose seek takes
  // seconds of range fetching, the cancelled play can take
  // the frame fetch with it, leaving the tile black. The
  // v42 fix played as soon as the deferred seek was
  // assigned, which is still inside that window: the seek
  // has then only just started. Deferring to the seeked
  // event closes it.
  // v69: the desire is the caller's to have set (playTile,
  // the reconciler, the zoom paths); the zoom video keeps
  // its register on the element, a tile's is projected
  // from WALLSTATE. The deferred finish consults the
  // desire when it fires (intentOn), so a play a pause
  // has since replaced never runs.
  if(v===$("zv")) v._wantPlay=true;
  if(!v.seeking){ const p=v.play(); if(p) p.catch(()=>{}); return; }
  // The wait is time-boxed (v60): a seek whose range fetch
  // has stalled never fires seeked at all, and an unboxed
  // wait left the tile refusing to play until a reload.
  // After 1.5 s the play goes ahead anyway — the browser
  // starts playback when the frame arrives, and the
  // reconciler re-issues the seek behind it. One wait per
  // element at a time.
  if(v._playWait) return;
  v._playWait=true;
  let done=false;
  const finish=(timedOut)=>{
    if(done) return; done=true;
    v._playWait=false;
    v.removeEventListener("seeked",onSeeked);
    if(!timedOut && v.seeking){ playAfterSeek(v); return; }
    if(!intentOn(v)) return;
    const p=v.play(); if(p) p.catch(()=>{}); };
  const onSeeked=()=>finish(false);
  v.addEventListener("seeked",onSeeked);
  setTimeout(()=>finish(true),1500);
}
function seekFrac(v,f){
  // The intended fraction is recorded on the element (v65):
  // while it is unlanded the badge shows it (never a reset
  // 0%) and the reconciler owes the tile recovery toward
  // it for as long as it takes — a far seek on a long take
  // legitimately needs longer than the old 3 s patience,
  // and a tile must not be abandoned at 0 with its target
  // forgotten. A fresh target also earns a fresh patience
  // window, and voids any earlier settled-position record
  // (v69). The seeked handler in bindTiles discharges the
  // target once the tile lands on it.
  v._targetFrac=f; v._stallWindow=undefined; v._posSettled=undefined;
  // A freshly rendered tile has no metadata yet (duration 0),
  // so a seek aimed at it is remembered on the element and
  // applied when loadedmetadata fires, instead of being
  // dropped (v40: Back from the zoom view rebuilds the tiles
  // with render() and then seeks — every tile used to land
  // back at 0 because the seek ran before any duration
  // existed).
  if(v.duration){ v.currentTime=f*v.duration; return; }
  v._wantFrac=f;
  if(v._fracHook) return;
  v._fracHook=true;
  const land=()=>{
    if(v._wantFrac!==undefined && v.duration){
      const want=v._wantFrac; v._wantFrac=undefined;
      v.currentTime=want*v.duration;
      // A play requested while the seek was pending is
      // honoured once the seek has completed, not when it
      // is assigned (v52; the v42 form played at assignment
      // and the seek landing cancelled it — the followed
      // student's tile, and the wall's other playing tiles,
      // came back stopped after Back from the zoom view,
      // some of them black at a frame that then had no
      // reason to load).
      if(v._autoplay){ v._autoplay=false; playAfterSeek(v); }
    } else if(v._wantFrac===undefined && v._autoplay){
      v._autoplay=false; playAfterSeek(v); }
  };
  // durationchange as well as loadedmetadata: a file whose
  // duration only arrives with durationchange would
  // otherwise keep its deferred seek — and every play
  // deferred behind it — for ever (v52).
  v.addEventListener("loadedmetadata",land);
  v.addEventListener("durationchange",land);
}
function playTile(v){
  // Play a wall tile without racing a pending seek (see
  // seekFrac): if a deferred seek has not been assigned
  // yet, record the intent and let its landing play; if a
  // seek is in flight, wait for it to complete; otherwise
  // play at once.
  // v69: the intent is recorded in WALLSTATE — the tile is
  // individually set playing and no longer individually
  // paused — and projected onto the element's register.
  // The reconciler resumes a tile the state says should
  // play and never revives one it says should not; every
  // user pause action expresses itself in the state the
  // same way (pauseall, hover leave, frame step,
  // toggle-all).
  const id=tileIdOf(v);
  if(id!==null){ WALLSTATE.playIds.add(id);
    WALLSTATE.pausedIds.delete(id); saveWallState(); }
  projectIntent(v);
  if(v._wantFrac!==undefined){ v._autoplay=true; return; }
  playAfterSeek(v);
}
function tileVideo(id){
  // The video element of one student's tile, found by id:
  // position in vids() does NOT match position in the tile
  // list, because a tile whose take is not downloaded yet
  // has no <video> element at all (v42 review).
  const t=[...document.querySelectorAll(".tile")]
    .find(x=>x.dataset.id===id);
  return t? t.querySelector("video") : null;
}
function refreshTileGrade(id){
  // A final grade saved in the zoom view changes the tile's
  // grade badge; refresh it in place (v60), the way the
  // examined badge already flips in place, so returning
  // from the zoom view needs no wall rebuild for it.
  const s=STUDENTS.find(x=>x.id===id); if(!s) return;
  const b=document.querySelector('[data-gradebadge="'+id+'"]');
  if(!b) return;
  const g= s.score==null? "—" : s.score+" / 10";
  const fin= s.final_score!=null? ' · final '+s.final_score+" / 10" : "";
  b.textContent="grade "+g+fin;
}
function setFracAll(f){
  // v69: the master fraction is desired state — recorded
  // and persisted (the attempts view is a per-student
  // detour and does not move the wall's position) — then
  // expressed on every tile through the seek plumbing.
  if(!ATT.on){ WALLSTATE.frac=f; saveWallState(); }
  vids().forEach(v=>seekFrac(v,f));
  $("scrub").value=Math.round(f*1000); $("pctlabel").textContent=Math.round(f*100)+"%";
}
function effFrac(v){
  // The fraction a tile is accounted at (v65): its scrub
  // target while that target is still unlanded (a deferred
  // seek pending, or the position visibly short of it),
  // else its real position. A tile whose element was
  // reloaded mid-recovery reads currentTime 0 while its
  // target sits in _wantFrac/_targetFrac; reporting the
  // real 0 is what made scrubbed tiles look lost at "0%"
  // in the teacher's report.
  if(v._wantFrac!==undefined) return v._wantFrac;
  if(v._targetFrac!==undefined && v.duration
      && Math.abs(v.currentTime/v.duration-v._targetFrac)>0.06)
    return v._targetFrac;
  return frac(v);
}
function updateMaster(){
  let vs=vids(); if(!vs.length) return;
  // An ended tile sits at fraction 1; while others still
  // play it must not pin the master average (v66) — the
  // master position continues from the still-playing
  // tiles. When every tile has ended, the average of all
  // is 1 and the wall reads complete.
  const live=vs.filter(v=>!v.ended);
  if(live.length) vs=live;
  const f=vs.reduce((a,v)=>a+effFrac(v),0)/vs.length;
  // v69: the observed average is the wall's master
  // fraction — the desired state's position follows where
  // the tiles actually are while they play (the attempts
  // view is a detour and does not move it). The save is
  // throttled; the value itself is current every frame.
  if(!ATT.on){ WALLSTATE.frac=f;
    const _now=Date.now();
    if(_now-_wsSavedAt>2000){ _wsSavedAt=_now; saveWallState(); } }
  $("scrub").value=Math.round(f*1000); $("pctlabel").textContent=Math.round(f*100)+"%";
  // Badges are paired to tiles by media file name, not by
  // position (v65): position in vids() does not match the
  // tile order when a tile has no video (the warning on
  // tileVideo), so the old index pairing could write one
  // tile's position onto another tile's badge. A tile
  // playing its wall proxy (v69) pairs by the proxy's
  // file name as well.
  vs.forEach(v=>{ const s=showing().find(x=>x.video_url&&(v.src.endsWith(x.video_url.split("/").pop())||(x.video_proxy_url&&v.src.endsWith(x.video_proxy_url.split("/").pop()))));
    if(!s) return; const el=$("pct_"+s.id); if(!el) return;
    const ef=effFrac(v), dur=v.duration||s.duration_s;
    el.textContent=Math.round(ef*100)+"% · "+fmt(dur? ef*dur : v.currentTime)+" / "+fmt(dur); });
  $("syncinfo").textContent=vs.length+" videos · lengths "+vs.map(v=>fmt(v.duration||0)).join(", ");
}
// Error recovery (v67). A tile whose video element errors
// — a fatal fetch failure or a decode failure, a state
// many tiles fetching and decoding at once can produce —
// had no recovery before v67: no 'error' handler existed
// anywhere on the wall, and every branch of the stall
// watchdog below passes an errored tile by (the target
// branch needs an unlanded target, the v66 intent branch
// and the generic branch both need a duration, which an
// error early in the load destroys). Such a tile stayed
// black for the rest of the session while its neighbours
// played on — the teacher's stranded tiles. Recovery
// reloads the element at the fraction captured when the
// error fired (its scrub target while one is unlanded,
// else its position), with its play intent preserved: a tile
// that was playing, or carries the intent, is set to play
// when the reloaded seek lands. It is bounded — a
// per-element budget of ERR_RETRY_MAX retries with a
// growing delay (1.5 s doubling), restored when a frame
// arrives (the 'loadeddata' binding in bindTiles) — so a
// file that can never play is retried a handful of times
// over about ninety seconds, not for ever. Since v69 the
// reconciler's error rule routes an errored tile here —
// the only correction path — which also covers an error
// that fired before its binding was attached.
const ERR_RETRY_MAX=6;
function recoverErroredTile(v){
  if(!v || !v.isConnected || !v.src) return;
  if((v._errRetries||0)>=ERR_RETRY_MAX) return;
  if(v._errTimer) return;
  const delay=1500*Math.pow(2, v._errRetries||0);
  v._errTimer=setTimeout(()=>{
    v._errTimer=null;
    if(!v.isConnected || !v.error) return;
    v._errRetries=(v._errRetries||0)+1;
    // The fraction captured when the error fired (the
    // 'error' binding stores it in _errFrac before any
    // reload can reset the position), else the fraction
    // the tile is accounted at now.
    const f=(v._errFrac!==undefined) ? v._errFrac : effFrac(v);
    const want=!v.paused || !!v._autoplay || !!v._wantPlay;
    if(want){ v._wantPlay=true; v._autoplay=true; }
    v.load();
    if(f>0) seekFrac(v,f);
  }, delay);
}
function reconcileWall(list){
  // The wall's one supervisor (v69). Before v69 the stall
  // watchdog (reviveStalledTiles, v52–v68) had accreted a
  // branch per failure state — a target branch, an intent
  // branch with an escalation counter, an error branch,
  // a stuck-seek branch, a no-frame nudge — each reading
  // the per-element intent flags (_wantPlay, _autoplay)
  // in its own way, and tiles still stranded in states no
  // branch covered: the teacher's report that every video
  // plays at first and develops problems over a session.
  // Now there is one desired state (WALLSTATE: the master
  // fraction, the wall-level and per-tile play intent, the
  // speed — persisted, so the zoom round trip and a page
  // reload restore the wall where the teacher left it)
  // and this reconciler: on a fixed interval it compares
  // each showing tile with the desired state and applies
  // the one matching correction from the decision table
  // in reconcileTile. The seek and play helpers express
  // intent in WALLSTATE and give it a head start; this is
  // the only mechanism that corrects tiles, so no code
  // path fights it. The per-tile rules keep the measured
  // patience of the branches they replace — a far seek on
  // a long take legitimately takes longer than a short
  // one (v65), a stuck seek is re-issued rather than
  // nudged (v60), an errored element is reloaded at its
  // accounted fraction with a bounded, growing retry
  // budget (v67) — but they are one table over one state
  // now, not five branches over scattered flags.
  const now=performance.now();
  if(!list) sweepDetachedVids(null);
  (list||vids()).forEach(v=>reconcileTile(v, now));
}
function reconcileTile(v, now){
  // Adopt any out-of-band intent write, then project the
  // desired state onto the element's register, so every
  // rule below — and anything else that reads the
  // register — judges the wall's one desire.
  syncIntent(v);
  // Rule 1 — error (v67): an errored element is owed the
  // error recovery before any other rule judges it; no
  // other rule can revive it (they need a target or a
  // duration, which an early error destroys). The
  // recovery's own timer and budget govern the retries.
  if(v.error && v.src){ recoverErroredTile(v); return; }
  // Rule 2 — an unlanded seek target (v65): the tile is
  // owed recovery toward its target for as long as the
  // target is unlanded — no retry cap, and a patience
  // window that starts at 10 s (a far seek on a long take
  // legitimately takes longer than a short patience) and
  // doubles to a 30 s cap. The v64 form reloaded a stalled
  // tile at 3 s: the reload discarded the in-flight seek
  // fetch (and the metadata fetch behind the deferred
  // re-seek), reset the tile to black at 0%, and after
  // three such cycles the retry cap left it there for the
  // session — the teacher's stranded tiles (wall
  // regression v65 traces: readyState 0, retries 3, the
  // target still pending in _wantFrac, badge "0%").
  const tgt=(v._targetFrac!==undefined) ? v._targetFrac
    : (v._wantFrac!==undefined ? v._wantFrac : null);
  if(tgt!==null && v.src){
    if(v.duration && !v.seeking
        && Math.abs(v.currentTime/v.duration-tgt)<=0.06){
      delete v._targetFrac; v._stallWindow=undefined;
      v._metaSince=undefined;
      // fall through: the position is settled; the play
      // rules below still owe this tile its desired state
    } else {
      const win=v._stallWindow||10000;
      if(v.seeking && now-(v._seekSince||now)<win)
        return;  // its fetch is still young: leave it alone
      if(!v.seeking && v.readyState<2 && v.networkState===2){
        // A deferred seek's metadata fetch is in flight;
        // land() assigns the seek when it arrives. Only a
        // fetch older than the window counts as stuck.
        if(!v._metaSince){ v._metaSince=now; return; }
        if(now-v._metaSince<win) return;
      }
      if(v._stallNudge && now-v._stallNudge<win) return;
      v._stallNudge=now;
      v._metaSince=undefined;
      if(v.readyState>=2 && !v.seeking && v.duration){
        // Framed but short of the target: re-assign in
        // place — no reload, so no frame is discarded. Only
        // once per target: if the re-seek also lands short
        // (the nearest keyframe is what it is), the target
        // is discharged, the position is recorded settled,
        // and the tile keeps that position instead of
        // re-seeking for the rest of the session.
        if(v._shortSeekFor===tgt){
          delete v._targetFrac; v._shortSeekFor=undefined;
          v._posSettled=tgt;
          // fall through to the play rules
        } else {
          seekFrac(v, tgt);
          v._shortSeekFor=tgt;
          return;
        }
      } else {
        v._stallRetries=(v._stallRetries||0)+1;
        v._stallWindow=Math.min(30000, win*2);
        v._seekSince=now;
        const wasPlaying=!v.paused || !!v._autoplay;
        if(wasPlaying) v._autoplay=true;
        // The deferred seek is registered BEFORE the
        // reload, so the target survives it: land()
        // applies _wantFrac when the new metadata arrives.
        v._wantFrac=tgt;
        v.load();
        seekFrac(v, tgt);
        return;
      }
    }
  }
  // Rule 3 — a seek stuck with no frame and no target
  // (v60): the v52 form returned early for exactly this
  // state, so a seek whose range fetch stalled or was
  // aborted — seeking stays true, readyState stays 1, the
  // frame stays black — had no recovery but a page
  // reload. A seek that has run for over three seconds
  // with no frame data counts as stalled and is
  // re-issued: the reload discards the stuck fetch
  // outright (re-assigning the same currentTime starts
  // no new fetch while a seek to that position is in
  // flight — measured in the v60 browser regression),
  // and the deferred-seek path re-seeks. Re-issues are
  // capped per element (a completed seek restores the
  // budget); past the cap the tile is left alone, and
  // pressing play still works because playAfterSeek no
  // longer waits for seeked for ever.
  if(v.src && v.readyState<2 && v.duration && v.seeking){
    if(!v._seekSince){ v._seekSince=now; return; }
    if(now-v._seekSince<3000) return;
    if((v._stallRetries||0)>=3) return;
    if(v._stallNudge && now-v._stallNudge<5000) return;
    v._stallNudge=now;
    v._stallRetries=(v._stallRetries||0)+1;
    v._seekSince=now;
    const f=(v._wantFrac!==undefined) ? v._wantFrac
      : v.currentTime/v.duration;
    // A video that was playing resumes once the re-issued
    // seek lands (v61): the reload discards its playback
    // along with the stuck fetch, and a paused black tile
    // is only half a recovery — this is the state the one
    // playing tile on the wall was left in when a scrub of
    // the whole wall stalled its seek. The zoom video's
    // open-time seek handler is dropped for the same
    // reason: its captured fraction is stale by now.
    const wasPlaying=!v.paused || !!v._autoplay;
    if(wasPlaying) v._autoplay=true;
    if(v===$("zv")) v.onloadedmetadata=null;
    v.load();
    seekFrac(v, f);
    return;
  }
  // Rule 4 — play state against the desired state.
  if(v.src && !v.ended && v.duration && !v.seeking){
    if(desiredPlaying(v)){
      // Should be playing (v66): before v66 nothing tied
      // recovery to the wall's playing intent, so a stall
      // that left a tile paused — a rejected play, a seek
      // rescue that landed paused, a buffer underrun on a
      // long take — simply ended that tile's playback
      // while the rest played on. With data ready, play
      // again; starved of data past a 10 s patience,
      // reload at the current fraction and let the
      // deferred play start it.
      if(v.readyState>=2){ v._playStallSince=0;
        if(v.paused){
          // Escalation (v67): a plain play() does not
          // always restart a tile in this state — the
          // state was observed standing across many
          // watchdog visits in the v67 browser probes
          // (intent set, readyState 3, not seeking,
          // fraction at its scrub target, still paused
          // half a minute after a scrub while playing,
          // intermittently), each visit's play() either
          // cancelled by a seek still settling or not
          // taking, with no stronger remedy. After three
          // visits the recovery escalates to the reload
          // the starved case below uses, which re-enters
          // resource selection and plays on landing; the
          // counter restarts whenever the tile is seen
          // playing.
          if((v._resumeTries=(v._resumeTries||0)+1)>=3){
            v._resumeTries=0; v._autoplay=true;
            const f=frac(v); v.load(); seekFrac(v,f);
          } else playAfterSeek(v);
        } else v._resumeTries=0;
      } else {
        if(!v._playStallSince){ v._playStallSince=now; return; }
        if(now-v._playStallSince>10000){
          v._playStallSince=0; v._autoplay=true;
          const f=frac(v); v.load(); seekFrac(v,f); }
      }
    } else if(!v.paused){
      // Should be paused but is playing: pause it. This
      // direction had no branch before v69 — a tile set
      // playing outside the wall's intent (a stray play,
      // a browser resuming on its own) played on against
      // the wall's state for the rest of the session.
      v.pause();
    }
  }
  // Rule 5 — position (v69): a grid tile away from the
  // master fraction, with no seek in flight and data
  // ready, is sought to it. Before v69 nothing held a
  // tile at the wall's position once its own seek had
  // landed: a tile that drifted, or was left behind by a
  // correction that moved the wall, stayed where it was.
  // The tolerance is tighter for a paused tile (its
  // position is exact) than for a playing one (fractions
  // advance together but not in lockstep). A tile whose
  // target was discharged short (rule 2) is settled at
  // that target and is not fought while the master
  // fraction is still that target.
  if(!ATT.on && tileIdOf(v)!==null && v.duration && !v.seeking
      && v.readyState>=2 && !v.error){
    const drift=Math.abs(frac(v)-WALLSTATE.frac);
    const tol=v.paused? 0.06 : 0.15;
    if(drift>tol
        && !(v._posSettled!==undefined
             && Math.abs(v._posSettled-WALLSTATE.frac)<=0.06
             && Math.abs(frac(v)-v._posSettled)<=0.06))
      seekFrac(v, WALLSTATE.frac);
  }
  // Rule 6 — a tile that never got its frame (v52): the
  // browser has stopped fetching (network idle) with no
  // frame to show — the state a cancelled seek/play
  // sequence can leave behind on a long take, whose frame
  // sits deep in a large file. Re-assigning the position
  // restarts the fetch. At most one nudge per element per
  // five seconds.
  if(!v.src || v.readyState>=2 || !v.duration || v.seeking)
    return;
  if(v.networkState!==1) return;
  if(v._stallNudge && now-v._stallNudge<5000) return;
  v._stallNudge=now;
  v.currentTime=v.currentTime;
}
// The reconciler runs on a fixed one-second interval
// (v69), independent of the render loop: the corrections
// it owes are measured in seconds of patience, and a
// fixed cadence keeps them so under any frame rate. The
// zoom video is reconciled while the zoom view is open,
// the wall's tiles otherwise.
setInterval(()=>{
  if(zoomId){ const zv=$("zv");
    if(zv && zv.getAttribute("src")) reconcileWall([zv]); }
  else reconcileWall();
}, 1000);
function loop(){ updateMaster(); if(zoomId){ syncZoomTranscript(); syncZBar(); } else { syncHoverTranscript(); } kfSync(); raf=requestAnimationFrame(loop); }
function syncZBar(){
  // The zoom position bar lives in the page layout under the video
  // (not as a video overlay), so it never fades or disappears.
  const zv=$("zv"); if(!zv.duration) return;
  if(document.activeElement!==$("zseek")) $("zseek").value=Math.round(zv.currentTime/zv.duration*1000);
  $("ztime").textContent=fmt(zv.currentTime)+" / "+fmt(zv.duration);
  $("zplay").textContent=zv.paused? "▶":"⏸";
  $("zmute").textContent=zv.muted? "🔇":"🔊";
}
// Fraction-true playback (v66). The wall's model is
// fraction-based — the master scrub seeks every tile to
// the same fraction and the badges show fractions — but
// before v66 every tile played at the same playbackRate,
// so fractions necessarily diverged (a 19:44 tile advanced
// in fraction about 2.5x faster than a 50:35 tile) and the
// shortest tile ended and stopped while the rest played
// on. Now a tile's rate is the wall speed scaled by its
// duration against the reference duration — the longest
// showing tile, so no tile needs a rate above the wall
// speed — clamped to 0.25x–3x the wall speed; a tile
// outside the clamp cannot hold exact sync and drifts at
// the clamp rate. The zoom view keeps its single-video
// rate (the plain wall speed).
//
// v68: while one tile owns the audio, that tile is the
// reference. Fraction-true rating gives every tile a
// different playbackRate, so the tile the teacher is
// listening to (the hover-audio owner) itself sounded
// sped up or slowed down. The differing rates are the
// app's own scaling: a recording's frame rate does not
// drive HTML5 playback timing — the player follows the
// media timeline, and playbackRate scales it — so the
// fix is in the reference, not in any frame-rate
// accommodation. Rating against the owner's duration
// gives the owner exactly the wall speed, and the muted
// tiles are rated relative to it; with no audible tile
// the reference is the longest showing tile, as in v66.
// claimAudio() records the owner and re-rates through
// setSpeed(), and hover leave releases the ownership and
// re-rates the same way, so every rate always comes from
// tileRate. Pitch is preserved (preservesPitch is set
// explicitly in setSpeed; it is Chrome's default made
// deliberate) — tempo follows the rate, pitch does not.
function refDuration(){
  const vs=vids();
  if(AUDIOOWNER && vs.indexOf(AUDIOOWNER)>=0
      && AUDIOOWNER.duration && isFinite(AUDIOOWNER.duration))
    return AUDIOOWNER.duration;
  let d=0; vs.forEach(v=>{ if(v.duration&&isFinite(v.duration)&&v.duration>d) d=v.duration; });
  return d;
}
function tileRate(v){
  const wall=parseFloat($("speed").value)||1;
  const ref=refDuration();
  if(!v.duration||!isFinite(v.duration)||!ref) return wall;
  const r=wall*(v.duration/ref);
  return Math.min(3*wall, Math.max(0.25*wall, r));
}
function setSpeed(){ vids().forEach(v=>{ v.preservesPitch=true; v.playbackRate=tileRate(v); }); const zv=$("zv"); zv.preservesPitch=true; zv.playbackRate=parseFloat($("speed").value); }
$("scrub").oninput=e=>WALLSEEK.push(e.target.value/1000);
// After a drag, focus leaves the seek bars, so the keyboard
// belongs to playback again without a further click.
$("scrub").addEventListener("change",e=>{ WALLSEEK.flush(); e.target.blur(); });
$("zseek").addEventListener("change",e=>{ ZSEEK.flush(); e.target.blur(); });
// Right-button drag on the zoom video scrubs it, like a tile
// on the wall (v41): horizontal motion moves the video to
// that fraction of its own length (one video width of travel
// = the whole take), and the position bar follows through
// syncZBar. The left button is untouched.
function seekZoomFrac(f){
  const zv=$("zv"); if(!zv.duration) return;
  zv.currentTime=Math.min(1,Math.max(0,f))*zv.duration;
}
function seekGate(apply){
  // Coalesce a stream of seek requests (v43). A scrub drag
  // produces a seek per pointer movement — far more than
  // the media pipeline can service: each seek to an
  // unbuffered position aborts the fetch the previous one
  // started, so on a loaded machine no seek ever completes
  // and the video hangs in the seeking state, and the same
  // churn meets the wall's tiles on return. The gate issues
  // at most one seek per interval, always delivers the
  // latest position, and flush() delivers it at once.
  let last=0, timer=null, pending=null;
  const issue=f=>{ last=Date.now(); apply(f); };
  return {
    push(f){ pending=f;
      const wait=200-(Date.now()-last);
      if(wait<=0){ issue(f); pending=null; }
      else if(!timer){ timer=setTimeout(()=>{
        timer=null;
        if(pending!==null){ issue(pending); pending=null; } }, wait); } },
    flush(){ if(timer){ clearTimeout(timer); timer=null; }
      if(pending!==null){ issue(pending); pending=null; } }
  };
}
const WALLSEEK=seekGate(f=>setFracAll(f));
const ZSEEK=seekGate(f=>seekZoomFrac(f));
// Seek timing for the zoom video's reconciler rules
// (v61): the same fields the wall tiles carry, so the
// reconciler treats the zoom video exactly like a tile.
// Until v61 nothing watched the zoom video at all: a seek
// whose range fetch stalled left it black for the rest of
// the session, where a wall tile in the same state
// recovered.
$("zv").addEventListener("seeking",()=>{ const zv=$("zv"); zv._seekSince=performance.now(); });
$("zv").addEventListener("seeked",()=>{ const zv=$("zv"); zv._seekSince=0; zv._stallRetries=0; });
// The zoom video gets the wall tiles' error rule (v67,
// v69): an errored zoom video was as stranded as an
// errored tile; the event records the fraction and the
// reconciler's error rule applies the recovery.
$("zv").addEventListener("error",()=>{ const zv=$("zv"); if(zv._errFrac===undefined) zv._errFrac=effFrac(zv); });
$("zv").addEventListener("loadeddata",()=>{ const zv=$("zv"); zv._errRetries=0; zv._errFrac=undefined; });
$("zv").addEventListener("mousedown",e=>{
  if(e.button!==2) return;
  e.preventDefault();
  const zv=$("zv");
  ZSCRUB={x0:e.clientX, f0:frac(zv),
          w:Math.max(50, zv.getBoundingClientRect().width)};
  document.body.style.cursor="ew-resize";
});
$("zvwrap").addEventListener("contextmenu",e=>e.preventDefault());
function playAll(){
  // Play all (v69): the wall-level intent goes on and the
  // per-tile pauses are cleared — Play all means every
  // showing tile — then each tile is given its head start
  // through playTile, which also re-expresses the intent
  // per tile. The reconciler holds the state from here.
  WALLSTATE.playing=true; WALLSTATE.pausedIds.clear();
  saveWallState();
  vids().forEach(v=>playTile(v));
}
function pauseAll(){
  // Pause all (v69): the wall-level intent goes off and
  // the per-tile plays are cleared, the elements pause at
  // once, and the registers are projected — the
  // reconciler holds the pause from here (its rule 4
  // pauses any tile found playing against the state).
  WALLSTATE.playing=false; WALLSTATE.playIds.clear();
  saveWallState();
  vids().forEach(v=>{ v._autoplay=false; v.pause(); projectIntent(v); });
}
$("playall").onclick=playAll;
$("pauseall").onclick=pauseAll;
// The speed is desired state (v69): the select starts at
// the persisted speed when it names one of its options,
// and a change is stored as well as applied.
(function(){ const sel=$("speed");
  const want=String(WALLSTATE.speed);
  if([...sel.options].some(o=>o.value===want)) sel.value=want; })();
$("speed").onchange=()=>{ WALLSTATE.speed=parseFloat($("speed").value)||1;
  saveWallState(); setSpeed(); };
function refit(){
  // Rebuilding the wall destroys every tile's video element,
  // so a rebuild happens only when the per-screen count
  // actually changes (v44): a tile-size change with the same
  // count is just the grid's column width, applied in place
  // by the slider handler with the videos untouched. When
  // the count does change, each tile's position and playing
  // state are captured first and restored onto the rebuilt
  // tiles — before this, one drag of the Zoom slider
  // rebuilt the wall per input step and every video came
  // back black, stopped and reset to 0.
  const first=page*CAP, nc=capacity();
  if(nc===CAP){
    $("grid").style.gridTemplateColumns=
      "repeat(auto-fill,minmax("+parseInt($("tilesize").value||"340")+"px,1fr))";
    return;
  }
  const keep={};
  currentTiles().forEach(s=>{ const v=tileVideo(s.id);
    // A tile still waiting for its metadata carries its
    // position and play intent in the v42 fields, not in
    // currentTime/paused — capture those too, or a tile a
    // Back restore has just set up reads as 0 and stopped.
    if(v) keep[s.id]={f:v._wantFrac!==undefined ? v._wantFrac : frac(v),
                      playing:!v.paused || !!v._autoplay,
                      audible:!v.muted}; });
  CAP=nc; page=Math.floor(first/Math.max(1,CAP));
  render();
  Object.keys(keep).forEach(id=>{ const v=tileVideo(id); if(!v) return;
    const k=keep[id];
    if(k.f>0) seekFrac(v,k.f);
    if(k.playing){ if(k.audible){ claimAudio(v); v.muted=false; }
      playTile(v); } });
}
let tilesizeT=null;
$("tilesize").oninput=()=>{
  // The tiles resize live through the grid's column width
  // alone; the capacity check (and any rebuild) runs once
  // the drag settles (v44).
  $("grid").style.gridTemplateColumns=
    "repeat(auto-fill,minmax("+parseInt($("tilesize").value||"340")+"px,1fr))";
  clearTimeout(tilesizeT); tilesizeT=setTimeout(refit,200);
};
let resizeT=null;
window.addEventListener("resize",()=>{ if(zoomId){ layoutPanels(); return; }
  clearTimeout(resizeT); resizeT=setTimeout(refit,200); });
document.addEventListener("mousemove",e=>{
  // A drag whose button was released outside the window
  // never saw its mouseup: the next movement with no
  // button held ends it, instead of seeking on every
  // later mouse movement (v43).
  if(ZSCRUB){
    if(!(e.buttons&2)){ ZSEEK.flush(); ZSCRUB=null;
      document.body.style.cursor=""; return; }
    ZSEEK.push(ZSCRUB.f0+(e.clientX-ZSCRUB.x0)/ZSCRUB.w); return; }
  if(!SCRUB) return;
  if(!(e.buttons&2)){ WALLSEEK.flush(); SCRUB=null;
    document.body.style.cursor=""; return; }
  WALLSEEK.push(Math.min(1, Math.max(0,
    SCRUB.f0+(e.clientX-SCRUB.x0)/SCRUB.w)));
});
document.addEventListener("mouseup",e=>{
  if(ZSCRUB && e.button===2){
    ZSEEK.push(ZSCRUB.f0+(e.clientX-ZSCRUB.x0)/ZSCRUB.w); ZSEEK.flush();
    ZSCRUB=null; document.body.style.cursor=""; return; }
  if(!SCRUB || e.button!==2) return;
  WALLSEEK.push(Math.min(1, Math.max(0,
    SCRUB.f0+(e.clientX-SCRUB.x0)/SCRUB.w))); WALLSEEK.flush();
  SCRUB=null; document.body.style.cursor="";
});
window.addEventListener("blur",()=>{
  // Leaving the window mid-drag ends any scrub (v43).
  if(ZSCRUB){ ZSEEK.flush(); ZSCRUB=null; document.body.style.cursor=""; }
  if(SCRUB){ WALLSEEK.flush(); SCRUB=null; document.body.style.cursor=""; }
});
// The right button is a scrub control on the wall, so its menu is
// suppressed there (it still works everywhere else in the app).
$("grid").addEventListener("contextmenu",e=>e.preventDefault());
function toggleAll(){
  // Space toggles the wall (v69: through the same named
  // state changes as the Play/Pause all buttons).
  const vs=vids(); if(!vs.length) return;
  if(vs.some(v=>!v.paused)) pauseAll(); else playAll();
}
function stepFrac(d){
  const vs=vids(); if(!vs.length) return;
  const f=vs.reduce((a,v)=>a+frac(v),0)/vs.length;
  setFracAll(Math.min(1,Math.max(0,f+d)));
}
function stepFrame(d){
  // Frame-by-frame motion (the teacher's direction, 2026-11-08):
  // an arrow press pauses the showing videos and steps each one
  // frame - 1/30 s, the nominal frame interval of the student
  // recordings. (The wall's scrub keys used to jump 5%.)
  // v69: the pause is desired state (wall-level off, per-tile
  // plays cleared, every showing tile individually paused) so
  // the reconciler holds it; the master fraction follows the
  // stepped position.
  const vs=vids(); if(!vs.length) return;
  WALLSTATE.playing=false; WALLSTATE.playIds.clear();
  vs.forEach(v=>{ const id=tileIdOf(v);
    if(id!==null) WALLSTATE.pausedIds.add(id);
    v._autoplay=false; v.pause(); projectIntent(v);
    if(v.duration) v.currentTime=Math.min(v.duration,Math.max(0,v.currentTime+d/30)); });
  if(!ATT.on && vs.length)
    WALLSTATE.frac=vs.reduce((a,v)=>a+frac(v),0)/vs.length;
  saveWallState();
}
document.addEventListener("keydown",e=>{
  const t=e.target;
  // Tab / Shift-Tab moves between students while zoomed (the
  // teacher's requested grading flow: grade, Tab, grade, Tab).
  // Exempt only the mark-note fields, where Tab keeps its usual
  // meaning while a note is being typed.
  if(zoomId && e.key==="Tab" && t.id!=="marknote"
     && !(t.tagName==="INPUT" && t.closest && t.closest("#zmarks"))){
    e.preventDefault(); switchStudent(e.shiftKey? -1:1); return; }
  // The two playback seek bars (#scrub on the wall, #zseek in
  // the zoom view) must not keep the arrow keys for themselves:
  // a focused range input moves its own thumb natively, so the
  // frame step below never ran after a bar had been clicked or
  // dragged (the teacher's report, 2026-11-09: "arrow keys seem
  // to be tied to zoom bar"). They fall through to the playback
  // keys, whose preventDefault stops the native move. Every
  // other input keeps its keys.
  const seekBar = t.id==="scrub" || t.id==="zseek";
  if(!seekBar && t.matches("input,select,textarea")) return;
  if(zoomId){
    const zv=$("zv");
    if(e.code==="Space"){ e.preventDefault(); if(zv.paused) zv.play(); else zv.pause(); }
    else if(e.key==="ArrowRight"){ e.preventDefault(); zv.pause(); zv.currentTime+=1/ZFPS; }
    else if(e.key==="ArrowLeft"){ e.preventDefault(); zv.pause(); zv.currentTime-=1/ZFPS; }
    else if(e.key==="m"||e.key==="M"){ addMark(); }
    else if(e.key==="Escape"){ $("backbtn").click(); }
    return;
  }
  if(e.code==="Space"){ e.preventDefault(); toggleAll(); }
  else if(e.key==="ArrowRight"){ e.preventDefault(); stepFrame(1); }
  else if(e.key==="ArrowLeft"){ e.preventDefault(); stepFrame(-1); }
});
$("prevp").onclick=()=>{ if(page>0){ page--; render(); } };
$("nextp").onclick=()=>{ if(page<pages()-1){ page++; render(); } };
let zoomHist=false;
function openZoom(id, opts){
  registerVid($("zv"));
  const s=STUDENTS.find(x=>x.id===id) || ATT.rows.find(x=>x.id===id);
  if(!s) return;
  const wasOpen=!!zoomId;
  markExamined(id,"zoom");
  opts=opts||{};
  // Playback state transfers with the student being followed, so
  // the speaker never mutes or stops when the view changes: from a
  // tile, the tile's state (or Play-all) carries over; between
  // students in zoom, the zoom player's state carries over.
  let f, playing;
  if(opts.frac!==undefined){ f=opts.frac; playing=!!opts.playing; }
  else{
    const tv=tileVideo(id);
    f=tv? frac(tv):0;
    playing=(tv?!tv.paused:false) || vids().some(v=>!v.paused);
    WALLPLAY=new Set(vids().filter(v=>!v.paused)
      .map(v=>v.closest(".tile").dataset.id));
    // v69: the tiles pause for the zoom view WITHOUT their
    // intent being cleared — the desired state is the
    // record of who was playing (WALLPLAY above is its
    // session copy, kept for the Back restore), and
    // clearing it here was one of the writes that left
    // tiles stranded when the wall came back. Only the
    // deferred-play mechanism is stood down.
    vids().forEach(v=>{ v._autoplay=false; v.pause(); });
  }
  zoomId=id;
  // Browser history (v61): opening the zoom view pushes a
  // history entry, so the browser's Back button closes the
  // zoom view and returns to the wall — the same close as
  // the Back to wall button — instead of leaving the wall
  // page for whatever came before it (the submissions
  // table, when the wall was opened from there: the
  // "sometimes" was which page the teacher had come from,
  // and whether the zoom was opened from a tile or from a
  // focus deep link — both paths run through here, so both
  // push). Switching students replaces the entry, so one
  // Back leaves the zoom view however many students were
  // viewed; Forward after Back reopens it.
  if(!wasOpen){
    if(history.state && history.state.zoom===id){ zoomHist=true; }
    else { try{ history.pushState({zoom:id},""); }catch(e){} zoomHist=true; }
  } else {
    try{ history.replaceState({zoom:id},""); }catch(e){}
  }
  $("wall").style.display="none"; $("master").style.display="none"; $("zoom").style.display="block";
  $("zoomtitle").innerHTML="<strong class='priv'>"+esc(s.name)+"</strong>"+(s.attempt_label? ' <span class="mut">'+esc(s.attempt_label)+"</span>":"");
  const zv=$("zv");
  const hasVid=!!s.video_url;
  $("zvwrap").style.display=hasVid? "":"none";
  $("zbar").style.display=hasVid? "":"none";
  let znv=$("znovideo");
  if(hasVid){
    if(znv) znv.style.display="none";
    if(zv.getAttribute("src")!==s.video_url) zv.src=s.video_url;
    claimAudio(zv); zv.muted=false;
    const startAt=()=>{ zv.currentTime=f*(zv.duration||0);
      if(playing){ playAfterSeek(zv); } };
    zv.onloadedmetadata=startAt;
    if(zv.readyState>=1) startAt();
    ZFPS=30; zFpsDone=false; $("fpsinfo").textContent="";
    zv.onplay=()=>{ claimAudio(zv); measureFps(); };
  } else {
    // No downloaded video (v33): the zoom still opens — student
    // card, critique and transcript as usual — with the tile's
    // no-video presentation and its download button where the
    // player would be. A focus deep link lands here too.
    zv.pause();
    if(!znv){ znv=document.createElement("div"); znv.id="znovideo";
      $("zoomvid").appendChild(znv); }
    znv.style.display="";
    znv.innerHTML="<span>YouTube take not downloaded yet</span>"+
      (s.source==="demo"? "" :
       '<button class="secondary" id="zdl">Download at medium resolution (480p)</button>');
    const zb=$("zdl");
    if(zb) zb.onclick=async()=>{ zb.disabled=true; zb.textContent="Downloading…";
      try{ const r=await fetch("/api/videos/download",{method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify({id:s.id})});
        const j=await r.json(); if(!r.ok) throw new Error(j.error);
        zoomId=null;
        if(ATT.on && ATT.key) await loadAttempts(ATT.key); else await load();
        openZoom(s.id);
      }catch(err){ $("werr").textContent=String(err.message||err);
        zb.disabled=false; zb.textContent="Download at medium resolution (480p)"; } };
  }
  lastAct=-1;
  $("studentcard").innerHTML=
    '<p style="margin:2px 0"><span class="badge '+(s.source==="demo"?"demo":"")+'">'+esc(s.source==="demo"?"DEMO":s.source)+'</span>'+
    '<span class="badge '+(s.integrity==="clean"?"ok":s.integrity==="not checked"?"":"bad")+'">'+esc(s.integrity)+'</span>'+
    (s.youtube? ' <a href="'+esc(s.youtube)+'" target="_blank" rel="noopener" style="color:#9fc3e8">Open on YouTube ↗</a>':"")+"</p>"+
    (s.pkg? '<p class="mut" style="margin:2px 0">package '+esc(s.pkg)+'</p>':"")+
    (s.pkg_mismatch? '<p style="margin:2px 0"><span class="badge bad">package mismatch</span> <span class="mut">submitted under '+esc(s.pkg||"")+" · this assignment expects "+esc(s.expected_pkg||"")+'</span></p>':"")+
    "<p style='margin:6px 0'><strong>Student grade:</strong> <span class='priv'>"+(s.score==null?"—":esc(s.score)+" / 10")+"</span></p>"+
    (s.pkg_mismatch
      ? '<p class="mut" style="margin:6px 0">Package mismatch — no final grade is accepted for this submission here.</p>'
      : s.is_current===false
      ? '<p class="mut" style="margin:6px 0">'+esc(s.attempt_label||"Previous attempt")+" — the grade of record stays with the current attempt; this view is read-only.</p>"
      : '<p style="margin:6px 0"><label><strong>Teacher final grade:</strong> '+
        '<input class="fin2 priv" type="number" min="0" max="10" step="1" id="zgrade" value="'+(s.final_score!=null? esc(s.final_score):"")+'" placeholder="'+(s.score!=null? esc(s.score):"0–10")+'"></label> '+
        '<span class="mut" id="zgrademsg"></span></p>');
  applyPrivacy();
  if($("zgrade")){
    // Auto-save (v35): a changed field saves when it is left,
    // as it already did on student switching; the field is
    // shaded while its value differs from the student grade.
    const zg=$("zgrade");
    const paintZ=()=>{ const v=zg.value.trim(); const n=Number(v);
      zg.classList.toggle("diff", s.score!=null&&v!==""
        &&Number.isInteger(n)&&n!==s.score); };
    zg.addEventListener("input",()=>{ zg.dataset.dirty="1"; paintZ(); });
    zg.addEventListener("change",()=>saveZoomGrade(false));
    zg.addEventListener("keydown",e=>{ e.stopPropagation(); });
    paintZ();
  }
  $("zcritique").innerHTML=critiqueHtml(s.critique||"—");
  $("ztrans").innerHTML=
    (s.transcript||[]).map((c,i)=>'<div class="chunk" data-i="'+i+'" data-t="'+c.t+'"><span class="t">'+fmt(c.t)+'</span>'+transcriptHtml(c.text)+"</div>").join("");
  document.querySelectorAll("#ztrans .chunk").forEach(ch=>ch.onclick=()=>{
    $("zv").currentTime=parseFloat(ch.dataset.t); $("zv").play(); });
  renderMarks();
  kfFill($("zkf"), s, ()=>$("zv"));
  requestAnimationFrame(layoutPanels);
}
async function saveZoomGrade(silent){
  // Saves the zoom view's teacher grade through the same endpoint
  // as the dashboard's final-grade field. With silent=true an
  // untouched or empty field is not an error (student switching
  // auto-saves only a grade the teacher actually changed).
  const inp=$("zgrade"); if(!inp||!zoomId) return true;
  const s=STUDENTS.find(x=>x.id===zoomId); if(!s) return true;
  if(inp.dataset.dirty!=="1"){ return true; }
  const v=inp.value.trim();
  if(v===""){ if(!silent) $("zgrademsg").textContent="enter 0–10 first"; return false; }
  const score=parseInt(v);
  if(isNaN(score)||score<0||score>10){ if(!silent) $("zgrademsg").textContent="whole number 0–10"; return false; }
  try{
    const r=await fetch("/api/final-grade",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({user_id:zoomId,score:score})});
    const j=await r.json(); if(!r.ok) throw new Error(j.error||"save failed");
    s.final_score=score; delete inp.dataset.dirty;
    $("zgrademsg").textContent="saved ✓";
    return true;
  }catch(err){ if(!silent) $("zgrademsg").textContent=String(err.message||err); return false; }
}
async function switchStudent(dir){
  // Tab / Shift-Tab and the Prev/Next buttons. A changed grade is
  // saved first; position (as a fraction of the take's length) and
  // playing state carry to the next student, whose audio starts
  // without a further click when the current one was playing.
  if(!zoomId) return;
  await saveZoomGrade(true);
  // Prev / next follows the current view (v29); if the zoomed
  // student is outside it, fall back to every playable take.
  let playable=VIEWLIST.filter(x=>x.video_url);
  if(!playable.some(x=>x.id===zoomId)) playable=STUDENTS.filter(x=>x.video_url);
  if(playable.length<2) return;
  const i=playable.findIndex(x=>x.id===zoomId);
  const nxt=playable[(i+dir+playable.length)%playable.length];
  const zv=$("zv");
  openZoom(nxt.id,{frac:frac(zv),playing:!zv.paused});
}
function layoutPanels(){
  // Each zoom panel (marks / critique / transcript) gets the space
  // its content needs, up to an equal third of the column; a panel
  // whose content is short takes less, a panel the teacher expanded
  // (⤢) takes a double share, and a collapsed panel takes only its
  // title bar. The titles never scroll: only each panel's body does.
  if(!zoomId || window.innerWidth<=900) {
    document.querySelectorAll(".panel").forEach(p=>{ p.style.height=""; });
    return;
  }
  const col=$("zoominfo"); if(!col) return;
  const panels=[...document.querySelectorAll(".panel")];
  const avail=col.clientHeight-$("studentcard").offsetHeight-24;
  if(avail<=0) return;
  const items=panels.map(p=>{
    const head=p.querySelector(".panel-head"), body=p.querySelector(".panel-body");
    const st=p.dataset.state||"normal";
    const need=st==="collapsed"? head.offsetHeight
      : head.offsetHeight+body.scrollHeight+2;
    return {p,head,need,st,w:st==="expanded"?2:1,
            min:head.offsetHeight+(st==="collapsed"?0:44)};
  });
  let heights=items.map(it=>it.need);
  const total=heights.reduce((a,b)=>a+b,0);
  if(total>avail){
    heights=items.map(it=>it.min);
    let left=avail-heights.reduce((a,b)=>a+b,0);
    const open=items.map((it,i)=>i).filter(i=>items[i].st!=="collapsed");
    while(left>0.5 && open.length){
      const wsum=open.reduce((a,i)=>a+items[i].w,0);
      let progressed=false;
      for(const i of [...open]){
        const share=left*items[i].w/wsum;
        const give=Math.min(share, items[i].need-heights[i]);
        if(give>0){ heights[i]+=give; left-=give; progressed=true; }
        if(heights[i]>=items[i].need-0.5) open.splice(open.indexOf(i),1);
      }
      if(!progressed) break;
    }
  }
  items.forEach((it,i)=>{ it.p.style.height=heights[i]+"px"; it.p.style.flex="none"; });
}
let ZFPS=30, zFpsDone=false, lastAct=-1;
function measureFps(){
  const zv=$("zv");
  if(zFpsDone||!zv.requestVideoFrameCallback) return;
  let frames=0, m0=null;
  const cb=(now,meta)=>{
    if(zoomId===null) return;
    if(m0===null){ m0=meta.mediaTime; zv.requestVideoFrameCallback(cb); return; }
    frames++;
    const dm=meta.mediaTime-m0;
    if(dm>=1){
      const fps=frames/dm, std=[10,12,15,24,25,30,50,60]; let best=30;
      std.forEach(s=>{ if(Math.abs(s-fps)<Math.abs(best-fps)) best=s; });
      ZFPS=Math.abs(best-fps)<=2? best : Math.round(fps);
      zFpsDone=true;
      $("fpsinfo").textContent="· "+ZFPS+" fps (measured) — ←/→ step 1 frame";
      return;
    }
    zv.requestVideoFrameCallback(cb);
  };
  zv.requestVideoFrameCallback(cb);
}
function renderMarks(){
  const box=$("zmarks"); if(!box||!zoomId) return;
  const ms=(MARKS[zoomId]||{}).marks||[];
  box.innerHTML= ms.length? ms.map(m=>'<div class="chunk"><span class="t" data-seek="'+m.t+'" title="jump to this time">'+fmt(m.t)+'</span><span data-note="'+m.t+'" title="click to edit the note" style="cursor:text">'+esc(m.note||"")+'</span><span class="mut" data-edit="'+m.t+'" title="edit note" style="cursor:pointer"> ✎</span> <a href="#" data-del="'+m.t+'" style="color:#ff9d9d;float:right">✕</a></div>').join("") : '<p class="mut">No marks yet for this student.</p>';
  box.querySelectorAll("[data-seek]").forEach(el=>el.onclick=()=>{ $("zv").currentTime=parseFloat(el.dataset.seek); });
  const editNote=async el=>{
    const t=parseFloat(el.dataset.note||el.dataset.edit); const m=ms.find(x=>Math.abs(x.t-t)<0.01); if(!m) return;
    const span=box.querySelector('[data-note="'+t+'"]');
    const inp=document.createElement("input"); inp.value=m.note||"";
    inp.style.cssText="background:#39424e;color:#fff;border:1px solid #55606c;border-radius:5px;padding:4px;width:55%";
    span.replaceWith(inp); inp.focus(); inp.select();
    let done=false;
    const save=async ok=>{
      if(done) return; done=true;
      if(ok){ const r=await fetch("/api/marks/note",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:zoomId,t:t,note:inp.value})});
        if(r.ok) MARKS=await r.json(); }
      renderMarks();
    };
    inp.onkeydown=e=>{ if(e.key==="Enter") save(true); else if(e.key==="Escape") save(false); e.stopPropagation(); };
    inp.onblur=()=>save(true);
  };
  box.querySelectorAll("[data-note],[data-edit]").forEach(el=>el.onclick=()=>editNote(el));
  box.querySelectorAll("[data-del]").forEach(a=>a.onclick=async e=>{
    e.preventDefault(); e.stopPropagation();
    const r=await fetch("/api/marks/delete",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:zoomId,t:parseFloat(a.dataset.del)})});
    if(r.ok){ MARKS=await r.json(); renderMarks(); updateMarkCount(); } });
  layoutPanels();
}
async function addMark(){
  const s=STUDENTS.find(x=>x.id===zoomId); if(!s) return;
  const zv=$("zv");
  const r=await fetch("/api/marks",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({id:zoomId,name:s.name,email:s.email||"",t:zv.currentTime,duration_s:zv.duration||s.duration_s||0,note:$("marknote")?$("marknote").value:""})});
  if(r.ok){ MARKS=await r.json(); if($("marknote")) $("marknote").value=""; renderMarks(); updateMarkCount(); }
}
function updateMarkCount(){
  const n=Object.values(MARKS).reduce((a,g)=>a+((g.marks||[]).length),0);
  $("markcount").textContent=n? n+" mark(s) saved on this computer":"";
}
$("exportmarks").onclick=()=>{ window.location="/api/marks.txt"; };
function syncZoomTranscript(){
  const s=STUDENTS.find(x=>x.id===zoomId); if(!s) return;
  const t=$("zv").currentTime; let act=-1;
  (s.transcript||[]).forEach((c,i)=>{ if(c.t<=t) act=i; });
  const chunks=document.querySelectorAll("#ztrans .chunk");
  chunks.forEach((el,i)=>el.classList.toggle("active", i===act));
  if(act>=0 && act!==lastAct && chunks[act]){
    // Keep the spoken chunk visible inside the transcript panel
    // (the panel body scrolls; its title stays in place).
    const body=$("transcriptbody"), el=chunks[act];
    const top=el.offsetTop, bot=top+el.offsetHeight;
    if(top<body.scrollTop || bot>body.scrollTop+body.clientHeight)
      body.scrollTop=Math.max(0, top-body.clientHeight/2);
  }
  lastAct=act;
}
$("markbtn").onclick=addMark;
$("prevstu").onclick=()=>switchStudent(-1);
$("nextstu").onclick=()=>switchStudent(1);
$("zplay").onclick=()=>{ const zv=$("zv"); if(zv.paused){ claimAudio(zv); zv.muted=false; zv.play(); } else zv.pause(); };
$("zv").addEventListener("click",()=>{ const zv=$("zv"); if(zv.paused){ claimAudio(zv); zv.muted=false; zv.play(); } else zv.pause(); });
$("zseek").addEventListener("input",e=>{ ZSEEK.push(e.target.value/1000); });
$("zmute").onclick=()=>{ const zv=$("zv"); zv.muted=!zv.muted; if(!zv.muted) claimAudio(zv); syncZBar(); };
$("zfull").onclick=()=>{ const el=$("zoomvid"); if(el.requestFullscreen) el.requestFullscreen(); };
document.querySelectorAll(".panel").forEach(p=>{
  p.querySelector("[data-collapse]").onclick=()=>{
    p.dataset.state=p.dataset.state==="collapsed"? "normal":"collapsed";
    p.querySelector("[data-collapse]").textContent=p.dataset.state==="collapsed"? "▸":"▾";
    layoutPanels(); };
  p.querySelector("[data-expand]").onclick=()=>{
    p.dataset.state=p.dataset.state==="expanded"? "normal":"expanded";
    layoutPanels(); };
});
$("backbtn").onclick=()=>{
  // With a zoom history entry on the stack, the button goes
  // through history.back() (v61), so the button and the
  // browser's Back button are one path: the popstate
  // handler below performs the close.
  if(zoomHist){ history.back(); return; }
  closeZoom();
};
window.addEventListener("popstate",e=>{
  const z=e.state && e.state.zoom;
  if(z){
    zoomHist=true;
    if(zoomId!==z) openZoom(z);
  } else {
    zoomHist=false;
    if(zoomId) closeZoom();
  }
});
function closeZoom(){
  const zv=$("zv");
  // v69: the wall's fraction on return is the persisted
  // desired fraction, replaced by the zoom video's
  // position only when the zoom video actually has one.
  // Before v69 the zoom video's fraction was the return
  // position unconditionally, so a zoom whose video never
  // loaded (duration unknown, fraction read as 0) reset
  // the whole wall to 0% — the teacher's report. The
  // attempts view is a detour: its zoom does not move the
  // wall's position either.
  const f=(!ATT.on && zv.duration && isFinite(zv.duration)
           && zv.currentTime>0)
    ? zv.currentTime/zv.duration : WALLSTATE.frac;
  const wasPlaying=!zv.paused, id=zoomId;
  zv.pause(); zv.removeAttribute("src"); zv.load();
  zoomId=null; $("zoom").style.display="none"; $("wall").style.display="block"; $("master").style.display="block";
  if(WALLDIRTY){
    // The wall's data was replaced while the zoom view was
    // open: rebuild once, and land on the screen that holds
    // the followed student (v42 — a rebuild re-sorts, and
    // the followed student can rotate off this screen).
    WALLDIRTY=false; render();
    if(!ATT.on && id){
      const vi=VIEWLIST.findIndex(x=>x.id===id);
      if(vi>=0 && Math.floor(vi/pageSize())!==page){
        page=Math.floor(vi/pageSize()); render(); }
    }
  } else {
    // Keep the wall's tiles alive (v60): a rebuild discards
    // every tile's decoded frame and buffered ranges, and
    // each tile's recovery then depended on one burst seek
    // completing — the failure behind the black wall after
    // zoom, scrub, Back. The examined badge already flips
    // in place and the order does not change under the
    // mouse, so the only stale tile content is the followed
    // student's grade badge (a final grade saved in the
    // zoom view); refresh that one in place.
    refreshTileGrade(id);
  }
  setFracAll(f);
  // The speaker keeps speaking back on the wall: the followed
  // student's tile resumes, with its audio, at the same fraction;
  // every other tile stays muted (the single-audio rule). The
  // wall's own playing set (Play all, a hover) is restored too
  // (v42): the wall comes back as it was before the zoom opened.
  // Resumes go through playTile, which waits for the deferred
  // seek to land before playing — a direct play() here was
  // cancelled by that seek and the tiles came back stopped.
  if(wasPlaying){
    const tv=tileVideo(id);
    if(tv){ claimAudio(tv); tv.muted=false; playTile(tv); }
  }
  WALLPLAY.forEach(id2=>{ if(id2===id) return;
    const wv=tileVideo(id2);
    if(wv) playTile(wv); });
  WALLPLAY=new Set();
}
// ---- Focus deep link (v33): /wall?focus=<unit key> opens the
// zoom view on that unit once its data has loaded (the table's
// student-name links); &attempt=<n> opens the unit's attempts
// view with that attempt's zoom open (the table's previous-
// attempt View links). Honoured once, from the prefill if the
// unit is already on disk, otherwise after the full load.
const FOCUSQ=new URLSearchParams(location.search);
let focusDone=false;
async function maybeFocus(){
  if(focusDone) return;
  const key=FOCUSQ.get("focus");
  if(!key){ focusDone=true; return; }
  const s=STUDENTS.find(x=>x.id===key);
  if(!s) return; // not loaded yet; the full load retries
  focusDone=true;
  const att=FOCUSQ.get("attempt");
  if(att){
    ATTKEEP=true;
    await openAttempts(key);
    const row=ATT.rows.find(r=>String(r.attempt_no)===String(att))
      || ATT.rows.find(r=>r.is_current);
    if(row) openZoom(row.id);
  } else {
    openZoom(key);
  }
}
let _browserNoted=false;
async function load(){
  // The browser in use is recorded once per page load
  // (v69): one Activity-log line naming it, so a wall
  // report carries its browser with it.
  if(!_browserNoted){ _browserNoted=true;
    try{ fetch("/api/browser-note",{method:"POST",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({ua:navigator.userAgent})}); }
    catch(e){} }
  // Disk-only prefill first (v31): the downloaded takes paint
  // at once, with no Canvas call; the full load that follows
  // replaces the data (and leaves an open zoom view alone).
  try{
    const r0=await fetch("/api/wall?local=1"); const j0=await r0.json();
    if(r0.ok && !STUDENTS.length){ STUDENTS=j0.students; render();
      if(STUDENTS.length) $("wallcount").textContent+=" — refreshing from Canvas…"; }
  }catch(e){ /* the full load below reports any real failure */ }
  maybeFocus();
  const r=await fetch("/api/wall"); const j=await r.json();
  if(!r.ok){ $("werr").textContent=j.error; return; }
  STUDENTS=j.students;
  if(zoomId) WALLDIRTY=true;
  if(!zoomId) render();
  const mr=await fetch("/api/marks");
  if(mr.ok){ MARKS=await mr.json(); updateMarkCount(); }
  renderHoverPanel();
  maybeFocus();
}
bindViewW();
$("privbtn").onclick=()=>{ PRIV=!PRIV;
  try{ localStorage.setItem(PRIVKEY,PRIV?"1":"0"); }catch(e){}
  applyPrivacy(); };
applyPrivacy();
load(); loop();
</script></body></html>
"""

CLEANUP_PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cleanup — Teacher Audit</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f6f6f4;color:#1c1c1a}
header{background:#243b53;color:#fff;padding:14px 20px}
header h1{font-size:19px;margin:0} header p{margin:4px 0 0;font-size:13px;opacity:.85}
header a{color:#cfe0f0}
header .appver{font-size:12px;font-weight:400;opacity:.75}
main{width:96%;max-width:1760px;margin:0 auto;padding:16px 20px 60px;box-sizing:border-box}
p.mut{max-width:80ch}
section{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px 18px;margin:14px 0}
h2{font-size:16px;margin:0 0 10px} h3{font-size:14px;margin:16px 0 6px}
label{font-size:13px;margin-right:10px}
input[type=text],select{padding:7px 9px;border:1px solid #bbb;border-radius:5px;font-size:14px}
button{background:#243b53;color:#fff;border:0;border-radius:5px;padding:8px 14px;font-size:14px;cursor:pointer;margin:4px 6px 4px 0}
button.secondary{background:#e8e8e4;color:#1c1c1a;border:1px solid #bbb}
button.danger{background:#8f2d2d}
.mut{color:#666;font-size:12px}.err{color:#8f2d2d;white-space:pre-wrap}
table{border-collapse:collapse;width:100%;font-size:13px}
th,td{border-bottom:1px solid #e3e3de;padding:5px 7px;text-align:left}
th{background:#f0f0ec}
td{overflow-wrap:anywhere}
th{white-space:nowrap;font-size:12px}
/* Privacy (v66): the same toggle as the dashboard and the
   wall — kept in this browser (ta-privacy-v1) and shared
   across the pages. A .priv span's text is barred: the
   letters are transparent and unselectable, so nothing
   shows through the bar. */
html.privacy-on .priv{color:transparent!important;text-shadow:none!important;
  background:#9a9a94;border-radius:2px;user-select:none}
html.privacy-on .priv *{color:transparent!important;background:transparent!important}
html.privacy-on input.priv{color:transparent!important}
header button.privbtn{background:#fff;color:#243b53;border:1px solid #cfe0f0;
  border-radius:5px;padding:4px 10px;font-size:12px;cursor:pointer;margin-left:10px}
</style>
<script>try{if(localStorage.getItem("ta-privacy-v1")==="1")document.documentElement.classList.add("privacy-on")}catch(e){}</script>
</head><body>
<header><h1>Cleanup — Teacher Audit <span class="appver">· @@APP_VERSION@@</span></h1>
<p><a href="/">← Back to the dashboard</a> · Deleting here removes local working material only; nothing on Canvas is touched.<button type="button" class="privbtn" id="privbtn" title="Bar student names and grades wherever they appear">Hide names &amp; grades: off</button></p></header>
<main>
<p id="globalerr" class="err"></p>
<section><h2>Downloaded submissions</h2>
<p class="mut">Grouped by course and assignment. Tick whole groups or single students, filter the list, then delete exactly what is ticked: the submission folder, its wall video, its check result, final grade, examined tick and watermark entry go together. Grades already exported to Canvas are unaffected.</p>
<p>
<label>Course <select id="fcourse"><option value="">All courses</option></select></label>
<label>Assignment <select id="fassign"><option value="">All assignments</option></select></label>
<label>Student <input type="text" id="ftext" placeholder="name contains…"></label>
<button class="secondary" id="selall">Tick all shown</button>
<button class="secondary" id="selnone">Untick all</button>
</p>
<div id="groups"></div>
</section>
<section><h2>Other material</h2>
<p><label style="display:block"><input type="checkbox" id="incexports" style="width:auto"> Coded exports and the code-to-student mapping (<span id="expinfo"></span>)</label></p>
<p><label style="display:block"><input type="checkbox" id="incwatermark" style="width:auto"> Download watermark (<span id="wminfo"></span>) — deleting it makes the next pass download every package again</label></p>
<div id="loose"></div>
</section>
<section>
<p><button class="danger" id="delete">Delete ticked material</button> <span id="result"></span></p>
<p class="mut">The delete is final. The confirmation states the exact count and size before anything is removed.</p>
</section>
</main>
<script>
const $=id=>document.getElementById(id);
let INV=null;
async function api(path, body){
  $("globalerr").textContent="";
  try{
    const r=await fetch(path,{method:body?"POST":"GET",
      headers:{"content-type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    const j=await r.json();
    if(!r.ok) throw new Error(j.error||("HTTP "+r.status));
    return j;
  }catch(e){ placeErr(String(e.message||e)); throw e; }
}

// Errors belong beside the control that was used, in the part of
// the window on screen — not on a single line at the top of a long
// page (teacher's rule, 2026-11-09). The page's one error element
// moves: an api() call made within half a minute of a click or
// change puts its error directly after that control's row; any
// other error (page load, background refresh) goes back to the
// element's home at the top and does not scroll the page.
let errHome=null, lastAct=null, lastActAt=0;
function noteAct(t){ const el=t&&t.closest?t.closest("button,a,input,select,textarea,label"):null;
  if(el){ lastAct=el; lastActAt=Date.now(); } }
document.addEventListener("click",e=>noteAct(e.target),true);
document.addEventListener("change",e=>noteAct(e.target),true);
function placeErr(msg){
  const el=$("globalerr"); if(!errHome) errHome=el.parentNode;
  el.textContent=msg;
  const host=(lastAct&&document.contains(lastAct)
    && Date.now()-lastActAt<30000)?lastAct:null;
  if(host){ const anchor=host.closest(".row, tr, li, p")||host;
    if(anchor.parentNode) anchor.after(el);
    if(el.scrollIntoView) el.scrollIntoView({block:"nearest"});
  } else if(el.parentNode!==errHome){ errHome.append(el); }
}
function esc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
// Privacy (v66): the dashboard's toggle, on this page too —
// the choice is shared through localStorage, and the
// storage event keeps an already-open page in step.
const PRIVKEY="ta-privacy-v1";
let PRIV=false;
function applyPrivacy(){
  document.documentElement.classList.toggle("privacy-on",PRIV);
  const b=$("privbtn"); if(b) b.textContent="Hide names & grades: "+(PRIV?"on":"off");
}
try{ PRIV=localStorage.getItem(PRIVKEY)==="1"; }catch(e){}
window.addEventListener("storage",e=>{ if(e.key===PRIVKEY){
  PRIV=e.newValue==="1"; applyPrivacy(); }});
document.addEventListener("DOMContentLoaded",()=>{
  const b=$("privbtn"); if(b) b.onclick=()=>{ PRIV=!PRIV;
    try{ localStorage.setItem(PRIVKEY,PRIV?"1":"0"); }catch(e){}
    applyPrivacy(); };
  applyPrivacy();
});
function mb(b){ return b>=1048576? (b/1048576).toFixed(1)+" MB" : b>=1024? (b/1024).toFixed(1)+" kB" : b+" B"; }
function gkey(g){ return g.course_id+"|"+g.assignment_id; }
function shownGroups(){
  const fc=$("fcourse").value, fa=$("fassign").value, ft=$("ftext").value.toLowerCase();
  return INV.groups.map(g=>({...g, items:g.items.filter(it=>
    (!fc||String(g.course_id)===fc)&&(!fa||String(g.assignment_id)===fa)&&
    (!ft||it.name.toLowerCase().includes(ft)))})).filter(g=>g.items.length);
}
function render(){
  const gs=shownGroups();
  $("groups").innerHTML = gs.length? gs.map((g,gi)=>{
    const bytes=g.items.reduce((a,it)=>a+it.bytes+it.video_bytes,0);
    return "<h3><label><input type='checkbox' style='width:auto' data-group='"+gi+"' onchange='tickGroup(this)'> "+esc(g.course_name)+(g.assignment_name?" — "+esc(g.assignment_name):"")+"</label> <span class='mut'>"+g.items.length+" submission(s) · "+mb(bytes)+"</span></h3>"+
    "<table><thead><tr><th></th><th>Student</th><th>Package</th><th>Video</th><th>Contains</th></tr></thead><tbody>"+
    g.items.map(it=>"<tr><td><input type='checkbox' style='width:auto' class='unit' value='"+esc(it.key)+"'></td><td><span class='priv'>"+esc(it.name)+"</span></td><td>"+mb(it.bytes)+"</td><td>"+(it.video_bytes?mb(it.video_bytes):"—")+"</td><td class='mut'>"+[it.has_result?"check result":"",it.has_final?"final grade":"",it.examined?"examined":""].filter(Boolean).join(", ")+"</td></tr>").join("")+
    "</tbody></table>";
  }).join("") : '<p class="mut">Nothing downloaded matches the filters.</p>';
  $("expinfo").textContent=INV.exports.files+" file(s), "+mb(INV.exports.bytes)+(INV.exports.mapping?", mapping present":"");
  $("wminfo").textContent=INV.watermark_entries+" submission(s) marked downloaded";
  $("loose").innerHTML = INV.loose_videos.length?
    "<h3>Video files no submission claims</h3>"+INV.loose_videos.map(v=>"<p><label><input type='checkbox' style='width:auto' class='loosevideo' value='"+esc(v.name)+"'> <span class='priv'>"+esc(v.name)+"</span></label> <span class='mut'>"+mb(v.bytes)+"</span></p>").join("") : "";
}
window.tickGroup=cb=>{
  const g=shownGroups()[parseInt(cb.dataset.group)];
  const keys=new Set(g.items.map(it=>it.key));
  document.querySelectorAll(".unit").forEach(u=>{ if(keys.has(u.value)) u.checked=cb.checked; });
};
$("selall").onclick=()=>{ document.querySelectorAll(".unit").forEach(u=>u.checked=true); };
$("selnone").onclick=()=>{ document.querySelectorAll(".unit,.loosevideo").forEach(u=>u.checked=false); $("incexports").checked=false; $("incwatermark").checked=false; };
["fcourse","fassign","ftext"].forEach(id=>{ $(id).oninput=render; $(id).onchange=render; });
async function load(retry){
  if(!INV) $("groups").innerHTML='<p class="mut">Loading the inventory… (read from this computer only — the Cleanup page never contacts Canvas)</p>';
  try{
    INV=await api("/api/cleanup/inventory");
  }catch(e){
    if(!retry){ setTimeout(()=>load(true),3000); }
    $("groups").innerHTML='<p class="err">The inventory did not load'+(retry?"":" — retrying in 3 s")+'. <button class="secondary" onclick="load(true)">Retry now</button></p>';
    return;
  }
  const cs=[...new Map(INV.groups.map(g=>[String(g.course_id),g.course_name])).entries()];
  $("fcourse").innerHTML='<option value="">All courses</option>'+cs.map(([id,n])=>'<option value="'+id+'">'+esc(n)+"</option>").join("");
  const as=[...new Map(INV.groups.map(g=>[String(g.assignment_id),g.assignment_name])).entries()];
  $("fassign").innerHTML='<option value="">All assignments</option>'+as.map(([id,n])=>'<option value="'+id+'">'+esc(n)+"</option>").join("");
  render();
}
window.load=load;
$("delete").onclick=async ()=>{
  const keys=[...document.querySelectorAll(".unit")].filter(u=>u.checked).map(u=>u.value);
  const loose=[...document.querySelectorAll(".loosevideo")].filter(u=>u.checked).map(u=>u.value);
  const ince=$("incexports").checked, incw=$("incwatermark").checked;
  if(!keys.length&&!loose.length&&!ince&&!incw){ alert("Nothing is ticked."); return; }
  const parts=[];
  if(keys.length) parts.push(keys.length+" submission(s)");
  if(loose.length) parts.push(loose.length+" loose video(s)");
  if(ince) parts.push("the coded exports + mapping");
  if(incw) parts.push("the download watermark");
  if(!confirm("Delete "+parts.join(", ")+"? This cannot be undone.")) return;
  const r=await api("/api/cleanup/delete",{keys:keys,loose_videos:loose,exports:ince,watermark:incw});
  $("result").textContent="Deleted "+r.units+" submission(s), "+r.removed_files+" file(s), "+mb(r.freed_bytes)+" freed.";
  await load();
};
load();
</script></body></html>
"""

PACKAGES_PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HW Packages — Teacher Audit</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f6f6f4;color:#1c1c1a}
header{background:#243b53;color:#fff;padding:14px 20px}
header h1{font-size:19px;margin:0} header p{margin:4px 0 0;font-size:13px;opacity:.85}
header a{color:#cfe0f0}
header .appver{font-size:12px;font-weight:400;opacity:.75}
main{width:96%;max-width:1760px;margin:0 auto;padding:16px 20px 60px;box-sizing:border-box}
section p.mut,section details p{max-width:80ch}
section{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px 18px;margin:14px 0}
h2{font-size:16px;margin:0 0 10px} h3{font-size:14px;margin:16px 0 6px}
label{display:block;font-size:13px;margin:8px 0 3px}
input[type=text],input[type=password],input[type=number],textarea{width:100%;max-width:640px;padding:7px 9px;border:1px solid #bbb;border-radius:5px;font-size:14px;box-sizing:border-box}
textarea{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px}
button{background:#243b53;color:#fff;border:0;border-radius:5px;padding:8px 14px;font-size:14px;cursor:pointer;margin:4px 6px 4px 0}
button.secondary{background:#e8e8e4;color:#1c1c1a;border:1px solid #bbb}
button.danger{background:#8f2d2d}
button:disabled{opacity:.45;cursor:default}
table{border-collapse:collapse;width:100%;font-size:13px}
th,td{border-bottom:1px solid #e3e3de;padding:6px 7px;text-align:left;vertical-align:top}
th{background:#f0f0ec}
.badge{display:inline-block;padding:1px 7px;border-radius:9px;font-size:12px;background:#e8e8e4}
.ok{background:#dcefe0}.bad{background:#f6dcdc}.warn{background:#f7ecd2}
.mut{color:#666;font-size:12px}.err{color:#8f2d2d;white-space:pre-wrap}
pre.pkgtext{white-space:pre-wrap;background:#fafaf7;border:1px solid #e3e3de;padding:10px;max-height:520px;overflow:auto;font-size:12.5px}
td,pre,.mut{overflow-wrap:anywhere}
th{white-space:nowrap;font-size:12px}
.hash{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11.5px}
#spinner{display:none;color:#243b53;font-weight:600}
.panel{border:1px solid #ddd;border-radius:8px;padding:12px 14px;margin:10px 0;background:#fbfbf9}
</style></head><body>
<header><h1>HW Packages — Teacher Audit <span class="appver">· @@APP_VERSION@@</span></h1>
<p><a href="/">← Back to the dashboard</a> · The grading prompt packages held on the grading Worker: every version and its status. This page is read-only — the package lifecycle (new versions, trials, opening, closing, retiring) is managed with pkg_admin.mjs.</p></header>
<main>
<p id="spinner">Working…</p><p id="globalerr" class="err"></p>

<section><h2>Grading admin token</h2>
<p class="mut">Viewing packages uses the grading Worker's admin API. The admin token is stored only in the local config file on this computer, is sent only to the grading Worker, and is never shown again — this page reports only whether one is saved. The Worker address is the one in Setup on the dashboard (<span id="workeraddr"></span>).</p>
<label>Admin token <span class="mut" id="admintokenstate"></span> (leave blank to keep the saved token)</label>
<input type="password" id="admin_token" autocomplete="off">
<p><button id="savetoken">Save admin token</button>
<button class="secondary" id="cleartoken">Remove saved token</button>
<span id="tokenresult"></span></p>
</section>

<section><h2>All packages</h2>
<p><button id="refreshpkgs">Refresh list</button> <span id="pkgcount" class="mut"></span></p>
<p class="mut">One row per version. A package version's text never changes: a correction is a new version. Lifecycle: draft → trialled (a trial of 5/5 completeness and 5/5 accuracy, or a lower trial with an override reason recorded) → open (the Worker accepts grading jobs only against open packages) → closed (no new jobs; graded jobs stay retrievable until they expire) → retired (kept, not deleted, for as long as a grade can be appealed). Show gives the full record and text; for an open package, Student link builds the verified link from the package record — no course information is typed.</p>
<table><thead><tr><th>Package</th><th>Status</th><th>Trial</th><th>Jobs</th><th>Content SHA-256</th><th>Created</th><th>Actions</th></tr></thead><tbody id="pkgs"></tbody></table>
<div id="pkgdetail"></div>
<div id="pkgpanel"></div>
</section>


</main>
<script>
const $=id=>document.getElementById(id);
let PKGS=[], STATUS=null;
async function api(path, body){
  $("spinner").style.display="block"; $("globalerr").textContent="";
  try{
    const r=await fetch(path,{method:body?"POST":"GET",
      headers:{"content-type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    const j=await r.json();
    if(!r.ok) throw new Error(j.error||("HTTP "+r.status));
    return j;
  }catch(e){ placeErr(String(e.message||e)); throw e; }
  finally{ $("spinner").style.display="none"; }
}

// Errors belong beside the control that was used, in the part of
// the window on screen — not on a single line at the top of a long
// page (teacher's rule, 2026-11-09). The page's one error element
// moves: an api() call made within half a minute of a click or
// change puts its error directly after that control's row; any
// other error (page load, background refresh) goes back to the
// element's home at the top and does not scroll the page.
let errHome=null, lastAct=null, lastActAt=0;
function noteAct(t){ const el=t&&t.closest?t.closest("button,a,input,select,textarea,label"):null;
  if(el){ lastAct=el; lastActAt=Date.now(); } }
document.addEventListener("click",e=>noteAct(e.target),true);
document.addEventListener("change",e=>noteAct(e.target),true);
function placeErr(msg){
  const el=$("globalerr"); if(!errHome) errHome=el.parentNode;
  el.textContent=msg;
  const host=(lastAct&&document.contains(lastAct)
    && Date.now()-lastActAt<30000)?lastAct:null;
  if(host){ const anchor=host.closest(".row, tr, li, p")||host;
    if(anchor.parentNode) anchor.after(el);
    if(el.scrollIntoView) el.scrollIntoView({block:"nearest"});
  } else if(el.parentNode!==errHome){ errHome.append(el); }
}
function esc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
function statusBadge(s){
  const cls={open:"ok",trialled:"warn",draft:"",closed:"warn",retired:"bad"}[s]||"";
  return '<span class="badge '+cls+'">'+esc(s)+"</span>";
}
function jobsText(j){
  if(!j) return "—";
  const parts=Object.keys(j).filter(k=>k!=="total").map(k=>j[k]+" "+k);
  return j.total+" total"+(parts.length? " ("+parts.join(", ")+")":"");
}
function renderPkgs(){
  $("pkgs").innerHTML=PKGS.map((p,i)=>{
    const acts=['<button class="secondary" onclick="showPkg('+i+')">Show</button>'];
    if(p.status==="open"){
      acts.push('<button class="secondary" onclick="linkPanel('+i+')">Student link</button>');
    }
    return "<tr><td><strong>"+esc(p.pkg)+"</strong></td><td>"+statusBadge(p.status)+"</td>"+
      "<td>"+(p.trial? esc(p.trial.completeness)+" / 5 completeness<br>"+esc(p.trial.accuracy)+" / 5 accuracy":"—")+"</td>"+
      "<td>"+esc(jobsText(p.jobs))+"</td>"+
      '<td class="hash">'+esc((p.content_sha256||"").slice(0,16))+"…</td>"+
      "<td>"+esc((p.created_at||"").replace("T"," ").replace(/\..*/,""))+"</td>"+
      "<td>"+acts.join(" ")+"</td></tr>";
  }).join("");
  $("pkgcount").textContent=PKGS.length? PKGS.length+" version(s) on the Worker.":"";
  $("pkgdetail").innerHTML= PKGS.length? "" :
    '<p class="mut">No packages are listed. If no admin token is saved, save one above; otherwise the Worker holds no packages yet.</p>';
}
async function loadPkgs(){
  PKGS=await api("/api/hw-packages");
  renderPkgs();
}
window.showPkg=async i=>{
  const p=PKGS[i];
  const rec=await api("/api/hw-packages/show?pkg="+encodeURIComponent(p.pkg));
  $("pkgpanel").innerHTML="";
  $("pkgdetail").innerHTML='<div class="panel"><h3>'+esc(rec.pkg)+"</h3>"+
    "<p>Status: "+statusBadge(rec.status)+
    " · Content SHA-256: <span class='hash'>"+esc(rec.content_sha256)+"</span>"+
    (rec.trial? " · Trial: "+esc(rec.trial.completeness)+"/5 completeness, "+esc(rec.trial.accuracy)+"/5 accuracy":" · No trial recorded")+
    (rec.override_reason? "<br>Override reason: "+esc(rec.override_reason):"")+
    "<br>Jobs: "+esc(jobsText(rec.jobs))+" · Created: "+esc(rec.created_at)+"</p>"+
    '<pre class="pkgtext">'+esc(rec.text||"")+"</pre></div>";
  $("pkgdetail").scrollIntoView({behavior:"smooth",block:"start"});
};
window.linkPanel=i=>{
  const p=PKGS[i];
  $("pkgdetail").innerHTML="";
  $("pkgpanel").innerHTML='<div class="panel"><h3>Student link — '+esc(p.pkg)+'</h3>'+
    '<p class="mut">Built for this open package from its Worker record and verified before it is shown: the record is fetched again and must still be open with the same content hash. The assignment label is the package name; no course information is typed. Paste the link into the Canvas assignment as it stands.</p>'+
    '<p><button onclick="makeLink('+i+')">Build and verify link</button> '+
    '<button class="secondary" onclick="closePanel()">Cancel</button></p>'+
    '<div id="linkout"></div></div>';
  $("pkgpanel").scrollIntoView({behavior:"smooth",block:"start"});
};
window.makeLink=async i=>{
  const p=PKGS[i];
  const r=await api("/api/hw-packages/link",{pkg:p.pkg});
  $("linkout").innerHTML='<label>The verified student link</label>'+
    '<input type="text" id="linktext" readonly value="'+esc(r.link)+'">'+
    '<p><button class="secondary" onclick="copyLink()">Copy link</button></p>';
};
window.copyLink=()=>{
  const el=$("linktext"); el.select();
  if(navigator.clipboard) navigator.clipboard.writeText(el.value);
  else document.execCommand("copy");
};
window.closePanel=()=>{ $("pkgpanel").innerHTML=""; };
$("refreshpkgs").onclick=()=>{ loadPkgs().catch(()=>{}); };
$("savetoken").onclick=async ()=>{
  const v=$("admin_token").value;
  if(!v){ $("tokenresult").textContent="Enter the token first — a blank field keeps the saved token."; return; }
  const st=await api("/api/hw-packages/token",{grading_admin_token:v});
  $("admin_token").value="";
  $("admintokenstate").textContent="— a token is saved";
  $("tokenresult").textContent="Saved.";
  if(st) await loadPkgs().catch(()=>{});
};
$("cleartoken").onclick=async ()=>{
  if(!confirm("Remove the saved grading admin token from this computer? Package management will stop until a token is saved again.")) return;
  await api("/api/hw-packages/token",{clear:true});
  $("admintokenstate").textContent="— no token saved yet";
  $("tokenresult").textContent="Removed.";
  PKGS=[]; renderPkgs();
};
async function init(){
  try{
    STATUS=await api("/api/status");
    $("workeraddr").textContent=STATUS.worker_base_url;
    $("admintokenstate").textContent=STATUS.admin_token_set?"— a token is saved":"— no token saved yet";
    if(STATUS.admin_token_set) await loadPkgs();
    else $("pkgdetail").innerHTML='<p class="mut">Save the grading admin token above and the packages on the Worker are listed here.</p>';
  }catch(e){ /* the error line above carries it */ }
}
init();
</script></body></html>
"""

# The page templates carry @@APP_VERSION@@ where the header
# shows the version; it is substituted here, once, from the
# single APP_VERSION constant (v63) — no page hard-codes a
# copy of the version string.
PAGE = PAGE.replace("@@APP_VERSION@@", APP_VERSION)
WALL_PAGE = WALL_PAGE.replace("@@APP_VERSION@@", APP_VERSION)
CLEANUP_PAGE = CLEANUP_PAGE.replace("@@APP_VERSION@@", APP_VERSION)
PACKAGES_PAGE = PACKAGES_PAGE.replace("@@APP_VERSION@@", APP_VERSION)

# ---------------------------------------------------------------- server

CLIENT_GONE = (BrokenPipeError, ConnectionResetError,
               ConnectionAbortedError)


class QuietServer(ThreadingHTTPServer):
    """A client that disconnects mid-response (closing the page,
    scrubbing a video) is routine; socketserver's default
    handle_error prints a full traceback for it in the console
    window. Keep those quiet and report everything else."""

    daemon_threads = True
    # The default listen backlog (5) drops connection bursts
    # — a wall of tiles fetching at once, a scrub's range
    # requests — and a dropped media connection leaves the
    # video waiting on a retry (v43).
    request_queue_size = 128

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], CLIENT_GONE):
            return
        super().handle_error(request, client_address)


class Handler(BaseHTTPRequestHandler):
    server_version = "TeacherAuditWeb/1.0"
    # Keep-alive (v43): every response this handler sends
    # carries a content-length, so connections can be reused
    # instead of one TCP connection per range fetch — a
    # scrubbing session issues hundreds of media requests,
    # and connection churn under a burst left videos waiting
    # on fresh connections while earlier ones were torn down.
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json",
              cache="no-store"):
        data = body if isinstance(body, bytes) else \
            (json.dumps(body) if ctype == "application/json"
             else body).encode("utf-8")
        try:
            self.send_response(code)
            self.send_header("content-type", ctype)
            self.send_header("cache-control", cache)
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError,
                ConnectionAbortedError):
            pass  # the browser went away mid-reply; nothing to fix

    def _serve_file(self, path, ctype="video/mp4"):
        """Serve a media file with HTTP Range support — video seeking
        (the wall's scrubbing) does not work without it. v78: the
        content type is a parameter so the keyframe stills (JPEG)
        are served through the same path."""
        if not path.exists() or not path.is_file():
            self._send(404, {"error": "file not found"})
            return
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        range_hdr = self.headers.get("Range") or ""
        m = re.match(r"bytes=(\d*)-(\d*)$", range_hdr.strip())
        if m:
            if m.group(1):
                start = int(m.group(1))
            if m.group(2):
                end = min(int(m.group(2)), size - 1)
            if not m.group(1) and m.group(2):
                start = max(0, size - int(m.group(2)))
            status = 206
        length = max(0, end - start + 1)
        # Open BEFORE the headers go out (v43 review): with
        # keep-alive, a failure after the headers are sent
        # leaves the declared body undelivered and corrupts
        # the connection for its next request; a failure
        # before them lets the caller's error reply stand.
        stream = open(path, "rb")
        self.send_response(status)
        self.send_header("content-type", ctype)
        self.send_header("accept-ranges", "bytes")
        self.send_header("content-length", str(length))
        if status == 206:
            self.send_header("content-range",
                             f"bytes {start}-{end}/{size}")
        try:
            self.end_headers()
        except (BrokenPipeError, ConnectionResetError,
                ConnectionAbortedError):
            stream.close()
            self.close_connection = True
            return
        with stream as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(1 << 20, remaining))
                if not chunk:
                    # The file shrank mid-serve (a re-download
                    # replaced it): the promised body cannot be
                    # delivered, so this connection must not be
                    # reused for another request.
                    self.close_connection = True
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError,
                        ConnectionAbortedError):
                    # The browser closed or re-sought the video
                    # mid-stream (scrubbing does this routinely).
                    # That is normal, not an error: stop quietly
                    # instead of printing a traceback in the console
                    # window (the teacher's report, 2026-11-08).
                    self.close_connection = True
                    return
                remaining -= len(chunk)

    @staticmethod
    def _authority_parts(value):
        # (hostname, port) of a Host or Origin authority, or
        # (None, None) when it does not parse. Parsing with a "//"
        # prefix makes urlparse treat the value as an authority:
        # userinfo is separated (127.0.0.1@evil.com names
        # evil.com), IPv6 brackets are handled, and the hostname
        # comes back lowercased.
        if not value:
            return None, None
        try:
            u = urllib.parse.urlparse("//" + value)
            return u.hostname, u.port
        except ValueError:
            return None, None

    def _guard_local(self):
        # v55: loopback binding alone does not stop a web page the
        # teacher visits from POSTing to this app (a cross-origin
        # "simple request" needs no preflight), nor a DNS-rebinding
        # host from reading it. Refuse any request whose Host is
        # not a loopback name, and any POST whose Origin (sent by
        # every browser POST) is not this app's own origin.
        # v56: the v55 test prefix-matched the raw Host header, so
        # 127.0.0.1.evil.com, localhost.evil.com, [::1]evil.com,
        # 127.0.0.1@evil.com and 127.0.0.100 all passed, and a
        # matching rebinding-shaped Host+Origin pair could POST
        # settings — the first half of a chain that points the app
        # at a forged Worker. The authority is now parsed and its
        # hostname compared exactly against the loopback names.
        # The Origin check applies on every method when an Origin
        # is sent (some GETs write files — the gradebook CSV is
        # saved before it is served), and it accepts any loopback
        # spelling: localhost and 127.0.0.1 are the same service,
        # and the v55 exact-string comparison refused the app's
        # own pages when the two spellings differed.
        host = self.headers.get("host") or ""
        hostname, host_port = self._authority_parts(host)
        if hostname not in ("127.0.0.1", "localhost", "::1"):
            self._send(403, {"error": "forbidden host"})
            return False
        origin = self.headers.get("origin")
        if origin:
            ou = urllib.parse.urlparse(origin)
            o_host, o_port = self._authority_parts(ou.netloc)
            if ou.scheme not in ("http", "https") \
                    or o_host not in ("127.0.0.1", "localhost", "::1") \
                    or (o_port is not None and host_port is not None
                        and o_port != host_port):
                self._send(403, {"error": "forbidden origin"})
                return False
        return True

    def _body(self):
        n = int(self.headers.get("content-length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def _cfg(self):
        return load_web_config()

    def do_GET(self):
        if not self._guard_local():
            return
        try:
            self._get()
        except Exception as e:  # noqa: BLE001 - surface to the page
            self._send(400, {"error": str(e) if isinstance(e, ValueError)
                             else f"{type(e).__name__}: {e}"})

    def _get(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        cfg = self._cfg()
        if u.path == "/":
            self._send(200, PAGE, "text/html; charset=utf-8",
                       cache="no-cache")
        elif u.path == "/wall":
            self._send(200, WALL_PAGE, "text/html; charset=utf-8",
                       cache="no-cache")
        elif u.path == "/cleanup":
            self._send(200, CLEANUP_PAGE, "text/html; charset=utf-8",
                       cache="no-cache")
        elif u.path == "/packages":
            self._send(200, PACKAGES_PAGE, "text/html; charset=utf-8",
                       cache="no-cache")
        elif u.path == "/api/hw-packages":
            self._send(200, hw_packages_list(cfg))
        elif u.path == "/api/hw-packages/show":
            self._send(200, hw_package_show(cfg, q["pkg"][0]))
        elif u.path == "/api/cleanup/inventory":
            self._send(200, cleanup_inventory(cfg))
        elif u.path == "/api/wall":
            self._send(200, {"students": wall_students(
                cfg, local_only=q.get("local") == ["1"])})
        elif u.path == "/api/wall/attempts":
            self._send(200, {"attempts": wall_attempts(
                cfg, (q.get("key") or [""])[0])})
        elif u.path == "/api/keyframes":
            self._send(200, kf_status(cfg, (q.get("video") or [""])[0]))
        elif u.path == "/api/keyframes/bulk":
            # v79: the main page's bulk keyframe panel —
            # candidate count and the run's progress/estimate.
            self._send(200, kf_bulk_status(cfg))
        elif u.path.startswith("/media/keyframes/"):
            parts = u.path.split("/")
            key = parts[3] if len(parts) > 3 else ""
            name = Path(urllib.parse.unquote(parts[4])).name \
                if len(parts) > 4 else ""
            if not re.fullmatch(r"[0-9a-f]{64}", key) or not name:
                self._send(404, {"error": "not found"})
            else:
                self._serve_file(_kf_cache_root(cfg) / key / name,
                                 "image/jpeg")
        elif u.path == "/api/redownload/status":
            self._send(200, redownload_status())
        elif u.path == "/api/marks":
            self._send(200, marks_store(cfg))
        elif u.path == "/api/marks.txt":
            data = marks_text(cfg).encode("utf-8")
            try:
                self.send_response(200)
                self.send_header("content-type",
                                 "text/plain; charset=utf-8")
                self.send_header("cache-control", "no-store")
                self.send_header("content-disposition",
                                 'attachment; filename="video-marks.txt"')
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except CLIENT_GONE:
                pass
        elif u.path.startswith("/media/demo/"):
            name = Path(urllib.parse.unquote(u.path)).name
            self._serve_file(demo_dir(cfg) / name)
        elif u.path.startswith("/media/local/"):
            name = Path(urllib.parse.unquote(u.path)).name
            self._serve_file(audit.data_dir(cfg) / "videos" / name)
        elif u.path == "/api/status":
            self._send(200, public_status(cfg))
        elif u.path == "/api/activity":
            try:
                since = int((q.get("since") or ["0"])[0])
            except ValueError:
                since = 0
            self._send(200, {"entries": activity_entries(since),
                             "running": AUTO_STATE["running"],
                             "auto": AUTO_STATE["summary"]})
        elif u.path == "/api/test-connection":
            self._send(200, test_connection(cfg))
        elif u.path == "/api/courses":
            if not cfg.get("canvas_token"):
                raise ValueError("no Canvas token saved yet (Setup step 1)")
            wanted = cfg.get("course_ids")
            explicit = {int(x) for x in wanted} \
                if isinstance(wanted, list) else None
            self._send(200, [
                {"id": c["id"], "name": c["name"],
                 "course_code": c.get("course_code"),
                 "workflow_state": c.get("workflow_state"),
                 "role": course_role(c),
                 "sandbox": course_sandbox(c),
                 "auto": course_auto(c),
                 "checked": (c["id"] in explicit)
                 if explicit is not None else course_auto(c)}
                for c in fetch_courses(cfg)])
        elif u.path == "/api/assignments":
            if not cfg.get("canvas_token"):
                raise ValueError("no Canvas token saved yet (Setup step 1)")
            self._send(200, fetch_assignments(
                cfg, int(q["course_id"][0])))
        elif u.path == "/api/submissions":
            self._send(200, submissions_view(
                cfg, local_only=q.get("local") == ["1"],
                attempts=q.get("attempts") == ["1"]))
        elif u.path == "/api/targets":
            if not cfg.get("canvas_token"):
                raise ValueError("no Canvas token saved yet (Setup step 1)")
            targets = scan_targets(cfg)
            counts = {}
            local_keys = {p["key"] for p in downloaded_packages(cfg)}
            for r in canvas_submission_index(cfg):
                if not r.get("complete"):
                    continue
                slot = counts.setdefault(
                    (r["course_id"], r["assignment_id"]),
                    {"submissions": 0, "pending": 0})
                slot["submissions"] += 1
                if r["key"] not in local_keys:
                    slot["pending"] += 1
            expected = expected_packages(cfg)
            rows = []
            for t in targets:
                slot = counts.get((t["course_id"], t["assignment_id"]))
                if not slot:
                    continue
                eff, src = effective_expected_package(
                    cfg, t["course_id"], t["assignment_id"])
                rows.append({
                    **t, **slot,
                    "stored_pkg": expected.get(
                        f"{t['course_id']}_{t['assignment_id']}"),
                    "expected_pkg": eff,
                    "expected_source": src})
            self._send(200, rows)
        elif u.path == "/api/package":
            self._send(200, package_detail(cfg, q["user_id"][0]))
        elif u.path == "/api/gradebook/preview":
            self._send(200, build_gradebook_rows(
                cfg, int(q["course_id"][0]), int(q["assignment_id"][0])))
        elif u.path == "/api/gradebook.csv":
            built = build_gradebook_rows(
                cfg, int(q["course_id"][0]), int(q["assignment_id"][0]))
            text = gradebook_csv_text(built)
            out_dir = audit.data_dir(cfg) / "gradebook"
            out_dir.mkdir(exist_ok=True)
            fname = (f"Grades-{q['course_id'][0]}"
                     f"-{q['assignment_id'][0]}.csv")
            (out_dir / fname).write_text(text, encoding="utf-8")
            data = text.encode("utf-8")
            try:
                self.send_response(200)
                self.send_header("content-type", "text/csv; charset=utf-8")
                self.send_header("content-disposition",
                                 f'attachment; filename="{fname}"')
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except CLIENT_GONE:
                pass
        elif u.path == "/api/gradebook-course.zip":
            data, fname, _n = gradebook_course_zip(
                cfg, int(q["course_id"][0]))
            try:
                self.send_response(200)
                self.send_header("content-type", "application/zip")
                self.send_header("content-disposition",
                                 f'attachment; filename="{fname}"')
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except CLIENT_GONE:
                pass
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):
        if not self._guard_local():
            return
        try:
            self._post()
        except Exception as e:  # noqa: BLE001
            self._send(400, {"error": str(e) if isinstance(e, ValueError)
                             else f"{type(e).__name__}: {e}"})

    def _post(self):
        u = urllib.parse.urlparse(self.path)
        body = self._body()
        cfg = self._cfg()
        if u.path == "/api/keyframes/detect":
            # v78: start (or report) background keyframe
            # detection for one downloaded video. v79: a
            # priority job on the shared queue.
            self._send(200, kf_start(cfg, body.get("video")))
        elif u.path == "/api/keyframes/bulk":
            # v79: start a bulk detection run over the
            # downloaded videos that lack keyframes.
            self._send(200, kf_bulk_start(cfg))
        elif u.path == "/api/browser-note":
            # v69: the wall page reports the browser it is
            # running in, once per load, so the Activity log
            # names the browser behind any wall report — the
            # teacher should not have to say it.
            ua = str(body.get("ua") or "")[:200]
            if ua:
                log_activity("system", "video wall opened in "
                                       + ua)
            self._send(200, {"noted": bool(ua)})
        elif u.path == "/api/settings":
            old_token = cfg.get("canvas_token") or ""
            for k in ("canvas_base_url", "worker_base_url"):
                if body.get(k):
                    cfg[k] = _setting_url(body[k], k)
            if body.get("canvas_token"):
                if not isinstance(body["canvas_token"], str):
                    raise ValueError("the Canvas token must be text")
                cfg["canvas_token"] = body["canvas_token"]
            for k in ("course_id", "assignment_id"):
                if body.get(k) is not None:
                    cfg[k] = _whole_number(body[k], k, 0, 999999999999)
            if body.get("appeal_period_passed") is not None:
                cfg["appeal_period_passed"] = _setting_bool(
                    body["appeal_period_passed"], "appeal_period_passed")
            courses_changed = False
            if body.get("courses_auto") is not None and _setting_bool(
                    body["courses_auto"], "courses_auto"):
                if isinstance(cfg.get("course_ids"), list):
                    courses_changed = True
                cfg.pop("course_ids", None)
            elif isinstance(body.get("course_ids"), list):
                new_ids = sorted({_whole_number(x, "course_ids",
                                                0, 999999999999)
                                  for x in body["course_ids"]})
                if cfg.get("course_ids") != new_ids:
                    courses_changed = True
                cfg["course_ids"] = new_ids
            cfg.setdefault("worker_base_url", DEFAULTS["worker_base_url"])
            save_web_config(cfg)
            # The automated work starts as soon as a Canvas token is
            # available: a newly saved (or changed) token kicks a
            # pass immediately instead of waiting up to 10 minutes
            # for the periodic one. There is no course/assignment
            # selection to wait for — the pass scans them all.
            if cfg.get("canvas_token") \
                    and cfg["canvas_token"] != old_token:
                kick_auto("Canvas token saved")
            elif courses_changed and cfg.get("canvas_token"):
                # A newly checked course may hold packages the last
                # pass never looked for; scan again now. The scan
                # cache is dropped so the new selection takes effect.
                with _SCAN_LOCK:
                    _SCAN["targets"] = []
                    _SCAN["at"] = 0.0
                    _SCAN["subs"] = {}
                kick_auto("course selection changed")
            self._send(200, public_status(cfg))
        elif u.path == "/api/hw-packages/token":
            if body.get("clear"):
                cfg["grading_admin_token"] = ""
            elif body.get("grading_admin_token"):
                if not isinstance(body["grading_admin_token"], str):
                    raise ValueError("the admin token must be text")
                cfg["grading_admin_token"] = body["grading_admin_token"]
            else:
                raise ValueError(
                    "a blank field keeps the saved token — enter the "
                    "admin token to save it, or Remove to clear it")
            save_web_config(cfg)
            log_activity("system", "grading admin token "
                                   + ("removed" if body.get("clear")
                                      else "saved")
                                   + " (Packages page)")
            self._send(200, public_status(cfg))
        elif u.path == "/api/hw-packages/link":
            self._send(200, hw_package_link(
                cfg, body.get("pkg"), body.get("course"),
                body.get("asg"), page_base=body.get("page_base")))
        elif u.path == "/api/test-connection":
            self._send(200, test_connection(cfg))
        elif u.path == "/api/download":
            require_canvas(cfg)
            log_activity("download", "Check Canvas started — all "
                                     "scanned courses (manual)")
            records = []
            counts = {"new": 0, "changed": 0,
                      "unchanged": 0, "errors": 0}
            known_keys = _download_state_keys(cfg)
            for t in scan_targets(cfg, force=True):
                target_records = download_target(
                    cfg, t, force=bool(body.get("force")))
                records.extend(target_records)
                target_counts = _classify_download_records(
                    target_records, known_keys,
                    f"{t['course_id']}:{t['assignment_id']}")
                for kind in counts:
                    counts[kind] += target_counts[kind]
            outcome_line = _check_canvas_line(counts)
            log_activity("download", outcome_line)
            self._send(200, {
                "downloaded": counts["new"] + counts["changed"],
                "new": counts["new"],
                "changed": counts["changed"],
                "unchanged": counts["unchanged"],
                "outcome": outcome_line,
                "skipped": sum(1 for r in records if r.get("skipped")),
                "errors": counts["errors"],
                "total": len(records)})
        elif u.path == "/api/check-all":
            require_canvas(cfg)
            # v36: the manual button forces a full re-check (its
            # established meaning); {"force": false} asks for the
            # incremental pass the automatic work uses.
            force = bool(body.get("force", True))
            log_activity("check", "manual integrity checks started"
                                  + ("" if force else " (incremental)"))
            if force:
                store = run_checks(cfg, force=True)
                # Canonical totals count submissions only; previous
                # attempts (v35, "<unit>::a<n>" keys) are reported
                # separately so the headline never mixes the two.
                canon = [e for k, e in store.items() if "::a" not in k]
                atts = [e for k, e in store.items() if "::a" in k]
                self._send(200, {
                    "checked": sum(1 for e in canon
                                   if "error" not in e),
                    "errors": sum(1 for e in canon if "error" in e),
                    "total": len(canon),
                    "attempt_checked": sum(1 for e in atts
                                           if "error" not in e),
                    "attempt_errors": sum(1 for e in atts
                                          if "error" in e),
                    "attempt_total": len(atts)})
            else:
                # v36: an incremental run reports what the call
                # itself did — skipped packages are not counted
                # as checked.
                stats = {}
                run_checks(cfg, force=False, stats=stats)
                self._send(200, stats)
        elif u.path == "/api/export":
            require_canvas(cfg)
            state = read_json_file(
                _state_file(cfg, "download-state.json"), {})
            pkgs = []
            names = {r["key"]: r.get("user_name")
                     for r in canvas_submission_index(cfg)}
            for p in downloaded_packages(cfg):
                skey = (f"{p['course_id']}:{p['assignment_id']}"
                        f":{p['user_id']}") if p["course_id"] \
                    else p["user_id"]
                pkgs.append({**p, "user_name": names.get(p["key"]),
                             "submitted_at": (state.get(skey) or {})
                             .get("submitted_at")})
            out = audit.export_coded(pkgs, cfg)
            self._send(200, {"count": len(out["exports"]),
                             "export_dir": out["export_dir"]})
        elif u.path == "/api/youtube-check":
            require_canvas(cfg)
            want = str(body.get("id") or body.get("user_id") or "")
            pkg = next(p for p in downloaded_packages(cfg)
                       if p["key"] == want or p["user_id"] == want)
            parsed = audit.parse_package(
                Path(pkg["html_path"]).read_text(encoding="utf-8"))
            res = audit.youtube_cross_check(
                pkg["audio_path"],
                youtube_video_file(cfg, pkg["key"], pkg["user_id"]), parsed, cfg)
            store = results_store(cfg)
            entry = store_get(store, pkg["key"], pkg["user_id"]) or {}
            entry["youtube"] = res
            if entry.get("check_inputs") and not entry.get("error"):
                # v36: this entry was fully checked before, and its
                # acoustic part has just been recomputed against the
                # current inputs — refresh its fingerprint so the
                # next incremental pass does not redo the acoustic
                # part it just did. Two guards: an entry with no
                # fingerprint (a YouTube-only shell for an unchecked
                # package) is never stamped here — it is still owed
                # a full check; and the refresh applies only when
                # the inputs that moved since the full check are
                # the acoustic ones (video, and — since
                # v37 — the acoustic tooling) — if the
                # package itself or the Worker changed, the stored
                # integrity results belong to the old inputs and
                # the package is still owed its full check.
                # v38: the difference is judged as _check_mode
                # judges it — a pre-v38 fingerprint's missing
                # schema entry is not a moved input, and media
                # signatures that moved only in form (the stored
                # ZIP hash and HTML hash still pin the same
                # package content) are acoustic-side moves.
                # v75: a current-form media signature that
                # moved is a content move, not a form move —
                # an audio or ZIP change is not acoustic-side,
                # so this refresh never stamps the stale
                # integrity verdict as current across one.
                dl_state = read_json_file(
                    _state_file(cfg, "download-state.json"), {})
                current = _package_check_inputs(cfg, pkg, dl_state)
                stored = entry["check_inputs"]
                _diff, _media_only, acoustic_side = \
                    _classify_check_diff(stored, current)
                if acoustic_side:
                    entry["check_inputs"] = current
            store[pkg["key"]] = entry
            write_json_atomic(_state_file(cfg, "audit-results.json"),
                              store)
            self._send(200, res)
        elif u.path == "/api/examined":
            uid = str(body.get("id") or body.get("user_id") or "")
            if not uid:
                raise ValueError("a student id is required")
            store = set_examined(cfg, uid, bool(body.get("examined")),
                                 via=str(body.get("via") or "manual"))
            self._send(200, {"examined": uid in store})
        elif u.path == "/api/expected-package":
            cid = str(body.get("course_id") or "")
            aid = str(body.get("assignment_id") or "")
            if not cid or not aid:
                raise ValueError("a course and assignment are required")
            # The selector sends a "name vN" choice; an empty
            # value (or the retired "__auto__") clears back to
            # the majority default (v53).
            raw = str(body.get("pkg") or "").strip()
            pkg = raw if raw and raw != "__auto__" else None
            save_expected_package(cfg, cid, aid, pkg)
            eff, src = effective_expected_package(cfg, cid, aid)
            self._send(200, {"stored_pkg": pkg,
                             "expected_pkg": eff,
                             "expected_source": src})
        elif u.path == "/api/final-grade":
            uid = str(body["user_id"])
            _split = _split_unit_key(uid)
            if _split:
                _exp = effective_expected_package(
                    cfg, _split[0], _split[1])[0]
                if _exp:
                    _pkg = submission_pkg(
                        cfg, uid, _split[2],
                        store_get(results_store(cfg), uid, _split[2]))
                    if pkg_mismatch(_exp, _pkg):
                        raise ValueError(
                            f"package mismatch — this submission was "
                            f"graded under {_pkg}; this assignment "
                            f"expects {_exp}, so no final grade is "
                            "accepted for it here")
            if body.get("score") is not None:
                score = _whole_number(body["score"], "the final grade",
                                      0, 10)
            else:  # earlier pair shape, kept for compatibility
                score = _whole_number(body["completeness"],
                                      "completeness", 0, 5) \
                    + _whole_number(body["accuracy"], "accuracy", 0, 5)
            finals = finals_store(cfg)
            finals[uid] = {"score": score, "source": "teacher",
                           "updated": datetime.now(timezone.utc).isoformat()}
            _state_file(cfg, "final-grades.json").write_text(
                json.dumps(finals, indent=2), encoding="utf-8")
            self._send(200, {"saved": uid})
        elif u.path == "/api/marks":
            sid = str(body.get("id") or "")
            if not sid:
                raise ValueError("a student id is required")
            t = float(body["t"])
            dur = float(body.get("duration_s") or 0)
            store = marks_store(cfg)
            entry = store.setdefault(sid, {
                "name": body.get("name") or sid,
                "email": body.get("email") or "", "marks": []})
            entry["name"] = body.get("name") or entry["name"]
            entry["email"] = body.get("email") or entry.get("email") or ""
            entry["marks"].append({
                "t": round(t, 2),
                "note": str(body.get("note") or "").strip()})
            entry["marks"].sort(key=lambda m: m["t"])
            save_marks(cfg, store)
            self._send(200, store)
        elif u.path == "/api/marks/note":
            sid = str(body.get("id") or "")
            t = float(body["t"])
            store = marks_store(cfg)
            changed = False
            for m in (store.get(sid) or {}).get("marks") or []:
                if abs(m["t"] - t) <= 0.01:
                    m["note"] = str(body.get("note") or "").strip()
                    changed = True
            if not changed:
                raise ValueError("no mark at that time for that student")
            save_marks(cfg, store)
            self._send(200, store)
        elif u.path == "/api/marks/delete":
            sid = str(body.get("id") or "")
            t = float(body["t"])
            store = marks_store(cfg)
            if sid in store:
                store[sid]["marks"] = [
                    m for m in store[sid]["marks"]
                    if abs(m["t"] - t) > 0.01]
                if not store[sid]["marks"]:
                    del store[sid]
                save_marks(cfg, store)
            self._send(200, store)
        elif u.path == "/api/redownload-estimate":
            require_canvas(cfg)
            self._send(200, redownload_estimate(cfg, body))
        elif u.path == "/api/redownload":
            require_canvas(cfg)
            self._send(200, start_redownload(cfg, body))
        elif u.path == "/api/wall/attempts/fetch":
            require_canvas(cfg)
            self._send(200, {"attempts": fetch_unit_attempts(
                cfg, str(body.get("key") or ""))})
        elif u.path == "/api/videos/download":
            sid = str(body.get("id") or "")
            if "::a" in sid:
                # A previous attempt's tile (v32): its video file is
                # named for the attempt, and its YouTube link comes
                # from that attempt's own package.
                ukey, _, anum = sid.partition("::a")
                student = next((s for s in wall_attempts(cfg, ukey)
                                if s["id"] == sid), None)
                if not student:
                    raise ValueError("unknown attempt id")
                if student.get("downloaded"):
                    self._send(200, {"already": True})
                elif not student.get("youtube"):
                    raise ValueError(
                        "that attempt has no YouTube link")
                else:
                    log_activity("video", "video download started — "
                                          f"{student['name']} "
                                          f"(attempt {anum})")
                    res = download_youtube_medium(
                        cfg, f"{ukey}-attempt-{anum}",
                        student["youtube"])
                    log_activity("video", "video downloaded — "
                                          f"{student['name']} "
                                          f"(attempt {anum})")
                    self._send(200, res)
                return
            student = next((s for s in wall_students(cfg)
                            if s["id"] == sid), None)
            if not student:
                raise ValueError("unknown student id")
            if student["source"] == "demo" or student.get("downloaded"):
                self._send(200, {"already": True})
            elif not student.get("youtube"):
                raise ValueError("that submission has no YouTube link")
            else:
                log_activity("video", "video download started — "
                                      f"{student['name']}")
                res = download_youtube_medium(cfg, sid, student["youtube"])
                log_activity("video", "video downloaded — "
                                      f"{student['name']}")
                self._send(200, res)
        elif u.path == "/api/demos/generate":
            started = start_demo_generation(cfg)
            self._send(200, {"started": started,
                             "already_running": not started})
        elif u.path == "/api/demos/remove":
            self._send(200, {"removed": remove_demo_examples(cfg)})
        elif u.path == "/api/cleanup/delete":
            self._send(200, selective_cleanup(
                cfg, [str(k) for k in body.get("keys") or []],
                include_exports=bool(body.get("exports")),
                include_watermark=bool(body.get("watermark")),
                loose_videos=[str(n)
                              for n in body.get("loose_videos") or []]))
        elif u.path == "/api/cleanup":
            try:
                removed = audit.cleanup(cfg, confirm=bool(body.get("confirm")))
            except SystemExit as e:  # audit.cleanup refuses via SystemExit
                raise ValueError(str(e)) from e
            self._send(200, {"removed": len(removed), "count": len(removed)})
        else:
            self._send(404, {"error": "not found"})


def canvas_submission_index(cfg):
    """Lightweight submission list (names and states) across every
    scanned course/assignment, for the views; empty when Canvas
    cannot be reached or is not configured. Each row carries its
    unit key and whether the attempt holds the submission ZIP."""
    if not cfg.get("canvas_token"):
        return []
    out = []
    targets = scan_targets(cfg)
    prefetch_submissions(cfg, targets)
    for t in targets:
        try:
            subs = scan_submissions(cfg, t)
        except Exception:  # noqa: BLE001 - the view degrades per target
            continue
        for sub in subs:
            user = sub.get("user") or {}
            uid = str(sub.get("user_id") or user.get("id") or "")
            if not uid:
                continue
            atts = sub.get("attachments") or []
            complete = any(a["filename"].lower().endswith(".zip")
                           for a in atts)
            out.append({
                "user_id": uid,
                "key": unit_key(t["course_id"], t["assignment_id"], uid),
                "course_id": t["course_id"],
                "course_name": t.get("course_name"),
                "assignment_id": t["assignment_id"],
                "assignment_name": t.get("assignment_name"),
                "user_name": user.get("name"),
                "workflow_state": sub.get("workflow_state"),
                "attempt": sub.get("attempt"),
                "submitted_at": sub.get("submitted_at"),
                "grade": sub.get("grade"),
                "complete": complete})
    if out:
        try:
            update_package_index(cfg, out)
        except Exception:  # noqa: BLE001 - the index is a cache
            pass
    return out


def _package_grades(pkg):
    """Grades carried inside a downloaded package's grading section
    (shown in the list without waiting for the integrity checks)."""
    try:
        parsed = audit.parse_package(
            Path(pkg["html_path"]).read_text(encoding="utf-8"))
        return parsed["grading_grades"] or parsed["summary_grades"] or {}
    except Exception:  # noqa: BLE001
        return {}


def _package_pkg(pkg):
    """The prompt package a downloaded package was graded under,
    from its signed verification section (shown in the list and
    on the wall without waiting for the integrity checks, v50)."""
    try:
        parsed = audit.parse_package(
            Path(pkg["html_path"]).read_text(encoding="utf-8"))
        return parsed["verification"].get("pkg")
    except Exception:  # noqa: BLE001
        return None


def submissions_view(cfg, local_only=False, attempts=False):
    """Rows for the submissions table. With local_only=True (v31)
    no Canvas call is made at all: the rows are the downloaded
    packages only, with names, labels and dates from the local
    package index — the prefill the page paints before the live
    view lands. The full view is unchanged.

    With attempts=True (v33, the table's Include-previous mode)
    each downloaded row also carries its previous attempts ON
    DISK — attempt number, submitted date and that package's own
    signed grades, parsed by wall_attempts so the table and the
    wall can never disagree — plus attempts_missing: how many of
    the unit's earlier Canvas attempts are not on disk and still
    downloadable. v34 splits the rest of the not-on-disk count
    into attempts_not_format (known locally, from the redownload
    tool's recorded history walks in attempt-formats.json, to
    have held no ZIP) and attempts_rejected (a rejected mark in
    download-state.json), so the table's note can say why an
    attempt can never arrive. Both read local records only — the
    table load never fetches. Attempt data is disk-local, so it
    is attached in local mode too and the prefill shows the
    attempt rows at once. The default load (attempts=False) pays
    none of this cost."""
    checks = results_store(cfg)
    finals = finals_store(cfg)
    examined = examined_store(cfg)
    local = {p["key"]: p for p in downloaded_packages(cfg)}
    pkg_grades = {}
    pkg_names = {}

    def grades_of(key):
        # Package grades are parsed on demand, only for rows with
        # no stored check result — the full view used to parse
        # every package's HTML even when a check already held the
        # grades.
        if key not in pkg_grades:
            pkg_grades[key] = _package_grades(local[key]) \
                if key in local else {}
        return pkg_grades[key]

    def pkg_of(key):
        # The prompt package of a row with no stored check (v50),
        # parsed on demand and cached like the grades above.
        if key not in pkg_names:
            pkg_names[key] = _package_pkg(local[key]) \
                if key in local else None
        return pkg_names[key]

    targets = {}
    if not local_only and cfg.get("canvas_token"):
        targets = {(t["course_id"], t["assignment_id"]): t
                   for t in scan_targets(cfg)}
    index = package_index(cfg)

    def extra(key, uid):
        check = store_get(checks, key, uid)
        student = grades_total((check or {}).get("estimated_grades")) \
            if check else None
        if student is None:
            student = grades_total(grades_of(key))
        _split = _split_unit_key(key)
        _exp = effective_expected_package(cfg, _split[0],
                                          _split[1])[0] \
            if _split else None
        _pkg = (check or {}).get("pkg") or pkg_of(key)
        return {"check": check,
                "pkg": _pkg,
                "expected_pkg": _exp,
                "pkg_mismatch": pkg_mismatch(_exp, _pkg),
                "student_score": student,
                "examined": store_has(examined, key, uid),
                "final_score": final_score(store_get(finals, key, uid)),
                "suggested_score": suggested_score(check)}

    rows = []
    seen = set()
    if not local_only:
        for s in canvas_submission_index(cfg):
            if not s.get("complete"):
                # Only submissions that meet the ZIP requirement are
                # considered; every other submission (ordinary homework
                # files, quizzes, v1 two-file uploads) is ignored
                # entirely — no row, no download, no log line.
                continue
            key = s["key"]
            seen.add(key)
            rows.append({**s, "id": key, "downloaded": key in local,
                         **extra(key, s["user_id"])})
    for key, p in local.items():
        if key not in seen:
            t = targets.get((p["course_id"], p["assignment_id"])) or {}
            ix = index.get(key) or {}
            rows.append({"user_id": p["user_id"], "id": key, "key": key,
                         "course_id": p["course_id"],
                         "course_name": t.get("course_name")
                         or ix.get("course_name"),
                         "assignment_id": p["assignment_id"],
                         "assignment_name": t.get("assignment_name")
                         or ix.get("assignment_name"),
                         "user_name": ix.get("user_name"),
                         "workflow_state": None, "attempt": None,
                         "submitted_at": ix.get("submitted_at"),
                         "downloaded": True, **extra(key, p["user_id"])})
    if attempts:
        fmt_map = read_json_file(
            _state_file(cfg, "attempt-formats.json"), {})
        dl_state = read_json_file(
            _state_file(cfg, "download-state.json"), {})
        for r in rows:
            r["attempts"] = []
            r["attempts_missing"] = 0
            r["attempts_not_format"] = 0
            r["attempts_rejected"] = 0
            if not r.get("downloaded"):
                continue
            arows = wall_attempts(cfg, r["id"])
            prev = [a for a in arows if not a["is_current"]]
            cur_no = next((a["attempt_no"] for a in arows
                           if a["is_current"]), None)
            total = r.get("attempt") or cur_no
            r["attempts"] = [{
                "id": a["id"], "attempt_no": a["attempt_no"],
                "submitted_at": a["submitted_at"],
                "score": a["score"],
                "completeness": a["completeness"],
                "accuracy": a["accuracy"],
                "check": a.get("check"),
                "pkg": a.get("pkg"),
                "expected_pkg": r.get("expected_pkg"),
                "pkg_mismatch": pkg_mismatch(
                    r.get("expected_pkg"), a.get("pkg")),
                "integrity": a.get("integrity")} for a in prev]
            if total:
                on_disk = {a["attempt_no"] for a in prev}
                known = fmt_map.get(r["id"]) or {}
                r["attempts_not_format"] = sum(
                    1 for n in known
                    if isinstance(n, str) and n.isdigit()
                    and int(n) < total and int(n) not in on_disk)
                split = _split_unit_key(r["id"])
                if split:
                    prefix = (f"{split[0]}:{split[1]}:{split[2]}"
                              ":attempt-")
                    r["attempts_rejected"] = sum(
                        1 for k, v in dl_state.items()
                        if k.startswith(prefix)
                        and isinstance(v, dict) and v.get("rejected")
                        and str(v.get("attempt")).isdigit()
                        and int(v["attempt"]) < total
                        and int(v["attempt"]) not in on_disk)
                r["attempts_missing"] = max(
                    0, (total - 1) - len(prev)
                    - r["attempts_not_format"]
                    - r["attempts_rejected"])
    # Unexamined first (the teacher's queue), then by name.
    rows.sort(key=lambda r: (1 if r.get("examined") else 0,
                             (r.get("user_name") or r["user_id"]).lower()))
    return rows


def package_detail(cfg, user_id):
    pkg = next((p for p in downloaded_packages(cfg)
                if p["key"] == str(user_id)
                or p["user_id"] == str(user_id)), None)
    if not pkg:
        raise ValueError("package not downloaded for that student")
    parsed = audit.parse_package(
        Path(pkg["html_path"]).read_text(encoding="utf-8"))
    names = {r["key"]: r.get("user_name")
             for r in canvas_submission_index(cfg)}
    return {"student": names.get(pkg["key"]),
            "verification": parsed["verification"],
            "grades": parsed["grading_grades"] or parsed["summary_grades"],
            "transcript": "\n".join(parsed["transcript_lines"])}


def _chrome_executable():
    """The Chrome executable on Windows, or None (v69).

    The App Paths registry entries (per-user first, then
    machine-wide) name the install the user actually has;
    the standard install paths are the fallback. None on a
    non-Windows platform or when Chrome is not installed."""
    if sys.platform != "win32":
        return None
    try:
        import winreg
        for hive in (winreg.HKEY_CURRENT_USER,
                     winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(
                        hive,
                        r"Software\Microsoft\Windows\CurrentVersion"
                        r"\App Paths\chrome.exe") as key:
                    path = winreg.QueryValue(key, None)
                if path and Path(path).exists():
                    return str(path)
            except OSError:
                continue
    except ImportError:
        pass
    for base in (os.environ.get("ProgramFiles"),
                 os.environ.get("ProgramFiles(x86)"),
                 os.environ.get("LocalAppData")):
        if base:
            cand = Path(base) / "Google" / "Chrome" \
                / "Application" / "chrome.exe"
            if cand.exists():
                return str(cand)
    return None


def _open_app_browser(url, chrome_fn=None, launch=None,
                      fallback=None):
    """Open the app's page for the teacher (v69).

    Chrome, when it is installed, with a dedicated profile
    stored in the app folder (browser-profile beside this
    file): the teacher's default browser is Firefox, under
    which the video wall degraded over a session of
    sustained many-tile playback, and a dedicated profile
    also keeps the teacher's own profile — its extensions
    and settings — out of the app window. With no Chrome
    installed, or if starting it fails, the default
    browser opens the page, as before v69. Returns which
    browser was used ("chrome" or "default"). The resolver,
    launcher and fallback are injectable for tests."""
    chrome_fn = chrome_fn or _chrome_executable
    launch = launch or subprocess.Popen
    fallback = fallback or webbrowser.open
    chrome = None
    try:
        chrome = chrome_fn()
    except Exception:  # noqa: BLE001 - fall back, never block
        chrome = None
    if chrome:
        try:
            profile = HERE / "browser-profile"
            profile.mkdir(exist_ok=True)
            launch([chrome, f"--user-data-dir={profile}",
                    "--no-first-run", url])
            return "chrome"
        except Exception:  # noqa: BLE001 - fall back below
            pass
    fallback(url)
    return "default"


def _open_browser_when_ready(port, open_fn=None, timeout_s=30.0):
    """Open the browser only once the server answers (v37).

    Before v37 the launchers (run-web.bat, run-web-portable.bat)
    opened the browser before starting this program, so the
    browser landed on a port nothing was listening on yet and
    showed a cannot-connect error while the app was still
    starting. Polls /api/status until it answers 200, then opens
    the page; gives up after timeout_s and logs it — the app
    itself keeps running either way. Runs in a daemon thread
    started by main(); never called on import or by the tests.
    open_fn is injectable for tests; the default opener prefers
    Chrome with a dedicated profile (v69, _open_app_browser)."""
    open_fn = open_fn or _open_app_browser
    url = f"http://127.0.0.1:{port}/"
    probe = f"http://127.0.0.1:{port}/api/status"
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(probe, timeout=2) as resp:
                if resp.status == 200:
                    open_fn(url)
                    return True
        except Exception:  # noqa: BLE001 - not ready yet; keep waiting
            pass
        time.sleep(0.25)
    log_activity("system", "browser was not opened automatically — "
                           "the app did not answer within "
                           f"{int(timeout_s)} s; open {url} by hand")
    return False


def main(argv=None):
    ap = argparse.ArgumentParser(prog="web.py",
                                 description="Teacher audit web front end")
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--no-browser", action="store_true",
                    help="do not open the browser once the app is ready")
    args = ap.parse_args(argv)
    srv = QuietServer(("127.0.0.1", args.port), Handler)
    print(f"Teacher Audit web app: http://127.0.0.1:{args.port}")
    print(f"Config: {CONFIG_PATH}")
    _cfg0 = load_web_config()
    log_activity("system", "app started — automatic work "
                 + ("resumes now (a Canvas token is saved)"
                    if _cfg0.get("canvas_token") else
                    "starts as soon as a Canvas token is saved"))
    threading.Thread(target=ytdlp_update_check, daemon=True).start()
    threading.Thread(target=auto_loop, daemon=True).start()
    if not args.no_browser:
        threading.Thread(target=_open_browser_when_ready,
                         args=(args.port,), daemon=True).start()
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
