/**
 * Closing a take: converting its WebM intermediate to the MP4 for
 * YouTube at the export preset (up to 1080p, constant 30 fps), in the
 * browser, with mediabunny — the same library the standalone ClickCut
 * fork's export worker is built on. Conversion re-encodes only where
 * the source does not already meet the preset (a 60 fps or oversized
 * source is down-converted; the frame-rate option resamples to a
 * constant 30 fps).
 *
 * Browser-only: this module is exercised by the production build and
 * by manual verification, not by unit tests (WebCodecs is unavailable
 * under vitest's node environment). The decision logic around it —
 * which files need closing, and whether a close verifies — lives in
 * `lifecycle.ts` and is unit-tested there.
 */

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
} from 'mediabunny';
import { EXPORT_PRESET, verifyClosedFile } from './lifecycle';
import { decodeTakeIdTag, encodeTakeIdTag } from './identity';

/** Reads the take identity embedded in a closed MP4's metadata tags. */
export async function readEmbeddedTakeId(blob: Blob): Promise<string | null> {
  try {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const tags = await input.getMetadataTags();
    return decodeTakeIdTag(tags);
  } catch {
    return null;
  }
}

export interface CloseResult {
  mp4: Blob;
  durationSec: number;
  verified: boolean;
  problems: string[];
}

/** Reads a media blob's duration via mediabunny metadata. */
export async function probeDurationSec(blob: Blob): Promise<number | null> {
  try {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const duration = await input.computeDuration();
    return Number.isFinite(duration) ? duration : null;
  } catch {
    return null;
  }
}

/**
 * Converts a WebM intermediate to a verified MP4. Throws when the
 * conversion itself fails; a conversion that completes but fails
 * verification returns `verified: false` with the problems named, and
 * the caller keeps the intermediate (the take is not marked closed).
 */
export async function closeIntermediateToMp4(
  intermediate: Blob,
  expectedDurationSec: number,
  takeId?: string,
): Promise<CloseResult> {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const input = new Input({ source: new BlobSource(intermediate), formats: ALL_FORMATS });
  const conversion = await Conversion.init({
    input,
    output,
    // The take's identity is written into the MP4's own metadata, so a
    // file renamed outside the app is still recognised as this take.
    ...(takeId ? { tags: { comment: encodeTakeIdTag(takeId) } } : {}),
    video: {
      width: EXPORT_PRESET.width,
      height: EXPORT_PRESET.height,
      fit: 'contain',
      frameRate: EXPORT_PRESET.fps,
      codec: 'avc',
    },
    audio: { codec: 'aac' },
  });
  if (!conversion.isValid) {
    throw new Error('The recording could not be converted to MP4 (no usable tracks).');
  }
  await conversion.execute();
  const buffer = target.buffer;
  if (!buffer) throw new Error('The MP4 conversion produced no output.');
  const mp4 = new Blob([buffer], { type: 'video/mp4' });
  const durationSec = await probeDurationSec(mp4);
  const verification = verifyClosedFile(
    { sizeBytes: mp4.size, durationSec },
    expectedDurationSec,
  );
  return {
    mp4,
    durationSec: durationSec ?? 0,
    verified: verification.ok,
    problems: verification.problems,
  };
}
