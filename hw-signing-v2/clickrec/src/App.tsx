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
  openDisplayTabCapture,
  openMainCamera,
  openSecondCamera,
  stopStream,
} from './sources/cameraSources';
import { findIriunCamera } from './sources/vdoNinja';
import { PhoneHostSession } from './webrtc/signaling';
import { buildPhoneConnectUrl, parsePhoneConnectUrl } from './webrtc/qrCodec';
import { SourceStreamCache, type CachedSourceKind } from './sources/sourceStreams';
import { RecorderEngine } from './recording/recorderEngine';
import { formatClipFilename, negotiateWebmRecorderMime } from './recording/mimeNegotiator';
import { StorageSinkManager } from './storage/storageSink';
import { loadDirectoryHandle, saveDirectoryHandle } from './storage/directoryStore';
import { loadRecordingMode, saveRecordingMode } from './storage/recordingModeStore';
import { buildClickCutProjectJson, formatClickCutFilename } from './export/clickcutExport';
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
import { CutExportPanel } from './cutexport/CutExportPanel';
import SavedClipsFooter from './components/SavedClipsFooter';
import HomeworkGuidance from './components/HomeworkGuidance';
import type { PanelTake } from './cutexport/panelModel';
import { assessFolderGate, startRecordingBlockReason } from './combined/folderGate';
import {
  allocateTakeNumber,
  checkFormatLock,
  createProjectManifest,
  loadProject,
  rebuildProjectFromScan,
  saveProject,
  takeIdentity,
  writeFileAtomic,
  type ProjectFormat,
  type ProjectManifest,
} from './combined/project';
import {
  closedNameForBase,
  companionNameForBase,
  intermediateNameForBase,
  recordingBaseName,
} from './combined/takeNaming';
import { closeClipInStore } from './combined/closeClip';
import { DELETED_FOLDER_NAME, moveFileToDeleted } from './combined/moveToDeleted';
import { countCuts, deleteTakeImpact, removeTakeSegments } from './combined/editState';
import { fingerprint, matchFilesToTakes } from './combined/identity';
import { closedFileFor, intermediateFileFor } from './combined/lifecycle';
import { closeTakeInStore, recoverOrphansInStore, registerIntermediateTake, type CloseFn } from './combined/closeTake';
import { closeIntermediateToMp4, probeDurationSec, readEmbeddedTakeId } from './combined/transcode';
import { FsProjectStore } from './combined/fsProjectStore';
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
  const [vdoCaptured, setVdoCaptured] = useState(false);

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

  // The mode is restored from the previous session (see
  // recordingModeStore.ts): re-initialising it to clip-per-click on
  // every load silently turned the first recording of a later
  // sitting into a clip instead of a homework take, and the clip —
  // never registered in project.json and carrying no take identity —
  // was lost to the project.
  const [mode, setMode] = useState<RecordingMode>(() => loadRecordingMode());
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const handleModeChange = useCallback((nextMode: RecordingMode) => {
    setMode(nextMode);
    saveRecordingMode(nextMode);
  }, []);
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
  const [storageTier, setStorageTier] = useState<StorageTier>('blob');
  const [directoryName, setDirectoryName] = useState<string | null>(null);
  const [folderPermissionPending, setFolderPermissionPending] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [folderBlocked, setFolderBlocked] = useState(false);
  // Whether the student has selected the homework folder in this
  // session — by picking it in Chrome's folder picker, or by the
  // explicit Reconnect act that re-grants the folder restored from a
  // previous visit. Nothing else sets this: the sink restoring a
  // handle silently at page load does not, and neither does clicking
  // a Choose/Open-folder button until the picker it opens returns a
  // folder. The folder gate requires an in-session selection, so a
  // recording can never start into a folder the student did not
  // choose this visit.
  const [folderSelected, setFolderSelected] = useState(false);
  const folderSelectedRef = useRef(false);
  const markFolderSelected = useCallback(() => {
    folderSelectedRef.current = true;
    setFolderSelected(true);
  }, []);
  const [recordError, setRecordError] = useState<string | null>(null);
  // ----- Combined Best Take app (Record / Cut & Export) -----
  const [activePanel, setActivePanel] = useState<'record' | 'cutexport'>('record');
  const [panelTakes, setPanelTakes] = useState<PanelTake[]>([]);
  const [projectNotice, setProjectNotice] = useState<string | null>(null);
  const [projectSummary, setProjectSummary] = useState<{
    folderName: string;
    lastSaved: number;
    takeCount: number;
    cutCount: number;
  } | null>(null);
  const [existingExportNames, setExistingExportNames] = useState<string[]>([]);
  const [projectKey, setProjectKey] = useState<string>('none');
  const panelUrlsRef = useRef<string[]>([]);
  const [recoveredTakes, setRecoveredTakes] = useState<Array<{ id: string; closedFile: string }>>([]);
  const projectRef = useRef<ProjectManifest | null>(null);
  const currentTakeRef = useRef<{
    id: string;
    intermediateFile: string;
    fileNames?: { intermediateFile: string; closedFile: string };
    /** Folder-and-counter base name the take's files were recorded under. */
    base?: string;
  } | null>(null);
  // A clip-per-click clip in progress, recorded under its
  // folder-and-counter base name (see startRecording). Clips advance
  // the project counter but are never registered as takes.
  const currentClipRef = useRef<{ base: string; intermediateFile: string } | null>(null);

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

  /**
   * Opens the Iriun phone camera (an ordinary system camera whose label
   * contains "Iriun") as the secondary source. Iriun has no separate
   * transport: the phone app + desktop driver present it as a local
   * camera, so this is the same open path as Webcam 2, cached under its
   * own kind so switching away preserves it.
   */
  const openIriunCamera = useCallback(
    async (deviceId: string) => {
      if (!deviceId || deviceId === mainDeviceIdRef.current) return;
      try {
        const stream = await openSecondCamera(deviceId);
        attachSubStream(stream, 'iriun', true);
        setSourceNote(null);
      } catch (err) {
        setSourceNote(`Iriun camera error: ${errorMessage(err, 'unable to open.')}`);
      }
    },
    [attachSubStream],
  );

  /**
   * Captures the VDO.Ninja browser tab into the secondary preview. The
   * captured stream is cached under its own kind; when the student stops
   * sharing the tab, the source clears itself and says so in plain words.
   */
  const handleCaptureVdoTab = useCallback(async () => {
    try {
      const stream = await openDisplayTabCapture(() => {
        attachSubStream(null, 'vdo', true);
        setVdoCaptured(false);
        setSourceNote(
          'Tab sharing stopped, so the VDO.Ninja picture is off. Capture the tab again to bring it back.',
        );
      });
      attachSubStream(stream, 'vdo', true);
      setVdoCaptured(true);
      setSourceNote(null);
    } catch (err) {
      setVdoCaptured(false);
      setSourceNote(
        `Tab capture did not start: ${errorMessage(err, 'unable to capture the tab.')}`,
      );
    }
  }, [attachSubStream]);

  /**
   * Re-enumerates devices (the Iriun "Check again" button); no reload.
   * When the Iriun source is on and still nothing is found, say so —
   * a re-check that changes nothing on screen reads as a dead end.
   */
  const handleRecheckDevices = useCallback(() => {
    void refreshDevices()
      .then((lists) => {
        if (
          sourceKindRef.current === 'iriun' &&
          findIriunCamera(lists.cameras) < 0
        ) {
          setSourceNote(
            'Checked again just now — still no Iriun phone camera found. Check that Iriun is open on both the phone and this computer, and that the phone is plugged in by USB cable or on the same Wi-Fi network. If it still does not appear, click WebRTC at the top of this panel instead.',
          );
        }
      })
      .catch(() => {});
  }, [refreshDevices]);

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
      } else if (kind === 'iriun' && !cached) {
        const idx = findIriunCamera(cameras);
        if (idx >= 0) {
          void openIriunCamera(cameras[idx].deviceId);
        }
        // When no Iriun camera is present yet, the panel shows the
        // 3-step instruction; the device-appear effect below opens it
        // automatically as soon as it shows up.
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
    [cameras, openIriunCamera, openLocalSecondCamera, secondDeviceId, showSubStream],
  );

  // The Iriun phone camera appearing while the Iriun source is on (the
  // student plugged in the USB cable, or pressed "Check again") opens it
  // automatically — no page reload, no extra click.
  const iriunCameraIndex = findIriunCamera(cameras);
  const iriunCamera = iriunCameraIndex >= 0 ? cameras[iriunCameraIndex] : null;
  useEffect(() => {
    if (sourceKind !== 'iriun' || !iriunCamera) return;
    if (subStreamsRef.current?.has('iriun')) return;
    void openIriunCamera(iriunCamera.deviceId);
  }, [sourceKind, iriunCamera, openIriunCamera]);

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
    const loaded = await loadProject(store);
    if (loaded) {
      projectRef.current = loaded.manifest;
      return projectRef.current;
    }
    const manifest = createProjectManifest('Best Take Project', currentProjectFormat());
    projectRef.current = manifest;
    projectRef.current = await saveProject(store, manifest);
    return projectRef.current;
  }, [projectStore, currentProjectFormat]);

  const mediabunnyClose: CloseFn = useCallback(async (bytes, expectedDurationSec, takeId) => {
    const blob = new Blob([bytes as BlobPart], { type: 'video/webm' });
    const result = await closeIntermediateToMp4(blob, expectedDurationSec, takeId);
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
      await syncProjectFromFolder();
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
      // Delete the files under the names the project recorded for this
      // take (folder-and-counter names for new recordings); the
      // take-id-derived names remain as a fallback for takes recorded
      // before names were recorded.
      const recorded = projectRef.current?.takes.find((t) => t.id === id);
      const recoveredEntry = recoveredTakes.find((t) => t.id === id);
      const closedName = recorded?.closedFile ?? recoveredEntry?.closedFile ?? closedFileFor(id);
      const intermediateName = recorded?.intermediateFile ?? intermediateFileFor(id);
      await store.deleteFile(closedName).catch(() => {});
      await store.deleteFile(intermediateName).catch(() => {});
      if (projectRef.current) {
        projectRef.current = {
          ...projectRef.current,
          takes: projectRef.current.takes.filter((t) => t.id !== id),
        };
        await saveProject(store, projectRef.current).catch(() => {});
      }
    }
    setRecoveredTakes((prev) => prev.filter((t) => t.id !== id));
  }, [projectStore, recoveredTakes]);

  // ----- Folder sync: load, reconcile, summarise -----

  const buildPanelTakes = useCallback(
    async (manifest: ProjectManifest, store: FsProjectStore): Promise<PanelTake[]> => {
      for (const url of panelUrlsRef.current) URL.revokeObjectURL(url);
      panelUrlsRef.current = [];
      const present = new Set(await store.listFiles());
      const takes: PanelTake[] = [];
      manifest.takes.forEach((take, i) => {
        takes.push({
          id: take.id,
          title: `Take ${i + 1}`,
          videoUrl: null,
          videoBlob: null,
          durationSec: take.durationSec,
          markers: (take.markers ?? []).map((m) => ({ id: m.id, timeSec: m.timeSec, source: m.source })),
          missing: take.status !== 'intermediate' && !present.has(take.closedFile),
          closedFileName: take.closedFile,
        });
      });
      for (const pt of takes) {
        if (pt.missing) continue;
        const bytes = await store.readFile(pt.closedFileName);
        if (bytes) {
          const blob = new Blob([bytes as BlobPart], { type: 'video/mp4' });
          pt.videoBlob = blob;
          pt.videoUrl = URL.createObjectURL(blob);
          panelUrlsRef.current.push(pt.videoUrl);
        } else {
          pt.missing = true;
        }
      }
      return takes;
    },
    [],
  );

  const exportsStore = useCallback(async (): Promise<FsProjectStore | null> => {
    const root = sinkRef.current?.getDirectoryHandle();
    if (!root) return null;
    const dir = await root.getDirectoryHandle('Exports', { create: true });
    return new FsProjectStore(dir);
  }, []);

  const refreshExportNames = useCallback(async () => {
    const st = await exportsStore().catch(() => null);
    if (st) setExistingExportNames(await st.listFiles());
  }, [exportsStore]);

  const handleExportToFolder = useCallback(
    async (blob: Blob, filename: string): Promise<string> => {
      const st = await exportsStore();
      if (!st) throw new Error('No homework folder is open, so the finished video could not be saved.');
      await writeFileAtomic(st, filename, new Uint8Array(await blob.arrayBuffer()));
      await refreshExportNames();
      return `the Exports folder inside \u201C${sinkRef.current?.getDirectoryName() ?? 'your homework folder'}\u201D`;
    },
    [exportsStore, refreshExportNames],
  );

  /**
   * Loads the project from the granted folder: backup fallback when the
   * project file is unreadable, a rebuild from the folder's recordings
   * when both copies are unusable, and identity reconciliation for
   * files renamed outside the app. The granted folder's project
   * becomes the current project.
   */
  const syncProjectFromFolder = useCallback(async () => {
    const store = projectStore();
    if (!store) return;
    const notices: string[] = [];
    let manifest: ProjectManifest;
    const loaded = await loadProject(store);
    if (loaded) {
      manifest = loaded.manifest;
      if (loaded.recoveredFrom === 'backup') {
        notices.push('The project file could not be read, so its backup copy was used. No recordings were lost.');
      }
    } else {
      const names = await store.listFiles();
      const mp4s = names.filter((n) => n.toLowerCase().endsWith('.mp4'));
      if (mp4s.length > 0) {
        manifest = rebuildProjectFromScan(
          sinkRef.current?.getDirectoryName() ?? 'Best Take Project',
          currentProjectFormat(),
          mp4s.map((name) => ({ name })),
        );
        manifest = await saveProject(store, manifest);
        notices.push(
          'The project file and its backup could not be read. A new project file was built from the recordings in this folder: every recording was recovered, but cuts and markers could not be recovered.',
        );
      } else {
        manifest = await saveProject(
          store,
          createProjectManifest('Best Take Project', currentProjectFormat()),
        );
      }
    }

    // The folder the student chose is the project: the chosen folder's
    // project simply becomes the current one, with no confirmation and
    // no mismatch state. Nothing is lost by switching — every change
    // to the previously open project was saved into its own folder at
    // the moment it was made (takes, markers, cuts and deletions all
    // persist immediately), so that project stands complete in its
    // folder and reopens exactly as left.

    // Identity reconciliation: a file renamed outside the app is found
    // by the identity inside the video file, then by fingerprint.
    const fileNames = await store.listFiles();
    const scanned = [];
    for (const name of fileNames) {
      if (!name.toLowerCase().endsWith('.mp4')) continue;
      const bytes = await store.readFile(name);
      if (!bytes) continue;
      const blob = new Blob([bytes as BlobPart], { type: 'video/mp4' });
      const embeddedId = await readEmbeddedTakeId(blob);
      const durationSec = (await probeDurationSec(blob)) ?? 0;
      scanned.push({
        name,
        sizeBytes: bytes.byteLength,
        durationSec,
        ...(embeddedId ? { embeddedId } : {}),
        fingerprint: fingerprint(bytes, durationSec, bytes.byteLength),
      });
    }
    const matches = matchFilesToTakes(manifest.takes, scanned);
    let changed = false;
    const missingNames: string[] = [];
    for (const match of matches) {
      const take = manifest.takes.find((t) => t.id === match.takeId);
      if (!take) continue;
      if (match.status === 'found' && match.fileName) {
        if (match.renamed) {
          const takeNo = manifest.takes.findIndex((t) => t.id === take.id) + 1;
          notices.push(
            `Take ${takeNo}: \u201C${take.closedFile}\u201D is now named \u201C${match.fileName}\u201D. It is the same recording; nothing in it has changed. The app will keep calling it Take ${takeNo}.`,
          );
          take.closedFile = match.fileName;
          changed = true;
        }
        if (!take.fingerprint) {
          const sc = scanned.find((f) => f.name === match.fileName);
          if (sc) {
            take.fingerprint = sc.fingerprint;
            changed = true;
          }
        }
      } else if (match.status === 'missing' && take.status !== 'intermediate') {
        const takeNo = manifest.takes.findIndex((t) => t.id === take.id) + 1;
        missingNames.push(`Take ${takeNo} (${take.closedFile})`);
      }
    }
    // A video file in the folder that carries a take identity the
    // project does not know — for example a recording that was removed
    // and later found and copied back — is added back as a take. It is
    // not placed in the finished video; the student adds it explicitly.
    const claimedNames = new Set(
      matches.filter((mm) => mm.status === 'found').map((mm) => mm.fileName),
    );
    for (const sc of scanned) {
      if (claimedNames.has(sc.name)) continue;
      if (!sc.embeddedId) continue;
      // Known means the identity is one of this project's takes —
      // compared against each take's recorded identity (which is
      // what the file's tag carries), not only its id.
      if (manifest.takes.some((t) => takeIdentity(t) === sc.embeddedId)) continue;
      manifest = {
        ...manifest,
        takes: [
          ...manifest.takes,
          {
            id: sc.embeddedId,
            intermediateFile: `${sc.embeddedId}.partial.webm`,
            closedFile: sc.name,
            durationSec: sc.durationSec,
            sizeBytes: sc.sizeBytes,
            status: 'closed' as const,
            createdAt: Date.now(),
            fingerprint: sc.fingerprint,
          },
        ],
      };
      changed = true;
      notices.push(
        `Found \u201C${sc.name}\u201D in this folder and added it back as a recording. It is not in your finished video yet; add it in \u201CEdit and export these recordings\u201D if it belongs there.`,
      );
    }
    if (missingNames.length === 1) {
      notices.push(
        `This recording is missing from this folder: ${missingNames[0]}. Its place in your finished video is being kept. Choose the folder that has it, or remove the recording, before exporting.`,
      );
    } else if (missingNames.length > 1) {
      notices.push(
        `These recordings are missing from this folder: ${missingNames.join(', ')}. Their places in your finished video are being kept. Choose the folder that has them, or remove the recordings, before exporting.`,
      );
    }
    if (changed) manifest = await saveProject(store, manifest);

    projectRef.current = manifest;
    const cuts = countCuts(manifest);
    setProjectSummary({
      folderName: sinkRef.current?.getDirectoryName() ?? manifest.name,
      lastSaved: manifest.updatedAt,
      takeCount: manifest.takes.length,
      cutCount: cuts,
    });
    setPanelTakes(await buildPanelTakes(manifest, store));
    setProjectKey(`${manifest.projectId}-${Date.now()}`);
    await refreshExportNames();
    setProjectNotice(notices.join(' '));
  }, [projectStore, currentProjectFormat, buildPanelTakes, refreshExportNames]);

  const persistProject = useCallback(
    async (manifest: ProjectManifest) => {
      const store = projectStore();
      if (!store) return;
      projectRef.current = await saveProject(store, manifest);
      const saved = projectRef.current;
      setProjectSummary((prev) =>
        prev
          ? { ...prev, lastSaved: saved.updatedAt, takeCount: saved.takes.length, cutCount: countCuts(saved) }
          : prev,
      );
    },
    [projectStore],
  );

  const handlePanelTakesEdited = useCallback(
    (takes: PanelTake[]) => {
      const manifest = projectRef.current;
      if (!manifest) return;
      const next: ProjectManifest = {
        ...manifest,
        takes: manifest.takes.map((t) => {
          const pt = takes.find((x) => x.id === t.id);
          return pt ? { ...t, markers: pt.markers.map((m) => ({ id: m.id, timeSec: m.timeSec, source: m.source })) } : t;
        }),
      };
      projectRef.current = next;
      void persistProject(next);
    },
    [persistProject],
  );

  const handlePlanChanged = useCallback(
    (plan: Array<{ takeId: string; startSec: number; endSec: number }>) => {
      const manifest = projectRef.current;
      if (!manifest) return;
      const timeline = plan.map((seg, i) => ({
        id: `segment-${seg.takeId}-${i}`,
        takeId: seg.takeId,
        startSec: seg.startSec,
        endSec: seg.endSec,
        included: true,
      }));
      if (JSON.stringify(timeline) === JSON.stringify(manifest.timeline)) return;
      const next = { ...manifest, timeline };
      projectRef.current = next;
      void persistProject(next);
    },
    [persistProject],
  );

  const handleDeleteProjectTake = useCallback(
    async (takeId: string) => {
      const manifest = projectRef.current;
      const store = projectStore();
      if (!manifest || !store) return;
      const take = manifest.takes.find((t) => t.id === takeId);
      if (!take) return;
      const impact = deleteTakeImpact(manifest.timeline, takeId);
      const takeTitle = `Take ${manifest.takes.findIndex((t) => t.id === takeId) + 1}`;
      if (impact.length > 0) {
        const mmss = (sec: number) =>
          `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
        const parts = impact
          .map((seg) => {
            const pos = manifest.timeline.findIndex((x) => x.id === seg.id) + 1;
            return `part ${pos} of your finished video (${mmss(seg.startSec)}\u2013${mmss(seg.endSec)} inside this recording)`;
          })
          .join('; ');
        const ok = window.confirm(
          `${takeTitle} is used in your finished video: ${parts}. Deleting it will move its file to a folder named \u201C${DELETED_FOLDER_NAME}\u201D inside this homework folder and remove those parts. Delete it anyway?`,
        );
        if (!ok) return;
      } else {
        const ok = window.confirm(
          `Delete ${takeTitle}? It is not in your finished video. Its file will be moved to a folder named \u201C${DELETED_FOLDER_NAME}\u201D inside this homework folder, where you can get it back in your file app.`,
        );
        if (!ok) return;
      }
      // Move, never hard-delete: the file goes to the Deleted folder
      // inside this homework folder (a web page cannot use the
      // computer's Recycle Bin or Trash). The move copies and verifies
      // before removing the original; if it fails, the take stays in
      // the project and the student is told.
      try {
        const deletedStore = await store.openSubfolder(DELETED_FOLDER_NAME);
        await moveFileToDeleted(store, deletedStore, take.closedFile);
        const present = new Set(await store.listFiles());
        if (present.has(take.intermediateFile)) {
          await moveFileToDeleted(store, deletedStore, take.intermediateFile);
        }
      } catch (err) {
        setProjectNotice(
          `${takeTitle} was not deleted: its file could not be moved to the ${DELETED_FOLDER_NAME} folder (${errorMessage(err, 'unknown error')}). The recording is still in your homework.`,
        );
        return;
      }
      const next: ProjectManifest = {
        ...manifest,
        takes: manifest.takes.filter((t) => t.id !== takeId),
        timeline: removeTakeSegments(manifest.timeline, takeId),
      };
      projectRef.current = next;
      await persistProject(next);
      setPanelTakes(await buildPanelTakes(next, store));
    },
    [projectStore, persistProject, buildPanelTakes],
  );

  const handleRemoveMissingTake = useCallback(
    async (takeId: string) => {
      const manifest = projectRef.current;
      const store = projectStore();
      if (!manifest || !store) return;
      const next: ProjectManifest = {
        ...manifest,
        takes: manifest.takes.filter((t) => t.id !== takeId),
        timeline: removeTakeSegments(manifest.timeline, takeId),
      };
      projectRef.current = next;
      await persistProject(next);
      setPanelTakes(await buildPanelTakes(next, store));
      setProjectNotice('The missing recording was removed from the project. Its parts are no longer in your finished video.');
    },
    [projectStore, persistProject, buildPanelTakes],
  );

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
    // Combined app folder gate: no folder selected in this session
    // with its project open, no recording — and no silent fallback to
    // browser storage. The gate also blocks non-Chromium browsers (no
    // File System Access API) and a pending re-grant. The granted
    // folder is the project, so no folder can mismatch it. A handle
    // the sink merely holds — restored silently from a previous visit
    // — does not pass: the folder must have been selected this visit
    // (see markFolderSelected) and the project must be open, in both
    // modes, on this single path every recording start goes through.
    {
      const sink = sinkRef.current;
      const gate = assessFolderGate({
        fsAccessSupported: sink?.isDirectoryPickerSupported() ?? false,
        folderGranted: Boolean(sink?.getDirectoryHandle()),
        regrantPending: Boolean(sink?.getPendingDirectoryName()),
        directToDisk: sink?.getActiveTier() === 'fs-access',
        folderSelectedThisSession: folderSelectedRef.current,
        projectOpen: projectRef.current !== null,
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
      let recordFilename = takeId ? intermediateFileFor(takeId) : filename;
      let takeFileNames: { intermediateFile: string; closedFile: string } | null = null;
      let recordingBase: string | null = null;
      {
        // Every recording made into the folder — a continuous
        // (homework) take or a clip-per-click clip — takes its file
        // name from the folder and the project's own counter:
        // "<FolderName>-<counter>", the words of the folder name
        // joined in camel case (see takeNaming.ts). One counter
        // serves both kinds, so a number identifies exactly one
        // recording in the folder whichever kind it is, and numbers
        // may skip across kinds. The counter is allocated from the
        // project file and the advanced counter is saved before
        // recording starts, so the number is never reused — not
        // after a deletion, and not after a crash. A clip advances
        // only the counter: it is never registered as a take. The
        // take id (a take's identity) is unchanged.
        const store = projectStore();
        const manifest = await ensureProject();
        if (store && manifest) {
          const allocated = allocateTakeNumber(manifest);
          projectRef.current = allocated.manifest;
          await saveProject(store, allocated.manifest);
          recordingBase = recordingBaseName(
            sinkRef.current?.getDirectoryName() ?? manifest.name,
            allocated.number,
          );
          recordFilename = intermediateNameForBase(recordingBase);
          if (isContinuous && takeId) {
            takeFileNames = {
              intermediateFile: recordFilename,
              closedFile: closedNameForBase(recordingBase),
            };
          }
        }
      }
      currentTakeRef.current = takeId
        ? {
            id: takeId,
            intermediateFile: recordFilename,
            ...(takeFileNames ? { fileNames: takeFileNames } : {}),
            ...(recordingBase ? { base: recordingBase } : {}),
          }
        : null;
      currentClipRef.current =
        !isContinuous && recordingBase
          ? { base: recordingBase, intermediateFile: recordFilename }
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
      recordingRef.current = false;
      recPausedRef.current = false;
      setRecPaused(false);
      setRecording(false);
      const durationMs =
        result.durationMs > 0 ? result.durationMs : activeElapsedNow();
      const tier = sinkRef.current?.getActiveTier() ?? 'blob';
      // The recording's final file name, shown in the Saved Clips
      // list and carried by its ClickCut companion. The closings
      // below replace these legacy values with the recording's real
      // file name; they survive only for a recording made without a
      // project folder, which keeps its clip-NNN name as before.
      let finalFilename = formatClipFilename(
        clipNumber,
        result.mimeType.includes('mp4') ? 'mp4' : 'webm',
      );
      let finalMimeType = result.mimeType;
      let finalSizeBytes = result.sizeBytes;
      let recordingBase: string | null = null;

      // ----- Unified clip closing: close the clip's intermediate ---
      // A clip-per-click clip was recorded to the same crash-safe
      // intermediate under the same folder-and-counter base name as
      // a take; close it with the same conversion. A clip is never
      // registered as a take, and a failed conversion keeps the WebM
      // as the clip's file (see closeClip.ts).
      if (!wasContinuous && currentClipRef.current) {
        const clip = currentClipRef.current;
        currentClipRef.current = null;
        recordingBase = clip.base;
        const store = projectStore();
        if (store) {
          const outcome = await closeClipInStore(
            store,
            clip.base,
            durationMs / 1000,
            mediabunnyClose,
          );
          finalFilename = outcome.fileName;
          finalMimeType = outcome.closed ? 'video/mp4' : 'video/webm';
          if (outcome.sizeBytes > 0) finalSizeBytes = outcome.sizeBytes;
          if (!outcome.closed) {
            setProjectNotice(
              `The clip ${outcome.fileName} could not be converted to MP4 (${outcome.problems.join('; ')}), so it was kept as WebM. The recording itself is safe in your homework folder.`,
            );
          }
        } else {
          finalFilename = clip.intermediateFile;
        }
      }

      // ----- Combined app: hand the take to Cut & Export, close it -----
      if (wasContinuous && currentTakeRef.current) {
        const takeId = currentTakeRef.current.id;
        const takeFileNames = currentTakeRef.current.fileNames;
        recordingBase = currentTakeRef.current.base ?? recordingBase;
        currentTakeRef.current = null;
        try {
          const store = projectStore();
          let manifest = await ensureProject();
          if (store && manifest) {
            manifest = registerIntermediateTake(
              manifest,
              takeId,
              durationMs / 1000,
              result.sizeBytes,
              Date.now(),
              takeFileNames,
            );
            projectRef.current = manifest;
            await saveProject(store, manifest);
            const closed = await closeTakeInStore(store, manifest, takeId, mediabunnyClose);
            projectRef.current = closed.manifest;
            if (closed.outcome.closed) {
              if (takeFileNames) {
                finalFilename = takeFileNames.closedFile;
                finalMimeType = 'video/mp4';
                const closedTake = closed.manifest.takes.find((t) => t.id === takeId);
                if (closedTake) finalSizeBytes = closedTake.sizeBytes;
              }
              // Markers made while recording are part of the project
              // file, so they are already in the editor when the
              // student switches panels, today or next week.
              const withMarkers: ProjectManifest = {
                ...closed.manifest,
                takes: closed.manifest.takes.map((t) =>
                  t.id === takeId
                    ? {
                        ...t,
                        markers: sessionMarkers.map((m) => ({
                          id: m.id,
                          timeSec: m.timeSec,
                          source: (m as { source?: string }).source === 'manual' ? ('manual' as const) : ('auto' as const),
                        })),
                      }
                    : t,
                ),
              };
              projectRef.current = withMarkers;
              await saveProject(store, withMarkers);
              setPanelTakes(await buildPanelTakes(withMarkers, store));
              setProjectSummary((prev) =>
                prev
                  ? { ...prev, takeCount: withMarkers.takes.length, cutCount: countCuts(withMarkers) }
                  : prev,
              );
              setProjectNotice(
                withMarkers.timeline.length > 0
                  ? 'Recording saved to your homework folder. This new recording is not in your finished video yet: in \u201CEdit and export these recordings\u201D below, add it where it belongs, then export again. Nothing has been submitted yet \u2014 you submit the exported video yourself.'
                  : 'Recording saved to your homework folder. When you are ready, use \u201CEdit and export these recordings\u201D below to cut it and export your finished video. Nothing has been submitted yet \u2014 you submit the exported video yourself.',
              );
            } else {
              if (takeFileNames) {
                finalFilename = takeFileNames.intermediateFile;
              }
              setProjectNotice(
                `The take was recorded but could not be closed to MP4 yet (${closed.outcome.problems.join('; ')}). Its WebM intermediate is safe in the project folder and will be closed automatically at the next launch.`,
              );
            }
          }
        } catch (err) {
          setProjectNotice(
            `The take was recorded, but preparing it for editing failed (${errorMessage(err, 'unknown error')}). The recording file is in the project folder.`,
          );
        }
      }

      const record: SavedClipRecord = {
        id: `clip-${clipNumber}-${Date.now()}`,
        filename: finalFilename,
        mimeType: finalMimeType,
        sizeBytes: finalSizeBytes,
        durationMs,
        tier,
        createdAt: Date.now(),
        ...(result.downloadUrl ? { downloadUrl: result.downloadUrl } : {}),
        ...(result.opfsPath ? { opfsPath: result.opfsPath } : {}),
        ...(wasContinuous ? { markerCount: sessionMarkers.length } : {}),
      };
      setClips((prev) => [...prev, record]);

      // The ClickCut companion carries the recording's own base
      // name — "<FolderName>-<counter>.clickcut.json" — for takes
      // and clips alike, replacing the clip-NNN naming. Its contents
      // are unchanged; a clip's clicks are its start/stop triggers,
      // not markers, so a clip's companion carries no markers.
      if (wasContinuous || recordingBase) {
        const session = buildClickCutProjectJson({
          filename: finalFilename,
          fileSize: finalSizeBytes,
          durationSec: durationMs / 1000,
          markers: wasContinuous ? sessionMarkers : [],
          hpfCutoffHz: cutoffHz,
          sensitivity,
        });
        const jsonText = JSON.stringify(session, null, 2);
        const jsonFilename = recordingBase
          ? companionNameForBase(recordingBase)
          : formatClickCutFilename(finalFilename);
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
      recordingRef.current = false;
      recPausedRef.current = false;
      setRecPaused(false);
      setRecording(false);
      setRecordError(`Recording failed to stop cleanly: ${errorMessage(err, 'unknown error')}`);
    }
  }, [activeElapsedNow, cutoffHz, sensitivity, projectStore, ensureProject, mediabunnyClose]);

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

  /**
   * Folder selection, the in-session act that makes recording
   * possible (see the folder gate). Two intents:
   * - 'reconnect' (the Recording panel's folder button while it is
   *   labelled "Reconnect Folder"): re-grant the folder restored from
   *   a previous visit, from this click (requestPermission requires a
   *   user gesture). That explicit act is itself an in-session
   *   selection of that folder. If the re-grant is denied, fall
   *   through to the picker so a different folder can be chosen.
   * - 'choose' (every other folder button: "Choose folder…", "Choose
   *   a different folder", "Open a different folder", "Choose the
   *   folder that has it"): ALWAYS opens Chrome's folder picker,
   *   whatever folder state the app is in — a button named Choose
   *   must choose, visibly. The picker opens at the currently granted
   *   folder when there is one (startIn). Only a successful pick —
   *   the picker returning a folder — selects a folder for this
   *   session and opens its project; cancelling the picker changes
   *   nothing.
   */
  const handlePickFolder = useCallback(async (intent: 'choose' | 'reconnect' = 'choose') => {
    const sink = sinkRef.current;
    if (!sink) return;
    if (intent === 'reconnect' && sink.getPendingDirectoryName()) {
      const granted = await sink.requestPendingDirectoryPermission();
      if (granted) {
        setStorageTier(sink.getActiveTier());
        setDirectoryName(sink.getDirectoryName());
        setFolderPermissionPending(false);
        setFolderError(null);
        setFolderBlocked(false);
        markFolderSelected();
        void runRecoveryScanRef.current();
        return;
      }
      // Permission denied: fall through to the picker, so a different
      // folder can be chosen instead.
    }
    let pickedName: string | null = null;
    try {
      pickedName = await sink.pickDirectory(sink.getDirectoryHandle());
      if (pickedName !== null) {
        setFolderError(null);
        setFolderBlocked(false);
      }
    } catch (err) {
      // AbortError (user cancelled) is handled inside the sink and never
      // reaches here. Anything else — notably Chrome's SecurityError for
      // blocklisted folders such as Documents or Downloads themselves —
      // gets a specific hint. Chrome rejects the pick before returning
      // any handle, and on some systems even the picker's own New folder
      // route is refused for those folders, so the instruction is to
      // create the folder first.
      const name = (err as { name?: unknown } | null)?.name;
      if (name !== 'AbortError') {
        setFolderBlocked(true);
        setFolderError(
          'Chrome blocked that folder because it is a system folder. First create a folder for recordings — for example ClickRec Recordings inside Documents — then choose that folder here. Chrome blocks Documents, Downloads and Desktop themselves.',
        );
      }
    }
    setStorageTier(sink.getActiveTier());
    setDirectoryName(sink.getDirectoryName());
    setFolderPermissionPending(Boolean(sink.getPendingDirectoryName()));
    if (pickedName === null) {
      // Picker cancelled, unsupported, or failed: nothing was chosen,
      // so nothing changes — no in-session selection, no project
      // switch; the states above still describe the folder, if any,
      // that was already granted.
      return;
    }
    const handle = sink.getDirectoryHandle();
    if (handle) {
      void saveDirectoryHandle(handle).catch(() => {});
      markFolderSelected();
      void runRecoveryScanRef.current();
    }
  }, [markFolderSelected]);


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

  // The Start Recording block state, from the same folder gate that
  // startRecording enforces: when recording is blocked, the button is
  // disabled and this reason stands beside it (the Edit-and-export
  // footer's convention), visible without clicking anything. The
  // states mirror the sink and project state the gate reads at start.
  const startGate = assessFolderGate({
    fsAccessSupported: sinkRef.current?.isDirectoryPickerSupported() ?? false,
    folderGranted: Boolean(sinkRef.current?.getDirectoryHandle()),
    regrantPending: folderPermissionPending,
    directToDisk: storageTier === 'fs-access',
    folderSelectedThisSession: folderSelected,
    projectOpen: projectSummary !== null,
  });
  const recordBlockReason = recording ? null : startRecordingBlockReason(startGate);

  // Chrome only, stated before anything else: only Chrome gives a web
  // page continuing access to a folder on the computer, and the whole
  // project — recordings and edits — lives in that folder.
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isChrome = /Chrome\//.test(ua) && !/Edg\/|OPR\/|SamsungBrowser|YaBrowser/.test(ua);
  if (!isChrome) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-4 p-6">
        <h1 className="text-xl font-semibold">Best Take</h1>
        <p className="text-base">
          This app works only in Google Chrome, because only Chrome gives a web page continuing
          access to a folder on your computer, and your recordings and edits are kept in that
          folder. Open this page in Google Chrome instead. If Chrome is not on this computer,
          use a computer that has it. This browser cannot record or save your work here, and
          seeing this message has not changed anything in your homework folder.
        </p>
      </main>
    );
  }

  return (
    <main
      data-testid="studio-root"
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-5 p-4 sm:p-6"
    >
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
          takes={panelTakes}
          onTakesEdited={handlePanelTakesEdited}
          onRecordMore={() => setActivePanel('record')}
          onOpenDifferentFolder={() => void handlePickFolder()}
          existingExportNames={existingExportNames}
          projectKey={projectKey}
          initialSegments={
            projectRef.current && projectRef.current.timeline.length > 0
              ? projectRef.current.timeline
                  .filter((seg) => seg.included)
                  .map((seg) => ({ takeId: seg.takeId, startSec: seg.startSec, endSec: seg.endSec }))
              : null
          }
          onPlanChanged={handlePlanChanged}
          exportBaseName={projectSummary ? `${projectSummary.folderName} — Finished video` : undefined}
          onExportToFolder={handleExportToFolder}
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
            vdoCaptured={vdoCaptured}
            onCaptureVdoTab={() => void handleCaptureVdoTab()}
            iriunCamera={iriunCamera}
            onRecheckDevices={handleRecheckDevices}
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
            onModeChange={handleModeChange}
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
            onPickFolder={() =>
              void handlePickFolder(folderPermissionPending ? 'reconnect' : 'choose')
            }
            recordError={recordError}
            recordBlockReason={recordBlockReason}
          />
        </div>
      </div>

      </div>

      {activePanel === 'record' ? (
        <section aria-label="Your recordings for this homework" className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
          <h2 className="text-base font-semibold">Your recordings for this homework</h2>
          {projectSummary ? (
            <p className="text-sm">
              Folder: {projectSummary.folderName} · Last saved{' '}
              {new Date(projectSummary.lastSaved).toLocaleString()} · {projectSummary.takeCount}{' '}
              recording(s) · {projectSummary.cutCount} place(s) cut out
            </p>
          ) : (
            <p className="text-sm">
              No homework folder is open yet. Choose a folder above to start.
            </p>
          )}
          <HomeworkGuidance />
          {panelTakes.length > 0 ? (
            <div className="max-h-[50vh] overflow-y-auto pr-1">
            <ul className="flex flex-col gap-1">
              {panelTakes.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{t.title}</span>
                  <span>{t.closedFileName}</span>
                  <span>{Math.round(t.durationSec)}s</span>
                  {t.missing ? (
                    <>
                      <span className="font-medium">
                        This recording is missing from the folder. Its place in your finished
                        video is being kept. Your finished video cannot be exported until
                        this is sorted out.
                      </span>
                      <button type="button" onClick={() => void handlePickFolder()} className="rounded border px-2 py-0.5">
                        Choose the folder that has it
                      </button>
                      <button type="button" onClick={() => void handleRemoveMissingTake(t.id)} className="rounded border px-2 py-0.5">
                        Remove it from your homework
                      </button>
                      <span className="opacity-80">
                        (This button lets you choose a folder. Choosing a folder does not
                        change or delete anything in this
                        folder. If the folder you choose is another copy of this homework,
                        the app opens that copy, and that is the copy you then work in. If
                        the missing recording is in another copy of this homework
                        folder,
                        choose that copy instead — it will open with everything in it.
                        Removing does not delete any file — the file is already missing. It
                        only takes this recording out of your finished video. If you find the
                        file and copy it back into this folder without removing the recording
                        here first, it returns to its place in your finished video on its own.
                        If you removed it here first and find the file later, copy it into
                        this folder and it comes back as a recording; you can then add it to
                        your finished video again in the editor.)
                      </span>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleDeleteProjectTake(t.id)}
                      aria-label={`Delete ${t.title}`}
                      title={`Delete ${t.title}`}
                      className="rounded border px-2 py-0.5"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="inline-block align-[-2px]"
                      >
                        <path d="M3 6h18" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        <line x1="10" y1="11" x2="10" y2="17" />
                        <line x1="14" y1="11" x2="14" y2="17" />
                      </svg>
                    </button>
                  )}
                </li>
              ))}
            </ul>
            </div>
          ) : null}
          {projectSummary && projectSummary.cutCount > 0 ? (
            <p role="status" className="rounded border px-3 py-2 text-sm">
              Your homework has places cut out. The finished video is made in the Edit &amp;
              Export panel, where those cuts are applied.
            </p>
          ) : null}
          <SavedClipsFooter
            takeCount={panelTakes.length}
            onEdit={() => setActivePanel('cutexport')}
            onOpenDifferentFolder={() => void handlePickFolder()}
          />
        </section>
      ) : null}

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
