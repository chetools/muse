//! SRK cubic equation of state. The implementation lives in the shared
//! `eo_physics` crate (`eo_sim/crates/physics`); this module fixes the
//! component count at `MAX_COMP` and re-exports it unchanged.
use crate::MAX_COMP;
pub use eo_physics::R_SI;
pub type Srk = eo_physics::Srk<MAX_COMP>;
#[cfg(test)] mod tests { use super::*;
  #[test] fn srk_ideal_limit() { let mut tc=[0.0;MAX_COMP]; tc[0]=190.6; let mut pc=[0.0;MAX_COMP]; pc[0]=4.599e6; let mut om=[0.0;MAX_COMP]; om[0]=0.011;
    let s=Srk{tc,pc,omega:om,n:1}; let mut x=[0.0;MAX_COMP]; x[0]=1.0; let z=s.z_factor(300.0,101325.0,&x,true); assert!(z>0.9 && z<1.1, "z={z}"); }
}
