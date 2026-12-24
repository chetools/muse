//! Dense linear solve by Gaussian elimination with partial pivoting,
//! on a flat row-major buffer so the full-plant Jacobian (424 free
//! variables) factors in milliseconds. Returns `None` on a singular or
//! non-finite system; never panics, no unchecked indexing.

/// Solve `a x = b` for square `a`. `None` when a pivot falls below
/// `1e-12` of the largest matrix entry, or any entry is non-finite.
pub fn solve_dense(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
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
            for (i, &ji) in row.iter().enumerate() {
                if !ji.is_finite() {
                    return None;
                }
                if ji == 0.0 {
                    continue;
                }
                if let Some(slot) = rhs.get_mut(i) {
                    *slot += ji * neg_r;
                }
                let normal_row: &mut [f64] =
                    match normal.get_mut(i * cols..(i + 1) * cols) {
                        Some(row) => row,
                        None => return None,
                    };
                for (dst, &jj) in
                    normal_row.iter_mut().skip(i).zip(row.iter().skip(i))
                {
                    *dst += ji * jj;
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
