/**
 * The combined Best Take app's project model: a versioned manifest
 * stored in the project's subfolder of the granted recordings folder.
 *
 * Design rules (see clickrec/FORK.md, "Combined app"):
 * - Takes are identified by stable unique ids, never by filename alone;
 *   filenames are derived from the id.
 * - The recording format is locked at the first take; a later sitting
 *   whose setup differs produces a warning, not a silent mix.
 * - Takes are found through the manifest; a file the manifest lists
 *   but the folder no longer holds is reported missing by name.
 * - Every manifest/project/sidecar write goes through
 *   `writeFileAtomic` (write to `<name>.tmp`, then rename), so a crash
 *   mid-save leaves the old version or the new one, never a truncated
 *   file.
 */

export interface ProjectFormat {
  resolution: '1080p30' | '720p30';
  width: number;
  height: number;
  /** Locked export/record frame rate. */
  fps: 30;
  /** Compositor layout identifier (e.g. 'pip-br', 'side-by-side'). */
  layout: string;
}

export type TakeStatus = 'intermediate' | 'closed' | 'recovered';

export interface ManifestTake {
  id: string;
  /** Crash-safe WebM intermediate, present until the take is closed. */
  intermediateFile: string;
  /** Closed MP4 for YouTube, present once the take is closed. */
  closedFile: string;
  /** Board-keyframes sidecar filename, when keyframes were recorded. */
  sidecarFile?: string;
  durationSec: number;
  sizeBytes: number;
  status: TakeStatus;
  createdAt: number;
}

export interface ProjectManifest {
  version: 1;
  kind: 'besttake-project';
  projectId: string;
  name: string;
  createdAt: number;
  format: ProjectFormat;
  takes: ManifestTake[];
}

export const MANIFEST_FILENAME = 'project.json';

let fallbackCounter = 0;

/** Stable unique take/project id (time + counter + random suffix). */
export function newStableId(prefix: string, now = Date.now()): string {
  fallbackCounter += 1;
  const random =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(4)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.floor(Math.random() * 0xffffffff)
          .toString(16)
          .padStart(8, '0');
  return `${prefix}-${now.toString(36)}-${fallbackCounter.toString(36)}-${random}`;
}

export function createProjectManifest(
  name: string,
  format: ProjectFormat,
  projectId: string = newStableId('project'),
  createdAt: number = Date.now(),
): ProjectManifest {
  return {
    version: 1,
    kind: 'besttake-project',
    projectId,
    name,
    createdAt,
    format: { ...format },
    takes: [],
  };
}

export function serializeManifest(manifest: ProjectManifest): string {
  return JSON.stringify(manifest, null, 2);
}

export function parseManifest(text: string): ProjectManifest {
  const parsed = JSON.parse(text) as Partial<ProjectManifest>;
  if (
    !parsed ||
    parsed.version !== 1 ||
    parsed.kind !== 'besttake-project' ||
    typeof parsed.projectId !== 'string' ||
    !parsed.format ||
    !Array.isArray(parsed.takes)
  ) {
    throw new Error('Not a Best Take project manifest (version 1).');
  }
  return parsed as ProjectManifest;
}

/**
 * Compares a later sitting's setup against the format locked at the
 * first take. Returns one human-readable difference per mismatched
 * field; an empty list means the setup matches the lock.
 */
export function checkFormatLock(
  manifest: ProjectManifest,
  current: ProjectFormat,
): string[] {
  const locked = manifest.format;
  const diffs: string[] = [];
  if (current.resolution !== locked.resolution) {
    diffs.push(
      `resolution is ${current.resolution} but this project was locked at ${locked.resolution}`,
    );
  }
  if (current.width !== locked.width || current.height !== locked.height) {
    diffs.push(
      `frame size is ${current.width}x${current.height} but this project was locked at ${locked.width}x${locked.height}`,
    );
  }
  if (current.fps !== locked.fps) {
    diffs.push(`frame rate is ${current.fps} fps but this project was locked at ${locked.fps} fps`);
  }
  if (current.layout !== locked.layout) {
    diffs.push(
      `layout is "${current.layout}" but this project was locked at "${locked.layout}"`,
    );
  }
  return diffs;
}

export function addTake(
  manifest: ProjectManifest,
  take: ManifestTake,
): ProjectManifest {
  return { ...manifest, takes: [...manifest.takes, take] };
}

export function updateTake(
  manifest: ProjectManifest,
  takeId: string,
  patch: Partial<ManifestTake>,
): ProjectManifest {
  return {
    ...manifest,
    takes: manifest.takes.map((t) => (t.id === takeId ? { ...t, ...patch } : t)),
  };
}

/**
 * Names of takes the manifest lists whose closed/intermediate file is
 * absent from `presentFiles`. A take counts as present when either its
 * closed file or its intermediate is on disk.
 */
export function findMissingTakes(
  manifest: ProjectManifest,
  presentFiles: readonly string[],
): string[] {
  const present = new Set(presentFiles);
  const missing: string[] = [];
  for (const take of manifest.takes) {
    if (!present.has(take.closedFile) && !present.has(take.intermediateFile)) {
      missing.push(take.closedFile);
    }
  }
  return missing;
}

/** Minimal file-store seam so the atomic write can be unit-tested. */
export interface ProjectStore {
  writeFile(name: string, data: Uint8Array): Promise<void>;
  readFile(name: string): Promise<Uint8Array | null>;
  listFiles(): Promise<string[]>;
  deleteFile(name: string): Promise<void>;
  renameFile(from: string, to: string): Promise<void>;
}

/** Write-to-temporary-then-rename: the only way project files are saved. */
export async function writeFileAtomic(
  store: ProjectStore,
  name: string,
  data: Uint8Array | string,
): Promise<void> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const tmp = `${name}.tmp`;
  await store.writeFile(tmp, bytes);
  await store.renameFile(tmp, name);
}

export async function readTextFile(
  store: ProjectStore,
  name: string,
): Promise<string | null> {
  const bytes = await store.readFile(name);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

/** In-memory ProjectStore for tests and bundle verification. */
export class MemoryProjectStore implements ProjectStore {
  readonly files = new Map<string, Uint8Array>();

  async writeFile(name: string, data: Uint8Array): Promise<void> {
    this.files.set(name, data.slice());
  }

  async readFile(name: string): Promise<Uint8Array | null> {
    const found = this.files.get(name);
    return found ? found.slice() : null;
  }

  async listFiles(): Promise<string[]> {
    return [...this.files.keys()];
  }

  async deleteFile(name: string): Promise<void> {
    this.files.delete(name);
  }

  async renameFile(from: string, to: string): Promise<void> {
    const data = this.files.get(from);
    if (!data) throw new Error(`Cannot rename missing file "${from}".`);
    this.files.set(to, data);
    this.files.delete(from);
  }
}
