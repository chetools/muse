/**
 * The post-cut keyframes pipeline, as pure functions: sidecar series
 * in, final-timeline peaks out. Still capture and the novelty filter
 * (which needs captured frames) run after this; see stills.ts and
 * novelty.ts.
 */

import { applyCutsToSeries, type CutInterval, type EditedSample, type KeyframesSidecar } from './series';
import { findPeaks, type FindPeaksOptions, type Peak } from './peaks';

export interface DerivePeaksResult {
  editedSamples: EditedSample[];
  peaks: Peak[];
}

export function derivePeaks(
  sidecar: KeyframesSidecar,
  cuts: CutInterval[],
  guardSec = 1.0,
  peakOptions: FindPeaksOptions = {},
): DerivePeaksResult {
  const { samples } = applyCutsToSeries(sidecar.samples, cuts, guardSec);
  const peaks = findPeaks(samples, peakOptions);
  return { editedSamples: samples, peaks };
}

/** `HHMMSS` for a time in seconds, as in the Python reference's filenames. */
export function formatHhmmss(seconds: number): string {
  const t = Math.max(0, Math.round(seconds));
  const hh = String(Math.floor(t / 3600)).padStart(2, '0');
  const mm = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
  const ss = String(t % 60).padStart(2, '0');
  return `${hh}${mm}${ss}`;
}

/** board_001_000107.jpg — numbered by kept order, named by FINAL time. */
export function stillFilename(index: number, finalTimeSec: number): string {
  return `board_${String(index + 1).padStart(3, '0')}_${formatHhmmss(finalTimeSec)}.jpg`;
}

export interface FinalPeakRecord {
  file: string;
  finalTimeSec: number;
  sourceTimeSec: number;
  score: number;
  novelty: number;
  dice: number;
}

export interface FinalKeyframesJson {
  version: 1;
  kind: 'besttake-keyframes-final';
  sourceFile: string;
  peaks: FinalPeakRecord[];
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

export function buildFinalKeyframesJson(
  sourceFile: string,
  peaks: Array<{
    file: string;
    finalTimeSec: number;
    sourceTimeSec: number;
    score: number;
    novelty: number;
    dice: number;
  }>,
): FinalKeyframesJson {
  return {
    version: 1,
    kind: 'besttake-keyframes-final',
    sourceFile,
    peaks: peaks.map((p) => ({
      file: p.file,
      finalTimeSec: round4(p.finalTimeSec),
      sourceTimeSec: round4(p.sourceTimeSec),
      score: round4(p.score),
      novelty: round4(p.novelty),
      dice: round4(p.dice),
    })),
  };
}
