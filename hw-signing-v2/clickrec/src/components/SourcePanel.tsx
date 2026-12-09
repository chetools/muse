import { useState } from 'react';
import {
  buildVdoDirectorUrl,
  generateVdoRoomId,
  isIriunCameraLabel,
} from '../sources/vdoNinja';

export type SourceKindUi = 'phone' | 'local' | 'vdo' | 'iriun';

export interface SourcePanelProps {
  cameras: MediaDeviceInfo[];
  mainDeviceId: string;
  onMainDeviceChange: (deviceId: string) => void;
  secondDeviceId: string;
  onSecondDeviceChange: (deviceId: string) => void;
  /** The secondary source currently shown in the PiP preview, or null when off. */
  activeSource: SourceKindUi | null;
  onToggleSource: (kind: SourceKindUi, on: boolean) => void;
  onOpenPhonePanel: () => void;
  phoneStatus: string;
  cameraError: string | null;
  sourceNote: string | null;
  duplicateWarning: boolean;
  /** True once a VDO.Ninja tab capture is live in the preview. */
  vdoCaptured: boolean;
  onCaptureVdoTab: () => void;
  /** The Iriun phone camera device, when one is currently connected. */
  iriunCamera: MediaDeviceInfo | null;
  onRecheckDevices: () => void;
}

function deviceLabel(device: MediaDeviceInfo, index: number, fallback: string): string {
  const base =
    device.label && device.label.trim().length > 0
      ? device.label
      : `${fallback} ${index + 1}`;
  return isIriunCameraLabel(device.label) ? `${base} (Iriun)` : base;
}

const TOGGLES: Array<{ kind: SourceKindUi; label: string; testId: string }> = [
  { kind: 'phone', label: 'WebRTC', testId: 'source-phone' },
  { kind: 'vdo', label: 'VDONinja', testId: 'source-vdo' },
  { kind: 'iriun', label: 'Iriun', testId: 'source-iriun' },
  { kind: 'local', label: 'Webcam 2', testId: 'source-local-camera' },
];

export function SourcePanel({
  cameras,
  mainDeviceId,
  onMainDeviceChange,
  secondDeviceId,
  onSecondDeviceChange,
  activeSource,
  onToggleSource,
  onOpenPhonePanel,
  phoneStatus,
  cameraError,
  sourceNote,
  duplicateWarning,
  vdoCaptured,
  onCaptureVdoTab,
  iriunCamera,
  onRecheckDevices,
}: SourcePanelProps) {
  const [vdoRoomId] = useState(() => generateVdoRoomId());
  const vdoDirectorUrl = buildVdoDirectorUrl(vdoRoomId);
  const [vdoOpened, setVdoOpened] = useState(false);

  return (
    <section aria-label="Camera sources" className="flex flex-col gap-2">
      {cameraError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-950/70 px-2.5 py-1.5 text-[11px] text-rose-100"
        >
          {cameraError}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <label
          htmlFor="main-camera-select"
          className="text-xs font-medium text-[var(--text-secondary)]"
        >
          Main Camera
        </label>
        <select
          id="main-camera-select"
          data-testid="main-camera-select"
          value={mainDeviceId}
          onChange={(event) => onMainDeviceChange(event.target.value)}
          className="min-h-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-xs text-[var(--text-primary)]"
        >
          {cameras.length === 0 && <option value="">No camera available</option>}
          {cameras.map((camera, index) => (
            <option key={`${camera.deviceId}-${index}`} value={camera.deviceId}>
              {deviceLabel(camera, index, 'Camera')}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--text-secondary)]">2nd Camera (PiP)</span>
          {activeSource && (
            <span className="text-[10px] font-semibold uppercase tracking-wide text-teal-400">
              Active
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {TOGGLES.map(({ kind, label, testId }) => {
            const on = activeSource === kind;
            return (
              <button
                key={kind}
                type="button"
                role="switch"
                aria-checked={on}
                data-testid={testId}
                onClick={() => onToggleSource(kind, !on)}
                className={`min-h-7 rounded-lg px-2 text-xs font-medium transition ${
                  on
                    ? 'bg-[var(--accent)] font-semibold text-[#090b10]'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {activeSource === 'local' && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-2">
          <label
            htmlFor="second-camera-select"
            className="text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Webcam 2
          </label>
          <select
            id="second-camera-select"
            data-testid="second-camera-select"
            value={secondDeviceId}
            onChange={(event) => onSecondDeviceChange(event.target.value)}
            className="min-h-7 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-xs text-[var(--text-primary)]"
          >
            {cameras.length === 0 && <option value="">No camera available</option>}
            {cameras.map((camera, index) => (
              <option key={`${camera.deviceId}-${index}`} value={camera.deviceId}>
                {deviceLabel(camera, index, 'Camera')}
              </option>
            ))}
          </select>
          {duplicateWarning && (
            <div
              role="alert"
              className="rounded border border-amber-500/40 bg-amber-950/60 px-2 py-1 text-[11px] text-amber-200"
            >
              Same as Main Camera — choose another device.
            </div>
          )}
        </div>
      )}

      {activeSource === 'phone' && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Phone Status</span>
            <span data-testid="phone-connection-status" className="font-medium text-[var(--text-primary)]">
              {phoneStatus}
            </span>
          </div>
          <button
            type="button"
            data-testid="phone-panel-open-btn"
            onClick={onOpenPhonePanel}
            className="min-h-7 rounded-lg bg-[var(--accent-teal)] px-3 text-xs font-semibold text-[#090b10] transition hover:bg-teal-300"
          >
            Pair Phone via QR
          </button>
        </div>
      )}

      {activeSource === 'vdo' && (
        <div
          className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-2 text-xs"
          data-testid="vdo-panel"
        >
          {vdoCaptured ? (
            <>
              <p className="text-[11px] text-[var(--text-secondary)]" data-testid="vdo-status">
                VDO.Ninja tab captured.
              </p>
              <button
                type="button"
                data-testid="vdo-capture-btn"
                onClick={onCaptureVdoTab}
                className="min-h-7 rounded-lg bg-[var(--accent-teal)] px-3 text-xs font-semibold text-[#090b10] hover:bg-teal-300"
              >
                Re-capture Tab
              </button>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <a
                data-testid="vdo-open-btn"
                href={vdoDirectorUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => setVdoOpened(true)}
                className="inline-flex min-h-7 items-center justify-center rounded-lg bg-[var(--accent-teal)] px-2 text-center text-[11px] font-semibold text-[#090b10] hover:bg-teal-300"
              >
                1. Open VDO.Ninja
              </a>
              <button
                type="button"
                data-testid="vdo-capture-btn"
                onClick={onCaptureVdoTab}
                disabled={!vdoOpened}
                className="min-h-7 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 text-[11px] font-semibold text-[var(--text-primary)] hover:border-teal-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                2. Capture Tab
              </button>
            </div>
          )}
        </div>
      )}

      {activeSource === 'iriun' && (
        <div
          className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-2 text-xs"
          data-testid="iriun-panel"
        >
          {iriunCamera ? (
            <p className="text-[11px] text-teal-300" data-testid="iriun-status">
              Connected: {iriunCamera.label}
            </p>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-secondary)]">
                Waiting for{' '}
                <a
                  href="https://iriun.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-teal-300 underline"
                >
                  Iriun
                </a>
              </span>
              <button
                type="button"
                data-testid="iriun-recheck-btn"
                onClick={onRecheckDevices}
                className="min-h-6 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-teal-400"
              >
                Check
              </button>
            </div>
          )}
        </div>
      )}

      {sourceNote && (
        <p className="rounded bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
          {sourceNote}
        </p>
      )}
    </section>
  );
}
