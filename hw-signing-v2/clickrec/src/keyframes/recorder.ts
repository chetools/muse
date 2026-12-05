/**
 * Live sampler for the board-keyframes series.
 *
 * While a recording is active, this draws the compositor canvas — the
 * same canvas `PipCompositor.getStream()` records — into a 320x176
 * scratch canvas at 2 samples/s and scores each sample. Timestamps
 * come from the caller-supplied active-time clock (in the app, the
 * RecorderEngine's `getActiveElapsedMs`, the one clock that also
 * feeds the REC timer, markers and duration), so a pause freezes the
 * series exactly as it freezes the recording: samples whose active
 * time has not advanced are skipped, never duplicated.
 */

import { rgbaToGrey, scoreSample, SAMPLE_HEIGHT, SAMPLE_RATE_HZ, SAMPLE_WIDTH } from './score';
import type { KeyframeSample } from './sidecar';

export interface KeyframesRecorderOptions {
  sampleRateHz?: number;
  /** Test seam: supplies the scratch canvas. Defaults to a real canvas element. */
  createCanvas?: () => HTMLCanvasElement;
}

export class KeyframesRecorder {
  private readonly intervalMs: number;
  private readonly createCanvas: () => HTMLCanvasElement;
  private scratch: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private samples: KeyframeSample[] = [];
  private prevEdgeMap: Uint8Array | null = null;
  private lastSampledActiveSec = -Infinity;

  constructor(options: KeyframesRecorderOptions = {}) {
    const rate = options.sampleRateHz ?? SAMPLE_RATE_HZ;
    this.intervalMs = Math.max(50, Math.round(1000 / rate));
    this.createCanvas =
      options.createCanvas ?? (() => document.createElement('canvas'));
  }

  get isRunning(): boolean {
    return this.timer !== null;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  /**
   * Starts sampling. `getCanvas` returns the canvas being recorded;
   * `getActiveTimeSec` returns the recording's active time in seconds.
   * Either may return null/0 transiently; those ticks are skipped.
   */
  start(
    getCanvas: () => HTMLCanvasElement | null,
    getActiveTimeSec: () => number,
  ): void {
    this.stop();
    this.samples = [];
    this.prevEdgeMap = null;
    this.lastSampledActiveSec = -Infinity;
    this.scratch = this.createCanvas();
    this.scratch.width = SAMPLE_WIDTH;
    this.scratch.height = SAMPLE_HEIGHT;
    this.scratchCtx = this.scratch.getContext('2d', { willReadFrequently: true });
    const tick = () => this.sampleOnce(getCanvas, getActiveTimeSec);
    tick();
    this.timer = setInterval(tick, this.intervalMs);
  }

  /** Stops sampling and returns the series collected so far. */
  stop(): KeyframeSample[] {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.scratch = null;
    this.scratchCtx = null;
    return [...this.samples];
  }

  private sampleOnce(
    getCanvas: () => HTMLCanvasElement | null,
    getActiveTimeSec: () => number,
  ): void {
    const source = getCanvas();
    const ctx = this.scratchCtx;
    if (!source || !ctx || source.width === 0 || source.height === 0) return;
    const activeSec = getActiveTimeSec();
    if (!Number.isFinite(activeSec)) return;
    // Paused (or not yet started): active time has not advanced, and
    // the recording contains no new media for this interval either.
    if (activeSec - this.lastSampledActiveSec < 0.4) return;
    try {
      ctx.drawImage(source, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const image = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const grey = rgbaToGrey(image.data, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const scored = scoreSample(grey, SAMPLE_WIDTH, SAMPLE_HEIGHT, this.prevEdgeMap);
      this.prevEdgeMap = scored.edgeMap;
      this.lastSampledActiveSec = activeSec;
      this.samples.push({
        t: activeSec,
        score: scored.score,
        edge: scored.edge,
        persist: scored.persist,
        ink: scored.ink,
      });
    } catch {
      // A transient canvas state (source mid-resize) skips one sample;
      // the series is a guide, not a record of evidence.
    }
  }
}
