import { gridForAttempt } from "./grid";
// Cancellable WebWorker bridge: monotonic requestId, one AbortController
// per request, superseded requests are aborted, nominal results cached.
export interface SolverRequest { cmd: string; [k: string]: unknown; }
export class SolverBridge {
  private worker: Worker; private seq = 0; private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void; ctl: AbortController }>();
  private cache = new Map<string, unknown>();
  constructor(worker: Worker) { this.worker = worker; this.worker.onmessage = (ev: MessageEvent) => { const { requestId, ok, response, error } = ev.data || {}; const p = this.pending.get(requestId); if (!p) return; this.pending.delete(requestId); ok ? p.resolve(response) : p.reject(new Error(error)); }; }
  get nextRequestId(): number { return this.seq; }
  cancelAll(): void { for (const [, p] of this.pending) p.ctl.abort(); this.pending.clear(); }
  async solve(req: SolverRequest, opts: { nominal?: boolean; signal?: AbortSignal } = {}): Promise<any> {
    const key = JSON.stringify(req);
    if (opts.nominal && this.cache.has(key)) return this.cache.get(key);
    this.cancelAll();
    const requestId = ++this.seq; const ctl = new AbortController();
    if (opts.signal) opts.signal.addEventListener("abort", () => ctl.abort(), { once: true });
    const out = await new Promise((resolve, reject) => { this.pending.set(requestId, { resolve, reject, ctl }); ctl.signal.addEventListener("abort", () => { this.pending.delete(requestId); reject(new DOMException("Aborted", "AbortError")); }, { once: true }); this.worker.postMessage({ requestId, ...req }); });
    if (opts.nominal) this.cache.set(key, out);
    return out;
  }
  async sweepWithGridEscalation(req: SolverRequest): Promise<any> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) { try { return await this.solve({ ...req, grid_n: gridForAttempt(attempt) }); } catch (e) { lastErr = e; } }
    throw lastErr;
  }
}
export function createSolverBridge(): SolverBridge { return new SolverBridge(new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" })); }
