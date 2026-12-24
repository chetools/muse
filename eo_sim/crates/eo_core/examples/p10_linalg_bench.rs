use std::time::Instant;
fn main() {
    let n = 662usize;
    // sparse-ish jac: each row 40 nonzeros in a band + border
    let mut jac = vec![vec![0.0; n]; n];
    let mut s = 12345u64;
    let mut rnd = move || { s = s.wrapping_mul(6364136223846793005).wrapping_add(1); ((s >> 33) as f64) / 2147483648.0 - 1.0 };
    for i in 0..n {
        for k in 0..40 {
            let j = (i + k * 7) % n;
            jac[i][j] = rnd();
        }
        jac[i][i] += 2.0;
    }
    let neg: Vec<f64> = (0..n).map(|_| rnd()).collect();
    let t0 = Instant::now();
    let mut acc = 0.0;
    for _ in 0..20 {
        let normal = eo_core::linalg::LmNormal::build(&jac, &neg, None).unwrap();
        acc += normal.solve(1e-5).unwrap()[0];
    }
    println!("LmNormal build+solve x20: {:.1} ms acc={acc}", t0.elapsed().as_secs_f64()*1e3);
    let normal = eo_core::linalg::LmNormal::build(&jac, &neg, None).unwrap();
    let t0 = Instant::now();
    for _ in 0..20 { acc += normal.solve(1e-5).unwrap()[0]; }
    println!("LmNormal solve x20: {:.1} ms acc={acc}", t0.elapsed().as_secs_f64()*1e3);
    let t0 = Instant::now();
    for _ in 0..20 { acc += eo_core::linalg::solve_dense(&jac, &neg).unwrap()[0]; }
    println!("solve_dense x20: {:.1} ms acc={acc}", t0.elapsed().as_secs_f64()*1e3);
}
