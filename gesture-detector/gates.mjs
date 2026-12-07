// gates.mjs — pure gesture-acceptance logic for the gesture detector
// feasibility test. No DOM, no MediaPipe imports.
//
// Coordinates are normalised to [0, 1]: x increases to the right, y
// increases downwards. handSize is a fraction of frame width.
// stillnessMax is a fraction of frame width (Euclidean wrist movement).
// shoulderMargin is a fraction of frame height.

export const DEFAULT_CONFIG = {
  startHoldMs: 500, // hold time for Thumb_Up (start), in milliseconds (ms)
  stopHoldMs: 750, // hold time for Open_Palm (stop), in ms
  lockoutMs: 3000, // samples ignored after an accepted gesture, in ms
  minScoreStart: 0.5, // minimum recogniser score for Thumb_Up (start)
  minScoreStop: 0.65, // minimum recogniser score for Open_Palm (stop)
  minHandSize: 0.04, // minimum hand bounding-box width, fraction of frame width
  stillnessMax: 0.02, // maximum wrist movement during a hold, fraction of frame width
  shoulderMargin: 0.05, // wrist may be this far below the shoulder line, fraction of frame height
};

const GESTURE_FOR_STATE = {
  paused: 'Thumb_Up',
  recording: 'Open_Palm',
};

export function createDetector(config) {
  const cfg = { ...DEFAULT_CONFIG, ...(config || {}) };

  let state = 'paused';
  let candidate = null; // { gesture, startMs, startX, startY }
  let lockoutUntil = -Infinity;

  function result(event, rejection, shoulderMissing) {
    return {
      state,
      candidate: candidate
        ? {
            gesture: candidate.gesture,
            progress: Math.min(
              1,
              Math.max(0, (candidate.nowMs - candidate.startMs) / candidate.holdMs),
            ),
          }
        : null,
      event: event || null,
      rejection: rejection || null,
      shoulderMissing: !!shoulderMissing,
    };
  }

  const detector = {
    config: cfg,
    get state() {
      return state;
    },
    update(sample, nowMs) {
      const shoulderMissing = !!sample && sample.shoulderY === null;

      // Lockout: after an accepted gesture, samples are ignored.
      if (nowMs < lockoutUntil) {
        if (sample) {
          candidate = null;
          return result(null, 'lockout', shoulderMissing);
        }
        return result(null, null, shoulderMissing);
      }

      // No hand: any candidate lapses silently.
      if (!sample) {
        candidate = null;
        return result(null, null, false);
      }

      const expected = GESTURE_FOR_STATE[state];

      // Gate 0 (state): only the gesture for the current state counts.
      if (sample.category !== expected) {
        candidate = null;
        return result(null, 'wrong-state', shoulderMissing);
      }

      // Gate 1 (score): the threshold depends on the candidate gesture —
      // Thumb_Up (start) uses minScoreStart, Open_Palm (stop) minScoreStop.
      const scoreThreshold = expected === 'Thumb_Up' ? cfg.minScoreStart : cfg.minScoreStop;
      if (sample.score < scoreThreshold) {
        candidate = null;
        return result(null, 'score', shoulderMissing);
      }

      // Gate 2 (size).
      if (sample.handSize < cfg.minHandSize) {
        candidate = null;
        return result(null, 'size', shoulderMissing);
      }

      // Gate 3 (shoulder): wrist at or above shoulderY + shoulderMargin
      // passes (y increases downwards, so "above" is the smaller value).
      // When shoulderY is null the gate passes and the result is flagged
      // through shoulderMissing.
      if (
        sample.shoulderY !== null &&
        sample.wrist.y > sample.shoulderY + cfg.shoulderMargin
      ) {
        candidate = null;
        return result(null, 'shoulder', shoulderMissing);
      }

      // Start a new candidate if none is running for this gesture.
      if (!candidate || candidate.gesture !== expected) {
        candidate = {
          gesture: expected,
          startMs: nowMs,
          nowMs,
          startX: sample.wrist.x,
          startY: sample.wrist.y,
          holdMs: state === 'paused' ? cfg.startHoldMs : cfg.stopHoldMs,
        };
        return result(null, null, shoulderMissing);
      }

      // Gate 4 (stillness): wrist must stay within stillnessMax of its
      // position at candidate start.
      const dx = sample.wrist.x - candidate.startX;
      const dy = sample.wrist.y - candidate.startY;
      if (Math.hypot(dx, dy) > cfg.stillnessMax) {
        candidate = null;
        return result(null, 'stillness', shoulderMissing);
      }

      candidate.nowMs = nowMs;

      // Acceptance: the hold time has elapsed with every gate satisfied.
      if (nowMs - candidate.startMs >= candidate.holdMs) {
        const type = state === 'paused' ? 'start' : 'stop';
        state = state === 'paused' ? 'recording' : 'paused';
        candidate = null;
        lockoutUntil = nowMs + cfg.lockoutMs;
        return result({ type, atMs: nowMs }, null, shoulderMissing);
      }

      return result(null, null, shoulderMissing);
    },
  };

  return detector;
}
