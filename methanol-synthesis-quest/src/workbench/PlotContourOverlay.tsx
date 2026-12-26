import type { ReactNode } from "react";

export interface SolFence {
  sol_id: string;
  amber_value: number;
  red_value: number;
  units: string;
  fence_style: { amber: string; red: string };
}

export interface SensitivityPoint {
  x: number;
  y: number;
}

export interface OperatingPointMarker {
  x: number;
  y: number;
  label?: string;
}

export interface PlotContourOverlayProps {
  fences: SolFence[];
  yMin: number;
  yMax: number;
  xMin?: number;
  xMax?: number;
  curvePoints?: SensitivityPoint[];
  operatingPoint?: OperatingPointMarker;
  onSelectPoint?: (point: SensitivityPoint) => void;
  xLabel?: string;
  yLabel?: string;
  marginReadout?: string;
  children?: ReactNode;
}

const VB_W = 600;
const VB_H = 300;
const PAD = { left: 56, right: 24, top: 24, bottom: 42 };
const PLOT_W = VB_W - PAD.left - PAD.right;
const PLOT_H = VB_H - PAD.top - PAD.bottom;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatTick(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

// Frozen seam [AG]: presentation only. Fence positions, curve points, and
// operating-point coordinates arrive through props; no prose is hardcoded here.
export function PlotContourOverlay(props: PlotContourOverlayProps) {
  const ySpan = props.yMax - props.yMin || 1;
  const hasCurve = Array.isArray(props.curvePoints) && props.curvePoints.length > 0;
  const xMin = props.xMin ?? (hasCurve ? Math.min(...props.curvePoints!.map((p) => p.x)) : 0);
  const xMax = props.xMax ?? (hasCurve ? Math.max(...props.curvePoints!.map((p) => p.x)) : 100);
  const xSpan = xMax - xMin || 1;

  // Overlay mode wrapping caller-supplied chart children: preserve exact non-stretched strokes.
  if (props.children && !hasCurve) {
    const yPct = (v: number) => clamp(100 - ((v - props.yMin) / ySpan) * 100, 0, 100);
    return (
      <div
        data-testid="plot-contour-overlay"
        style={{ position: "relative", width: "100%", maxWidth: "100%" }}
      >
        {props.children}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
          }}
        >
          {props.fences.map((f) => (
            <g key={f.sol_id}>
              <line
                data-testid={`sol-amber-${f.sol_id}`}
                x1={0}
                x2={100}
                y1={yPct(f.amber_value)}
                y2={yPct(f.amber_value)}
                stroke="#d97706"
                strokeWidth={2}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
              <line
                data-testid={`sol-red-${f.sol_id}`}
                x1={0}
                x2={100}
                y1={yPct(f.red_value)}
                y2={yPct(f.red_value)}
                stroke="#dc2626"
                strokeWidth={2.25}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </svg>
        {props.fences.map((f) => {
          const amberTop = yPct(f.amber_value);
          const redTop = yPct(f.red_value);
          return (
            <div key={`${f.sol_id}-tags`} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              <span
                data-testid={`sol-amber-tag-${f.sol_id}`}
                style={{
                  position: "absolute",
                  right: 6,
                  top: `${clamp(amberTop, 6, 90)}%`,
                  transform: "translateY(-110%)",
                  padding: "1px 6px",
                  borderRadius: 4,
                  background: "rgba(255,251,235,0.95)",
                  border: "1px solid #d97706",
                  color: "#92400e",
                  fontSize: 11,
                  fontWeight: 600,
                  fontVariantNumeric: "tabular-nums",
                  lineHeight: 1.3,
                }}
              >
                {`${formatTick(f.amber_value)} ${f.units}`}
              </span>
              <span
                data-testid={`sol-red-tag-${f.sol_id}`}
                style={{
                  position: "absolute",
                  right: 6,
                  top: `${clamp(redTop, 6, 90)}%`,
                  transform: "translateY(-110%)",
                  padding: "1px 6px",
                  borderRadius: 4,
                  background: "rgba(254,242,242,0.95)",
                  border: "1px solid #dc2626",
                  color: "#991b1b",
                  fontSize: 11,
                  fontWeight: 700,
                  fontVariantNumeric: "tabular-nums",
                  lineHeight: 1.3,
                }}
              >
                {`${formatTick(f.red_value)} ${f.units}`}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  // Tier-1 1D Sensitivity Curve + Safety Fences + Operating-Point Marker mode.
  const px = (x: number) => PAD.left + clamp((x - xMin) / xSpan, 0, 1) * PLOT_W;
  const py = (y: number) => PAD.top + PLOT_H - clamp((y - props.yMin) / ySpan, 0, 1) * PLOT_H;

  const yTicks = Array.from({ length: 5 }, (_, i) => props.yMin + (ySpan * i) / 4);
  const xTicks = Array.from({ length: 5 }, (_, i) => xMin + (xSpan * i) / 4);

  const curveD = hasCurve
    ? props.curvePoints!
        .map((pt, idx) => `${idx === 0 ? "M" : "L"}${px(pt.x).toFixed(1)},${py(pt.y).toFixed(1)}`)
        .join(" ")
    : "";

  const op = props.operatingPoint;
  const opX = op ? px(op.x) : 0;
  const opY = op ? py(op.y) : 0;
  const opLabelText = op ? op.label ?? `${formatTick(op.x)}, ${formatTick(op.y)}` : "";
  const opBoxW = Math.max(84, opLabelText.length * 7.2 + 16);
  const opBoxX = opX + opBoxW + 16 > PAD.left + PLOT_W ? opX - opBoxW - 14 : opX + 14;
  // Prefer placing callout below the marker so it clears upward-sloping curves and upper safety fences.
  const opBoxY = opY + 36 > PAD.top + PLOT_H ? opY - 34 : opY + 14;

  return (
    <div
      data-testid="plot-contour-overlay"
      style={{
        position: "relative",
        width: "100%",
        maxWidth: "100%",
        background: "#ffffff",
        border: "1px solid #d5dde8",
        borderRadius: 6,
        overflow: "hidden",
      }}
    >
      <svg
        data-testid="tier1-sensitivity-svg"
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ display: "block", width: "100%", height: "auto" }}
        role="img"
      >
        {/* Subtle horizontal & vertical engineering grid */}
        {yTicks.map((yt, idx) => {
          const yPos = py(yt);
          return (
            <g key={`yg-${idx}`}>
              <line
                x1={PAD.left}
                x2={PAD.left + PLOT_W}
                y1={yPos}
                y2={yPos}
                stroke="#e5e7eb"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 8}
                y={yPos + 4}
                textAnchor="end"
                fontSize={11}
                fill="#4b5563"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatTick(yt)}
              </text>
            </g>
          );
        })}
        {xTicks.map((xt, idx) => {
          const xPos = px(xt);
          return (
            <g key={`xg-${idx}`}>
              <line
                x1={xPos}
                x2={xPos}
                y1={PAD.top}
                y2={PAD.top + PLOT_H}
                stroke="#f1f5f9"
                strokeWidth={1}
              />
              <text
                x={xPos}
                y={PAD.top + PLOT_H + 17}
                textAnchor="middle"
                fontSize={11}
                fill="#4b5563"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatTick(xt)}
              </text>
            </g>
          );
        })}

        {/* Axes */}
        <line
          x1={PAD.left}
          y1={PAD.top + PLOT_H}
          x2={PAD.left + PLOT_W}
          y2={PAD.top + PLOT_H}
          stroke="#6b7280"
          strokeWidth={1.25}
        />
        <line
          x1={PAD.left}
          y1={PAD.top}
          x2={PAD.left}
          y2={PAD.top + PLOT_H}
          stroke="#6b7280"
          strokeWidth={1.25}
        />
        {props.xLabel ? (
          <text
            x={PAD.left + PLOT_W / 2}
            y={VB_H - 6}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="#111111"
          >
            {props.xLabel}
          </text>
        ) : null}
        {props.yLabel ? (
          <text
            x={16}
            y={PAD.top + PLOT_H / 2}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="#111111"
            transform={`rotate(-90 16 ${PAD.top + PLOT_H / 2})`}
          >
            {props.yLabel}
          </text>
        ) : null}

        {/* Safety Fences: Amber dashed + Red solid with non-overlapping threshold tags */}
        {props.fences.map((f) => {
          const yAmber = py(f.amber_value);
          const yRed = py(f.red_value);
          const closeTogether = Math.abs(yAmber - yRed) < 20;
          const amberLabelY = closeTogether && yAmber > yRed ? yAmber + 14 : yAmber - 6;
          const redLabelY = yRed - 6 < PAD.top + 12 ? yRed + 15 : yRed - 6;
          const amberTag = `${formatTick(f.amber_value)} ${f.units}`;
          const redTag = `${formatTick(f.red_value)} ${f.units}`;
          const amberW = Math.max(58, amberTag.length * 6.8 + 12);
          const redW = Math.max(58, redTag.length * 6.8 + 12);
          const tagRight = PAD.left + PLOT_W - 6;

          return (
            <g key={f.sol_id}>
              {f.red_value > f.amber_value ? (
                <>
                  <rect
                    x={PAD.left}
                    y={PAD.top}
                    width={PLOT_W}
                    height={Math.max(0, yRed - PAD.top)}
                    fill="#dc2626"
                    opacity={0.06}
                  />
                  <rect
                    x={PAD.left}
                    y={yRed}
                    width={PLOT_W}
                    height={Math.max(0, yAmber - yRed)}
                    fill="#d97706"
                    opacity={0.05}
                  />
                </>
              ) : null}
              <line
                data-testid={`sol-amber-${f.sol_id}`}
                x1={PAD.left}
                x2={PAD.left + PLOT_W}
                y1={yAmber}
                y2={yAmber}
                stroke="#d97706"
                strokeWidth={2}
                strokeDasharray="7 5"
              />
              <rect
                x={tagRight - amberW}
                y={amberLabelY - 12}
                width={amberW}
                height={16}
                rx={4}
                fill="#fffbeb"
                stroke="#d97706"
                strokeWidth={1}
              />
              <text
                data-testid={`sol-amber-tag-${f.sol_id}`}
                x={tagRight - amberW / 2}
                y={amberLabelY}
                textAnchor="middle"
                fontSize={10.5}
                fontWeight={600}
                fill="#92400e"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {amberTag}
              </text>
              <line
                data-testid={`sol-red-${f.sol_id}`}
                x1={PAD.left}
                x2={PAD.left + PLOT_W}
                y1={yRed}
                y2={yRed}
                stroke="#dc2626"
                strokeWidth={2.25}
              />
              <rect
                x={tagRight - redW}
                y={redLabelY - 12}
                width={redW}
                height={16}
                rx={4}
                fill="#fef2f2"
                stroke="#dc2626"
                strokeWidth={1}
              />
              <text
                data-testid={`sol-red-tag-${f.sol_id}`}
                x={tagRight - redW / 2}
                y={redLabelY}
                textAnchor="middle"
                fontSize={10.5}
                fontWeight={700}
                fill="#991b1b"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {redTag}
              </text>
            </g>
          );
        })}

        {/* Tier-1 1D Sensitivity Curve */}
        {hasCurve ? (
          <g data-testid="tier1-sensitivity-curve">
            <path
              d={curveD}
              fill="none"
              stroke="#1d4ed8"
              strokeWidth={2.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {props.curvePoints!.map((pt, idx) => (
              <circle
                key={idx}
                data-testid="tier1-curve-point"
                cx={px(pt.x)}
                cy={py(pt.y)}
                r={5.5}
                fill="#ffffff"
                stroke="#1d4ed8"
                strokeWidth={2}
                style={{ cursor: props.onSelectPoint ? "pointer" : "default" }}
                onClick={() => props.onSelectPoint && props.onSelectPoint(pt)}
              />
            ))}
          </g>
        ) : null}

        {/* Operating-Point Crosshair & Marker */}
        {op ? (
          <g data-testid="plot-operating-point">
            <line
              x1={opX}
              x2={opX}
              y1={PAD.top}
              y2={PAD.top + PLOT_H}
              stroke="#111111"
              strokeWidth={1.25}
              strokeDasharray="4 4"
              opacity={0.45}
            />
            <line
              x1={PAD.left}
              x2={PAD.left + PLOT_W}
              y1={opY}
              y2={opY}
              stroke="#111111"
              strokeWidth={1.25}
              strokeDasharray="4 4"
              opacity={0.45}
            />
            <circle cx={opX} cy={opY} r={10} fill="#ffffff" opacity={0.92} />
            <circle
              cx={opX}
              cy={opY}
              r={7.5}
              fill="#E00122"
              stroke="#111111"
              strokeWidth={2}
            />
            <rect
              x={opBoxX}
              y={opBoxY}
              width={opBoxW}
              height={22}
              rx={5}
              fill="#111111"
              opacity={0.92}
            />
            <text
              x={opBoxX + opBoxW / 2}
              y={opBoxY + 15}
              textAnchor="middle"
              fontSize={11}
              fontWeight={600}
              fill="#ffffff"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {opLabelText}
            </text>
          </g>
        ) : null}

        {/* Upper-right tabular-numeral margin anchor */}
        {props.marginReadout ? (
          <g data-testid="plot-margin-badge">
            <rect
              x={PAD.left + PLOT_W - Math.max(92, props.marginReadout.length * 7.4 + 16)}
              y={4}
              width={Math.max(92, props.marginReadout.length * 7.4 + 16)}
              height={20}
              rx={10}
              fill="#111111"
            />
            <text
              x={PAD.left + PLOT_W - Math.max(92, props.marginReadout.length * 7.4 + 16) / 2}
              y={18}
              textAnchor="middle"
              fontSize={11}
              fontWeight={700}
              fill="#ffffff"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {props.marginReadout}
            </text>
          </g>
        ) : null}
      </svg>
    </div>
  );
}

export default PlotContourOverlay;
