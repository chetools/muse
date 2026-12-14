//! SRK cubic equation of state on fixed-size arrays (zero allocation).
//! Z^3 - Z^2 + (A - B - B^2) Z - A B = 0; largest root = vapour, smallest = liquid.
use crate::MAX_COMP;
pub struct Srk { pub tc:[f64;MAX_COMP], pub pc:[f64;MAX_COMP], pub omega:[f64;MAX_COMP], pub n:usize }
pub const R_SI: f64 = 8.314462618; // J/(mol K)
impl Srk {
  pub fn z_factor(&self, t:f64, p:f64, x:&[f64;MAX_COMP], vapour:bool) -> f64 {
    let mut a_mix=0.0; let mut b_mix=0.0; let mut ai=[0.0;MAX_COMP];
    for i in 0..self.n { let tr=t/self.tc[i]; let m=0.480+1.574*self.omega[i]-0.176*self.omega[i]*self.omega[i];
      let alpha=(1.0+m*(1.0-tr.sqrt())).powi(2); ai[i]=0.42748*(R_SI*self.tc[i]).powi(2)/self.pc[i]*alpha;
      b_mix+=x[i]*0.08664*R_SI*self.tc[i]/self.pc[i]; }
    for i in 0..self.n { for j in 0..self.n { a_mix+=x[i]*x[j]*(ai[i]*ai[j]).sqrt(); } }
    let a=a_mix*p/(R_SI*t).powi(2); let b=b_mix*p/(R_SI*t);
    // solve cubic via scanning + Newton on real roots
    let f=|z:f64| z.powi(3)-z.powi(2)+(a-b-b*b)*z-a*b;
    let mut roots=[f64::NAN;3]; let mut nr=0; let mut prev_z=0.0; let mut prev_f=f(0.0);
    for k in 1..=2000 { let z=k as f64*0.002; let fz=f(z); if prev_f*fz<=0.0 && (fz-prev_f).abs()>0.0 { let mut lo=prev_z; let mut hi=z; for _ in 0..80 { let mid=0.5*(lo+hi); if f(lo)*f(mid)<=0.0 {hi=mid} else {lo=mid} } roots[nr]=0.5*(lo+hi); nr+=1; if nr==3 {break} } prev_z=z; prev_f=fz; }
    if nr==0 { return f64::NAN } if vapour { roots[..nr].iter().cloned().fold(f64::MIN_POSITIVE, f64::max) } else { roots[..nr].iter().cloned().fold(f64::MAX, f64::min) }
  }
}
#[cfg(test)] mod tests { use super::*;
  #[test] fn srk_ideal_limit() { let mut tc=[0.0;MAX_COMP]; tc[0]=190.6; let mut pc=[0.0;MAX_COMP]; pc[0]=4.599e6; let mut om=[0.0;MAX_COMP]; om[0]=0.011;
    let s=Srk{tc,pc,omega:om,n:1}; let mut x=[0.0;MAX_COMP]; x[0]=1.0; let z=s.z_factor(300.0,101325.0,&x,true); assert!(z>0.9 && z<1.1, "z={z}"); }
}
