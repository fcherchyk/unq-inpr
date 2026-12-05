/**
 * IDE helpers for the Gobstones editor: Tab / Shift+Tab, go to definition, hover with the contract and
 * autocompletion. Definitions are found with a tolerant scan of the text (not the parser), so they keep
 * working while the code has syntax errors.
 */
import { snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentLess, indentMore } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { EditorSelection, EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView, hoverTooltip, keymap, type Command } from '@codemirror/view';

export interface Definicion {
  nombre: string;
  tipo: 'procedure' | 'function';
  params: string[];
  /** offset of the name in the text it was found in */
  desde: number;
  /** PROPÓSITO / PRECONDICIONES... comment, right before the definition or first thing inside it */
  contrato?: string;
  /** true when it comes from the exercise's given code, not from the editor */
  dada?: boolean;
}

const ID = "[A-Za-zÁÉÍÓÚÑáéíóúñ_][\\wÁÉÍÓÚÑáéíóúñ']*";
const RE_DEF = new RegExp(`\\b(procedure|function)\\s+(${ID})\\s*\\(([^)]*)\\)`, 'g');

function limpiarComentario(c: string): string {
  return c
    .replace(/^\/\*|\*\/$|^\{-|-\}$/g, '')
    .split('\n')
    .map((l) => l.replace(/^\s*\*?\s?/, '').trimEnd())
    .join('\n')
    .trim();
}

export function definiciones(texto: string, dada = false): Definicion[] {
  const out: Definicion[] = [];
  for (const m of texto.matchAll(RE_DEF)) {
    const desde = m.index! + m[0].indexOf(m[2]!, m[1]!.length);
    // contract: block comment just before the definition, or the first thing inside its body
    const antes = /(\/\*[\s\S]*?\*\/|\{-[\s\S]*?-\})\s*$/.exec(texto.slice(Math.max(0, m.index! - 2000), m.index!));
    const despues = /^\s*\{\s*(\/\*[\s\S]*?\*\/|\{-[\s\S]*?-\})/.exec(texto.slice(m.index! + m[0].length));
    const c = despues?.[1] ?? antes?.[1];
    out.push({
      nombre: m[2]!,
      tipo: m[1] as Definicion['tipo'],
      params: m[3]!.split(',').map((p) => p.trim()).filter(Boolean),
      desde,
      contrato: c && /PROP[OÓ]SITO|PRECONDICI|PAR[AÁ]METRO|TIPO/i.test(c) ? limpiarComentario(c) : undefined,
      dada,
    });
  }
  return out;
}

/** Built-in commands, expressions and values, with a one-line description. */
const PRIMITIVAS: { nombre: string; firma: string; desc: string; tipo: 'comando' | 'expresion' | 'valor' }[] = [
  { nombre: 'Poner', firma: 'Poner(color)', desc: 'Pone una bolita del color en la celda actual.', tipo: 'comando' },
  { nombre: 'Sacar', firma: 'Sacar(color)', desc: 'Saca una bolita del color de la celda actual. Falla si no hay.', tipo: 'comando' },
  { nombre: 'Mover', firma: 'Mover(dirección)', desc: 'Mueve el cabezal una celda. Falla si se cae del tablero.', tipo: 'comando' },
  { nombre: 'IrAlBorde', firma: 'IrAlBorde(dirección)', desc: 'Lleva el cabezal al borde del tablero en esa dirección.', tipo: 'comando' },
  { nombre: 'VaciarTablero', firma: 'VaciarTablero()', desc: 'Saca todas las bolitas del tablero.', tipo: 'comando' },
  { nombre: 'BOOM', firma: 'BOOM("mensaje")', desc: 'Hace fallar el programa con ese mensaje.', tipo: 'comando' },
  { nombre: 'hayBolitas', firma: 'hayBolitas(color)', desc: 'Si hay al menos una bolita de ese color en la celda actual.', tipo: 'expresion' },
  { nombre: 'nroBolitas', firma: 'nroBolitas(color)', desc: 'Cuántas bolitas de ese color hay en la celda actual.', tipo: 'expresion' },
  { nombre: 'puedeMover', firma: 'puedeMover(dirección)', desc: 'Si el cabezal se puede mover en esa dirección sin caerse.', tipo: 'expresion' },
  { nombre: 'siguiente', firma: 'siguiente(valor)', desc: 'El siguiente color, dirección o número.', tipo: 'expresion' },
  { nombre: 'previo', firma: 'previo(valor)', desc: 'El color, dirección o número anterior.', tipo: 'expresion' },
  { nombre: 'opuesto', firma: 'opuesto(valor)', desc: 'La dirección opuesta (o el número con el signo cambiado).', tipo: 'expresion' },
  ...['Azul', 'Negro', 'Rojo', 'Verde'].map((c) => ({ nombre: c, firma: c, desc: 'Color.', tipo: 'valor' as const })),
  ...['Norte', 'Este', 'Sur', 'Oeste'].map((d) => ({ nombre: d, firma: d, desc: 'Dirección.', tipo: 'valor' as const })),
  { nombre: 'True', firma: 'True', desc: 'Booleano verdadero.', tipo: 'valor' },
  { nombre: 'False', firma: 'False', desc: 'Booleano falso.', tipo: 'valor' },
];
const PALABRAS = ['program', 'procedure', 'function', 'return', 'repeat', 'while', 'if', 'elseif', 'else', 'not', 'div', 'mod'];

const ES_ID = new RegExp(`^${ID}$`);
function palabraEn(state: EditorState, pos: number): { desde: number; hasta: number; texto: string } | null {
  const w = state.wordAt(pos);
  if (!w) return null;
  const texto = state.sliceDoc(w.from, w.to);
  return ES_ID.test(texto) ? { desde: w.from, hasta: w.to, texto } : null;
}

const firma = (d: Definicion) => `${d.tipo} ${d.nombre}(${d.params.join(', ')})`;

/** Tab indents (or inserts the indentation at the cursor), Shift+Tab unindents. */
const tab: Command = (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  if (state.selection.ranges.some((r) => !r.empty)) return indentMore(view);
  const unidad = state.facet(indentUnit);
  view.dispatch(
    state.update(state.changeByRange((r) => ({ changes: { from: r.from, insert: unidad }, range: EditorSelection.cursor(r.from + unidad.length) })), {
      scrollIntoView: true,
      userEvent: 'input.indent',
    }),
  );
  return true;
};

export function ide(opts: { api: () => string | undefined; onAviso?: (msg: string) => void }): Extension {
  const todas = (state: EditorState) => [...definiciones(state.doc.toString()), ...definiciones(opts.api() ?? '', true)];

  /** go to the definition of the name under `pos` */
  const irA = (view: EditorView, pos: number): boolean => {
    const w = palabraEn(view.state, pos);
    if (!w) return false;
    const d = todas(view.state).find((x) => x.nombre === w.texto);
    if (!d) {
      const p = PRIMITIVAS.find((x) => x.nombre === w.texto);
      opts.onAviso?.(p ? `${p.firma} es parte de Gobstones: ${p.desc}` : `No encontré la definición de "${w.texto}".`);
      return true;
    }
    if (d.dada) {
      opts.onAviso?.(`${firma(d)} está en el código disponible del ejercicio (en el enunciado).`);
      return true;
    }
    view.dispatch({ selection: EditorSelection.range(d.desde, d.desde + d.nombre.length), effects: EditorView.scrollIntoView(d.desde, { y: 'center' }) });
    view.focus();
    return true;
  };

  const hover = hoverTooltip((view, pos) => {
    const w = palabraEn(view.state, pos);
    if (!w) return null;
    const d = todas(view.state).find((x) => x.nombre === w.texto);
    const p = d ? null : PRIMITIVAS.find((x) => x.nombre === w.texto);
    if (!d && !p) return null;
    return {
      pos: w.desde,
      end: w.hasta,
      above: true,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cm-ide-tip';
        const t = document.createElement('code');
        t.textContent = d ? firma(d) : p!.firma;
        dom.appendChild(t);
        const cuerpo = document.createElement('div');
        cuerpo.className = 'cm-ide-contrato';
        cuerpo.textContent = d ? (d.contrato ?? 'Sin contrato (PROPÓSITO / PRECONDICIONES).') : p!.desc;
        dom.appendChild(cuerpo);
        if (d) {
          const pie = document.createElement('div');
          pie.className = 'cm-ide-pie';
          pie.textContent = d.dada ? 'Definido en el código disponible del ejercicio' : `${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'}+clic o F12: ir a la definición`;
          dom.appendChild(pie);
        }
        return { dom };
      },
    };
  });

  const completar = (ctx: CompletionContext): CompletionResult | null => {
    const w = ctx.matchBefore(new RegExp(`${ID}$`));
    if (!w || (w.from === w.to && !ctx.explicit)) return null;
    const vistos = new Set<string>();
    const ops: Completion[] = [];
    for (const d of todas(ctx.state)) {
      if (vistos.has(d.nombre)) continue;
      vistos.add(d.nombre);
      const args = d.params.map((p) => '${' + p + '}').join(', ');
      ops.push(snippetCompletion(`${d.nombre}(${args})`, { label: d.nombre, detail: `(${d.params.join(', ')})`, info: d.contrato, type: d.tipo === 'procedure' ? 'method' : 'function', boost: 2 }));
    }
    for (const p of PRIMITIVAS) {
      if (vistos.has(p.nombre)) continue;
      if (p.tipo === 'valor') ops.push({ label: p.nombre, info: p.desc, type: 'constant' });
      else ops.push(snippetCompletion(p.firma.replace(/\(([^)]*)\)/, (_, a: string) => '(' + (a ? '${' + a + '}' : '') + ')'), { label: p.nombre, info: p.desc, type: p.tipo === 'comando' ? 'method' : 'function' }));
    }
    for (const k of PALABRAS) ops.push({ label: k, type: 'keyword', boost: -1 });
    return { from: w.from, options: ops, validFor: new RegExp(`^${ID}?$`) };
  };

  return [
    indentUnit.of('  '),
    Prec.high(keymap.of([{ key: 'Tab', run: tab, shift: indentLess }, { key: 'F12', run: (v) => irA(v, v.state.selection.main.head) }])),
    EditorView.domEventHandlers({
      mousedown(ev, view) {
        if (!(ev.metaKey || ev.ctrlKey) || ev.button !== 0) return false;
        const pos = view.posAtCoords({ x: ev.clientX, y: ev.clientY });
        if (pos == null || !palabraEn(view.state, pos)) return false;
        ev.preventDefault();
        return irA(view, pos);
      },
    }),
    hover,
    EditorState.languageData.of(() => [{ autocomplete: completar }]),
  ];
}
