/**
 * Persists the recording mode (Clip-per-Click / Continuous) in
 * localStorage so the choice survives page reloads.
 *
 * Why this exists: the mode used to be plain component state,
 * re-initialised to 'clip-per-click' on every page load. A student
 * who recorded homework takes in Continuous mode, closed the app,
 * and recorded again at the next sitting silently recorded a
 * clip-per-click clip instead — named and counted like a take, shown
 * in Saved Clips, but never registered as a take in the project's
 * project.json, and carrying no embedded take identity, so no later
 * scan could adopt it. The recording was, from the student's side,
 * lost. Restoring the mode the student last chose removes that
 * silent switch; a first-ever visit keeps the historical default.
 */

import type { RecordingMode } from '../types/clickrec';

export const RECORDING_MODE_KEY = 'clickrec-recording-mode';

export const DEFAULT_RECORDING_MODE: RecordingMode = 'clip-per-click';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Access to localStorage can throw in restricted or private contexts.
  }
  return null;
}

/** Loads the persisted recording mode, or the default when none was saved. */
export function loadRecordingMode(storage: StorageLike | null = defaultStorage()): RecordingMode {
  if (!storage) return DEFAULT_RECORDING_MODE;
  try {
    const saved = storage.getItem(RECORDING_MODE_KEY);
    return saved === 'continuous' || saved === 'clip-per-click' ? saved : DEFAULT_RECORDING_MODE;
  } catch {
    return DEFAULT_RECORDING_MODE;
  }
}

/** Saves the recording mode. A storage failure leaves the in-memory mode as-is. */
export function saveRecordingMode(
  mode: RecordingMode,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(RECORDING_MODE_KEY, mode);
  } catch {
    // Quota or privacy-mode failure: the mode still applies this session.
  }
}
