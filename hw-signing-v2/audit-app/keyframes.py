#!/usr/bin/env python3
"""Board keyframe detection for the teacher audit app (v78).

An on-demand detector for downloaded videos that carry no
keyframes of their own: it finds the moments a board (or a
page of notes) held the most writing — the local build-up
peaks just before an erasure, a board switch or a page
scroll — and extracts one still per moment, as a navigation
guide for the teacher reviewing the take on the video wall.
The stills are a guide, not evidence; each carries the
video timestamp it came from.

The design mirrors the Best Take reference detector
(extract_boards_v5.py, and KEYFRAMES-CONTRACT.md in
hw-signing-v2): a score series over the video (25% stroke
term, 75% persistence-weighted edge term), peak finding by
the sustained-fall rule, and a content-novelty filter that
keeps a peak only when its writing is new against the
previously kept still (new-ink fraction >= 0.22 and Dice
difference >= 0.30, after the best small integer shift).

This app is Python standard library only, so there is no
OpenCV and no numpy here: ffmpeg does the image work it can
do in filters (scaling, its Canny-like edgedetect) and the
binary-map arithmetic is done on whole frames at once by
treating a 0/1 byte map as one large integer — shifts give
neighbouring pixels, AND/OR give overlaps and dilation, and
summing the bytes of a product counts the set pixels. The
deviations from the reference follow from that and from
this app's setting:

* No board detection and no perspective warp (the same
  recorded limitation as the ClickRec/ClickCut forks): the
  whole frame is scored. The downloaded takes are framed on
  the work, as the forks assume.
* The stroke (ink) term of the score is a global adaptive
  threshold — pixels on the writing side of the frame mean
  by at least 40 grey levels — where the reference uses a
  morphological hat transform. The ink MAPS used by the
  novelty filter keep the forks' construction (difference
  from a 9-px box mean, threshold 25, polarity from the
  frame mean), computed through an integral image.
* Sampling decodes keyframes only — an I-picture select
  filter in ffmpeg, with keyframe timestamps from ffprobe;
  when a file has too few keyframes, or the decoded frame
  count does not match the keyframe count, the pass falls
  back to a full decode at 2 frames per second, as the
  reference's fallback does. The video is decoded twice (a grey pass
  for the stroke term, an edge pass for persistence); the
  frames are streamed and discarded, only per-sample
  scalars and the previous edge map are kept.
* Plateau ties in peak finding resolve to the latest
  near-maximum before the fall, not the first: on a board
  that sits full and unchanged, every sample of the plateau
  is the maximum, and the moment just before the erasure
  is the still wanted.
* Alignment for novelty is the forks' exhaustive integer
  shift search in [-3..3] px, choosing the smallest Dice
  difference (ties: the smallest new-ink fraction), in
  place of the reference's phase correlation. Shifted maps
  wrap a few pixels at the row ends; at these sizes the
  effect on the fractions is negligible.
* A flat all-zero series yields no peaks (a positive floor
  is required), as in the forks.

Detection runs in a background thread in web.py and its
results are cached on disk keyed by the video file's
identity (resolved path, size, modification time), so it
runs once per video file.
"""

import hashlib
import json
import shutil
import subprocess
from pathlib import Path

# Scoring geometry: the series passes decode at SCORE_W x
# SCORE_H; novelty ink maps are INK_W x INK_H (the contract's
# 120x90); stills are STILL_W px wide.
SCORE_W, SCORE_H = 160, 90
INK_W, INK_H = 120, 90
EDGE_THRESHOLD = 48        # edgedetect output above this is an edge
INK_DELTA = 40             # grey levels from the frame mean (score ink)
HAT_DELTA = 25             # grey levels from the 9-px box mean (ink maps)
MIN_NOVELTY = 0.22
MIN_DICE = 0.30
STILL_W = 640
MIN_KEYFRAMES = 20         # below this the full-decode fallback runs
FULL_RATE = 2.0            # fallback sampling rate, frames per second


# ---------------------------------------------------------------- tools


def ffprobe():
    return shutil.which("ffprobe")


def probe_duration(path):
    """Container duration in seconds, or None."""
    pb = ffprobe()
    if not pb:
        return None
    out = subprocess.run(
        [pb, "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", str(path)],
        capture_output=True, text=True)
    try:
        return float(out.stdout.strip())
    except ValueError:
        return None


def keyframe_times(path):
    """Presentation times of the video keyframes, in seconds."""
    pb = ffprobe()
    if not pb:
        return []
    out = subprocess.run(
        [pb, "-v", "error", "-skip_frame", "nokey",
         "-select_streams", "v:0", "-show_entries", "frame=pts_time",
         "-of", "csv=p=0", str(path)],
        capture_output=True, text=True)
    times = []
    for line in out.stdout.splitlines():
        try:
            times.append(float(line.strip().rstrip(",")))
        except ValueError:
            continue
    return times


def _decode(path, vf, w, h, ffmpeg, keyframes_only=False, ss=None,
            dur=None):
    """Yield raw greyscale frames (bytes of length w*h) from
    ffmpeg. With keyframes_only, an I-picture select filter
    does the keyframe-only sampling (the ffmpeg CLI's own
    -skip_frame does not survive its filtergraph in current
    builds; ffprobe's does, which is why keyframe_times can
    use it). Callers verify the decoded count against the
    ffprobe keyframe count and fall back when they differ."""
    cmd = [ffmpeg, "-v", "error"]
    if ss is not None:
        cmd += ["-ss", f"{max(0.0, ss):.3f}"]
    cmd += ["-i", str(path)]
    if dur is not None:
        cmd += ["-t", f"{dur:.3f}"]
    if keyframes_only:
        vf = "select='eq(pict_type\\,I)'," + vf
        cmd += ["-vsync", "0"]
    cmd += ["-vf", vf, "-f", "rawvideo", "-"]
    size = w * h
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            yield buf


# ------------------------------------------------------- binary map math
#
# A binary map is a bytes object of 0/1, one byte per pixel,
# row-major. As a big integer, shifting by 8 bits moves one
# pixel, by 8*W bits one row; AND/OR of two maps are pixelwise;
# the pixel count of a map (or of a product) is sum(bytes).

_MASK_CACHE = {}


def _mask(n):
    m = _MASK_CACHE.get(n)
    if m is None:
        m = (1 << (8 * n)) - 1
        _MASK_CACHE[n] = m
    return m


def _count(x, n):
    if isinstance(x, int):
        return sum(x.to_bytes(n, "big"))
    return sum(x)


def _dilate(x, w, n):
    return (x | (x << 8) | (x >> 8) | (x << (8 * w)) | (x >> (8 * w))) \
        & _mask(n)


def _shift(x, dx, dy, w, n):
    bits = 8 * (dx + dy * w)
    if bits >= 0:
        return (x >> bits) & _mask(n)
    return (x << (-bits)) & _mask(n)


_EDGE_TABLE = bytes(1 if v > EDGE_THRESHOLD else 0 for v in range(256))


def _ink_table(mean):
    """Score ink map table: pixels on the writing side of the
    frame mean by at least INK_DELTA grey levels. A light board
    (high mean) takes dark strokes, a dark board light ones —
    the reference's polarity rule, at its 110 threshold."""
    if mean > 110:
        return bytes(1 if v < mean - INK_DELTA else 0 for v in range(256))
    return bytes(1 if v > mean + INK_DELTA else 0 for v in range(256))


# ---------------------------------------------------------------- series


def _grey_pass(path, ffmpeg, skip, rate=None):
    """Per-sample (mean, ink density) from the grey decode."""
    vf = f"scale={SCORE_W}:{SCORE_H},format=gray"
    if not skip:
        vf = f"fps={rate},scale={SCORE_W}:{SCORE_H},format=gray"
    n = SCORE_W * SCORE_H
    out = []
    for frame in _decode(path, vf, SCORE_W, SCORE_H, ffmpeg, keyframes_only=skip):
        mean = sum(frame) / n
        ink = sum(frame.translate(_ink_table(mean))) / n
        out.append((mean, ink))
    return out


def _edge_pass(path, ffmpeg, skip, rate=None):
    """Per-sample (edge density, persistent-edge density)."""
    vf = f"scale={SCORE_W}:{SCORE_H},edgedetect,format=gray"
    if not skip:
        vf = f"fps={rate},scale={SCORE_W}:{SCORE_H},edgedetect,format=gray"
    n = SCORE_W * SCORE_H
    out = []
    prev = None
    for frame in _decode(path, vf, SCORE_W, SCORE_H, ffmpeg, keyframes_only=skip):
        b = frame.translate(_EDGE_TABLE)
        cur = int.from_bytes(b, "big")
        e = sum(b) / n
        if prev is None:
            persist = e
        else:
            persist = _count(cur & _dilate(prev, SCORE_W, n), n) / n
        out.append((e, persist))
        prev = cur
    return out


def score_series(path, ffmpeg, skip, rate=None):
    """The combined score series: 100 * (0.25 * ink +
    0.75 * persistent-edge density), the contract's score
    with the stroke term approximated as documented above.
    Returns the list of scores, or None when the two passes
    disagree on the sample count."""
    grey = _grey_pass(path, ffmpeg, skip, rate)
    edge = _edge_pass(path, ffmpeg, skip, rate)
    if len(grey) != len(edge):
        return None
    return [100.0 * (0.25 * ink + 0.75 * per)
            for (_m, ink), (_e, per) in zip(grey, edge)]


# ------------------------------------------------------------ peak finding


def _percentile(x, q):
    if not x:
        return 0.0
    xs = sorted(x)
    if len(xs) == 1:
        return xs[0]
    pos = (len(xs) - 1) * (q / 100.0)
    lo = int(pos)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)


def smooth(x, win):
    """Centred moving average with zero padding, the
    reference's np.convolve(..., mode='same')."""
    if win < 2 or len(x) < win:
        return list(x)
    half = win // 2
    padded = [0.0] * half + list(x) + [0.0] * half
    out = []
    run = sum(padded[:win])
    for i in range(len(x)):
        if i:
            run += padded[i + win - 1] - padded[i - 1]
        out.append(run / win)
    return out


def find_peaks(times, s, dt, drop=0.25, min_gap=8.0,
               lookahead_s=6.0, sustain_s=5.0):
    """Indices of the build-up peaks in a smoothed score
    series: a local high at or above half the 90th percentile,
    followed within lookahead_s by a fall of at least `drop`
    that is sustained for sustain_s (the score does not return
    above 90% of the peak — a brief occlusion dip produces no
    peak). A series ending on a full board yields a final
    plateau peak. A flat all-zero series yields none. A
    line-for-line port of the reference's find_peaks."""
    if not s or dt <= 0:
        return []
    la = max(2, int(round(lookahead_s / dt)))
    sus = max(1, int(round(sustain_s / dt)))
    floor = 0.5 * _percentile(s, 90)
    if floor <= 0:
        return []
    cands = []
    for i in range(len(s)):
        if s[i] < floor:
            continue
        window = s[i + 1:min(len(s), i + la)]
        if not window or min(window) >= (1 - drop) * s[i]:
            continue
        below = [k for k, v in enumerate(window) if v < (1 - drop) * s[i]]
        drop_at = i + 1 + below[0]
        after = s[drop_at:min(len(s), drop_at + sus)]
        if len(after) >= sus and max(after) > 0.9 * s[i]:
            continue
        # The fullest moment of a build-up: on a plateau of
        # equal scores every index is the maximum, and the
        # last of them — the moment just before the fall —
        # is the still wanted, so ties resolve to the latest
        # index within 0.1% of the maximum (a deviation from
        # the reference's first-maximum argmax, which on a
        # plateau returns the build-up's start).
        seg = s[i:drop_at]
        top = max(seg)
        peak = i + max(k for k, v in enumerate(seg) if v >= 0.999 * top)
        if not cands or peak - cands[-1] > 2:
            cands.append(peak)
    tail = int(round(10.0 / dt))
    if s[-1] >= floor and (not cands
                           or times[-1] - times[cands[-1]] > min_gap):
        seg = s[max(0, len(s) - tail):]
        top = max(seg)
        cands.append(max(0, len(s) - tail)
                     + max(k for k, v in enumerate(seg) if v >= 0.999 * top))
    kept = []
    for i in cands:
        if kept and times[i] - times[kept[-1]] < min_gap:
            if s[i] > s[kept[-1]]:
                kept[-1] = i
        else:
            kept.append(i)
    return kept


# ------------------------------------------------------------- ink maps


def ink_map(grey, w=INK_W, h=INK_H):
    """Binary stroke map of one small grey frame: a pixel is
    ink when it differs from its 9-px box mean by more than
    HAT_DELTA grey levels on the writing side (the forks'
    construction; the box mean comes from an integral image)."""
    n = w * h
    # Integral image, (h+1) rows of (w+1) ints.
    integ = [[0] * (w + 1)]
    for y in range(h):
        row = [0] * (w + 1)
        run = 0
        base = y * w
        above = integ[y]
        for x in range(w):
            run += grey[base + x]
            row[x + 1] = above[x + 1] + run
        integ.append(row)
    mean_all = sum(grey) / n
    light_board = mean_all > 110
    out = bytearray(n)
    r = 4  # 9-px neighbourhood
    for y in range(h):
        y0, y1 = max(0, y - r), min(h - 1, y + r)
        top, bot = integ[y0], integ[y1 + 1]
        base = y * w
        for x in range(w):
            x0, x1 = max(0, x - r), min(w - 1, x + r)
            total = bot[x1 + 1] - top[x1 + 1] - bot[x0] + top[x0]
            cnt = (x1 - x0 + 1) * (y1 - y0 + 1)
            local = total / cnt
            v = grey[base + x]
            if light_board:
                if local - v > HAT_DELTA:
                    out[base + x] = 1
            elif v - local > HAT_DELTA:
                out[base + x] = 1
    return bytes(out)


def _fractions(cur, prev, w, n):
    """(new-ink fraction, Dice difference) of cur against
    prev, prev dilated by 1 px of registration slack — the
    reference's _fractions."""
    prev_dil = _dilate(prev, w, n)
    cur_count = _count(cur, n)
    new = _count(cur & (_mask(n) ^ prev_dil), n)
    nov = new / max(cur_count, 1)
    inter = _count(cur & prev, n)
    dice = 1.0 - 2.0 * inter / max(cur_count + _count(prev, n), 1)
    return nov, dice


def novelty(cur_map, prev_map, w=INK_W, h=INK_H):
    """(new-ink fraction, Dice difference) of an ink map
    against the previously kept one, aligned by the best
    small integer shift: the shift of smallest Dice
    difference, ties broken by the smallest new-ink
    fraction (the forks' alignment rule)."""
    n = w * h
    if prev_map is None:
        return 1.0, 1.0
    cur = int.from_bytes(cur_map, "big")
    prev = int.from_bytes(prev_map, "big")
    best = None
    for dy in range(-3, 4):
        for dx in range(-3, 4):
            fr = _fractions(cur, _shift(prev, dx, dy, w, n), w, n)
            key = (fr[1], fr[0])
            if best is None or key < best[0]:
                best = (key, fr)
    return best[1]


def grey_frame_at(path, t, ffmpeg, w=INK_W, h=INK_H):
    """One small greyscale frame at time t, or None."""
    cmd = [ffmpeg, "-v", "error", "-ss", f"{max(0.0, t):.3f}",
           "-i", str(path), "-frames:v", "1",
           "-vf", f"scale={w}:{h},format=gray", "-f", "rawvideo", "-"]
    out = subprocess.run(cmd, capture_output=True).stdout
    if len(out) < w * h:
        return None
    return out[:w * h]


def ink_map_at(path, t, ffmpeg):
    grey = grey_frame_at(path, t, ffmpeg)
    if grey is None:
        return None
    return ink_map(grey)


# -------------------------------------------------------------- detection


def _median_gap(times):
    gaps = sorted(b - a for a, b in zip(times, times[1:]))
    if not gaps:
        return 0.0
    mid = len(gaps) // 2
    if len(gaps) % 2:
        return gaps[mid]
    return (gaps[mid - 1] + gaps[mid]) / 2.0


def fmt_hhmmss(t):
    t = int(round(t))
    return f"{t // 3600:02d}{(t % 3600) // 60:02d}{t % 60:02d}"


def _refine(path, t, half_window, ffmpeg):
    """Re-sample a few seconds around a coarse peak at 4 fps
    with the same full-frame scoring and return the time of
    the best-scoring sample (the reference's refine, without
    board detection). Falls back to t on any failure."""
    start = max(0.0, t - half_window)
    try:
        scores = score_series_window(path, start,
                                     2 * half_window + 2.0, ffmpeg)
    except Exception:  # noqa: BLE001 - refinement is best-effort
        return t
    if not scores:
        return t
    # The window's first sample is skipped: its persistence
    # term is the raw edge density by construction (there is
    # no previous sample inside the window), which inflates
    # it against every later sample. Plateau ties resolve to
    # the latest near-maximum, as in find_peaks.
    if len(scores) <= 1:
        return start
    top = max(scores[1:])
    best = max(k for k in range(1, len(scores)) if scores[k] >= 0.999 * top)
    return start + best * 0.25


def score_series_window(path, start, dur, ffmpeg):
    """Score series of one short window at 4 fps (used by
    _refine): grey and edge passes over the window only."""
    vf_g = f"fps=4,scale={SCORE_W}:{SCORE_H},format=gray"
    vf_e = f"fps=4,scale={SCORE_W}:{SCORE_H},edgedetect,format=gray"
    n = SCORE_W * SCORE_H
    grey = []
    for frame in _decode(path, vf_g, SCORE_W, SCORE_H, ffmpeg,
                         ss=start, dur=dur):
        mean = sum(frame) / n
        grey.append(sum(frame.translate(_ink_table(mean))) / n)
    edge = []
    prev = None
    for frame in _decode(path, vf_e, SCORE_W, SCORE_H, ffmpeg,
                         ss=start, dur=dur):
        b = frame.translate(_EDGE_TABLE)
        cur = int.from_bytes(b, "big")
        e = sum(b) / n
        if prev is None:
            edge.append(e)
        else:
            edge.append(_count(cur & _dilate(prev, SCORE_W, n), n) / n)
        prev = cur
    if len(grey) != len(edge):
        return []
    return [100.0 * (0.25 * k + 0.75 * p) for k, p in zip(grey, edge)]


def extract_still(path, t, dest, ffmpeg):
    """One JPEG still, STILL_W px wide, at time t."""
    cmd = [ffmpeg, "-v", "error", "-ss", f"{max(0.0, t):.3f}",
           "-i", str(path), "-frames:v", "1",
           "-vf", f"scale={STILL_W}:-2", "-q:v", "3", str(dest)]
    subprocess.run(cmd, capture_output=True)
    return Path(dest).exists() and Path(dest).stat().st_size > 0


def detect(path, out_dir, ffmpeg=None, progress=None):
    """Run detection on one video file. Writes the kept
    stills into out_dir and returns the index dict (the
    caller persists it). progress, when given, is called as
    progress(stage, fraction) with stage in
    {"scan", "peaks", "stills"}."""
    ffmpeg = ffmpeg or shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg is not available on this machine")
    path = Path(path)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    duration = probe_duration(path)

    def _prog(stage, frac):
        if progress:
            progress(stage, frac)

    kt = keyframe_times(path)
    use_kf = len(kt) >= MIN_KEYFRAMES
    times = scores = None
    if use_kf:
        got = score_series(path, ffmpeg, skip=True)
        if got is not None and len(got) == len(kt):
            times, scores = kt, got
    if times is None:
        use_kf = False
        scores = score_series(path, ffmpeg, skip=False, rate=FULL_RATE)
        if scores is None:
            raise RuntimeError("the sampling passes disagreed on the "
                               "frame count; detection cannot run")
        times = [i / FULL_RATE for i in range(len(scores))]
    if not times:
        raise RuntimeError("no frames could be decoded from the video")
    dt = _median_gap(times) or (1.0 / FULL_RATE)
    _prog("scan", 1.0)

    win = max(1, int(round(2.5 / dt))) * 2 + 1
    sm = smooth(scores, win)
    peaks = find_peaks(times, sm, dt)
    _prog("peaks", 1.0)

    half = min(10.0, max(2.0, dt))
    kept = []
    prev_map = None
    for order, i in enumerate(peaks):
        t = _refine(path, float(times[i]), half, ffmpeg)
        if kept and t - kept[-1]["t"] < 8.0:
            if sm[i] > kept[-1]["score"]:
                old = kept.pop()
                (out_dir / old["still"]).unlink(missing_ok=True)
                prev_map = kept[-1]["_map"] if kept else None
            else:
                continue
        m = ink_map_at(path, t, ffmpeg)
        if m is None:
            continue
        nov, dice = novelty(m, prev_map)
        if prev_map is not None and (nov < MIN_NOVELTY or dice < MIN_DICE):
            continue
        name = f"board_{len(kept) + 1:03d}_{fmt_hhmmss(t)}.jpg"
        if not extract_still(path, t, out_dir / name, ffmpeg):
            continue
        kept.append({"t": round(t, 2), "score": round(float(sm[i]), 2),
                     "novelty": round(nov, 3), "dice": round(dice, 3),
                     "still": name, "_map": m})
        prev_map = m
        _prog("stills", (order + 1) / max(1, len(peaks)))
    for k in kept:
        k.pop("_map", None)
    return {"version": 1, "kind": "besttake-keyframes-detected",
            "video": path.name, "duration": duration,
            "mode": "keyframes" if use_kf else "full",
            "samples": len(times), "peaks": kept}


# ------------------------------------------------------------------ cache


def cache_key_for(path):
    """The cache key of a video file: its resolved path, size
    and modification time — a replaced file is a new key, as
    with the app's fingerprint cache."""
    path = Path(path)
    st = path.stat()
    raw = f"{path.resolve()}|{st.st_size}|{st.st_mtime_ns}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
