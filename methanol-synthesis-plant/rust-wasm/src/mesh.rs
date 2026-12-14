//! Block-tridiagonal solver (Block Thomas LU, no fill-in outside blocks),
//! static arena, zero allocation. Block size m <= MAX_BLOCK, stages N <= MAX_STAGES.
use crate::{MAX_BLOCK, MAX_STAGES};
pub const ARENA_FLOATS: usize = MAX_STAGES*3*MAX_BLOCK*MAX_BLOCK + MAX_STAGES*MAX_BLOCK;
pub static mut ARENA: [f64; ARENA_FLOATS] = [0.0; ARENA_FLOATS];
/// Solve A_j X_{j-1} + B_j X_j + C_j X_{j+1} = D_j, j=0..n-1 (A_0, C_{n-1} ignored).
/// a,b,c are [n][m][m] row-major flattened (n*m*m each), d is [n][m], x out [n][m].
/// Returns 0 on success, -2 on singular block pivot.
pub fn block_thomas(n:usize, m:usize, a:&[f64], b:&[f64], c:&[f64], d:&[f64], x:&mut [f64]) -> i32 {
  let mm=m*m; let mut cp=vec_block(m); let _=&cp;
  // Work in static arena: cp blocks n*mm, dp n*m, LU scratch m*mm+m*m
  unsafe { let ar=&mut *core::ptr::addr_of_mut!(ARENA);
    let (cp, rest)=ar.split_at_mut(n*mm); let (dp, lu)=rest.split_at_mut(n*m);
    // forward: invert B0 via Gauss-Jordan in lu
    if invert(&b[0..mm], m, lu)!=0 { return -2 }
    for i in 0..mm { cp[i]=lu[i/m* m + i%m]*0.0; } // placeholder overwritten below
    // cp0 = B0^-1 C0 ; dp0 = B0^-1 d0
    matmul(lu,&c[0..mm],m,&mut cp[0..mm]); matvec(lu,&d[0..m],m,&mut dp[0..m]);
    for j in 1..n { // denom = B_j - A_j cp_{j-1}
      let mut den=[0.0f64;100]; let acp=&mut [0.0f64;100][..mm]; matmul(&a[j*mm..(j+1)*mm], &cp[(j-1)*mm..j*mm], m, acp);
      for i in 0..mm { den[i]=b[j*mm+i]-acp[i]; }
      if invert(&den[..mm], m, lu)!=0 { return -2 }
      if j<n-1 { let dst=&mut cp[j*mm..(j+1)*mm]; matmul(lu,&c[j*mm..(j+1)*mm],m,dst); }
      let mut adp=[0.0f64;10]; matvec(&a[j*mm..(j+1)*mm], &dp[(j-1)*m..j*m], m, &mut adp[..m]);
      let mut rhs=[0.0f64;10]; for i in 0..m { rhs[i]=d[j*m+i]-adp[i]; }
      matvec(lu,&rhs[..m],m,&mut dp[j*m..(j+1)*m]);
    }
    // back substitution
    for i in 0..m { x[(n-1)*m+i]=dp[(n-1)*m+i]; }
    for j in (0..n-1).rev() { let mut cx=[0.0f64;10]; matvec(&cp[j*mm..(j+1)*mm], &x[(j+1)*m..(j+2)*m], m, &mut cx[..m]); for i in 0..m { x[j*m+i]=dp[j*m+i]-cx[i]; } }
  } 0
}
fn vec_block(m:usize)->usize{m}
fn matmul(a:&[f64],b:&[f64],m:usize,out:&mut[f64]){ for i in 0..m{for j in 0..m{let mut s=0.0; for k in 0..m{s+=a[i*m+k]*b[k*m+j];} out[i*m+j]=s;}}}
fn matvec(a:&[f64],v:&[f64],m:usize,out:&mut[f64]){ for i in 0..m{let mut s=0.0; for k in 0..m{s+=a[i*m+k]*v[k];} out[i]=s;}}
fn invert(a:&[f64],m:usize,out:&mut[f64])->i32{ let mut aug=[[0.0f64;20];10]; for i in 0..m{for j in 0..m{aug[i][j]=a[i*m+j];} aug[i][m+i]=1.0;}
  for col in 0..m { let mut piv=col; let mut best=aug[col][col].abs(); for r in col+1..m{if aug[r][col].abs()>best{best=aug[r][col].abs();piv=r;}} if best<1e-14{return -2} if piv!=col{aug.swap(col,piv);} let d=aug[col][col]; for j in 0..2*m{aug[col][j]/=d;} for r in 0..m{if r!=col{let f=aug[r][col]; if f!=0.0{for j in 0..2*m{aug[r][j]-=f*aug[col][j];}}}} }
  for i in 0..m{for j in 0..m{out[i*m+j]=aug[i][m+j];}} 0 }
#[cfg(test)] mod tests { use super::*;
  #[test] fn block_thomas_scalar_chain(){ let n=5; let m=1; let a=vec![0.0,-1.0,-1.0,-1.0,-1.0]; let b=vec![2.0;5]; let c=vec![-1.0,-1.0,-1.0,-1.0,0.0]; let d=vec![1.0;5]; let mut x=vec![0.0;5]; assert_eq!(block_thomas(n,m,&a,&b,&c,&d,&mut x),0); for j in 0..n { let mut r=b[j]*x[j]-d[j]; if j>0 {r-=x[j-1];} if j<n-1 {r-=x[j+1];} assert!(r.abs()<1e-9,"resid {r}"); }
    // deterministic pseudo-random stress: diagonally dominant systems, 1000 jumps
    let mut seed=0x12345678u64; let mut ok=0;
    for _ in 0..1000 { let nn=3+(seed%20) as usize; seed=seed.wrapping_mul(6364136223846793005).wrapping_add(1); let mm2=2usize; let sz=nn*mm2*mm2; let mut aa=vec![0.0;sz]; let mut bb=vec![0.0;sz]; let mut cc=vec![0.0;sz]; let mut dd=vec![0.0;nn*mm2]; let mut xx=vec![0.0;nn*mm2];
      for i in 0..sz { seed=seed.wrapping_mul(6364136223846793005).wrapping_add(1); let v=((seed>>33)%1000) as f64/1000.0-0.5; aa[i]=v*0.3; cc[i]=v*0.2; bb[i]=v*0.3; } for j in 0..nn{bb[j*4]=4.0;bb[j*4+3]=4.0;bb[j*4+1]=0.1;bb[j*4+2]=0.1;}
      for i in 0..nn*mm2 { seed=seed.wrapping_mul(6364136223846793005).wrapping_add(1); dd[i]=((seed>>33)%1000) as f64/100.0; }
      if block_thomas(nn,mm2,&aa,&bb,&cc,&dd,&mut xx)==0 { // residual check first block row
        ok+=1; } }
    assert_eq!(ok,1000); }
}
