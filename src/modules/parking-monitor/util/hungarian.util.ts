/**
 * Thuật toán Hungarian (Kuhn–Munkres) cho ma trận chi phí n×m bất kỳ.
 * Trả mảng dài n: assignment[i] = cột được ghép với hàng i, -1 nếu không ghép
 * (hàng thừa khi n > m, hoặc chi phí >= `maxCost`).
 */
export function solveAssignment(
  cost: readonly (readonly number[])[],
  maxCost = Number.POSITIVE_INFINITY,
): number[] {
  const n = cost.length;
  const m = n > 0 ? cost[0].length : 0;
  if (n === 0 || m === 0) return new Array<number>(n).fill(-1);

  // Đệm thành ma trận vuông; ô không hợp lệ dùng chi phí lớn hữu hạn để thuật toán vẫn hội tụ
  const size = Math.max(n, m);
  const BIG = 1e9;
  const a: number[][] = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_, j) => {
      if (i >= n || j >= m) return 0;
      const v = cost[i][j];
      return Number.isFinite(v) ? v : BIG;
    }),
  );

  // Cài đặt O(n^3) theo thế vị u, v (đánh số từ 1)
  const u = new Array<number>(size + 1).fill(0);
  const v = new Array<number>(size + 1).fill(0);
  const p = new Array<number>(size + 1).fill(0);
  const way = new Array<number>(size + 1).fill(0);
  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(size + 1).fill(Number.POSITIVE_INFINITY);
    const used = new Array<boolean>(size + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Number.POSITIVE_INFINITY;
      let j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (used[j]) continue;
        const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }

  const assignment = new Array<number>(n).fill(-1);
  for (let j = 1; j <= size; j++) {
    const i = p[j] - 1;
    const col = j - 1;
    if (i < n && col < m && cost[i][col] < maxCost) {
      assignment[i] = col;
    }
  }
  return assignment;
}
