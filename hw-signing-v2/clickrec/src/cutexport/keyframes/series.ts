/**
 * Board-keyframes series handling for the Best Take fork of ClickCut.
 *
 * The series is produced by the ClickRec (Best Take fork) recorder as a
 * `.keyframes.json` sidecar; the contract is specified in
 * hw-signing-v2/KEYFRAMES-CONTRACT.md. Everything here is a pure
 * function over plain data.
 */

export interface KeyframeSample {
  /** Seconds; source time in a raw sidecar, final time after cuts. */
  t: number;
  score: number;
  edge: number;
  persist: number;
  ink: number;
}

export interface KeyframesSidecar {
  version: 1;
  kind: 'besttake-keyframes';
  sourceFile: string;
  durationActiveSec: number;
  sampleRateHz: number;
  samples: KeyframeSample[];
}

/** A sample that survived the cut, carrying both timelines. */
export interface EditedSample extends KeyframeSample {
  /** Final-video time (the sample's `t`). */
  sourceT: number;
}

export interface CutInterval {
  startSec: number;
  endSec: number;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Parses and validates a `.keyframes.json` sidecar. Throws with a
 * specific message on any contract violation; callers surface it and
 * otherwise behave as if no sidecar were present.
 */
export function loadSeries(json: unknown): KeyframesSidecar {
  const raw: unknown = typeof json === 'string' ? JSON.parse(json) : json;
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Keyframes sidecar is not a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`Unsupported keyframes sidecar version: ${String(obj.version)}`);
  }
  if (obj.kind !== 'besttake-keyframes') {
    throw new Error('Not a besttake-keyframes sidecar.');
  }
  if (typeof obj.sourceFile !== 'string' || obj.sourceFile.length === 0) {
    throw new Error('Keyframes sidecar has no sourceFile.');
  }
  if (!isFiniteNumber(obj.durationActiveSec) || obj.durationActiveSec < 0) {
    throw new Error('Keyframes sidecar has an invalid durationActiveSec.');
  }
  if (!isFiniteNumber(obj.sampleRateHz) || obj.sampleRateHz <= 0) {
    throw new Error('Keyframes sidecar has an invalid sampleRateHz.');
  }
  if (!Array.isArray(obj.samples)) {
    throw new Error('Keyframes sidecar samples are missing.');
  }
  const samples: KeyframeSample[] = obj.samples.map((entry, i) => {
    const s = entry as Record<string, unknown>;
    if (
      typeof s !== 'object' ||
      s === null ||
      !isFiniteNumber(s.t) ||
      !isFiniteNumber(s.score) ||
      !isFiniteNumber(s.edge) ||
      !isFiniteNumber(s.persist) ||
      !isFiniteNumber(s.ink)
    ) {
      throw new Error(`Keyframes sidecar sample ${i} is malformed.`);
    }
    return { t: s.t, score: s.score, edge: s.edge, persist: s.persist, ink: s.ink };
  });
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].t < samples[i - 1].t) {
      throw new Error('Keyframes sidecar samples are not in time order.');
    }
  }
  return {
    version: 1,
    kind: 'besttake-keyframes',
    sourceFile: obj.sourceFile,
    durationActiveSec: obj.durationActiveSec,
    sampleRateHz: obj.sampleRateHz,
    samples,
  };
}

/**
 * The cuts implied by a take's kept intervals: everything in
 * [0, durationSec] that is not kept, as source-time intervals. This is
 * the bridge from ClickCut's segment model (segments with `excluded`
 * flags, reduced by `computeKeptIntervals` to kept intervals with the
 * click-padding shaves already applied) to the series pipeline.
 */
export function cutsFromKeptIntervals(
  durationSec: number,
  kept: Array<{ start: number; end: number }>,
): CutInterval[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [];
  const sorted = [...kept]
    .filter((k) => k.end > k.start)
    .sort((a, b) => a.start - b.start);
  const cuts: CutInterval[] = [];
  let cursor = 0;
  for (const k of sorted) {
    if (k.start > cursor) cuts.push({ startSec: cursor, endSec: Math.min(k.start, durationSec) });
    cursor = Math.max(cursor, k.end);
  }
  if (cursor < durationSec) cuts.push({ startSec: cursor, endSec: durationSec });
  return cuts.filter((c) => c.endSec - c.startSec > 1e-9);
}

export interface ApplyCutsResult {
  samples: EditedSample[];
  /** mapping[i] is the source time of the sample whose final time is samples[i].t. */
  mapping: Array<{ finalT: number; sourceT: number }>;
}

/**
 * Applies source-time cuts to a series. Each cut is expanded by
 * `guardSec` on both sides (click timing is not frame-accurate; the
 * guard band keeps boundary frames out, as specified in the contract),
 * samples inside an expanded cut are deleted, and survivors are
 * re-timestamped to final time: a sample's final time is its source
 * time minus the total expanded-cut duration before it.
 */
export function applyCutsToSeries(
  samples: KeyframeSample[],
  cuts: CutInterval[],
  guardSec = 1.0,
): ApplyCutsResult {
  const guard = Math.max(0, guardSec);
  const expanded = cuts
    .map((c) => ({
      start: Math.max(0, c.startSec - guard),
      end: Math.max(0, c.endSec + guard),
    }))
    .filter((c) => c.end > c.start)
    .sort((a, b) => a.start - b.start);
  // Merge overlapping expanded cuts.
  const merged: Array<{ start: number; end: number }> = [];
  for (const c of expanded) {
    const prev = merged[merged.length - 1];
    if (prev && c.start <= prev.end) {
      prev.end = Math.max(prev.end, c.end);
    } else {
      merged.push({ ...c });
    }
  }

  const cutDurationBefore = (t: number): number => {
    let total = 0;
    for (const c of merged) {
      if (t <= c.start) break;
      total += Math.min(t, c.end) - c.start;
    }
    return total;
  };
  const isCut = (t: number): boolean =>
    merged.some((c) => t >= c.start && t < c.end);

  const out: EditedSample[] = [];
  const mapping: Array<{ finalT: number; sourceT: number }> = [];
  for (const s of samples) {
    if (isCut(s.t)) continue;
    const finalT = s.t - cutDurationBefore(s.t);
    out.push({ ...s, t: finalT, sourceT: s.t });
    mapping.push({ finalT, sourceT: s.t });
  }
  return { samples: out, mapping };
}
