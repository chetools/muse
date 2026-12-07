import { useEffect, useRef, useState } from 'react';
import { NativeDialog } from './NativeDialog';
import type {
  CalibrationOutcome,
  CalibrationPcmCapture,
} from '../types/clickrec';

export interface CalibrationModalProps {
  open: boolean;
  onClose: () => void;
  /** Step 1 capture: 6 s while the student clicks (5 clicks). */
  onCaptureClicks: () => Promise<CalibrationPcmCapture>;
  /** Step 2 capture: 4 s while the student speaks a sentence. */
  onCaptureSpeech: () => Promise<CalibrationPcmCapture>;
  /** Builds the template and runs the separation check. */
  onAnalyze: (
    clicks: CalibrationPcmCapture,
    speech: CalibrationPcmCapture,
  ) => CalibrationOutcome;
  onApply: (outcome: CalibrationOutcome) => void;
}

type Phase =
  | 'idle'
  | 'capturing-clicks'
  | 'clicks-done'
  | 'capturing-speech'
  | 'done'
  | 'error';

const CLICKS_SECONDS = 6;
const SPEECH_SECONDS = 4;

export function CalibrationModal({
  open,
  onClose,
  onCaptureClicks,
  onCaptureSpeech,
  onAnalyze,
  onApply,
}: CalibrationModalProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [outcome, setOutcome] = useState<CalibrationOutcome | null>(null);
  const [errorText, setErrorText] = useState<string>('');
  const [secondsLeft, setSecondsLeft] = useState(CLICKS_SECONDS);
  const clicksRef = useRef<CalibrationPcmCapture | null>(null);
  const generationRef = useRef(0);

  useEffect(() => {
    if (open) {
      generationRef.current += 1;
      setPhase('idle');
      setOutcome(null);
      setErrorText('');
      setSecondsLeft(CLICKS_SECONDS);
      clicksRef.current = null;
    }
  }, [open ]);

  useEffect(() => {
    if (phase !== 'capturing-clicks' && phase !== 'capturing-speech') return;
    setSecondsLeft(phase === 'capturing-clicks' ? CLICKS_SECONDS : SPEECH_SECONDS);
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [phase]);

  if (!open) return null;

  const startClicks = async () => {
    const generation = ++generationRef.current;
    setPhase('capturing-clicks');
    setErrorText('');
    try {
      const captured = await onCaptureClicks();
      if (generationRef.current !== generation) return; // cancelled mid-capture
      clicksRef.current = captured;
      setPhase('clicks-done');
    } catch (err) {
      if (generationRef.current !== generation) return;
      setErrorText(err instanceof Error ? err.message : 'Calibration capture failed.');
      setPhase('error');
    }
  };

  const startSpeech = async () => {
    const generation = ++generationRef.current;
    setPhase('capturing-speech');
    setErrorText('');
    try {
      const speech = await onCaptureSpeech();
      if (generationRef.current !== generation) return;
      const clicks = clicksRef.current;
      if (!clicks) throw new Error('The click capture was lost; please start again.');
      setOutcome(onAnalyze(clicks, speech));
      setPhase('done');
    } catch (err) {
      if (generationRef.current !== generation) return;
      setErrorText(err instanceof Error ? err.message : 'Calibration capture failed.');
      setPhase('error');
    }
  };

  const handleCancel = () => {
    generationRef.current += 1; // abort any in-flight capture without throwing
    onClose();
  };

  const handleApply = () => {
    if (outcome && outcome.separationOk) onApply(outcome);
    onClose();
  };

  const retry = () => {
    clicksRef.current = null;
    setOutcome(null);
    setPhase('idle');
  };

  return (
    <NativeDialog open={open} onClose={handleCancel} title="Clicker Calibration">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Calibration records <strong>your clicker</strong> and <strong>your voice</strong> in
          this room, and builds a template from them. While monitoring, a sound toggles
          recording only if it matches your clicker&rsquo;s level, spectrum and shape —
          speech does not. Both steps use the microphone and the distance you will
          record with.
        </p>

        {phase === 'idle' && (
          <>
            <p className="text-sm">
              <strong>Step 1 of 2 — your clicks.</strong> Press Start, then click your
              clicker <strong>5 times</strong>, about once per second, during the
              6-second capture.
            </p>
            <button
              type="button"
              data-testid="calibration-start-btn"
              onClick={() => void startClicks()}
              className="self-start rounded-lg bg-[var(--accent-teal)] px-3 py-2 text-sm font-semibold text-black"
            >
              Start: record my clicks
            </button>
          </>
        )}

        {phase === 'capturing-clicks' && (
          <p className="text-sm font-medium" aria-live="polite">
            Listening for clicks… {secondsLeft} s remaining. Click the clicker now —
            5 clicks, once per second.
          </p>
        )}

        {phase === 'clicks-done' && (
          <>
            <p className="text-sm">
              <strong>Step 2 of 2 — your voice.</strong> Press Start, then speak a
              sentence at your normal recording volume — for example, read this aloud:
              &ldquo;The quick brown fox jumps over the lazy dog, and then it ran
              across the field.&rdquo; ClickRec checks that your voice cannot imitate
              your clicker; if it can, calibration will not be accepted and it will
              tell you what to change.
            </p>
            <button
              type="button"
              data-testid="calibration-speech-btn"
              onClick={() => void startSpeech()}
              className="self-start rounded-lg bg-[var(--accent-teal)] px-3 py-2 text-sm font-semibold text-black"
            >
              Start: record my voice
            </button>
          </>
        )}

        {phase === 'capturing-speech' && (
          <p className="text-sm font-medium" aria-live="polite">
            Listening to your voice… {secondsLeft} s remaining. Speak the sentence now,
            at your normal recording volume.
          </p>
        )}

        {phase === 'error' && (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-[var(--rec-red)]">Calibration failed: {errorText}</p>
            <button
              type="button"
              data-testid="calibration-start-btn"
              onClick={() => void startClicks()}
              className="self-start rounded-lg bg-[var(--accent-teal)] px-3 py-2 text-sm font-semibold text-black"
            >
              Start again
            </button>
          </div>
        )}

        {phase === 'done' && outcome && (
          <div className="flex flex-col gap-2">
            <p
              className={`text-sm ${outcome.separationOk ? '' : 'text-[var(--rec-red)]'}`}
              aria-live="polite"
              data-testid="calibration-message"
            >
              {outcome.separationMessage}
            </p>
            {outcome.separationOk && outcome.template && (
              <p className="text-sm">
                Template: <strong>{outcome.template.clickCount} clicks</strong> · click
                peak <strong>{outcome.template.peakMedian.toFixed(2)}</strong> ·
                high-frequency share{' '}
                <strong>
                  {Math.round(outcome.template.highBandFractionMedian * 100)}%
                </strong>{' '}
                · detector cutoff{' '}
                <strong>{outcome.result.recommendedCutoffHz} Hz</strong>
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {outcome.separationOk && (
                <button
                  type="button"
                  data-testid="calibration-apply-btn"
                  onClick={handleApply}
                  className="rounded-lg bg-[var(--accent-amber)] px-3 py-2 text-sm font-semibold text-black"
                >
                  Apply
                </button>
              )}
              <button
                type="button"
                data-testid="calibration-retry-btn"
                onClick={retry}
                className="rounded-lg bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium"
              >
                {outcome.separationOk ? 'Retry' : 'Calibrate again'}
              </button>
            </div>
          </div>
        )}

        <div>
          <button
            type="button"
            data-testid="calibration-cancel-btn"
            onClick={handleCancel}
            className="rounded-lg bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium"
          >
            Cancel
          </button>
        </div>
      </div>
    </NativeDialog>
  );
}
