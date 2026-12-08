import type { RecordingPhase, ResolutionPreset, StorageTier } from '../types/clickrec';
import { formatElapsedMmSs } from './ClassroomFeedbackHud';

export interface RecordingPanelProps {
  resolution: ResolutionPreset;
  onResolutionChange: (preset: ResolutionPreset) => void;
  /** The manual recording phase; 'idle' means no recording is running. */
  recordingPhase: RecordingPhase;
  onStartRecording: () => void;
  onStopRecording: () => void;
  /** Pause while recording, resume while paused. */
  onPauseResume: () => void;
  elapsedMs: number;
  storageTier: StorageTier;
  directoryName: string | null;
  folderPermissionPending: boolean;
  folderError: string | null;
  folderBlocked?: boolean;
  onPickFolder: () => void;
  recordError: string | null;
  /**
   * Why recording cannot start right now (the folder gate), or null
   * when it can. When set, Start Recording is disabled and this
   * reason stands beside it — visible without clicking anything.
   */
  recordBlockReason?: string | null;
}

const TIER_LABELS: Record<StorageTier, string> = {
  'fs-access': 'File System (direct to disk)',
  opfs: 'OPFS storage',
  blob: 'Blob Download storage',
};

const PHASE_LABEL: Record<Exclude<RecordingPhase, 'idle'>, string> = {
  recording: 'Recording',
  paused: 'Paused — press Resume to continue recording.',
};

export function RecordingPanel({
  resolution,
  onResolutionChange,
  recordingPhase,
  onStartRecording,
  onStopRecording,
  onPauseResume,
  elapsedMs,
  storageTier,
  directoryName,
  folderPermissionPending,
  folderError,
  folderBlocked,
  onPickFolder,
  recordError,
  recordBlockReason,
}: RecordingPanelProps) {
  const recording = recordingPhase !== 'idle';
  return (
    <section aria-label="Recording" className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
        Recording
      </h2>

      {recordError && <p className="text-sm text-[var(--rec-red)]">{recordError}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Resolution:</span>
        <button
          type="button"
          data-testid="res-1080p"
          aria-pressed={resolution === '1080p30'}
          disabled={recording}
          onClick={() => onResolutionChange('1080p30')}
          className={`rounded-lg px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
            resolution === '1080p30'
              ? 'bg-[var(--accent-amber)] text-black'
              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          }`}
        >
          1080p30
        </button>
        <button
          type="button"
          data-testid="res-720p"
          aria-pressed={resolution === '720p30'}
          disabled={recording}
          onClick={() => onResolutionChange('720p30')}
          className={`rounded-lg px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
            resolution === '720p30'
              ? 'bg-[var(--accent-amber)] text-black'
              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          }`}
        >
          720p30
        </button>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">Save recordings to folder</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="pick-folder-btn"
            onClick={onPickFolder}
            className="rounded-lg bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium"
          >
            {folderPermissionPending ? 'Reconnect Folder' : 'Choose folder…'}
          </button>
          <span data-testid="storage-tier" className="text-sm text-[var(--text-secondary)]">
            Storage: {TIER_LABELS[storageTier]}
          </span>
        </div>
        {folderPermissionPending && directoryName && (
          <span className="text-sm text-[var(--text-secondary)]">
            Click Reconnect Folder to grant access again.
          </span>
        )}
        <p data-testid="folder-hint" className="text-sm text-[var(--text-secondary)]">
          First create a folder for recordings — for example ClickRec
          Recordings inside Documents — then choose that folder here. Chrome blocks Documents, Downloads and Desktop
          themselves.
        </p>
        {folderError && (
          <p role="alert" className="text-sm text-[var(--rec-red)]">
            {folderError}
          </p>
        )}
        {folderBlocked && (
          <button
            type="button"
            data-testid="pick-folder-retry-btn"
            onClick={onPickFolder}
            className="self-start rounded-lg bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium"
          >
            Choose a different folder
          </button>
        )}
      </div>

      {/* While recording, this row stacks ABOVE the full-window HUD
          layers (all pointer-events-none): Stop and Pause/Resume stay
          visible and clickable in every phase, PAUSED included. */}
      <div
        className={`flex flex-wrap items-center gap-2 ${
          recording
            ? 'relative z-[70] rounded-xl bg-[var(--bg-elevated)] p-2 shadow-lg'
            : ''
        }`}
        data-testid="record-controls"
      >
        {recording ? (
          <>
            <button
              type="button"
              data-testid="stop-recording-btn"
              onClick={onStopRecording}
              className="rounded-lg bg-[var(--rec-red-strong)] px-4 py-2 text-sm font-bold text-white"
            >
              Stop Recording
            </button>
            <button
              type="button"
              data-testid="record-pause-toggle-btn"
              onClick={onPauseResume}
              className="rounded-lg bg-[var(--accent-amber)] px-4 py-2 text-sm font-bold text-black"
              title="Pause or resume the recording (the space bar works too)"
            >
              {recordingPhase === 'recording' ? 'Pause' : 'Resume'}
            </button>
            <span data-testid="record-status" className="text-sm font-semibold">
              {PHASE_LABEL[recordingPhase as Exclude<RecordingPhase, 'idle'>]}
            </span>
            <span data-testid="record-elapsed" className="mono-num text-sm text-[var(--text-secondary)]">
              {formatElapsedMmSs(elapsedMs)} recorded
            </span>
          </>
        ) : (
          <>
            <button
              type="button"
              data-testid="start-recording-btn"
              onClick={onStartRecording}
              disabled={recordBlockReason != null}
              className="rounded-lg bg-[var(--rec-red)] px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Start Recording
            </button>
            {recordBlockReason != null && (
              <span data-testid="start-block-reason" className="text-sm">
                {recordBlockReason}
              </span>
            )}
          </>
        )}
      </div>

      {!recording && (
        <p className="text-sm text-[var(--text-secondary)]">
          Press Start Recording here at the laptop to record. While recording you can pause
          and resume; press Stop Recording to finish, and the recording is saved as one take
          in your homework folder.
        </p>
      )}
    </section>
  );
}
