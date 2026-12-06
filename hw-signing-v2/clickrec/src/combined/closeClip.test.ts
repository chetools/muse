import { describe, expect, it } from 'vitest';
import {
  MemoryProjectStore,
  allocateTakeNumber,
  createProjectManifest,
  parseManifest,
  saveProject,
  serializeManifest,
  type ProjectFormat,
} from './project';
import { closeTakeInStore, registerIntermediateTake, type CloseFn } from './closeTake';
import { closeClipInStore } from './closeClip';
import {
  closedNameForBase,
  companionNameForBase,
  intermediateNameForBase,
  keptWebmNameForBase,
  recordingBaseName,
} from './takeNaming';
import { formatClickCutFilename } from '../export/clickcutExport';

const format: ProjectFormat = { resolution: '1080p30', width: 1920, height: 1080, fps: 30, layout: 'pip-br' };
const enc = (s: string) => new TextEncoder().encode(s);

const okClose: CloseFn = async (bytes, expected) => ({
  mp4Bytes: enc(`mp4(${bytes.byteLength})`),
  durationSec: expected || 30,
  verified: true,
  problems: [],
});

const unverifiedClose: CloseFn = async () => ({
  mp4Bytes: new Uint8Array(0),
  durationSec: 0,
  verified: false,
  problems: ['the closed file’s duration could not be read back'],
});

const throwingClose: CloseFn = async () => {
  throw new Error('encoder unavailable');
};

describe('closing a clip-per-click clip', () => {
  it('closes the intermediate to the MP4 under the same base name and removes the intermediate', async () => {
    const store = new MemoryProjectStore();
    const base = recordingBaseName('recordings', 2);
    await store.writeFile(intermediateNameForBase(base), enc('clip webm bytes'));

    const outcome = await closeClipInStore(store, base, 12, okClose);
    expect(outcome.closed).toBe(true);
    expect(outcome.fileName).toBe('Recordings-2.mp4');
    expect(outcome.fileName).toBe(closedNameForBase(base));
    expect(outcome.sizeBytes).toBe(enc('mp4(15)').byteLength);
    const names = await store.listFiles();
    expect(names).toContain('Recordings-2.mp4');
    expect(names).not.toContain('Recordings-2.partial.webm');
    expect(names).not.toContain('Recordings-2.webm');
  });

  it('names the ClickCut companion from the clip’s own base name, matching its video file', async () => {
    const base = recordingBaseName('CHE 234 - Homework 2', 3);
    expect(companionNameForBase(base)).toBe('CHE234Homework2-3.clickcut.json');
    // The companion derived from the closed video file name is the same name.
    expect(formatClickCutFilename(closedNameForBase(base))).toBe(companionNameForBase(base));
    expect(formatClickCutFilename(keptWebmNameForBase(base))).toBe(companionNameForBase(base));
  });

  it('keeps the WebM under the plain .webm name when the conversion does not verify', async () => {
    const store = new MemoryProjectStore();
    const base = recordingBaseName('recordings', 2);
    await store.writeFile(intermediateNameForBase(base), enc('clip webm bytes'));

    const outcome = await closeClipInStore(store, base, 12, unverifiedClose);
    expect(outcome.closed).toBe(false);
    expect(outcome.fileName).toBe('Recordings-2.webm');
    expect(outcome.fileName).toBe(keptWebmNameForBase(base));
    expect(outcome.sizeBytes).toBe(enc('clip webm bytes').byteLength);
    expect(outcome.problems.length).toBeGreaterThan(0);
    const names = await store.listFiles();
    expect(names).toContain('Recordings-2.webm');
    expect(names).not.toContain('Recordings-2.mp4');
    // No .partial.webm remains for a later recovery scan to adopt as a take.
    expect(names).not.toContain('Recordings-2.partial.webm');
    const kept = await store.readFile('Recordings-2.webm');
    expect(kept && new TextDecoder().decode(kept)).toBe('clip webm bytes');
  });

  it('keeps the WebM when the conversion itself throws', async () => {
    const store = new MemoryProjectStore();
    const base = recordingBaseName('recordings', 5);
    await store.writeFile(intermediateNameForBase(base), enc('webm!'));

    const outcome = await closeClipInStore(store, base, 4, throwingClose);
    expect(outcome.closed).toBe(false);
    expect(outcome.fileName).toBe('Recordings-5.webm');
    expect(outcome.problems.join(' ')).toContain('encoder unavailable');
    expect(await store.listFiles()).toEqual(['Recordings-5.webm']);
  });

  it('reports a missing intermediate without inventing a file', async () => {
    const store = new MemoryProjectStore();
    const base = recordingBaseName('recordings', 7);
    const outcome = await closeClipInStore(store, base, 4, okClose);
    expect(outcome.closed).toBe(false);
    expect(outcome.fileName).toBe('Recordings-7.partial.webm');
    expect(outcome.sizeBytes).toBe(0);
    expect(await store.listFiles()).toEqual([]);
  });
});

describe('one counter for takes and clips', () => {
  it('allocates unique increasing numbers across an interleaved take/clip/take sequence, and no clip enters the manifest takes', async () => {
    const store = new MemoryProjectStore();
    const folder = 'recordings';
    let manifest = createProjectManifest('Best Take Project', format, 'p1', 0);

    // First recording: a take, number 1.
    const first = allocateTakeNumber(manifest);
    expect(first.number).toBe(1);
    manifest = first.manifest;
    const takeBase1 = recordingBaseName(folder, first.number);
    manifest = registerIntermediateTake(manifest, 'take-a', 30, 100, 10, {
      intermediateFile: intermediateNameForBase(takeBase1),
      closedFile: closedNameForBase(takeBase1),
    });
    manifest = await saveProject(store, manifest);
    await store.writeFile(intermediateNameForBase(takeBase1), enc('take one webm'));
    const closedTake1 = await closeTakeInStore(store, manifest, 'take-a', okClose);
    expect(closedTake1.outcome.closed).toBe(true);
    manifest = closedTake1.manifest;

    // Second recording: a clip, number 2. Allocation advances only
    // the counter — the clip is never registered as a take.
    const second = allocateTakeNumber(manifest);
    expect(second.number).toBe(2);
    manifest = await saveProject(store, second.manifest);
    expect(manifest.takes.map((t) => t.id)).toEqual(['take-a']);
    const clipBase = recordingBaseName(folder, second.number);
    await store.writeFile(intermediateNameForBase(clipBase), enc('clip webm'));
    const clipOutcome = await closeClipInStore(store, clipBase, 9, okClose);
    expect(clipOutcome.closed).toBe(true);
    expect(clipOutcome.fileName).toBe('Recordings-2.mp4');
    expect(companionNameForBase(clipBase)).toBe('Recordings-2.clickcut.json');

    // Third recording: a take, number 3 — the clip's number is not reused.
    const third = allocateTakeNumber(manifest);
    expect(third.number).toBe(3);
    manifest = third.manifest;
    const takeBase3 = recordingBaseName(folder, third.number);
    manifest = registerIntermediateTake(manifest, 'take-b', 20, 90, 20, {
      intermediateFile: intermediateNameForBase(takeBase3),
      closedFile: closedNameForBase(takeBase3),
    });
    manifest = await saveProject(store, manifest);
    await store.writeFile(intermediateNameForBase(takeBase3), enc('take three webm'));
    const closedTake3 = await closeTakeInStore(store, manifest, 'take-b', okClose);
    expect(closedTake3.outcome.closed).toBe(true);
    manifest = closedTake3.manifest;

    // The manifest holds exactly the two takes; the clip is nowhere in it.
    expect(manifest.takes.map((t) => t.closedFile)).toEqual([
      'Recordings-1.mp4',
      'Recordings-3.mp4',
    ]);
    expect(manifest.takes.some((t) => t.closedFile === 'Recordings-2.mp4')).toBe(false);

    // The counter persists across a serialize/parse round trip.
    const reparsed = parseManifest(serializeManifest(manifest));
    expect(reparsed.nextTakeNumber).toBe(4);
    expect(allocateTakeNumber(reparsed).number).toBe(4);

    // All three video files are in the folder under their unified names.
    const names = await store.listFiles();
    expect(names).toContain('Recordings-1.mp4');
    expect(names).toContain('Recordings-2.mp4');
    expect(names).toContain('Recordings-3.mp4');
  });
});
