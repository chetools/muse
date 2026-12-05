/**
 * The Best Take board-keyframes sidecar: the writing-score series a
 * ClickRec (Best Take fork) recording produces, consumed by the
 * ClickCut (Best Take fork) post-cut pipeline. The contract is
 * specified in hw-signing-v2/KEYFRAMES-CONTRACT.md.
 */

import { SAMPLE_RATE_HZ } from './score';

export interface KeyframeSample {
  /** Seconds on the recording's active-time clock (pauses excluded). */
  t: number;
  /** Combined writing score (see score.ts), percent scale. */
  score: number;
  /** Edge density, 0..1. */
  edge: number;
  /** Fraction of current edges also present in the previous sample. */
  persist: number;
  /** Thin-stroke (ink) density, 0..1. */
  ink: number;
}

export interface KeyframesSidecar {
  version: 1;
  kind: 'besttake-keyframes';
  /** Filename of the recording this series belongs to. */
  sourceFile: string;
  /** Active-time duration of the recording, seconds. */
  durationActiveSec: number;
  sampleRateHz: number;
  samples: KeyframeSample[];
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

export function buildSidecar(
  sourceFile: string,
  durationActiveSec: number,
  samples: KeyframeSample[],
): KeyframesSidecar {
  return {
    version: 1,
    kind: 'besttake-keyframes',
    sourceFile,
    durationActiveSec: round4(Math.max(0, durationActiveSec)),
    sampleRateHz: SAMPLE_RATE_HZ,
    samples: samples.map((s) => ({
      t: round4(s.t),
      score: round4(s.score),
      edge: round4(s.edge),
      persist: round4(s.persist),
      ink: round4(s.ink),
    })),
  };
}

/** `clip-003.webm` -> `clip-003.keyframes.json` (alongside the recording). */
export function keyframesFilenameFor(videoFilename: string): string {
  const trimmed = videoFilename.trim();
  if (!trimmed) return 'recording.keyframes.json';
  const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  const lastDot = trimmed.lastIndexOf('.');
  const base = lastDot > lastSlash + 1 ? trimmed.slice(0, lastDot) : trimmed;
  return `${base}.keyframes.json`;
}

const SETTINGS_KEY = 'clickrec-besttake-keyframes-enabled';

/** Settings toggle persistence, following the pipLayout localStorage pattern. */
export function loadKeyframesEnabled(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (raw === null || raw === undefined) return true; // default ON in this fork
    return raw !== '0';
  } catch {
    return true;
  }
}

export function saveKeyframesEnabled(enabled: boolean): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, enabled ? '1' : '0');
  } catch {
    // Storage can be unavailable (private mode); the toggle still
    // applies for the session.
  }
}
