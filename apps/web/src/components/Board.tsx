import type { BoardSpec } from '@pg/lang-core';
import type { MouseEvent } from 'react';

const COLORS = [
  ['azul', '#1f6feb', 0, 0],
  ['negro', '#222', 1, 0],
  ['rojo', '#d1242f', 0, 1],
  ['verde', '#1a7f37', 1, 1],
] as const;

type Cells = NonNullable<BoardSpec['celdas']>;

function norm(c: Cells | undefined): Map<string, Record<string, number>> {
  const m = new Map<string, Record<string, number>>();
  for (const [k, v] of Object.entries(c ?? {})) m.set(k.replace(/\s/g, ''), v as Record<string, number>);
  return m;
}

type Color = (typeof COLORS)[number][0];

type Cantidad = number | '*' | '+';
/** Cell images chosen by the balls in the cell (Gobstones Jr "attires"). */
export interface Vestimenta {
  nombre: string;
  activa?: boolean;
  reglas: { imagen: string; cuando: Partial<Record<Color, Cantidad>>; cabezal?: boolean }[];
}

function imagenDe(v: Vestimenta, celda: Record<string, number>, conCabezal: boolean): string | null {
  for (const r of v.reglas) {
    if (r.cabezal !== undefined && r.cabezal !== conCabezal) continue;
    const ok = COLORS.every(([c]) => {
      const n = celda[c] ?? 0;
      const q = r.cuando[c] ?? 0;
      return q === '*' || (q === '+' ? n > 0 : n === q);
    });
    if (ok) return '/media/' + r.imagen;
  }
  return null;
}

/** Returns a copy of the board with one more (or one less) ball of `color` in cell (x,y). */
export function cambiarBolitas(b: BoardSpec, x: number, y: number, color: Color, delta: number): BoardSpec {
  const celdas: NonNullable<BoardSpec['celdas']> = {};
  for (const [k, v] of Object.entries(b.celdas ?? {})) celdas[k.replace(/\s/g, '')] = { ...v };
  const k = `${x},${y}`;
  const n = Math.max(0, ((celdas[k] as Record<string, number> | undefined)?.[color] ?? 0) + delta);
  const cell = { ...(celdas[k] ?? {}), [color]: n } as Record<string, number>;
  if (!n) delete cell[color];
  if (Object.keys(cell).length) celdas[k] = cell;
  else delete celdas[k];
  return { ...b, celdas };
}

/**
 * Gobstones board: origin (0,0) at the bottom-left. `marcar` outlines cells that differ from another board.
 * With `onEditar`: click adds a ball of the color of that corner of the cell, shift+click removes it,
 * ctrl+click (or ⌘+click) moves the head there.
 */
export function Board({ board, boom, marcar, tamaño = 48, titulo, onEditar, vestimenta }: { board: BoardSpec; boom?: string | null; marcar?: BoardSpec; tamaño?: number; titulo?: string; onEditar?: (b: BoardSpec) => void; vestimenta?: Vestimenta | null }) {
  const s = tamaño;
  const pad = 18;
  const W = board.ancho * s + pad * 2;
  const H = board.alto * s + pad * 2;
  const cells = norm(board.celdas);
  const other = marcar ? norm(marcar.celdas) : null;
  const [hx, hy] = board.cabezal ?? [0, 0];
  const Y = (y: number) => pad + (board.alto - 1 - y) * s;
  const diff = (k: string) => {
    if (!other) return false;
    const a = cells.get(k) ?? {};
    const b = other.get(k) ?? {};
    return COLORS.some(([c]) => (a[c] ?? 0) !== (b[c] ?? 0));
  };
  const editar = (ev: MouseEvent<SVGGElement>, x: number, y: number) => {
    if (!onEditar) return;
    ev.preventDefault();
    if (ev.ctrlKey || ev.metaKey || ev.type === 'contextmenu') return onEditar({ ...board, cabezal: [x, y] });
    const r = ev.currentTarget.getBoundingClientRect();
    const cx = ev.clientX - r.left < r.width / 2 ? 0 : 1;
    const cy = ev.clientY - r.top < r.height / 2 ? 0 : 1;
    const color = COLORS.find(([, , qx, qy]) => qx === cx && qy === cy)![0];
    onEditar(cambiarBolitas(board, x, y, color, ev.shiftKey ? -1 : 1));
  };
  return (
    <figure className={'board' + (onEditar ? ' editable' : '')}>
      {titulo && <figcaption>{titulo}</figcaption>}
      <svg viewBox={`0 0 ${W} ${H}`} width={Math.min(W, 520)} role="img" aria-label={titulo ?? 'Tablero'}>
        <rect x={0} y={0} width={W} height={H} rx={10} fill="#e9e9e9" />
        {Array.from({ length: board.ancho }, (_, x) => (
          <g key={'cx' + x} className="coord">
            <text x={pad + x * s + s / 2} y={12}>{x}</text>
            <text x={pad + x * s + s / 2} y={H - 4}>{x}</text>
          </g>
        ))}
        {Array.from({ length: board.alto }, (_, y) => (
          <g key={'cy' + y} className="coord">
            <text x={9} y={Y(y) + s / 2 + 4}>{y}</text>
            <text x={W - 9} y={Y(y) + s / 2 + 4}>{y}</text>
          </g>
        ))}
        {Array.from({ length: board.alto }, (_, y) =>
          Array.from({ length: board.ancho }, (_, x) => {
            const k = `${x},${y}`;
            const c = cells.get(k) ?? {};
            const img = vestimenta ? imagenDe(vestimenta, c, x === hx && y === hy) : null;
            return (
              <g
                key={k}
                transform={`translate(${pad + x * s},${Y(y)})`}
                onClick={onEditar ? (ev) => editar(ev, x, y) : undefined}
                onContextMenu={onEditar ? (ev) => editar(ev, x, y) : undefined}
              >
                <rect width={s} height={s} fill="#fff" stroke="#999" strokeWidth={1} />
                {img && <image href={img} width={s} height={s} preserveAspectRatio="xMidYMid slice" />}
                {!img && COLORS.map(([name, fill, cx, cy]) => {
                  const n = c[name] ?? 0;
                  if (!n) return null;
                  const r = s * 0.2;
                  return (
                    <g key={name}>
                      <circle cx={s * (0.27 + cx * 0.46)} cy={s * (0.27 + cy * 0.46)} r={r} fill={fill} />
                      <text className="n" x={s * (0.27 + cx * 0.46)} y={s * (0.27 + cy * 0.46) + r * 0.45} fontSize={n > 99 ? r * 0.8 : r * 1.15}>
                        {n}
                      </text>
                    </g>
                  );
                })}
                {onEditar && (
                  <g className="cuadrantes" pointerEvents="none">
                    {COLORS.map(([name, fill, cx, cy]) => (
                      <rect key={name} x={cx * s / 2 + 1} y={cy * s / 2 + 1} width={s / 2 - 2} height={s / 2 - 2} rx={3} fill={fill} />
                    ))}
                  </g>
                )}
                {diff(k) && <rect width={s} height={s} fill="none" stroke="#d1242f" strokeWidth={3} strokeDasharray="5 3" />}
              </g>
            );
          }),
        )}
        {hx < board.ancho && hy < board.alto && (
          <rect x={pad + hx * s + 1.5} y={Y(hy) + 1.5} width={s - 3} height={s - 3} fill="rgba(240,230,140,.35)" stroke={boom ? '#d1242f' : '#1a7f37'} strokeWidth={3} />
        )}
      </svg>
      {boom && <div className="boom">💥 BOOM: {boom}</div>}
      {onEditar && (
        <figcaption className="ayuda-tablero">
          <b>Clic</b> en la esquina de un color: agrega una bolita · <b>Shift+clic</b>: saca · <b>Ctrl+clic</b> (o ⌘+clic): pone el cabezal
        </figcaption>
      )}
    </figure>
  );
}
