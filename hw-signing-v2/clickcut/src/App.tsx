import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Download,
  FolderOpen,
  HelpCircle,
  Keyboard,
  Redo2,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react';
import { CalibrationModal } from './components/CalibrationModal';
import { ExportModal } from './components/ExportModal';
import { RulesModal } from './components/RulesModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TakesBin } from './components/TakesBin';
import { MasterTimelineStrip } from './components/MasterTimelineStrip';
import { WaveformEditor } from './components/WaveformEditor';
import {
  createInitialStoreState,
  createPendingTake,
  projectStoreReducer,
} from './core/projectReducer';
import {
  buildMasterTimeline,
  checkStreamCompatibility,
  formatTimecode,
} from './core/timeline';
import {
  collectDroppedFiles,
  partitionIngestFiles,
  type DataTransferLike,
} from './core/ingestPartition';
import { convertBestTakeProjectJson } from './core/bestTakeProject';
import { shouldDeleteSelectedMarker } from './core/keyboardShortcuts';
import { generateDemoObsTakes } from './demo/demoGenerator';
import { PreviewStage, PreviewStageHandle } from './player/PreviewStage';
import {
  clearSessionInIndexedDb,
  loadSessionFromIndexedDb,
  parseProjectJson,
  saveSessionToIndexedDb,
  serializeProjectSession,
} from './storage/sessionStore';
import {
  CalibrationResult,
  SerializedProjectSession,
  Take,
} from './types/project';
import type { ScannerRequest, ScannerResponse } from './workers/scanner.worker';

export function App() {
  const [store, dispatch] = useReducer(
    projectStoreReducer,
    undefined,
    createInitialStoreState,
  );
  const { present } = store;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const playerRef = useRef<PreviewStageHandle | null>(null);
  const scannerWorkerRef = useRef<Worker | null>(null);
  const pendingSessionRef = useRef<SerializedProjectSession | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [savedBanner, setSavedBanner] = useState<SerializedProjectSession | null>(null);

  // Add Takes button drop-target highlight (drag counter avoids
  // flicker when the pointer crosses the button's child elements).
  const [addTakesDropActive, setAddTakesDropActive] = useState(false);
  const addTakesDragDepthRef = useRef(0);

  // Modals
  const [exportOpen, setExportOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [calibrationState, setCalibrationState] = useState<{
    open: boolean;
    takeId: string | null;
    takeName: string;
    loading: boolean;
    error: string | null;
    result: CalibrationResult | null;
  }>({
    open: false,
    takeId: null,
    takeName: '',
    loading: false,
    error: null,
    result: null,
  });

  const activeTake = useMemo(
    () => present.takes.find((t) => t.id === present.activeTakeId) ?? null,
    [present.takes, present.activeTakeId],
  );

  const masterTimeline = useMemo(
    () => buildMasterTimeline(present.takes, present.trimApplied, present.settings),
    [present.takes, present.trimApplied, present.settings],
  );

  const compatibility = useMemo(
    () => checkStreamCompatibility(present.takes),
    [present.takes],
  );

  const announce = useCallback((msg: string) => {
    setAnnouncement(msg);
  }, []);

  // Initialize persistent scanner Web Worker
  useEffect(() => {
    const worker = new Worker(
      new URL('./workers/scanner.worker.ts', import.meta.url),
      { type: 'module' },
    );
    scannerWorkerRef.current = worker;

    const onMessage = (e: MessageEvent<ScannerResponse>) => {
      const msg = e.data;
      if (msg.type === 'SCAN_PROGRESS') {
        dispatch({
          type: 'UPDATE_TAKE_SCAN_PROGRESS',
          takeId: msg.takeId,
          progress: msg.progress,
        });
      } else if (msg.type === 'SCAN_COMPLETE') {
        // Check if pending saved session matches this take's filename/size
        const saved = pendingSessionRef.current;
        const match = saved?.takes.find(
          (st) =>
            (st.filename ===
              presentRef.current.takes.find((t) => t.id === msg.takeId)?.filename &&
              st.fileSize ===
                presentRef.current.takes.find((t) => t.id === msg.takeId)?.fileSize) ||
            st.filename ===
              presentRef.current.takes.find((t) => t.id === msg.takeId)?.filename,
        );

        dispatch({
          type: 'COMPLETE_TAKE_SCAN',
          takeId: msg.takeId,
          duration: msg.duration,
          streamInfo: msg.streamInfo,
          waveformPeaks: msg.waveformPeaks,
          envelope: msg.envelope,
          ...(match && match.markers.length > 0
            ? {
                preservedMarkers: match.markers,
                preservedSegments: match.segments,
              }
            : {}),
        });
      } else if (msg.type === 'SCAN_ERROR') {
        dispatch({
          type: 'FAIL_TAKE_SCAN',
          takeId: msg.takeId,
          error: msg.error,
        });
      } else if (msg.type === 'CALIBRATE_RESULT') {
        setCalibrationState((prev) => ({
          ...prev,
          loading: false,
          result: msg.result,
          error: null,
        }));
      } else if (msg.type === 'CALIBRATE_ERROR') {
        setCalibrationState((prev) => ({
          ...prev,
          loading: false,
          error: msg.error,
        }));
      }
    };

    worker.addEventListener('message', onMessage);
    return () => {
      worker.removeEventListener('message', onMessage);
      worker.terminate();
      scannerWorkerRef.current = null;
    };
  }, []);

  const presentRef = useRef(present);
  presentRef.current = present;

  // Load saved IndexedDB session banner on startup
  useEffect(() => {
    void loadSessionFromIndexedDb()
      .then((session) => {
        if (session && session.takes.length > 0) {
          pendingSessionRef.current = session;
          setSavedBanner(session);
        }
      })
      .catch(() => {});
  }, []);

  // Debounced auto-save to IndexedDB
  useEffect(() => {
    if (present.takes.length === 0) return;
    const readyCount = present.takes.filter((t) => t.scanStatus === 'ready').length;
    if (readyCount === 0) return;
    const timer = setTimeout(() => {
      void saveSessionToIndexedDb(present).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [present]);

  // Trigger rescans for any take pushed back to 'scanning' by Calibration or AudioTrack change
  const scanningIdsRef = useRef<Set<string>>(new Set());

  const enqueueTakeScan = useCallback((take: Take) => {
    scanningIdsRef.current.add(take.id);
    scannerWorkerRef.current?.postMessage({
      type: 'SCAN_TAKE',
      requestId: crypto.randomUUID(),
      takeId: take.id,
      file: take.file,
      audioTrackIndex: take.selectedAudioTrackIndex,
      hpfCutoffHz: take.hpfCutoffHz,
    } satisfies ScannerRequest);
  }, []);

  const ingestFiles = useCallback(
    (fileList: FileList | File[]) => {
      const all = Array.from(fileList);
      const { videos } = partitionIngestFiles(all);
      if (videos.length === 0) return;

      const newTakes = videos.map((f) => createPendingTake(f, presentRef.current.settings));
      dispatch({ type: 'ADD_TAKES', takes: newTakes });
      announce(`Loaded ${newTakes.length} clip${newTakes.length > 1 ? 's' : ''} for scanning.`);
    },
    [announce],
  );

  // Folder ingest: every file collected from a dropped folder goes
  // through the same ingest path as a multi-file selection. A folder
  // holding exactly one project file — a .clickcut.json, or a Best
  // Take folder's project.json manifest — has that file applied on
  // top (markers & order, and timeline cuts for a Best Take manifest)
  // via the project imports below; the session it sets as pending is
  // matched to the new takes as their scans complete. More than one
  // project file is ambiguous, so none is applied.
  const handleFolderFiles = async (fileList: FileList | File[]) => {
    const all = Array.from(fileList);
    const { projectJsons, bestTakeJsons } = partitionIngestFiles(all);
    ingestFiles(all);
    const projectFileCount = projectJsons.length + bestTakeJsons.length;
    if (projectFileCount === 1 && projectJsons.length === 1) {
      const ok = await handleImportProjectJson(projectJsons[0]);
      if (ok) {
        announce(
          `Also applied project file ${projectJsons[0].name} from the folder (markers & order).`,
        );
      }
    } else if (projectFileCount === 1 && bestTakeJsons.length === 1) {
      const ok = await handleImportBestTakeProject(bestTakeJsons[0], all);
      if (ok) {
        announce(
          `Also applied Best Take project ${bestTakeJsons[0].name} from the folder (markers, order & cuts).`,
        );
      }
    } else if (projectFileCount > 1) {
      announce(
        `The folder contains ${projectFileCount} project files; none was imported. Use Load Project to import one explicitly.`,
      );
    }
  };

  // Drop ingest: the drop adapts to what it carries — dropped files
  // load as files, and a dropped folder is walked recursively through
  // the entries API and routed through the folder ingest above, so
  // its single .clickcut.json project file is applied exactly as the
  // removed Folder… picker route applied it. When the entries API is
  // unavailable the plain file list is used, exactly as before.
  const handleDrop = async (dataTransfer: DataTransfer) => {
    const collected = await collectDroppedFiles(
      dataTransfer as unknown as DataTransferLike,
    ).catch(() => null);
    if (collected && collected.length > 0) {
      await handleFolderFiles(collected);
    } else if (dataTransfer.files.length > 0) {
      ingestFiles(dataTransfer.files);
    }
  };
  useEffect(() => {
    for (const take of present.takes) {
      if (take.scanStatus === 'scanning' && take.scanProgress === 0 && !scanningIdsRef.current.has(take.id)) {
        scanningIdsRef.current.add(take.id);
        enqueueTakeScan(take);
      } else if (take.scanStatus !== 'scanning') {
        scanningIdsRef.current.delete(take.id);
      }
    }
  }, [present.takes, enqueueTakeScan]);

  const handleLoadDemoTakes = async () => {
    if (demoLoading) return;
    try {
      setDemoLoading('Synthesizing OBS demo takes…');
      const demoFiles = await generateDemoObsTakes((done, total, name) => {
        if (done < total) {
          setDemoLoading(`Generating demo ${done + 1}/${total}: ${name}`);
        }
      });
      pendingSessionRef.current = null;
      setSavedBanner(null);
      ingestFiles(demoFiles);
    } catch (err) {
      announce(
        `Demo generation failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setDemoLoading(null);
    }
  };

  const handleCalibrateSlice = (take: Take, startSec: number, endSec: number) => {
    setCalibrationState({
      open: true,
      takeId: take.id,
      takeName: take.filename,
      loading: true,
      error: null,
      result: null,
    });
    scannerWorkerRef.current?.postMessage({
      type: 'CALIBRATE_SLICE',
      requestId: crypto.randomUUID(),
      file: take.file,
      audioTrackIndex: take.selectedAudioTrackIndex,
      startSec,
      endSec,
    } satisfies ScannerRequest);
  };

  const handleExportProjectJson = () => {
    const json = JSON.stringify(serializeProjectSession(present), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clickcut_project.clickcut.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    announce('Saved ClickCut project file.');
  };

  // Best Take import: a combined-app project.json manifest is
  // converted to a session (core/bestTakeProject.ts) and then follows
  // the same pending-session / restore path as a .clickcut.json.
  // `presentFiles` is the dropped file set the manifest was found in,
  // or null when the manifest was loaded on its own (every listed
  // take is then assumed present under its closed file name).
  const handleImportBestTakeProject = async (
    file: File,
    presentFiles: File[] | null,
  ): Promise<boolean> => {
    try {
      const text = await file.text();
      const conversion = convertBestTakeProjectJson(text, presentFiles);
      const { session } = conversion;
      const missingNote =
        conversion.missingCount > 0
          ? ` ${conversion.missingCount} listed take${conversion.missingCount > 1 ? 's were' : ' was'} not in the folder and skipped (${conversion.missingFilenames.join(', ')}).`
          : '';
      if (session.takes.length === 0) {
        announce(
          `Best Take project ${file.name} lists no takes present in the folder.${missingNote}`,
        );
        return false;
      }
      pendingSessionRef.current = session;
      if (present.takes.length > 0) {
        dispatch({ type: 'RESTORE_SESSION_METADATA', session });
        announce(`Applied Best Take project ${file.name} (markers, order & cuts).${missingNote}`);
      } else {
        setSavedBanner(session);
        announce(
          `Loaded Best Take project ${file.name}. Its takes restore markers, order, and cuts as their scans complete.${missingNote}`,
        );
      }
      return true;
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to parse Best Take project file.');
      return false;
    }
  };

  const handleImportProjectJson = async (file: File): Promise<boolean> => {
    try {
      const text = await file.text();
      // A project.json whose kind is 'besttake-project' is a Best
      // Take manifest, not a .clickcut.json session; route it to the
      // converter, matched against the takes already loaded (or
      // assumed present when none are loaded yet).
      try {
        const peek = JSON.parse(text) as { kind?: unknown } | null;
        if (peek && peek.kind === 'besttake-project') {
          const loadedFiles = presentRef.current.takes.map((t) => t.file);
          return handleImportBestTakeProject(
            file,
            loadedFiles.length > 0 ? loadedFiles : null,
          );
        }
      } catch {
        // Not JSON at all: fall through to the .clickcut.json error.
      }
      const session = parseProjectJson(text);
      pendingSessionRef.current = session;
      if (present.takes.length > 0) {
        dispatch({ type: 'RESTORE_SESSION_METADATA', session });
        announce(`Applied saved edits from ${file.name}.`);
      } else {
        setSavedBanner(session);
        announce(`Loaded ${file.name}. Drop matching OBS video files to restore cuts.`);
      }
      return true;
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Failed to parse project file.');
      return false;
    }
  };

  // Global NLE Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const hasOpenDialog = Boolean(document.querySelector('dialog[open]'));

      // Delete / Backspace / D removes the selected pin — the same
      // pin the Delete Pin button removes. It is decided before the
      // general editable-target guard below: that guard keeps Space
      // and letter keys out of form controls, but Delete must work
      // from any non-text context (a focused slider included) and
      // stay inert only in text entry or behind a dialog. See
      // core/keyboardShortcuts.ts.
      if (
        shouldDeleteSelectedMarker({
          key: e.key,
          hasModifier: e.ctrlKey || e.metaKey || e.altKey,
          target,
          dialogOpen: hasOpenDialog,
          hasActiveTake: Boolean(activeTake),
          selectedMarkerId: present.selectedMarkerId,
        })
      ) {
        e.preventDefault();
        dispatch({
          type: 'DELETE_MARKER',
          takeId: activeTake!.id,
          markerId: present.selectedMarkerId!,
        });
        return;
      }

      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditable || hasOpenDialog) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'REDO' : 'UNDO' });
        return;
      }

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        playerRef.current?.togglePlay();
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        playerRef.current?.pause();
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        playerRef.current?.playWithRate(2);
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        playerRef.current?.stepFrame(-10);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        playerRef.current?.stepFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        playerRef.current?.stepFrame(1);
      } else if (e.key.toLowerCase() === 'm') {
        if (activeTake) {
          e.preventDefault();
          dispatch({ type: 'ADD_MARKER', takeId: activeTake.id, time: currentTime });
          announce(`Placed manual click marker at ${formatTimecode(currentTime)}.`);
        }
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        dispatch({ type: 'TOGGLE_TRIM_APPLIED' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTake, currentTime, present.selectedMarkerId, announce]);

  const anyReady = present.takes.some((t) => t.scanStatus === 'ready');

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFiles(false);
        void handleDrop(e.dataTransfer);
      }}
      className="flex min-h-dvh flex-col bg-[#0b0d10] text-[#eef2f6]"
    >
      {/* Centralized accessible live announcer */}
      <div aria-live="polite" className="visually-hidden">
        {announcement}
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".mp4,.mkv,.mov,video/mp4,video/x-matroska,video/webm"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) ingestFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,.clickcut.json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportProjectJson(f);
          e.target.value = '';
        }}
      />

      {/* Top NLE Studio Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262c36] bg-[#12151a] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#343d4b] bg-[#181c23]">
            <Scissors className="h-4 w-4 text-[#f59e0b]" aria-hidden="true" />
          </div>
          <div>
            <h1 className="m-0 text-sm font-bold tracking-tight text-[#eef2f6]">
              ClickCut
            </h1>
            <p className="m-0 text-[11px] text-[#9aa7b8]">
              Zero-install OBS clicker trimmer · Local WebCodecs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* The one loading entry point, and it adapts by itself:
              clicking opens the multi-file picker, and the button is
              a drop target — dropped files load as files, a dropped
              folder is walked recursively (see handleDrop). */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragEnter={(e) => {
              e.preventDefault();
              addTakesDragDepthRef.current += 1;
              setAddTakesDropActive(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }}
            onDragLeave={() => {
              addTakesDragDepthRef.current -= 1;
              if (addTakesDragDepthRef.current <= 0) {
                addTakesDragDepthRef.current = 0;
                setAddTakesDropActive(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              addTakesDragDepthRef.current = 0;
              setAddTakesDropActive(false);
              setIsDraggingFiles(false);
              void handleDrop(e.dataTransfer);
            }}
            title="Add Takes — select files, or drop files or a folder"
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border bg-[#181c23] px-3 text-xs font-medium text-[#eef2f6] ${
              addTakesDropActive
                ? 'border-dashed border-[#f59e0b]'
                : 'border-[#343d4b] hover:border-[#f59e0b]/70'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#f59e0b]" aria-hidden="true" />
            <span>Add Takes</span>
          </button>

          <button
            type="button"
            disabled={Boolean(demoLoading)}
            onClick={() => void handleLoadDemoTakes()}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#14b8a6]/50 bg-[#0f2928]/80 px-3 text-xs font-medium text-[#5eead4] hover:bg-[#115e59] disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{demoLoading ?? 'Load Demo Takes'}</span>
          </button>

          <button
            type="button"
            aria-pressed={present.trimApplied}
            onClick={() => dispatch({ type: 'TOGGLE_TRIM_APPLIED' })}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
              present.trimApplied
                ? 'border-[#14b8a6] bg-[#14b8a6] text-[#0b0d10]'
                : 'border-[#343d4b] bg-[#181c23] text-[#cbd5e1] hover:border-[#14b8a6]/70'
            }`}
          >
            <span>Trimmed Preview: {present.trimApplied ? 'ON' : 'OFF'}</span>
          </button>

          <div className="flex items-center gap-1 border-l border-[#262c36] pl-2">
            <button
              type="button"
              disabled={store.past.length === 0}
              onClick={() => dispatch({ type: 'UNDO' })}
              aria-label="Undo"
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border border-[#262c36] bg-[#181c23] text-[#cbd5e1] hover:border-[#3b4556] disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={store.future.length === 0}
              onClick={() => dispatch({ type: 'REDO' })}
              aria-label="Redo"
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border border-[#262c36] bg-[#181c23] text-[#cbd5e1] hover:border-[#3b4556] disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#2d3542] bg-[#181c23] px-2.5 text-xs font-medium text-[#cbd5e1] hover:text-[#eef2f6]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rules</span>
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            title="Load a saved project (.clickcut.json): markers & order"
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#2d3542] bg-[#181c23] px-2.5 text-xs text-[#cbd5e1] hover:text-[#eef2f6]"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Load Project</span>
          </button>

          {present.takes.length > 0 && (
            <button
              type="button"
              onClick={handleExportProjectJson}
              title="Save project file (.clickcut.json)"
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#2d3542] bg-[#181c23] px-2.5 text-xs text-[#cbd5e1] hover:text-[#eef2f6]"
            >
              <span className="hidden md:inline">Save Project</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[#2d3542] bg-[#181c23] text-[#9aa7b8] hover:text-[#eef2f6]"
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={!anyReady}
            onClick={() => setExportOpen(true)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[#f59e0b] px-3.5 text-xs font-bold text-[#0b0d10] hover:bg-[#fbbf24] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export MP4</span>
          </button>
        </div>
      </header>

      {/* Optional Saved Session Recovery Banner */}
      {savedBanner && present.takes.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262c36] bg-[#161b24] px-4 py-2 text-xs">
          <div className="flex items-center gap-2 text-[#cbd5e1]">
            <HelpCircle className="h-4 w-4 text-[#f59e0b]" aria-hidden="true" />
            <span>
              Previous session found ({savedBanner.takes.length} takes). Re-drop those local OBS files to automatically restore your markers, order, and cuts.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-7 rounded border border-[#f59e0b]/70 bg-[#78350f]/40 px-2.5 font-semibold text-[#fef3c7]"
            >
              Re-select Files
            </button>
            <button
              type="button"
              onClick={() => {
                pendingSessionRef.current = null;
                setSavedBanner(null);
                void clearSessionInIndexedDb().catch(() => {});
              }}
              className="min-h-7 rounded border border-[#2d3542] px-2 text-[#9aa7b8] hover:text-[#eef2f6]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main NLE Studio Workspace */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-[1fr_320px]">
        {/* Left: Monitor + Waveform + Master Sequence */}
        <div className="flex min-h-0 flex-col gap-3">
          <PreviewStage
            ref={playerRef}
            takes={present.takes}
            activeTake={activeTake}
            trimApplied={present.trimApplied}
            settings={present.settings}
            masterTimeline={masterTimeline}
            currentTime={currentTime}
            onTimeUpdate={setCurrentTime}
            onSelectTake={(id) => {
              dispatch({ type: 'SET_ACTIVE_TAKE', takeId: id });
              setCurrentTime(0);
            }}
          />

          <WaveformEditor
            take={activeTake}
            currentTime={currentTime}
            selectedMarkerId={present.selectedMarkerId}
            trimApplied={present.trimApplied}
            settings={present.settings}
            onSeek={(t) => playerRef.current?.seekTakeTime(t)}
            onSelectMarker={(id) => dispatch({ type: 'SELECT_MARKER', markerId: id })}
            onAddMarker={(takeId, t) => dispatch({ type: 'ADD_MARKER', takeId, time: t })}
            onMoveMarker={(takeId, markerId, t) =>
              dispatch({ type: 'MOVE_MARKER', takeId, markerId, time: t })
            }
            onDeleteMarker={(takeId, markerId) =>
              dispatch({ type: 'DELETE_MARKER', takeId, markerId })
            }
            onResetAutoMarkers={(takeId) =>
              dispatch({ type: 'RESET_AUTO_MARKERS', takeId })
            }
            onToggleSegment={(takeId, segmentId) =>
              dispatch({ type: 'TOGGLE_SEGMENT', takeId, segmentId })
            }
            onChangeSensitivity={(takeId, sens) =>
              dispatch({ type: 'SET_TAKE_SENSITIVITY', takeId, sensitivity: sens })
            }
            onCalibrateSlice={handleCalibrateSlice}
          />

          <MasterTimelineStrip
            takes={present.takes}
            activeTakeId={present.activeTakeId}
            currentTime={currentTime}
            trimApplied={present.trimApplied}
            timeline={masterTimeline}
            onScrubMaster={(takeId, sourceTime) => {
              if (takeId !== present.activeTakeId) {
                dispatch({ type: 'SET_ACTIVE_TAKE', takeId });
              }
              setTimeout(() => playerRef.current?.seekTakeTime(sourceTime), 0);
            }}
          />

        </div>

        {/* Right: Draggable Whole-Take Bin */}
        <TakesBin
          takes={present.takes}
          activeTakeId={present.activeTakeId}
          sortMode={present.sortMode}
          settings={present.settings}
          compatibility={compatibility}
          onSelectTake={(id) => {
            dispatch({ type: 'SET_ACTIVE_TAKE', takeId: id });
            setCurrentTime(0);
          }}
          onReorder={(activeId, overId) =>
            dispatch({ type: 'REORDER_TAKES', activeId, overId })
          }
          onChangeSortMode={(sortMode) => dispatch({ type: 'SET_SORT_MODE', sortMode })}
          onRemoveTake={(id) => {
            scannerWorkerRef.current?.postMessage({
              type: 'CANCEL_TAKE',
              takeId: id,
            } satisfies ScannerRequest);
            dispatch({ type: 'REMOVE_TAKE', takeId: id });
          }}
          onChangeAudioTrack={(takeId, audioTrackIndex) => {
            dispatch({ type: 'START_TAKE_RESCAN', takeId, audioTrackIndex });
          }}
        />
      </main>

      {/* Drag-and-Drop Overlay */}
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d10]/85 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-[#f59e0b] bg-[#161a22] px-10 py-8 text-center">
            <p className="m-0 text-base font-bold text-[#eef2f6]">
              Drop OBS Recordings (.mp4 / .mkv)
            </p>
            <p className="mt-1 text-xs text-[#9aa7b8]">
              Files are processed 100% locally in your browser — nothing leaves your machine.
            </p>
          </div>
        </div>
      )}

      {/* Native <dialog> Modals */}
      <ExportModal
        open={exportOpen}
        takes={present.takes}
        settings={present.settings}
        onClose={() => setExportOpen(false)}
        onAnnounce={announce}
      />

      <RulesModal
        open={rulesOpen}
        settings={present.settings}
        onClose={() => setRulesOpen(false)}
        onApplySegmentRule={(rule, applyToAll) =>
          dispatch({ type: 'APPLY_SEGMENT_RULE', rule, applyToAllTakes: applyToAll })
        }
        onUpdateSettings={(partial, applyPaddingToAll) =>
          dispatch({ type: 'UPDATE_SETTINGS', settings: partial, applyPaddingToAll })
        }
      />

      <CalibrationModal
        open={calibrationState.open}
        takeName={calibrationState.takeName}
        loading={calibrationState.loading}
        error={calibrationState.error}
        result={calibrationState.result}
        onClose={() =>
          setCalibrationState((prev) => ({ ...prev, open: false }))
        }
        onApply={(applyToAll) => {
          if (calibrationState.result) {
            dispatch({
              type: 'APPLY_CALIBRATION',
              takeId: calibrationState.takeId,
              calibration: calibrationState.result,
              applyToAll,
            });
            announce('Applied clicker calibration and queued rescan.');
          }
          setCalibrationState((prev) => ({ ...prev, open: false }));
        }}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}

export default App;
