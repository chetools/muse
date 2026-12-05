import { useEffect, useRef, useState } from 'react';
import { computeKeptIntervals, formatTimecode } from '../core/timeline';
import type { ProjectSettings, Take } from '../types/project';
import { cutsFromKeptIntervals, type KeyframesSidecar } from '../keyframes/series';
import { derivePeaks, buildFinalKeyframesJson, stillFilename } from '../keyframes/pipeline';
import { noveltyFilter } from '../keyframes/novelty';
import { captureFrameAt, downloadBlob } from '../keyframes/stills';

export interface KeyframesPanelProps {
  take: Take;
  sidecar: KeyframesSidecar;
  settings: ProjectSettings;
  onAnnounce: (msg: string) => void;
}

interface StillResult {
  file: string;
  url: string;
  finalTimeSec: number;
  sourceTimeSec: number;
  score: number;
  novelty: number;
  dice: number;
}

/**
 * Best Take fork: board-keyframes filmstrip for the active take.
 * Rendered only when a `.keyframes.json` sidecar matching the take was
 * loaded alongside it; absent a sidecar the feature does not exist.
 * Running it applies the take's current cuts (kept intervals from the
 * segment model, click padding included) to the recorded series,
 * re-derives the peaks on the final timeline, keeps only peaks whose
 * board content is new against the previously kept still, and captures
 * the stills from the source video.
 */
export function KeyframesPanel({ take, sidecar, settings, onAnnounce }: KeyframesPanelProps) {
  const [running, setRunning] = useState(false);
  const [stills, setStills] = useState<StillResult[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [finalJson, setFinalJson] = useState<string | null>(null);
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url);
      urlsRef.current = [];
    };
  }, []);

  const run = async () => {
    if (running) return;
    setRunning(true);
    setNote(null);
    try {
      const kept = computeKeptIntervals(take, settings);
      const cuts = cutsFromKeptIntervals(take.duration, kept);
      const { peaks } = derivePeaks(sidecar, cuts, 1.0);
      if (peaks.length === 0) {
        setStills([]);
        setFinalJson(null);
        setNote('No board peaks in the edited series.');
        onAnnounce('Board keyframes: no peaks found after the cut.');
        return;
      }

      const captured: Array<{
        peak: (typeof peaks)[number];
        stillBlob: Blob;
        ink: Parameters<typeof noveltyFilter>[0][number]['ink'];
      }> = [];
      let skipped = 0;
      for (const peak of peaks) {
        const frame = await captureFrameAt(take.file, peak.sourceT);
        if (!frame) {
          skipped++;
          continue;
        }
        captured.push({ peak, stillBlob: frame.stillBlob, ink: frame.ink });
      }

      const decisions = noveltyFilter(
        captured.map((c) => ({ item: c, ink: c.ink })),
      );
      const keptDecisions = decisions.filter((d) => d.kept);

      for (const url of urlsRef.current) URL.revokeObjectURL(url);
      urlsRef.current = [];
      const results: StillResult[] = keptDecisions.map((d, i) => {
        const url = URL.createObjectURL(d.item.stillBlob);
        urlsRef.current.push(url);
        return {
          file: stillFilename(i, d.item.peak.t),
          url,
          finalTimeSec: d.item.peak.t,
          sourceTimeSec: d.item.peak.sourceT,
          score: d.item.peak.score,
          novelty: d.newInkFraction,
          dice: d.diceDifference,
        };
      });
      setStills(results);
      setFinalJson(
        JSON.stringify(
          buildFinalKeyframesJson(
            sidecar.sourceFile,
            results.map((r) => ({
              file: r.file,
              finalTimeSec: r.finalTimeSec,
              sourceTimeSec: r.sourceTimeSec,
              score: r.score,
              novelty: r.novelty,
              dice: r.dice,
            })),
          ),
          null,
          2,
        ),
      );
      const parts = [
        `${results.length} board still${results.length === 1 ? '' : 's'} from ${peaks.length} peaks`,
      ];
      if (decisions.length > keptDecisions.length) {
        parts.push(`${decisions.length - keptDecisions.length} rejected as repeated content`);
      }
      if (skipped > 0) parts.push(`${skipped} peak frames could not be captured`);
      setNote(parts.join(' · ') + '.');
      onAnnounce(`Board keyframes: ${parts.join(', ')}.`);
    } catch (err) {
      setNote(
        `Keyframes failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <section
      aria-label="Board keyframes"
      className="rounded-xl border border-[#262c36] bg-[#12151a] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-xs font-bold uppercase tracking-wide text-[#9aa7b8]">
          Board Keyframes (Best Take)
        </h2>
        <div className="flex items-center gap-2">
          {finalJson && (
            <button
              type="button"
              onClick={() =>
                downloadBlob(
                  new Blob([finalJson], { type: 'application/json' }),
                  'keyframes.json',
                )
              }
              className="inline-flex min-h-8 items-center rounded-lg border border-[#343d4b] bg-[#181c23] px-3 text-xs font-medium text-[#eef2f6] hover:border-[#14b8a6]/70"
            >
              Download keyframes.json
            </button>
          )}
          <button
            type="button"
            disabled={running || take.scanStatus !== 'ready'}
            onClick={() => void run()}
            className="inline-flex min-h-8 items-center rounded-lg bg-[#14b8a6] px-3 text-xs font-bold text-[#0b0d10] hover:bg-[#2dd4bf] disabled:opacity-40"
          >
            {running ? 'Deriving…' : 'Derive board keyframes'}
          </button>
        </div>
      </div>
      <p className="mb-0 mt-1 text-[11px] text-[#9aa7b8]">
        Series loaded for {sidecar.sourceFile} ({sidecar.samples.length} samples).
        Peaks are re-derived
        after the current cuts; stills show only boards with new content. Click
        a still to download it.
      </p>
      {note && <p className="mb-0 mt-2 text-xs text-[#cbd5e1]">{note}</p>}
      {stills && stills.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {stills.map((s) => (
            <figure key={s.file} className="m-0 shrink-0">
              <a href={s.url} download={s.file} title={`Download ${s.file}`}>
                <img
                  src={s.url}
                  alt={`Board at final time ${formatTimecode(s.finalTimeSec, false)}`}
                  className="h-24 w-auto rounded-md border border-[#343d4b]"
                />
              </a>
              <figcaption className="mt-1 text-center text-[11px] text-[#9aa7b8]">
                {formatTimecode(s.finalTimeSec, false)} · score {s.score.toFixed(1)}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
