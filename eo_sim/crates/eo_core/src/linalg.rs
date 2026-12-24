//! Dense linear solve by Gaussian elimination with partial pivoting.
//! Returns `None` on a singular or non-finite system; never panics.

fn get(m: &[Vec<f64>], r: usize, c: usize) -> f64 {
    match m.get(r) {
        Some(row) => match row.get(c) {
            Some(v) => *v,
            None => 0.0,
        },
        None => 0.0,
    }
}

fn set(m: &mut [Vec<f64>], r: usize, c: usize, value: f64) {
    if let Some(row) = m.get_mut(r) {
        if let Some(slot) = row.get_mut(c) {
            *slot = value;
        }
    }
}

/// Solve `a x = b` for square `a`. `None` when a pivot falls below
/// `1e-12` of the largest matrix entry, or any entry is non-finite.
pub fn solve_dense(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
    let n = b.len();
    if a.len() != n {
        return None;
    }
    let mut scale = 0.0f64;
    for row in a {
        if row.len() != n {
            return None;
        }
        for &v in row {
            if !v.is_finite() {
                return None;
            }
            scale = scale.max(v.abs());
        }
    }
    for &v in b {
        if !v.is_finite() {
            return None;
        }
    }
    if scale == 0.0 {
        return None;
    }
    // Augmented matrix.
    let mut m: Vec<Vec<f64>> = Vec::with_capacity(n);
    for r in 0..n {
        let mut row: Vec<f64> = Vec::with_capacity(n + 1);
        for c in 0..n {
            row.push(get(a, r, c));
        }
        row.push(match b.get(r) {
            Some(v) => *v,
            None => 0.0,
        });
        m.push(row);
    }
    for col in 0..n {
        // Partial pivot.
        let mut pivot_row = col;
        let mut pivot_abs = get(&m, col, col).abs();
        for r in (col + 1)..n {
            let cand = get(&m, r, col).abs();
            if cand > pivot_abs {
                pivot_abs = cand;
                pivot_row = r;
            }
        }
        if pivot_abs < 1e-12 * scale {
            return None;
        }
        if pivot_row != col {
            m.swap(col, pivot_row);
        }
        let pivot = get(&m, col, col);
        for r in (col + 1)..n {
            let factor = get(&m, r, col) / pivot;
            if factor != 0.0 {
                for c in col..=n {
                    let value = get(&m, r, c) - factor * get(&m, col, c);
                    set(&mut m, r, c, value);
                }
            }
        }
    }
    let mut x: Vec<f64> = vec![0.0; n];
    for r in (0..n).rev() {
        let mut sum = get(&m, r, n);
        for c in (r + 1)..n {
            let xc = match x.get(c) {
                Some(v) => *v,
                None => 0.0,
            };
            sum -= get(&m, r, c) * xc;
        }
        let diag = get(&m, r, r);
        if diag.abs() < 1e-12 * scale {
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

/// Least-squares solve `min ||a x - b||` by modified Gram–Schmidt QR.
/// Used for Levenberg–Marquardt damped Newton steps, where `a` is the
/// Jacobian stacked over a diagonal damping block, so `a` has full
/// column rank. Returns `None` on a degenerate column or non-finite
/// input; never panics.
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
    for row in a {
        if row.len() != cols {
            return None;
        }
        for &v in row {
            if !v.is_finite() {
                return None;
            }
        }
    }
    for &v in b {
        if !v.is_finite() {
            return None;
        }
    }
    // Working copy of columns: q[j] is a column vector of length rows.
    let mut q: Vec<Vec<f64>> = Vec::with_capacity(cols);
    for c in 0..cols {
        let mut column: Vec<f64> = Vec::with_capacity(rows);
        for r in 0..rows {
            column.push(get(a, r, c));
        }
        q.push(column);
    }
    let mut r_mat: Vec<Vec<f64>> = vec![vec![0.0; cols]; cols];
    for j in 0..cols {
        // Normalise column j.
        let norm = match q.get(j) {
            Some(column) => column.iter().map(|v| v * v).sum::<f64>().sqrt(),
            None => 0.0,
        };
        if !(norm > 0.0) || !norm.is_finite() {
            return None;
        }
        set(&mut r_mat, j, j, norm);
        if let Some(column) = q.get_mut(j) {
            for v in column.iter_mut() {
                *v /= norm;
            }
        }
        // Orthogonalise the remaining columns against column j.
        for k in (j + 1)..cols {
            let dot: f64 = match (q.get(j), q.get(k)) {
                (Some(qj), Some(qk)) => qj.iter().zip(qk.iter()).map(|(x, y)| x * y).sum(),
                _ => 0.0,
            };
            set(&mut r_mat, j, k, dot);
            let qj: Vec<f64> = match q.get(j) {
                Some(column) => column.clone(),
                None => Vec::new(),
            };
            if let Some(qk) = q.get_mut(k) {
                for (v, qv) in qk.iter_mut().zip(qj.iter()) {
                    *v -= dot * qv;
                }
            }
        }
    }
    // y = Q^T b, then back-substitution R x = y.
    let mut y: Vec<f64> = vec![0.0; cols];
    for j in 0..cols {
        let dot: f64 = match q.get(j) {
            Some(qj) => qj.iter().zip(b.iter()).map(|(x, bv)| x * bv).sum(),
            None => 0.0,
        };
        if let Some(slot) = y.get_mut(j) {
            *slot = dot;
        }
    }
    let mut x: Vec<f64> = vec![0.0; cols];
    for j in (0..cols).rev() {
        let mut sum = match y.get(j) {
            Some(v) => *v,
            None => 0.0,
        };
        for k in (j + 1)..cols {
            sum -= get(&r_mat, j, k)
                * match x.get(k) {
                    Some(v) => *v,
                    None => 0.0,
                };
        }
        let diag = get(&r_mat, j, j);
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
