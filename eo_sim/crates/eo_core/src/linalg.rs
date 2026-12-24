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
