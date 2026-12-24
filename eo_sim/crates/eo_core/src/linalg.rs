//! Dense linear solve by Gaussian elimination with partial pivoting,
//! on a flat row-major buffer so the full-plant Jacobian (424 free
//! variables) factors in milliseconds. Returns `None` on a singular or
//! non-finite system; never panics, no unchecked indexing.

/// Solve `a x = b` for square `a`. `None` when a pivot falls below
/// `1e-12` of the largest matrix entry, or any entry is non-finite.
pub fn solve_dense(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
    let t0 = crate::solver::profile_now_ms();
    let out = solve_dense_inner(a, b);
    let ms = crate::solver::profile_now_ms() - t0;
    crate::solver::profile_add(|p| {
        p.linear_solves += 1;
        p.linear_ms += ms;
    });
    out
}

fn solve_dense_inner(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
    let n = b.len();
    if a.len() != n || n == 0 {
        return None;
    }
    let mut scale = 0.0f64;
    // Flat augmented matrix, row stride n + 1.
    let stride = n + 1;
    let mut m: Vec<f64> = Vec::with_capacity(n * stride);
    for (row, &bv) in a.iter().zip(b.iter()) {
        if row.len() != n || !bv.is_finite() {
            return None;
        }
        for &v in row {
            if !v.is_finite() {
                return None;
            }
            scale = scale.max(v.abs());
            m.push(v);
        }
        m.push(bv);
    }
    if scale == 0.0 {
        return None;
    }
    let tol = 1e-12 * scale;
    for col in 0..n {
        // Partial pivot: largest |m[r][col]| for r >= col.
        let mut pivot_row = col;
        let mut pivot_abs = 0.0f64;
        for (r, row) in m.chunks_exact(stride).enumerate().skip(col) {
            if let Some(&v) = row.get(col) {
                if v.abs() > pivot_abs {
                    pivot_abs = v.abs();
                    pivot_row = r;
                }
            }
        }
        if pivot_abs < tol {
            return None;
        }
        if pivot_row != col {
            let (head, tail) = m.split_at_mut(pivot_row * stride);
            if let (Some(row_a), Some(row_b)) = (
                head.chunks_exact_mut(stride).nth(col),
                tail.chunks_exact_mut(stride).next(),
            ) {
                row_a.swap_with_slice(row_b);
            }
        }
        // Eliminate below the pivot. Split off the pivot row so the
        // inner loop is a slice zip (bounds-check free).
        let (head, tail) = m.split_at_mut((col + 1) * stride);
        let pivot_row_slice: &[f64] = match head.chunks_exact(stride).nth(col) {
            Some(row) => row,
            None => return None,
        };
        let pivot = match pivot_row_slice.get(col) {
            Some(&v) => v,
            None => return None,
        };
        if pivot.abs() < tol {
            return None;
        }
        for row in tail.chunks_exact_mut(stride) {
            let factor = match row.get(col) {
                Some(&v) => v / pivot,
                None => 0.0,
            };
            if factor != 0.0 {
                for (dst, &src) in row
                    .iter_mut()
                    .skip(col)
                    .zip(pivot_row_slice.iter().skip(col))
                {
                    *dst -= factor * src;
                }
            }
        }
    }
    // Back-substitution.
    let mut x: Vec<f64> = vec![0.0; n];
    for r in (0..n).rev() {
        let row: &[f64] = match m.chunks_exact(stride).nth(r) {
            Some(row) => row,
            None => return None,
        };
        let mut sum = match row.get(n) {
            Some(&v) => v,
            None => 0.0,
        };
        for (coef, &xv) in row.iter().skip(r + 1).take(n - r - 1).zip(
            x.iter().skip(r + 1),
        ) {
            sum -= coef * xv;
        }
        let diag = match row.get(r) {
            Some(&v) => v,
            None => 0.0,
        };
        if diag.abs() < tol {
            return None;
        }
        if let Some(slot) = x.get_mut(r) {
            *slot = sum / diag;
        }
    }
    for &v in &x {
        if !v.is_finite() {
            return None;
        }
    }
    Some(x)
}

/// Least-squares solve `min ||a x - b||` by modified Gram–Schmidt QR on
/// flat column-major storage. Used for Levenberg–Marquardt damped
/// Newton steps, where `a` is the Jacobian stacked over a diagonal
/// damping block, so `a` has full column rank. Returns `None` on a
/// degenerate column or non-finite input; never panics.
pub fn solve_least_squares(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
    let rows = a.len();
    if rows == 0 || b.len() != rows {
        return None;
    }
    let cols = match a.first() {
        Some(row) => row.len(),
        None => return None,
    };
    if cols == 0 || rows < cols {
        return None;
    }
    for &v in b {
        if !v.is_finite() {
            return None;
        }
    }
    // q holds the working columns, column-major: column c is
    // q[c*rows .. (c+1)*rows].
    let mut q: Vec<f64> = vec![0.0; rows * cols];
    for (r, row) in a.iter().enumerate() {
        if row.len() != cols {
            return None;
        }
        for (c, &v) in row.iter().enumerate() {
            if !v.is_finite() {
                return None;
            }
            if let Some(slot) = q.get_mut(c * rows + r) {
                *slot = v;
            }
        }
    }
    let mut r_mat: Vec<f64> = vec![0.0; cols * cols];
    for j in 0..cols {
        let norm = match q.get(j * rows..(j + 1) * rows) {
            Some(column) => column.iter().map(|v| v * v).sum::<f64>().sqrt(),
            None => 0.0,
        };
        if !(norm > 0.0) || !norm.is_finite() {
            return None;
        }
        if let Some(slot) = r_mat.get_mut(j * cols + j) {
            *slot = norm;
        }
        if let Some(column) = q.get_mut(j * rows..(j + 1) * rows) {
            for v in column.iter_mut() {
                *v /= norm;
            }
        }
        for k in (j + 1)..cols {
            // Split q so column j (read) and column k (write) coexist.
            let (head, tail) = q.split_at_mut(k * rows);
            let qj: &[f64] = match head.get(j * rows..(j + 1) * rows) {
                Some(column) => column,
                None => return None,
            };
            let qk: &mut [f64] = match tail.get_mut(..rows) {
                Some(column) => column,
                None => return None,
            };
            let dot: f64 = qj.iter().zip(qk.iter()).map(|(x, y)| x * y).sum();
            if let Some(slot) = r_mat.get_mut(j * cols + k) {
                *slot = dot;
            }
            for (v, &qv) in qk.iter_mut().zip(qj.iter()) {
                *v -= dot * qv;
            }
        }
    }
    // y = Q^T b, then back-substitution R x = y.
    let mut y: Vec<f64> = vec![0.0; cols];
    for j in 0..cols {
        let dot: f64 = match q.get(j * rows..(j + 1) * rows) {
            Some(column) => column.iter().zip(b.iter()).map(|(x, bv)| x * bv).sum(),
            None => 0.0,
        };
        if let Some(slot) = y.get_mut(j) {
            *slot = dot;
        }
    }
    let mut x: Vec<f64> = vec![0.0; cols];
    for j in (0..cols).rev() {
        let mut sum = match y.get(j) {
            Some(&v) => v,
            None => 0.0,
        };
        for k in (j + 1)..cols {
            let coef = match r_mat.get(j * cols + k) {
                Some(&v) => v,
                None => 0.0,
            };
            let xv = match x.get(k) {
                Some(&v) => v,
                None => 0.0,
            };
            sum -= coef * xv;
        }
        let diag = match r_mat.get(j * cols + j) {
            Some(&v) => v,
            None => 0.0,
        };
        if !(diag.abs() > 0.0) {
            return None;
        }
        if let Some(slot) = x.get_mut(j) {
            *slot = sum / diag;
        }
    }
    for &v in &x {
        if !v.is_finite() {
            return None;
        }
    }
    Some(x)
}

/// Levenberg-Marquardt step by normal equations with Cholesky
/// factorisation: solves `(J^T J + mu_rel diag(||J_:,j||^2)) d =
/// J^T neg`, the diagonal PTC/LM regularisation of Phase 3. The
/// normal matrix is built once per call on flat storage; `gauge_col`
/// adds a heavy diagonal anchor holding that step at zero. Returns
/// `None` when the damped normal matrix is not positive definite
/// even after diagonal jitter, or on non-finite input.
/// Levenberg-Marquardt normal matrix `J^T J` and right side
/// `J^T neg`, assembled once so a damping grid reuses it (Phase 3:
/// at full-plant size the assembly and factorisation dominate the
/// Newton iteration, and the grid must not rebuild either).
pub struct LmNormal {
    normal: Vec<f64>,
    rhs: Vec<f64>,
    cols: usize,
    max_diag: f64,
    gauge_col: Option<usize>,
}

impl LmNormal {
    pub fn build(
        jac: &[Vec<f64>],
        neg: &[f64],
        gauge_col: Option<usize>,
    ) -> Option<LmNormal> {
        let t0 = crate::solver::profile_now_ms();
        let out = Self::build_inner(jac, neg, gauge_col);
        let ms = crate::solver::profile_now_ms() - t0;
        crate::solver::profile_add(|p| {
            p.linear_solves += 1;
            p.linear_ms += ms;
        });
        out
    }

    fn build_inner(
        jac: &[Vec<f64>],
        neg: &[f64],
        gauge_col: Option<usize>,
    ) -> Option<LmNormal> {
        let rows = jac.len();
        let cols = match jac.first() {
            Some(row) => row.len(),
            None => return None,
        };
        if cols == 0 || rows != neg.len() {
            return None;
        }
        let mut normal: Vec<f64> = vec![0.0; cols * cols];
        let mut rhs: Vec<f64> = vec![0.0; cols];
        for (row, &neg_r) in jac.iter().zip(neg.iter()) {
            if row.len() != cols || !neg_r.is_finite() {
                return None;
            }
            // Sparse assembly (P10): iterate only nonzero entries;
            // the plant Jacobian is mostly zeros outside the stage
            // block, and the dense inner loop dominated LM builds.
            let nnz: Vec<(usize, f64)> = row
                .iter()
                .enumerate()
                .filter(|(_, &v)| v != 0.0)
                .map(|(i, &v)| (i, v))
                .collect();
            for &(i, ji) in &nnz {
                if !ji.is_finite() {
                    return None;
                }
                if let Some(slot) = rhs.get_mut(i) {
                    *slot += ji * neg_r;
                }
                for &(j, jj) in &nnz {
                    if j < i {
                        continue;
                    }
                    if let Some(slot) = normal.get_mut(i * cols + j) {
                        *slot += ji * jj;
                    }
                }
            }
        }
        // Mirror the upper triangle.
        for i in 0..cols {
            for j in (i + 1)..cols {
                let v = match normal.get(i * cols + j) {
                    Some(v) => *v,
                    None => return None,
                };
                if let Some(slot) = normal.get_mut(j * cols + i) {
                    *slot = v;
                }
            }
        }
        let mut max_diag = 0.0f64;
        for i in 0..cols {
            if let Some(&diag) = normal.get(i * cols + i) {
                max_diag = max_diag.max(diag);
            }
        }
        Some(LmNormal {
            normal,
            rhs,
            cols,
            max_diag,
            gauge_col,
        })
    }

    /// LM step at relative damping `mu_rel` (Marquardt diagonal
    /// scaling), by Cholesky factorisation with jitter retries.
    pub fn solve(&self, mu_rel: f64) -> Option<Vec<f64>> {
        let t0 = crate::solver::profile_now_ms();
        let out = self.solve_inner(mu_rel);
        let ms = crate::solver::profile_now_ms() - t0;
        crate::solver::profile_add(|p| {
            p.linear_solves += 1;
            p.linear_ms += ms;
        });
        out
    }

    fn solve_inner(&self, mu_rel: f64) -> Option<Vec<f64>> {
        let cols = self.cols;
        let mut base = self.normal.clone();
        for i in 0..cols {
            if let Some(slot) = base.get_mut(i * cols + i) {
                *slot = *slot * (1.0 + mu_rel) + mu_rel * 1e-12;
            }
        }
        if let Some(col) = self.gauge_col {
            if col < cols {
                if let Some(slot) = base.get_mut(col * cols + col) {
                    *slot += 1e12 * self.max_diag.max(1.0);
                }
            }
        }
        let mut jitter = 0.0f64;
        for _ in 0..6 {
            let mut a = base.clone();
            if jitter > 0.0 {
                for i in 0..cols {
                    if let Some(slot) = a.get_mut(i * cols + i) {
                        *slot += jitter * self.max_diag.max(1.0);
                    }
                }
            }
            if cholesky_factor(&mut a, cols) {
                return cholesky_solve(&a, cols, &self.rhs);
            }
            jitter = if jitter == 0.0 { 1e-12 } else { jitter * 100.0 };
        }
        None
    }
}

/// In-place lower Cholesky factorisation of a flat row-major
/// symmetric matrix. `false` when a pivot is not positive.
fn cholesky_factor(a: &mut [f64], n: usize) -> bool {
    for j in 0..n {
        // Diagonal pivot: a[j][j] - sum_k a[j][k]^2.
        let (head, tail) = a.split_at_mut((j + 1) * n);
        let row_j: &[f64] = match head.chunks_exact(n).nth(j) {
            Some(row) => row,
            None => return false,
        };
        let mut diag = match row_j.get(j) {
            Some(v) => *v,
            None => return false,
        };
        let row_j_head0: &[f64] = match row_j.get(..j) { Some(h) => h, None => return false };
        diag -= dot(row_j_head0, row_j_head0);
        if !(diag > 0.0) || !diag.is_finite() {
            return false;
        }
        let ljj = diag.sqrt();
        // Column below the pivot, using the already-factored part of
        // row j (borrowed from `head`, disjoint from `tail`).
        let row_j_head: &[f64] = match row_j.get(..j) {
            Some(head) => head,
            None => return false,
        };
        for row_i in tail.chunks_exact_mut(n) {
            let mut sum = match row_i.get(j) {
                Some(v) => *v,
                None => return false,
            };
            let row_i_head: &[f64] = match row_i.get(..j) { Some(h) => h, None => return false };
            sum -= dot(row_i_head, row_j_head);
            if let Some(slot) = row_i.get_mut(j) {
                *slot = sum / ljj;
            }
        }
        if let Some(slot) = head
            .chunks_exact_mut(n)
            .nth(j)
            .and_then(|row| row.get_mut(j))
        {
            *slot = ljj;
        }
    }
    true
}

/// Dot product with four partial sums so the compiler can vectorise
/// the reduction.
fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s0 = 0.0f64;
    let mut s1 = 0.0f64;
    let mut s2 = 0.0f64;
    let mut s3 = 0.0f64;
    let mut a_chunks = a.chunks_exact(4);
    let mut b_chunks = b.chunks_exact(4);
    for (ac, bc) in a_chunks.by_ref().zip(b_chunks.by_ref()) {
        if let ([a0, a1, a2, a3], [b0, b1, b2, b3]) = (ac, bc) {
            s0 += a0 * b0;
            s1 += a1 * b1;
            s2 += a2 * b2;
            s3 += a3 * b3;
        }
    }
    let mut total = (s0 + s1) + (s2 + s3);
    for (x, y) in a_chunks.remainder().iter().zip(b_chunks.remainder().iter()) {
        total += x * y;
    }
    total
}

fn cholesky_solve(a: &[f64], n: usize, rhs: &[f64]) -> Option<Vec<f64>> {
    let mut y: Vec<f64> = vec![0.0; n];
    for (i, row) in a.chunks_exact(n).enumerate() {
        let mut sum = match rhs.get(i) {
            Some(v) => *v,
            None => return None,
        };
        for (lik, yk) in row.iter().take(i).zip(y.iter()) {
            sum -= lik * yk;
        }
        let lii = match row.get(i) {
            Some(v) => *v,
            None => return None,
        };
        if let Some(slot) = y.get_mut(i) {
            *slot = sum / lii;
        }
    }
    let mut x: Vec<f64> = vec![0.0; n];
    for i in (0..n).rev() {
        let mut sum = match y.get(i) {
            Some(v) => *v,
            None => return None,
        };
        for (k, row) in a.chunks_exact(n).enumerate().skip(i + 1) {
            let lki = match row.get(i) {
                Some(v) => *v,
                None => return None,
            };
            let xk = match x.get(k) {
                Some(v) => *v,
                None => return None,
            };
            sum -= lki * xk;
        }
        let lii = match a.get(i * n + i) {
            Some(v) => *v,
            None => return None,
        };
        if let Some(slot) = x.get_mut(i) {
            *slot = sum / lii;
        }
    }
    for &v in &x {
        if !v.is_finite() {
            return None;
        }
    }
    Some(x)
}

/// Bordered banded LU factorisation (P10): for a square matrix whose
/// significant entries lie within `bandwidth` of the diagonal except
/// for a small set of border rows/columns (the T-402 stage block:
/// stage rows couple to neighbouring stages inside the band, while
/// reflux and stream coupling columns form the border). Entries
/// outside the band below `1e-11` of their row scale are dropped
/// (the Murphree vapour coupling decays by `1 - efficiency` per
/// stage, so the dropped tail is far below Newton tolerance; the
/// caller always verifies the exact residual). The banded core is
/// factored by LU with partial pivoting in `O(n * bandwidth^2)`;
/// the border is handled by a dense Schur complement. Returns
/// `None` (dense fallback) when the border is large, the core is
/// singular, or the input is non-finite.
pub struct BorderedBandedLu {
    n: usize,
    bandwidth: usize,
    core: Vec<usize>,
    border: Vec<usize>,
    /// Banded LU factors of the core, flat row-major `core_n^2`
    /// (only the band window is touched during factor/solve).
    lu: Vec<f64>,
    piv: Vec<usize>,
    /// `W = B^-1 C` (core x border), flat row-major.
    w: Vec<f64>,
    /// Border-to-core coupling `D` (border x core), flat row-major.
    d: Vec<f64>,
    /// Schur complement `S = E - D W` (border x border).
    schur: Vec<Vec<f64>>,
}

fn at(m: &[Vec<f64>], i: usize, j: usize) -> f64 {
    match m.get(i).and_then(|row| row.get(j)) {
        Some(v) => *v,
        None => 0.0,
    }
}

pub fn factor_bordered_banded(
    a: &[Vec<f64>],
    bandwidth: usize,
) -> Option<BorderedBandedLu> {
    let t0 = crate::solver::profile_now_ms();
    let out = factor_bordered_banded_inner(a, bandwidth);
    let ms = crate::solver::profile_now_ms() - t0;
    crate::solver::profile_add(|p| {
        p.linear_solves += 1;
        p.linear_ms += ms;
    });
    out
}

fn factor_bordered_banded_inner(
    a: &[Vec<f64>],
    bandwidth: usize,
) -> Option<BorderedBandedLu> {
    let n = a.len();
    if n == 0 || bandwidth == 0 || bandwidth >= n {
        return None;
    }
    for row in a {
        if row.len() != n {
            return None;
        }
        for &v in row {
            if !v.is_finite() {
                return None;
            }
        }
    }
    // Border set: greedy vertex cover of the significant
    // out-of-band entries, so the core-core submatrix is banded
    // while core-border and border-core coupling stays exact in
    // the Schur complement. A dense border column (reflux, feed)
    // therefore borders only itself, not every row it touches.
    let mut adjacency: Vec<Vec<usize>> = vec![Vec::new(); n];
    for i in 0..n {
        let row_scale = (0..n).fold(0.0f64, |acc, j| acc.max(at(a, i, j).abs()));
        if row_scale == 0.0 {
            return None;
        }
        for j in 0..n {
            if i.abs_diff(j) > bandwidth && at(a, i, j).abs() > 1e-11 * row_scale {
                if let Some(list) = adjacency.get_mut(i) {
                    if !list.contains(&j) {
                        list.push(j);
                    }
                }
                if let Some(list) = adjacency.get_mut(j) {
                    if !list.contains(&i) {
                        list.push(i);
                    }
                }
            }
        }
    }
    let mut is_border = vec![false; n];
    loop {
        // Core vertex with the most core neighbours in the
        // out-of-band graph; none means the core is banded.
        let mut best: Option<(usize, usize)> = None;
        for i in 0..n {
            if matches!(is_border.get(i), Some(true)) {
                continue;
            }
            let degree = match adjacency.get(i) {
                Some(list) => list
                    .iter()
                    .filter(|&&j| !matches!(is_border.get(j), Some(true)))
                    .count(),
                None => 0,
            };
            if degree > 0 {
                let better = match best {
                    Some((_, best_degree)) => degree > best_degree,
                    None => true,
                };
                if better {
                    best = Some((i, degree));
                }
            }
        }
        match best {
            Some((vertex, _)) => {
                if let Some(slot) = is_border.get_mut(vertex) {
                    *slot = true;
                }
                if is_border.iter().filter(|&&b| b).count() > n / 3 {
                    return None;
                }
            }
            None => break,
        }
    }
    let core: Vec<usize> = (0..n)
        .filter(|i| !matches!(is_border.get(*i), Some(true)))
        .collect();
    let border: Vec<usize> = (0..n)
        .filter(|i| matches!(is_border.get(*i), Some(true)))
        .collect();
    if border.len() > n / 3 || core.is_empty() {
        return None;
    }
    let cn = core.len();
    let bn = border.len();
    // Banded core matrix (out-of-band core entries are insignificant
    // by construction and dropped).
    let mut lu: Vec<f64> = vec![0.0; cn * cn];
    let mut scale = 0.0f64;
    for (ci, &i) in core.iter().enumerate() {
        for (cj, &j) in core.iter().enumerate() {
            if i.abs_diff(j) <= bandwidth {
                let v = at(a, i, j);
                scale = scale.max(v.abs());
                if let Some(slot) = lu.get_mut(ci * cn + cj) {
                    *slot = v;
                }
            }
        }
    }
    if scale == 0.0 {
        return None;
    }
    let tol = 1e-12 * scale;
    let mut piv: Vec<usize> = (0..cn).collect();
    for k in 0..cn {
        // Partial pivot within the band below the diagonal.
        let row_end = (k + bandwidth + 1).min(cn);
        let mut pivot_row = k;
        let mut pivot_abs = 0.0f64;
        for r in k..row_end {
            let v = match lu.get(r * cn + k) {
                Some(v) => v.abs(),
                None => 0.0,
            };
            if v > pivot_abs {
                pivot_abs = v;
                pivot_row = r;
            }
        }
        if pivot_abs < tol {
            return None;
        }
        if pivot_row != k {
            for c in 0..cn {
                let (x, y) = (k * cn + c, pivot_row * cn + c);
                if let (Some(&vx), Some(&vy)) = (lu.get(x), lu.get(y)) {
                    if let Some(slot) = lu.get_mut(x) {
                        *slot = vy;
                    }
                    if let Some(slot) = lu.get_mut(y) {
                        *slot = vx;
                    }
                }
            }
            if let (Some(&pk), Some(&pr)) = (piv.get(k), piv.get(pivot_row)) {
                if let Some(slot) = piv.get_mut(k) {
                    *slot = pr;
                }
                if let Some(slot) = piv.get_mut(pivot_row) {
                    *slot = pk;
                }
            }
        }
        let pivot = match lu.get(k * cn + k) {
            Some(v) => *v,
            None => return None,
        };
        // Eliminate within the band; fill-in reaches bandwidth
        // columns past the original upper band under pivoting.
        let col_end = (k + 2 * bandwidth + 1).min(cn);
        for r in (k + 1)..row_end {
            let factor = match lu.get(r * cn + k) {
                Some(v) => *v / pivot,
                None => 0.0,
            };
            if factor != 0.0 {
                if let Some(slot) = lu.get_mut(r * cn + k) {
                    *slot = factor;
                }
                for c in (k + 1)..col_end {
                    let sub = match lu.get(k * cn + c) {
                        Some(v) => factor * *v,
                        None => 0.0,
                    };
                    if let Some(slot) = lu.get_mut(r * cn + c) {
                        *slot -= sub;
                    }
                }
            }
        }
    }
    let lu_ref = BorderedBandedLu {
        n,
        bandwidth,
        core: core.clone(),
        border: border.clone(),
        lu,
        piv,
        w: Vec::new(),
        d: Vec::new(),
        schur: Vec::new(),
    };
    // W = B^-1 C and D, then the Schur complement S = E - D W.
    let mut w: Vec<f64> = vec![0.0; cn * bn];
    for (bj, &j) in border.iter().enumerate() {
        let rhs: Vec<f64> = core.iter().map(|&i| at(a, i, j)).collect();
        let col = lu_ref.solve_core(&rhs)?;
        for (ci, &v) in col.iter().enumerate() {
            if let Some(slot) = w.get_mut(ci * bn + bj) {
                *slot = v;
            }
        }
    }
    let mut d: Vec<f64> = vec![0.0; bn * cn];
    for (bi, &i) in border.iter().enumerate() {
        for (cj, &j) in core.iter().enumerate() {
            if let Some(slot) = d.get_mut(bi * cn + cj) {
                *slot = at(a, i, j);
            }
        }
    }
    let mut schur: Vec<Vec<f64>> = vec![vec![0.0; bn]; bn];
    for (bi, &i) in border.iter().enumerate() {
        for (bj, &j) in border.iter().enumerate() {
            let mut v = at(a, i, j);
            for ci in 0..cn {
                let dv = match d.get(bi * cn + ci) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let wv = match w.get(ci * bn + bj) {
                    Some(v) => *v,
                    None => 0.0,
                };
                v -= dv * wv;
            }
            if let Some(slot) = schur.get_mut(bi).and_then(|row| row.get_mut(bj)) {
                *slot = v;
            }
        }
    }
    Some(BorderedBandedLu {
        n,
        bandwidth,
        core,
        border,
        lu: lu_ref.lu,
        piv: lu_ref.piv,
        w,
        d,
        schur,
    })
}

impl BorderedBandedLu {
    pub fn border_size(&self) -> usize {
        self.border.len()
    }

    pub fn bandwidth(&self) -> usize {
        self.bandwidth
    }

    /// Solve the banded core system `B y = rhs` (core ordering).
    fn solve_core(&self, rhs: &[f64]) -> Option<Vec<f64>> {
        let cn = self.core.len();
        if rhs.len() != cn {
            return None;
        }
        // Apply the pivot permutation, then forward substitution
        // with the unit lower band.
        let mut y: Vec<f64> = self
            .piv
            .iter()
            .map(|&r| match rhs.get(r) {
                Some(v) => *v,
                None => 0.0,
            })
            .collect();
        for k in 0..cn {
            let row_end = (k + self.bandwidth + 1).min(cn);
            let yk = match y.get(k) {
                Some(v) => *v,
                None => return None,
            };
            for r in (k + 1)..row_end {
                let factor = match self.lu.get(r * cn + k) {
                    Some(v) => *v,
                    None => 0.0,
                };
                if factor != 0.0 {
                    if let Some(slot) = y.get_mut(r) {
                        *slot -= factor * yk;
                    }
                }
            }
        }
        // Back substitution over the (pivot-expanded) upper band.
        let mut x: Vec<f64> = vec![0.0; cn];
        for i in (0..cn).rev() {
            let col_end = (i + 2 * self.bandwidth + 1).min(cn);
            let mut sum = match y.get(i) {
                Some(v) => *v,
                None => return None,
            };
            for c in (i + 1)..col_end {
                let coef = match self.lu.get(i * cn + c) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let xv = match x.get(c) {
                    Some(v) => *v,
                    None => 0.0,
                };
                sum -= coef * xv;
            }
            let diag = match self.lu.get(i * cn + i) {
                Some(v) => *v,
                None => return None,
            };
            if diag == 0.0 || !diag.is_finite() {
                return None;
            }
            if let Some(slot) = x.get_mut(i) {
                *slot = sum / diag;
            }
        }
        for &v in &x {
            if !v.is_finite() {
                return None;
            }
        }
        Some(x)
    }

    /// Solve `a x = b` for the factored matrix.
    pub fn solve(&self, b: &[f64]) -> Option<Vec<f64>> {
        if b.len() != self.n {
            return None;
        }
        for &v in b {
            if !v.is_finite() {
                return None;
            }
        }
        let cn = self.core.len();
        let bn = self.border.len();
        let f: Vec<f64> = self
            .core
            .iter()
            .map(|&i| match b.get(i) {
                Some(v) => *v,
                None => 0.0,
            })
            .collect();
        let y0 = self.solve_core(&f)?;
        let mut x: Vec<f64> = vec![0.0; self.n];
        if bn == 0 {
            for (ci, &i) in self.core.iter().enumerate() {
                if let Some(slot) = x.get_mut(i) {
                    *slot = match y0.get(ci) {
                        Some(v) => *v,
                        None => 0.0,
                    };
                }
            }
            return Some(x);
        }
        // Border unknowns from the Schur complement.
        let mut rhs: Vec<f64> = Vec::with_capacity(bn);
        for (bi, &i) in self.border.iter().enumerate() {
            let mut v = match b.get(i) {
                Some(v) => *v,
                None => 0.0,
            };
            for ci in 0..cn {
                let dv = match self.d.get(bi * cn + ci) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let yv = match y0.get(ci) {
                    Some(v) => *v,
                    None => 0.0,
                };
                v -= dv * yv;
            }
            rhs.push(v);
        }
        let y_border = solve_dense(&self.schur, &rhs)?;
        for (ci, &i) in self.core.iter().enumerate() {
            let mut v = match y0.get(ci) {
                Some(v) => *v,
                None => 0.0,
            };
            for bj in 0..bn {
                let wv = match self.w.get(ci * bn + bj) {
                    Some(v) => *v,
                    None => 0.0,
                };
                let yv = match y_border.get(bj) {
                    Some(v) => *v,
                    None => 0.0,
                };
                v -= wv * yv;
            }
            if let Some(slot) = x.get_mut(i) {
                *slot = v;
            }
        }
        for (bj, &j) in self.border.iter().enumerate() {
            if let Some(slot) = x.get_mut(j) {
                *slot = match y_border.get(bj) {
                    Some(v) => *v,
                    None => 0.0,
                };
            }
        }
        for &v in &x {
            if !v.is_finite() {
                return None;
            }
        }
        Some(x)
    }
}

impl BorderedBandedLu {
    /// Banded solve with iterative refinement against the exact
    /// matrix `a` (P10): the banded factorisation drops entries
    /// below the row-scale tolerance, which the ill-conditioned
    /// T-402 pinch Jacobian amplifies into a linearly convergent
    /// Newton step; a few refinement sweeps (one exact matvec and
    /// one banded solve each) restore the exact step.
    pub fn solve_refined(
        &self,
        a: &[Vec<f64>],
        b: &[f64],
        refinements: usize,
    ) -> Option<Vec<f64>> {
        let mut x = self.solve(b)?;
        for _ in 0..refinements {
            let mut residual: Vec<f64> = Vec::with_capacity(b.len());
            for (row, &bv) in a.iter().zip(b.iter()) {
                let dot: f64 =
                    row.iter().zip(x.iter()).map(|(u, v)| u * v).sum();
                residual.push(bv - dot);
            }
            if residual.iter().all(|v| v.abs() < 1e-14) {
                break;
            }
            let delta = self.solve(&residual)?;
            for (slot, d) in x.iter_mut().zip(delta.iter()) {
                *slot += d;
            }
        }
        Some(x)
    }
}

/// One-shot bordered banded solve with dense fallback handled by the
/// caller (`None` means use [`solve_dense`]).
pub fn solve_bordered_banded(
    a: &[Vec<f64>],
    b: &[f64],
    bandwidth: usize,
) -> Option<Vec<f64>> {
    factor_bordered_banded(a, bandwidth)?.solve(b)
}

#[cfg(test)]
mod banded_tests {
    use super::*;

    fn pseudo_random(seed: &mut u64) -> f64 {
        *seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((*seed >> 33) as f64) / (1u64 << 31) as f64 - 1.0
    }

    #[test]
    #[allow(clippy::expect_used)]
    fn bordered_banded_matches_dense() {
        // Banded core (bandwidth 6) plus border rows/columns 3 and 40,
        // diagonally dominant so both solves are well defined.
        let n = 60usize;
        let bw = 6usize;
        let mut seed = 0x1234_5678u64;
        let mut a: Vec<Vec<f64>> = vec![vec![0.0; n]; n];
        for i in 0..n {
            for j in 0..n {
                let in_band = i.abs_diff(j) <= bw;
                let in_border = i == 3 || i == 40 || j == 3 || j == 40;
                if in_band || in_border {
                    let v = pseudo_random(&mut seed);
                    if let Some(slot) = a.get_mut(i).and_then(|r| r.get_mut(j)) {
                        *slot = v;
                    }
                }
            }
            if let Some(slot) = a.get_mut(i).and_then(|r| r.get_mut(i)) {
                *slot += 8.0;
            }
        }
        let b: Vec<f64> = (0..n).map(|_| pseudo_random(&mut seed)).collect();
        let dense = solve_dense(&a, &b).expect("dense solve");
        let factored = factor_bordered_banded(&a, bw).expect("banded factor");
        assert!(factored.border_size() >= 2);
        let banded = factored.solve(&b).expect("banded solve");
        let worst = dense
            .iter()
            .zip(banded.iter())
            .fold(0.0f64, |acc, (x, y)| acc.max((x - y).abs()));
        assert!(worst < 1e-9, "banded vs dense worst {worst:.3e}");
        // Reuse the factorisation for a second right side.
        let b2: Vec<f64> = (0..n).map(|_| pseudo_random(&mut seed)).collect();
        let dense2 = solve_dense(&a, &b2).expect("dense solve 2");
        let banded2 = factored.solve(&b2).expect("banded solve 2");
        let worst2 = dense2
            .iter()
            .zip(banded2.iter())
            .fold(0.0f64, |acc, (x, y)| acc.max((x - y).abs()));
        assert!(worst2 < 1e-9, "banded reuse worst {worst2:.3e}");
    }

    #[test]
    fn bordered_banded_falls_back_when_border_is_large() {
        let n = 30usize;
        let mut a: Vec<Vec<f64>> = vec![vec![1.0; n]; n];
        for i in 0..n {
            if let Some(slot) = a.get_mut(i).and_then(|r| r.get_mut(i)) {
                *slot += 30.0;
            }
        }
        assert!(factor_bordered_banded(&a, 4).is_none());
        let singular: Vec<Vec<f64>> = vec![vec![0.0; 8]; 8];
        assert!(factor_bordered_banded(&singular, 3).is_none());
    }
}
