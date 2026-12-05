/**
 * Content-novelty filtering for board keyframes.
 *
 * A kept still must show different content from the previously kept
 * still — not the same board from a different angle, but the board
 * after an erasure with new writing, or a view that brings in freshly
 * written material. Ported from the Python reference's `novelty()`:
 * each peak's frame is reduced to a binary ink map, and a peak is kept
 * only if, against the previously KEPT peak's ink map,
 *
 *   newInkFraction >= 0.22  AND  Dice difference >= 0.30
 *
 * where newInkFraction is the fraction of the current ink falling
 * where the previous map (dilated by 1 px of registration slack) has
 * none. Because two captures of the same board are never registered
 * to the pixel, the previous map is aligned by the best of the small
 * integer shifts dx, dy in [-3..3] — the shift that MINIMISES novelty
 * (the Python uses phase correlation over ±8 px on its larger maps;
 * at this map size an exhaustive small-shift search is equivalent and
 * simpler). Identical content measures near zero on both fractions;
 * rewritten content measures well above zero on both.
 */

export const INK_MAP_WIDTH = 120;
export const INK_MAP_HEIGHT = 90;

export interface InkMap {
  width: number;
  height: number;
  /** Row-major binary array, 1 = stroke. */
  data: Uint8Array;
}

function boxBlur(grey: Float32Array, width: number, height: number, radius: number): Float32Array {
  const tmp = new Float32Array(width * height);
  const out = new Float32Array(width * height);
  const span = 2 * radius + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let acc = 0;
    for (let x = -radius; x <= radius; x++) acc += grey[row + Math.min(width - 1, Math.max(0, x))];
    for (let x = 0; x < width; x++) {
      tmp[row + x] = acc / span;
      acc += grey[row + Math.min(width - 1, x + radius + 1)] - grey[row + Math.max(0, x - radius)];
    }
  }
  for (let x = 0; x < width; x++) {
    let acc = 0;
    for (let y = -radius; y <= radius; y++) acc += tmp[Math.min(height - 1, Math.max(0, y)) * width + x];
    for (let y = 0; y < height; y++) {
      out[y * width + x] = acc / span;
      acc += tmp[Math.min(height - 1, y + radius + 1) * width + x] - tmp[Math.max(0, y - radius) * width + x];
    }
  }
  return out;
}

/**
 * Reduces a greyscale frame to a 120x90 binary ink map: block-average
 * downscale, then a stroke is a pixel differing from its 9-px
 * neighbourhood mean by more than 25 grey levels, on the dark side
 * for a light board (frame mean > 110) and the light side for a dark
 * board — the same hat-transform approximation the ClickRec fork's
 * ink score uses.
 */
export function inkMapFromPixels(
  grey: Uint8Array | Float32Array,
  width: number,
  height: number,
): InkMap {
  const small = new Float32Array(INK_MAP_WIDTH * INK_MAP_HEIGHT);
  for (let oy = 0; oy < INK_MAP_HEIGHT; oy++) {
    const y0 = Math.floor((oy * height) / INK_MAP_HEIGHT);
    const y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * height) / INK_MAP_HEIGHT));
    for (let ox = 0; ox < INK_MAP_WIDTH; ox++) {
      const x0 = Math.floor((ox * width) / INK_MAP_WIDTH);
      const x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * width) / INK_MAP_WIDTH));
      let sum = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          sum += grey[y * width + x];
          n++;
        }
      }
      small[oy * INK_MAP_WIDTH + ox] = sum / n;
    }
  }
  let mean = 0;
  for (let i = 0; i < small.length; i++) mean += small[i];
  mean /= small.length;
  const blurred = boxBlur(small, INK_MAP_WIDTH, INK_MAP_HEIGHT, 4);
  const lightBoard = mean > 110;
  const data = new Uint8Array(INK_MAP_WIDTH * INK_MAP_HEIGHT);
  for (let i = 0; i < small.length; i++) {
    const diff = lightBoard ? blurred[i] - small[i] : small[i] - blurred[i];
    data[i] = diff > 25 ? 1 : 0;
  }
  return { width: INK_MAP_WIDTH, height: INK_MAP_HEIGHT, data };
}

export interface InkFractions {
  newInkFraction: number;
  diceDifference: number;
}

function fractionsAtShift(cur: InkMap, prev: InkMap, dx: number, dy: number): InkFractions {
  const { width, height } = cur;
  let curInk = 0;
  let prevInk = 0;
  let inter = 0;
  let newInk = 0;
  const prevAt = (x: number, y: number): number => {
    const px = x - dx;
    const py = y - dy;
    if (px < 0 || py < 0 || px >= width || py >= height) return 0;
    return prev.data[py * width + px];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = cur.data[y * width + x];
      const p = prevAt(x, y);
      // Previous ink dilated by 1 px (registration slack), for the
      // new-ink test only; the Dice test uses the undilated overlap.
      let pDil = p;
      if (!pDil) {
        for (let oy = -1; oy <= 1 && !pDil; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if (prevAt(x + ox, y + oy)) {
              pDil = 1;
              break;
            }
          }
        }
      }
      if (c) {
        curInk++;
        if (p) inter++;
        if (!pDil) newInk++;
      }
      if (p) prevInk++;
    }
  }
  return {
    newInkFraction: newInk / Math.max(curInk, 1),
    diceDifference: 1 - (2 * inter) / Math.max(curInk + prevInk, 1),
  };
}

/**
 * Novelty of `cur` against `prev`: the fractions at the integer shift
 * in [-3..3]^2 with the smallest Dice difference (the best overlap —
 * the true registration), tie-broken by the smallest new-ink
 * fraction. Selecting on the Dice difference matters: several shifts
 * can make the new-ink fraction zero for identical content while
 * overlapping the strokes badly, and the fractions must be reported
 * at the registration that actually aligns the two maps.
 */
export function inkNovelty(cur: InkMap, prev: InkMap): InkFractions {
  let best: InkFractions | null = null;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const fr = fractionsAtShift(cur, prev, dx, dy);
      if (
        !best ||
        fr.diceDifference < best.diceDifference ||
        (fr.diceDifference === best.diceDifference &&
          fr.newInkFraction < best.newInkFraction)
      ) {
        best = fr;
      }
    }
  }
  return best!;
}

export interface NoveltyOptions {
  minNovelty?: number;
  minDice?: number;
}

export interface NoveltyDecision<T> {
  item: T;
  kept: boolean;
  /** Against the previously KEPT item; 1/1 for the first item. */
  newInkFraction: number;
  diceDifference: number;
}

/**
 * Filters candidate peaks (in time order, each with its ink map) to
 * those showing enough new content against the previously kept peak.
 */
export function noveltyFilter<T>(
  candidates: Array<{ item: T; ink: InkMap }>,
  options: NoveltyOptions = {},
): Array<NoveltyDecision<T>> {
  const minNovelty = options.minNovelty ?? 0.22;
  const minDice = options.minDice ?? 0.3;
  const decisions: Array<NoveltyDecision<T>> = [];
  let lastKeptInk: InkMap | null = null;
  for (const cand of candidates) {
    if (!lastKeptInk) {
      decisions.push({ item: cand.item, kept: true, newInkFraction: 1, diceDifference: 1 });
      lastKeptInk = cand.ink;
      continue;
    }
    const fr = inkNovelty(cand.ink, lastKeptInk);
    const kept = fr.newInkFraction >= minNovelty && fr.diceDifference >= minDice;
    decisions.push({
      item: cand.item,
      kept,
      newInkFraction: fr.newInkFraction,
      diceDifference: fr.diceDifference,
    });
    if (kept) lastKeptInk = cand.ink;
  }
  return decisions;
}
