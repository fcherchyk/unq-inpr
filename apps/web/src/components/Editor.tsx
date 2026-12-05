import { StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { Annotation, Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { Diagnostic } from '@pg/lang-core';
import { ide } from './ide.ts';
import { PALABRAS, primitivasGobstones, type PrimitivaDisp } from '../primitivas.ts';

const KEYWORDS = /^(program|procedure|function|return|repeat|while|if|elseif|else|not|div|mod)\b/;
const CONSTS = /^(True|False|Azul|Negro|Rojo|Verde|Norte|Este|Sur|Oeste)\b/;

const gobstones = StreamLanguage.define<{ bloque: '' | '*/' | '-}'; nivel: number }>({
  name: 'gobstones',
  startState: () => ({ bloque: '', nivel: 0 }),
  copyState: (s) => ({ ...s }),
  // indentation follows the open braces; a line starting with } goes one level back
  indent: (st, textAfter, cx) => (st.bloque ? null : Math.max(0, st.nivel - (/^\s*\}/.test(textAfter) ? 1 : 0)) * cx.unit),
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, indentOnInput: /^\s*\}$/ },
  token(stream, st) {
    if (st.bloque) {
      while (!stream.eol()) {
        if (stream.match(st.bloque)) {
          st.bloque = '';
          break;
        }
        stream.next();
      }
      return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match('/*')) { st.bloque = '*/'; return 'comment'; }
    if (stream.match('{-')) { st.bloque = '-}'; return 'comment'; }
    if (stream.match('//') || stream.match('--') || stream.match('#')) { stream.skipToEnd(); return 'comment'; }
    if (stream.eat('{')) { st.nivel++; return null; }
    if (stream.eat('}')) { st.nivel = Math.max(0, st.nivel - 1); return null; }
    if (stream.match(/^"[^"]*"/)) return 'string';
    if (stream.match(/^\d+/)) return 'number';
    if (stream.match(KEYWORDS)) return 'keyword';
    if (stream.match(CONSTS)) return 'atom';
    if (stream.match(/^[A-ZÁÉÍÓÚÑ][\wáéíóúñÁÉÍÓÚÑ]*/)) return 'typeName';
    if (stream.match(/^[a-záéíóúñ][\wáéíóúñÁÉÍÓÚÑ]*/)) return 'variableName';
    stream.next();
    return null;
  },
});

const estilo = HighlightStyle.define([
  { tag: t.keyword, color: '#8250df', fontWeight: '600' },
  { tag: t.atom, color: '#0550ae' },
  { tag: t.number, color: '#0a3069' },
  { tag: t.string, color: '#0a3069' },
  { tag: t.comment, color: '#6e7781', fontStyle: 'italic' },
  { tag: t.typeName, color: '#953800' },
]);

export interface Resaltado {
  desde: number;
  hasta: number;
  clase: string;
}
const setResaltados = StateEffect.define<Resaltado[]>();
/** marks changes that come from `valor` (not typed): they are not reported back through onChange */
const externo = Annotation.define<boolean>();
const resaltados = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setResaltados)) continue;
      const b = new RangeSetBuilder<Decoration>();
      const doc = tr.state.doc;
      const lines: { pos: number; clase: string }[] = [];
      for (const r of e.value)
        for (let l = Math.max(1, r.desde); l <= Math.min(doc.lines, r.hasta); l++) lines.push({ pos: doc.line(l).from, clase: r.clase });
      lines.sort((a, b) => a.pos - b.pos);
      for (const l of lines) b.add(l.pos, l.pos, Decoration.line({ class: l.clase }));
      deco = b.finish();
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface Props {
  valor: string;
  onChange?: (v: string) => void;
  soloLectura?: boolean;
  /** live diagnostics (syntax, locked tools) */
  diagnosticos?: (codigo: string) => Diagnostic[];
  resaltar?: Resaltado[];
  onSeleccion?: (desde: number, hasta: number) => void;
  alto?: string;
  /** what can be used besides the code's own definitions: for autocompletion, hover and Ctrl+click */
  primitivas?: PrimitivaDisp[];
  /** keywords of the unlocked tools (all of them if missing) */
  palabras?: string[];
  /** Ctrl/⌘+click on a primitive */
  onIrAPrimitiva?: (p: PrimitivaDisp) => void;
  /** messages from the editor (e.g. go to a definition that is not in this code) */
  onAviso?: (msg: string) => void;
}

export function Editor({ valor, onChange, soloLectura, diagnosticos, resaltar, onSeleccion, alto = '100%', primitivas, palabras, onIrAPrimitiva, onAviso }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, diagnosticos, onSeleccion, primitivas, palabras, onIrAPrimitiva, onAviso });
  cb.current = { onChange, diagnosticos, onSeleccion, primitivas, palabras, onIrAPrimitiva, onAviso };
  const ro = useRef(new Compartment());

  useEffect(() => {
    const lint = linter(
      (v) => {
        const f = cb.current.diagnosticos;
        if (!f) return [];
        const doc = v.state.doc;
        return f(doc.toString()).map((d): CmDiagnostic => {
          const line = d.loc ? doc.line(Math.min(Math.max(1, d.loc.line), doc.lines)) : doc.line(1);
          const from = d.loc ? Math.min(line.from + Math.max(0, d.loc.col - 1), line.to) : 0;
          return { from, to: Math.max(from + 1, Math.min(line.to, from + 1)), severity: d.severity === 'warning' ? 'warning' : 'error', message: d.message };
        });
      },
      { delay: 400 },
    );
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: valor,
        extensions: [
          ide({
            primitivas: () => cb.current.primitivas ?? primitivasGobstones(null),
            palabras: () => cb.current.palabras ?? PALABRAS.map((p) => p.palabra),
            onIrAPrimitiva: (p) => (cb.current.onIrAPrimitiva ? cb.current.onIrAPrimitiva(p) : cb.current.onAviso?.(`${p.firma}: ${p.contrato ?? ''}`)),
            onAviso: (m) => cb.current.onAviso?.(m),
          }),
          basicSetup,
          gobstones,
          syntaxHighlighting(estilo),
          lint,
          lintGutter(),
          resaltados,
          ro.current.of([EditorState.readOnly.of(!!soloLectura), EditorView.editable.of(!soloLectura)]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((tr) => tr.annotation(externo))) cb.current.onChange?.(u.state.doc.toString());
            if (u.selectionSet && cb.current.onSeleccion) {
              const sel = u.state.selection.main;
              const a = u.state.doc.lineAt(sel.from).number;
              const b = u.state.doc.lineAt(sel.to).number;
              cb.current.onSeleccion(a, b);
            }
          }),
          EditorView.theme({ '&': { height: alto, fontSize: '14px' }, '.cm-scroller': { fontFamily: 'ui-monospace, Menlo, Consolas, monospace' } }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // external value changes (e.g. loading a submission)
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== valor) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: valor }, annotations: externo.of(true) });
  }, [valor]);

  useEffect(() => {
    view.current?.dispatch({ effects: setResaltados.of(resaltar ?? []) });
  }, [resaltar]);

  useEffect(() => {
    view.current?.dispatch({ effects: ro.current.reconfigure([EditorState.readOnly.of(!!soloLectura), EditorView.editable.of(!soloLectura)]) });
  }, [soloLectura]);

  return <div className="editor" ref={host} />;
}
