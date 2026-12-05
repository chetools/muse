/**
 * Cut & Export panel of the combined Best Take app.
 *
 * A take arrives here directly from the Record panel on Stop — video
 * and click markers, with no file picking. The default face is
 * deliberately simple: play the take, Export for YouTube. The full
 * editor (markers and cuts) is behind the Edit button.
 *
 * Editor rules mirror the standalone ClickCut fork: only detected
 * ('auto') markers cut (a padded window either side); manual markers
 * are neutral. In the editor, D or Delete removes the selected
 * marker and M adds a manual marker at the playhead, both guarded
 * against text entry (see keyboardShortcuts.ts, copied from the
 * standalone fork).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addManualMarker,
  computeCutIntervals,
  computeEditorKeptIntervals,
  deleteMarker,
  type EditorMarker,
} from './editor';
import { shouldDeleteSelectedMarker, isTextEntryTarget } from './keyboardShortcuts';

export interface CutTakeData {
  id: string;
  title: string;
  /** Playable object URL for the take's closed MP4 (or its intermediate). */
  videoUrl: string | null;
  /** The take's video as a Blob/File, for export. */
  videoBlob: Blob | null;
  durationSec: number;
  markers: EditorMarker[];
  closedFileName: string;
}

export interface CutExportPanelProps {
  take: CutTakeData | null;
  /** Called after the take's markers/cuts change, so the project autosaves. */
  onTakeEdited?: (takeId: string, markers: EditorMarker[]) => void;
  onSaveBundle?: () => void;
  onOpenBundle?: (file: File) => void;
  bundleNote?: string | null;
}

/** Triggers a browser download for a Blob. */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function formatTime(sec: number): string {
  const t = Math.max(0, Math.round(sec));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export function CutExportPanel({ take, onTakeEdited, onSaveBundle, onOpenBundle, bundleNote }: CutExportPanelProps) {
  const [editing, setEditing] = useState(false);
  const [markers, setMarkers] = useState<EditorMarker[]>([]);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bundleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMarkers(take?.markers ?? []);
    setSelectedMarkerId(null);
    setNote(null);
    setEditing(false);
  }, [take?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const durationSec = take?.durationSec ?? 0;
  const cuts = useMemo(() => computeCutIntervals(durationSec, markers), [durationSec, markers]);
  const kept = useMemo(
    () => computeEditorKeptIntervals(durationSec, markers),
    [durationSec, markers],
  );

  const updateMarkers = useCallback(
    (next: EditorMarker[]) => {
      setMarkers(next);
      if (take) onTakeEdited?.(take.id, next);
    },
    [take, onTakeEdited],
  );

  // Editor shortcuts: D / Delete removes the selected marker; M adds a
  // manual marker at the playhead. Both are inert in text entry.
  useEffect(() => {
    if (!editing) return;
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (
        shouldDeleteSelectedMarker({
          key: ev.key,
          hasModifier: ev.ctrlKey || ev.metaKey || ev.altKey,
          target,
          dialogOpen: false,
          hasActiveTake: Boolean(take),
          selectedMarkerId,
        })
      ) {
        if (selectedMarkerId) {
          updateMarkers(deleteMarker(markers, selectedMarkerId));
          setSelectedMarkerId(null);
          ev.preventDefault();
        }
        return;
      }
      if (
        (ev.key === 'm' || ev.key === 'M') &&
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey &&
        !isTextEntryTarget(target)
      ) {
        const at = videoRef.current?.currentTime ?? 0;
        updateMarkers(
          addManualMarker(markers, `manual-${Date.now()}`, Math.round(at * 100) / 100),
        );
        ev.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, markers, selectedMarkerId, take, updateMarkers]);

  const exportForYouTube = useCallback(async () => {
    if (!take?.videoBlob) {
      setNote('This take’s video is not available in this session; reopen the project folder to export it.');
      return;
    }
    if (cuts.length === 0) {
      // Zero-cut one-take path: the closed MP4 is already at the export
      // preset (1080p, constant 30 fps) from the close step.
      downloadBlob(take.videoBlob, take.closedFileName);
      setNote('Exported the closed MP4 for YouTube upload. It is already at 1080p, constant 30 fps.');
      return;
    }
    // With cuts, state the render position plainly (see FORK.md
    // deviation): multi-interval rendering is the standalone ClickCut
    // export pipeline's job, so a divergent second renderer is not
    // built here.
    setNote(
      'This take has cuts. Its kept intervals are settled here; render the cut MP4 with the standalone ClickCut export, which remains the single rendering pipeline (see FORK.md). The uncut closed MP4 stays in the project folder.',
    );
  }, [take, cuts]);

  if (!take) {
    return (
      <section aria-label="Cut and Export" className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Cut &amp; Export</h2>
        <p className="text-sm opacity-80">
          No take yet. Record a take in the Record panel and it will appear here automatically,
          with its click markers — no file picking.
        </p>
        <div className="flex gap-2">
          {onSaveBundle ? (
            <button type="button" onClick={onSaveBundle} className="rounded border px-3 py-1 text-sm">
              Save bundle for transfer
            </button>
          ) : null}
          {onOpenBundle ? (
            <>
              <button type="button" onClick={() => bundleInputRef.current?.click()} className="rounded border px-3 py-1 text-sm">
                Open bundle…
              </button>
              <input
                ref={bundleInputRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onOpenBundle(file);
                  e.target.value = '';
                }}
              />
            </>
          ) : null}
        </div>
        {bundleNote ? <p className="text-sm">{bundleNote}</p> : null}
      </section>
    );
  }

  return (
    <section aria-label="Cut and Export" className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">Cut &amp; Export — {take.title}</h2>
      {take.videoUrl ? (
        <video ref={videoRef} src={take.videoUrl} controls className="w-full rounded" />
      ) : (
        <p className="text-sm opacity-80">Preview unavailable for this take in this session.</p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void exportForYouTube()} className="rounded border px-3 py-1 text-sm font-medium">
          Export for YouTube
        </button>
        <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing} className="rounded border px-3 py-1 text-sm">
          {editing ? 'Close editor' : 'Edit'}
        </button>
        {onSaveBundle ? (
          <button type="button" onClick={onSaveBundle} className="rounded border px-3 py-1 text-sm">
            Save bundle for transfer
          </button>
        ) : null}
        {onOpenBundle ? (
          <>
            <button type="button" onClick={() => bundleInputRef.current?.click()} className="rounded border px-3 py-1 text-sm">
              Open bundle…
            </button>
            <input
              ref={bundleInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onOpenBundle(file);
                e.target.value = '';
              }}
            />
          </>
        ) : null}
      </div>

      {editing ? (
        <div className="rounded border p-3">
          <p className="text-sm">
            Markers: detected markers cut a padded window either side; manual markers are neutral.
            Press M to add a marker at the playhead; select a marker and press D or Delete to remove it.
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {markers.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  aria-pressed={selectedMarkerId === m.id}
                  onClick={() => {
                    setSelectedMarkerId(m.id);
                    if (videoRef.current) videoRef.current.currentTime = m.timeSec;
                  }}
                  className="rounded border px-2 py-1 text-sm"
                >
                  {formatTime(m.timeSec)} — {m.source === 'auto' ? 'detected (cuts)' : 'manual (neutral)'}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm">
            Kept: {kept.map((k) => `${formatTime(k.startSec)}–${formatTime(k.endSec)}`).join(', ') || 'nothing'}
          </p>
        </div>
      ) : null}

      {note ? <p className="text-sm">{note}</p> : null}
      {bundleNote ? <p className="text-sm">{bundleNote}</p> : null}
    </section>
  );
}
