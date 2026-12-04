import { COLORS, type ColorName, type DirName } from './ast.ts';

export type Cell = Record<ColorName, number>;

export interface Board {
  width: number;
  height: number;
  head: [number, number];
  /** cells[y][x], y = 0 is the south row */
  cells: Cell[][];
}

/** Board as written in exercise files: only non-empty cells, keyed "x,y". Color keys in lowercase. */
export interface BoardSpec {
  ancho: number;
  alto: number;
  cabezal?: [number, number];
  celdas?: Record<string, Partial<Record<'azul' | 'negro' | 'rojo' | 'verde', number>>>;
}

export const emptyCell = (): Cell => ({ Azul: 0, Negro: 0, Rojo: 0, Verde: 0 });

export function createBoard(spec: BoardSpec): Board {
  const cells: Cell[][] = [];
  for (let y = 0; y < spec.alto; y++) {
    const row: Cell[] = [];
    for (let x = 0; x < spec.ancho; x++) row.push(emptyCell());
    cells.push(row);
  }
  for (const [key, balls] of Object.entries(spec.celdas ?? {})) {
    const [x, y] = parseKey(key);
    if (x < 0 || y < 0 || x >= spec.ancho || y >= spec.alto) throw new Error(`La celda ${key} está fuera del tablero.`);
    for (const c of COLORS) cells[y][x][c] = balls[c.toLowerCase() as 'azul'] ?? 0;
  }
  return { width: spec.ancho, height: spec.alto, head: spec.cabezal ? [...spec.cabezal] : [0, 0], cells };
}

export function parseKey(key: string): [number, number] {
  const m = key.match(/^\s*(\d+)\s*,\s*(\d+)\s*$/);
  if (!m) throw new Error(`"${key}" no es una celda válida. Usá "x,y".`);
  return [Number(m[1]), Number(m[2])];
}

export function cloneBoard(b: Board): Board {
  return { width: b.width, height: b.height, head: [b.head[0], b.head[1]], cells: b.cells.map((r) => r.map((c) => ({ ...c }))) };
}

export function boardToSpec(b: Board): BoardSpec {
  const celdas: BoardSpec['celdas'] = {};
  b.cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      const entry: Record<string, number> = {};
      for (const c of COLORS) if (cell[c] > 0) entry[c.toLowerCase()] = cell[c];
      if (Object.keys(entry).length) celdas[`${x},${y}`] = entry;
    }),
  );
  return { ancho: b.width, alto: b.height, cabezal: [b.head[0], b.head[1]], celdas };
}

export const DELTA: Record<DirName, [number, number]> = {
  Norte: [0, 1],
  Este: [1, 0],
  Sur: [0, -1],
  Oeste: [-1, 0],
};

export function canMove(b: Board, d: DirName): boolean {
  const [dx, dy] = DELTA[d];
  const x = b.head[0] + dx;
  const y = b.head[1] + dy;
  return x >= 0 && y >= 0 && x < b.width && y < b.height;
}

export function currentCell(b: Board): Cell {
  return b.cells[b.head[1]][b.head[0]];
}
