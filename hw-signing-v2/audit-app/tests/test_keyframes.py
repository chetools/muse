#!/usr/bin/env python3
"""Tests for the v78 board keyframe detector (keyframes.py)
and its web layer (web.py kf_status / kf_start), and for
the v79 shared detection queue (priority before bulk,
promotion, the bulk estimate).

Plain script runner: python3 tests/test_keyframes.py
Pure-logic checks run everywhere; the end-to-end checks
generate a synthetic board video with ffmpeg and are
skipped (loudly) when ffmpeg is absent. Exits non-zero on
the first failed check, in the style of test_web.py.
"""

import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import keyframes as kf  # noqa: E402
import web  # noqa: E402

CHECKS = 0


def check(cond, label):
    global CHECKS
    CHECKS += 1
    if not cond:
        print(f"FAIL: {label}")
        sys.exit(1)
    print(f"ok: {label}")


# ---------------------------------------------------------- find_peaks

dt = 2.0
times = [i * dt for i in range(60)]
s = [0.0] * 60
for i in range(5, 15):
    s[i] = (i - 4) * 2.0            # build to a full board at i=14
for i in range(15, 25):
    s[i] = 1.0                      # erased
for i in range(25, 40):
    s[i] = (i - 24) * 1.5           # second board builds to i=39
for i in range(40, 60):
    s[i] = 1.0                      # erased
s[32] = 2.0                         # a 2 s occlusion dip mid-build
sm = kf.smooth(s, 3)
peaks = kf.find_peaks(times, sm, dt)
check(len(peaks) == 2, f"two build-up peaks found (got {peaks})")
check(abs(times[peaks[0]] - 28) <= 4,
      f"first peak at the first full board (t={times[peaks[0]]})")
check(abs(times[peaks[1]] - 78) <= 4,
      f"second peak at the second full board (t={times[peaks[1]]})")
check(all(abs(times[p] - 64) > 4 for p in peaks),
      "the occlusion dip produced no peak")

check(kf.find_peaks(times, [0.0] * 60, dt) == [],
      "a flat all-zero series yields no peaks")

tail = [0.0] * 30 + [5.0] * 10      # ends on a full board
tp = kf.find_peaks([i * dt for i in range(40)], tail, dt)
check(len(tp) == 1 and tp[0] >= 30,
      f"a series ending full yields a final plateau peak (got {tp})")

# ------------------------------------------------------------- novelty

n = kf.INK_W * kf.INK_H
a = bytearray(n)
for y in range(10, 30):
    for x in range(10, 60):
        a[y * kf.INK_W + x] = 1
b = bytearray(n)                    # the same writing, shifted (1, 1)
for y in range(11, 31):
    for x in range(11, 61):
        b[y * kf.INK_W + x] = 1
c = bytearray(n)                    # disjoint writing
for y in range(50, 80):
    for x in range(70, 110):
        c[y * kf.INK_W + x] = 1
nov, dice = kf.novelty(bytes(b), bytes(a))
check(nov < kf.MIN_NOVELTY and dice < kf.MIN_DICE,
      f"the same writing from a shifted view is not novel "
      f"(nov={nov:.3f}, dice={dice:.3f})")
nov, dice = kf.novelty(bytes(c), bytes(a))
check(nov >= kf.MIN_NOVELTY and dice >= kf.MIN_DICE,
      f"disjoint writing is novel (nov={nov:.3f}, dice={dice:.3f})")
check(kf.novelty(bytes(c), None) == (1.0, 1.0),
      "the first map is novel by definition")

# ------------------------------------------------------------- ink map

grey = bytearray([235]) * n         # a light board
for y in range(20, 24):             # one thick dark stroke band
    for x in range(20, 90):
        grey[y * kf.INK_W + x] = 30
m = kf.ink_map(bytes(grey))
inside = sum(m[y * kf.INK_W + x] for y in range(21, 23)
             for x in range(40, 60))
outside = sum(m[y * kf.INK_W + x] for y in range(60, 63)
              for x in range(40, 60))
check(inside > 30, f"ink map marks the stroke (inside={inside})")
check(outside == 0, f"ink map leaves blank board blank (outside={outside})")

# ------------------------------------------------------------ cache key

with tempfile.TemporaryDirectory() as td:
    p = Path(td) / "v.mp4"
    p.write_bytes(b"abc")
    k1 = kf.cache_key_for(p)
    check(k1 == kf.cache_key_for(p), "cache key is stable for one file")
    p.write_bytes(b"abcd")
    check(kf.cache_key_for(p) != k1, "cache key changes with the size")
    p.write_bytes(b"abc")
    k2 = kf.cache_key_for(p)
    import os
    st = p.stat()
    os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000))
    check(kf.cache_key_for(p) != k2,
          "cache key changes with the modification time")

# ------------------------------------------------- end to end (ffmpeg)

ffmpeg = shutil.which("ffmpeg")
if not ffmpeg:
    print("SKIP: ffmpeg not found — end-to-end checks not run")
    print(f"{CHECKS} checks passed (pure logic only)")
    sys.exit(0)

with tempfile.TemporaryDirectory() as td:
    td = Path(td)
    video = td / "board.mp4"
    draw = ",".join([
        "drawbox=x=40:y=50:w=360:h=10:color=black:t=fill:enable='between(t,14,20)'",
        "drawbox=x=40:y=90:w=320:h=10:color=black:t=fill:enable='between(t,16,20)'",
        "drawbox=x=40:y=130:w=380:h=10:color=black:t=fill:enable='between(t,18,20)'",
        "drawbox=x=100:y=180:w=400:h=10:color=black:t=fill:enable='between(t,44,50)'",
        "drawbox=x=100:y=220:w=340:h=10:color=black:t=fill:enable='between(t,46,50)'",
        "drawbox=x=100:y=260:w=300:h=10:color=black:t=fill:enable='between(t,48,50)'",
    ])
    subprocess.run(
        [ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i",
         "color=white:size=640x360:rate=10:duration=60",
         "-vf", draw, "-g", "15", "-c:v", "libx264",
         "-pix_fmt", "yuv420p", str(video)],
        check=True)
    out = td / "out"
    res = kf.detect(video, out, ffmpeg=ffmpeg)
    ts = [p["t"] for p in res["peaks"]]
    check(len(ts) == 2, f"detector found both boards (times {ts})")
    check(17.5 <= ts[0] <= 20.5 and 47.5 <= ts[1] <= 50.5,
          f"peaks sit just before the erasures (times {ts})")
    for p in res["peaks"]:
        f = out / p["still"]
        check(f.exists() and f.stat().st_size > 0,
              f"still written: {p['still']}")
        check(f.read_bytes()[:2] == b"\xff\xd8",
              f"still is a JPEG: {p['still']}")

    # The web layer: status, background detection, disk cache.
    data = td / "data"
    (data / "videos").mkdir(parents=True)
    shutil.copy(video, data / "videos" / "board.mp4")
    cfg = {"data_dir": str(data)}
    url = "/media/local/board.mp4"
    st0 = web.kf_status(cfg, url)
    check(st0["state"] == "none",
          f"a video without keyframes offers detection (got {st0})")
    web.kf_start(cfg, url)
    deadline = time.time() + 60
    st1 = web.kf_status(cfg, url)
    # v79: the job may sit queued for a moment before the
    # shared queue's worker picks it up.
    while st1["state"] in ("running", "queued") \
            and time.time() < deadline:
        time.sleep(0.25)
        st1 = web.kf_status(cfg, url)
    check(st1["state"] == "ready",
          f"detection completes and reports ready (got {st1})")
    check(len(st1["peaks"]) == 2,
          f"the cached index serves both stills (got {st1['peaks']})")
    check(all(p["still"].startswith("/media/keyframes/")
              for p in st1["peaks"]),
          "still URLs point at the keyframes media route")
    # A fresh read (no job in memory would be needed): the
    # state above already comes from the disk index once the
    # job dict says done; simulate a restart by clearing it.
    web._KF_JOBS.clear()
    st2 = web.kf_status(cfg, url)
    check(st2["state"] == "ready" and len(st2["peaks"]) == 2,
          "the cache survives a restart (state read from disk)")
    # A replaced video is a new key: detection is offered again.
    (data / "videos" / "board.mp4").write_bytes(
        (data / "videos" / "board.mp4").read_bytes() + b"x")
    st3 = web.kf_status(cfg, url)
    check(st3["state"] == "none",
          f"a replaced video offers detection again (got {st3})")
    check(web.kf_status(cfg, "/media/local/missing.mp4")["state"]
          == "novideo", "a missing video reports novideo")
    check(web.kf_status(cfg, "/media/other/x.mp4")["state"]
          == "novideo", "an unknown route reports novideo")

# --------------------------------------- v79: the shared queue
#
# The estimate's two bases, and the remaining-seconds
# helper (pure functions first).

eta, basis = web.kf_eta_s({"proc_s": 0.0, "video_s": 0.0, "n": 0},
                          400.0)
check(eta == 100.0 and basis == "default",
      f"the estimate starts from the stated default ratio "
      f"(eta={eta}, basis={basis})")
eta, basis = web.kf_eta_s({"proc_s": 50.0, "video_s": 100.0, "n": 2},
                          200.0)
check(eta == 100.0 and basis == "measured",
      f"once jobs complete, the estimate uses the measured "
      f"rate (eta={eta}, basis={basis})")
eta, basis = web.kf_eta_s({"proc_s": 50.0, "video_s": 100.0, "n": 2},
                          None)
check(eta is None, "no known durations — no estimate is offered")
rem = web._kf_remaining_video_s([{"duration": 60.0},
                                 {"duration": None},
                                 {"duration": 120.0}])
check(rem == 270.0,
      f"remaining seconds count an unknown duration at the "
      f"mean of the known ones ({rem})")
check(web._kf_remaining_video_s([{"duration": None}]) is None,
      "remaining seconds are unknown when no duration is known")


def kf_wait_idle(deadline_s=60):
    end = time.time() + deadline_s
    while time.time() < end:
        with web._KF_LOCK:
            if not web._KF_PRIORITY and not web._KF_BULKQ \
                    and web._KF_RUNNING[0] is None:
                return True
        time.sleep(0.05)
    return False


def kf_reset():
    check(kf_wait_idle(), "the detection queue drains before a reset")
    with web._KF_COND:
        web._KF_JOBS.clear()
        web._KF_PRIORITY.clear()
        web._KF_BULKQ.clear()
        web._KF_BATCH.update({"active": False, "total": 0, "done": 0,
                              "failed": 0, "keys": [], "summary": ""})
        web._KF_MEAS.update({"proc_s": 0.0, "video_s": 0.0, "n": 0})


# Ordering, with a stand-in detector that records the order
# jobs start and finish in and blocks its first job until
# released — so what the queue does while a job runs (and
# what it must not do: interrupt it) is observable.
real_detect = kf.detect
real_candidates = web.kf_bulk_candidates
qorder = {"started": [], "finished": []}
qseen = []
qblock = threading.Event()


def fake_detect(path, out_dir, ffmpeg=None, progress=None):
    name = Path(path).name
    qorder["started"].append(name)
    if not qseen:
        qseen.append(name)
        qblock.wait(timeout=60)
    Path(out_dir).mkdir(parents=True, exist_ok=True)
    qorder["finished"].append(name)
    return {"version": 1, "kind": "besttake-keyframes-detected",
            "video": name, "peaks": []}


def wait_started(names, deadline_s=15):
    end = time.time() + deadline_s
    while qorder["started"] != names and time.time() < end:
        time.sleep(0.05)
    return qorder["started"] == names


with tempfile.TemporaryDirectory() as td2:
    td2 = Path(td2)
    vids = td2 / "data" / "videos"
    vids.mkdir(parents=True)
    for nm in ("qa.mp4", "qb.mp4", "qc.mp4", "qp1.mp4", "qp2.mp4",
               "pa.mp4", "pb.mp4", "pc.mp4"):
        (vids / nm).write_bytes(b"not a real video")
    cfg2 = {"data_dir": str(td2 / "data")}

    def cand_items():
        out = []
        for nm in ("qa.mp4", "qb.mp4", "qc.mp4"):
            key, _idx = web._kf_index(cfg2, vids / nm)
            out.append({"key": key, "video": f"/media/local/{nm}",
                        "name": nm, "duration": 60.0})
        return out

    kf.detect = fake_detect
    web.kf_bulk_candidates = lambda cfg, fresh=False: cand_items()
    try:
        # --- bulk order, priority insertion, batch counts ---
        kf_reset()
        qorder["started"].clear()
        qorder["finished"].clear()
        qseen.clear()
        qblock.clear()
        web.kf_bulk_start(cfg2)
        check(wait_started(["qa.mp4"]),
              "the bulk run starts with the first video in order")
        web.kf_start(cfg2, "/media/local/qp1.mp4")
        web.kf_start(cfg2, "/media/local/qp1.mp4")  # again: no duplicate
        web.kf_start(cfg2, "/media/local/qp2.mp4")
        with web._KF_LOCK:
            n_prio = len(web._KF_PRIORITY)
        check(n_prio == 2,
              f"two priority jobs queued; the repeat selection "
              f"added none ({n_prio})")
        st = web.kf_status(cfg2, "/media/local/qp2.mp4")
        check(st["state"] == "queued" and st["ahead"] == 2,
              f"a waiting single-view job reports queued with "
              f"the jobs ahead of it ({st})")
        st = web.kf_status(cfg2, "/media/local/qb.mp4")
        check(st["state"] == "queued" and st["ahead"] == 3,
              f"a bulk job counts the running job and both "
              f"priority jobs ahead of it ({st})")
        check(qorder["finished"] == [],
              "the running job is not interrupted by priority jobs")
        qblock.set()
        check(kf_wait_idle(), "the queue drains")
        check(qorder["finished"] == ["qa.mp4", "qp1.mp4", "qp2.mp4",
                                     "qb.mp4", "qc.mp4"],
              f"priority jobs run before the remaining bulk "
              f"queue, in selection order ({qorder['finished']})")
        with web._KF_LOCK:
            batch = dict(web._KF_BATCH)
            meas = dict(web._KF_MEAS)
        check(batch["total"] == 3 and batch["done"] == 3
              and not batch["active"],
              f"the bulk run settles its three videos ({batch})")
        check(meas["n"] == 3 and meas["video_s"] == 180.0,
              f"the run's measured rate covers the three bulk "
              f"videos ({meas})")
        st = web.kf_bulk_status(cfg2)
        check(st["done"] == 3 and st["total"] == 3
              and not st["active"],
              f"the bulk status reports the finished run ({st})")

        # --- promotion out of the bulk queue ---
        kf_reset()
        qorder["started"].clear()
        qorder["finished"].clear()
        qseen.clear()
        qblock.clear()
        for nm in ("pa.mp4", "pb.mp4", "pc.mp4"):
            web._kf_enqueue(cfg2, f"/media/local/{nm}", "bulk")
        check(wait_started(["pa.mp4"]),
              "promotion setup: the first bulk job is running")
        web.kf_start(cfg2, "/media/local/pc.mp4")
        with web._KF_LOCK:
            n_prio, n_bulk = len(web._KF_PRIORITY), len(web._KF_BULKQ)
        check(n_prio == 1 and n_bulk == 1,
              f"the promoted video joins the priority queue; "
              f"one bulk job remains ({n_prio}/{n_bulk})")
        qblock.set()
        check(kf_wait_idle(), "the queue drains after promotion")
        check(qorder["finished"] == ["pa.mp4", "pc.mp4", "pb.mp4"],
              f"the promoted video runs next, ahead of the "
              f"bulk queue ({qorder['finished']})")
    finally:
        qblock.set()
        kf.detect = real_detect
        web.kf_bulk_candidates = real_candidates
    kf_reset()

print(f"{CHECKS} checks passed")
