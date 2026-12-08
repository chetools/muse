import { describe, expect, it } from 'vitest';
import {
  createInitialStoreState,
  createPendingTake,
  projectStoreReducer,
} from './projectReducer';
import { SerializedProjectSession, StreamInfo } from '../types/project';
import { computeKeptIntervals } from './timeline';

function mockStream(): StreamInfo {
  return {
    videoCodec: 'avc',
    videoCodecString: 'avc1.640028',
    width: 1280,
    height: 720,
    fps: 30,
    rotation: 0,
    descriptionHex: '',
    audioCodec: 'aac',
    sampleRate: 48000,
    channels: 2,
    audioTracks: [
      { trackIndex: 0, id: 1, codec: 'aac', sampleRate: 48000, channels: 2, language: null, name: 'Track 1' },
    ],
  };
}

describe('projectStoreReducer', () => {
  it('ingests, scans, edits markers, toggles segments, and supports undo/redo', () => {
    let store = createInitialStoreState();
    const file1 = new File(['a'], '2026-12-04 10-00-02.mp4', { type: 'video/mp4' });
    const file2 = new File(['b'], '2026-12-04 10-00-01.mp4', { type: 'video/mp4' });
    const take1 = createPendingTake(file1, store.present.settings, 'take-1');
    const take2 = createPendingTake(file2, store.present.settings, 'take-2');

    store = projectStoreReducer(store, { type: 'ADD_TAKES', takes: [take1, take2] });
    // Sorted chronologically by OBS timestamp: take-2 before take-1
    expect(store.present.takes.map((t) => t.id)).toEqual(['take-2', 'take-1']);
    expect(store.present.activeTakeId).toBe('take-2');

    store = projectStoreReducer(store, {
      type: 'COMPLETE_TAKE_SCAN',
      takeId: 'take-2',
      duration: 10,
      streamInfo: mockStream(),
      waveformPeaks: new Float32Array(800),
    });

    const readyTake = store.present.takes[0];
    expect(readyTake.scanStatus).toBe('ready');
    // A scan only extracts waveform peaks for display: it creates no
    // markers and excludes nothing.
    expect(readyTake.markers).toHaveLength(0);
    expect(readyTake.segments.map((s) => [s.start, s.end, s.excluded])).toEqual([
      [0, 10, false],
    ]);

    // Non-undoable action does not pollute history stack
    const pastLenBefore = store.past.length;
    store = projectStoreReducer(store, { type: 'TOGGLE_TRIM_APPLIED', value: true });
    expect(store.present.trimApplied).toBe(true);
    expect(store.past.length).toBe(pastLenBefore);

    // Manual markers split the segment they fall in, NLE-style, and
    // exclude nothing: the kept intervals are unchanged because a
    // manual split removes nothing at the split point.
    const keptBeforeAdd = computeKeptIntervals(
      store.present.takes[0],
      store.present.settings,
    );
    store = projectStoreReducer(store, { type: 'ADD_MARKER', takeId: 'take-2', time: 5.0 });
    expect(store.present.takes[0].markers).toHaveLength(1);
    expect(store.present.takes[0].markers[0].source).toBe('manual');
    expect(
      store.present.takes[0].segments.map((s) => [s.start, s.end, s.excluded]),
    ).toEqual([
      [0, 5, false],
      [5, 10, false],
    ]);
    expect(
      computeKeptIntervals(store.present.takes[0], store.present.settings).map(
        (k) => [k.takeId, k.start, k.end],
      ),
    ).toEqual(keptBeforeAdd.map((k) => [k.takeId, k.start, k.end]));
    expect(store.past.length).toBe(pastLenBefore + 1);

    const firstSegId = store.present.takes[0].segments[0].id;
    store = projectStoreReducer(store, {
      type: 'TOGGLE_SEGMENT',
      takeId: 'take-2',
      segmentId: firstSegId,
    });
    expect(store.present.takes[0].segments[0].excluded).toBe(true);

    // Undo segment toggle + undo add marker
    store = projectStoreReducer(store, { type: 'UNDO' });
    expect(store.present.takes[0].segments[0].excluded).toBe(false);
    store = projectStoreReducer(store, { type: 'UNDO' });
    expect(store.present.takes[0].markers).toHaveLength(0);

    // Redo back
    store = projectStoreReducer(store, { type: 'REDO' });
    expect(store.present.takes[0].markers).toHaveLength(1);
  });

  it('caps undo stack at 60 entries and restores session metadata', () => {
    let store = createInitialStoreState();
    const f = new File(['a'], '2026-12-04 10-00-01.mp4', { type: 'video/mp4' });
    const t = createPendingTake(f, store.present.settings, 'take-a');
    store = projectStoreReducer(store, { type: 'ADD_TAKES', takes: [t] });
    store = projectStoreReducer(store, {
      type: 'COMPLETE_TAKE_SCAN',
      takeId: 'take-a',
      duration: 10,
      streamInfo: mockStream(),
      waveformPeaks: new Float32Array(800),
    });

    for (let i = 0; i < 75; i++) {
      store = projectStoreReducer(store, {
        type: 'ADD_MARKER',
        takeId: 'take-a',
        time: 0.1 + i * 0.13,
      });
    }
    expect(store.past.length).toBe(60);

    const session: SerializedProjectSession = {
      version: 1,
      savedAt: Date.now(),
      sortMode: 'obs_filename',
      trimApplied: true,
      settings: { ...store.present.settings },
      takes: [
        {
          filename: '2026-12-04 10-00-01.mp4',
          fileSize: f.size,
          selectedAudioTrackIndex: 0,
          markers: [{ id: 'm-saved', time: 4.5, source: 'manual' }],
          segments: [],
        },
      ],
    };

    store = projectStoreReducer(store, { type: 'RESTORE_SESSION_METADATA', session });
    expect(store.present.trimApplied).toBe(true);
    expect(store.present.takes[0].markers).toEqual([{ id: 'm-saved', time: 4.5, source: 'manual' }]);
    // With no saved segments to restore, the rebuilt segments are
    // the whole take split at the manual pin — two kept segments,
    // [0, 4.5] and [4.5, 10].
    expect(store.present.takes[0].segments).toHaveLength(2);
    expect(store.present.takes[0].segments.map((s) => s.excluded)).toEqual([false, false]);
  });
});
