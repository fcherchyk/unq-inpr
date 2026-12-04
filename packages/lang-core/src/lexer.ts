import { Loc, syntaxError } from './errors.ts';

export type TokenKind = 'upper' | 'lower' | 'number' | 'string' | 'keyword' | 'punct' | 'eof';

export interface Token {
  kind: TokenKind;
  value: string;
  loc: Loc;
  end: number; // offset after the token
}

export interface Comment {
  text: string; // without delimiters
  block: boolean;
  loc: Loc;
  end: number;
}

export const KEYWORDS = new Set([
  'program',
  'procedure',
  'function',
  'return',
  'repeat',
  'while',
  'if',
  'elseif',
  'else',
  'not',
  'div',
  'mod',
  'True',
  'False',
]);

// Longest first so that ":=" wins over ":" etc.
const PUNCT = ['&&', '||', ':=', '==', '/=', '<=', '>=', '{', '}', '(', ')', ',', ';', '<', '>', '+', '-', '*', '^'];

const LETTER = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ_]/;
const IDENT_CHAR = /[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ_']/;

export function tokenize(src: string): { tokens: Token[]; comments: Comment[] } {
  const tokens: Token[] = [];
  const comments: Comment[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const loc = (): Loc => ({ line, col, offset: i });
  const advance = (n = 1) => {
    for (let k = 0; k < n; k++) {
      if (src[i] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      advance();
      continue;
    }
    // line comments: //, --, #
    if (src.startsWith('//', i) || src.startsWith('--', i) || c === '#') {
      const start = loc();
      const skip = c === '#' ? 1 : 2;
      advance(skip);
      let text = '';
      while (i < src.length && src[i] !== '\n') {
        text += src[i];
        advance();
      }
      comments.push({ text, block: false, loc: start, end: i });
      continue;
    }
    // block comments: /* */ and {- -}
    if (src.startsWith('/*', i) || src.startsWith('{-', i)) {
      const start = loc();
      const close = src.startsWith('/*', i) ? '*/' : '-}';
      advance(2);
      let text = '';
      while (i < src.length && !src.startsWith(close, i)) {
        text += src[i];
        advance();
      }
      if (i >= src.length) throw syntaxError('El comentario no está cerrado. Falta "' + close + '".', start);
      advance(2);
      comments.push({ text, block: true, loc: start, end: i });
      continue;
    }
    if (/[0-9]/.test(c)) {
      const start = loc();
      let v = '';
      while (i < src.length && /[0-9]/.test(src[i])) {
        v += src[i];
        advance();
      }
      if (i < src.length && LETTER.test(src[i])) {
        throw syntaxError(`"${v}${src[i]}..." no es un número ni un nombre válido.`, start);
      }
      tokens.push({ kind: 'number', value: v, loc: start, end: i });
      continue;
    }
    if (c === '"') {
      const start = loc();
      advance();
      let v = '';
      while (i < src.length && src[i] !== '"' && src[i] !== '\n') {
        v += src[i];
        advance();
      }
      if (src[i] !== '"') throw syntaxError('El texto no está cerrado. Falta una comilla (").', start);
      advance();
      tokens.push({ kind: 'string', value: v, loc: start, end: i });
      continue;
    }
    if (LETTER.test(c)) {
      const start = loc();
      let v = '';
      while (i < src.length && IDENT_CHAR.test(src[i])) {
        v += src[i];
        advance();
      }
      const kind: TokenKind = KEYWORDS.has(v) ? 'keyword' : /^[A-ZÁÉÍÓÚÜÑ]/.test(v) ? 'upper' : 'lower';
      tokens.push({ kind, value: v, loc: start, end: i });
      continue;
    }
    const p = PUNCT.find((p) => src.startsWith(p, i));
    if (p) {
      const start = loc();
      advance(p.length);
      tokens.push({ kind: 'punct', value: p, loc: start, end: i });
      continue;
    }
    if (c === '=') throw syntaxError('"=" no existe en Gobstones. Para asignar usá ":=" y para comparar "==".', loc());
    if (c === '!') throw syntaxError('"!" no existe en Gobstones. Para negar usá "not" y para distinto "/=".', loc());
    throw syntaxError(`El símbolo "${c}" no es parte de Gobstones.`, loc());
  }
  tokens.push({ kind: 'eof', value: '', loc: loc(), end: i });
  return { tokens, comments };
}
