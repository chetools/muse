/**
 * Peak finding over an edited (final-timeline) keyframes series.
 *
 * A direct port of `find_peaks` in the Python reference
 * (`extract_boards_v5.py`): the score is smoothed over ~2.5 s; a peak
 * is a local high, at or above half the series' 90th-percentile score,
 * that is followed within ~6 s by a fall of at least `drop` (25%) which
 * is SUSTAINED — the score does not return above 90% of the peak within
 * the following `sustainSec` (5 s). A person crossing the board hides
 * the writing for a few seconds and the same writing returns; that
 * fall is not sustained and produces no peak. A final plateau at the
 * end of the series also yields a peak. Peaks are at least `minGapSec`
 * apart, the higher score winning a conflict.
 */

import type { EditedSample } from './series';

export interface Peak {
  /** Index into the edited samples array. */
  index: number;
  /** Final-video time, seconds. */
  t: number;
  /** Source-video time, seconds (where the still is captured from). */
  sourceT: number;
  /** Smoothed score at the peak. */
  score: number;
}

export interface FindPeaksOptions {
  drop?: number;
  minGapSec?: number;
  sustainSec?: number;
  lookaheadSec?: number;
  smoothWindowSec?: number;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

export function smoothSeries(values: number[], windowSamples: number): number[] {
  if (windowSamples < 2 || values.length < windowSamples) return [...values];
  const out = new Array<number>(values.length);
  const half = Math.floor(windowSamples / 2);
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) {
      const j = Math.min(values.length - 1, Math.max(0, i + k));
      sum += values[j];
    }
    out[i] = sum / windowSamples;
  }
  return out;
}

export function findPeaks(
  samples: EditedSample[],
  options: FindPeaksOptions = {},
): Peak[] {
  const drop = options.drop ?? 0.25;
  const minGapSec = options.minGapSec ?? 8.0;
  const sustainSec = options.sustainSec ?? 5.0;
  const lookaheadSec = options.lookaheadSec ?? 6.0;
  const smoothWindowSec = options.smoothWindowSec ?? 2.5;
  if (samples.length === 0) return [];

  // Median sample spacing of the edited series (the source rate is
  // uniform; cuts only remove samples).
  const spacings: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const d = samples[i].sourceT - samples[i - 1].sourceT;
    if (d > 0) spacings.push(d);
  }
  const dt = spacings.length > 0 ? percentile(spacings, 50) : 0.5;
  const la = Math.max(2, Math.round(lookaheadSec / dt));
  const sus = Math.max(1, Math.round(sustainSec / dt));
  // The smoothing window spans ~smoothWindowSec in total (the Python
  // reference's window formula gives 3 samples at its 2 s keyframe
  // interval, a similar total span). A wider window would smear a
  // brief occlusion dip into a depression long enough to defeat the
  // sustained-fall rule below.
  let win = Math.max(3, Math.round(smoothWindowSec / dt));
  if (win % 2 === 0) win += 1;
  const s = smoothSeries(samples.map((x) => x.score), win);
  const floor = 0.5 * percentile(s, 90);
  if (floor <= 0) return [];

  const candidates: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] < floor) continue;
    const j = Math.min(s.length, i + la);
    if (j <= i + 1) continue;
    let windowMin = Infinity;
    let belowAt = -1;
    for (let k = i + 1; k < j; k++) {
      if (s[k] < windowMin) windowMin = s[k];
      if (belowAt < 0 && s[k] < (1 - drop) * s[i]) belowAt = k;
    }
    if (belowAt < 0 || windowMin >= (1 - drop) * s[i]) continue;
    const dropAt = belowAt;
    // Sustained: after the fall starts, the score must not come back
    // above 90% of the peak for sustainSec seconds.
    const afterEnd = Math.min(s.length, dropAt + sus);
    if (afterEnd - dropAt >= sus) {
      let returns = false;
      for (let k = dropAt; k < afterEnd; k++) {
        if (s[k] > 0.9 * s[i]) {
          returns = true;
          break;
        }
      }
      if (returns) continue;
    }
    let peak = i;
    for (let k = i; k < dropAt; k++) {
      if (s[k] > s[peak]) peak = k;
    }
    if (candidates.length === 0 || peak - candidates[candidates.length - 1] > 2) {
      candidates.push(peak);
    }
  }

  // Final plateau: the series ends on a full board that was never erased.
  const tail = Math.round(10.0 / dt);
  const lastIdx = s.length - 1;
  if (
    s[lastIdx] >= floor &&
    (candidates.length === 0 ||
      samples[lastIdx].t - samples[candidates[candidates.length - 1]].t > minGapSec)
  ) {
    const start = Math.max(0, s.length - tail);
    let peak = start;
    for (let k = start; k < s.length; k++) {
      if (s[k] > s[peak]) peak = k;
    }
    candidates.push(peak);
  }

  const kept: number[] = [];
  for (const idx of candidates) {
    const prev = kept[kept.length - 1];
    if (prev !== undefined && samples[idx].t - samples[prev].t < minGapSec) {
      if (s[idx] > s[prev]) kept[kept.length - 1] = idx;
    } else {
      kept.push(idx);
    }
  }

  return kept.map((idx) => ({
    index: idx,
    t: samples[idx].t,
    sourceT: samples[idx].sourceT,
    score: s[idx],
  }));
}
