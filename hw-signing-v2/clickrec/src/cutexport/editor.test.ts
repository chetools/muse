import { describe, expect, it } from 'vitest';
import {
  addManualMarker,
  computeCutIntervals,
  computeEditorKeptIntervals,
  deleteMarker,
  type EditorMarker,
} from './editor';

const auto: EditorMarker = { id: 'a1', timeSec: 10, source: 'auto' };
const manual: EditorMarker = { id: 'm1', timeSec: 20, source: 'manual' };

describe('in-session editor model', () => {
  it('derives cut windows only from auto markers, padded either side', () => {
    expect(computeCutIntervals(60, [auto], 1)).toEqual([{ startSec: 9, endSec: 11 }]);
  });

  it('manual markers are neutral: they change neither cuts nor kept intervals', () => {
    const before = computeEditorKeptIntervals(60, [auto], 1);
    const withManual = computeEditorKeptIntervals(60, addManualMarker([auto], 'm1', 20), 1);
    expect(withManual).toEqual(before);
    expect(computeCutIntervals(60, [manual], 1)).toEqual([]);
  });

  it('kept intervals are the complement of the cuts, including for a zero-cut take', () => {
    expect(computeEditorKeptIntervals(60, [], 1)).toEqual([{ startSec: 0, endSec: 60 }]);
    expect(computeEditorKeptIntervals(60, [auto], 1)).toEqual([
      { startSec: 0, endSec: 9 },
      { startSec: 11, endSec: 60 },
    ]);
  });

  it('deletes a marker by id', () => {
    expect(deleteMarker([auto, manual], 'a1')).toEqual([manual]);
  });
});
