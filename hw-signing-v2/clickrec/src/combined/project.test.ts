import { describe, expect, it } from 'vitest';
import {
  MemoryProjectStore,
  addTake,
  checkFormatLock,
  createProjectManifest,
  findMissingTakes,
  parseManifest,
  readTextFile,
  serializeManifest,
  writeFileAtomic,
  type ProjectFormat,
  type ProjectStore,
} from './project';
import { closedFileFor, intermediateFileFor } from './lifecycle';

const format: ProjectFormat = {
  resolution: '1080p30',
  width: 1920,
  height: 1080,
  fps: 30,
  layout: 'pip-br',
};

describe('project manifest', () => {
  it('round-trips across sittings: serialize, store atomically, reload, parse', async () => {
    const store = new MemoryProjectStore();
    const manifest = addTake(
      createProjectManifest('Homework 3', format, 'project-test-1', 1000),
      {
        id: 'take-a',
        intermediateFile: intermediateFileFor('take-a'),
        closedFile: closedFileFor('take-a'),
        sidecarFile: 'take-a.keyframes.json',
        durationSec: 95,
        sizeBytes: 12345,
        status: 'closed',
        createdAt: 2000,
      },
    );
    await writeFileAtomic(store, 'project.json', serializeManifest(manifest));
    // The temporary file is gone after the rename; only the final name remains.
    expect(await store.listFiles()).toEqual(['project.json']);
    const reloaded = parseManifest((await readTextFile(store, 'project.json')) as string);
    expect(reloaded).toEqual(manifest);
    expect(reloaded.takes[0].id).toBe('take-a');
  });

  it('rejects a manifest of the wrong kind or version', () => {
    expect(() => parseManifest('{"version":2,"kind":"besttake-project"}')).toThrow();
    expect(() => parseManifest('{"version":1,"kind":"other"}')).toThrow();
  });

  it('warns when a later sitting’s setup differs from the locked format', () => {
    const manifest = createProjectManifest('Homework 3', format, 'p1', 0);
    expect(checkFormatLock(manifest, format)).toEqual([]);
    const diffs = checkFormatLock(manifest, {
      resolution: '720p30',
      width: 1280,
      height: 720,
      fps: 30,
      layout: 'side-by-side',
    });
    expect(diffs.length).toBe(3);
    expect(diffs.join(' ')).toContain('locked at 1080p30');
    expect(diffs.join(' ')).toContain('layout');
  });

  it('reports takes whose files are missing from the folder, by name', () => {
    const manifest = addTake(
      addTake(createProjectManifest('H', format, 'p1', 0), {
        id: 'take-a',
        intermediateFile: intermediateFileFor('take-a'),
        closedFile: closedFileFor('take-a'),
        durationSec: 10,
        sizeBytes: 1,
        status: 'closed',
        createdAt: 0,
      }),
      {
        id: 'take-b',
        intermediateFile: intermediateFileFor('take-b'),
        closedFile: closedFileFor('take-b'),
        durationSec: 10,
        sizeBytes: 1,
        status: 'intermediate',
        createdAt: 0,
      },
    );
    // take-a present as closed MP4; take-b present only as intermediate: neither missing.
    expect(
      findMissingTakes(manifest, [closedFileFor('take-a'), intermediateFileFor('take-b')]),
    ).toEqual([]);
    // take-b's files deleted outside the app: reported by its closed filename.
    expect(findMissingTakes(manifest, [closedFileFor('take-a')])).toEqual([
      closedFileFor('take-b'),
    ]);
  });

  it('atomic write never leaves a truncated final file when the rename fails', async () => {
    const inner = new MemoryProjectStore();
    await writeFileAtomic(inner, 'project.json', 'original');
    const failingRename: ProjectStore = {
      writeFile: (n, d) => inner.writeFile(n, d),
      readFile: (n) => inner.readFile(n),
      listFiles: () => inner.listFiles(),
      deleteFile: (n) => inner.deleteFile(n),
      renameFile: async () => {
        throw new Error('simulated crash before rename');
      },
    };
    await expect(writeFileAtomic(failingRename, 'project.json', 'new')).rejects.toThrow();
    // The final name still holds the complete old version.
    expect(await readTextFile(inner, 'project.json')).toBe('original');
  });
});
