/**
 * No-signal microphone detection (used by App.tsx).
 *
 * Windows lists the same audio hardware several times — the physical
 * endpoint plus "Default -" and "Communications -" aliases — and for
 * some devices only one of those entries actually delivers audio:
 * the others acquire successfully but stay silent. Once the audio
 * engine is running, this tracker watches the recording-mix analyser
 * and reports when the signal has stayed essentially at zero for a
 * continuous stretch, so the UI can warn the user to try the other
 * entry that names the same device.
 */

/** Peak deviation (0..1 of full scale) at or below which a sample of
 * the time-domain signal counts as silence. */
export const NO_SIGNAL_PEAK_THRESHOLD = 0.01;

/** Continuous silence required before the warning is raised. */
export const NO_SIGNAL_DURATION_MS = 3000;

/**
 * Peak absolute deviation from the centre line of byte time-domain
 * data (as produced by AnalyserNode.getByteTimeDomainData), scaled to
 * 0..1. Digital silence (all bytes 128) yields exactly 0.
 */
export function peakDeviationFromTimeDomain(data: Uint8Array): number {
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const d = Math.abs(data[i] - 128) / 128;
    if (d > peak) peak = d;
  }
  return peak;
}

/**
 * Tracks continuous silence. `update` returns true once the level has
 * stayed at or below the threshold for at least the required
 * duration; any above-threshold level (or an explicit `reset`, e.g.
 * on a device change) clears the warning immediately.
 */
export class NoSignalTracker {
  private silentSinceMs: number | null = null;

  constructor(
    private readonly threshold: number = NO_SIGNAL_PEAK_THRESHOLD,
    private readonly durationMs: number = NO_SIGNAL_DURATION_MS,
  ) {}

  update(level: number, nowMs: number): boolean {
    if (level > this.threshold) {
      this.silentSinceMs = null;
      return false;
    }
    if (this.silentSinceMs === null) {
      this.silentSinceMs = nowMs;
      return false;
    }
    return nowMs - this.silentSinceMs >= this.durationMs;
  }

  reset(): void {
    this.silentSinceMs = null;
  }
}
