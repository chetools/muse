//! Structural degrees-of-freedom (DOF) engine: Hopcroft–Karp maximum
//! bipartite matching between equations (left) and variables (right),
//! Dulmage–Mendelsohn (DM) over/well/under-constrained decomposition from
//! alternating-path reachability, and Tarjan strongly connected
//! components (SCC) giving the block lower triangular (BLT) ordering of
//! the matched system.

use crate::registry::Equation;
use std::collections::VecDeque;

/// A bipartite matching: for each equation the variable it determines
/// (if matched), for each variable the equation that determines it.
#[derive(Clone, Debug)]
pub struct Matching {
    pub eq_to_var: Vec<Option<usize>>,
    pub var_to_eq: Vec<Option<usize>>,
    pub size: usize,
}

fn get_opt(v: &[Option<usize>], i: usize) -> Option<usize> {
    match v.get(i) {
        Some(o) => *o,
        None => None,
    }
}

fn set_opt(v: &mut [Option<usize>], i: usize, value: Option<usize>) {
    if let Some(slot) = v.get_mut(i) {
        *slot = value;
    }
}

fn get_i32(v: &[i32], i: usize) -> i32 {
    match v.get(i) {
        Some(x) => *x,
        None => -1,
    }
}

fn set_i32(v: &mut [i32], i: usize, value: i32) {
    if let Some(slot) = v.get_mut(i) {
        *slot = value;
    }
}

/// Hopcroft–Karp maximum bipartite matching. `adj[e]` lists the variables
/// equation `e` touches; variables are numbered `0..n_vars`.
pub fn hopcroft_karp(adj: &[Vec<usize>], n_vars: usize) -> Matching {
    let n_eqs = adj.len();
    let mut eq_to_var: Vec<Option<usize>> = vec![None; n_eqs];
    let mut var_to_eq: Vec<Option<usize>> = vec![None; n_vars];
    let mut dist: Vec<i32> = vec![-1; n_eqs];
    let mut size = 0usize;
    loop {
        // Breadth-first layering from free equations.
        let mut queue: VecDeque<usize> = VecDeque::new();
        for e in 0..n_eqs {
            if get_opt(&eq_to_var, e).is_none() {
                set_i32(&mut dist, e, 0);
                queue.push_back(e);
            } else {
                set_i32(&mut dist, e, -1);
            }
        }
        let mut found_free_var = false;
        while let Some(e) = queue.pop_front() {
            if let Some(vars) = adj.get(e) {
                for &v in vars {
                    if let Some(e2) = get_opt(&var_to_eq, v) {
                        if get_i32(&dist, e2) < 0 {
                            let next_dist = get_i32(&dist, e) + 1;
                            set_i32(&mut dist, e2, next_dist);
                            queue.push_back(e2);
                        }
                    } else {
                        found_free_var = true;
                    }
                }
            }
        }
        if !found_free_var {
            break;
        }
        let mut augmented = 0usize;
        for e in 0..n_eqs {
            if get_opt(&eq_to_var, e).is_none()
                && hk_dfs(e, adj, &mut eq_to_var, &mut var_to_eq, &mut dist)
            {
                augmented += 1;
            }
        }
        if augmented == 0 {
            break;
        }
        size += augmented;
    }
    Matching {
        eq_to_var,
        var_to_eq,
        size,
    }
}

fn hk_dfs(
    e: usize,
    adj: &[Vec<usize>],
    eq_to_var: &mut [Option<usize>],
    var_to_eq: &mut [Option<usize>],
    dist: &mut [i32],
) -> bool {
    let vars: Vec<usize> = match adj.get(e) {
        Some(v) => v.clone(),
        None => return false,
    };
    for v in vars {
        match get_opt(var_to_eq, v) {
            None => {
                set_opt(eq_to_var, e, Some(v));
                set_opt(var_to_eq, v, Some(e));
                return true;
            }
            Some(e2) => {
                if get_i32(dist, e2) == get_i32(dist, e) + 1
                    && hk_dfs(e2, adj, eq_to_var, var_to_eq, dist)
                {
                    set_opt(eq_to_var, e, Some(v));
                    set_opt(var_to_eq, v, Some(e));
                    return true;
                }
            }
        }
    }
    set_i32(dist, e, -1);
    false
}

/// Dulmage–Mendelsohn decomposition of equations and variables into
/// over-constrained, well-constrained, and under-constrained parts.
#[derive(Clone, Debug, Default)]
pub struct DmDecomposition {
    pub over_eq: Vec<usize>,
    pub over_var: Vec<usize>,
    pub well_eq: Vec<usize>,
    pub well_var: Vec<usize>,
    pub under_eq: Vec<usize>,
    pub under_var: Vec<usize>,
}

/// DM decomposition from alternating-path reachability in a maximum
/// matching: vertices reachable from a free equation by alternating paths
/// (unmatched edge equation→variable, matched edge variable→equation)
/// form the over-constrained part; vertices reachable from a free
/// variable (unmatched edge variable→equation, matched edge
/// equation→variable) form the under-constrained part; the rest is
/// well-constrained.
pub fn dm_decomposition(
    adj: &[Vec<usize>],
    n_vars: usize,
    matching: &Matching,
) -> DmDecomposition {
    let n_eqs = adj.len();
    // Reverse incidence: equations touching each variable.
    let mut var_eqs: Vec<Vec<usize>> = vec![Vec::new(); n_vars];
    for (e, vars) in adj.iter().enumerate() {
        for &v in vars {
            if let Some(list) = var_eqs.get_mut(v) {
                list.push(e);
            }
        }
    }
    // Over-constrained reachability from free equations.
    let mut over_eq_seen = vec![false; n_eqs];
    let mut over_var_seen = vec![false; n_vars];
    {
        let mut queue: VecDeque<usize> = VecDeque::new();
        for e in 0..n_eqs {
            if get_opt(&matching.eq_to_var, e).is_none() {
                if let Some(slot) = over_eq_seen.get_mut(e) {
                    *slot = true;
                }
                queue.push_back(e);
            }
        }
        while let Some(e) = queue.pop_front() {
            if let Some(vars) = adj.get(e) {
                for &v in vars {
                    // Alternating paths leave an equation on an unmatched
                    // edge.
                    if get_opt(&matching.eq_to_var, e) == Some(v) {
                        continue;
                    }
                    let fresh = match over_var_seen.get(v) {
                        Some(seen) => !*seen,
                        None => false,
                    };
                    if fresh {
                        if let Some(slot) = over_var_seen.get_mut(v) {
                            *slot = true;
                        }
                        // ... and leave a variable on its matched edge.
                        if let Some(e2) = get_opt(&matching.var_to_eq, v) {
                            let fresh_eq = match over_eq_seen.get(e2) {
                                Some(seen) => !*seen,
                                None => false,
                            };
                            if fresh_eq {
                                if let Some(slot) = over_eq_seen.get_mut(e2) {
                                    *slot = true;
                                }
                                queue.push_back(e2);
                            }
                        }
                    }
                }
            }
        }
    }
    // Under-constrained reachability from free variables.
    let mut under_eq_seen = vec![false; n_eqs];
    let mut under_var_seen = vec![false; n_vars];
    {
        let mut queue: VecDeque<usize> = VecDeque::new();
        for v in 0..n_vars {
            if get_opt(&matching.var_to_eq, v).is_none() {
                if let Some(slot) = under_var_seen.get_mut(v) {
                    *slot = true;
                }
                queue.push_back(v);
            }
        }
        while let Some(v) = queue.pop_front() {
            if let Some(eqs) = var_eqs.get(v) {
                for &e in eqs {
                    // Alternating paths leave a variable on an unmatched
                    // edge.
                    if get_opt(&matching.var_to_eq, v) == Some(e) {
                        continue;
                    }
                    let fresh = match under_eq_seen.get(e) {
                        Some(seen) => !*seen,
                        None => false,
                    };
                    if fresh {
                        if let Some(slot) = under_eq_seen.get_mut(e) {
                            *slot = true;
                        }
                        // ... and leave an equation on its matched edge.
                        if let Some(v2) = get_opt(&matching.eq_to_var, e) {
                            let fresh_var = match under_var_seen.get(v2) {
                                Some(seen) => !*seen,
                                None => false,
                            };
                            if fresh_var {
                                if let Some(slot) = under_var_seen.get_mut(v2) {
                                    *slot = true;
                                }
                                queue.push_back(v2);
                            }
                        }
                    }
                }
            }
        }
    }
    let mut dm = DmDecomposition::default();
    for e in 0..n_eqs {
        if matches!(over_eq_seen.get(e), Some(true)) {
            dm.over_eq.push(e);
        } else if matches!(under_eq_seen.get(e), Some(true)) {
            dm.under_eq.push(e);
        } else {
            dm.well_eq.push(e);
        }
    }
    for v in 0..n_vars {
        if matches!(over_var_seen.get(v), Some(true)) {
            dm.over_var.push(v);
        } else if matches!(under_var_seen.get(v), Some(true)) {
            dm.under_var.push(v);
        } else {
            dm.well_var.push(v);
        }
    }
    dm
}

/// Incidence adjacency of the model equations plus one pin equation per
/// pinned variable.
pub fn pinned_adjacency(eqs: &[Equation], pinned: &[bool]) -> Vec<Vec<usize>> {
    let mut adj: Vec<Vec<usize>> = eqs.iter().map(|e| e.vars.clone()).collect();
    for (v, is_pinned) in pinned.iter().enumerate() {
        if *is_pinned {
            adj.push(vec![v]);
        }
    }
    adj
}

/// True when the pinned system has a perfect matching (every equation,
/// model and pin, assigned a distinct variable).
pub fn has_perfect_matching(eqs: &[Equation], pinned: &[bool], n_vars: usize) -> bool {
    let adj = pinned_adjacency(eqs, pinned);
    let matching = hopcroft_karp(&adj, n_vars);
    matching.size == adj.len()
}

/// Pin-and-swap candidates by brute force: re-run the matching for
/// every pinned variable with the swap applied. Kept as the reference
/// the alternating-path form is verified against in tests; at
/// full-plant size (101 pins, 525 variables) it is too slow for the
/// interactive `request_pin` path.
pub fn swap_candidates_bruteforce(
    eqs: &[Equation],
    pinned: &[bool],
    requested: usize,
    n_vars: usize,
) -> Vec<usize> {
    let mut out: Vec<usize> = Vec::new();
    for (candidate, is_pinned) in pinned.iter().enumerate() {
        if !*is_pinned || candidate == requested {
            continue;
        }
        let mut trial: Vec<bool> = pinned.to_vec();
        if let Some(slot) = trial.get_mut(candidate) {
            *slot = false;
        }
        if let Some(slot) = trial.get_mut(requested) {
            *slot = true;
        }
        if has_perfect_matching(eqs, &trial, n_vars) {
            out.push(candidate);
        }
    }
    out
}

/// Block lower triangular (BLT) ordering: Tarjan SCCs of the matched
/// equation digraph (equation `a` depends on equation `b` when `a`
/// touches the variable `b` determines), returned as blocks of equation
/// indices in solve order (dependencies first). Unmatched equations, if
/// any, appear as singleton blocks at the end.
pub fn blt_blocks(adj: &[Vec<usize>], matching: &Matching) -> Vec<Vec<usize>> {
    let n_eqs = adj.len();
    // Dependency edges a -> b (a needs b's variable first).
    let mut deps: Vec<Vec<usize>> = vec![Vec::new(); n_eqs];
    for (a, vars) in adj.iter().enumerate() {
        for &v in vars {
            if let Some(b) = get_opt(&matching.var_to_eq, v) {
                if b != a {
                    if let Some(list) = deps.get_mut(a) {
                        if !list.contains(&b) {
                            list.push(b);
                        }
                    }
                }
            }
        }
    }
    // Tarjan SCC (recursion depth bounded by the equation count).
    struct Tarjan {
        index: Vec<i32>,
        low: Vec<i32>,
        on_stack: Vec<bool>,
        stack: Vec<usize>,
        next_index: i32,
        components: Vec<Vec<usize>>,
    }
    fn strong_connect(t: &mut Tarjan, deps: &[Vec<usize>], v: usize) {
        set_i32(&mut t.index, v, t.next_index);
        set_i32(&mut t.low, v, t.next_index);
        t.next_index += 1;
        t.stack.push(v);
        if let Some(slot) = t.on_stack.get_mut(v) {
            *slot = true;
        }
        let neighbours: Vec<usize> = match deps.get(v) {
            Some(list) => list.clone(),
            None => Vec::new(),
        };
        for w in neighbours {
            if get_i32(&t.index, w) < 0 {
                strong_connect(t, deps, w);
                let low_v = get_i32(&t.low, v).min(get_i32(&t.low, w));
                set_i32(&mut t.low, v, low_v);
            } else if matches!(t.on_stack.get(w), Some(true)) {
                let low_v = get_i32(&t.low, v).min(get_i32(&t.index, w));
                set_i32(&mut t.low, v, low_v);
            }
        }
        if get_i32(&t.low, v) == get_i32(&t.index, v) {
            let mut component: Vec<usize> = Vec::new();
            loop {
                match t.stack.pop() {
                    Some(w) => {
                        if let Some(slot) = t.on_stack.get_mut(w) {
                            *slot = false;
                        }
                        component.push(w);
                        if w == v {
                            break;
                        }
                    }
                    None => break,
                }
            }
            component.sort_unstable();
            t.components.push(component);
        }
    }
    let mut tarjan = Tarjan {
        index: vec![-1; n_eqs],
        low: vec![0; n_eqs],
        on_stack: vec![false; n_eqs],
        stack: Vec::new(),
        next_index: 0,
        components: Vec::new(),
    };
    for v in 0..n_eqs {
        if get_i32(&tarjan.index, v) < 0 {
            strong_connect(&mut tarjan, &deps, v);
        }
    }
    // Tarjan emits components in reverse topological order of the
    // dependency graph (a component is emitted after the components it
    // depends on), which is exactly solve order for edges a -> b read
    // as "a depends on b".
    tarjan.components
}

/// Pin-and-swap candidates for pinning `requested` (currently unpinned):
/// every currently pinned variable whose release, with `requested`
/// pinned, restores a perfect matching.
///
/// Dulmage–Mendelsohn alternating-path form, one matching total. In the
/// perfect matching of the pinned system, `requested` is matched to a
/// model equation `e*`. Pinning `requested` and releasing a candidate
/// `c` re-matches perfectly exactly when an alternating path
/// `requested -[matched]- e* -[unmatched]- v1 -[matched]- e_v1
/// -[unmatched]- ... -[unmatched]- c -[matched]- pin(c)` exists: flipping
/// the path matches the new pin equation to `requested`, each equation
/// on the path to the next variable, and drops `pin(c)`. The candidates
/// are therefore the pinned variables reachable from `requested` by
/// alternating paths that leave a variable on its matched edge and an
/// equation on an unmatched edge. Verified against
/// [`swap_candidates_bruteforce`] in tests on both models.
pub fn swap_candidates(
    eqs: &[Equation],
    pinned: &[bool],
    requested: usize,
    n_vars: usize,
) -> Vec<usize> {
    let adj = pinned_adjacency(eqs, pinned);
    let matching = hopcroft_karp(&adj, n_vars);
    if matching.size != adj.len() {
        // No perfect matching to alternate from; fall back to the exact
        // per-candidate check so behaviour stays defined.
        return swap_candidates_bruteforce(eqs, pinned, requested, n_vars);
    }
    let mut seen_var = vec![false; n_vars];
    let mut seen_eq = vec![false; adj.len()];
    let mut queue: VecDeque<usize> = VecDeque::new();
    if let Some(slot) = seen_var.get_mut(requested) {
        *slot = true;
    }
    queue.push_back(requested);
    while let Some(var) = queue.pop_front() {
        // Leave the variable on its matched edge.
        let eq = match get_opt(&matching.var_to_eq, var) {
            Some(eq) => eq,
            None => continue,
        };
        if matches!(seen_eq.get(eq), Some(true)) {
            continue;
        }
        if let Some(slot) = seen_eq.get_mut(eq) {
            *slot = true;
        }
        // Leave the equation on unmatched edges.
        if let Some(vars) = adj.get(eq) {
            for &next in vars {
                if get_opt(&matching.eq_to_var, eq) == Some(next) {
                    continue;
                }
                if matches!(seen_var.get(next), Some(false)) {
                    if let Some(slot) = seen_var.get_mut(next) {
                        *slot = true;
                    }
                    queue.push_back(next);
                }
            }
        }
    }
    let mut out: Vec<usize> = Vec::new();
    for (candidate, is_pinned) in pinned.iter().enumerate() {
        if *is_pinned
            && candidate != requested
            && matches!(seen_var.get(candidate), Some(true))
        {
            out.push(candidate);
        }
    }
    out
}
