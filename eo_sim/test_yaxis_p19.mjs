import assert from "node:assert";
import {computeYAxisDomain, flatBadgeText} from "./web/js/yaxis.js";
let n=0; const t=(name,fn)=>{fn();n++;console.log(`ok ${n} - ${name}`);};
// 1 SI 0 floor (non-tight, non-negative MW values)
t("SI 0 floor",()=>{const d=computeYAxisDomain([10,20,30],{unit:"MW"});assert.strictEqual(d.lo,0);assert.ok(d.hi>=30);});
// 2 fraction clamp [0,1]
t("fraction clamp [0,1]",()=>{const d=computeYAxisDomain([0.2,0.8],{unit:"dimensionless"});assert.ok(d.lo>=0&&d.hi<=1);assert.strictEqual(d.lo,0);assert.strictEqual(d.hi,1);});
// 3 fraction near 1 tight shows (1-z) zoom, still clamped
t("[0,1] tight near 1 (1-z)",()=>{const d=computeYAxisDomain([0.998,0.999],{unit:"dimensionless",tight:true});assert.ok(d.hi<=1&&d.lo>=0&&d.lo>0.9&&d.span<0.1);});
// 4 temperature flat +-1 K floor (2 K span)
t("K flat +-1K floor",()=>{const d=computeYAxisDomain([300,300],{unit:"K",tight:true});assert.strictEqual(d.flat,true);assert.ok(Math.abs(d.span-2)<1e-9, String(d.span));assert.strictEqual(d.lo,299);assert.strictEqual(d.hi,301);});
// 5 unbounded flat +-1%
t("unbounded flat +-1%",()=>{const d=computeYAxisDomain([100,100],{unit:"$/t",tight:true});assert.strictEqual(d.flat,true);assert.strictEqual(d.lo,99);assert.strictEqual(d.hi,101);assert.ok(flatBadgeText(d,"$/t").includes("flat"));});
// 6 unbounded negative range is padded, not floored at 0
t("unbounded negative",()=>{const d=computeYAxisDomain([-50,50],{unit:"$/t",tight:true});assert.ok(d.lo<=-50&&d.hi>=50&&d.lo>-70);});
// 7 five-tick alignment
t("5-tick align",()=>{const d=computeYAxisDomain([3,17,42],{unit:"MW",tight:true});assert.strictEqual(d.ticks.length,5);assert.strictEqual(d.ticks[0],d.lo);assert.ok(Math.abs(d.ticks[4]-d.hi)<1e-9);const s=d.ticks[1]-d.ticks[0];for(let i=1;i<5;i++)assert.ok(Math.abs((d.ticks[i]-d.ticks[i-1])-s)<1e-9);});
// 8 tight vs non-tight
t("tight toggle narrows",()=>{const a=computeYAxisDomain([98,100,102],{unit:"MW"});const b=computeYAxisDomain([98,100,102],{unit:"MW",tight:true});assert.strictEqual(a.lo,0);assert.ok(b.lo>0&&b.span<a.span);});
console.log(`p19_unit PASS ${n} tests`);
