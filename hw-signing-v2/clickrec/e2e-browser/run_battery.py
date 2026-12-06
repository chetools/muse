#!/usr/bin/env python3
"""Browser-level scenario battery for the combined ClickRec app.

Drives the *production build* (../dist) in headless Chromium with fake
media devices, through complete student workflows, and asserts on
observable outcomes: DOM state, the exact files in the folder the app
wrote to, project.json contents, and media tracks (ffprobe).

The folder problem: showDirectoryPicker cannot be automated, so it is
stubbed at page level (picker_stub.js) to return a REAL
FileSystemDirectoryHandle backed by OPFS. The app's own storage code —
sink tiers, project store, atomic saves, IndexedDB handle persistence
and restore — runs unmodified against Chromium's genuine handle
implementation. Only the native dialog itself is replaced.

Run:
    cd hw-signing-v2/clickrec
    npm run build
    python3 e2e-browser/run_battery.py [--no-build] [--only S3,S8]

Requires: python3 + playwright (pip install playwright; playwright
install chromium). Output: e2e-browser/output/<run-id>/ with
report.md, results.json, the Edit-panel screenshot, and a screenshot
per failed scenario.
"""

from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import os
import re
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP_DIR = HERE.parent
DIST_DIR = APP_DIR / "dist"
PICKER_STUB = (HERE / "picker_stub.js").read_text()

FAKE_MEDIA_ARGS = [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--no-sandbox",
]

CHOOSE_REASON = "Choose the folder for this homework before recording"

# ---------------------------------------------------------------------------
# In-page folder helpers (executed in the app page; OPFS root is the
# parent of every stub-picked folder).
# ---------------------------------------------------------------------------

JS_LIST_FOLDER = r"""
async (folderName) => {
  const root = await navigator.storage.getDirectory();
  const out = {};
  let dir;
  try { dir = await root.getDirectoryHandle(folderName); }
  catch { return out; }
  async function walk(d, prefix) {
    for await (const [name, handle] of d.entries()) {
      const p = prefix + name;
      try {
        if (handle.kind === 'file') {
          const f = await handle.getFile();
          out[p] = f.size;
        } else { await walk(handle, p + '/'); }
      } catch { /* entry replaced/removed mid-walk (atomic saves); skip */ }
    }
  }
  await walk(dir, '');
  return out;
}
"""

JS_READ_TEXT = r"""
async ([folderName, fileName]) => {
  const root = await navigator.storage.getDirectory();
  const d = await root.getDirectoryHandle(folderName);
  const fh = await d.getFileHandle(fileName);
  const f = await fh.getFile();
  return await f.text();
}
"""

JS_READ_B64 = r"""
async ([folderName, fileName]) => {
  const root = await navigator.storage.getDirectory();
  const parts = fileName.split('/');
  let d = await root.getDirectoryHandle(folderName);
  for (let i = 0; i < parts.length - 1; i++) d = await d.getDirectoryHandle(parts[i]);
  const fh = await d.getFileHandle(parts[parts.length - 1]);
  const f = await fh.getFile();
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < buf.length; i += CH) {
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
  }
  return btoa(bin);
}
"""

JS_AAC_SUPPORTED = r"""
async () => {
  try {
    const s = await AudioEncoder.isConfigSupported(
      {codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 1});
    return Boolean(s.supported);
  } catch { return false; }
}
"""

# Raw capture probe: records 1.5 s straight from the fake devices with
# MediaRecorder and returns the WebM as base64, so the battery can
# ffprobe whether the capture side of this browser carries audio at
# all (used only when the browser cannot encode AAC — see
# assert_audio_pipeline).
JS_RAW_CAPTURE_B64 = r"""
async () => {
  const stream = await navigator.mediaDevices.getUserMedia({audio: true, video: true});
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, {mimeType: mime});
  const chunks = [];
  rec.ondataavailable = e => chunks.push(e.data);
  const done = new Promise(r => rec.onstop = r);
  rec.start(250);
  await new Promise(r => setTimeout(r, 1500));
  rec.stop();
  await done;
  stream.getTracks().forEach(t => t.stop());
  const blob = new Blob(chunks, {type: mime});
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}
"""

JS_WAVEFORM_AMBER = r"""
() => {
  const c = document.querySelector('[data-testid="audio-waveform"]');
  if (!c) return -1;
  const ctx = c.getContext('2d');
  const img = ctx.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < img.length; i += 4) {
    const r = img[i], g = img[i + 1], b = img[i + 2];
    if (r > 180 && g > 100 && g < 200 && b < 110) n++;
  }
  return n;
}
"""


def ffprobe_tracks(data: bytes, suffix: str = ".mp4") -> list[str]:
    import tempfile
    fd, name = tempfile.mkstemp(suffix=suffix)
    p = Path(name)
    p.write_bytes(data)
    out = subprocess.run(
        ["ffprobe", "-v", "quiet", "-show_entries", "stream=codec_type,codec_name",
         "-of", "json", str(p)],
        capture_output=True, text=True, timeout=60,
    )
    info = json.loads(out.stdout or "{}")
    return [f"{s.get('codec_type')}:{s.get('codec_name')}" for s in info.get("streams", [])]


class Failure(AssertionError):
    pass


def check(cond, msg):
    if not cond:
        raise Failure(msg)


class Ctx:
    """One scenario's browser context + page + assertion helpers."""

    def __init__(self, browser, base_url):
        self.context = browser.new_context(
            permissions=["camera", "microphone"],
            viewport={"width": 1400, "height": 1000},
        )
        self.page = self.context.new_page()
        self.base_url = base_url
        self.errors: list[str] = []
        self.page.on("pageerror", lambda e: self.errors.append(f"pageerror: {e}"))
        self.page.on("dialog", lambda d: d.accept())
        self.page.add_init_script(PICKER_STUB)

    def goto(self):
        self.page.goto(self.base_url)
        self.page.wait_for_selector('[data-testid="studio-root"]', timeout=20000)
        self.page.wait_for_timeout(2500)

    def close(self):
        try:
            self.context.close()
        except Exception:
            pass

    # -- folder stub controls -------------------------------------------------
    def set_folder(self, name):
        self.page.evaluate(f"window.__nextFolderName = {json.dumps(name)}")

    def set_picker_mode(self, mode):
        self.page.evaluate(f"window.__pickerMode = {json.dumps(mode)}")

    def picker_calls(self):
        return self.page.evaluate("window.__pickerCalls")

    def pick_folder(self, name):
        self.set_folder(name)
        self.page.get_by_test_id("pick-folder-btn").click()
        self.wait_until(
            lambda: not self.page.get_by_test_id("start-recording-btn").is_disabled(),
            15, f"Start Recording still disabled after picking folder {name}",
        )

    # -- folder assertions ------------------------------------------------------
    def files(self, folder):
        return self.page.evaluate(JS_LIST_FOLDER, folder)

    def wait_files(self, folder, pred, timeout=30, what="files"):
        deadline = time.time() + timeout
        last = {}
        while time.time() < deadline:
            last = self.files(folder)
            if pred(last):
                return last
            time.sleep(0.5)
        raise Failure(f"Timed out waiting for {what}; folder holds: {sorted(last)}")

    def project(self, folder):
        return json.loads(self.page.evaluate(JS_READ_TEXT, [folder, "project.json"]))

    def wait_project(self, folder, pred, timeout=30, what="project.json"):
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            try:
                last = self.project(folder)
                if pred(last):
                    return last
            except Exception:
                pass
            time.sleep(0.5)
        raise Failure(f"Timed out waiting for {what}; project.json: {json.dumps(last)[:400]}")

    def file_bytes(self, folder, name):
        b64 = self.page.evaluate(JS_READ_B64, [folder, name])
        return base64.b64decode(b64)

    # -- workflow helpers ---------------------------------------------------------
    def wait_until(self, fn, timeout=15, what="condition"):
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                if fn():
                    return
            except Exception:
                pass
            time.sleep(0.25)
        raise Failure(f"Timed out waiting for {what}")

    def start_disabled(self):
        return self.page.get_by_test_id("start-recording-btn").is_disabled()

    def block_reason(self):
        loc = self.page.get_by_test_id("start-block-reason")
        if loc.count() == 0:
            return None
        return loc.first.inner_text()

    def assert_audio_pipeline(self, mp4_bytes):
        """Audio-track assertion with the documented sandbox fallback.

        The app's closing conversion requests AAC audio
        (src/combined/transcode.ts: audio: {codec: 'aac'}), which needs
        a WebCodecs AAC encoder. This sandbox's Chromium has none
        (AudioEncoder.isConfigSupported('mp4a.40.2') == false), and the
        conversion then emits a video-only MP4 even though the WebM
        intermediate carried audio. When AAC is available, assert the
        audio track in the MP4 itself. When it is not, assert the
        capture side instead — a raw MediaRecorder WebM from the same
        fake devices, ffprobed for an audio track — and report the MP4
        result as sandbox-limited, not as an app pass/fail.
        """
        tracks = ffprobe_tracks(mp4_bytes)
        check(any(t.startswith("video:") for t in tracks), f"No video track in MP4: {tracks}")
        aac = self.page.evaluate(JS_AAC_SUPPORTED)
        if aac:
            check(any(t.startswith("audio:") for t in tracks),
                  f"No AUDIO track in MP4 although this browser can encode AAC: {tracks}")
            return {"tracks": tracks, "audioAssertion": "ffprobe on the closed MP4"}
        probe = base64.b64decode(self.page.evaluate(JS_RAW_CAPTURE_B64))
        probe_tracks = ffprobe_tracks(probe, ".webm")
        check(any(t.startswith("audio:") for t in probe_tracks),
              f"Raw capture in this browser carries no audio either: {probe_tracks}")
        return {
            "tracks": tracks,
            "audioAssertion": "SANDBOX-LIMITED: this Chromium cannot encode AAC "
                              "(WebCodecs mp4a.40.2 unsupported), so the closed MP4 is "
                              "video-only here although the app requests AAC audio in "
                              "conversion. Capture side proven by ffprobe of a raw WebM "
                              "recorded from the same fake devices.",
            "rawCaptureTracks": probe_tracks,
        }

    def record(self, seconds=3.0):
        self.page.get_by_test_id("start-recording-btn").click()
        self.page.wait_for_selector('[data-testid="stop-recording-btn"]', timeout=10000)
        self.page.wait_for_timeout(int(seconds * 1000))
        self.page.get_by_test_id("stop-recording-btn").click()
        self.page.wait_for_timeout(500)

    def homework_section(self):
        return self.page.locator('section[aria-label="Your recordings for this homework"]')

    def homework_text(self):
        return self.homework_section().inner_text()

    def open_edit_panel(self):
        self.page.get_by_role("button", name=re.compile(r"Edit and export these recordings")).click()
        self.page.wait_for_selector('section[aria-label="Cut and Export"]', timeout=15000)
        self.page.wait_for_timeout(800)
        return self.page.locator('section[aria-label="Cut and Export"]')


# ---------------------------------------------------------------------------
# Scenarios
# ---------------------------------------------------------------------------

FOLDER = "CHE234Homework2"
PREFIX = "CHE234Homework2"


def s01_no_folder(c: Ctx):
    """No folder: Start disabled with the choose-folder reason, both modes."""
    check(c.start_disabled(), "Start Recording is enabled with no folder selected")
    reason = c.block_reason()
    check(reason and CHOOSE_REASON in reason, f"Block reason missing/wrong: {reason!r}")
    c.page.get_by_test_id("mode-continuous").click()
    c.page.wait_for_timeout(400)
    check(c.start_disabled(), "Start Recording enabled in Continuous mode with no folder")
    check(CHOOSE_REASON in (c.block_reason() or ""), "Reason changed in Continuous mode")
    c.page.get_by_test_id("mode-clip-per-click").click()
    c.page.wait_for_timeout(400)
    check(c.start_disabled(), "Start Recording enabled in Clip-per-Click mode with no folder")


def s02_restored_trap(c: Ctx):
    """Second visit, stored handle granted at load: still blocked until the
    folder button is used; the button must invoke the picker; cancelling
    the picker leaves Start disabled."""
    c.pick_folder(FOLDER)
    c.page.reload()
    c.page.wait_for_selector('[data-testid="studio-root"]', timeout=20000)
    c.page.wait_for_timeout(3000)  # let the IndexedDB restore + adopt run
    check(c.start_disabled(),
          "Start Recording enabled on second visit from a silently restored folder (the lost-work trap)")
    check(CHOOSE_REASON in (c.block_reason() or ""),
          f"Expected choose-folder reason after restore, got {c.block_reason()!r}")
    c.page.evaluate("window.__pickerCalls = 0")
    c.set_picker_mode("cancel")
    c.page.get_by_test_id("pick-folder-btn").click()
    c.page.wait_for_timeout(1200)
    check(c.picker_calls() >= 1, "Choose folder did not invoke the picker")
    check(c.start_disabled(), "Start Recording enabled after a cancelled picker")
    c.set_picker_mode("pick")
    c.page.get_by_test_id("pick-folder-btn").click()
    c.wait_until(lambda: not c.start_disabled(), 15, "Start still disabled after a successful pick")


def s03_happy_path_continuous(c: Ctx):
    """Continuous take: closed MP4 with folder-derived name, project.json
    lists it, no intermediate remains, file has video + audio tracks."""
    c.pick_folder(FOLDER)
    c.page.get_by_test_id("mode-continuous").click()
    c.record(3.0)
    mp4 = f"{PREFIX}-1.mp4"
    # Wait for the close to SETTLE, not for the MP4's first sighting:
    # the close writes the MP4, verifies it, and only then deletes the
    # intermediate and writes the companion, so an early listing can
    # legitimately show the intermediate still present.
    files = c.wait_files(
        FOLDER,
        lambda f: mp4 in f and f"{PREFIX}-1.clickcut.json" in f
        and not any(n.endswith(".partial.webm") for n in f),
        40, f"{mp4} close to settle (MP4 + companion present, intermediate gone)")
    proj = c.wait_project(FOLDER, lambda p: len(p.get("takes", [])) == 1, 20, "1 take in project.json")
    take = proj["takes"][0]
    check(take.get("closedFile") == mp4, f"project.json closedFile is {take.get('closedFile')!r}, not {mp4!r}")
    check(proj.get("nextTakeNumber") == 2, f"nextTakeNumber is {proj.get('nextTakeNumber')}, expected 2")
    check(mp4 in c.homework_text(), "Homework panel does not list the recorded take")
    audio = c.assert_audio_pipeline(c.file_bytes(FOLDER, mp4))
    return {**audio, "files": sorted(files)}


def s04_audio_without_arming(c: Ctx):
    """Microphone selection alone (clicker never armed) must start the
    audio engine: live waveform, and the recording carries audio."""
    c.pick_folder(FOLDER)
    mic = c.page.get_by_test_id("mic-select")
    options = mic.locator("option").count()
    check(options >= 1, "Microphone select has no options")
    mic.select_option(index=options - 1)
    c.page.wait_for_timeout(1800)
    amber = c.page.evaluate(JS_WAVEFORM_AMBER)
    check(amber > 50, f"Waveform not live after microphone selection (amber pixels: {amber})")
    c.page.get_by_test_id("mode-continuous").click()
    c.record(3.0)
    mp4 = f"{PREFIX}-1.mp4"
    c.wait_files(FOLDER, lambda f: mp4 in f, 40, f"{mp4} to appear")
    audio = c.assert_audio_pipeline(c.file_bytes(FOLDER, mp4))
    return {**audio, "waveformAmberPixels": amber}


def s05_clip_mode(c: Ctx):
    """Clip-per-Click with the project open: unified naming, MP4 closing,
    companion name, shared counter advances, takes list does not grow.
    CURRENT-BEHAVIOUR (challenged by the user, 2026-12-06): the clip does
    NOT appear in the homework recordings panel — it appears only in
    Saved Clips. This expectation documents that separation; it is not
    the desired end state."""
    c.pick_folder(FOLDER)
    c.page.get_by_test_id("mode-clip-per-click").click()
    c.record(2.5)
    mp4 = f"{PREFIX}-1.mp4"
    files = c.wait_files(
        FOLDER,
        lambda f: mp4 in f and f"{PREFIX}-1.clickcut.json" in f
        and not any(n.endswith(".partial.webm") for n in f),
        40, f"clip {mp4} close to settle")
    check(f"{PREFIX}-1.clickcut.json" in files, f"Clip companion missing: {sorted(files)}")
    proj = c.wait_project(FOLDER, lambda p: p.get("nextTakeNumber") == 2, 20,
                          "shared counter to advance to 2")
    check(len(proj.get("takes", [])) == 0,
          f"Clip entered the takes list: {len(proj.get('takes', []))} take(s)")
    saved = c.page.locator("text=Saved Clips").locator("..").inner_text() \
        if c.page.locator("text=Saved Clips").count() else ""
    check(mp4 in c.page.locator("body").inner_text(), "Clip file name not shown anywhere in the app")
    hw = c.homework_text()
    check(mp4 not in hw,
          "CURRENT-BEHAVIOUR CHANGED: clip now appears in the homework panel — "
          "update this scenario's expectation deliberately")
    return {"note": "CURRENT-BEHAVIOUR: clip is in Saved Clips only, not in the homework "
                     "recordings panel. The user has challenged this separation "
                     "('some videos appear to have been lost')."}


def s06_folder_switching(c: Ctx):
    """Project A open with a take; pick folder B: B becomes current,
    recording works in B, A's folder is intact."""
    c.pick_folder("HomeworkA")
    c.page.get_by_test_id("mode-continuous").click()
    c.record(2.5)
    c.wait_files("HomeworkA", lambda f: "HomeworkA-1.mp4" in f, 40, "take in folder A")
    c.set_folder("HomeworkB")
    c.page.get_by_role("button", name=re.compile(r"Open a different folder")).first.click()
    c.wait_until(lambda: "HomeworkB" in c.homework_text(), 15, "project B to become current")
    c.record(2.5)
    c.wait_files("HomeworkB", lambda f: "HomeworkB-1.mp4" in f, 40, "take in folder B")
    a_files = c.files("HomeworkA")
    check("HomeworkA-1.mp4" in a_files, f"Folder A lost its take: {sorted(a_files)}")
    a_proj = json.loads(c.page.evaluate(JS_READ_TEXT, ["HomeworkA", "project.json"]))
    check(len(a_proj.get("takes", [])) == 1, "Folder A's project.json no longer lists its take")


def s07_delete_to_deleted(c: Ctx):
    """Trash a recording: file moves to Deleted/, leaves the list and
    project.json, and after reload + reconnect it does not reappear and
    is not reported missing."""
    c.pick_folder(FOLDER)
    c.page.get_by_test_id("mode-continuous").click()
    c.record(2.5)
    mp4 = f"{PREFIX}-1.mp4"
    c.wait_files(FOLDER, lambda f: mp4 in f, 40, f"{mp4} to appear")
    c.page.get_by_role("button", name=re.compile(r"Delete Take 1")).click()
    c.wait_files(FOLDER, lambda f: f"Deleted/{mp4}" in f, 30, "file to move into Deleted/")
    files = c.files(FOLDER)
    check(mp4 not in files, f"Deleted file still at top level: {sorted(files)}")
    proj = c.wait_project(FOLDER, lambda p: len(p.get("takes", [])) == 0, 20, "take removed from project.json")
    check(mp4 not in c.homework_text(), "Deleted take still listed in the homework panel")
    c.page.reload()
    c.page.wait_for_selector('[data-testid="studio-root"]', timeout=20000)
    c.page.wait_for_timeout(3000)
    c.pick_folder(FOLDER)
    hw = c.homework_text()
    check(mp4 not in hw, "Deleted take reappeared after reload")
    check("missing" not in hw.lower(), "Deleted take reported as missing after reload")


def s09_reload_persistence(c: Ctx):
    """Record, reload, reconnect: same takes listed, counter continues."""
    c.pick_folder(FOLDER)
    c.page.get_by_test_id("mode-continuous").click()
    c.record(2.5)
    c.wait_files(FOLDER, lambda f: f"{PREFIX}-1.mp4" in f, 40, "first take")
    c.page.reload()
    c.page.wait_for_selector('[data-testid="studio-root"]', timeout=20000)
    c.page.wait_for_timeout(3000)
    c.wait_until(lambda: f"{PREFIX}-1.mp4" in c.homework_text(), 15,
                 "first take to be listed after reload")
    c.pick_folder(FOLDER)
    c.record(2.5)
    c.wait_files(FOLDER, lambda f: f"{PREFIX}-2.mp4" in f, 40, "second take with the next counter")
    proj = c.wait_project(FOLDER, lambda p: p.get("nextTakeNumber") == 3, 20, "counter at 3")
    if len(proj.get("takes", [])) != 2:
        files = sorted(c.files(FOLDER))
        raise Failure(
            "DEFECT (characterised with a dedicated probe, 2026-12-06): the first "
            "recording made after a page reload is written to the folder with the "
            "correct name and appears in Saved Clips, but is never registered as a "
            "take in project.json — not in the same session and not after a further "
            f"reload. Manifest takes: {[t.get('closedFile') for t in proj.get('takes', [])]}; "
            f"folder files: {files}. The file is orphaned from the project "
            "(same observable shape as the user's 'videos appear to have been lost').")


# --- Scenario 8: Edit & Export + ClickCut control parity --------------------

# Standalone ClickCut controls, enumerated from hw-signing-v2/clickcut/src
# (App.tsx header, TakesBin, WaveformEditor, PreviewStage, RulesModal,
# ExportModal, CalibrationModal). Each entry: (control, detection patterns
# searched inside the combined app's Cut & Export panel, partial-note).
PARITY = [
    ("Add Takes (file/folder ingest of arbitrary videos)", [r"add takes"], None),
    ("Load Demo Takes", [r"demo"], None),
    ("Trimmed Preview ON/OFF toggle", [r"trimmed preview"], None),
    ("Undo", [r"undo"], None),
    ("Redo", [r"redo"], None),
    ("Rules (click-detection settings: segment rule, padding mode, padding times)",
     [r"rules", r"padding"], None),
    ("Load Project (.clickcut.json import)", [r"load project"], None),
    ("Save Project (.clickcut.json export)", [r"save project"], None),
    ("Keyboard Shortcuts dialog", [r"shortcut"], None),
    ("Takes bin: drag-handle reorder of takes", [r"reorder", r"drag"], None),
    ("Takes bin: remove a take from the bin", [r"remove take"], None),
    ("Takes bin: sort mode (OBS Date / Modified / Manual)", [r"sort", r"obs date"], None),
    ("Preview: play/pause, prev/next take, frame step, speed, mute, volume",
     [r"playback speed", r"step forward", r"next take"], "native <video> controls only"),
    ("Master (stitched) timeline strip", [r"master timeline", r"stitched"], None),
    ("Waveform editor canvas for the selected take", [r"waveform"], None),
    ("Sensitivity slider (click detection)", [r"sensitivity"], None),
    ("Waveform zoom in/out + Fit", [r"zoom"], None),
    ("Add Marker button", [r"add marker"], "marker add exists only as the M keyboard shortcut"),
    ("Delete Pin button for a selected marker", [r"delete pin"], "marker delete exists only as the D/Delete key"),
    ("Reset Auto (recompute auto markers)", [r"reset auto"], None),
    ("Sample a Click (calibration from a waveform slice)", [r"sample a click", r"calibrat"], None),
    ("Segment keep/cut toggle strip", [r"keep/cut|toggle.*segment|segment.*toggle"], None),
    ("Waveform pan slider when zoomed", [r"waveform-pan", r"\bpan\b.{0,20}slider"], None),
    ("Export modal: mode choice (Smart Cut / Compatibility / Native Scripts)",
     [r"smart cut", r"compatibility", r"native scripts"], None),
    ("Export modal: quality choice (High source-matched / Medium)", [r"quality", r"medium"], None),
    ("Export modal: delivery choice (Direct to Disk / Browser Download)",
     [r"direct to disk \(save picker\)", r"browser download"], None),
    ("Export modal: Download Bundle (.zip)", [r"bundle", r"\.zip"], None),
    ("Export modal: pre-flight compatibility / GOP check", [r"pre-flight", r"preflight", r"gop"], None),
]


def s08_edit_export_parity(c: Ctx, out_dir: Path):
    """Two takes -> Edit panel: both takes present, default order matches,
    export produces Exports/ file; plus the ClickCut control-parity
    checklist (EXPECTED TO FAIL on the current build) and a full-page
    screenshot of the panel."""
    c.pick_folder(FOLDER)
    c.page.get_by_test_id("mode-continuous").click()
    c.record(2.5)
    c.wait_files(FOLDER, lambda f: f"{PREFIX}-1.mp4" in f, 40, "take 1")
    c.record(2.5)
    c.wait_files(FOLDER, lambda f: f"{PREFIX}-2.mp4" in f, 40, "take 2")
    panel = c.open_edit_panel()
    text = panel.inner_text()
    check("Take 1" in text and "Take 2" in text, "Edit panel does not list both takes")
    check(re.search(r"Part 1\s*—\s*Take 1", text) is not None, "Default plan lacks Part 1 — Take 1")
    check(re.search(r"Part 2\s*—\s*Take 2", text) is not None, "Default plan lacks Part 2 — Take 2")
    shot = out_dir / "edit-panel.png"
    c.page.screenshot(path=str(shot), full_page=True)

    # Export
    c.page.get_by_role("button", name=re.compile(r"Export your finished video")).click()
    files = c.wait_files(FOLDER, lambda f: any(n.startswith("Exports/") and n.endswith(".mp4") for n in f),
                         120, "an exported MP4 in Exports/")
    exports = sorted(n for n in files if n.startswith("Exports/"))

    # Parity checklist against the standalone ClickCut control set.
    # Haystack: visible text + aria-labels + titles inside the panel
    # (NOT raw innerHTML — Tailwind class names like "font-medium"
    # would false-positive the text patterns).
    panel_text = panel.inner_text()
    aria = panel.evaluate(r"""el => Array.from(el.querySelectorAll('[aria-label], [title]'))
      .map(n => (n.getAttribute('aria-label') || '') + ' ' + (n.getAttribute('title') || ''))
      .join('\n')""")
    haystack = (panel_text + "\n" + aria).lower()
    parity_rows = []
    for name, patterns, partial_note in PARITY:
        hit = any(re.search(p, haystack) for p in patterns)
        if hit:
            status = "present"
        elif partial_note:
            status = f"partial ({partial_note})"
        else:
            status = "MISSING"
        parity_rows.append({"control": name, "status": status})
    missing = [r["control"] for r in parity_rows if r["status"] == "MISSING"]
    partial = [r["control"] for r in parity_rows if r["status"].startswith("partial")]
    parity_pass = not missing and not partial
    return {
        "exports": exports,
        "parity": parity_rows,
        "parityPass": parity_pass,
        "parityMissing": missing,
        "parityPartial": partial,
        "screenshot": str(shot),
        "_fail_if": None if parity_pass else
            f"Control parity with standalone ClickCut fails: {len(missing)} missing, "
            f"{len(partial)} partial (see parity list)",
    }


def s10_round_trip(c: Ctx):
    """Single-app round trip: record 2 takes, exclude Take 2 in the Edit
    panel, confirm the edit is in project.json; reload, re-pick the
    folder, reopen the panel — the edit is present; re-add Take 2 and
    confirm that change is saved to project.json too."""
    c.pick_folder(FOLDER)
    c.page.get_by_test_id("mode-continuous").click()
    c.record(2.5)
    c.wait_files(FOLDER, lambda f: f"{PREFIX}-1.mp4" in f, 40, "take 1")
    c.record(2.5)
    c.wait_files(FOLDER, lambda f: f"{PREFIX}-2.mp4" in f, 40, "take 2")
    proj = c.project(FOLDER)
    take_ids = [t["id"] for t in proj["takes"]]
    check(len(take_ids) == 2, "Expected 2 takes in project.json")

    panel = c.open_edit_panel()
    panel.get_by_role("button", name=re.compile(r"Remove part 2")).click()
    c.page.wait_for_timeout(800)
    proj = c.wait_project(
        FOLDER,
        lambda p: p.get("timeline") and all(s.get("takeId") != take_ids[1] for s in p["timeline"]),
        20, "edit (Take 2 excluded) to be saved into project.json timeline")
    timeline_take_ids = sorted({s.get("takeId") for s in proj["timeline"]})
    check(timeline_take_ids == [take_ids[0]],
          f"Saved timeline references {timeline_take_ids}, expected only Take 1")

    # End session, reopen the folder
    c.page.reload()
    c.page.wait_for_selector('[data-testid="studio-root"]', timeout=20000)
    c.page.wait_for_timeout(3000)
    c.pick_folder(FOLDER)
    panel = c.open_edit_panel()
    text = panel.inner_text()
    check("not in the finished video" in text,
          "After reopening, Take 2 is not shown as excluded from the finished video")
    check(re.search(r"Part 2\s*—\s*Take 2", text) is None,
          "After reopening, the plan again contains Part 2 — Take 2 (edit lost)")

    # Change it further: re-add Take 2, confirm the change is saved
    panel.get_by_role("button", name=re.compile(r"Take 2 —")).click()
    c.page.wait_for_timeout(500)
    panel.get_by_role("button", name=re.compile(r"Add to the finished video")).click()
    c.page.wait_for_timeout(800)
    proj = c.wait_project(
        FOLDER,
        lambda p: p.get("timeline") and any(s.get("takeId") == take_ids[1] for s in p["timeline"]),
        20, "re-added Take 2 to be saved into project.json timeline")
    return {"timelineAfterReAdd": sorted({s.get('takeId') for s in proj['timeline']})}


SCENARIOS = [
    ("S1", "No folder: Start disabled with reason (both modes)", s01_no_folder),
    ("S2", "Restored-folder trap: blocked until picker is used; cancel keeps it blocked", s02_restored_trap),
    ("S3", "Happy path Continuous: named MP4, project.json, audio+video tracks", s03_happy_path_continuous),
    ("S4", "Audio without arming the clicker", s04_audio_without_arming),
    ("S5", "Clip mode: unified naming/counter; clip/homework separation (current behaviour)", s05_clip_mode),
    ("S6", "Folder switching: A intact, B becomes current", s06_folder_switching),
    ("S7", "Delete: file moves to Deleted/, stays gone after reload", s07_delete_to_deleted),
    ("S8", "Edit & Export + standalone ClickCut control parity (parity expected to fail)", None),  # special
    ("S9", "Reload persistence: takes listed, counter continues", s09_reload_persistence),
    ("S10", "Round trip: edit saved to project.json, present after reopen, changeable again", s10_round_trip),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-build", action="store_true")
    ap.add_argument("--only", default=None, help="comma-separated scenario ids, e.g. S3,S8")
    args = ap.parse_args()

    if not args.no_build:
        print("Building app (npm run build)…", flush=True)
        r = subprocess.run(["npm", "run", "build"], cwd=APP_DIR, capture_output=True, text=True)
        if r.returncode != 0:
            print(r.stdout[-3000:], r.stderr[-3000:])
            return 2
    if not DIST_DIR.exists():
        print("dist/ missing; build first")
        return 2

    run_id = time.strftime("%Y-%m-%dT%H%M%S")
    out_dir = HERE / "output" / run_id
    out_dir.mkdir(parents=True, exist_ok=True)

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(DIST_DIR))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base_url = f"http://127.0.0.1:{port}/"
    print(f"Serving {DIST_DIR} at {base_url}; output in {out_dir}", flush=True)

    from playwright.sync_api import sync_playwright

    only = set(s.strip() for s in args.only.split(",")) if args.only else None
    results = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=FAKE_MEDIA_ARGS)
        for sid, title, fn in SCENARIOS:
            if only and sid not in only:
                continue
            c = Ctx(browser, base_url)
            t0 = time.time()
            entry = {"id": sid, "title": title, "status": "pass", "seconds": 0, "details": {}}
            try:
                c.goto()
                if sid == "S8":
                    details = s08_edit_export_parity(c, out_dir)
                    fail_note = details.pop("_fail_if", None)
                    entry["details"] = details
                    if fail_note:
                        entry["status"] = "fail"
                        entry["error"] = fail_note
                else:
                    details = fn(c)
                    if details:
                        entry["details"] = details
            except Exception as exc:
                entry["status"] = "fail"
                entry["error"] = f"{type(exc).__name__}: {exc}"
                entry["traceback"] = traceback.format_exc()[-2500:]
                try:
                    shot = out_dir / f"{sid}-failure.png"
                    c.page.screenshot(path=str(shot), full_page=True)
                    entry["screenshot"] = str(shot)
                except Exception:
                    pass
            entry["seconds"] = round(time.time() - t0, 1)
            results.append(entry)
            print(f"{sid} {entry['status'].upper()} ({entry['seconds']}s) {title}", flush=True)
            if entry["status"] == "fail":
                print(f"    -> {entry['error']}", flush=True)
            c.close()
        browser.close()
    srv.shutdown()

    (out_dir / "results.json").write_text(json.dumps(results, indent=2))
    lines = [
        f"# ClickRec browser battery — run {run_id}",
        "",
        f"App build: {APP_DIR}/dist served locally; headless Chromium, fake media devices,",
        "OPFS-backed picker stub (see README.md).",
        "",
        "| Scenario | Result | Time |",
        "|---|---|---|",
    ]
    for r in results:
        lines.append(f"| {r['id']} {r['title']} | **{r['status'].upper()}** | {r['seconds']}s |")
    for r in results:
        lines += ["", f"## {r['id']} {r['title']} — {r['status'].upper()}"]
        if r.get("error"):
            lines += ["", f"Failure: {r['error']}"]
        for k, v in r.get("details", {}).items():
            if k == "parity":
                lines += ["", "Control parity vs standalone ClickCut:", "",
                          "| Control | In combined Edit panel |", "|---|---|"]
                for row in v:
                    lines.append(f"| {row['control']} | {row['status']} |")
            else:
                lines.append(f"- {k}: `{json.dumps(v)[:600]}`")
        if r.get("screenshot"):
            lines.append(f"- screenshot: {r['screenshot']}")
    (out_dir / "report.md").write_text("\n".join(lines) + "\n")
    passed = sum(1 for r in results if r["status"] == "pass")
    print(f"\n{passed}/{len(results)} scenarios passed. Report: {out_dir / 'report.md'}")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
