/**
 * Minimal stored (uncompressed) ZIP writer + reader for the combined
 * Best Take app's transfer bundles.
 *
 * The writer (`crc32`, `createUncompressedZip`) is copied verbatim from
 * the ClickCut fork's `src/export/scriptGenerator.ts`, where it is
 * covered by that app's tests; it is duplicated here — rather than
 * imported across apps — because each fork app is a self-contained
 * package (see KEYFRAMES-CONTRACT.md, provenance). The reader is new:
 * it parses only STORE entries, which is all the writer produces.
 */

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  content: string | Uint8Array;
  unixPermissions?: number;
}

/**
 * Generates a clean standard ZIP archive (method 0 = STORE) with valid CRC-32
 * checksums and Unix mode bits so `export_mac_linux.sh` arrives executable.
 */
export function createUncompressedZip(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const sum = crc32(dataBytes);
    const size = dataBytes.byteLength;

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0x5421, true); // mod date
    lv.setUint32(14, sum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, dataBytes);

    // Central Directory File Header (46 bytes + name)
    const cdfh = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(cdfh.buffer);
    const mode = entry.unixPermissions ?? 0o100644;
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, (3 << 8) | 20, true); // Unix creator + v2.0
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); // UTF-8
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, (mode << 16) >>> 0, true);
    cv.setUint32(42, offset, true);
    cdfh.set(nameBytes, 46);

    centralParts.push(cdfh);
    offset += lfh.byteLength + dataBytes.byteLength;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.byteLength;

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalBytes = offset + centralSize + eocd.byteLength;
  const archive = new Uint8Array(totalBytes);
  let pos = 0;
  for (const p of localParts) {
    archive.set(p, pos);
    pos += p.byteLength;
  }
  for (const p of centralParts) {
    archive.set(p, pos);
    pos += p.byteLength;
  }
  archive.set(eocd, pos);
  return archive;
}

export interface ZipEntryRead {
  name: string;
  bytes: Uint8Array;
  crc32: number;
}

/**
 * Reads a STORE-only ZIP produced by `createUncompressedZip` by walking
 * the local file headers. Throws on a malformed archive or an entry
 * using a compression method this reader does not support.
 */
export function readUncompressedZip(archive: Uint8Array): ZipEntryRead[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const decoder = new TextDecoder();
  const entries: ZipEntryRead[] = [];
  let pos = 0;
  while (pos + 30 <= archive.length) {
    const signature = view.getUint32(pos, true);
    if (signature !== 0x04034b50) break; // central directory or EOCD
    const method = view.getUint16(pos + 8, true);
    if (method !== 0) {
      throw new Error(`Unsupported ZIP compression method ${method}.`);
    }
    const sum = view.getUint32(pos + 14, true);
    const size = view.getUint32(pos + 22, true);
    const nameLength = view.getUint16(pos + 26, true);
    const extraLength = view.getUint16(pos + 28, true);
    const name = decoder.decode(archive.subarray(pos + 30, pos + 30 + nameLength));
    const dataStart = pos + 30 + nameLength + extraLength;
    const bytes = archive.slice(dataStart, dataStart + size);
    if (bytes.length !== size) {
      throw new Error(`ZIP entry "${name}" is truncated.`);
    }
    entries.push({ name, bytes, crc32: sum });
    pos = dataStart + size;
  }
  if (entries.length === 0) {
    throw new Error('Not a ZIP archive produced by this app (no entries found).');
  }
  return entries;
}
