import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECORDING_MODE,
  RECORDING_MODE_KEY,
  loadRecordingMode,
  saveRecordingMode,
} from './recordingModeStore';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    map,
  };
}

describe('recordingModeStore', () => {
  it('defaults to clip-per-click when nothing was saved', () => {
    expect(loadRecordingMode(fakeStorage())).toBe(DEFAULT_RECORDING_MODE);
    expect(DEFAULT_RECORDING_MODE).toBe('clip-per-click');
  });

  it('round-trips both modes', () => {
    const storage = fakeStorage();
    saveRecordingMode('continuous', storage);
    expect(storage.map.get(RECORDING_MODE_KEY)).toBe('continuous');
    expect(loadRecordingMode(storage)).toBe('continuous');
    saveRecordingMode('clip-per-click', storage);
    expect(loadRecordingMode(storage)).toBe('clip-per-click');
  });

  it('ignores a value that is not a recording mode', () => {
    expect(loadRecordingMode(fakeStorage({ [RECORDING_MODE_KEY]: 'bogus' }))).toBe(
      DEFAULT_RECORDING_MODE,
    );
  });

  it('falls back to the default when storage is unavailable', () => {
    expect(loadRecordingMode(null)).toBe(DEFAULT_RECORDING_MODE);
    expect(() => saveRecordingMode('continuous', null)).not.toThrow();
  });

  it('survives a storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadRecordingMode(throwing)).toBe(DEFAULT_RECORDING_MODE);
    expect(() => saveRecordingMode('continuous', throwing)).not.toThrow();
  });
});
