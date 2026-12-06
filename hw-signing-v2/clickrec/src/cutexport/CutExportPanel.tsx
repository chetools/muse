/**
 * Cut & Export panel of the combined Best Take app.
 *
 * This panel is the full editor for the whole project. Every take in
 * the project is listed here; selecting one previews it and allows
 * its markers to be edited. The finished video is the ordered list of
 * parts shown under "Your finished video": by default, each take's
 * kept intervals (the parts left after its detected clicks are cut
 * out), in project order. A take left out of that list can be added
 * at the end or after any part, so a take recorded later can sit in
 * the middle of the finished video.
 *
 * Exporting renders the whole finished video in the browser (see
 * render.ts), except for the fast path: a finished video that is one
 * whole uncut take is that take's closed MP4, exported unchanged.
 * Exporting is refused — with the reason stated in plain words — when
 * a part's take is missing, because rendering anyway would silently
 * produce a shorter video.
 *
 * Editor rules mirror the standalone ClickCut fork: only detected
 * ('auto') markers cut (a padded window either side); manual markers
 * are neutral. In the editor, D or Delete removes the selected
 * marker and M adds a manual marker at the playhead, both guarded
 * against text entry (see keyboardShortcuts.ts).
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
import {
  buildRenderJobs,
  buildSegmentPlan,
  insertTakeSegments,
  nextExportName,
  planDuration,
  planIsBlocked,
  removePlanSegment,
  splitPlanSegmentAt,
  replaceTakeSegments,
  singleUncutTake,
  type PanelTake,
  type PlanSegment,
} from './panelModel';
import { renderSegmentPlan } from './render';

/** Earlier name for a project take, kept so existing imports still resolve. */
export type CutTakeData = PanelTake;

export interface CutExportPanelProps {
  /** All takes in the project, in project order. */
  takes: PanelTake[];
  /** Called with the full updated take list after any marker edit, so the project autosaves. */
  onTakesEdited: (takes: PanelTake[]) => void;
  /** Switches back to the Record panel so the student can record another take. */
  onRecordMore: () => void;
  /** Opens the folder picker so the student can work on a different project folder. */
  onOpenDifferentFolder: () => void;
  /**
   * Names of the files already in the project's Exports folder. The
   * panel numbers each new export itself with nextExportName against
   * this list ("Homework.mp4", then "Homework 2.mp4", ...), so an
   * export never overwrites an earlier one; the coordinator only
   * writes the file it is handed.
   */
  existingExportNames: string[];
  /** Changes when a different project is loaded; the panel then adopts `initialSegments`. */
  projectKey?: string;
  /** The saved plan from the project file, adopted when `projectKey` changes. */
  initialSegments?: PlanSegment[] | null;
  /** Reports the current finished-video plan after any change, so the project file stays current. */
  onPlanChanged?: (plan: PlanSegment[]) => void;
  /** Base name for exported files, usually the homework folder's name. */
  exportBaseName?: string;
  /**
   * Writes the finished video into the project's Exports folder and
   * resolves with where it was saved, for the completion line. When
   * absent, the export falls back to a browser download.
   */
  onExportToFolder?: (blob: Blob, filename: string) => Promise<string>;
}

/** The base name every export is numbered from. */
const EXPORT_BASE_NAME = 'Finished video';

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

export function CutExportPanel({
  takes,
  onTakesEdited,
  onRecordMore,
  onOpenDifferentFolder,
  existingExportNames,
  projectKey,
  initialSegments,
  onPlanChanged,
  exportBaseName,
  onExportToFolder,
}: CutExportPanelProps) {
  // The panel edits its own copy of the take list and reports every
  // change through onTakesEdited; a fresh list from the coordinator
  // (a take recorded, a folder opened) replaces it.
  const [localTakes, setLocalTakes] = useState<PanelTake[]>(takes);
  useEffect(() => {
    setLocalTakes(takes);
  }, [takes]);

  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  // Null means the finished video follows the simple order (takes in
  // project order, cuts applied). Any change to that order — adding a
  // take in the middle, removing a part — is held here explicitly.
  const [explicitPlan, setExplicitPlan] = useState<PlanSegment[] | null>(null);
  const [insertPosition, setInsertPosition] = useState<string>('end');
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const selectedTake =
    localTakes.find((t) => t.id === selectedTakeId) ?? localTakes[0] ?? null;

  useEffect(() => {
    setSelectedMarkerId(null);
    setNote(null);
    setEditing(false);
  }, [selectedTake?.id]);

  // Adopt the saved plan when a different project is loaded.
  const initialSegmentsRef = useRef(initialSegments);
  initialSegmentsRef.current = initialSegments;
  useEffect(() => {
    setExplicitPlan(initialSegmentsRef.current ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey]);

  const plan = useMemo(
    () => buildSegmentPlan(localTakes, explicitPlan ?? undefined),
    [localTakes, explicitPlan],
  );

  // Keep the project file's plan current.
  const onPlanChangedRef = useRef(onPlanChanged);
  onPlanChangedRef.current = onPlanChanged;
  useEffect(() => {
    onPlanChangedRef.current?.(plan);
  }, [plan]);
  const block = useMemo(() => planIsBlocked(plan, localTakes), [plan, localTakes]);
  const totalSec = planDuration(plan);

  const markers = selectedTake?.markers ?? [];
  const selectedKept = useMemo(
    () =>
      selectedTake
        ? computeEditorKeptIntervals(selectedTake.durationSec, selectedTake.markers)
        : [],
    [selectedTake],
  );
  const selectedCuts = useMemo(
    () =>
      selectedTake
        ? computeCutIntervals(selectedTake.durationSec, selectedTake.markers)
        : [],
    [selectedTake],
  );
  const selectedInPlan = selectedTake
    ? plan.some((s) => s.takeId === selectedTake.id)
    : false;

  const updateMarkers = useCallback(
    (next: EditorMarker[]) => {
      if (!selectedTake) return;
      const nextTakes = localTakes.map((t) =>
        t.id === selectedTake.id ? { ...t, markers: next } : t,
      );
      setLocalTakes(nextTakes);
      onTakesEdited(nextTakes);
      if (explicitPlan) {
        setExplicitPlan(
          replaceTakeSegments(
            explicitPlan,
            selectedTake.id,
            computeEditorKeptIntervals(selectedTake.durationSec, next),
          ),
        );
      }
    },
    [selectedTake, localTakes, onTakesEdited, explicitPlan],
  );

  // Editor shortcuts: D / Delete removes the selected marker; M adds a
  // manual marker at the playhead. Both are inert in text entry.
  useEffect(() => {
    if (!editing || !selectedTake) return;
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (
        shouldDeleteSelectedMarker({
          key: ev.key,
          hasModifier: ev.ctrlKey || ev.metaKey || ev.altKey,
          target,
          dialogOpen: false,
          hasActiveTake: true,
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
  }, [editing, markers, selectedMarkerId, selectedTake, updateMarkers]);

  const insertSelectedTake = useCallback(() => {
    if (!selectedTake) return;
    const atIndex =
      insertPosition === 'end' ? plan.length : Number(insertPosition) + 1;
    setExplicitPlan(insertTakeSegments(plan, selectedTake.id, selectedKept, atIndex));
    setInsertPosition('end');
  }, [selectedTake, insertPosition, plan, selectedKept]);

  const exportVideo = useCallback(async () => {
    if (block.blocked || plan.length === 0 || rendering) return;
    const filename = nextExportName(existingExportNames, exportBaseName ?? EXPORT_BASE_NAME);
    setNote(null);
    try {
      let blob: Blob;
      const fast = singleUncutTake(plan, localTakes);
      if (fast?.videoBlob) {
        // Fast path: one whole uncut take is already at the export
        // preset (1080p, constant 30 fps) from the close step.
        blob = fast.videoBlob;
      } else {
        setRendering(true);
        setProgress(0);
        blob = await renderSegmentPlan(buildRenderJobs(plan, localTakes), (fraction) => {
          setProgress(fraction);
        });
      }
      if (onExportToFolder) {
        const where = await onExportToFolder(blob, filename);
        setNote(
          where && where !== filename
            ? `Done. ${filename} was saved to ${where}.`
            : `Done. ${filename} was saved in the Exports folder.`,
        );
      } else {
        downloadBlob(blob, filename);
        setNote(`Done. ${filename} was downloaded.`);
      }
    } catch (err) {
      setNote(
        err instanceof Error
          ? err.message
          : 'The finished video could not be made. Try again.',
      );
    } finally {
      setRendering(false);
      setProgress(null);
    }
  }, [block.blocked, plan, rendering, existingExportNames, localTakes, onExportToFolder]);

  const takeTitle = (takeId: string): string =>
    localTakes.find((t) => t.id === takeId)?.title ?? takeId;
  const takeMissing = (takeId: string): boolean =>
    Boolean(localTakes.find((t) => t.id === takeId)?.missing);

  return (
    <section aria-label="Cut and Export" className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">Cut &amp; Export</h2>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onRecordMore} className="rounded border px-3 py-1 text-sm">
          Record another take (adds to this homework)
        </button>
        <button type="button" onClick={onOpenDifferentFolder} className="rounded border px-3 py-1 text-sm">
          Open a different folder
        </button>
      </div>

      {localTakes.length === 0 ? (
        <p className="text-sm opacity-80">
          No takes yet. Record a take and it will appear here automatically, with its click
          markers — no file picking.
        </p>
      ) : (
        <>
          <div>
            <h3 className="text-sm font-medium">Your takes</h3>
            <ul className="mt-1 flex flex-col gap-1">
              {localTakes.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    aria-pressed={selectedTake?.id === t.id}
                    onClick={() => setSelectedTakeId(t.id)}
                    className="rounded border px-2 py-1 text-sm"
                  >
                    {t.title} — {formatTime(t.durationSec)}
                    {t.missing ? ' — missing' : ''}
                    {plan.some((s) => s.takeId === t.id) ? '' : ' — not in the finished video'}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {selectedTake ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{selectedTake.title}</h3>
              {selectedTake.missing ? (
                <p className="text-sm opacity-80">
                  This take is missing: its file could not be found in the project folder.
                </p>
              ) : selectedTake.videoUrl ? (
                <video ref={videoRef} src={selectedTake.videoUrl} controls className="w-full rounded" />
              ) : (
                <p className="text-sm opacity-80">Preview unavailable for this take in this session.</p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  aria-expanded={editing}
                  className="rounded border px-3 py-1 text-sm"
                >
                  {editing ? 'Close editor' : 'Edit'}
                </button>
              </div>

              {editing ? (
                <div className="rounded border p-3">
                  <p className="text-sm">
                    A marker placed automatically at a click cuts out 1 second either side of
                    the click. Removing an automatic marker puts that part back. A marker you
                    add yourself is a bookmark for a place you want to find again; it does not
                    cut anything out. Press M to add a marker at the current point in the video;
                    select a marker and press D or Delete to remove it.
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
                    Kept: {selectedKept.map((k) => `${formatTime(k.startSec)}–${formatTime(k.endSec)}`).join(', ') || 'nothing'}
                  </p>
                  {selectedCuts.length > 0 ? (
                    <p className="mt-1 text-sm">
                      Cut out: {selectedCuts.map((c) => `${formatTime(c.startSec)}–${formatTime(c.endSec)}`).join(', ')}
                    </p>
                  ) : null}
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        const at = videoRef.current?.currentTime ?? 0;
                        const idx = plan.findIndex(
                          (seg) => seg.takeId === selectedTake.id && at > seg.startSec && at < seg.endSec,
                        );
                        if (idx < 0) {
                          setNote('Play the video to the point where the part should be split, then press this button again.');
                          return;
                        }
                        setExplicitPlan(splitPlanSegmentAt(plan, idx, Math.round(at * 100) / 100));
                        setNote(`Part ${idx + 1} was split at ${formatTime(at)}. A new recording can now be added after part ${idx + 1}, which puts it in the middle of ${selectedTake.title}.`);
                      }}
                      className="rounded border px-2 py-0.5 text-sm"
                    >
                      Split this recording's part at the current point in the video
                    </button>
                  </div>
                </div>
              ) : null}

              {!selectedInPlan && selectedKept.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 rounded border p-3">
                  <p className="text-sm">
                    {selectedTake.title} is not in the finished video yet.
                  </p>
                  <label className="text-sm">
                    Where it goes:{' '}
                    <select
                      value={insertPosition}
                      onChange={(e) => setInsertPosition(e.target.value)}
                      className="rounded border px-1 py-0.5 text-sm"
                    >
                      <option value="end">at the end</option>
                      {plan.map((s, i) => (
                        <option key={i} value={String(i)}>
                          after part {i + 1} ({takeTitle(s.takeId)} {formatTime(s.startSec)}–{formatTime(s.endSec)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" onClick={insertSelectedTake} className="rounded border px-3 py-1 text-sm">
                    Add to the finished video
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div>
            <h3 className="text-sm font-medium">Your finished video</h3>
            <p className="mt-1 text-sm opacity-80">
              Each part is a piece of one recording that stays in the finished video. The
              times shown for a part are times inside its recording. Removing a part does not
              delete the recording; it only takes that piece out of the finished video.
            </p>
            {plan.length === 0 ? (
              <p className="mt-1 text-sm opacity-80">
                Nothing is in the finished video yet. Add a take above to get started.
              </p>
            ) : (
              <>
                <ol className="mt-1 flex flex-col gap-1">
                  {plan.map((s, i) => (
                    <li key={i} className="flex items-center gap-2 text-sm">
                      <span>
                        Part {i + 1} — {takeTitle(s.takeId)}, {formatTime(s.startSec)}–{formatTime(s.endSec)}
                        {takeMissing(s.takeId) ? ' — this take is missing' : ''}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove part ${i + 1} from the finished video`}
                        onClick={() => setExplicitPlan(removePlanSegment(plan, i))}
                        className="rounded border px-2 py-0.5 text-sm"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ol>
                <p className="mt-1 text-sm">Total length: {formatTime(totalSec)}</p>
                {explicitPlan ? (
                  <button
                    type="button"
                    onClick={() => setExplicitPlan(null)}
                    className="mt-1 rounded border px-2 py-0.5 text-sm"
                  >
                    Go back to the simple order (takes in order, cuts applied)
                  </button>
                ) : null}
              </>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void exportVideo()}
                disabled={block.blocked || plan.length === 0 || rendering}
                className="rounded border px-3 py-1 text-sm font-medium"
              >
                {rendering ? 'Making your video…' : 'Export your finished video'}
              </button>
            </div>
            {block.blocked && block.blockedReason ? (
              <p className="text-sm">{block.blockedReason}</p>
            ) : null}
            {rendering && progress !== null ? (
              <div>
                <progress value={progress} max={1} className="w-full" aria-label="Export progress" />
                <p className="text-sm">
                  Making your video… {Math.round(progress * 100)}%. Do not close this page while
                  the video is being made.
                </p>
              </div>
            ) : null}
            {note ? <p className="text-sm">{note}</p> : null}
            <p className="text-sm opacity-80">
              The finished video is saved in the Exports folder inside your homework folder. If
              you export more than once, each new video gets the next number, and the one with
              the highest number is the newest — that is the one to submit.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
