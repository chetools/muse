import { useEffect, useRef, useState } from "react";
import {
  FULL_PLANT_VIEWBOX_RECT,
  PFD_VIEWBOX,
  SCOPE_ACTIVE_STREAMS,
  SCOPE_ACTIVE_UNITS,
  STREAM_GEO,
  computeScopeViewBox,
  formatViewBox,
  getScopeBandCount,
  getUnitGeo,
  interpolateViewBox,
  isScopeBandAVisible,
  normalizeStreamId,
  type PfdScopeId,
  type ViewBoxRect,
} from "./pfdLayout";
import "./pfdTokens.css";

export interface PfdUnitView {
  tag: string;
  unitId: string;
  haloSeverity?: "green" | "amber" | "red";
  kpiValue?: string;
  kpiUnit?: string;
}

export interface PfdStreamView {
  id: string;
}

export interface PfdCanvasProps {
  units: PfdUnitView[];
  streams: PfdStreamView[];
  selectedTag?: string;
  onSelectUnit?: (tag: string) => void;
  scope?: PfdScopeId;
  showFullPlant?: boolean;
  activeUnitTags?: string[];
  activeStreamIds?: string[];
  morphDurationMs?: number;
  introFullPlantMs?: number;
}

function rectsEqual(a: ViewBoxRect, b: ViewBoxRect): boolean {
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.w - b.w) < 0.5 &&
    Math.abs(a.h - b.h) < 0.5
  );
}

// Pure presentation: no solver hooks, no internal selection state, no
// hardcoded prose. All labels arrive through props; at most one composite
// SOL halo and one primary KPI pill are rendered per unit.
export function PfdCanvas(props: PfdCanvasProps) {
  const targetRect = computeScopeViewBox(props.scope, props.showFullPlant);
  const morphDurationMs = props.morphDurationMs ?? 680;
  const introFullPlantMs = props.introFullPlantMs ?? 320;

  // Full-Plant-First: always start on the canonical 3-band viewBox before
  // morphing into a focused 1-band or 2-band scope.
  const [viewRect, setViewRect] = useState<ViewBoxRect>(FULL_PLANT_VIEWBOX_RECT);
  const [morphState, setMorphState] = useState<"full" | "morphing" | "focused">(
    rectsEqual(targetRect, FULL_PLANT_VIEWBOX_RECT) ? "full" : "morphing"
  );
  const currentRectRef = useRef<ViewBoxRect>(FULL_PLANT_VIEWBOX_RECT);
  const hasMountedRef = useRef<boolean>(false);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const fromRect = currentRectRef.current;
    const isTargetFull = rectsEqual(targetRect, FULL_PLANT_VIEWBOX_RECT);

    if (rectsEqual(fromRect, targetRect) || prefersReducedMotion || morphDurationMs <= 0) {
      currentRectRef.current = targetRect;
      setViewRect(targetRect);
      setMorphState(isTargetFull ? "full" : "focused");
      hasMountedRef.current = true;
      return;
    }

    const delayMs = !hasMountedRef.current && !isTargetFull ? Math.max(0, introFullPlantMs) : 0;
    hasMountedRef.current = true;

    let rafId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    setMorphState("morphing");

    const startMorph = () => {
      const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
      const tick = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / morphDurationMs);
        const nextRect = interpolateViewBox(fromRect, targetRect, progress);
        currentRectRef.current = nextRect;
        setViewRect(nextRect);
        if (progress < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          currentRectRef.current = targetRect;
          setViewRect(targetRect);
          setMorphState(isTargetFull ? "full" : "focused");
        }
      };
      rafId = requestAnimationFrame(tick);
    };

    if (delayMs > 0) {
      timerId = setTimeout(startMorph, delayMs);
    } else {
      startMorph();
    }

    return () => {
      if (timerId !== null) clearTimeout(timerId);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [targetRect.x, targetRect.y, targetRect.w, targetRect.h, morphDurationMs, introFullPlantMs]);

  const activeUnits = props.showFullPlant
    ? null
    : props.activeUnitTags
      ? new Set(props.activeUnitTags)
      : props.scope && props.scope !== "scope_d_full_plant"
        ? new Set(SCOPE_ACTIVE_UNITS[props.scope])
        : null;

  const activeStreams = props.showFullPlant
    ? null
    : props.activeStreamIds
      ? new Set(props.activeStreamIds.map(normalizeStreamId))
      : props.scope && props.scope !== "scope_d_full_plant"
        ? new Set(SCOPE_ACTIVE_STREAMS[props.scope].map(normalizeStreamId))
        : null;

  const viewBands = getScopeBandCount(props.scope, props.showFullPlant);
  const bandAVisible = isScopeBandAVisible(props.scope, props.showFullPlant);
  const hideInactive = !bandAVisible;

  const viewBoxStr = rectsEqual(viewRect, FULL_PLANT_VIEWBOX_RECT)
    ? PFD_VIEWBOX
    : formatViewBox(viewRect);

  return (
    <svg
      data-testid="pfd-root"
      data-scope={props.scope ?? "scope_d_full_plant"}
      data-full-plant={props.showFullPlant ? "true" : "false"}
      data-view-bands={String(viewBands)}
      data-hide-inactive={hideInactive ? "true" : "false"}
      data-morph-state={morphState}
      className={hideInactive ? "pfd-root pfd-root-focused" : "pfd-root"}
      viewBox={viewBoxStr}
      preserveAspectRatio="xMidYMid meet"
      role="img"
    >
      {props.streams.map((s) => {
        const key = normalizeStreamId(s.id);
        const g = (STREAM_GEO as Record<string, { d: string } | undefined>)[key];
        if (!g) return null;
        const faded = activeStreams !== null && !activeStreams.has(key);
        return (
          <path
            key={s.id}
            data-testid={`pfd-stream-${s.id}`}
            data-active={faded ? "false" : "true"}
            className={faded ? "pfd-stream pfd-stream-faded" : "pfd-stream"}
            d={g.d}
          />
        );
      })}
      {props.units.map((u) => {
        const g = getUnitGeo(u.unitId, u.tag);
        if (!g) return null;
        const faded = activeUnits !== null && !activeUnits.has(u.tag);
        const selected = props.selectedTag === u.tag;
        const kpiText =
          u.kpiValue !== undefined
            ? `${u.kpiValue}${u.kpiUnit ? ` ${u.kpiUnit}` : ""}`.trim()
            : undefined;
        const pillW = Math.max(g.w, kpiText ? Math.min(210, Math.max(128, kpiText.length * 13 + 28)) : 128);
        const pillH = 34;
        const pillX = g.cx - pillW / 2;
        const haloPad = 10;
        const pillY = g.y + g.h + (u.haloSeverity ? haloPad + 10 : 12);
        const tagFontSize = g.w <= 80 ? 15 : 22;
        const tagYOffset = g.w <= 80 ? 5 : 7;

        return (
          <g
            key={u.tag}
            data-testid={`pfd-unit-${u.tag}`}
            data-selected={selected ? "true" : "false"}
            data-active={faded ? "false" : "true"}
            className={
              faded
                ? "pfd-unit pfd-unit-faded"
                : selected
                  ? "pfd-unit pfd-unit-selected"
                  : "pfd-unit"
            }
            onClick={() => props.onSelectUnit && props.onSelectUnit(u.tag)}
          >
            {u.haloSeverity ? (
              <rect
                data-testid={`pfd-halo-${u.tag}`}
                className={`pfd-halo pfd-halo-${u.haloSeverity}`}
                x={g.x - haloPad}
                y={g.y - haloPad}
                width={g.w + haloPad * 2}
                height={g.h + haloPad * 2}
                rx={16}
              />
            ) : null}
            <rect
              className={selected ? "pfd-unit-body pfd-unit-body-selected" : "pfd-unit-body"}
              x={g.x}
              y={g.y}
              width={g.w}
              height={g.h}
              rx={10}
            />
            <text
              className="pfd-unit-tag"
              x={g.cx}
              y={g.y + g.h / 2 + tagYOffset}
              fontSize={tagFontSize}
              textAnchor="middle"
            >
              {u.tag}
            </text>
            {kpiText !== undefined ? (
              <g data-testid={`pfd-badge-${u.tag}`} className="pfd-badge-group">
                <rect
                  className="pfd-badge"
                  x={pillX}
                  y={pillY}
                  width={pillW}
                  height={pillH}
                  rx={pillH / 2}
                />
                <text
                  className="pfd-badge-text"
                  x={g.cx}
                  y={pillY + 23}
                  textAnchor="middle"
                >
                  {kpiText}
                </text>
              </g>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export default PfdCanvas;
