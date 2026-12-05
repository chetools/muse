import { describe, expect, it } from 'vitest';
import {
  inkMapFromPixels,
  inkNovelty,
  noveltyFilter,
  INK_MAP_HEIGHT,
  INK_MAP_WIDTH,
  type InkMap,
} from './novelty';

function emptyMap(): InkMap {
  return {
    width: INK_MAP_WIDTH,
    height: INK_MAP_HEIGHT,
    data: new Uint8Array(INK_MAP_WIDTH * INK_MAP_HEIGHT),
  };
}

/** Vertical bars in the left half. */
function mapA(): InkMap {
  const m = emptyMap();
  for (let y = 6; y < INK_MAP_HEIGHT - 6; y++) {
    for (let x = 4; x < INK_MAP_WIDTH / 2; x++) {
      if (x % 12 < 3) m.data[y * INK_MAP_WIDTH + x] = 1;
    }
  }
  return m;
}

/** The same map translated by (dx, dy) — the same board, re-captured. */
function shifted(m: InkMap, dx: number, dy: number): InkMap {
  const out = emptyMap();
  for (let y = 0; y < INK_MAP_HEIGHT; y++) {
    for (let x = 0; x < INK_MAP_WIDTH; x++) {
      if (!m.data[y * INK_MAP_WIDTH + x]) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < INK_MAP_WIDTH && ny < INK_MAP_HEIGHT) {
        out.data[ny * INK_MAP_WIDTH + nx] = 1;
      }
    }
  }
  return out;
}

/** Horizontal bars across the full width — different writing. */
function mapB(): InkMap {
  const m = emptyMap();
  for (let y = 4; y < INK_MAP_HEIGHT - 4; y++) {
    if (y % 12 >= 3) continue;
    for (let x = 4; x < INK_MAP_WIDTH - 4; x++) {
      m.data[y * INK_MAP_WIDTH + x] = 1;
    }
  }
  return m;
}

describe('inkMapFromPixels', () => {
  it('maps a flat frame to no ink and a stroked frame to ink', () => {
    const flat = new Uint8Array(240 * 180).fill(230);
    expect(inkMapFromPixels(flat, 240, 180).data.reduce((a, b) => a + b, 0)).toBe(0);

    const strokes = new Uint8Array(240 * 180).fill(230);
    for (let y = 10; y < 170; y++) {
      for (let x = 0; x < 240; x++) {
        if (x % 24 < 6) strokes[y * 240 + x] = 30;
      }
    }
    const ink = inkMapFromPixels(strokes, 240, 180);
    expect(ink.width).toBe(INK_MAP_WIDTH);
    expect(ink.height).toBe(INK_MAP_HEIGHT);
    expect(ink.data.reduce((a, b) => a + b, 0)).toBeGreaterThan(200);
  });
});

describe('inkNovelty', () => {
  it('measures ~0 for an identical map, even shifted by a few pixels', () => {
    const a = mapA();
    expect(inkNovelty(a, a).newInkFraction).toBe(0);
    const fr = inkNovelty(shifted(a, 2, -1), a);
    expect(fr.newInkFraction).toBeLessThan(0.05);
    expect(fr.diceDifference).toBeLessThan(0.1);
  });

  it('measures high novelty for a disjoint map', () => {
    const fr = inkNovelty(mapB(), mapA());
    expect(fr.newInkFraction).toBeGreaterThan(0.22);
    expect(fr.diceDifference).toBeGreaterThan(0.3);
  });
});

describe('noveltyFilter', () => {
  it('rejects the same content re-captured at a shift, keeps new content', () => {
    const a = mapA();
    const decisions = noveltyFilter([
      { item: 'first', ink: a },
      { item: 'same-again', ink: shifted(a, -2, 2) },
      { item: 'rewritten', ink: mapB() },
    ]);
    expect(decisions.map((d) => [d.item, d.kept])).toEqual([
      ['first', true],
      ['same-again', false],
      ['rewritten', true],
    ]);
    expect(decisions[1].newInkFraction).toBeLessThan(0.22);
    expect(decisions[2].newInkFraction).toBeGreaterThanOrEqual(0.22);
    expect(decisions[2].diceDifference).toBeGreaterThanOrEqual(0.3);
  });

  it('compares against the previously KEPT item, not the previous candidate', () => {
    const a = mapA();
    const decisions = noveltyFilter([
      { item: 'a', ink: a },
      { item: 'a-shifted', ink: shifted(a, 1, 1) },
      { item: 'a-shifted-again', ink: shifted(a, 2, 0) },
    ]);
    // Both re-captures are compared to the kept original and rejected.
    expect(decisions.map((d) => d.kept)).toEqual([true, false, false]);
  });
});
