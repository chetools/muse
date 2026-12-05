/**
 * Still capture from a source video file (browser-only; not unit
 * tested). Each capture seeks a throwaway <video> element to the
 * peak's SOURCE time and draws the frame: at native resolution for
 * the delivered still, and at 320 px wide for the ink map the novelty
 * filter compares.
 */

import { inkMapFromPixels, type InkMap } from './novelty';

export interface CapturedFrame {
  /** Native-resolution JPEG still. */
  stillBlob: Blob;
  /** Ink map of the same frame, for the novelty filter. */
  ink: InkMap;
}

function seekTo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Video seek failed.'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = timeSec;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Still encode failed.'))),
      'image/jpeg',
      0.92,
    );
  });
}

/**
 * Captures one frame at `sourceTimeSec` from `file`. Returns null when
 * the browser cannot decode/seek the file (the caller skips that peak
 * and says so); never throws for a single bad frame.
 */
export async function captureFrameAt(
  file: File,
  sourceTimeSec: number,
): Promise<CapturedFrame | null> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Video load failed.'));
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onReady);
        video.removeEventListener('error', onError);
      };
      video.addEventListener('loadedmetadata', onReady);
      video.addEventListener('error', onError);
    });
    const target = Math.min(Math.max(0, sourceTimeSec), Math.max(0, video.duration - 0.05));
    await seekTo(video, target);

    const w = video.videoWidth;
    const h = video.videoHeight;
    if (w === 0 || h === 0) return null;

    const full = document.createElement('canvas');
    full.width = w;
    full.height = h;
    const fullCtx = full.getContext('2d');
    if (!fullCtx) return null;
    fullCtx.drawImage(video, 0, 0, w, h);
    const stillBlob = await canvasToBlob(full);

    const smallW = 320;
    const smallH = Math.max(1, Math.round((h / w) * smallW));
    const small = document.createElement('canvas');
    small.width = smallW;
    small.height = smallH;
    const smallCtx = small.getContext('2d', { willReadFrequently: true });
    if (!smallCtx) return null;
    smallCtx.drawImage(video, 0, 0, smallW, smallH);
    const image = smallCtx.getImageData(0, 0, smallW, smallH);
    const grey = new Uint8Array(smallW * smallH);
    for (let i = 0; i < grey.length; i++) {
      grey[i] = Math.round(
        0.299 * image.data[i * 4] + 0.587 * image.data[i * 4 + 1] + 0.114 * image.data[i * 4 + 2],
      );
    }
    return { stillBlob, ink: inkMapFromPixels(grey, smallW, smallH) };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Triggers a browser download for a Blob or text payload. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
