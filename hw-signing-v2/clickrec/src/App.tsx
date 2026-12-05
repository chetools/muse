import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CalibrationResult,
  ClickerTelemetry,
  ContinuousMarker,
  NormalizedRect,
  PhoneStatusPacket,
  PipLayoutState,
  PipPreset,
  RecordingMode,
  ResolutionPreset,
  SavedClipRecord,
  StorageTier,
  TriggerMode,
} from './types/clickrec';
import { AudioEngine } from './audio/audioEngine';
import {
  applyMicSelection,
  buildStreamAfterAudioInit,
} from './audio/audioReadiness';
import { TriggerFsm } from './core/triggerFsm';
import { calibrateFromPcm } from './dsp/realtimeClicker';
import { PipCompositor } from './video/compositor';
import { loadPipLayout, savePipLayout } from './layout/pipLayout';
import {
  listMediaDevices,
  openMainCamera,
  openSecondCamera,
  stopStream,
} from './sources/cameraSources';
import { PhoneHostSession } from './webrtc/signaling';
import { buildPhoneConnectUrl, parsePhoneConnectUrl } from './webrtc/qrCodec';
import { SourceStreamCache, type CachedSourceKind } from './sources/sourceStreams';
import { RecorderEngine } from './recording/recorderEngine';
import { formatClipFilename, negotiateWebmRecorderMime } from './recording/mimeNegotiator';
import { StorageSinkManager } from './storage/storageSink';
import { loadDirectoryHandle, saveDirectoryHandle } from './storage/directoryStore';
import { buildClickCutProjectJson, formatClickCutFilename } from './export/clickcutExport';
import { KeyframesRecorder } from './keyframes/recorder';
import {
  buildSidecar,
  keyframesFilenameFor,
  loadKeyframesEnabled,
  saveKeyframesEnabled,
} from './keyframes/sidecar';
import { WakeLockManager } from './utils/wakeLock';
import { PreviewStage } from './components/PreviewStage';
import { SourcePanel, type SourceKindUi } from './components/SourcePanel';
import { PhoneConnectModal } from './components/PhoneConnectModal';
import { ClickerPanel } from './components/ClickerPanel';
import { CalibrationModal } from './components/CalibrationModal';
import { RecordingPanel, type ClickCutExportInfo } from './components/RecordingPanel';
import { AudioWaveform } from './components/AudioWaveform';
import { ClassroomFeedbackHud } from './components/ClassroomFeedbackHud';
import { PhoneCameraView } from './components/PhoneCameraView';
import { CutExportPanel, type CutTakeData } from './cutexport/CutExportPanel';
import { assessFolderGate } from './combined/folderGate';
import {
  checkFormatLock,
  createProjectManifest,
  parseManifest,
  readTextFile,
  serializeManifest,
  writeFileAtomic,
  MANIFEST_FILENAME,
  type ProjectFormat,
  type ProjectManifest,
} from './combined/project';
import { closedFileFor, intermediateFileFor } from './combined/lifecycle';
import { closeTakeInStore, recoverOrphansInStore, registerIntermediateTake, type CloseFn } from './combined/closeTake';
import { closeIntermediateToMp4 } from './combined/transcode';
import { FsProjectStore } from './combined/fsProjectStore';
import { buildBundle, openBundle } from './combined/bundle';
import { newStableId } from './combined/project';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function App() {
  const parsedUrl = parsePhoneConnectUrl(
    typeof window !== 'undefined' ? window.location.href : '',
  );
  if (parsedUrl.isPhoneMode) {
    return <PhoneCameraView />;
  }
  return <DesktopStudio />;
}

function DesktopStudio() {
  // ----- Engine instances (created once) -----
  const compositorRef = useRef<PipCompositor | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  const fsmRef = useRef<TriggerFsm | null>(null);
  const recorderRef = useRef<RecorderEngine | null>(null);
  const sinkRef = useRef<StorageSinkManager | null>(null);
  const hostRef = useRef<PhoneHostSession | null>(null);
  const wakeLockRef = useRef<WakeLockManager | null>(null);

  if (!fsmRef.current) {
    fsmRef.current = new TriggerFsm({
      mode: 'single',
      cooldownMs: 1750,
      doubleClickWindowMs: 900,
      armed: false,
    });
  }
  if (!recorderRef.current) recorderRef.current = new RecorderEngine();
  if (!sinkRef.current) sinkRef.current = new StorageSinkManager();
  if (!wakeLockRef.current) wakeLockRef.current = new WakeLockManager();

  // ----- Media element / stream refs -----
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const subVideoRef = useRef<HTMLVideoElement | null>(null);
  const mainStreamRef = useRef<MediaStream | null>(null);
  // Per-source stream cache: switching the selected secondary source never
  // tears down the other sources; each kind keeps its live stream here and
  // re-attaches it to the sub-video element when selected again.
  const subStreamsRef = useRef<SourceStreamCache | null>(null);
  if (!subStreamsRef.current) subStreamsRef.current = new SourceStreamCache();
  const subOwnedRef = useRef(new Map<CachedSourceKind, MediaStream>());
  const sourceKindRef = useRef<SourceKindUi | 'none'>('none');

  // ----- UI state -----
  const [layout, setLayout] = useState<PipLayoutState>(() => loadPipLayout());
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const [resolution, setResolution] = useState<ResolutionPreset>('1080p30');
  const resolutionRef = useRef(resolution);
  resolutionRef.current = resolution;

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [mainDeviceId, setMainDeviceId] = useState('');
  const mainDeviceIdRef = useRef('');
  const [secondDeviceId, setSecondDeviceId] = useState('');
  const [micDeviceId, setMicDeviceId] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [sourceKind, setSourceKind] = useState<SourceKindUi | 'none'>('none');
  const [sourceNote, setSourceNote] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<ClickerTelemetry | null>(null);
  const [triggerMode, setTriggerMode] = useState<TriggerMode>('single');
  const [cooldownMs, setCooldownMs] = useState(1750);
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  const [chimeEnabled, setChimeEnabled] = useState(false);
  const chimeRef = useRef(false);
  const [phoneMixEnabled, setPhoneMixEnabled] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [fsmNote, setFsmNote] = useState<string | null>(null);
  const [cutoffHz, setCutoffHz] = useState(5000);
  const [sensitivity, setSensitivity] = useState(0.5);
  const audioReadyRef = useRef(false);

  const [mode, setMode] = useState<RecordingMode>('clip-per-click');
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [recording, setRecording] = useState(false);
  const recordingRef = useRef(false);
  const [recPaused, setRecPaused] = useState(false);
  const recPausedRef = useRef(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const recStartedAtRef = useRef(0);
  const [clips, setClips] = useState<SavedClipRecord[]>([]);
  const clipCounterRef = useRef(0);
  const markersRef = useRef<ContinuousMarker[]>([]);
  const [markerCount, setMarkerCount] = useState(0);
  const [clickCutExport, setClickCutExport] = useState<ClickCutExportInfo | null>(null);
  const clickCutUrlRef = useRef<string | null>(null);
  // Best Take fork: board-keyframes sidecar sampling (see src/keyframes/).
  const keyframesRecorderRef = useRef<KeyframesRecorder | null>(null);
  if (!keyframesRecorderRef.current) keyframesRecorderRef.current = new KeyframesRecorder();
  const [keyframesEnabled, setKeyframesEnabled] = useState<boolean>(() =>
    loadKeyframesEnabled(),
  );
  const keyframesEnabledRef = useRef(keyframesEnabled);
  keyframesEnabledRef.current = keyframesEnabled;
  const [storageTier, setStorageTier] = useState<StorageTier>('blob');
  const [directoryName, setDirectoryName] = useState<string | null>(null);
  const [folderPermissionPending, setFolderPermissionPending] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [folderBlocked, setFolderBlocked] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  // ----- Combined Best Take app (Record / Cut & Export) -----
  const [activePanel, setActivePanel] = useState<'record' | 'cutexport'>('record');
  const [cutTake, setCutTake] = useState<CutTakeData | null>(null);
  const [projectNotice, setProjectNotice] = useState<string | null>(null);
  const [bundleNote, setBundleNote] = useState<string | null>(null);
  const [recoveredTakes, setRecoveredTakes] = useState<Array<{ id: string; closedFile: string }>>([]);
  const projectRef = useRef<ProjectManifest | null>(null);
  const projectFolderNameRef = useRef<string | null>(null);
  const currentTakeRef = useRef<{ id: string; intermediateFile: string } | null>(null);

  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [calibModalOpen, setCalibModalOpen] = useState(false);
  const [phoneStatus, setPhoneStatus] = useState('Not connected');
  const [peerUrl, setPeerUrl] = useState<string | null>(null);
  const peerStartedRef = useRef(false);

  // ----- Helpers -----
  const getAudio = useCallback((): AudioEngine => {
    if (!audioRef.current) audioRef.current = new AudioEngine();
    return audioRef.current;
  }, []);

  const showSubStream = useCallback((stream: MediaStream | null) => {
    if (subVideoRef.current) {
      subVideoRef.current.srcObject = stream;
      if (stream) subVideoRef.current.play().catch(() => {});
    }
  }, []);

  const getHost = useCallback((): PhoneHostSession => {
    if (!hostRef.current) {
      const host = new PhoneHostSession();
      host.onRemoteStream((stream) => {
        // Cache the phone stream under its own kind; show it only when Phone
        // is the selected source, and never disturb the other sources.
        subStreamsRef.current?.set('phone', stream);
        if (sourceKindRef.current === 'phone') {
          showSubStream(stream);
        }
        if (stream) {
          audioRef.current?.setPhoneAudioStream(stream);
          setPhoneStatus('Connected');
          // Pairing succeeded: close the pairing modal immediately and
          // return to the main studio view (Phone source stays toggled on).
          setPhoneModalOpen(false);
        }
      });
      host.onConnectionState((state) => {
        setPhoneStatus(state.charAt(0).toUpperCase() + state.slice(1));
        if (state === 'connected') {
          setPhoneModalOpen(false);
        }
      });
      hostRef.current = host;
    }
    return hostRef.current;
  }, [showSubStream]);

  /**
   * Caches a stream under its source kind and shows it when that kind is the
   * selected source. Replacing a kind's own locally-owned stream (local
   * camera / tab capture) stops the replaced stream; the phone stream is
   * owned by the host session and is never stopped here.
   */
  const attachSubStream = useCallback(
    (stream: MediaStream | null, kind: CachedSourceKind, owned: boolean) => {
      const cache = subStreamsRef.current;
      if (owned) {
        const previous = subOwnedRef.current.get(kind);
        if (previous && previous !== stream) {
          stopStream(previous);
        }
        if (stream) subOwnedRef.current.set(kind, stream);
        else subOwnedRef.current.delete(kind);
      }
      cache?.set(kind, stream);
      if (sourceKindRef.current === kind) {
        showSubStream(stream);
      }
    },
    [showSubStream],
  );

  const refreshDevices = useCallback(async (preferredMainId?: string) => {
    const lists = await listMediaDevices();
    setCameras(lists.cameras);
    setMicrophones(lists.microphones);
    if (lists.cameras.length > 0) {
      const match =
        (preferredMainId &&
          lists.cameras.find((c) => c.deviceId === preferredMainId)?.deviceId) ||
        mainDeviceIdRef.current ||
        lists.cameras[0].deviceId;
      mainDeviceIdRef.current = match;
      setMainDeviceId(match);
      setSecondDeviceId((prev) =>
        prev && lists.cameras.some((c) => c.deviceId === prev)
          ? prev
          : lists.cameras[1]?.deviceId || lists.cameras[0].deviceId,
      );
    }
    if (lists.microphones.length > 0) {
      setMicDeviceId((prev) =>
        prev && lists.microphones.some((m) => m.deviceId === prev)
          ? prev
          : lists.microphones[0].deviceId,
      );
    }
    return lists;
  }, []);

  const ensureAudio = useCallback(
    async (micId?: string): Promise<boolean> => {
      const audio = getAudio();
      try {
        await audio.init(micId || undefined);
        audioReadyRef.current = true;
        setAudioError(null);
        return true;
      } catch (err) {
        setAudioError(
          `Microphone error: ${errorMessage(err, 'unable to open the microphone.')}`,
        );
        return false;
      }
    },
    [getAudio],
  );

  // ----- Studio bootstrap -----
  useEffect(() => {
    const compositor = new PipCompositor();
    compositorRef.current = compositor;
    if (canvasElRef.current) compositor.attachCanvas(canvasElRef.current);
    compositor.setSources(mainVideoRef.current, subVideoRef.current);
    compositor.setLayout(layoutRef.current);
    compositor.setResolution(resolutionRef.current);
    compositor.start();

    setStorageTier(sinkRef.current?.getActiveTier() ?? 'blob');

    let cancelled = false;
    const initCameras = async () => {
      try {
        const stream = await openMainCamera(undefined, resolutionRef.current);
        if (cancelled) {
          stopStream(stream);
          return;
        }
        mainStreamRef.current = stream;
        if (mainVideoRef.current) {
          mainVideoRef.current.srcObject = stream;
          mainVideoRef.current.play().catch(() => {});
        }
        setCameraError(null);
        const trackDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId;
        await refreshDevices(trackDeviceId).catch(() => {});
      } catch (err) {
        if (cancelled) return;
        setCameraError(errorMessage(err, 'Unable to open the main camera.'));
        await refreshDevices().catch(() => {});
      }
    };
    void initCameras();

    const onDeviceChange = () => {
      void refreshDevices().catch(() => {});
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      compositor.dispose();
      stopStream(mainStreamRef.current);
      for (const owned of subOwnedRef.current.values()) {
        stopStream(owned);
      }
      subOwnedRef.current.clear();
      mainStreamRef.current = null;
      hostRef.current?.dispose();
      void audioRef.current?.dispose();
      void wakeLockRef.current?.release();
      if (clickCutUrlRef.current) URL.revokeObjectURL(clickCutUrlRef.current);
    };
    // Bootstrap runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ----- Layout / resolution -----
  const applyLayout = useCallback((next: PipLayoutState, persist: boolean) => {
    setLayout(next);
    layoutRef.current = next;
    compositorRef.current?.setLayout(next);
    if (persist) savePipLayout(next);
  }, []);

  const handlePresetChange = useCallback(
    (preset: PipPreset) => {
      applyLayout({ ...layoutRef.current, preset }, true);
    },
    [applyLayout],
  );

  const handleFreeformToggle = useCallback(
    (enabled: boolean) => {
      applyLayout({ ...layoutRef.current, freeformEnabled: enabled }, true);
    },
    [applyLayout],
  );

  const handleRectChange = useCallback(
    (rect: NormalizedRect) => {
      applyLayout({ ...layoutRef.current, freeformRect: rect }, false);
    },
    [applyLayout],
  );

  const handleRectCommit = useCallback(
    (rect: NormalizedRect) => {
      applyLayout({ ...layoutRef.current, freeformRect: rect }, true);
    },
    [applyLayout],
  );

  const handleResolutionChange = useCallback((preset: ResolutionPreset) => {
    if (recordingRef.current) return;
    setResolution(preset);
    resolutionRef.current = preset;
    compositorRef.current?.setResolution(preset);
  }, []);

  // ----- Camera source handlers -----
  const handleMainDeviceChange = useCallback(async (deviceId: string) => {
    mainDeviceIdRef.current = deviceId;
    setMainDeviceId(deviceId);
    if (!deviceId) return;
    try {
      const stream = await openMainCamera(deviceId, resolutionRef.current);
      stopStream(mainStreamRef.current);
      mainStreamRef.current = stream;
      if (mainVideoRef.current) {
        mainVideoRef.current.srcObject = stream;
        mainVideoRef.current.play().catch(() => {});
      }
      setCameraError(null);
    } catch (err) {
      setCameraError(errorMessage(err, 'Unable to open the main camera.'));
    }
  }, []);

  const openLocalSecondCamera = useCallback(
    async (deviceId: string) => {
      if (!deviceId || deviceId === mainDeviceIdRef.current) {
        attachSubStream(null, 'local', true);
        return;
      }
      try {
        const stream = await openSecondCamera(deviceId);
        attachSubStream(stream, 'local', true);
        setSourceNote(null);
      } catch (err) {
        setSourceNote(`Second camera error: ${errorMessage(err, 'unable to open.')}`);
      }
    },
    [attachSubStream],
  );

  const handleSecondDeviceChange = useCallback(
    (deviceId: string) => {
      setSecondDeviceId(deviceId);
      if (sourceKindRef.current === 'local') {
        void openLocalSecondCamera(deviceId);
      }
    },
    [openLocalSecondCamera],
  );

  /**
   * Secondary-source toggles: at most one source is shown at a time.
   * Toggling a source OFF only hides it — its connection/stream stays alive
   * in the per-source cache (the phone host session is not disposed, the
   * local camera stream is not stopped) — and toggling it back ON
   * re-attaches its cached stream to the preview immediately.
   */
  const handleToggleSource = useCallback(
    (kind: SourceKindUi, on: boolean) => {
      setSourceNote(null);
      if (!on) {
        if (sourceKindRef.current === kind) {
          sourceKindRef.current = 'none';
          setSourceKind('none');
          showSubStream(null);
        }
        return;
      }
      sourceKindRef.current = kind;
      setSourceKind(kind);
      const cached = subStreamsRef.current?.get(kind) ?? null;
      if (cached) {
        showSubStream(cached);
      } else {
        showSubStream(null);
      }
      if (kind === 'phone') {
        setPhoneModalOpen(true);
      } else if (kind === 'local' && !cached) {
        const target =
          secondDeviceId && secondDeviceId !== mainDeviceIdRef.current
            ? secondDeviceId
            : cameras.find((c) => c.deviceId !== mainDeviceIdRef.current)?.deviceId || '';
        if (target) {
          setSecondDeviceId(target);
          void openLocalSecondCamera(target);
        }
      }
    },
    [cameras, openLocalSecondCamera, secondDeviceId, showSubStream],
  );

  // ----- Phone host handlers -----
  const handleStartPeerJs = useCallback(() => {
    if (peerStartedRef.current) return;
    peerStartedRef.current = true;
    const host = getHost();
    setPhoneStatus('Connecting');
    host
      .startPeerJs()
      .then((peerId) => {
        // The QR code encodes the full connect URL, peer id included, so
        // scanning it opens the phone page and auto-connects.
        setPeerUrl(buildPhoneConnectUrl(window.location.href, peerId));
        setPhoneStatus('Waiting for phone');
      })
      .catch(() => {
        peerStartedRef.current = false;
        setPhoneStatus('PeerJS unavailable');
      });
  }, [getHost]);

  // ----- Clicker handlers -----
  const handleMicChange = useCallback(
    async (deviceId: string) => {
      setMicDeviceId(deviceId);
      // From a cold state, choosing a microphone is what starts the
      // audio engine, so the Recording audio waveform goes live at
      // once; on a running engine the choice is a live device switch.
      await applyMicSelection(deviceId, {
        isAudioReady: () => audioReadyRef.current,
        setMicDevice: (id) => getAudio().setMicDevice(id),
        ensureAudio,
        onSwitchSuccess: () => setAudioError(null),
        onSwitchError: (err) => {
          setAudioError(
            `Microphone error: ${errorMessage(err, 'unable to switch microphone.')}`,
          );
        },
      });
    },
    [getAudio, ensureAudio],
  );

  const handleTriggerModeChange = useCallback((nextMode: TriggerMode) => {
    setTriggerMode(nextMode);
    fsmRef.current?.setConfig({ mode: nextMode });
  }, []);

  const handleCooldownChange = useCallback((ms: number) => {
    setCooldownMs(ms);
    fsmRef.current?.setConfig({ cooldownMs: ms });
  }, []);

  const handleChimeChange = useCallback((enabled: boolean) => {
    setChimeEnabled(enabled);
    chimeRef.current = enabled;
  }, []);

  const handlePhoneMixChange = useCallback(
    (enabled: boolean) => {
      setPhoneMixEnabled(enabled);
      getAudio().setPhoneAudioMixEnabled(enabled);
    },
    [getAudio],
  );

  // The one active-time clock for the whole studio: the RecorderEngine
  // excludes paused intervals, so the REC timer, HUD, markers and phone
  // status can never drift apart.
  const activeElapsedNow = useCallback((): number => {
    const fromEngine = recorderRef.current?.getActiveElapsedMs();
    if (typeof fromEngine === 'number' && fromEngine > 0) return fromEngine;
    if (recordingRef.current && recStartedAtRef.current > 0) {
      return Math.max(0, Date.now() - recStartedAtRef.current);
    }
    return fromEngine ?? 0;
  }, []);

  const addMarker = useCallback((source: 'auto' | 'manual', peak?: number, crest?: number) => {
    if (!recordingRef.current || modeRef.current !== 'continuous') return;
    // Markers taken while paused would land at wrong timestamps (the file
    // contains no media for the paused interval), so they are ignored.
    if (recPausedRef.current) return;
    const timeSec = Math.max(0, activeElapsedNow() / 1000);
    markersRef.current = [
      ...markersRef.current,
      {
        id: `marker-${markersRef.current.length + 1}-${Date.now()}`,
        timeSec,
        source,
        ...(peak !== undefined ? { peak } : {}),
        ...(crest !== undefined ? { crestFactor: crest } : {}),
      },
    ];
    setMarkerCount(markersRef.current.length);
  }, [activeElapsedNow]);

  // ----- Combined app: project, recovery, transfer -----
  const currentProjectFormat = useCallback((): ProjectFormat => {
    const preset = resolutionRef.current;
    return {
      resolution: preset,
      width: preset === '1080p30' ? 1920 : 1280,
      height: preset === '1080p30' ? 1080 : 720,
      fps: 30,
      layout: String(layoutRef.current.preset),
    };
  }, []);

  const projectStore = useCallback((): FsProjectStore | null => {
    const handle = sinkRef.current?.getDirectoryHandle();
    return handle ? new FsProjectStore(handle) : null;
  }, []);

  /** Loads the project manifest from the granted folder, or creates one. */
  const ensureProject = useCallback(async (): Promise<ProjectManifest | null> => {
    const store = projectStore();
    if (!store) return null;
    if (projectRef.current) return projectRef.current;
    const existing = await readTextFile(store, MANIFEST_FILENAME);
    if (existing) {
      try {
        projectRef.current = parseManifest(existing);
        projectFolderNameRef.current = sinkRef.current?.getDirectoryName() ?? null;
        return projectRef.current;
      } catch {
        // Fall through and start a fresh manifest; the unreadable file
        // is left in place under its own name.
      }
    }
    const manifest = createProjectManifest('Best Take Project', currentProjectFormat());
    projectRef.current = manifest;
    projectFolderNameRef.current = sinkRef.current?.getDirectoryName() ?? null;
    await writeFileAtomic(store, MANIFEST_FILENAME, serializeManifest(manifest));
    return manifest;
  }, [projectStore, currentProjectFormat]);

  const mediabunnyClose: CloseFn = useCallback(async (bytes, expectedDurationSec) => {
    const blob = new Blob([bytes as BlobPart], { type: 'video/webm' });
    const result = await closeIntermediateToMp4(blob, expectedDurationSec);
    return {
      mp4Bytes: new Uint8Array(await result.mp4.arrayBuffer()),
      durationSec: result.durationSec,
      verified: result.verified,
      problems: result.problems,
    };
  }, []);

  /** Launch scan: close orphan intermediates automatically (see lifecycle.ts). */
  const runRecoveryScan = useCallback(async () => {
    const store = projectStore();
    if (!store) return;
    try {
      const { manifest, recovered, problems } = await recoverOrphansInStore(store, mediabunnyClose);
      if (manifest) projectRef.current = manifest;
      if (recovered.length > 0) {
        setRecoveredTakes(recovered.map((t) => ({ id: t.id, closedFile: t.closedFile })));
        setProjectNotice(
          `Recovered ${recovered.length} unfinished recording(s) from an earlier session; each was closed to MP4 automatically. Keep or delete each below.`,
        );
      }
      if (problems.length > 0) {
        setProjectNotice((prev) => [prev, ...problems].filter(Boolean).join(' '));
      }
    } catch {
      // Recovery is best-effort at launch; the files remain on disk for
      // the next launch's scan.
    }
  }, [projectStore, mediabunnyClose]);

  const handleRecoveredKeep = useCallback((id: string) => {
    setRecoveredTakes((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleRecoveredDelete = useCallback(async (id: string) => {
    const store = projectStore();
    if (store) {
      await store.deleteFile(closedFileFor(id)).catch(() => {});
      await store.deleteFile(intermediateFileFor(id)).catch(() => {});
      if (projectRef.current) {
        projectRef.current = {
          ...projectRef.current,
          takes: projectRef.current.takes.filter((t) => t.id !== id),
        };
        await writeFileAtomic(store, MANIFEST_FILENAME, serializeManifest(projectRef.current)).catch(() => {});
      }
    }
    setRecoveredTakes((prev) => prev.filter((t) => t.id !== id));
  }, [projectStore]);

  const handleSaveBundle = useCallback(async () => {
    const store = projectStore();
    if (!store) {
      setBundleNote('Choose a recordings folder first: the bundle is built from the project folder.');
      return;
    }
    const names = (await store.listFiles()).filter(
      (n) => !n.endsWith('.tmp') && !n.endsWith('.partial.webm'),
    );
    const files = [];
    for (const name of names) {
      const bytes = await store.readFile(name);
      if (bytes) files.push({ name, bytes });
    }
    if (files.length === 0) {
      setBundleNote('The project folder is empty; there is nothing to bundle yet.');
      return;
    }
    const zip = buildBundle(files);
    const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'best-take-project-bundle.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setBundleNote(`Bundle saved with ${files.length} file(s); its manifest lists each file's size and checksum for verification on the other laptop.`);
  }, [projectStore]);

  const handleOpenBundle = useCallback(async (file: File) => {
    const store = projectStore();
    if (!store) {
      setBundleNote('Choose the recordings folder on this laptop first, then open the bundle into it.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { files, problems } = openBundle(bytes);
    if (problems.length > 0) {
      setBundleNote(
        `Bundle not restored: ${problems.map((pr) => `${pr.name} — ${pr.reason}`).join('; ')}`,
      );
      return;
    }
    for (const [name, content] of files) {
      await writeFileAtomic(store, name, content);
    }
    const manifestText = await readTextFile(store, MANIFEST_FILENAME);
    if (manifestText) {
      try {
        projectRef.current = parseManifest(manifestText);
      } catch {
        // The manifest bytes are restored regardless; parsing is retried
        // on the next ensureProject.
      }
    }
    setBundleNote(`Bundle restored: ${files.size} file(s) written to this project folder, every checksum verified.`);
  }, [projectStore]);

  // ----- Recording -----
  const buildRecordingStream = useCallback((): MediaStream => {
    const compositor = compositorRef.current;
    if (!compositor) throw new Error('Compositor is not ready yet.');
    const canvasStream = compositor.getStream();
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    const audioTrack = audioReadyRef.current
      ? audioRef.current?.getRecordingAudioTrack()
      : null;
    if (audioTrack) tracks.push(audioTrack);
    return new MediaStream(tracks);
  }, []);

  const startRecording = useCallback(async () => {
    if (recordingRef.current) return;
    setRecordError(null);
    // Combined app folder gate: no granted recordings folder, no
    // recording — and no silent fallback to browser storage for a
    // project. The gate also blocks non-Chromium browsers (no File
    // System Access API), a pending re-grant, and a folder that does
    // not match the open project.
    {
      const sink = sinkRef.current;
      const gate = assessFolderGate({
        fsAccessSupported: sink?.isDirectoryPickerSupported() ?? false,
        folderGranted: Boolean(sink?.getDirectoryHandle()),
        regrantPending: Boolean(sink?.getPendingDirectoryName()),
        folderMatchesProject:
          projectRef.current === null
            ? null
            : projectFolderNameRef.current === (sink?.getDirectoryName() ?? null),
      });
      if (!gate.canRecord) {
        setRecordError(gate.message);
        return;
      }
    }
    try {
      // Format-lock warning for a later sitting (see combined/project.ts):
      // the setup is compared with the format locked at the first take.
      if (projectRef.current) {
        const diffs = checkFormatLock(projectRef.current, currentProjectFormat());
        if (diffs.length > 0) {
          setProjectNotice(
            `This sitting's setup differs from the project's locked format: ${diffs.join('; ')}. Sections of one submission should be recorded with one setup.`,
          );
        }
      }
      // Crash-safe intermediate: WebM only, never direct MP4.
      const mime = negotiateWebmRecorderMime();
      clipCounterRef.current += 1;
      const filename = formatClipFilename(clipCounterRef.current, mime.extension);
      // Audio before stream: if the engine was never started (the mic
      // was never armed or chosen), initialise it now with the
      // selected microphone. When the microphone cannot be opened,
      // refuse to record rather than silently producing a video-only
      // clip; ensureAudio has already put the reason in audioError.
      const stream = await buildStreamAfterAudioInit({
        ensureAudio,
        micDeviceId,
        buildStream: buildRecordingStream,
      });
      if (!stream) {
        clipCounterRef.current = Math.max(0, clipCounterRef.current - 1);
        setRecordError(
          'Recording not started: the microphone could not be opened. See the microphone error above.',
        );
        return;
      }
      if (modeRef.current === 'continuous') {
        markersRef.current = [];
        setMarkerCount(0);
      }
      // A continuous (homework) take is recorded under its stable id as
      // a crash-safe intermediate (`<id>.partial.webm`); it is closed to
      // MP4 automatically on stop.
      const isContinuous = modeRef.current === 'continuous';
      const takeId = isContinuous ? newStableId('take') : null;
      const recordFilename = takeId ? intermediateFileFor(takeId) : filename;
      currentTakeRef.current = takeId
        ? { id: takeId, intermediateFile: recordFilename }
        : null;
      await recorderRef.current?.startRecording(stream, recordFilename, sinkRef.current!, {
        resolution: resolutionRef.current,
        mime,
        onWriteError: (err) => {
          // A failed write means recording to nowhere: stop at once
          // with a visible error (see recorderEngine.ts).
          setRecordError(
            `Recording stopped: writing to the recordings folder failed (${errorMessage(err, 'unknown error')}). Check the folder, the disk space, and that the drive or folder is still connected, then record the section again.`,
          );
          void stopRecordingRef.current();
        },
      });
      recStartedAtRef.current = Date.now();
      recordingRef.current = true;
      recPausedRef.current = false;
      setRecPaused(false);
      setRecording(true);
      setElapsedMs(0);
      if (keyframesEnabledRef.current) {
        // Sample the compositor canvas (the canvas whose stream is being
        // recorded) on the RecorderEngine's active-time clock, so the
        // series and the recording can never drift apart across pauses.
        keyframesRecorderRef.current?.start(
          () => canvasElRef.current,
          () => (recorderRef.current?.getActiveElapsedMs() ?? 0) / 1000,
        );
      }
      await wakeLockRef.current?.acquire();
      if (chimeRef.current && audioReadyRef.current) {
        audioRef.current?.playChime('start');
      }
    } catch (err) {
      clipCounterRef.current = Math.max(0, clipCounterRef.current - 1);
      setRecordError(`Recording failed to start: ${errorMessage(err, 'unknown error')}`);
    }
  }, [buildRecordingStream, ensureAudio, micDeviceId, currentProjectFormat]);

  const stopRecording = useCallback(async () => {
    if (!recordingRef.current) return;
    const recorder = recorderRef.current;
    if (!recorder) return;
    const clipNumber = clipCounterRef.current;
    const wasContinuous = modeRef.current === 'continuous';
    const sessionMarkers = [...markersRef.current];
    try {
      const result = await recorder.stopRecording();
      const keyframeSamples = keyframesRecorderRef.current?.stop() ?? [];
      recordingRef.current = false;
      recPausedRef.current = false;
      setRecPaused(false);
      setRecording(false);
      const durationMs =
        result.durationMs > 0 ? result.durationMs : activeElapsedNow();
      const filename = formatClipFilename(
        clipNumber,
        result.mimeType.includes('mp4') ? 'mp4' : 'webm',
      );
      const tier = sinkRef.current?.getActiveTier() ?? 'blob';
      const record: SavedClipRecord = {
        id: `clip-${clipNumber}-${Date.now()}`,
        filename,
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
        durationMs,
        tier,
        createdAt: Date.now(),
        ...(result.downloadUrl ? { downloadUrl: result.downloadUrl } : {}),
        ...(result.opfsPath ? { opfsPath: result.opfsPath } : {}),
        ...(wasContinuous ? { markerCount: sessionMarkers.length } : {}),
      };
      setClips((prev) => [...prev, record]);

      // ----- Combined app: hand the take to Cut & Export, close it -----
      if (wasContinuous && currentTakeRef.current) {
        const takeId = currentTakeRef.current.id;
        currentTakeRef.current = null;
        try {
          const store = projectStore();
          const dirHandle = sinkRef.current?.getDirectoryHandle();
          let videoBlob: Blob | null = null;
          if (dirHandle) {
            const fh = await dirHandle.getFileHandle(intermediateFileFor(takeId));
            videoBlob = await fh.getFile();
          } else if (result.downloadUrl) {
            videoBlob = await (await fetch(result.downloadUrl)).blob();
          }
          const sidecar = buildSidecar(
            closedFileFor(takeId),
            durationMs / 1000,
            keyframeSamples,
          );
          let manifest = await ensureProject();
          if (store && manifest) {
            if (keyframeSamples.length > 0) {
              await writeFileAtomic(
                store,
                keyframesFilenameFor(closedFileFor(takeId)),
                JSON.stringify(sidecar, null, 2),
              );
            }
            manifest = registerIntermediateTake(
              manifest,
              takeId,
              durationMs / 1000,
              result.sizeBytes,
              Date.now(),
              keyframeSamples.length > 0
                ? keyframesFilenameFor(closedFileFor(takeId))
                : undefined,
            );
            projectRef.current = manifest;
            await writeFileAtomic(store, MANIFEST_FILENAME, serializeManifest(manifest));
            const closed = await closeTakeInStore(store, manifest, takeId, mediabunnyClose);
            projectRef.current = closed.manifest;
            if (closed.outcome.closed) {
              const mp4Bytes = await store.readFile(closedFileFor(takeId));
              if (mp4Bytes) videoBlob = new Blob([mp4Bytes as BlobPart], { type: 'video/mp4' });
            } else {
              setProjectNotice(
                `The take was recorded but could not be closed to MP4 yet (${closed.outcome.problems.join('; ')}). Its WebM intermediate is safe in the project folder and will be closed automatically at the next launch.`,
              );
            }
          }
          setCutTake({
            id: takeId,
            title: `Take ${clipNumber}`,
            videoUrl: videoBlob ? URL.createObjectURL(videoBlob) : null,
            videoBlob,
            durationSec: durationMs / 1000,
            markers: sessionMarkers.map((m) => ({
              id: m.id,
              timeSec: m.timeSec,
              source: 'auto' as const,
            })),
            sidecar: keyframeSamples.length > 0 ? sidecar : null,
            closedFileName: closedFileFor(takeId),
          });
          setActivePanel('cutexport');
        } catch (err) {
          setProjectNotice(
            `The take was recorded, but preparing it for Cut & Export failed (${errorMessage(err, 'unknown error')}). The recording file is in the project folder.`,
          );
        }
      }

      if (keyframesEnabledRef.current && keyframeSamples.length > 0) {
        // Best Take sidecar: the writing-score series for this recording,
        // saved alongside it through the same sink as the .clickcut.json
        // (folder tier writes to disk; otherwise a download is offered).
        const sidecar = buildSidecar(filename, durationMs / 1000, keyframeSamples);
        const sidecarFilename = keyframesFilenameFor(filename);
        const sidecarText = JSON.stringify(sidecar, null, 2);
        void sinkRef.current
          ?.writeSmallTextFile(sidecarFilename, sidecarText, 'application/json')
          .then((res) => {
            if (!res.savedToDisk && res.downloadUrl) {
              const a = document.createElement('a');
              a.href = res.downloadUrl;
              a.download = sidecarFilename;
              document.body.appendChild(a);
              a.click();
              a.remove();
            }
          })
          .catch(() => {});
      }

      if (wasContinuous) {
        const session = buildClickCutProjectJson({
          filename,
          fileSize: result.sizeBytes,
          durationSec: durationMs / 1000,
          markers: sessionMarkers,
          hpfCutoffHz: cutoffHz,
          sensitivity,
        });
        const jsonText = JSON.stringify(session, null, 2);
        const jsonFilename = formatClickCutFilename(filename);
        if (clickCutUrlRef.current) URL.revokeObjectURL(clickCutUrlRef.current);
        const url = URL.createObjectURL(new Blob([jsonText], { type: 'application/json' }));
        clickCutUrlRef.current = url;
        setClickCutExport({ url, filename: jsonFilename });
        void sinkRef.current
          ?.writeSmallTextFile(jsonFilename, jsonText, 'application/json')
          .catch(() => {});
      }

      if (chimeRef.current && audioReadyRef.current) {
        audioRef.current?.playChime('stop');
      }
      if (!armedRef.current) {
        await wakeLockRef.current?.release();
      }
    } catch (err) {
      keyframesRecorderRef.current?.stop();
      recordingRef.current = false;
      recPausedRef.current = false;
      setRecPaused(false);
      setRecording(false);
      setRecordError(`Recording failed to stop cleanly: ${errorMessage(err, 'unknown error')}`);
    }
  }, [activeElapsedNow, cutoffHz, sensitivity, projectStore, ensureProject, mediabunnyClose]);

  const handleKeyframesEnabledChange = useCallback((enabled: boolean) => {
    setKeyframesEnabled(enabled);
    saveKeyframesEnabled(enabled);
  }, []);

  const runRecoveryScanRef = useRef(runRecoveryScan);
  runRecoveryScanRef.current = runRecoveryScan;
  const startRecordingRef = useRef(startRecording);
  startRecordingRef.current = startRecording;
  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;

  // ----- Pause / resume -----
  const handlePauseToggle = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || !recordingRef.current) return;
    if (recPausedRef.current) {
      if (recorder.resumeRecording()) {
        recPausedRef.current = false;
        setRecPaused(false);
      }
    } else if (recorder.pauseRecording()) {
      recPausedRef.current = true;
      setRecPaused(true);
      setElapsedMs(recorder.getActiveElapsedMs());
    }
  }, []);
  const handlePauseToggleRef = useRef(handlePauseToggle);
  handlePauseToggleRef.current = handlePauseToggle;

  // Space bar toggles pause/resume while recording. Guards: never hijack
  // Space from form fields (typing a space) or from a focused button
  // (Space would click it, causing a double action); never start/stop.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code !== 'Space' && event.key !== ' ') return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
        if (tag === 'BUTTON' || target.closest?.('button')) return;
      }
      if (!recordingRef.current) return;
      event.preventDefault();
      handlePauseToggleRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleArmedChange = useCallback(
    async (next: boolean) => {
      setArmed(next);
      armedRef.current = next;
      fsmRef.current?.setConfig({ armed: next });
      if (next) {
        await ensureAudio(micDeviceId || undefined);
        await wakeLockRef.current?.acquire();
      } else if (!recordingRef.current) {
        await wakeLockRef.current?.release();
      }
    },
    [ensureAudio, micDeviceId],
  );

  // ----- Clicker wiring: telemetry + trigger FSM -----
  useEffect(() => {
    const audio = getAudio();
    const offTelemetry = audio.onTelemetry((t) => setTelemetry(t));
    const offClick = audio.onClick((detection) => {
      const fsm = fsmRef.current;
      if (!fsm) return;
      const result = fsm.onClick(Date.now());
      if (!result.triggered) {
        if (result.reason === 'awaiting-second') {
          setFsmNote('First click heard — waiting for the second click.');
        } else if (result.reason === 'cooldown') {
          setFsmNote('Click ignored (cooldown).');
        }
        return;
      }
      // While paused the recorder is mid-clip: a clicker trigger must not
      // stop/start a clip or drop a marker, so it is ignored entirely.
      if (recPausedRef.current) {
        setFsmNote('Click ignored while recording is paused.');
        return;
      }
      setFsmNote('Clicker trigger fired.');
      if (modeRef.current === 'continuous') {
        if (recordingRef.current) {
          addMarker('auto', detection.peak, detection.crestFactor);
          if (chimeRef.current) audio.playChime('marker');
        }
      } else if (recordingRef.current) {
        void stopRecordingRef.current();
      } else {
        void startRecordingRef.current();
      }
    });
    return () => {
      offTelemetry();
      offClick();
    };
  }, [addMarker, getAudio]);

  // ----- Recording elapsed timer -----
  useEffect(() => {
    if (!recording) return;
    const interval = window.setInterval(() => {
      setElapsedMs(activeElapsedNow());
    }, 200);
    return () => window.clearInterval(interval);
  }, [recording, activeElapsedNow]);

  // ----- Phone status sync (on change + 1 Hz heartbeat while recording) -----
  useEffect(() => {
    const send = () => {
      const host = hostRef.current;
      if (!host) return;
      const packet: PhoneStatusPacket = {
        type: 'status',
        recording: recordingRef.current,
        armed: armedRef.current,
        mode: modeRef.current,
        elapsedMs: recordingRef.current ? activeElapsedNow() : 0,
        clipNumber: Math.max(1, clipCounterRef.current),
        markerCount: markersRef.current.length,
        timestamp: Date.now(),
      };
      host.sendStatus(packet);
    };
    send();
    if (!recording) return;
    const interval = window.setInterval(send, 1000);
    return () => window.clearInterval(interval);
  }, [recording, armed, mode, markerCount, clips, activeElapsedNow]);

  // ----- Storage -----
  // Restore the recordings folder chosen in a previous session (persisted in
  // IndexedDB). Permission is re-checked: 'granted' reactivates the folder at
  // once; 'prompt' shows the folder name and waits for a Reconnect click.
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const sink = sinkRef.current;
      if (!sink) return;
      try {
        const handle = await loadDirectoryHandle();
        if (!handle || cancelled) return;
        const state = await sink.adoptStoredDirectory(handle);
        if (cancelled) return;
        if (state === 'granted') {
          setStorageTier(sink.getActiveTier());
          setDirectoryName(sink.getDirectoryName());
          setFolderPermissionPending(false);
          void runRecoveryScanRef.current();
        } else {
          setDirectoryName(handle.name);
          setFolderPermissionPending(true);
        }
      } catch {
        // IndexedDB unavailable or handle stale: stay on fallback tiers.
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePickFolder = useCallback(async () => {
    const sink = sinkRef.current;
    if (!sink) return;
    // A restored folder awaiting permission is re-granted from this click
    // (requestPermission requires a user gesture) instead of re-picking.
    if (sink.getPendingDirectoryName()) {
      const granted = await sink.requestPendingDirectoryPermission();
      if (granted) {
        setStorageTier(sink.getActiveTier());
        setDirectoryName(sink.getDirectoryName());
        setFolderPermissionPending(false);
        setFolderError(null);
        setFolderBlocked(false);
        void runRecoveryScanRef.current();
        return;
      }
      // Permission denied: fall through to picking a (different) folder.
    }
    try {
      await sink.pickDirectory();
      setFolderError(null);
      setFolderBlocked(false);
    } catch (err) {
      // AbortError (user cancelled) is handled inside the sink and never
      // reaches here. Anything else — notably Chrome's SecurityError for
      // blocklisted folders such as Documents or Downloads themselves —
      // gets a specific hint. Chrome rejects the pick before returning
      // any handle, and on some systems even the picker's own New folder
      // route is refused for those folders, so the instruction is to
      // create the folder first, in Explorer/Finder.
      const name = (err as { name?: unknown } | null)?.name;
      if (name !== 'AbortError') {
        setFolderBlocked(true);
        setFolderError(
          'Chrome blocked that folder because it is a system folder. First create a folder for recordings in Explorer or Finder — for example ClickRec Recordings inside Documents — then choose that folder here. Chrome blocks Documents, Downloads and Desktop themselves.',
        );
      }
    }
    setStorageTier(sink.getActiveTier());
    setDirectoryName(sink.getDirectoryName());
    setFolderPermissionPending(false);
    const handle = sink.getDirectoryHandle();
    if (handle) {
      void saveDirectoryHandle(handle).catch(() => {});
      void runRecoveryScanRef.current();
    }
  }, []);


  // ----- Calibration -----
  const handleCalibrationCapture = useCallback(async (): Promise<CalibrationResult> => {
    const ok = await ensureAudio(micDeviceId || undefined);
    if (!ok) throw new Error('Microphone is not available for calibration.');
    const capture = await getAudio().captureCalibrationPcm(3000);
    return calibrateFromPcm(capture.pcm, capture.sampleRate);
  }, [ensureAudio, getAudio, micDeviceId]);

  const handleCalibrationApply = useCallback(
    (result: CalibrationResult) => {
      setCutoffHz(result.recommendedCutoffHz);
      setSensitivity(result.recommendedSensitivity);
      getAudio().updateDetectorConfig({
        cutoffHz: result.recommendedCutoffHz,
        sensitivity: result.recommendedSensitivity,
        baselineRms: result.baselineRms,
      });
    },
    [getAudio],
  );

  const duplicateWarning =
    sourceKind === 'local' &&
    secondDeviceId !== '' &&
    mainDeviceId !== '' &&
    secondDeviceId === mainDeviceId;

  const canvasRefCallback = useCallback((el: HTMLCanvasElement | null) => {
    canvasElRef.current = el;
    if (el && compositorRef.current) {
      compositorRef.current.attachCanvas(el);
      compositorRef.current.setLayout(layoutRef.current);
      compositorRef.current.setResolution(resolutionRef.current);
    }
  }, []);

  const hiddenVideoStyle = {
    width: 2,
    height: 2,
    opacity: 0,
    position: 'absolute',
    pointerEvents: 'none',
  } as const;

  return (
    <main
      data-testid="studio-root"
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-5 p-4 sm:p-6"
    >
      <nav aria-label="Best Take panels" className="flex gap-2">
        <button
          type="button"
          aria-pressed={activePanel === 'record'}
          onClick={() => setActivePanel('record')}
          className="rounded border px-4 py-2 text-sm font-medium"
        >
          Record
        </button>
        <button
          type="button"
          aria-pressed={activePanel === 'cutexport'}
          onClick={() => setActivePanel('cutexport')}
          className="rounded border px-4 py-2 text-sm font-medium"
        >
          Cut &amp; Export
        </button>
      </nav>

      {projectNotice ? (
        <p role="status" className="rounded border px-3 py-2 text-sm">
          {projectNotice}
        </p>
      ) : null}

      {recoveredTakes.length > 0 ? (
        <div className="rounded border px-3 py-2 text-sm">
          <p className="font-medium">Recovered recordings</p>
          <ul className="mt-1 flex flex-col gap-1">
            {recoveredTakes.map((t) => (
              <li key={t.id} className="flex items-center gap-2">
                <span>{t.closedFile}</span>
                <button type="button" onClick={() => handleRecoveredKeep(t.id)} className="rounded border px-2 py-0.5">
                  Keep
                </button>
                <button type="button" onClick={() => void handleRecoveredDelete(t.id)} className="rounded border px-2 py-0.5">
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {activePanel === 'cutexport' ? (
        <CutExportPanel
          take={cutTake}
          onSaveBundle={() => void handleSaveBundle()}
          onOpenBundle={(file) => void handleOpenBundle(file)}
          bundleNote={bundleNote}
          onTakeEdited={() => {
            // Marker edits autosave with the project manifest; the
            // in-session edit state lives in the panel, and the
            // manifest save below keeps the project file current.
            const store = projectStore();
            if (store && projectRef.current) {
              void writeFileAtomic(store, MANIFEST_FILENAME, serializeManifest(projectRef.current)).catch(() => {});
            }
          }}
        />
      ) : null}

      <div className={activePanel === 'cutexport' ? 'hidden' : undefined}>
      <PreviewStage
        canvasRef={canvasRefCallback}
        layout={layout}
        onPresetChange={handlePresetChange}
        onFreeformToggle={handleFreeformToggle}
        onRectChange={handleRectChange}
        onRectCommit={handleRectCommit}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
          <SourcePanel
            cameras={cameras}
            mainDeviceId={mainDeviceId}
            onMainDeviceChange={(id) => void handleMainDeviceChange(id)}
            secondDeviceId={secondDeviceId}
            onSecondDeviceChange={handleSecondDeviceChange}
            activeSource={sourceKind === 'none' ? null : sourceKind}
            onToggleSource={handleToggleSource}
            onOpenPhonePanel={() => setPhoneModalOpen(true)}
            phoneStatus={phoneStatus}
            cameraError={cameraError}
            sourceNote={sourceNote}
            duplicateWarning={duplicateWarning}
          />
          <ClickerPanel
            microphones={microphones}
            micDeviceId={micDeviceId}
            onMicDeviceChange={(id) => void handleMicChange(id)}
            telemetry={telemetry}
            triggerMode={triggerMode}
            onTriggerModeChange={handleTriggerModeChange}
            cooldownMs={cooldownMs}
            onCooldownChange={handleCooldownChange}
            armed={armed}
            onArmedChange={(next) => void handleArmedChange(next)}
            chimeEnabled={chimeEnabled}
            onChimeChange={handleChimeChange}
            phoneMixEnabled={phoneMixEnabled}
            onPhoneMixChange={handlePhoneMixChange}
            onCalibrate={() => setCalibModalOpen(true)}
            audioError={audioError}
            fsmNote={fsmNote}
          />
        </div>

        <div className="flex flex-col gap-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
          <AudioWaveform getAnalyser={() => audioRef.current?.getRecordingAnalyser() ?? null} />
          <RecordingPanel
            mode={mode}
            onModeChange={setMode}
            resolution={resolution}
            onResolutionChange={handleResolutionChange}
            recording={recording}
            paused={recPaused}
            pauseSupported={
              typeof MediaRecorder !== 'undefined' &&
              typeof MediaRecorder.prototype.pause === 'function' &&
              typeof MediaRecorder.prototype.resume === 'function'
            }
            onPauseToggle={handlePauseToggle}
            onStart={() => void startRecording()}
            onStop={() => void stopRecording()}
            onAddMarker={() => addMarker('manual')}
            markerCount={markerCount}
            clips={clips}
            clickCutExport={clickCutExport}
            storageTier={storageTier}
            directoryName={directoryName}
            folderPermissionPending={folderPermissionPending}
            folderError={folderError}
            folderBlocked={folderBlocked}
            onPickFolder={() => void handlePickFolder()}
            recordError={recordError}
            keyframesEnabled={keyframesEnabled}
            onKeyframesEnabledChange={handleKeyframesEnabledChange}
          />
        </div>
      </div>

      </div>

      <ClassroomFeedbackHud
        recording={recording}
        paused={recPaused}
        elapsedMs={elapsedMs}
        clipNumber={clipCounterRef.current}
        markerCount={markerCount}
        mode={mode}
      />

      <PhoneConnectModal
        open={phoneModalOpen}
        onClose={() => setPhoneModalOpen(false)}
        peerUrl={peerUrl}
        peerStatus={phoneStatus}
        onStartPeerJs={handleStartPeerJs}
      />

      <CalibrationModal
        open={calibModalOpen}
        onClose={() => setCalibModalOpen(false)}
        onCapture={handleCalibrationCapture}
        onApply={handleCalibrationApply}
      />

      <video ref={mainVideoRef} autoPlay playsInline muted style={hiddenVideoStyle} aria-hidden="true" />
      <video ref={subVideoRef} autoPlay playsInline muted style={hiddenVideoStyle} aria-hidden="true" />
    </main>
  );
}
