/**
 * Board-keyframes scoring for the Best Take fork of ClickRec.
 *
 * Pure functions over greyscale pixel arrays; the reference algorithm is
 * the Python `extract_boards_v5.py` (`score_warp`). The combined score
 * keeps the reference's 25/75 form:
 *
 *   score = 100 * (0.25 * ink + 0.75 * persistentEdgeDensity)
 *
 * where `ink` is a thin-stroke density and `persistentEdgeDensity` is
 * the fraction of all pixels that are edges in this sample and were
 * also edges (within ±1 px) in the previous sample. Deviations from
 * the reference, forced by running live in a browser at record time:
 *
 * - No board detection and no perspective warp. The reference warps
 *   the detected board quadrilateral to a canonical rectangle before
 *   scoring; the recorder scores the full composited frame instead.
 *   The ClickCut fork compares rectified stills for content novelty,
 *   which is where the warp matters; the series only needs a signal
 *   that rises as writing accumulates and falls when it is erased.
 * - The ink term approximates the reference's 21x21 morphological
 *   blackhat/tophat (on its 480x360 warp) with a difference from a
 *   9-px box mean on the 320x176 sample: a pixel counts as ink when it
 *   differs from its neighbourhood mean by more than 25 grey levels,
 *   on the dark side for a light board and the light side for a dark
 *   board (board brightness = frame mean, as in the reference).
 * - Edges are a simple gradient-magnitude threshold, not Canny.
 */

export const SAMPLE_WIDTH = 320;
export const SAMPLE_HEIGHT = 176;
export const SAMPLE_RATE_HZ = 2;

const EDGE_GRADIENT_THRESHOLD = 32;
const INK_DIFFERENCE_THRESHOLD = 25;
const LIGHT_BOARD_MEAN = 110;

export interface SampleScores {
  /** Edge density: fraction of pixels whose gradient exceeds the threshold. */
  edge: number;
  /** Fraction of current edge pixels also present (±1 px) in the previous sample. */
  persist: number;
  /** Thin-stroke (ink) density, 0..1. */
  ink: number;
  /** Combined score, on the reference's percent scale. */
  score: number;
  /** Edge map of this sample, to pass back as the next sample's previous map. */
  edgeMap: Uint8Array;
}

/** Converts an RGBA buffer (ImageData.data layout) to greyscale luminance. */
export function rgbaToGrey(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const grey = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    grey[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return grey;
}

/** Gradient magnitude (max of the two central differences) per pixel. */
export function gradientMagnitudes(
  grey: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const mag = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const dx = Math.abs(grey[i + 1] - grey[i - 1]);
      const dy = Math.abs(grey[i + width] - grey[i - width]);
      mag[i] = Math.min(255, Math.max(dx, dy));
    }
  }
  return mag;
}

export function edgeMapFromGrey(
  grey: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const mag = gradientMagnitudes(grey, width, height);
  const edges = new Uint8Array(width * height);
  for (let i = 0; i < mag.length; i++) {
    edges[i] = mag[i] > EDGE_GRADIENT_THRESHOLD ? 1 : 0;
  }
  return edges;
}

/** Mean gradient magnitude, normalised to 0..1. */
export function edgeScore(grey: Uint8Array, width: number, height: number): number {
  const mag = gradientMagnitudes(grey, width, height);
  let sum = 0;
  for (let i = 0; i < mag.length; i++) sum += mag[i];
  return sum / mag.length / 255;
}

/**
 * Fraction of current edge pixels that have a previous-sample edge
 * pixel within ±1 px. With no previous map, returns the current edge
 * density, mirroring the reference's first-frame behaviour.
 */
export function persistenceScore(
  edges: Uint8Array,
  prevEdges: Uint8Array | null,
  width: number,
  height: number,
): number {
  let edgeCount = 0;
  let persistent = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (!edges[i]) continue;
      edgeCount++;
      if (!prevEdges) continue;
      let found = false;
      for (let dy = -1; dy <= 1 && !found; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          if (prevEdges[yy * width + xx]) {
            found = true;
            break;
          }
        }
      }
      if (found) persistent++;
    }
  }
  if (edgeCount === 0) return 0;
  if (!prevEdges) {
    // First sample: the reference substitutes the edge density itself.
    return edgeCount / edges.length;
  }
  return persistent / edgeCount;
}

/** Separable box blur with the given radius, edge-clamped. */
function boxBlur(grey: Uint8Array, width: number, height: number, radius: number): Float32Array {
  const tmp = new Float32Array(width * height);
  const out = new Float32Array(width * height);
  const span = 2 * radius + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let acc = 0;
    for (let x = -radius; x <= radius; x++) {
      acc += grey[row + Math.min(width - 1, Math.max(0, x))];
    }
    for (let x = 0; x < width; x++) {
      tmp[row + x] = acc / span;
      const xOut = Math.max(0, x - radius);
      const xIn = Math.min(width - 1, x + radius + 1);
      acc += grey[row + xIn] - grey[row + xOut];
    }
  }
  for (let x = 0; x < width; x++) {
    let acc = 0;
    for (let y = -radius; y <= radius; y++) {
      acc += tmp[Math.min(height - 1, Math.max(0, y)) * width + x];
    }
    for (let y = 0; y < height; y++) {
      out[y * width + x] = acc / span;
      const yOut = Math.max(0, y - radius);
      const yIn = Math.min(height - 1, y + radius + 1);
      acc += tmp[yIn * width + x] - tmp[yOut * width + x];
    }
  }
  return out;
}

/**
 * Thin-stroke density: fraction of pixels differing from their 9-px
 * neighbourhood mean by more than the threshold, on the side the
 * board's brightness selects (dark strokes on a light board, light
 * strokes on a dark board). Wide features — a torso, a shadow — sit
 * near their own neighbourhood mean and contribute almost nothing.
 */
export function inkScore(grey: Uint8Array, width: number, height: number): number {
  let mean = 0;
  for (let i = 0; i < grey.length; i++) mean += grey[i];
  mean /= grey.length;
  const blurred = boxBlur(grey, width, height, 4);
  const lightBoard = mean > LIGHT_BOARD_MEAN;
  let ink = 0;
  for (let i = 0; i < grey.length; i++) {
    const diff = lightBoard ? blurred[i] - grey[i] : grey[i] - blurred[i];
    if (diff > INK_DIFFERENCE_THRESHOLD) ink++;
  }
  return ink / grey.length;
}

/** Scores one greyscale sample against the previous sample's edge map. */
export function scoreSample(
  grey: Uint8Array,
  width: number,
  height: number,
  prevEdgeMap: Uint8Array | null,
): SampleScores {
  const edgeMap = edgeMapFromGrey(grey, width, height);
  let edgeCount = 0;
  for (let i = 0; i < edgeMap.length; i++) edgeCount += edgeMap[i];
  const edge = edgeCount / edgeMap.length;
  const persist = persistenceScore(edgeMap, prevEdgeMap, width, height);
  const ink = inkScore(grey, width, height);
  // The persistence term enters as a density (fraction of all pixels
  // that are persistent edges), as in the reference: persist is the
  // fraction of current edges that persisted, so their product is the
  // persistent-edge density.
  const persistentDensity = prevEdgeMap ? persist * edge : edge;
  const score = 100 * (0.25 * ink + 0.75 * persistentDensity);
  return { edge, persist, ink, score, edgeMap };
}
