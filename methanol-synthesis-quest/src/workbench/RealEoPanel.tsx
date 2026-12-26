import { useEffect, useRef, useState } from "react";
import solBindings from "../data/sol_bindings.json";
import { RealEOSolverAdapter, eoOutputsFromState, ratingFloodPct, type EoOutputs } from "../solver/realEoSolverAdapter";

// Phase B real-EO Try-It-Yourself panel: two Fixed variables that the
// eo_core.wasm kernel actually exposes (purge fraction phi and the T-402
// reflux ratio), set live on the kernel through RealEOSolverAdapter.
// The Calculated readout strip shows 9 outputs from the solved state.
// Rating Mode flood for T-402 is re-rated from the solved reflux ratio
// and checked against the locked SOL-T402-FLOOD binding; the resulting
// halo state is reported in the panel and mirrors the PFD T-402 halo.
const FLOOD: any = (solBindings as any).bindings.find((b: any) => b.sol_id === "SOL-T402-FLOOD");

export function haloFor(value: number, binding: any): "green" | "amber" | "red" {
  const over = binding.comparator === ">" ? value >= binding.red_value : value <= binding.red_value;
  const warn = binding.comparator === ">" ? value >= binding.amber_value : value <= binding.amber_value;
  return over ? "red" : warn ? "amber" : "green";
}

export function RealEoPanel(props: { adapter?: RealEOSolverAdapter }) {
  const adapterRef = useRef<RealEOSolverAdapter | null>(null);
  if (!adapterRef.current) adapterRef.current = props.adapter ?? new RealEOSolverAdapter();
  const adapter = adapterRef.current;
  const [phi, setPhi] = useState(0.036);
  const [reflux, setReflux] = useState(1.55);
  const [outputs, setOutputs] = useState<EoOutputs | null>(null);
  const [status, setStatus] = useState("loading");
  const flood = ratingFloodPct(reflux);
  const halo = haloFor(flood, FLOOD);

  useEffect(() => {
    let live = true;
    adapter.getState().then((st) => {
      if (!live || !st) return;
      setOutputs(eoOutputsFromState(st));
      setStatus(st.converged ? "solved" : "not converged");
    }).catch(() => { if (live) setStatus("unavailable"); });
    return () => { live = false; };
  }, [adapter]);

  const apply = async (varId: string, value: number) => {
    try {
      const { state, outputs: out } = await adapter.setFixed(varId, value);
      setOutputs(out);
      setStatus(state.converged ? "solved" : "not converged");
    } catch { setStatus("unavailable"); }
  };

  return (
    <section data-testid="eo-try-it">
      <h3>Try It Yourself (real EO solver)</h3>
      <p data-testid="eo-solver-status">{status}</p>
      <label data-testid="eo-control-phi">
        <span>phi, purge fraction (dimensionless)</span> <span className="msq-pill">Fixed</span>
        <input type="range" min={0.02} max={0.06} step={0.001} value={phi} data-testid="eo-fixed-phi"
          onChange={(e) => { const v = Number(e.target.value); setPhi(v); void apply("phi", v); }} />
        <output data-testid="eo-output-phi">{phi}</output>
      </label>
      <label data-testid="eo-control-reflux_ratio">
        <span>reflux ratio (dimensionless)</span> <span className="msq-pill">Fixed</span>
        <input type="range" min={1.2} max={2.0} step={0.01} value={reflux} data-testid="eo-fixed-reflux_ratio"
          onChange={(e) => { const v = Number(e.target.value); setReflux(v); void apply("reflux_ratio", v); }} />
        <output data-testid="eo-output-reflux_ratio">{reflux}</output>
      </label>
      <dl data-testid="eo-calculated-outputs">
        <div><dt>s43.z.CH3OH (mol frac)</dt><dd data-testid="eo-calc-s43-purity">{outputs ? outputs.purityMeohMolFrac.toPrecision(8) : ""}</dd></div>
        <div><dt>s43.F</dt><dd data-testid="eo-calc-s43-flow">{outputs ? outputs.productFlow.toFixed(2) : ""}</dd></div>
        <div><dt>s43.z.H2O (mol frac)</dt><dd data-testid="eo-calc-s43-water">{outputs ? outputs.productWaterMolFrac.toPrecision(4) : ""}</dd></div>
        <div><dt>s43.T (K)</dt><dd data-testid="eo-calc-s43-temp">{outputs ? outputs.productTempK.toFixed(2) : ""}</dd></div>
        <div><dt>s18.F</dt><dd data-testid="eo-calc-s18-flow">{outputs ? outputs.loopFlow.toFixed(2) : ""}</dd></div>
        <div><dt>LOOP.y_inerts (mol frac)</dt><dd data-testid="eo-calc-loop-inerts">{outputs ? outputs.loopInertsMolFrac.toPrecision(5) : ""}</dd></div>
        <div><dt>s42.F</dt><dd data-testid="eo-calc-s42-flow">{outputs ? outputs.bottomsFlow.toFixed(2) : ""}</dd></div>
        <div><dt>s42.z.CH3OH (mol frac)</dt><dd data-testid="eo-calc-s42-meoh">{outputs ? outputs.bottomsMeohMolFrac.toPrecision(5) : ""}</dd></div>
        <div><dt>max residual</dt><dd data-testid="eo-calc-max-residual">{outputs ? outputs.maxResidual.toExponential(3) : ""}</dd></div>
      </dl>
      <p>Rating Mode (Fixed Equipment): T-402 jet flood <span data-testid="eo-rating-flood">{flood.toFixed(1)}</span> %</p>
      <p data-testid="eo-sol-halo" data-halo={halo}>SOL-T402-FLOOD halo: {halo}</p>
    </section>
  );
}
export default RealEoPanel;

// Slice 3 Track C (mirror): PhD Full EO Mode parity lives in the shell
// harness renderEOWorkbench: 46-stream / 31-unit tables from the live
// get_state payload, live DOF and Dulmage-Mendelsohn BLT blocks,
// ILL_CONDITIONED / TURNING_POINT_FOLD diagnostics, T-402 60-stage NRTL
// MESH controls, thermo/EOS/BIP model-parameter audit, FEHE pinch, and
// the locked Turton TAC objective (0.20 x C_BM_current_USD per year).
export const EO_PARITY_COUNTS = { streams: 46, units: 31, variables: 776, equations: 662, fixed: 114 } as const;
export const T402_MESH_DEFAULTS = { stages: 60, feedStage: 30 } as const;
