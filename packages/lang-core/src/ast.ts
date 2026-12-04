import type { Loc } from './errors.ts';
import type { Comment } from './lexer.ts';

export type Expr =
  | { kind: 'Num'; value: number; loc: Loc }
  | { kind: 'Bool'; value: boolean; loc: Loc }
  | { kind: 'Const'; value: string; loc: Loc } // Color or Direction literal
  | { kind: 'Str'; value: string; loc: Loc } // only valid as BOOM("...") argument
  | { kind: 'Var'; name: string; loc: Loc }
  | { kind: 'Call'; name: string; args: Expr[]; loc: Loc }
  | { kind: 'Bin'; op: BinOp; left: Expr; right: Expr; loc: Loc }
  | { kind: 'Un'; op: 'not' | '-'; expr: Expr; loc: Loc };

export type BinOp = '+' | '-' | '*' | 'div' | 'mod' | '^' | '==' | '/=' | '<' | '<=' | '>' | '>=' | '&&' | '||';

export type Stmt =
  | { kind: 'ProcCall'; name: string; args: Expr[]; loc: Loc } // includes primitives (Poner, Mover, ...)
  | { kind: 'Repeat'; count: Expr; body: Stmt[]; loc: Loc }
  | { kind: 'While'; cond: Expr; body: Stmt[]; loc: Loc }
  | { kind: 'If'; branches: { cond: Expr; body: Stmt[]; loc: Loc }[]; elseBody?: Stmt[]; loc: Loc }
  | { kind: 'Assign'; name: string; expr: Expr; loc: Loc };

export interface Param {
  name: string;
  loc: Loc;
}

export interface ProcDecl {
  kind: 'ProcDecl';
  name: string;
  params: Param[];
  body: Stmt[];
  loc: Loc;
  /** offset of the "{" that opens the body: a contract may sit between the header and this brace */
  bodyOffset: number;
}

export interface FuncDecl {
  kind: 'FuncDecl';
  name: string;
  params: Param[];
  body: Stmt[];
  ret: Expr;
  loc: Loc;
  bodyOffset: number;
}

export interface ProgramDecl {
  kind: 'Program';
  body: Stmt[];
  loc: Loc;
  bodyOffset: number;
}

export interface SourceFile {
  program?: ProgramDecl;
  procs: ProcDecl[];
  funcs: FuncDecl[];
  comments: Comment[];
}

export const PRIMITIVE_PROCS = ['Poner', 'Sacar', 'Mover', 'IrAlBorde', 'VaciarTablero', 'BOOM'] as const;
export const PRIMITIVE_FUNCS = [
  'nroBolitas',
  'hayBolitas',
  'puedeMover',
  'siguiente',
  'previo',
  'opuesto',
  'minColor',
  'maxColor',
  'minDir',
  'maxDir',
  'minBool',
  'maxBool',
] as const;

export const COLORS = ['Azul', 'Negro', 'Rojo', 'Verde'] as const;
export const DIRS = ['Norte', 'Este', 'Sur', 'Oeste'] as const;
export type ColorName = (typeof COLORS)[number];
export type DirName = (typeof DIRS)[number];
