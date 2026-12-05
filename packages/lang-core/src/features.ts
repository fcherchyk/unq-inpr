import { PRIMITIVE_PROCS, type Expr, type SourceFile, type Stmt } from './ast.ts';
import type { Loc } from './errors.ts';

/**
 * Language features ("construcciones") that tools unlock. Each tool in the guide lists the features it enables.
 * The checker reports every use of a feature that is not enabled.
 */
export const FEATURES = {
  programa: 'program { }',
  comandos: 'Poner, Sacar, Mover, IrAlBorde, VaciarTablero',
  boom: 'BOOM("...")',
  procedimientos: 'definir e invocar procedimientos',
  repeticion: 'repeat(n) { }',
  parametros: 'parámetros y argumentos',
  numericas: 'operaciones numéricas (+, -, *, div, mod, ^)',
  sensores: 'nroBolitas, hayBolitas, puedeMover',
  enumeraciones: 'siguiente, previo, opuesto, minColor, maxDir...',
  literales_booleanos: 'True y False',
  alternativa: 'if / elseif / else',
  comparaciones: '==, /=, <, <=, >, >=',
  logicos: '&&, || y not',
  funciones: 'definir y usar funciones',
  mientras: 'while (c) { }',
  variables: 'variables (x := ...)',
  funciones_con_procesamiento: 'funciones con comandos antes del return',
} as const;

export type FeatureId = keyof typeof FEATURES;

/** usable from the start, whatever tools are unlocked: every exercise is written as a program */
export const SIEMPRE_HABILITADAS: ReadonlySet<FeatureId> = new Set<FeatureId>(['programa']);

export interface FeatureUse {
  feature: FeatureId;
  loc: Loc;
  what: string; // the concrete construct, for messages
}

const SENSORS = ['nroBolitas', 'hayBolitas', 'puedeMover'];
const ENUMS = ['siguiente', 'previo', 'opuesto', 'minColor', 'maxColor', 'minDir', 'maxDir', 'minBool', 'maxBool'];

/**
 * `dados`: procedures and functions given by the exercise (its read-only code). Using them counts as using a
 * primitive, as in Gobstones Jr: they can be called with arguments before parameters or functions are taught.
 */
export function collectFeatures(file: SourceFile, dados: ReadonlySet<string> = new Set()): FeatureUse[] {
  const uses: FeatureUse[] = [];
  const add = (feature: FeatureId, loc: Loc, what: string) => uses.push({ feature, loc, what });

  const expr = (e: Expr): void => {
    switch (e.kind) {
      case 'Bool':
        add('literales_booleanos', e.loc, e.value ? 'True' : 'False');
        return;
      case 'Call':
        if (SENSORS.includes(e.name) || dados.has(e.name)) add('sensores', e.loc, e.name);
        else if (ENUMS.includes(e.name)) add('enumeraciones', e.loc, e.name);
        else {
          add('funciones', e.loc, e.name);
          if (e.args.length) add('parametros', e.loc, `argumentos de ${e.name}`);
        }
        e.args.forEach(expr);
        return;
      case 'Bin':
        if (['==', '/=', '<', '<=', '>', '>='].includes(e.op)) add('comparaciones', e.loc, e.op);
        else if (e.op === '&&' || e.op === '||') add('logicos', e.loc, e.op);
        else add('numericas', e.loc, e.op);
        expr(e.left);
        expr(e.right);
        return;
      case 'Un':
        add(e.op === 'not' ? 'logicos' : 'numericas', e.loc, e.op);
        expr(e.expr);
        return;
      case 'Var':
        // a Var is either a parameter or a variable; the declaration side already reports both features
        return;
      default:
        return;
    }
  };

  const stmt = (s: Stmt): void => {
    switch (s.kind) {
      case 'ProcCall':
        if (s.name === 'BOOM') add('boom', s.loc, 'BOOM');
        else if ((PRIMITIVE_PROCS as readonly string[]).includes(s.name) || dados.has(s.name)) add('comandos', s.loc, s.name);
        else {
          add('procedimientos', s.loc, s.name);
          if (s.args.length) add('parametros', s.loc, `argumentos de ${s.name}`);
        }
        s.args.forEach(expr);
        return;
      case 'Repeat':
        add('repeticion', s.loc, 'repeat');
        expr(s.count);
        s.body.forEach(stmt);
        return;
      case 'While':
        add('mientras', s.loc, 'while');
        expr(s.cond);
        s.body.forEach(stmt);
        return;
      case 'If':
        add('alternativa', s.loc, 'if');
        s.branches.forEach((b) => {
          expr(b.cond);
          b.body.forEach(stmt);
        });
        s.elseBody?.forEach(stmt);
        return;
      case 'Assign':
        add('variables', s.loc, `${s.name} :=`);
        expr(s.expr);
        return;
    }
  };

  if (file.program) {
    add('programa', file.program.loc, 'program');
    file.program.body.forEach(stmt);
  }
  for (const p of file.procs) {
    add('procedimientos', p.loc, `procedure ${p.name}`);
    if (p.params.length) add('parametros', p.params[0].loc, `parámetros de ${p.name}`);
    p.body.forEach(stmt);
  }
  for (const f of file.funcs) {
    add('funciones', f.loc, `function ${f.name}`);
    if (f.params.length) add('parametros', f.params[0].loc, `parámetros de ${f.name}`);
    if (f.body.length) add('funciones_con_procesamiento', f.body[0].loc, `comandos dentro de ${f.name}`);
    f.body.forEach(stmt);
    expr(f.ret);
  }
  return uses;
}
