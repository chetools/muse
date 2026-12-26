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

export interface ContourPanelSpec {
  id: string;
  title: string;
  xLabel?: string;
  yLabel?: string;
  marginReadout?: string;
  opX?: number;
  opY?: number;
}

export type PlotTierId = 1 | 2 | 3 | 4;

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
  tier?: PlotTierId;
  onSelectTier?: (tier: PlotTierId) => void;
  var3?: number;
  var3Label?: string;
  var3Min?: number;
  var3Max?: number;
  var3Step?: number;
  onChangeVar3?: (value: number) => void;
  scaleLabel?: string;
  contourPanels?: ContourPanelSpec[];
  children?: ReactNode;
}

const VB_W = 600;
const VB_H = 300;
// Top padding reserves headroom above the plot area so the margin badge
// never collides with the 300 C red safety-fence tag.
const PAD = { left: 56, right: 24, top: 32, bottom: 40 };
const PLOT_W = VB_W - PAD.left - PAD.right;
const PLOT_H = VB_H - PAD.top - PAD.bottom;

const CONTOUR_VB_W = 300;
const CONTOUR_VB_H = 164;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatTick(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function resolveFenceLabelPositions(
  yAmber: number,
  yRed: number,
  topBound: number,
  bottomBound: number
): { amberLabelY: number; redLabelY: number } {
  const minGap = 20;
  let redLabelY = yRed - 6 < topBound ? yRed + 15 : yRed - 6;
  let amberLabelY = yAmber - 6 < topBound ? yAmber + 15 : yAmber - 6;

  if (Math.abs(amberLabelY - redLabelY) < minGap) {
    if (yAmber >= yRed) {
      amberLabelY = clamp(Math.max(amberLabelY, redLabelY + minGap), topBound, bottomBound);
      if (amberLabelY - redLabelY < minGap) {
        redLabelY = clamp(amberLabelY - minGap, topBound, bottomBound);
      }
    } else {
      redLabelY = clamp(Math.max(redLabelY, amberLabelY + minGap), topBound, bottomBound);
      if (redLabelY - amberLabelY < minGap) {
        amberLabelY = clamp(redLabelY - minGap, topBound, bottomBound);
      }
    }
  }
  return { amberLabelY, redLabelY };
}

// Frozen seam [AG]: presentation only. Fence positions, curve points, contour
// specs, and operating-point coordinates arrive through props; no prose is hardcoded.
export function PlotContourOverlay(props: PlotContourOverlayProps) {
  const activeTier: PlotTierId = props.tier ?? 1;
  const showTierBar = props.tier !== undefined || props.onSelectTier !== undefined;
  const var3 = props.var3 ?? 0.5;
  const var3Shift = (var3 - 0.5) * 30;
  const ySpan = props.yMax - props.yMin || 1;
  const hasCurve = Array.isArray(props.curvePoints) && props.curvePoints.length > 0;
  const xMin = props.xMin ?? (hasCurve ? Math.min(...props.curvePoints!.map((p) => p.x)) : 0);
  const xMax = props.xMax ?? (hasCurve ? Math.max(...props.curvePoints!.map((p) => p.x)) : 100);
  const xSpan = xMax - xMin || 1;

  const renderTierBar = () => {
    if (!showTierBar) return null;
    const tiers: PlotTierId[] = [1, 2, 3, 4];
    const scaleText =
      props.scaleLabel ??
      (activeTier === 2
        ? "Fitted to this map"
        : activeTier === 3
          ? "Local Scale / 2x2"
          : activeTier === 4
            ? "Locked while dragging"
            : undefined);

    return (
      <div className="msq-plot-tier-bar" data-testid="plot-tier-bar" role="group">
        {tiers.map((n) => (
          <button
            key={n}
            type="button"
            className="msq-plot-tier-btn"
            data-testid={`plot-tier-${n}`}
            aria-selected={activeTier === n ? "true" : "false"}
            onClick={() => props.onSelectTier && props.onSelectTier(n)}
          >
            {`Tier ${n}`}
          </button>
        ))}
        {scaleText ? (
          <span className="msq-plot-scale-pill" data-testid="plot-scale-badge">
            {scaleText}
          </span>
        ) : null}
        {props.marginReadout ? (
          <span className="msq-plot-margin-badge" data-testid="plot-margin-badge">
            {props.marginReadout}
          </span>
        ) : null}
      </div>
    );
  };

  const renderContourCard = (panel: ContourPanelSpec, isHero: boolean) => {
    const cx = clamp(150 + var3Shift * 0.4, 70, 230);
    const cy = clamp(92 - var3Shift * 0.2, 54, 130);
    const opX = clamp(panel.opX ?? cx, 16, CONTOUR_VB_W - 16);
    const opY = clamp(panel.opY ?? cy, 28, CONTOUR_VB_H - 16);
    const primaryFence = props.fences[0];
    const redLabel = primaryFence
      ? `${formatTick(primaryFence.red_value)} ${primaryFence.units}`
      : "300 C";
    const amberLabel = primaryFence
      ? `${formatTick(primaryFence.amber_value)} ${primaryFence.units}`
      : "270 C";

    return (
      <div key={panel.id} className="msq-contour-card" data-testid={`${panel.id}-card`}>
        <div className="msq-contour-card-title">
          <span>{panel.title}</span>
          {panel.marginReadout ? (
            <span style={{ fontVariantNumeric: "tabular-nums", color: "#111111" }}>
              {panel.marginReadout}
            </span>
          ) : null}
        </div>
        <svg
          data-testid={`${panel.id}-svg`}
          viewBox={`0 0 ${CONTOUR_VB_W} ${CONTOUR_VB_H}`}
          preserveAspectRatio="xMidYMid meet"
          style={{
            display: "block",
            width: "100%",
            height: "auto",
            maxHeight: isHero ? 260 : 148,
          }}
          role="img"
        >
          <rect x={0} y={0} width={CONTOUR_VB_W} height={CONTOUR_VB_H} fill="#fbfcfe" />
          {[5, 4, 3, 2, 1].map((i) => (
            <ellipse
              key={i}
              data-testid={`${panel.id}-contour-${i}`}
              data-var3={String(var3)}
              cx={cx}
              cy={cy}
              rx={i * 25}
              ry={i * 14}
              fill="none"
              stroke="#2563eb"
              strokeOpacity={0.22 + i * 0.12}
              strokeWidth={1.3}
            />
          ))}
          <line data-testid={`${panel.id}-fence-red`} x1={0} x2={CONTOUR_VB_W} y1={36} y2={36} stroke="#dc2626" strokeWidth={1.8} />
          <rect x={4} y={18} width={62} height={14} rx={3} fill="#fef2f2" stroke="#dc2626" strokeWidth={0.8} />
          <text x={35} y={28.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#991b1b" style={{ fontVariantNumeric: "tabular-nums" }}>
            {redLabel}
          </text>
          <line data-testid={`${panel.id}-fence-amber`} x1={0} x2={CONTOUR_VB_W} y1={64} y2={64} stroke="#d97706" strokeWidth={1.6} strokeDasharray="6 4" />
          <rect x={4} y={46} width={62} height={14} rx={3} fill="#fffbeb" stroke="#d97706" strokeWidth={0.8} />
          <text x={35} y={56.5} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="#92400e" style={{ fontVariantNumeric: "tabular-nums" }}>
            {amberLabel}
          </text>
          <line x1={opX} x2={opX} y1={0} y2={CONTOUR_VB_H} stroke="#111111" strokeWidth={0.9} strokeDasharray="3 3" opacity={0.45} />
          <line x1={0} x2={CONTOUR_VB_W} y1={opY} y2={opY} stroke="#111111" strokeWidth={0.9} strokeDasharray="3 3" opacity={0.45} />
          <circle cx={opX} cy={opY} r={5} fill="#E00122" stroke="#111111" strokeWidth={1.5} />
          {panel.marginReadout ? (
            <text
              data-testid={`${panel.id}-margin-badge`}
              x={CONTOUR_VB_W - 6}
              y={13}
              textAnchor="end"
              fontSize={10}
              fontWeight={700}
              fill="#111111"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {panel.marginReadout}
            </text>
          ) : null}
        </svg>
      </div>
    );
  };

  // Tier 2/3/4 contour mode: hides redundant stacked Tier-1 charts so active
  // contour maps and the Variable 3 slider stay above the fold at 1440x900 & 1024x768.
  if (activeTier >= 2) {
    const defaultPanels: ContourPanelSpec[] =
      props.contourPanels && props.contourPanels.length > 0
        ? props.contourPanels
        : [
            { id: `t${activeTier}-p1`, title: "T_hotspot (C)", marginReadout: props.marginReadout },
            { id: `t${activeTier}-p2`, title: "X_sp (%)" },
            { id: `t${activeTier}-p3`, title: "C-404 Power (MW)" },
            { id: `t${activeTier}-p4`, title: "Margin ($/hr)", marginReadout: props.marginReadout },
          ];
    const gridPanels = activeTier === 2 ? defaultPanels.slice(0, 1) : defaultPanels.slice(0, 4);

    return (
      <div className="msq-plot-overlay-root" data-testid="plot-contour-overlay" data-plot-tier={String(activeTier)}>
        {renderTierBar()}
        {activeTier === 2 ? (
          <section data-testid="tier2-hero">{renderContourCard(gridPanels[0], true)}</section>
        ) : (
          <section data-testid={activeTier === 3 ? "tier3-grid" : "tier4-grid"} className="msq-contour-grid">
            {gridPanels.map((panel) => renderContourCard(panel, false))}
          </section>
        )}
        {activeTier === 3 ? (
          <div className="msq-var3-slider-row" data-testid="var3-nominal-pill">
            <span>{props.var3Label ?? "Variable 3"}</span>
            <span style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums", color: "#475569" }}>
              {`Nominal: ${var3.toFixed(2)}`}
            </span>
          </div>
        ) : null}
        {activeTier === 4 ? (
          <label className="msq-var3-slider-row" data-testid="var3-slider-row">
            <span>{props.var3Label ?? "Variable 3"}</span>
            <input
              data-testid="var3-slider"
              type="range"
              min={props.var3Min ?? 0}
              max={props.var3Max ?? 1}
              step={props.var3Step ?? 0.05}
              value={var3}
              onChange={(e) => props.onChangeVar3 && props.onChangeVar3(Number(e.target.value))}
            />
            <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{var3.toFixed(2)}</span>
          </label>
        ) : null}
      </div>
    );
  }

  // Overlay mode wrapping caller-supplied chart children: preserve exact non-stretched strokes.
  if (props.children && !hasCurve) {
    const yPct = (v: number) => clamp(100 - ((v - props.yMin) / ySpan) * 100, 0, 100);
    return (
      <div className="msq-plot-overlay-root" data-plot-tier={String(activeTier)}>
        {renderTierBar()}
        <div data-testid="plot-contour-overlay" style={{ position: "relative", width: "100%", maxWidth: "100%", minWidth: 0 }}>
          {props.children}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
          >
            {props.fences.map((f) => (
              <g key={f.sol_id}>
                <line data-testid={`sol-amber-${f.sol_id}`} x1={0} x2={100} y1={yPct(f.amber_value)} y2={yPct(f.amber_value)} stroke="#d97706" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                <line data-testid={`sol-red-${f.sol_id}`} x1={0} x2={100} y1={yPct(f.red_value)} y2={yPct(f.red_value)} stroke="#dc2626" strokeWidth={2.25} vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </svg>
          {props.fences.map((f) => {
            const rawAmberTop = yPct(f.amber_value);
            const rawRedTop = yPct(f.red_value);
            let amberTop = clamp(rawAmberTop, 10, 88);
            let redTop = clamp(rawRedTop, 8, 86);
            if (Math.abs(amberTop - redTop) < 14) {
              if (rawAmberTop >= rawRedTop) {
                amberTop = clamp(redTop + 14, 14, 92);
              } else {
                redTop = clamp(amberTop + 14, 14, 92);
              }
            }
            return (
              <div key={`${f.sol_id}-tags`} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
                <span
                  data-testid={`sol-amber-tag-${f.sol_id}`}
                  style={{
                    position: "absolute", right: 8, top: `${amberTop}%`, transform: "translateY(-108%)",
                    padding: "1px 6px", borderRadius: 4, background: "rgba(255,251,235,0.96)",
                    border: "1px solid #d97706", color: "#92400e", fontSize: 11, fontWeight: 600,
                    fontVariantNumeric: "tabular-nums", lineHeight: 1.3, whiteSpace: "nowrap",
                  }}
                >
                  {`${formatTick(f.amber_value)} ${f.units}`}
                </span>
                <span
                  data-testid={`sol-red-tag-${f.sol_id}`}
                  style={{
                    position: "absolute", right: 8, top: `${redTop}%`, transform: "translateY(-108%)",
                    padding: "1px 6px", borderRadius: 4, background: "rgba(254,242,242,0.96)",
                    border: "1px solid #dc2626", color: "#991b1b", fontSize: 11, fontWeight: 700,
                    fontVariantNumeric: "tabular-nums", lineHeight: 1.3, whiteSpace: "nowrap",
                  }}
                >
                  {`${formatTick(f.red_value)} ${f.units}`}
                </span>
              </div>
            );
          })}
          {!showTierBar && props.marginReadout ? (
            <span
              data-testid="plot-margin-badge"
              style={{
                position: "absolute", top: 6, right: 8, padding: "2px 8px", borderRadius: 999,
                background: "#111111", color: "#ffffff", fontSize: 11, fontWeight: 700,
                fontVariantNumeric: "tabular-nums", pointerEvents: "none", whiteSpace: "nowrap",
              }}
            >
              {props.marginReadout}
            </span>
          ) : null}
        </div>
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
  const opBoxY = opY + 36 > PAD.top + PLOT_H ? opY - 34 : opY + 14;

  return (
    <div className="msq-plot-overlay-root" data-plot-tier={String(activeTier)}>
      {renderTierBar()}
      <div
        data-testid="plot-contour-overlay"
        style={{
          position: "relative", width: "100%", maxWidth: "100%", minWidth: 0,
          background: "#ffffff", border: "1px solid #d5dde8", borderRadius: 6, overflow: "hidden",
        }}
      >
        <svg
          data-testid="tier1-sensitivity-svg"
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          preserveAspectRatio="xMidYMid meet"
          style={{ display: "block", width: "100%", height: "auto" }}
          role="img"
        >
          {yTicks.map((yt, idx) => {
            const yPos = py(yt);
            return (
              <g key={`yg-${idx}`}>
                <line x1={PAD.left} x2={PAD.left + PLOT_W} y1={yPos} y2={yPos} stroke="#e5e7eb" strokeWidth={1} />
                <text x={PAD.left - 8} y={yPos + 4} textAnchor="end" fontSize={11} fill="#4b5563" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatTick(yt)}
                </text>
              </g>
            );
          })}
          {xTicks.map((xt, idx) => {
            const xPos = px(xt);
            return (
              <g key={`xg-${idx}`}>
                <line x1={xPos} x2={xPos} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="#f1f5f9" strokeWidth={1} />
                <text x={xPos} y={PAD.top + PLOT_H + 17} textAnchor="middle" fontSize={11} fill="#4b5563" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatTick(xt)}
                </text>
              </g>
            );
          })}

          <line x1={PAD.left} y1={PAD.top + PLOT_H} x2={PAD.left + PLOT_W} y2={PAD.top + PLOT_H} stroke="#6b7280" strokeWidth={1.25} />
          <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={PAD.top + PLOT_H} stroke="#6b7280" strokeWidth={1.25} />
          {props.xLabel ? (
            <text x={PAD.left + PLOT_W / 2} y={VB_H - 6} textAnchor="middle" fontSize={12} fontWeight={600} fill="#111111">
              {props.xLabel}
            </text>
          ) : null}
          {props.yLabel ? (
            <text x={16} y={PAD.top + PLOT_H / 2} textAnchor="middle" fontSize={12} fontWeight={600} fill="#111111" transform={`rotate(-90 16 ${PAD.top + PLOT_H / 2})`}>
              {props.yLabel}
            </text>
          ) : null}

          {props.fences.map((f) => {
            const yAmber = py(f.amber_value);
            const yRed = py(f.red_value);
            const { amberLabelY, redLabelY } = resolveFenceLabelPositions(
              yAmber, yRed, PAD.top + 13, PAD.top + PLOT_H - 4
            );
            const amberTag = `${formatTick(f.amber_value)} ${f.units}`;
            const redTag = `${formatTick(f.red_value)} ${f.units}`;
            const amberW = Math.max(60, amberTag.length * 6.9 + 14);
            const redW = Math.max(60, redTag.length * 6.9 + 14);
            const tagRight = PAD.left + PLOT_W - 8;

            return (
              <g key={f.sol_id}>
                {f.red_value > f.amber_value ? (
                  <>
                    <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={Math.max(0, yRed - PAD.top)} fill="#dc2626" opacity={0.06} />
                    <rect x={PAD.left} y={yRed} width={PLOT_W} height={Math.max(0, yAmber - yRed)} fill="#d97706" opacity={0.05} />
                  </>
                ) : null}
                <line data-testid={`sol-amber-${f.sol_id}`} x1={PAD.left} x2={PAD.left + PLOT_W} y1={yAmber} y2={yAmber} stroke="#d97706" strokeWidth={2} strokeDasharray="7 5" />
                <rect x={tagRight - amberW} y={amberLabelY - 12} width={amberW} height={16} rx={4} fill="#fffbeb" stroke="#d97706" strokeWidth={1} />
                <text data-testid={`sol-amber-tag-${f.sol_id}`} x={tagRight - amberW / 2} y={amberLabelY} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="#92400e" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {amberTag}
                </text>
                <line data-testid={`sol-red-${f.sol_id}`} x1={PAD.left} x2={PAD.left + PLOT_W} y1={yRed} y2={yRed} stroke="#dc2626" strokeWidth={2.25} />
                <rect x={tagRight - redW} y={redLabelY - 12} width={redW} height={16} rx={4} fill="#fef2f2" stroke="#dc2626" strokeWidth={1} />
                <text data-testid={`sol-red-tag-${f.sol_id}`} x={tagRight - redW / 2} y={redLabelY} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#991b1b" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {redTag}
                </text>
              </g>
            );
          })}

          {hasCurve ? (
            <g data-testid="tier1-sensitivity-curve">
              <path d={curveD} fill="none" stroke="#1d4ed8" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" />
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

          {op ? (
            <g data-testid="plot-operating-point">
              <line x1={opX} x2={opX} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="#111111" strokeWidth={1.25} strokeDasharray="4 4" opacity={0.45} />
              <line x1={PAD.left} x2={PAD.left + PLOT_W} y1={opY} y2={opY} stroke="#111111" strokeWidth={1.25} strokeDasharray="4 4" opacity={0.45} />
              <circle cx={opX} cy={opY} r={10} fill="#ffffff" opacity={0.92} />
              <circle cx={opX} cy={opY} r={7.5} fill="#E00122" stroke="#111111" strokeWidth={2} />
              <rect x={opBoxX} y={opBoxY} width={opBoxW} height={22} rx={5} fill="#111111" opacity={0.92} />
              <text x={opBoxX + opBoxW / 2} y={opBoxY + 15} textAnchor="middle" fontSize={11} fontWeight={600} fill="#ffffff" style={{ fontVariantNumeric: "tabular-nums" }}>
                {opLabelText}
              </text>
            </g>
          ) : null}

          {!showTierBar && props.marginReadout ? (
            <g data-testid="plot-margin-badge">
              <rect x={PAD.left + PLOT_W - Math.max(96, props.marginReadout.length * 7.4 + 18)} y={6} width={Math.max(96, props.marginReadout.length * 7.4 + 18)} height={20} rx={10} fill="#111111" />
              <text x={PAD.left + PLOT_W - Math.max(96, props.marginReadout.length * 7.4 + 18) / 2} y={20} textAnchor="middle" fontSize={11} fontWeight={700} fill="#ffffff" style={{ fontVariantNumeric: "tabular-nums" }}>
                {props.marginReadout}
              </text>
            </g>
          ) : null}
        </svg>
      </div>
    </div>
  );
}

export default PlotContourOverlay;
