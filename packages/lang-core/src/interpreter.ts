import { COLORS, DIRS, PRIMITIVE_FUNCS, PRIMITIVE_PROCS, type ColorName, type DirName, type Expr, type FuncDecl, type ProcDecl, type Stmt } from './ast.ts';
import { canMove, cloneBoard, currentCell, DELTA, emptyCell, type Board } from './board.ts';
import { GobstonesError, type Loc } from './errors.ts';

export type Value =
  | { type: 'Número'; v: number }
  | { type: 'Booleano'; v: boolean }
  | { type: 'Color'; v: ColorName }
  | { type: 'Dirección'; v: DirName };

export function showValue(v: Value): string {
  if (v.type === 'Booleano') return v.v ? 'True' : 'False';
  return String(v.v);
}

export interface TraceStep {
  loc: Loc;
  board: Board;
}

export interface RunOptions {
  maxSteps?: number;
  /** keep a board snapshot after each primitive command (for step by step), up to this many */
  maxTrace?: number;
  /**
   * Procedures given by the exercise. Their insides are not the student's code: steps and errors inside them
   * are reported at the student's call, so the step by step and error lines point at the student's program.
   */
  dados?: ReadonlySet<string>;
}

export interface Definitions {
  procs: Map<string, ProcDecl>;
  funcs: Map<string, FuncDecl>;
}

const num = (v: number): Value => ({ type: 'Número', v });
const bool = (v: boolean): Value => ({ type: 'Booleano', v });

class Scope {
  vars = new Map<string, Value>();
  constructor(public params: Map<string, Value>) {}
  get(name: string, loc: Loc): Value {
    const v = this.params.get(name) ?? this.vars.get(name);
    if (!v) throw new GobstonesError('RUNTIME', `"${name}" no está definido: no es un parámetro ni una variable con valor asignado.`, loc);
    return v;
  }
}

export class Interpreter {
  steps = 0;
  trace: TraceStep[] = [];
  private maxSteps: number;
  private maxTrace: number;
  private depth = 0;
  private dados: ReadonlySet<string>;
  /** call site of the given procedure being run, if any */
  private llamadaDada: Loc | null = null;

  constructor(
    private defs: Definitions,
    public board: Board,
    opts: RunOptions = {},
  ) {
    this.maxSteps = opts.maxSteps ?? 10_000;
    this.maxTrace = opts.maxTrace ?? 0;
    this.dados = opts.dados ?? new Set();
  }

  private tick(loc: Loc) {
    this.steps++;
    if (this.steps > this.maxSteps)
      throw new GobstonesError(
        'STEP_LIMIT',
        `El programa superó el límite de ${this.maxSteps} pasos. ¿Hay una repetición que nunca termina?`,
        loc,
      );
  }

  private snapshot(loc: Loc) {
    if (this.trace.length < this.maxTrace) this.trace.push({ loc: this.llamadaDada ?? loc, board: cloneBoard(this.board) });
  }

  execBlock(stmts: Stmt[], scope: Scope) {
    for (const s of stmts) this.exec(s, scope);
  }

  exec(s: Stmt, scope: Scope): void {
    this.tick(s.loc);
    switch (s.kind) {
      case 'ProcCall':
        return this.call(s.name, s.args, scope, s.loc);
      case 'Repeat': {
        const n = this.expect(this.eval(s.count, scope), 'Número', 'La cantidad de repeticiones', s.count.loc).v as number;
        if (n < 0) throw new GobstonesError('BOOM', `No se puede repetir una cantidad negativa de veces (${n}).`, s.count.loc);
        for (let k = 0; k < n; k++) this.execBlock(s.body, scope);
        return;
      }
      case 'While': {
        while (this.expect(this.eval(s.cond, scope), 'Booleano', 'La condición del "while"', s.cond.loc).v) {
          this.tick(s.loc);
          this.execBlock(s.body, scope);
        }
        return;
      }
      case 'If': {
        for (const b of s.branches) {
          if (this.expect(this.eval(b.cond, scope), 'Booleano', 'La condición del "if"', b.cond.loc).v) {
            this.execBlock(b.body, scope);
            return;
          }
        }
        if (s.elseBody) this.execBlock(s.elseBody, scope);
        return;
      }
      case 'Assign': {
        if (scope.params.has(s.name))
          throw new GobstonesError('RUNTIME', `"${s.name}" es un parámetro y no se le puede asignar un valor.`, s.loc);
        const v = this.eval(s.expr, scope);
        const old = scope.vars.get(s.name);
        if (old && old.type !== v.type)
          throw new GobstonesError(
            'RUNTIME',
            `La variable "${s.name}" tenía un ${old.type} y se le quiere asignar un ${v.type}. Una variable no puede cambiar de tipo.`,
            s.loc,
          );
        scope.vars.set(s.name, v);
        return;
      }
    }
  }

  private call(name: string, args: Expr[], scope: Scope, loc: Loc) {
    if ((PRIMITIVE_PROCS as readonly string[]).includes(name)) return this.primitive(name, args, scope, loc);
    const proc = this.defs.procs.get(name);
    if (!proc) {
      if (this.defs.funcs.has(name.charAt(0).toLowerCase() + name.slice(1)))
        throw new GobstonesError('RUNTIME', `"${name}" no existe. ¿Quisiste usar la función "${name.charAt(0).toLowerCase() + name.slice(1)}"?`, loc);
      throw new GobstonesError('RUNTIME', `El procedimiento "${name}" no está definido.`, loc);
    }
    const values = this.evalArgs(name, proc.params.length, args, scope, loc);
    const params = new Map<string, Value>();
    proc.params.forEach((p, k) => params.set(p.name, values[k]));
    this.enter(loc);
    const dado = this.dados.has(name) && !this.llamadaDada;
    if (dado) this.llamadaDada = loc;
    try {
      this.execBlock(proc.body, new Scope(params));
    } catch (e) {
      if (dado && e instanceof GobstonesError) e.loc = loc;
      throw e;
    } finally {
      if (dado) this.llamadaDada = null;
      this.depth--;
    }
  }

  private enter(loc: Loc) {
    this.depth++;
    if (this.depth > 2000) throw new GobstonesError('STEP_LIMIT', 'Demasiadas invocaciones anidadas: ¿un procedimiento o función se invoca a sí mismo sin fin?', loc);
  }

  private evalArgs(name: string, arity: number, args: Expr[], scope: Scope, loc: Loc): Value[] {
    if (args.length !== arity)
      throw new GobstonesError(
        'RUNTIME',
        `"${name}" espera ${arity} argumento${arity === 1 ? '' : 's'}, pero recibió ${args.length}.`,
        loc,
      );
    return args.map((a) => this.eval(a, scope));
  }

  private primitive(name: string, args: Expr[], scope: Scope, loc: Loc) {
    const b = this.board;
    switch (name) {
      case 'Poner':
      case 'Sacar': {
        const [c] = this.evalArgs(name, 1, args, scope, loc);
        const color = this.expect(c, 'Color', `El argumento de ${name}`, args[0].loc).v as ColorName;
        const cell = currentCell(b);
        if (name === 'Sacar') {
          if (cell[color] === 0) throw new GobstonesError('BOOM', `No se puede sacar una bolita ${color.toLowerCase()}: no hay ninguna en la celda actual.`, loc);
          cell[color]--;
        } else cell[color]++;
        break;
      }
      case 'Mover': {
        const [d] = this.evalArgs(name, 1, args, scope, loc);
        const dir = this.expect(d, 'Dirección', 'El argumento de Mover', args[0].loc).v as DirName;
        if (!canMove(b, dir)) throw new GobstonesError('BOOM', `No se puede mover al ${dir}: el cabezal se cae del tablero.`, loc);
        b.head = [b.head[0] + DELTA[dir][0], b.head[1] + DELTA[dir][1]];
        break;
      }
      case 'IrAlBorde': {
        const [d] = this.evalArgs(name, 1, args, scope, loc);
        const dir = this.expect(d, 'Dirección', 'El argumento de IrAlBorde', args[0].loc).v as DirName;
        while (canMove(b, dir)) b.head = [b.head[0] + DELTA[dir][0], b.head[1] + DELTA[dir][1]];
        break;
      }
      case 'VaciarTablero': {
        this.evalArgs(name, 0, args, scope, loc);
        for (const row of b.cells) for (let x = 0; x < row.length; x++) row[x] = emptyCell();
        break;
      }
      case 'BOOM': {
        const msg = args[0]?.kind === 'Str' ? args[0].value : 'El programa hizo BOOM.';
        throw new GobstonesError('BOOM', msg, loc);
      }
    }
    this.snapshot(loc);
  }

  private expect(v: Value, type: Value['type'], what: string, loc: Loc): Value {
    if (v.type !== type) throw new GobstonesError('RUNTIME', `${what} tiene que ser un ${type}, pero es un ${v.type} (${showValue(v)}).`, loc);
    return v;
  }

  eval(e: Expr, scope: Scope): Value {
    switch (e.kind) {
      case 'Num':
        return num(e.value);
      case 'Bool':
        return bool(e.value);
      case 'Const':
        return (COLORS as readonly string[]).includes(e.value)
          ? { type: 'Color', v: e.value as ColorName }
          : { type: 'Dirección', v: e.value as DirName };
      case 'Str':
        throw new GobstonesError('RUNTIME', 'Los textos solo se pueden usar dentro de BOOM("...").', e.loc);
      case 'Var':
        return scope.get(e.name, e.loc);
      case 'Un': {
        const v = this.eval(e.expr, scope);
        if (e.op === 'not') return bool(!this.expect(v, 'Booleano', 'Lo que se niega con "not"', e.expr.loc).v);
        return num(-(this.expect(v, 'Número', 'Lo que se niega con "-"', e.expr.loc).v as number));
      }
      case 'Bin':
        return this.binary(e, scope);
      case 'Call':
        return this.callFunc(e.name, e.args, scope, e.loc);
    }
  }

  private binary(e: Extract<Expr, { kind: 'Bin' }>, scope: Scope): Value {
    if (e.op === '&&' || e.op === '||') {
      const l = this.expect(this.eval(e.left, scope), 'Booleano', `El lado izquierdo de "${e.op}"`, e.left.loc).v;
      if (e.op === '&&' && !l) return bool(false);
      if (e.op === '||' && l) return bool(true);
      return bool(this.expect(this.eval(e.right, scope), 'Booleano', `El lado derecho de "${e.op}"`, e.right.loc).v as boolean);
    }
    const l = this.eval(e.left, scope);
    const r = this.eval(e.right, scope);
    if (['==', '/=', '<', '<=', '>', '>='].includes(e.op)) {
      if (l.type !== r.type)
        throw new GobstonesError('RUNTIME', `No se puede comparar un ${l.type} (${showValue(l)}) con un ${r.type} (${showValue(r)}).`, e.loc);
      const a = ordinal(l);
      const b = ordinal(r);
      switch (e.op) {
        case '==':
          return bool(a === b);
        case '/=':
          return bool(a !== b);
        case '<':
          return bool(a < b);
        case '<=':
          return bool(a <= b);
        case '>':
          return bool(a > b);
        case '>=':
          return bool(a >= b);
      }
    }
    const a = this.expect(l, 'Número', `El lado izquierdo de "${e.op}"`, e.left.loc).v as number;
    const b = this.expect(r, 'Número', `El lado derecho de "${e.op}"`, e.right.loc).v as number;
    switch (e.op) {
      case '+':
        return num(a + b);
      case '-':
        return num(a - b);
      case '*':
        return num(a * b);
      case '^':
        if (b < 0) throw new GobstonesError('BOOM', 'No se puede elevar a una potencia negativa.', e.loc);
        return num(a ** b);
      case 'div':
      case 'mod':
        if (b === 0) throw new GobstonesError('BOOM', 'No se puede dividir por cero.', e.loc);
        return num(e.op === 'div' ? Math.floor(a / b) : a - b * Math.floor(a / b));
    }
    throw new GobstonesError('RUNTIME', `Operador desconocido "${e.op}".`, e.loc);
  }

  private callFunc(name: string, args: Expr[], scope: Scope, loc: Loc): Value {
    this.tick(loc);
    if ((PRIMITIVE_FUNCS as readonly string[]).includes(name)) return this.primitiveFunc(name, args, scope, loc);
    const f = this.defs.funcs.get(name);
    if (!f) {
      const asProc = name.charAt(0).toUpperCase() + name.slice(1);
      if (this.defs.procs.has(asProc)) throw new GobstonesError('RUNTIME', `"${name}" no existe. "${asProc}" es un procedimiento y no devuelve un valor.`, loc);
      throw new GobstonesError('RUNTIME', `La función "${name}" no está definida.`, loc);
    }
    const values = this.evalArgs(name, f.params.length, args, scope, loc);
    const params = new Map<string, Value>();
    f.params.forEach((p, k) => params.set(p.name, values[k]));
    // Functions never change the real board: they work on a copy ("el espíritu del cabezal").
    const saved = this.board;
    this.board = cloneBoard(saved);
    const savedTrace = this.maxTrace;
    this.maxTrace = 0;
    this.enter(loc);
    try {
      const s = new Scope(params);
      this.execBlock(f.body, s);
      return this.eval(f.ret, s);
    } finally {
      this.depth--;
      this.board = saved;
      this.maxTrace = savedTrace;
    }
  }

  private primitiveFunc(name: string, args: Expr[], scope: Scope, loc: Loc): Value {
    const b = this.board;
    switch (name) {
      case 'nroBolitas':
      case 'hayBolitas': {
        const [c] = this.evalArgs(name, 1, args, scope, loc);
        const color = this.expect(c, 'Color', `El argumento de ${name}`, args[0].loc).v as ColorName;
        const n = currentCell(b)[color];
        return name === 'nroBolitas' ? num(n) : bool(n > 0);
      }
      case 'puedeMover': {
        const [d] = this.evalArgs(name, 1, args, scope, loc);
        return bool(canMove(b, this.expect(d, 'Dirección', 'El argumento de puedeMover', args[0].loc).v as DirName));
      }
      case 'siguiente':
      case 'previo':
      case 'opuesto': {
        const [v] = this.evalArgs(name, 1, args, scope, loc);
        const step = name === 'siguiente' ? 1 : name === 'previo' ? -1 : 2;
        if (v.type === 'Número') return num(name === 'opuesto' ? -v.v : v.v + step);
        if (v.type === 'Booleano') return bool(!v.v);
        if (v.type === 'Color') {
          if (name === 'opuesto') throw new GobstonesError('RUNTIME', 'Los colores no tienen opuesto.', loc);
          return { type: 'Color', v: cyc(COLORS, v.v, step) };
        }
        return { type: 'Dirección', v: cyc(DIRS, v.v, step) };
      }
      case 'minColor':
      case 'maxColor':
        this.evalArgs(name, 0, args, scope, loc);
        return { type: 'Color', v: name === 'minColor' ? 'Azul' : 'Verde' };
      case 'minDir':
      case 'maxDir':
        this.evalArgs(name, 0, args, scope, loc);
        return { type: 'Dirección', v: name === 'minDir' ? 'Norte' : 'Oeste' };
      case 'minBool':
      case 'maxBool':
        this.evalArgs(name, 0, args, scope, loc);
        return bool(name === 'maxBool');
    }
    throw new GobstonesError('RUNTIME', `La función "${name}" no está definida.`, loc);
  }

  /** Runs a list of statements in a fresh scope (used for `program` and test invocations). */
  run(body: Stmt[]) {
    this.execBlock(body, new Scope(new Map()));
  }

  evaluate(e: Expr): Value {
    return this.eval(e, new Scope(new Map()));
  }
}

function cyc<T extends string>(list: readonly T[], v: T, step: number): T {
  const i = list.indexOf(v);
  return list[(((i + step) % list.length) + list.length) % list.length];
}

function ordinal(v: Value): number {
  switch (v.type) {
    case 'Número':
      return v.v;
    case 'Booleano':
      return v.v ? 1 : 0;
    case 'Color':
      return COLORS.indexOf(v.v);
    case 'Dirección':
      return DIRS.indexOf(v.v);
  }
}
