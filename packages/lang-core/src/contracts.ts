import type { FuncDecl, ProcDecl, ProgramDecl, SourceFile } from './ast.ts';
import type { Diagnostic } from './errors.ts';
import type { Comment } from './lexer.ts';

export type SectionName = 'PROPÓSITO' | 'PRECONDICIONES' | 'PARÁMETROS' | 'TIPO' | 'OBSERVACIONES';

const SECTION_RE = /^\s*[*\-•]?\s*(PROP[OÓ]SITO|PRECONDICI[OÓ]N(?:ES)?|PAR[AÁ]METROS?|TIPO|OBSERVACI[OÓ]N(?:ES)?)\s*:(.*)$/i;

function normalize(raw: string): SectionName {
  const u = raw.toUpperCase();
  if (u.startsWith('PROP')) return 'PROPÓSITO';
  if (u.startsWith('PREC')) return 'PRECONDICIONES';
  if (u.startsWith('PAR')) return 'PARÁMETROS';
  if (u.startsWith('TIPO')) return 'TIPO';
  return 'OBSERVACIONES';
}

export interface Contract {
  sections: Partial<Record<SectionName, string>>;
  comment: Comment;
}

/** Splits a contract comment into its sections. Text before the first section is ignored. */
export function parseContract(comment: Comment): Contract {
  const sections: Partial<Record<SectionName, string>> = {};
  let current: SectionName | null = null;
  for (const line of comment.text.split('\n')) {
    const m = line.match(SECTION_RE);
    if (m) {
      current = normalize(m[1]);
      sections[current] = (sections[current] ? sections[current] + '\n' : '') + m[2].trim();
    } else if (current) {
      sections[current] = (sections[current] + '\n' + line.trim()).trim();
    }
  }
  for (const k of Object.keys(sections) as SectionName[]) sections[k] = sections[k]!.trim();
  return { sections, comment };
}

/** Parameter names listed in PARÁMETROS, one per line as `nombre: Tipo` (bullets allowed). */
export function contractParams(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.match(/^\s*[*\-•]?\s*([a-zA-ZáéíóúñÁÉÍÓÚÑ_][\wáéíóúñÁÉÍÓÚÑ']*)\s*:/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => m[1]);
}

type Decl = ProcDecl | FuncDecl | ProgramDecl;

/**
 * The contract comment of a declaration. Two placements are accepted:
 *  - between the header and the "{" of the body (UNQ style: `procedure P()  /* ... *\/  {`)
 *  - right above the declaration (only blank space in between); stacked line comments count as one.
 */
export function contractComment(src: string, file: SourceFile, decl: Decl): Comment | undefined {
  const inHeader = file.comments.find((c) => c.loc.offset > decl.loc.offset && c.end <= decl.bodyOffset);
  if (inHeader) return inHeader;
  const declOffset = decl.loc.offset;
  let best: Comment | undefined;
  for (const c of file.comments) {
    if (c.end <= declOffset && src.slice(c.end, declOffset).trim() === '') best = c;
  }
  if (best && !best.block) {
    const lines: Comment[] = [];
    let cursor = declOffset;
    for (let k = file.comments.length - 1; k >= 0; k--) {
      const c = file.comments[k];
      if (c.end > cursor) continue;
      if (c.block || src.slice(c.end, cursor).trim() !== '') break;
      lines.unshift(c);
      cursor = c.loc.offset;
    }
    return { text: lines.map((l) => l.text).join('\n'), block: false, loc: lines[0].loc, end: best.end };
  }
  return best;
}

/** How much of the contract an exercise asks for (the guides start without contracts and add them gradually). */
export type ContractLevel = 'ninguno' | 'proposito' | 'completo';

export interface ContractOptions {
  level?: ContractLevel;
  /** OBSERVACIONES is optional by default */
  requireObservaciones?: boolean;
}

function declName(d: Decl): string {
  if (d.kind === 'Program') return 'del programa';
  return d.kind === 'ProcDecl' ? `del procedimiento "${d.name}"` : `de la función "${d.name}"`;
}

export function checkContracts(src: string, file: SourceFile, opts: ContractOptions = {}): Diagnostic[] {
  const level = opts.level ?? 'completo';
  if (level === 'ninguno') return [];
  const out: Diagnostic[] = [];
  const decls: Decl[] = [...file.procs, ...file.funcs, ...(file.program ? [file.program] : [])].sort((a, b) => a.loc.offset - b.loc.offset);
  for (const d of decls) {
    const comment = contractComment(src, file, d);
    if (!comment) {
      out.push({
        code: 'CONTRACT_MISSING',
        message: `Falta el contrato ${declName(d)}: un comentario /* ... */ con ${level === 'proposito' ? 'PROPÓSITO' : 'PROPÓSITO y PRECONDICIONES'}.`,
        loc: d.loc,
      });
      continue;
    }
    const { sections } = parseContract(comment);
    const required: SectionName[] = ['PROPÓSITO'];
    if (level === 'completo') {
      required.push('PRECONDICIONES');
      if (d.kind !== 'Program' && d.params.length) required.push('PARÁMETROS');
      if (d.kind === 'FuncDecl') required.push('TIPO');
      if (opts.requireObservaciones) required.push('OBSERVACIONES');
    }
    for (const s of required) {
      if (!sections[s]) {
        out.push({
          code: 'CONTRACT_SECTION_MISSING',
          message:
            sections[s] === undefined
              ? `Al contrato ${declName(d)} le falta la sección ${s}.`
              : `La sección ${s} del contrato ${declName(d)} está vacía.`,
          loc: comment.loc,
        });
      }
    }
    if (level === 'completo' && d.kind !== 'Program' && d.params.length && sections['PARÁMETROS']) {
      const listed = contractParams(sections['PARÁMETROS']);
      const actual = d.params.map((p) => p.name);
      if (listed.join(',') !== actual.join(',')) {
        out.push({
          code: 'CONTRACT_PARAMS_MISMATCH',
          message: `Los parámetros del contrato ${declName(d)} (${listed.join(', ') || 'ninguno'}) no coinciden con los del código (${actual.join(', ')}). Escribí uno por línea como "nombre: Tipo", en el mismo orden.`,
          loc: comment.loc,
        });
      }
    }
  }
  return out;
}
