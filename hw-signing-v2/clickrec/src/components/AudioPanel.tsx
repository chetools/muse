export interface AudioPanelProps {
  microphones: MediaDeviceInfo[];
  micDeviceId: string;
  onMicDeviceChange: (deviceId: string) => void;
  chimeEnabled: boolean;
  onChimeChange: (enabled: boolean) => void;
  audioError: string | null;
}

function micLabel(device: MediaDeviceInfo, index: number): string {
  return device.label && device.label.trim().length > 0
    ? device.label
    : `Microphone ${index + 1}`;
}

export function AudioPanel({
  microphones,
  micDeviceId,
  onMicDeviceChange,
  chimeEnabled,
  onChimeChange,
  audioError,
}: AudioPanelProps) {
  return (
    <section aria-label="Audio" className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
        Audio
      </h2>

      {audioError && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--rec-red)] bg-[var(--rec-red-dim)] px-3 py-2 text-sm"
        >
          {audioError}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor="mic-select" className="text-sm font-medium">
          Microphone
        </label>
        <select
          id="mic-select"
          data-testid="mic-select"
          value={micDeviceId}
          onChange={(event) => onMicDeviceChange(event.target.value)}
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-2 text-sm"
        >
          {microphones.length === 0 && <option value="">Default Microphone</option>}
          {microphones.map((mic, index) => (
            <option key={`${mic.deviceId}-${index}`} value={mic.deviceId}>
              {micLabel(mic, index)}
            </option>
          ))}
        </select>
        <p className="text-xs text-[var(--text-muted)]">
          Only this microphone is recorded. Phone and VDO.Ninja preview audio is muted — it is
          never played through your speakers or mixed into the recording.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={chimeEnabled}
          data-testid="chime-toggle"
          onClick={() => onChimeChange(!chimeEnabled)}
          className={`rounded-lg px-3 py-2 text-sm font-medium ${
            chimeEnabled
              ? 'bg-[var(--accent-teal)] text-black'
              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          }`}
        >
          Chime: {chimeEnabled ? 'On' : 'Off'}
        </button>
      </div>
    </section>
  );
}
