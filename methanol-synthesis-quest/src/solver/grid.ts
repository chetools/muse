export const GRID_PROGRESSION: number[] = [5, 10, 15];
export function gridForAttempt(attempt: number): number { return GRID_PROGRESSION[Math.min(attempt, GRID_PROGRESSION.length - 1)]; }
export function gridPoints(n: number): number { return n * n; }
