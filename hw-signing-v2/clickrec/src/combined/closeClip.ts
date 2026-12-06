/**
 * Closing a clip-per-click clip, unified with the homework takes:
 * a clip is recorded to the same crash-safe WebM intermediate under
 * the same folder-and-counter base name, and on Stop it is closed to
 * MP4 with the same injected conversion (`CloseFn`) the takes use.
 *
 * The difference from a take is only what happens around the
 * conversion: a clip is never registered in the project manifest —
 * closing it touches no take, timeline or recordings list — and a
 * failed conversion does not leave the clip waiting for a later
 * recovery scan. Instead the intermediate is renamed to the plain
 * WebM name (`<base>.webm`) and kept as the clip's file: WebM is
 * playable as it stands, so a recording is never lost to a
 * conversion failure.
 */

import { writeFileAtomic, type ProjectStore } from './project';
import type { CloseFn } from './closeTake';
import {
  closedNameForBase,
  intermediateNameForBase,
  keptWebmNameForBase,
} from './takeNaming';

export interface CloseClipOutcome {
  /** True when the clip was converted to a verified MP4. */
  closed: boolean;
  /** The clip's final video file name in the project folder. */
  fileName: string;
  /** Size of the final video file; 0 when the intermediate is missing. */
  sizeBytes: number;
  /** Why the clip was not closed (empty when it was). */
  problems: string[];
}

/**
 * Closes one clip in the store: converts its intermediate, writes
 * the MP4 atomically, and only then removes the intermediate. On any
 * failure — conversion error, unverified result, or a missing
 * intermediate — the WebM is kept: renamed to `<base>.webm` when it
 * exists, so the clip's file is the recording itself, never a
 * `.partial.webm` left for a take recovery scan to adopt.
 */
export async function closeClipInStore(
  store: ProjectStore,
  baseName: string,
  expectedDurationSec: number,
  closeFn: CloseFn,
): Promise<CloseClipOutcome> {
  const intermediateFile = intermediateNameForBase(baseName);
  const keptWebmFile = keptWebmNameForBase(baseName);
  const intermediate = await store.readFile(intermediateFile);
  if (!intermediate) {
    return {
      closed: false,
      fileName: intermediateFile,
      sizeBytes: 0,
      problems: [`${intermediateFile} is missing`],
    };
  }
  const keepAsWebm = async (problems: string[]): Promise<CloseClipOutcome> => {
    try {
      await store.renameFile(intermediateFile, keptWebmFile);
      return {
        closed: false,
        fileName: keptWebmFile,
        sizeBytes: intermediate.byteLength,
        problems,
      };
    } catch {
      return {
        closed: false,
        fileName: intermediateFile,
        sizeBytes: intermediate.byteLength,
        problems: [...problems, `renaming ${intermediateFile} to ${keptWebmFile} also failed`],
      };
    }
  };
  let result: Awaited<ReturnType<CloseFn>>;
  try {
    result = await closeFn(intermediate, expectedDurationSec);
  } catch (err) {
    return keepAsWebm([
      `converting ${intermediateFile} failed: ${err instanceof Error ? err.message : String(err)}`,
    ]);
  }
  if (!result.verified) {
    return keepAsWebm(result.problems);
  }
  const closedFile = closedNameForBase(baseName);
  await writeFileAtomic(store, closedFile, result.mp4Bytes);
  await store.deleteFile(intermediateFile);
  return {
    closed: true,
    fileName: closedFile,
    sizeBytes: result.mp4Bytes.byteLength,
    problems: [],
  };
}
