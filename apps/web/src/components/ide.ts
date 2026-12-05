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
import { TODAS_GOBSTONES, type PrimitivaDisp } from '../primitivas.ts';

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
    // after the signature: before the "{" (the guide's style) or first thing inside the body
    const despues = /^\s*(\/\*[\s\S]*?\*\/|\{-[\s\S]*?-\})\s*\{|^\s*\{\s*(\/\*[\s\S]*?\*\/|\{-[\s\S]*?-\})/.exec(texto.slice(m.index! + m[0].length));
    const c = despues?.[1] ?? despues?.[2] ?? antes?.[1];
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

const ORIGEN_TXT: Record<PrimitivaDisp['origen'], string> = { gobstones: 'Primitiva de Gobstones', ejercicio: 'Primitiva del ejercicio', biblioteca: 'De tu biblioteca' };

export interface OpcionesIde {
  /** what the student can use besides their own definitions (Gobstones' unlocked primitives, the exercise's, the library) */
  primitivas: () => PrimitivaDisp[];
  /** keywords of the unlocked tools */
  palabras: () => string[];
  /** Ctrl/⌘+click or F12 on a primitive: show its signature and contract */
  onIrAPrimitiva?: (p: PrimitivaDisp) => void;
  onAviso?: (msg: string) => void;
}

export function ide(opts: OpcionesIde): Extension {
  const propias = (state: EditorState) => definiciones(state.doc.toString());
  /** a primitive by name: the available ones first, then any Gobstones one (it may be locked) */
  const primitiva = (nombre: string) => opts.primitivas().find((p) => p.nombre === nombre) ?? TODAS_GOBSTONES.get(nombre);

  /** go to the definition of the name under `pos` (or to the signature of a primitive) */
  const irA = (view: EditorView, pos: number): boolean => {
    const w = palabraEn(view.state, pos);
    if (!w) return false;
    const d = propias(view.state).find((x) => x.nombre === w.texto);
    if (d) {
      view.dispatch({ selection: EditorSelection.range(d.desde, d.desde + d.nombre.length), effects: EditorView.scrollIntoView(d.desde, { y: 'center' }) });
      view.focus();
      return true;
    }
    const p = primitiva(w.texto);
    if (p && opts.onIrAPrimitiva) opts.onIrAPrimitiva(p);
    else opts.onAviso?.(p ? `${p.firma}: ${p.contrato ?? ''}` : `No encontré la definición de "${w.texto}".`);
    return true;
  };

  const hover = hoverTooltip((view, pos) => {
    const w = palabraEn(view.state, pos);
    if (!w) return null;
    const d = propias(view.state).find((x) => x.nombre === w.texto);
    const p = d ? null : primitiva(w.texto);
    if (!d && !p) return null;
    const tecla = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl';
    return {
      pos: w.desde,
      end: w.hasta,
      above: true,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cm-ide-tip';
        const t = document.createElement('code');
        t.textContent = d ? firma(d) : p!.tipoValor ? `${p!.nombre}: ${p!.tipoValor}` : p!.firma;
        dom.appendChild(t);
        const cuerpo = document.createElement('div');
        cuerpo.className = 'cm-ide-contrato';
        cuerpo.textContent = d ? (d.contrato ?? 'Sin contrato (PROPÓSITO / PRECONDICIONES).') : (p!.contrato ?? 'Sin contrato.');
        dom.appendChild(cuerpo);
        const pie = document.createElement('div');
        pie.className = 'cm-ide-pie';
        if (d) pie.textContent = `${tecla}+clic o F12: ir a la definición`;
        else if (p!.tipo !== 'valor') {
          const disponible = opts.primitivas().some((x) => x.nombre === p!.nombre);
          pie.textContent = disponible
            ? `${ORIGEN_TXT[p!.origen]}${p!.ejercicio ? ` («${p!.ejercicio.titulo}»)` : ''} · ${tecla}+clic: ver en Primitivas`
            : 'Todavía no está habilitada en este ejercicio.';
        }
        if (pie.textContent) dom.appendChild(pie);
        return { dom };
      },
    };
  });

  const completar = (ctx: CompletionContext): CompletionResult | null => {
    const w = ctx.matchBefore(new RegExp(`${ID}$`));
    if (!w || (w.from === w.to && !ctx.explicit)) return null;
    const vistos = new Set<string>();
    const ops: Completion[] = [];
    const conArgs = (nombre: string, params: string[]) => `${nombre}(${params.map((p) => '${' + p + '}').join(', ')})`;
    for (const d of propias(ctx.state)) {
      if (vistos.has(d.nombre)) continue;
      vistos.add(d.nombre);
      ops.push(snippetCompletion(conArgs(d.nombre, d.params), { label: d.nombre, detail: `(${d.params.join(', ')})`, info: d.contrato, type: d.tipo === 'procedure' ? 'method' : 'function', boost: 3 }));
    }
    for (const p of opts.primitivas()) {
      if (vistos.has(p.nombre)) continue;
      vistos.add(p.nombre);
      if (p.tipo === 'valor') ops.push({ label: p.nombre, detail: p.tipoValor, info: p.contrato, type: 'enum', boost: 1 });
      else
        ops.push(
          snippetCompletion(conArgs(p.nombre, p.params), {
            label: p.nombre,
            detail: `(${p.params.join(', ')})${p.origen === 'gobstones' ? '' : p.origen === 'biblioteca' ? ' · biblioteca' : ' · ejercicio'}`,
            info: p.contrato,
            type: p.tipo === 'procedure' ? 'method' : 'function',
            boost: p.origen === 'gobstones' ? 1 : 2,
          }),
        );
    }
    for (const k of opts.palabras()) ops.push({ label: k, type: 'keyword', boost: -1 });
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
