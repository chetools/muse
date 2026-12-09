/**
 * Store-level closing, reconciliation, and recovery for the combined app,
 * written against the `ProjectStore` seam with the actual conversion injected
 * (`CloseFn` / `CloseBlobFn`), so the lifecycle — close on stop, concurrent
 * take safety, stuck-intermediate healing, orphan recovery on launch, and
 * atomic manifest updates — is unit-testable without WebCodecs.
 */

import {
  addTake,
  BACKUP_FILENAME,
  loadProject,
  MANIFEST_FILENAME,
  saveProject,
  updateTake,
  writeBlobAtomic,
  writeFileAtomic,
  type ManifestTake,
  type ProjectManifest,
  type ProjectStore,
} from './project';
import {
  closedFileFor,
  intermediateFileFor,
  planRecovery,
  recoveredTakeRecord,
  type ClosePlanEntry,
} from './lifecycle';

/** Result returned by byte- or Blob-based take converters. */
export type CloseConversionResult = (
  | { mp4Bytes: Uint8Array; mp4?: undefined }
  | { mp4: Blob; mp4Bytes?: undefined }
) & {
  durationSec: number;
  verified: boolean;
  problems: string[];
};

/** Converts an intermediate's bytes to a verified MP4. */
export type CloseFn = (
  intermediateBytes: Uint8Array,
  expectedDurationSec: number,
  takeId?: string,
) => Promise<CloseConversionResult>;

/** Converts a lazy File/Blob intermediate to a verified MP4. */
export type CloseBlobFn = (
  intermediate: Blob,
  expectedDurationSec: number,
  takeId?: string,
) => Promise<CloseConversionResult>;

export interface CloseTakeOutcome {
  closed: boolean;
  problems: string[];
}

export interface CloseTakeOptions {
  /**
   * Optional serialized manifest updater so concurrent actions (such as starting
   * Take 5 while Take 4 is still transcoding) cannot be clobbered by a stale
   * pre-transcode manifest snapshot.
   */
  commitManifest?: (
    apply: (latest: ProjectManifest) => ProjectManifest,
  ) => Promise<ProjectManifest>;
}

export interface Mp4ProbeResult {
  sizeBytes: number;
  durationSec: number | null;
  fingerprint?: string;
}

export type ProbeMp4Fn = (
  store: ProjectStore,
  closedFile: string,
) => Promise<Mp4ProbeResult | null>;

export interface ReconcileStuckOutcome {
  manifest: ProjectManifest;
  healedTakeIds: string[];
  cleanedIntermediates: string[];
}

async function persistClosedMp4(
  store: ProjectStore,
  closedFile: string,
  result: CloseConversionResult,
): Promise<number> {
  if (result.mp4) {
    await writeBlobAtomic(store, closedFile, result.mp4);
    return result.mp4.size;
  }
  await writeFileAtomic(store, closedFile, result.mp4Bytes);
  return result.mp4Bytes.byteLength;
}

async function readIntermediateBlob(
  store: ProjectStore,
  intermediateFile: string,
): Promise<Blob | null> {
  if (typeof store.getFile === 'function') {
    const file = await store.getFile(intermediateFile);
    if (file) return file;
  }
  const bytes = await store.readFile(intermediateFile);
  if (!bytes) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: 'video/webm' });
}

async function getClosedFileSize(
  store: ProjectStore,
  fileName: string,
): Promise<number> {
  if (typeof store.getFileSize === 'function') {
    const size = await store.getFileSize(fileName);
    return size ?? 0;
  }
  const bytes = await store.readFile(fileName);
  return bytes ? bytes.byteLength : 0;
}

/**
 * Deletes a temporary or intermediate file with short retry backoff so
 * transient Windows File System Access handle locks right after closing do not
 * strand stale `.partial.webm` files on disk.
 */
async function deleteFileWithRetry(
  store: ProjectStore,
  fileName: string,
  attempts = 3,
  delayMs = 150,
): Promise<boolean> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await store.deleteFile(fileName);
      const remaining = await store.listFiles().catch(() => null);
      if (!remaining || !remaining.includes(fileName)) {
        return true;
      }
    } catch {
      // Retry on transient lock errors.
    }
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return false;
}

async function executeCloseTakeInStore(
  store: ProjectStore,
  manifest: ProjectManifest,
  takeId: string,
  convertTake: (take: ManifestTake) => Promise<CloseConversionResult | null>,
  now: number,
  options?: CloseTakeOptions,
): Promise<{ manifest: ProjectManifest; outcome: CloseTakeOutcome }> {
  const take = manifest.takes.find((t) => t.id === takeId);
  if (!take) {
    return { manifest, outcome: { closed: false, problems: [`unknown take "${takeId}"`] } };
  }

  let result: CloseConversionResult | null;
  try {
    result = await convertTake(take);
  } catch (err) {
    return {
      manifest,
      outcome: {
        closed: false,
        problems: [
          `closing ${take.closedFile} failed: ${err instanceof Error ? err.message : String(err)}`,
        ],
      },
    };
  }
  if (!result) {
    return {
      manifest,
      outcome: { closed: false, problems: [`${take.intermediateFile} is missing`] },
    };
  }
  if (!result.verified) {
    return { manifest, outcome: { closed: false, problems: result.problems } };
  }

  const sizeBytes = await persistClosedMp4(store, take.closedFile, result);
  const patchTake = (target: ProjectManifest): ProjectManifest =>
    updateTake(target, takeId, {
      status: 'closed',
      sizeBytes,
      durationSec: result.durationSec || take.durationSec,
    });

  const updated = options?.commitManifest
    ? await options.commitManifest(patchTake)
    : await saveProject(store, patchTake(manifest), now);

  await deleteFileWithRetry(store, take.intermediateFile);
  return { manifest: updated, outcome: { closed: true, problems: [] } };
}

/**
 * Closes one take in the store: converts its intermediate, writes the MP4
 * atomically, commits status='closed' into the latest manifest, and removes
 * the intermediate.
 */
export function closeTakeInStore(
  store: ProjectStore,
  manifest: ProjectManifest,
  takeId: string,
  closeFn: CloseFn,
  now: number = Date.now(),
  options?: CloseTakeOptions,
): Promise<{ manifest: ProjectManifest; outcome: CloseTakeOutcome }> {
  return executeCloseTakeInStore(
    store,
    manifest,
    takeId,
    async (take) => {
      const intermediate = await store.readFile(take.intermediateFile);
      if (!intermediate) return null;
      return closeFn(intermediate, take.durationSec, takeId);
    },
    now,
    options,
  );
}

/** Lazy File/Blob variant of {@link closeTakeInStore} avoiding full RAM buffering. */
export function closeTakeBlobInStore(
  store: ProjectStore,
  manifest: ProjectManifest,
  takeId: string,
  closeFn: CloseBlobFn,
  now: number = Date.now(),
  options?: CloseTakeOptions,
): Promise<{ manifest: ProjectManifest; outcome: CloseTakeOutcome }> {
  return executeCloseTakeInStore(
    store,
    manifest,
    takeId,
    async (take) => {
      const intermediate = await readIntermediateBlob(store, take.intermediateFile);
      if (!intermediate) return null;
      return closeFn(intermediate, take.durationSec, takeId);
    },
    now,
    options,
  );
}

/**
 * Repairs takes left stuck at `status: 'intermediate'` or with leftover
 * `.partial.webm` files beside an already-closed MP4:
 * - If a stuck `intermediate` take has a valid non-empty `.mp4` on disk,
 *   promotes it to `status: 'closed'` (updating size, duration, fingerprint)
 *   and removes its leftover `.partial.webm`.
 * - If the `.mp4` on disk is empty/corrupt AND `.partial.webm` exists, deletes
 *   the corrupt `.mp4` so orphan recovery can re-close `.partial.webm`.
 * - For already closed/recovered takes with both files present on disk, cleans
 *   up the stale leftover `.partial.webm`.
 */
export async function reconcileStuckIntermediates(
  store: ProjectStore,
  manifest: ProjectManifest,
  probeMp4: ProbeMp4Fn,
  now: number = Date.now(),
): Promise<ReconcileStuckOutcome> {
  const fileNames = await store.listFiles();
  const present = new Set(fileNames);
  let nextManifest = manifest;
  let changed = false;
  const healedTakeIds: string[] = [];
  const intermediatesToDelete: string[] = [];

  for (const take of manifest.takes) {
    if (take.status === 'intermediate') {
      if (!present.has(take.closedFile)) continue;
      let probe: Mp4ProbeResult | null = null;
      try {
        probe = await probeMp4(store, take.closedFile);
      } catch {
        probe = null;
      }
      if (probe && probe.sizeBytes > 0 && probe.durationSec !== null && probe.durationSec > 0) {
        nextManifest = updateTake(nextManifest, take.id, {
          status: 'closed',
          sizeBytes: probe.sizeBytes,
          durationSec: probe.durationSec,
          ...(probe.fingerprint ? { fingerprint: probe.fingerprint } : {}),
        });
        changed = true;
        healedTakeIds.push(take.id);
        if (present.has(take.intermediateFile)) {
          intermediatesToDelete.push(take.intermediateFile);
        }
      } else if (present.has(take.intermediateFile)) {
        await deleteFileWithRetry(store, take.closedFile);
        present.delete(take.closedFile);
      }
    } else if (
      (take.status === 'closed' || take.status === 'recovered') &&
      present.has(take.closedFile) &&
      present.has(take.intermediateFile)
    ) {
      intermediatesToDelete.push(take.intermediateFile);
    }
  }

  if (changed) {
    nextManifest = await saveProject(store, nextManifest, now);
  }

  const cleanedIntermediates: string[] = [];
  for (const intermediateFile of intermediatesToDelete) {
    const deleted = await deleteFileWithRetry(store, intermediateFile);
    if (deleted) cleanedIntermediates.push(intermediateFile);
  }

  return {
    manifest: nextManifest,
    healedTakeIds,
    cleanedIntermediates,
  };
}

export interface RecoveryOutcome {
  manifest: ProjectManifest | null;
  recovered: ManifestTake[];
  problems: string[];
}

async function runRecoverOrphansInStore(
  store: ProjectStore,
  convertEntry: (entry: ClosePlanEntry) => Promise<CloseConversionResult | null>,
  now: number,
): Promise<RecoveryOutcome> {
  const problems: string[] = [];
  const fileNames = await store.listFiles();
  const loaded = await loadProject(store);
  let manifest: ProjectManifest | null = loaded?.manifest ?? null;
  if (!loaded && (fileNames.includes(MANIFEST_FILENAME) || fileNames.includes(BACKUP_FILENAME))) {
    problems.push(`${MANIFEST_FILENAME} could not be parsed; recovery continued without it.`);
  }

  const intermediatesToDelete: string[] = [];
  let manifestDirty = false;
  if (manifest) {
    const present = new Set(fileNames);
    for (const take of manifest.takes) {
      if (take.status !== 'intermediate' || !present.has(take.closedFile)) continue;
      const closedSize = await getClosedFileSize(store, take.closedFile);
      if (closedSize > 0) {
        manifest = updateTake(manifest, take.id, {
          status: 'closed',
          sizeBytes: closedSize,
        });
        manifestDirty = true;
        if (present.has(take.intermediateFile)) {
          intermediatesToDelete.push(take.intermediateFile);
        }
      }
    }
  }

  const plan = planRecovery(fileNames, manifest);
  const recovered: ManifestTake[] = [];
  for (const entry of plan) {
    let result: CloseConversionResult | null;
    try {
      result = await convertEntry(entry);
    } catch (err) {
      problems.push(
        `recovering ${entry.intermediateFile} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }
    if (!result) continue;
    if (!result.verified) {
      problems.push(
        `recovering ${entry.intermediateFile} did not verify: ${result.problems.join('; ')}`,
      );
      continue;
    }
    const sizeBytes = await persistClosedMp4(store, entry.closedFile, result);
    const record = recoveredTakeRecord(entry, sizeBytes, result.durationSec, now);
    recovered.push(record);
    intermediatesToDelete.push(entry.intermediateFile);
    if (manifest) {
      manifest = entry.inManifest
        ? updateTake(manifest, entry.takeId, {
            status: 'recovered',
            sizeBytes: record.sizeBytes,
            durationSec: record.durationSec,
          })
        : addTake(manifest, record);
      manifestDirty = true;
    }
  }

  if (manifest && (manifestDirty || recovered.length > 0)) {
    manifest = await saveProject(store, manifest, now);
  }

  for (const intermediateFile of intermediatesToDelete) {
    await deleteFileWithRetry(store, intermediateFile);
  }

  return { manifest, recovered, problems };
}

/**
 * The launch scan: finds orphan intermediates in the project folder,
 * closes each automatically, registers ones the manifest never knew
 * (crash before autosave) as recovered takes, and saves the manifest.
 */
export function recoverOrphansInStore(
  store: ProjectStore,
  closeFn: CloseFn,
  now: number = Date.now(),
): Promise<RecoveryOutcome> {
  return runRecoverOrphansInStore(
    store,
    async (entry) => {
      const bytes = await store.readFile(entry.intermediateFile);
      if (!bytes) return null;
      return closeFn(bytes, 0, entry.takeId);
    },
    now,
  );
}

/** Lazy File/Blob variant of {@link recoverOrphansInStore} avoiding full RAM buffering. */
export function recoverOrphansBlobInStore(
  store: ProjectStore,
  closeFn: CloseBlobFn,
  now: number = Date.now(),
): Promise<RecoveryOutcome> {
  return runRecoverOrphansInStore(
    store,
    async (entry) => {
      const blob = await readIntermediateBlob(store, entry.intermediateFile);
      if (!blob) return null;
      return closeFn(blob, 0, entry.takeId);
    },
    now,
  );
}

/**
 * Registers a freshly stopped take as an intermediate in the manifest.
 */
export function registerIntermediateTake(
  manifest: ProjectManifest,
  takeId: string,
  durationSec: number,
  sizeBytes: number,
  createdAt: number,
  fileNames?: { intermediateFile: string; closedFile: string },
): ProjectManifest {
  const take: ManifestTake = {
    id: takeId,
    intermediateFile: fileNames?.intermediateFile ?? intermediateFileFor(takeId),
    closedFile: fileNames?.closedFile ?? closedFileFor(takeId),
    durationSec,
    sizeBytes,
    status: 'intermediate',
    createdAt,
  };
  return addTake(manifest, take);
}

export type { ClosePlanEntry };
