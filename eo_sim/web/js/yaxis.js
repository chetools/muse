// P19: smart/tight Y-axis domain.
// Definitions: values are finite numbers in SI units; unit is the SI unit
// string (for example "K" for kelvin, "MW" for megawatt); tight is a
// boolean selecting the zoomed domain; a fraction value lies in [0,1].
// Returns {lo,hi,step,ticks,flat,delta,span} where lo/hi are domain ends,
// ticks is exactly 5 equally spaced values from lo to hi, flat is true
// when max-min is zero, delta is max-min, span is hi-lo.
export function computeYAxisDomain(values, opts = {}) {
  const vals = (values||[]).filter(Number.isFinite);
  const unit = String(opts.unit||"");
  const tight = !!opts.tight;
  const isFraction = !!opts.isFraction || vals.length>0 && vals.every(v=>v>=0&&v<=1) && (unit===""||unit==="dimensionless"||unit==="-"||/fraction/i.test(unit));
  if (!vals.length) return {lo:0,hi:1,step:0.25,ticks:[0,0.25,0.5,0.75,1],flat:true,delta:0,span:1};
  let dMin=Math.min(...vals), dMax=Math.max(...vals);
  const delta=dMax-dMin, flat=delta===0;
  const isTemp=/^K$|kelvin|degC|°C/i.test(unit);
  if (flat) {
    let half;
    if (isTemp) half=1; // +-1 K floor, 2 K span
    else if (isFraction) half=0.005;
    else half=Math.max(Math.abs(dMin)*0.01, 1e-6); // +-1% unbounded
    let lo=dMin-half, hi=dMax+half;
    if (!tight && dMin>=0 && !isFraction) lo=0, hi=Math.max(hi, dMax+half);
    // For flat non-tight non-negative, keep 0 floor but preserve tick alignment by using hi as top
    if (isFraction){ lo=Math.max(0,lo); hi=Math.min(1,hi); if(hi-lo<1e-12){lo=Math.max(0,hi-0.01);} }
    if (!tight && dMin>=0 && !isFraction){ lo=0; }
    const step=(hi-lo)/4;
    return {lo,hi,step,ticks:Array.from({length:5},(_,i)=>lo+step*i),flat,delta,span:hi-lo};
  }
  let lo,hi;
  if (tight){ const pad=delta*0.08; lo=dMin-pad; hi=dMax+pad; }
  else if (dMin>=0 && !isFraction){ lo=0; hi=dMax+delta*0.08; }
  else { const pad=delta*0.08; lo=dMin-pad; hi=dMax+pad; }
  if (isFraction && !tight){ lo=0; hi=1; }
  if (isFraction && tight){ lo=Math.max(0,lo); hi=Math.min(1,hi); }
  if (!tight && dMin>=0) lo=Math.min(lo,0), lo=Math.max(0, lo===0?0:lo), lo = dMin>=0?0:lo;
  if (isTemp && hi-lo<2){ const mid=(dMin+dMax)/2; lo=mid-1; hi=mid+1; }
  // 5-tick nice alignment
  let stepRaw=(hi-lo)/4, mag=Math.pow(10,Math.floor(Math.log10(stepRaw))), norm=stepRaw/mag;
  let nice= norm<=1?1:norm<=2?2:norm<=3?2.5:norm<=5?5:10;
  let step=nice*mag;
  let aLo=Math.floor(lo/step)*step, aHi=aLo+4*step;
  while(aHi<dMax){aLo+=step;aHi+=step;}
  while(aLo>dMin && !tight && dMin>=0 && aLo>0){ /* keep */ break; }
  if (!tight && dMin>=0 && !isFraction){ aLo=0; aHi=4*step; while(aHi<dMax){step*= (step*4<dMax?2:1); aHi=4*step; if(step>1e12)break;} }
  if (isFraction){ if(aLo<0)aLo=0; if(aHi>1){aHi=1;aLo=1-4*step;} if(!tight){aLo=0;aHi=1;step=0.25;} }
  lo=aLo; hi=aHi;
  // clean floating errors
  const clean=x=>Number(x.toPrecision(12));
  lo=clean(lo);hi=clean(hi);step=clean((hi-lo)/4);
  return {lo,hi,step,ticks:Array.from({length:5},(_,i)=>clean(lo+step*i)),flat,delta,span:clean(hi-lo)};
}
export function flatBadgeText(domain, unit=""){ return domain&&domain.flat?`Δ 0 ${unit} (flat)`.replace(/\s+/g," ").trim():""; }
if (typeof globalThis!=="undefined") globalThis.computeYAxisDomain=computeYAxisDomain;
