import type { Vec2 } from './geometry.util';
import { MAX_GRID_COLS, MAX_GRID_ROWS } from './parking-monitor.constants';

/**
 * Lưới ô ảo của một vùng giám sát (không cần vạch sơn thật).
 * Hàng 0 là hàng gần camera nhất; hàng tách nhau bởi `rowGapCm` (lối đi giữa 2 hàng, có thể 0).
 */
export interface ZoneGrid {
  rows: number;
  cols: number;
  rowGapCm: number;
  // Hướng chuẩn của trục xe theo từng hàng (90 = vuông góc với hàng). Thiếu thì lấy 90
  rowHeadingsDeg: number[];
  // Chỉ số ô cấm đậu (index = row * cols + col)
  disabledCells: number[];
}

export interface GridCell {
  index: number;
  row: number;
  col: number;
  polygon: Vec2[];
  headingDeg: number;
  disabled: boolean;
}

export const DEFAULT_GRID: ZoneGrid = {
  rows: 1,
  cols: 8,
  rowGapCm: 0,
  rowHeadingsDeg: [90],
  disabledCells: [],
};

export function isValidGrid(
  grid: ZoneGrid,
  lengthCm: number,
  depthCm: number,
): boolean {
  if (!Number.isInteger(grid.rows) || !Number.isInteger(grid.cols)) {
    return false;
  }
  if (grid.rows < 1 || grid.rows > MAX_GRID_ROWS) return false;
  if (grid.cols < 1 || grid.cols > MAX_GRID_COLS) return false;
  if (grid.rowGapCm < 0) return false;
  return lengthCm > 0 && depthCm - (grid.rows - 1) * grid.rowGapCm > grid.rows;
}

export function buildCells(
  lengthCm: number,
  depthCm: number,
  grid: ZoneGrid,
): GridCell[] {
  const rowDepth = (depthCm - (grid.rows - 1) * grid.rowGapCm) / grid.rows;
  const cellWidth = lengthCm / grid.cols;
  const disabled = new Set(grid.disabledCells);
  const cells: GridCell[] = [];
  for (let row = 0; row < grid.rows; row++) {
    const y0 = row * (rowDepth + grid.rowGapCm);
    const headingDeg = grid.rowHeadingsDeg[row] ?? 90;
    for (let col = 0; col < grid.cols; col++) {
      const x0 = col * cellWidth;
      const index = row * grid.cols + col;
      cells.push({
        index,
        row,
        col,
        polygon: [
          [x0, y0],
          [x0 + cellWidth, y0],
          [x0 + cellWidth, y0 + rowDepth],
          [x0, y0 + rowDepth],
        ],
        headingDeg,
        disabled: disabled.has(index),
      });
    }
  }
  return cells;
}

/** Nhãn ô hiển thị cho người dùng: "hàng 1, ô 4" (đánh số từ 1). */
export function cellLabel(row: number, col: number): string {
  return `hàng ${row + 1}, ô ${col + 1}`;
}
