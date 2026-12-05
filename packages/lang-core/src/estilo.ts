import type { Diagnostic } from './errors.ts';
import { tokenize, type Comment, type Token } from './lexer.ts';

/**
 * Style warnings: suggestions that never block a submission.
 * - Indentation: a block's content goes one level deeper than its header, and its "}" lines up with the header.
 * - Nesting: at most one control block (repeat / while / if) inside a procedure, function or program; a block
 *   inside another one is a sign that the inner part is a subtask of its own.
 */
export interface OpcionesEstilo {
  /** suggest subtasks for nested blocks (only makes sense once procedures are unlocked); default true */
  subtareas?: boolean;
}

const CONTROL = new Set(['repeat', 'while', 'if', 'elseif', 'else']);

interface Linea {
  n: number; // 1-based
  /** first token of the line, if the line starts with one (not a comment, not inside parentheses) */
  token?: Token;
  /** brace depth the line's content belongs to */
  nivel: number;
  /** a comment starts the line */
  comentario?: Comment;
  /** the line is inside a block comment that started on an earlier line */
  dentroDeComentario?: Comment;
}

const anchoSangria = (linea: string) => {
  const m = /^[ \t]*/.exec(linea)![0];
  return [...m].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
};

function analizar(src: string): { lineas: Linea[]; tokens: Token[]; comments: Comment[] } | null {
  let tk: ReturnType<typeof tokenize>;
  try {
    tk = tokenize(src);
  } catch {
    return null;
  }
  const { tokens, comments } = tk;
  const textos = src.split('\n');
  const lineas: Linea[] = textos.map((_, i) => ({ n: i + 1, nivel: 0 }));
  // brace depth before each token, and paren depth
  let llaves = 0;
  let parens = 0;
  const vistas = new Set<number>();
  const profAntes: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    profAntes[i] = llaves;
    if (t.kind !== 'eof' && !vistas.has(t.loc.line)) {
      vistas.add(t.loc.line);
      const l = lineas[t.loc.line - 1]!;
      const primeroDeLinea = !textos[t.loc.line - 1]!.slice(0, t.loc.col - 1).trim();
      if (primeroDeLinea && parens === 0) {
        l.token = t;
        l.nivel = t.value === '}' ? Math.max(0, llaves - 1) : llaves;
      }
    }
    if (t.value === '{') llaves++;
    else if (t.value === '}') llaves = Math.max(0, llaves - 1);
    else if (t.value === '(') parens++;
    else if (t.value === ')') parens = Math.max(0, parens - 1);
  }
  // comments that start a line: they belong to the level of the code around them
  for (const c of comments) {
    const l = lineas[c.loc.line - 1]!;
    const primero = !textos[c.loc.line - 1]!.slice(0, c.loc.col - 1).trim();
    const idx = tokens.findIndex((t) => t.loc.offset >= c.end);
    const sig = tokens[idx];
    const ant = idx > 0 ? tokens[idx - 1] : undefined;
    if (primero && !l.token) {
      l.comentario = c;
      // a contract between the signature and the "{" (the guide's style) goes one level in
      l.nivel = (idx >= 0 ? profAntes[idx]! : 0) + (sig?.value === '{' && ant?.value === ')' ? 1 : 0);
    }
    const ultima = src.slice(0, c.end).split('\n').length;
    for (let n = c.loc.line + 1; n <= ultima; n++) lineas[n - 1]!.dentroDeComentario = c;
  }
  return { lineas, tokens, comments };
}

/** the unit of indentation the student uses: the first indented line, else 2 spaces */
function unidadDe(src: string, lineas: Linea[]): number {
  const textos = src.split('\n');
  for (const l of lineas) {
    if (!l.token || l.nivel === 0) continue;
    const w = anchoSangria(textos[l.n - 1]!);
    if (w > 0 && w % l.nivel === 0) return w / l.nivel;
    if (w > 0) return 2;
  }
  return 2;
}

function avisosIndentacion(src: string, lineas: Linea[]): Diagnostic[] {
  const textos = src.split('\n');
  const unidad = unidadDe(src, lineas);
  const out: Diagnostic[] = [];
  for (const l of lineas) {
    if (!l.token || l.dentroDeComentario) continue;
    const esperado = l.nivel * unidad;
    const real = anchoSangria(textos[l.n - 1]!);
    if (real === esperado) continue;
    out.push({
      code: 'STYLE_INDENT',
      severity: 'warning',
      message:
        l.token.value === '}'
          ? `Indentación: esta llave tendría que quedar alineada con la línea que abre el bloque (${esperado} espacios).`
          : l.nivel === 0
            ? 'Indentación: esta línea no está adentro de ningún bloque, tendría que empezar sin espacios.'
            : `Indentación: esta línea está adentro de ${l.nivel === 1 ? 'un bloque' : `${l.nivel} bloques`}, tendría que empezar con ${esperado} espacios.`,
      loc: { line: l.n, col: 1, offset: src.split('\n').slice(0, l.n - 1).join('\n').length + (l.n > 1 ? 1 : 0) },
    });
  }
  return out;
}

type Bloque = { tipo: 'def' | 'control' | 'otro'; palabra: string };

/** what opens the block of the "{" at index k */
function cabecera(tokens: Token[], k: number): Bloque & { token?: Token } {
  const prev = tokens[k - 1];
  if (!prev) return { tipo: 'otro', palabra: '' };
  if (prev.value === 'program') return { tipo: 'def', palabra: 'program' };
  if (prev.value === 'else') return { tipo: 'control', palabra: 'else', token: prev };
  if (prev.value !== ')') return { tipo: 'otro', palabra: '' };
  let prof = 0;
  let m = k - 1;
  for (; m >= 0; m--) {
    if (tokens[m]!.value === ')') prof++;
    else if (tokens[m]!.value === '(' && --prof === 0) break;
  }
  const h = tokens[m - 1];
  if (h && h.kind === 'keyword' && CONTROL.has(h.value)) return { tipo: 'control', palabra: h.value, token: h };
  const d = tokens[m - 2];
  if (d && (d.value === 'procedure' || d.value === 'function')) return { tipo: 'def', palabra: d.value };
  return { tipo: 'otro', palabra: '' };
}

const nombreBloque = (p: string) => (p === 'else' || p === 'elseif' ? 'else' : p);

function avisosAnidacion(tokens: Token[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const pila: Bloque[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.value === '}') {
      pila.pop();
      continue;
    }
    if (t.value !== '{') continue;
    const b = cabecera(tokens, k);
    const padre = pila.at(-1);
    // "else" / "elseif" belong to their "if": only the opening block counts
    if (b.tipo === 'control' && b.token && b.palabra !== 'else' && b.palabra !== 'elseif' && padre?.tipo === 'control') {
      out.push({
        code: 'STYLE_NESTING',
        severity: 'warning',
        message: `Hay un "${b.palabra}" adentro de un "${nombreBloque(padre.palabra)}": conviene separar lo de adentro del "${nombreBloque(padre.palabra)}" en una subtarea (un procedimiento o función nuevo) y usarla ahí.`,
        loc: b.token.loc,
      });
    }
    pila.push({ tipo: b.tipo, palabra: b.palabra });
  }
  return out;
}

/** Style warnings of a source (never errors; a source that does not tokenize gives none). */
export function avisosEstilo(src: string, opts: OpcionesEstilo = {}): Diagnostic[] {
  const a = analizar(src);
  if (!a) return [];
  const out = avisosIndentacion(src, a.lineas);
  if (opts.subtareas ?? true) out.push(...avisosAnidacion(a.tokens));
  return out.sort((x, y) => (x.loc?.line ?? 0) - (y.loc?.line ?? 0));
}

/**
 * The same source, re-indented: every line at its block's level, with the unit the student already uses (or 2
 * spaces). Lines inside parentheses and the inner lines of block comments keep their position relative to where
 * they started.
 */
export function reindentar(src: string): string {
  const a = analizar(src);
  if (!a) return src;
  const unidad = unidadDe(src, a.lineas);
  const textos = src.split('\n');
  const corrimiento = new Map<Comment, number>();
  let ultimoDelta = 0;
  return textos
    .map((texto, i) => {
      const l = a.lineas[i]!;
      if (!texto.trim()) return '';
      const real = anchoSangria(texto);
      if (l.dentroDeComentario) {
        const delta = corrimiento.get(l.dentroDeComentario) ?? 0;
        return ' '.repeat(Math.max(0, real + delta)) + texto.trimStart();
      }
      if (l.token || l.comentario) {
        const esperado = l.nivel * unidad;
        ultimoDelta = esperado - real;
        if (l.comentario) corrimiento.set(l.comentario, ultimoDelta);
        return ' '.repeat(esperado) + texto.trimStart();
      }
      // a continuation line (inside parentheses): moves with the line before
      return ' '.repeat(Math.max(0, real + ultimoDelta)) + texto.trimStart();
    })
    .join('\n');
}
