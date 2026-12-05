import { avisosEstilo } from './estilo.ts';
import { COLORS, DIRS, type FuncDecl, type ProcDecl, type SourceFile } from './ast.ts';
import { boardToSpec, createBoard, type BoardSpec } from './board.ts';
import { checkContracts, type ContractLevel } from './contracts.ts';
import { GobstonesError, type Diagnostic } from './errors.ts';
import { collectFeatures, FEATURES, SIEMPRE_HABILITADAS, type FeatureId } from './features.ts';
import { Interpreter, showValue, type Definitions, type TraceStep } from './interpreter.ts';
import { parse, parseInvocation } from './parser.ts';

export type StructureCheck =
  | { define_procedimiento: string }
  | { define_funcion: string }
  | { usa: FeatureId }
  | { no_usa: FeatureId[] }
  | { invoca: string };

export interface TestCase {
  nombre: string;
  inicial: BoardSpec;
  /** "program", "Proc(args)" or "funcion(args)" */
  ejecutar: string;
  esperado: {
    celdas?: BoardSpec['celdas'];
    cabezal?: [number, number] | 'ignorar';
    retorno?: number | boolean | string;
    boom?: boolean;
  };
  oculto?: boolean;
}

export interface ExerciseSpec {
  /** code given to the student (read-only), may define procedures and functions */
  api?: string;
  /**
   * the student's library: procedures and functions of library exercises they already solved. Used like
   * the given code, but the student may define one with the same name (theirs wins).
   */
  codigoBiblioteca?: string;
  estructura?: StructureCheck[];
  /** ninguno | proposito | completo (default: completo) */
  contratos?: ContractLevel;
  limite_pasos?: number;
  tests: TestCase[];
}

export interface ToolInfo {
  slug: string;
  nombre: string;
  habilita: FeatureId[];
}

export interface CheckContext {
  /** features enabled for this student (union of the unlocked tools) */
  enabled: Set<FeatureId>;
  /** all tools, used to name the tool that would unlock a feature */
  tools: ToolInfo[];
}

export interface TestResult {
  nombre: string;
  ok: boolean;
  oculto: boolean;
  mensaje?: string;
  code?: Diagnostic['code'];
  inicial: BoardSpec;
  final?: BoardSpec;
  esperado?: TestCase['esperado'];
  retorno?: string;
  trace?: { line: number; board: BoardSpec }[];
}

export type StepStatus = 'ok' | 'error' | 'skipped';

export interface CheckResult {
  passed: boolean;
  steps: {
    sintaxis: StepStatus;
    herramientas: StepStatus;
    contratos: StepStatus;
    estructura: StepStatus;
    tests: StepStatus;
  };
  diagnostics: Diagnostic[];
  tests: TestResult[];
  /** style warnings (indentation, nested blocks): suggestions that never change `passed` */
  avisos?: Diagnostic[];
}

export function toolForFeature(tools: ToolInfo[], f: FeatureId): ToolInfo | undefined {
  return tools.find((t) => t.habilita.includes(f));
}

/** Only syntax + locked tools: cheap enough to run while typing. */
/** names of the procedures and functions defined in the exercise's given code */
export function nombresDados(api: string | undefined): Set<string> {
  if (!api?.trim()) return new Set();
  try {
    const f = parse(api);
    return new Set([...f.procs.map((p) => p.name), ...f.funcs.map((x) => x.name)]);
  } catch {
    return new Set();
  }
}

/** given names (exercise code + library) that behave as primitives, minus the ones the student defines */
function dadosPara(file: SourceFile, api: string | undefined, biblioteca: string | undefined): Set<string> {
  const propios = new Set([...file.procs.map((p) => p.name), ...file.funcs.map((f) => f.name)]);
  const bib = [...nombresDados(biblioteca)].filter((n) => !propios.has(n));
  return new Set([...nombresDados(api), ...bib]);
}

export function quickCheck(code: string, ctx: CheckContext, api?: string, biblioteca?: string): Diagnostic[] {
  let file: SourceFile;
  try {
    file = parse(code);
  } catch (e) {
    if (e instanceof GobstonesError) return [e.toDiagnostic()];
    throw e;
  }
  return [...lockedTools(file, ctx, dadosPara(file, api, biblioteca)), ...avisosEstilo(code, opcionesEstilo(ctx))];
}

/** nested blocks suggest a subtask only once procedures are unlocked */
const opcionesEstilo = (ctx: CheckContext) => ({ subtareas: ctx.enabled.has('procedimientos') });

function lockedTools(file: SourceFile, ctx: CheckContext, dados: ReadonlySet<string>): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const use of collectFeatures(file, dados)) {
    if (ctx.enabled.has(use.feature) || SIEMPRE_HABILITADAS.has(use.feature)) continue;
    const tool = toolForFeature(ctx.tools, use.feature);
    out.push({
      code: 'TOOL_LOCKED',
      message: tool
        ? `Todavía no viste "${tool.nombre}": no podés usar ${use.what} (${FEATURES[use.feature]}).`
        : `No podés usar ${use.what} en este ejercicio.`,
      loc: use.loc,
    });
  }
  return out;
}

function structure(file: SourceFile, checks: StructureCheck[], dados: ReadonlySet<string>): Diagnostic[] {
  const out: Diagnostic[] = [];
  const features = collectFeatures(file, dados);
  const calls = new Set(features.filter((f) => f.feature === 'procedimientos' || f.feature === 'funciones' || dados.has(f.what)).map((f) => f.what));
  for (const c of checks) {
    if ('define_procedimiento' in c && !file.procs.some((p) => p.name === c.define_procedimiento))
      out.push({ code: 'STRUCT_MISSING_DECL', message: `Tenés que definir el procedimiento "${c.define_procedimiento}".` });
    if ('define_funcion' in c && !file.funcs.some((f) => f.name === c.define_funcion))
      out.push({ code: 'STRUCT_MISSING_DECL', message: `Tenés que definir la función "${c.define_funcion}".` });
    if ('usa' in c && !features.some((f) => f.feature === c.usa))
      out.push({ code: 'STRUCT_MUST_USE', message: `La solución tiene que usar ${FEATURES[c.usa]}.` });
    if ('no_usa' in c)
      for (const f of c.no_usa) {
        const use = features.find((u) => u.feature === f);
        if (use) out.push({ code: 'STRUCT_MUST_NOT_USE', message: `En este ejercicio no se puede usar ${FEATURES[f]}.`, loc: use.loc });
      }
    if ('invoca' in c && !calls.has(c.invoca))
      out.push({ code: 'STRUCT_MUST_USE', message: `La solución tiene que usar "${c.invoca}".` });
  }
  return out;
}

/** a library that does not parse is left out (it is the student's own old code, or stale content) */
function parseBiblioteca(src: string | undefined): SourceFile | null {
  if (!src?.trim()) return null;
  try {
    return parse(src);
  } catch {
    return null;
  }
}

function definitions(student: SourceFile, api: SourceFile | null, biblioteca: SourceFile | null = null): { defs: Definitions; errors: Diagnostic[] } {
  const procs = new Map<string, ProcDecl>();
  const funcs = new Map<string, FuncDecl>();
  const errors: Diagnostic[] = [];
  // library first: the exercise's code and the student's own definitions replace it without complaint
  for (const p of biblioteca?.procs ?? []) procs.set(p.name, p);
  for (const f of biblioteca?.funcs ?? []) funcs.set(f.name, f);
  const deBiblioteca = new Set([...procs.keys(), ...funcs.keys()]);
  for (const p of api?.procs ?? []) procs.set(p.name, p);
  for (const f of api?.funcs ?? []) funcs.set(f.name, f);
  for (const p of api?.procs ?? []) deBiblioteca.delete(p.name);
  for (const f of api?.funcs ?? []) deBiblioteca.delete(f.name);
  for (const p of student.procs) {
    if (procs.has(p.name) && !deBiblioteca.has(p.name))
      errors.push({
        code: api?.procs.some((a) => a.name === p.name) ? 'API_REDEFINED' : 'SYNTAX',
        message: api?.procs.some((a) => a.name === p.name)
          ? `"${p.name}" ya viene dado en el ejercicio; no lo definas de nuevo.`
          : `El procedimiento "${p.name}" está definido dos veces.`,
        loc: p.loc,
      });
    procs.set(p.name, p);
  }
  for (const f of student.funcs) {
    if (funcs.has(f.name) && !deBiblioteca.has(f.name))
      errors.push({
        code: api?.funcs.some((a) => a.name === f.name) ? 'API_REDEFINED' : 'SYNTAX',
        message: api?.funcs.some((a) => a.name === f.name)
          ? `"${f.name}" ya viene dada en el ejercicio; no la definas de nuevo.`
          : `La función "${f.name}" está definida dos veces.`,
        loc: f.loc,
      });
    funcs.set(f.name, f);
  }
  return { defs: { procs, funcs }, errors };
}

function sameReturn(expected: number | boolean | string, got: ReturnType<Interpreter['evaluate']>): boolean {
  if (typeof expected === 'number') return got.type === 'Número' && got.v === expected;
  if (typeof expected === 'boolean') return got.type === 'Booleano' && got.v === expected;
  if (expected === 'True' || expected === 'False') return got.type === 'Booleano' && got.v === (expected === 'True');
  if ((COLORS as readonly string[]).includes(expected) || (DIRS as readonly string[]).includes(expected)) return got.v === expected;
  return false;
}

function compareBoards(expected: TestCase['esperado'], final: BoardSpec): string | null {
  if (expected.celdas) {
    const want = normalizeCells(expected.celdas);
    const got = normalizeCells(final.celdas ?? {});
    const keys = new Set([...Object.keys(want), ...Object.keys(got)]);
    const diffs: string[] = [];
    for (const k of [...keys].sort()) {
      for (const c of ['azul', 'negro', 'rojo', 'verde'] as const) {
        const w = want[k]?.[c] ?? 0;
        const g = got[k]?.[c] ?? 0;
        if (w !== g) diffs.push(`celda (${k}): se esperaban ${w} ${c}, hay ${g}`);
      }
    }
    if (diffs.length) return 'El tablero final no es el esperado: ' + diffs.slice(0, 3).join('; ') + (diffs.length > 3 ? `; y ${diffs.length - 3} diferencias más` : '') + '.';
  }
  if (expected.cabezal && expected.cabezal !== 'ignorar') {
    const [x, y] = expected.cabezal;
    if (final.cabezal![0] !== x || final.cabezal![1] !== y)
      return `El cabezal terminó en (${final.cabezal!.join(',')}) y tenía que terminar en (${x},${y}).`;
  }
  return null;
}

function normalizeCells(c: NonNullable<BoardSpec['celdas']>) {
  const out: Record<string, Record<string, number>> = {};
  for (const [k, v] of Object.entries(c)) {
    const key = k.replace(/\s/g, '');
    out[key] = Object.fromEntries(Object.entries(v).filter(([, n]) => (n ?? 0) > 0)) as Record<string, number>;
  }
  return out;
}

export interface RunTestsOptions {
  withTrace?: boolean;
}

function runTest(t: TestCase, file: SourceFile, defs: Definitions, maxSteps: number, opts: RunTestsOptions, dados: ReadonlySet<string>): TestResult {
  const base: TestResult = { nombre: t.nombre, ok: false, oculto: !!t.oculto, inicial: t.inicial, esperado: t.oculto ? undefined : t.esperado };
  const interp = new Interpreter(defs, createBoard(t.inicial), { maxSteps, maxTrace: opts.withTrace ? 2000 : 0, dados });
  const traceOut = () => (opts.withTrace && !t.oculto ? interp.trace.map((s: TraceStep) => ({ line: s.loc.line, board: boardToSpec(s.board) })) : undefined);
  let retorno: string | undefined;
  try {
    const inv = parseInvocation(t.ejecutar);
    if (inv.kind === 'program') {
      if (!file.program) return { ...base, code: 'STRUCT_MISSING_DECL', mensaje: 'Falta el "program".' };
      interp.run(file.program.body);
    } else if (inv.kind === 'stmt') {
      interp.run([inv.stmt]);
    } else {
      const v = interp.evaluate(inv.expr);
      retorno = showValue(v);
      if (t.esperado.retorno !== undefined && !sameReturn(t.esperado.retorno, v))
        return { ...base, retorno, final: boardToSpec(interp.board), code: 'TEST_FAILED', mensaje: `${t.ejecutar} devolvió ${retorno} y tenía que devolver ${String(t.esperado.retorno)}.` };
    }
  } catch (e) {
    if (!(e instanceof GobstonesError)) throw e;
    const final = boardToSpec(interp.board);
    if (e.code === 'BOOM' && t.esperado.boom) return { ...base, ok: true, final, trace: traceOut() };
    if (e.code === 'BOOM')
      return { ...base, final, trace: traceOut(), code: 'UNEXPECTED_BOOM', mensaje: `¡BOOM! ${e.message}${e.loc ? ` (línea ${e.loc.line})` : ''}` };
    return { ...base, final, trace: traceOut(), code: e.code, mensaje: e.message + (e.loc ? ` (línea ${e.loc.line})` : '') };
  }
  const final = boardToSpec(interp.board);
  if (t.esperado.boom) return { ...base, final, retorno, trace: traceOut(), code: 'EXPECTED_BOOM', mensaje: 'El programa tenía que hacer BOOM en este tablero, y terminó sin error.' };
  const diff = compareBoards(t.esperado, final);
  if (diff) return { ...base, final, retorno, trace: traceOut(), code: 'TEST_FAILED', mensaje: diff };
  return { ...base, ok: true, final, retorno, trace: traceOut() };
}

/** Full pipeline: syntax → tools → contracts → structure → tests. */
export function corregir(code: string, ex: ExerciseSpec, ctx: CheckContext, opts: RunTestsOptions = {}): CheckResult {
  const result: CheckResult = {
    passed: false,
    steps: { sintaxis: 'skipped', herramientas: 'skipped', contratos: 'skipped', estructura: 'skipped', tests: 'skipped' },
    diagnostics: [],
    tests: [],
  };
  let file: SourceFile;
  try {
    file = parse(code);
  } catch (e) {
    if (!(e instanceof GobstonesError)) throw e;
    result.steps.sintaxis = 'error';
    result.diagnostics.push(e.toDiagnostic());
    return result;
  }
  let api: SourceFile | null = null;
  if (ex.api?.trim()) api = parse(ex.api); // API errors are authoring errors: let them throw
  const { defs, errors } = definitions(file, api, parseBiblioteca(ex.codigoBiblioteca));
  if (errors.length) {
    result.steps.sintaxis = 'error';
    result.diagnostics.push(...errors);
    return result;
  }
  result.steps.sintaxis = 'ok';
  result.avisos = avisosEstilo(code, opcionesEstilo(ctx));

  const dados = dadosPara(file, ex.api, ex.codigoBiblioteca);
  const locked = lockedTools(file, ctx, dados);
  result.steps.herramientas = locked.length ? 'error' : 'ok';
  result.diagnostics.push(...locked);
  if (locked.length) return result;

  if ((ex.contratos ?? 'completo') !== 'ninguno') {
    const c = checkContracts(code, file, { level: ex.contratos ?? 'completo' });
    result.steps.contratos = c.length ? 'error' : 'ok';
    result.diagnostics.push(...c);
  }

  const s = structure(file, ex.estructura ?? [], dados);
  result.steps.estructura = s.length ? 'error' : 'ok';
  result.diagnostics.push(...s);

  result.tests = ex.tests.map((t) => runTest(t, file, defs, ex.limite_pasos ?? 10_000, opts, dados));
  result.steps.tests = result.tests.length && result.tests.every((t) => t.ok) ? 'ok' : 'error';

  result.passed = Object.values(result.steps).every((st) => st === 'ok' || st === 'skipped') && result.steps.tests === 'ok';
  return result;
}

/** Runs the student's `program` (or a single invocation) on a board, for the "Ejecutar" button. */
export function ejecutar(
  code: string,
  api: string | undefined,
  board: BoardSpec,
  invocation = 'program',
  maxSteps = 10_000,
  biblioteca?: string,
): { ok: boolean; final?: BoardSpec; error?: Diagnostic; retorno?: string; trace: { line: number; board: BoardSpec }[] } {
  let file: SourceFile;
  try {
    file = parse(code);
  } catch (e) {
    if (e instanceof GobstonesError) return { ok: false, error: e.toDiagnostic(), trace: [] };
    throw e;
  }
  const { defs, errors } = definitions(file, api?.trim() ? parse(api) : null, parseBiblioteca(biblioteca));
  if (errors.length) return { ok: false, error: errors[0], trace: [] };
  const interp = new Interpreter(defs, createBoard(board), { maxSteps, maxTrace: 2000, dados: dadosPara(file, api, biblioteca) });
  const trace = () => interp.trace.map((s) => ({ line: s.loc.line, board: boardToSpec(s.board) }));
  try {
    const inv = parseInvocation(invocation);
    let retorno: string | undefined;
    if (inv.kind === 'program') {
      if (!file.program) return { ok: false, error: { code: 'STRUCT_MISSING_DECL', message: 'No hay un "program" para ejecutar.' }, trace: [] };
      interp.run(file.program.body);
    } else if (inv.kind === 'stmt') interp.run([inv.stmt]);
    else retorno = showValue(interp.evaluate(inv.expr));
    return { ok: true, final: boardToSpec(interp.board), retorno, trace: trace() };
  } catch (e) {
    if (!(e instanceof GobstonesError)) throw e;
    return { ok: false, final: boardToSpec(interp.board), error: e.toDiagnostic(), trace: trace() };
  }
}
