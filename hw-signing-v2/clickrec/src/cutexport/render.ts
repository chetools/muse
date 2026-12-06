/**
 * Rendering the finished video from a plan of parts, in the browser,
 * with mediabunny. Browser-only, like combined/transcode.ts: this
 * module is exercised by the production build and by manual
 * verification, not by unit tests (WebCodecs is unavailable under
 * vitest's node environment). The pure plan-to-jobs mapping it
 * consumes lives in panelModel.ts (`buildRenderJobs`) and is tested
 * there and in render.test.ts.
 *
 * How the parts are joined — what the installed mediabunny types
 * (node_modules/mediabunny/dist/mediabunny.d.ts, v1.66) support:
 *
 * - `ConversionOptions.composable?: boolean` exists, and a composable
 *   conversion "only adds tracks to the output and drives their media
 *   data". There is no timestamp-offset option on a conversion (the
 *   only `timestampOffset` in the types belongs to the MPEG-TS output
 *   format), and a conversion's output timestamps match its input
 *   timestamps offset only by its trim region. Two composable
 *   conversions aimed at one Output therefore create two parallel
 *   track pairs that both start at 0 — they cannot append one part
 *   after another on a single timeline.
 * - So rendering is two passes. Pass 1 renders each part on its own
 *   with a normal (non-composable) Conversion, trimmed to the part,
 *   re-encoded to the one export preset (up to 1080p, constant
 *   30 fps, avc video + aac audio at a fixed sample rate and channel
 *   count, matching combined/lifecycle's EXPORT_PRESET). Pass 2 joins
 *   those part files at the packet level: one Output with an
 *   EncodedVideoPacketSource / EncodedAudioPacketSource, into which
 *   each part's packets are copied in order with their timestamps
 *   shifted by the running total of the earlier parts' durations.
 *   Pass 1's fixed preset is what makes this safe: every part carries
 *   the same codecs and dimensions, so one decoder configuration
 *   describes the joined track.
 *
 * Known limit: a part with no audio track contributes no silence, so
 * if some parts have audio and others do not, the audio of later
 * parts plays earlier than its picture. Takes recorded by this app
 * always carry audio, so the limit is not expected to be reached.
 */

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  Output,
} from 'mediabunny';
import { EXPORT_PRESET } from '../combined/lifecycle';
import type { RenderJob } from './panelModel';

export type { RenderJob };

/** Audio is normalised alongside the video preset so parts join cleanly. */
const AUDIO_SAMPLE_RATE = 48_000;
const AUDIO_CHANNELS = 2;

/** Renders one part to its own MP4, trimmed and at the export preset. */
async function renderPartToMp4(
  job: { blob: Blob; startSec: number; endSec: number },
): Promise<Blob> {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const input = new Input({ source: new BlobSource(job.blob), formats: ALL_FORMATS });
  const conversion = await Conversion.init({
    input,
    output,
    trim: { start: job.startSec, end: job.endSec },
    // Always re-encode: every part must carry the same codecs,
    // dimensions, frame rate and audio layout for the joining pass.
    copy: false,
    video: {
      width: EXPORT_PRESET.width,
      height: EXPORT_PRESET.height,
      fit: 'contain',
      frameRate: EXPORT_PRESET.fps,
      codec: 'avc',
    },
    audio: {
      codec: 'aac',
      sampleRate: AUDIO_SAMPLE_RATE,
      numberOfChannels: AUDIO_CHANNELS,
    },
  });
  if (!conversion.isValid) {
    throw new Error('One part of the video could not be converted (no usable tracks).');
  }
  await conversion.execute();
  const buffer = target.buffer;
  if (!buffer) throw new Error('One part of the video produced no output.');
  return new Blob([buffer], { type: 'video/mp4' });
}

/**
 * Joins part MP4s end to end into one MP4 by copying their encoded
 * packets onto a single timeline (pass 2; see the header comment).
 */
async function joinPartMp4s(
  parts: readonly Blob[],
  onPartDone?: (partsDone: number, partsTotal: number) => void,
): Promise<Blob> {
  const inputs = parts.map(
    (part) => new Input({ source: new BlobSource(part), formats: ALL_FORMATS }),
  );
  const videoTracks = await Promise.all(inputs.map((i) => i.getPrimaryVideoTrack()));
  const audioTracks = await Promise.all(inputs.map((i) => i.getPrimaryAudioTrack()));

  const videoCodec = await videoTracks.find((t) => t)?.getCodec();
  if (!videoCodec) throw new Error('The parts of the video have no picture track to join.');
  const audioCodec = await audioTracks.find((t) => t)?.getCodec();

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const videoSource = new EncodedVideoPacketSource(videoCodec);
  output.addVideoTrack(videoSource);
  const audioSource = audioCodec ? new EncodedAudioPacketSource(audioCodec) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();

  let offsetSec = 0;
  let videoMetaSent = false;
  let audioMetaSent = false;
  for (let i = 0; i < inputs.length; i += 1) {
    const input = inputs[i];
    const durationSec = await input.computeDuration();

    const videoTrack = videoTracks[i];
    if (videoTrack) {
      const firstTimestamp = await videoTrack.getFirstTimestamp();
      const decoderConfig = await videoTrack.getDecoderConfig();
      for await (const packet of new EncodedPacketSink(videoTrack).packets()) {
        const shifted = new EncodedPacket(
          packet.data,
          packet.type,
          packet.timestamp - firstTimestamp + offsetSec,
          packet.duration,
        );
        await videoSource.add(
          shifted,
          !videoMetaSent && decoderConfig ? { decoderConfig } : undefined,
        );
        videoMetaSent = true;
      }
    }

    const audioTrack = audioTracks[i];
    if (audioTrack && audioSource) {
      const firstTimestamp = await audioTrack.getFirstTimestamp();
      const decoderConfig = await audioTrack.getDecoderConfig();
      for await (const packet of new EncodedPacketSink(audioTrack).packets()) {
        const shifted = new EncodedPacket(
          packet.data,
          packet.type,
          packet.timestamp - firstTimestamp + offsetSec,
          packet.duration,
        );
        await audioSource.add(
          shifted,
          !audioMetaSent && decoderConfig ? { decoderConfig } : undefined,
        );
        audioMetaSent = true;
      }
    }

    offsetSec += durationSec;
    onPartDone?.(i + 1, inputs.length);
  }

  await output.finalize();
  const buffer = target.buffer;
  if (!buffer) throw new Error('The finished video produced no output.');
  return new Blob([buffer], { type: 'video/mp4' });
}

/**
 * Renders the finished video for a list of parts (normally the jobs
 * from panelModel's `buildRenderJobs`). `onProgress`, when given, is
 * called with a fraction between 0 and 1: the per-part renders fill
 * the first four fifths, the joining pass the rest.
 */
export async function renderSegmentPlan(
  segments: Array<{ blob: Blob; startSec: number; endSec: number }>,
  onProgress?: (fraction: number) => void,
): Promise<Blob> {
  if (segments.length === 0) {
    throw new Error('There is nothing to export: the finished video has no parts.');
  }
  const partBlobs: Blob[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    partBlobs.push(await renderPartToMp4(segments[i]));
    onProgress?.(((i + 1) / segments.length) * 0.8);
  }
  if (partBlobs.length === 1) {
    onProgress?.(1);
    return partBlobs[0];
  }
  const joined = await joinPartMp4s(partBlobs, (done, total) => {
    onProgress?.(0.8 + (done / total) * 0.2);
  });
  onProgress?.(1);
  return joined;
}
