export interface Loc {
  line: number; // 1-based
  col: number; // 1-based
  offset: number; // 0-based
}

export type ErrorCode =
  | 'SYNTAX'
  | 'TOOL_LOCKED'
  | 'CONTRACT_MISSING'
  | 'CONTRACT_SECTION_MISSING'
  | 'CONTRACT_PARAMS_MISMATCH'
  | 'STRUCT_MISSING_DECL'
  | 'STRUCT_MUST_USE'
  | 'STRUCT_MUST_NOT_USE'
  | 'API_REDEFINED'
  | 'BOOM'
  | 'RUNTIME'
  | 'STEP_LIMIT'
  | 'TEST_FAILED'
  | 'UNEXPECTED_BOOM'
  | 'EXPECTED_BOOM'
  | 'STYLE_INDENT'
  | 'STYLE_NESTING';

export interface Diagnostic {
  code: ErrorCode;
  message: string;
  loc?: Loc;
  /** "warning": a style suggestion, never blocks (default: error) */
  severity?: 'error' | 'warning';
}

export class GobstonesError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public loc?: Loc,
  ) {
    super(message);
  }
  toDiagnostic(): Diagnostic {
    return { code: this.code, message: this.message, loc: this.loc };
  }
}

export function syntaxError(message: string, loc: Loc): GobstonesError {
  return new GobstonesError('SYNTAX', message, loc);
}
