/**
 * Transfer bundles for the combined Best Take app: one ZIP carrying a
 * whole project — closed takes, keyframe sidecars and stills, the
 * project file and the manifest — so a student can move a multi-sitting
 * submission to a different laptop.
 *
 * The ZIP contains a `bundle-manifest.json` listing every other file
 * with its size and CRC-32 checksum. Opening a bundle verifies every
 * listed file against that manifest and reports any missing or
 * mismatched file by name, rather than restoring a silently incomplete
 * project.
 */

import { crc32, createUncompressedZip, readUncompressedZip } from './zip';

export const BUNDLE_MANIFEST_FILENAME = 'bundle-manifest.json';

export interface BundleFileInput {
  name: string;
  bytes: Uint8Array;
}

export interface BundleManifestEntry {
  name: string;
  sizeBytes: number;
  crc32: number;
}

export interface BundleManifest {
  version: 1;
  kind: 'besttake-bundle';
  createdAt: number;
  files: BundleManifestEntry[];
}

export function buildBundleManifest(
  files: readonly BundleFileInput[],
  createdAt: number = Date.now(),
): BundleManifest {
  return {
    version: 1,
    kind: 'besttake-bundle',
    createdAt,
    files: files
      .filter((f) => f.name !== BUNDLE_MANIFEST_FILENAME)
      .map((f) => ({ name: f.name, sizeBytes: f.bytes.byteLength, crc32: crc32(f.bytes) })),
  };
}

/** Builds the bundle ZIP bytes from a project's files. */
export function buildBundle(files: readonly BundleFileInput[], createdAt: number = Date.now()): Uint8Array {
  const manifest = buildBundleManifest(files, createdAt);
  return createUncompressedZip([
    ...files
      .filter((f) => f.name !== BUNDLE_MANIFEST_FILENAME)
      .map((f) => ({ name: f.name, content: f.bytes })),
    { name: BUNDLE_MANIFEST_FILENAME, content: JSON.stringify(manifest, null, 2) },
  ]);
}

export interface BundleProblem {
  name: string;
  reason: string;
}

export interface OpenBundleResult {
  files: Map<string, Uint8Array>;
  problems: BundleProblem[];
}

function hex(n: number): string {
  return `0x${n.toString(16).padStart(8, '0')}`;
}

/**
 * Opens a bundle ZIP and verifies it against its own manifest. Files
 * that verify are returned even when others fail; every failure is
 * reported by name in `problems`.
 */
export function openBundle(archive: Uint8Array): OpenBundleResult {
  const entries = readUncompressedZip(archive);
  const byName = new Map(entries.map((e) => [e.name, e.bytes]));
  const problems: BundleProblem[] = [];

  const manifestBytes = byName.get(BUNDLE_MANIFEST_FILENAME);
  if (!manifestBytes) {
    return {
      files: byName,
      problems: [{ name: BUNDLE_MANIFEST_FILENAME, reason: 'bundle manifest is missing' }],
    };
  }
  let manifest: BundleManifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as BundleManifest;
    if (manifest.kind !== 'besttake-bundle' || !Array.isArray(manifest.files)) {
      throw new Error('wrong kind');
    }
  } catch {
    return {
      files: new Map(),
      problems: [{ name: BUNDLE_MANIFEST_FILENAME, reason: 'bundle manifest is unreadable' }],
    };
  }

  const files = new Map<string, Uint8Array>();
  for (const listed of manifest.files) {
    const bytes = byName.get(listed.name);
    if (!bytes) {
      problems.push({ name: listed.name, reason: 'listed in the bundle manifest but missing from the bundle' });
      continue;
    }
    if (bytes.byteLength !== listed.sizeBytes) {
      problems.push({
        name: listed.name,
        reason: `size mismatch (manifest ${listed.sizeBytes} bytes, bundle ${bytes.byteLength} bytes) — the copy is incomplete`,
      });
      continue;
    }
    const actual = crc32(bytes);
    if (actual !== listed.crc32) {
      problems.push({
        name: listed.name,
        reason: `checksum mismatch (manifest ${hex(listed.crc32)}, bundle ${hex(actual)}) — the copy is corrupted`,
      });
      continue;
    }
    files.set(listed.name, bytes);
  }
  return { files, problems };
}
