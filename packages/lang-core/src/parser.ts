import type { BinOp, Expr, FuncDecl, Param, ProcDecl, ProgramDecl, SourceFile, Stmt } from './ast.ts';
import { COLORS, DIRS } from './ast.ts';
import { syntaxError } from './errors.ts';
import { tokenize, type Token } from './lexer.ts';

function describe(t: Token): string {
  if (t.kind === 'eof') return 'el final del programa';
  return `"${t.value}"`;
}

class Parser {
  private pos = 0;
  constructor(private tokens: Token[]) {}

  peek(n = 0): Token {
    return this.tokens[Math.min(this.pos + n, this.tokens.length - 1)];
  }
  next(): Token {
    const t = this.peek();
    if (t.kind !== 'eof') this.pos++;
    return t;
  }
  is(value: string, n = 0): boolean {
    const t = this.peek(n);
    return (t.kind === 'punct' || t.kind === 'keyword') && t.value === value;
  }
  accept(value: string): boolean {
    if (this.is(value)) {
      this.next();
      return true;
    }
    return false;
  }
  expect(value: string, context: string): Token {
    const t = this.peek();
    if (!this.is(value)) throw syntaxError(`Se esperaba "${value}" ${context}, pero se encontró ${describe(t)}.`, t.loc);
    return this.next();
  }

  // ---------- top level ----------
  file(): Omit<SourceFile, 'comments'> {
    const procs: ProcDecl[] = [];
    const funcs: FuncDecl[] = [];
    let program: ProgramDecl | undefined;
    while (this.peek().kind !== 'eof') {
      const t = this.peek();
      if (this.is('program')) {
        if (program) throw syntaxError('Ya hay un "program" definido. Solo puede haber uno.', t.loc);
        this.next();
        const bodyOffset = this.peek().loc.offset;
        program = { kind: 'Program', body: this.block('después de "program"'), loc: t.loc, bodyOffset };
      } else if (this.is('procedure')) {
        procs.push(this.procedure());
      } else if (this.is('function')) {
        funcs.push(this.function());
      } else if (this.accept(';')) {
        // stray separator
      } else {
        throw syntaxError(
          `Se esperaba "program", "procedure" o "function", pero se encontró ${describe(t)}. Los comandos tienen que ir dentro de un programa o de un procedimiento.`,
          t.loc,
        );
      }
    }
    return { program, procs, funcs };
  }

  procedure(): ProcDecl {
    const kw = this.next();
    const nameTok = this.next();
    if (nameTok.kind === 'lower')
      throw syntaxError(`El nombre de un procedimiento empieza con mayúscula: "${cap(nameTok.value)}" en lugar de "${nameTok.value}".`, nameTok.loc);
    if (nameTok.kind !== 'upper') throw syntaxError(`Se esperaba el nombre del procedimiento, pero se encontró ${describe(nameTok)}.`, nameTok.loc);
    const params = this.params(nameTok.value);
    const bodyOffset = this.peek().loc.offset;
    const body = this.block(`para abrir el cuerpo de "${nameTok.value}"`);
    return { kind: 'ProcDecl', name: nameTok.value, params, body, loc: kw.loc, bodyOffset };
  }

  function(): FuncDecl {
    const kw = this.next();
    const nameTok = this.next();
    if (nameTok.kind === 'upper')
      throw syntaxError(`El nombre de una función empieza con minúscula: "${uncap(nameTok.value)}" en lugar de "${nameTok.value}".`, nameTok.loc);
    if (nameTok.kind !== 'lower') throw syntaxError(`Se esperaba el nombre de la función, pero se encontró ${describe(nameTok)}.`, nameTok.loc);
    const params = this.params(nameTok.value);
    const bodyOffset = this.peek().loc.offset;
    this.expect('{', `para abrir el cuerpo de "${nameTok.value}"`);
    const body: Stmt[] = [];
    while (!this.is('return')) {
      if (this.is('}') || this.peek().kind === 'eof')
        throw syntaxError(`La función "${nameTok.value}" tiene que terminar con "return (...)".`, this.peek().loc);
      body.push(this.stmt());
      this.accept(';');
    }
    this.next(); // return
    const ret = this.expr();
    this.accept(';');
    if (!this.is('}')) throw syntaxError(`"return" tiene que ser lo último de la función "${nameTok.value}".`, this.peek().loc);
    this.next();
    return { kind: 'FuncDecl', name: nameTok.value, params, body, ret, loc: kw.loc, bodyOffset };
  }

  params(owner: string): Param[] {
    this.expect('(', `después de "${owner}"`);
    const params: Param[] = [];
    if (!this.is(')')) {
      do {
        const t = this.next();
        if (t.kind !== 'lower') {
          throw syntaxError(
            t.kind === 'upper'
              ? `Los parámetros se escriben con minúscula: "${uncap(t.value)}" en lugar de "${t.value}".`
              : `Se esperaba el nombre de un parámetro, pero se encontró ${describe(t)}.`,
            t.loc,
          );
        }
        if (params.some((p) => p.name === t.value)) throw syntaxError(`El parámetro "${t.value}" está repetido.`, t.loc);
        params.push({ name: t.value, loc: t.loc });
      } while (this.accept(','));
    }
    this.expect(')', `para cerrar los parámetros de "${owner}"`);
    return params;
  }

  block(context: string): Stmt[] {
    this.expect('{', context);
    const body: Stmt[] = [];
    while (!this.is('}')) {
      if (this.peek().kind === 'eof') throw syntaxError('Falta cerrar una llave "}".', this.peek().loc);
      body.push(this.stmt());
      this.accept(';');
    }
    this.next();
    return body;
  }

  // ---------- statements ----------
  stmt(): Stmt {
    const t = this.peek();
    if (this.is('repeat')) {
      this.next();
      this.expect('(', 'después de "repeat"');
      const count = this.expr();
      this.expect(')', 'para cerrar la cantidad de repeticiones');
      return { kind: 'Repeat', count, body: this.block('para abrir el cuerpo de "repeat"'), loc: t.loc };
    }
    if (this.is('while')) {
      this.next();
      this.expect('(', 'después de "while"');
      const cond = this.expr();
      this.expect(')', 'para cerrar la condición del "while"');
      return { kind: 'While', cond, body: this.block('para abrir el cuerpo de "while"'), loc: t.loc };
    }
    if (this.is('if')) return this.ifStmt();
    if (this.is('return')) throw syntaxError('"return" solo puede ir al final de una función.', t.loc);
    if (this.is('else') || this.is('elseif')) throw syntaxError(`"${t.value}" tiene que ir justo después del bloque de un "if".`, t.loc);
    if (t.kind === 'upper') {
      this.next();
      if (!this.is('(')) {
        throw syntaxError(
          (COLORS as readonly string[]).includes(t.value) || (DIRS as readonly string[]).includes(t.value)
            ? `"${t.value}" es un valor, no un comando.`
            : `Para usar el comando "${t.value}" hay que escribir paréntesis: ${t.value}(...).`,
          t.loc,
        );
      }
      return { kind: 'ProcCall', name: t.value, args: this.args(t.value), loc: t.loc };
    }
    if (t.kind === 'lower') {
      if (this.is(':=', 1)) {
        this.next();
        this.next();
        return { kind: 'Assign', name: t.value, expr: this.expr(), loc: t.loc };
      }
      if (this.is('(', 1))
        throw syntaxError(
          `"${t.value}" empieza con minúscula, así que es una función y no se puede usar como comando. Si es un procedimiento, su nombre empieza con mayúscula.`,
          t.loc,
        );
      throw syntaxError(`"${t.value}" no es un comando. Para asignar una variable escribí ${t.value} := ...`, t.loc);
    }
    throw syntaxError(`Se esperaba un comando, pero se encontró ${describe(t)}.`, t.loc);
  }

  ifStmt(): Stmt {
    const t = this.next();
    const branches: { cond: Expr; body: Stmt[]; loc: typeof t.loc }[] = [];
    const branch = (loc: typeof t.loc) => {
      this.expect('(', 'después de "if"');
      const cond = this.expr();
      this.expect(')', 'para cerrar la condición');
      branches.push({ cond, body: this.block('para abrir el bloque del "if"'), loc });
    };
    branch(t.loc);
    let elseBody: Stmt[] | undefined;
    for (;;) {
      const k = this.peek();
      if (this.accept('elseif')) {
        branch(k.loc);
      } else if (this.is('else') && this.is('if', 1)) {
        this.next();
        this.next();
        branch(k.loc);
      } else if (this.accept('else')) {
        elseBody = this.block('para abrir el bloque del "else"');
        break;
      } else break;
    }
    return { kind: 'If', branches, elseBody, loc: t.loc };
  }

  args(owner: string): Expr[] {
    this.expect('(', `después de "${owner}"`);
    const args: Expr[] = [];
    if (owner === 'BOOM' && this.peek().kind === 'string') {
      const t = this.next();
      args.push({ kind: 'Str', value: t.value, loc: t.loc });
    } else if (!this.is(')')) {
      do args.push(this.expr());
      while (this.accept(','));
    }
    this.expect(')', `para cerrar los argumentos de "${owner}"`);
    return args;
  }

  // ---------- expressions ----------
  expr(): Expr {
    return this.or();
  }
  or(): Expr {
    let left = this.and();
    while (this.is('||')) {
      const t = this.next();
      left = { kind: 'Bin', op: '||', left, right: this.and(), loc: t.loc };
    }
    return left;
  }
  and(): Expr {
    let left = this.not();
    while (this.is('&&')) {
      const t = this.next();
      left = { kind: 'Bin', op: '&&', left, right: this.not(), loc: t.loc };
    }
    return left;
  }
  not(): Expr {
    if (this.is('not')) {
      const t = this.next();
      return { kind: 'Un', op: 'not', expr: this.not(), loc: t.loc };
    }
    return this.cmp();
  }
  cmp(): Expr {
    const left = this.add();
    for (const op of ['==', '/=', '<=', '>=', '<', '>'] as BinOp[]) {
      if (this.is(op)) {
        const t = this.next();
        const right = this.add();
        for (const op2 of ['==', '/=', '<=', '>=', '<', '>'])
          if (this.is(op2)) throw syntaxError('No se pueden encadenar comparaciones. Usá && para combinarlas.', this.peek().loc);
        return { kind: 'Bin', op, left, right, loc: t.loc };
      }
    }
    return left;
  }
  add(): Expr {
    let left = this.mul();
    while (this.is('+') || this.is('-')) {
      const t = this.next();
      left = { kind: 'Bin', op: t.value as BinOp, left, right: this.mul(), loc: t.loc };
    }
    return left;
  }
  mul(): Expr {
    let left = this.pow();
    while (this.is('*') || this.is('div') || this.is('mod')) {
      const t = this.next();
      left = { kind: 'Bin', op: t.value as BinOp, left, right: this.pow(), loc: t.loc };
    }
    return left;
  }
  pow(): Expr {
    const left = this.unary();
    if (this.is('^')) {
      const t = this.next();
      return { kind: 'Bin', op: '^', left, right: this.pow(), loc: t.loc };
    }
    return left;
  }
  unary(): Expr {
    if (this.is('-')) {
      const t = this.next();
      return { kind: 'Un', op: '-', expr: this.unary(), loc: t.loc };
    }
    return this.primary();
  }
  primary(): Expr {
    const t = this.peek();
    if (t.kind === 'number') {
      this.next();
      return { kind: 'Num', value: Number(t.value), loc: t.loc };
    }
    if (this.is('True') || this.is('False')) {
      this.next();
      return { kind: 'Bool', value: t.value === 'True', loc: t.loc };
    }
    if (this.accept('(')) {
      const e = this.expr();
      this.expect(')', 'para cerrar el paréntesis');
      return e;
    }
    if (t.kind === 'upper') {
      this.next();
      if ((COLORS as readonly string[]).includes(t.value) || (DIRS as readonly string[]).includes(t.value))
        return { kind: 'Const', value: t.value, loc: t.loc };
      if (this.is('('))
        throw syntaxError(`"${t.value}" es un procedimiento (empieza con mayúscula) y no devuelve un valor. Las funciones empiezan con minúscula.`, t.loc);
      throw syntaxError(`"${t.value}" no es un valor conocido. Los colores son Azul, Negro, Rojo y Verde; las direcciones, Norte, Este, Sur y Oeste.`, t.loc);
    }
    if (t.kind === 'lower') {
      this.next();
      if (this.is('(')) return { kind: 'Call', name: t.value, args: this.args(t.value), loc: t.loc };
      return { kind: 'Var', name: t.value, loc: t.loc };
    }
    if (t.kind === 'string') throw syntaxError('Los textos solo se pueden usar dentro de BOOM("...").', t.loc);
    throw syntaxError(`Se esperaba un valor o una expresión, pero se encontró ${describe(t)}.`, t.loc);
  }
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function uncap(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** Parses a whole source file. Throws GobstonesError('SYNTAX') on error. */
export function parse(src: string): SourceFile {
  const { tokens, comments } = tokenize(src);
  const p = new Parser(tokens);
  return { ...p.file(), comments };
}

/** Parses what a test runs: a procedure call (`Dibujar()`), a function call (`contar(Rojo)`) or `program`. */
export function parseInvocation(src: string): { kind: 'program' } | { kind: 'stmt'; stmt: Stmt } | { kind: 'expr'; expr: Expr } {
  const trimmed = src.trim();
  if (trimmed === 'program') return { kind: 'program' };
  const { tokens } = tokenize(trimmed);
  const p = new Parser(tokens);
  if (tokens[0].kind === 'upper') {
    const stmt = p.stmt();
    return { kind: 'stmt', stmt };
  }
  return { kind: 'expr', expr: p.expr() };
}
