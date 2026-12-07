/**
 * The monitoring session: the student app's one recording workflow.
 *
 * Start Monitoring (a button at the laptop) starts the click
 * detector listening. The clicker is then a remote control: each
 * detected click toggles recording <-> paused. Only recorded spans
 * are kept — the recorder is paused between spans, so paused time
 * never reaches the intermediate file at all. Stop Monitoring ends
 * the session and the kept spans, joined, become one take.
 *
 * This module is the pure state machine behind that workflow: it
 * owns the phase, the toggle gating (the shared single-click
 * TriggerFsm, so a click, the on-screen toggle button and the
 * spacebar all pass the same 1,750 ms cooldown), the span list, and
 * the keep-ranges the take is closed with. It is driven with two
 * clocks supplied by the caller:
 * - a wall clock (ms) for the cooldown gate, and
 * - the recorder's active-time clock (ms of media actually
 *   recorded, paused intervals excluded — RecorderEngine's
 *   getActiveElapsedMs), in which span boundaries are recorded.
 *
 * Click boundaries sit at the click's onset, not at the moment the
 * detection was delivered: a pause click's sound is captured by the
 * recorder for exactly the detection's age (delivery time minus
 * onset time, both on the audio context's clock), so the span's
 * keep-range ends that many milliseconds before the pause took
 * effect. Nothing before the onset is touched, so no speech is
 * clipped; the click itself is never in the kept media. A resume
 * click happens while the recorder is paused — nothing of it is
 * captured — so span starts need no trim.
 */

import { TriggerFsm } from '../core/triggerFsm';

export type MonitorPhase = 'idle' | 'listening' | 'recording' | 'paused';

/** A recorded span shorter than this is not kept as its own segment. */
export const MIN_SPAN_MS = 1000;

export interface MonitorSpan {
  /** Start, in recorder active time (ms). */
  startMs: number;
  /** End, in recorder active time (ms): the kept media ends here. */
  endMs: number;
}

interface RawSpan {
  startMs: number;
  /** When the pause took effect (active ms), or null while open. */
  endEffectMs: number | null;
  /** Captured-click tail to cut from the end (the detection's age). */
  endTrimMs: number;
}

export interface ToggleOutcome {
  accepted: boolean;
  /** Why a toggle was refused, when it was. */
  reason?: 'cooldown' | 'not-monitoring';
  phase: MonitorPhase;
}

export class MonitorSession {
  private readonly fsm: TriggerFsm;
  private phase: MonitorPhase = 'idle';
  private spans: RawSpan[] = [];
  private acceptedToggles = 0;

  constructor(cooldownMs = 1750) {
    this.fsm = new TriggerFsm({
      mode: 'single',
      cooldownMs,
      doubleClickWindowMs: 900,
      armed: false,
    });
  }

  getPhase(): MonitorPhase {
    return this.phase;
  }

  /** True once any click has been accepted (the recorder has run). */
  hasMedia(): boolean {
    return this.spans.length > 0;
  }

  getAcceptedToggles(): number {
    return this.acceptedToggles;
  }

  /** Begins monitoring: idle -> listening, the detector is armed. */
  start(): void {
    if (this.phase !== 'idle') return;
    this.fsm.setConfig({ armed: true });
    this.phase = 'listening';
  }

  /**
   * One toggle act — a detected click, the on-screen toggle button,
   * or the spacebar; all three are the same act to this machine.
   * `activeNowMs` is the recorder's active clock at delivery (0 and
   * frozen while the recorder has not started / is paused);
   * `onsetAgeMs` is how long before delivery the click's onset
   * occurred (0 for the mirror controls, which capture no click).
   */
  toggle(wallNowMs: number, activeNowMs: number, onsetAgeMs: number): ToggleOutcome {
    if (this.phase === 'idle') {
      return { accepted: false, reason: 'not-monitoring', phase: this.phase };
    }
    const result = this.fsm.onClick(wallNowMs);
    if (!result.triggered) {
      return { accepted: false, reason: 'cooldown', phase: this.phase };
    }
    this.acceptedToggles += 1;
    const age = Number.isFinite(onsetAgeMs) ? Math.max(0, onsetAgeMs) : 0;
    switch (this.phase) {
      case 'listening':
        this.spans.push({ startMs: Math.max(0, activeNowMs), endEffectMs: null, endTrimMs: 0 });
        this.phase = 'recording';
        break;
      case 'recording': {
        const open = this.spans[this.spans.length - 1];
        if (open && open.endEffectMs === null) {
          open.endEffectMs = Math.max(open.startMs, activeNowMs);
          open.endTrimMs = age;
        }
        this.phase = 'paused';
        break;
      }
      case 'paused':
        this.spans.push({ startMs: Math.max(0, activeNowMs), endEffectMs: null, endTrimMs: 0 });
        this.phase = 'recording';
        break;
    }
    return { accepted: true, phase: this.phase };
  }

  /**
   * Ends the session (Stop Monitoring). An open span closes at the
   * recorder's current active time with no trim — a manual stop is
   * not a click, so nothing needs cutting from its end.
   */
  finish(activeNowMs: number): void {
    const open = this.spans[this.spans.length - 1];
    if (open && open.endEffectMs === null) {
      open.endEffectMs = Math.max(open.startMs, activeNowMs);
      open.endTrimMs = 0;
    }
    this.fsm.setConfig({ armed: false });
    this.phase = 'idle';
  }

  /** Abandons the session without keeping anything (an error path). */
  reset(): void {
    this.spans = [];
    this.acceptedToggles = 0;
    this.fsm.setConfig({ armed: false });
    this.fsm.reset();
    this.phase = 'idle';
  }

  /**
   * The session's segments, as the student made them: raw spans with
   * their ends placed at the click onsets. A span shorter than
   * MIN_SPAN_MS is merged into its neighbour rather than kept as a
   * fragment — the previous segment simply extends over it (or, for
   * a short first span, the following segment reaches back to its
   * start). Merging changes only the segment list; the kept media
   * (keepRanges) is the same either way, so no speech is lost.
   */
  segments(): MonitorSpan[] {
    const raw: MonitorSpan[] = [];
    for (const span of this.spans) {
      if (span.endEffectMs === null) continue;
      const endMs = Math.max(span.startMs, span.endEffectMs - span.endTrimMs);
      raw.push({ startMs: span.startMs, endMs });
    }
    const merged: MonitorSpan[] = [];
    for (const span of raw) {
      const prev = merged[merged.length - 1];
      if (prev && span.endMs - span.startMs < MIN_SPAN_MS) {
        prev.endMs = span.endMs;
      } else {
        merged.push({ ...span });
      }
    }
    if (merged.length > 1 && merged[0].endMs - merged[0].startMs < MIN_SPAN_MS) {
      const first = merged.shift() as MonitorSpan;
      merged[0].startMs = first.startMs;
    }
    return merged;
  }

  /**
   * The ranges of the intermediate file that make the take: every
   * raw span, with the captured click tail cut from each pause-ended
   * span's end. Built from the raw spans, not the merged segment
   * list — merging a short span into its neighbours joins their
   * media, but the click tails at the boundaries between them are
   * still cut. Ranges are in seconds, in order, non-overlapping;
   * the gaps between them are exactly the click tails.
   */
  keepRanges(): Array<{ startSec: number; endSec: number }> {
    const ranges: Array<{ startSec: number; endSec: number }> = [];
    for (const span of this.spans) {
      if (span.endEffectMs === null) continue;
      const startSec = Math.round(span.startMs) / 1000;
      const endSec = Math.round(Math.max(span.startMs, span.endEffectMs - span.endTrimMs)) / 1000;
      if (endSec > startSec) ranges.push({ startSec, endSec });
    }
    return ranges;
  }

  /** Total kept duration (seconds) the closed take should have. */
  keptDurationSec(): number {
    return this.keepRanges().reduce((sum, r) => sum + (r.endSec - r.startSec), 0);
  }
}
