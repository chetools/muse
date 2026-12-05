import { describe, expect, it } from 'vitest';
import { buildBundle, openBundle, type BundleFileInput } from './bundle';
import { crc32, createUncompressedZip, readUncompressedZip } from './zip';

const enc = (s: string) => new TextEncoder().encode(s);

function sampleFiles(): BundleFileInput[] {
  return [
    { name: 'project.json', bytes: enc('{"version":1}') },
    { name: 'take-a.mp4', bytes: enc('fake mp4 bytes for take a') },
    { name: 'take-a.keyframes.json', bytes: enc('{"samples":[]}') },
  ];
}

describe('transfer bundle', () => {
  it('round-trips: every file restored byte-identically with no problems', () => {
    const files = sampleFiles();
    const { files: restored, problems } = openBundle(buildBundle(files, 42));
    expect(problems).toEqual([]);
    for (const f of files) {
      expect(restored.get(f.name)).toEqual(f.bytes);
    }
  });

  it('records per-file size and CRC-32 checksum in the bundle manifest', () => {
    const files = sampleFiles();
    const zip = buildBundle(files, 42);
    const entries = readUncompressedZip(zip);
    const manifestEntry = entries.find((e) => e.name === 'bundle-manifest.json');
    expect(manifestEntry).toBeDefined();
    const manifest = JSON.parse(
      new TextDecoder().decode(manifestEntry?.bytes),
    ) as {
      files: Array<{ name: string; sizeBytes: number; crc32: number }>;
    };
    const entry = manifest.files.find((f) => f.name === 'take-a.mp4');
    expect(entry?.sizeBytes).toBe(files[1].bytes.byteLength);
    expect(entry?.crc32).toBe(crc32(files[1].bytes));
  });

  it('reports a corrupted file by name and still restores the intact files', () => {
    const zip = buildBundle(sampleFiles(), 42);
    const corrupted = zip.slice();
    // Flip a byte inside the take-a.mp4 payload.
    const payloadAt = new TextDecoder().decode(corrupted).indexOf('fake mp4 bytes');
    expect(payloadAt).toBeGreaterThan(0);
    corrupted[payloadAt + 2] ^= 0xff;
    const { files, problems } = openBundle(corrupted);
    expect(problems).toHaveLength(1);
    expect(problems[0].name).toBe('take-a.mp4');
    expect(problems[0].reason).toContain('checksum mismatch');
    expect(files.has('take-a.mp4')).toBe(false);
    expect(files.has('project.json')).toBe(true);
  });

  it('reports a file missing from the bundle by name', () => {
    // Re-zip a full bundle's manifest with one listed file omitted, as a
    // truncated copy would present on the other laptop.
    const entries = readUncompressedZip(buildBundle(sampleFiles(), 42));
    const manifestEntry = entries.find((e) => e.name === 'bundle-manifest.json');
    expect(manifestEntry).toBeDefined();
    const rezipped = createUncompressedZip([
      ...sampleFiles()
        .filter((f) => f.name !== 'take-a.keyframes.json')
        .map((f) => ({ name: f.name, content: f.bytes })),
      { name: 'bundle-manifest.json', content: manifestEntry?.bytes as Uint8Array },
    ]);
    const { files, problems } = openBundle(rezipped);
    expect(problems).toHaveLength(1);
    expect(problems[0].name).toBe('take-a.keyframes.json');
    expect(problems[0].reason).toContain('missing');
    expect(files.size).toBe(2);
  });
});
