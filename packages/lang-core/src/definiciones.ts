import { tokenize, type Comment } from './lexer.ts';

/** A procedure or function as written in the source, with its contract. */
export interface DefinicionFuente {
  nombre: string;
  tipo: 'procedure' | 'function';
  params: string[];
  /** "procedure Nombre(a, b)" */
  firma: string;
  /** PROPÓSITO / PRECONDICIONES... comment (without delimiters), if it has one */
  contrato?: string;
  /** the whole definition, contract comment included */
  codigo: string;
}

const ES_CONTRATO = /PROP[OÓ]SITO|PRECONDICI|PAR[AÁ]METRO|TIPO|OBSERVACI/i;

function limpiar(c: Comment): string {
  return c.text
    .split('\n')
    .map((l) => l.replace(/^\s*\*?\s?/, '').trimEnd())
    .join('\n')
    .trim();
}

/**
 * The top-level procedures and functions of a source, with their contract and their exact text. Tolerant:
 * a source that does not tokenize gives no definitions, and an unclosed definition is skipped.
 */
export function definicionesFuente(src: string): DefinicionFuente[] {
  let tk: ReturnType<typeof tokenize>;
  try {
    tk = tokenize(src);
  } catch {
    return [];
  }
  const { tokens, comments } = tk;
  const out: DefinicionFuente[] = [];
  let finAnterior = 0;
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (t.kind !== 'keyword' || (t.value !== 'procedure' && t.value !== 'function') || tokens[i + 1]?.value === undefined) {
      i++;
      continue;
    }
    const nombre = tokens[i + 1]!.value;
    // parameters: identifiers between the parentheses
    let j = i + 2;
    const params: string[] = [];
    if (tokens[j]?.value === '(') {
      j++;
      while (j < tokens.length && tokens[j]!.value !== ')') {
        if (tokens[j]!.kind === 'lower' || tokens[j]!.kind === 'upper') params.push(tokens[j]!.value);
        j++;
      }
      j++;
    }
    if (tokens[j]?.value !== '{') {
      i = j;
      continue;
    }
    const abre = tokens[j]!;
    let prof = 0;
    let k = j;
    for (; k < tokens.length; k++) {
      if (tokens[k]!.value === '{') prof++;
      else if (tokens[k]!.value === '}' && --prof === 0) break;
    }
    if (k >= tokens.length) break;
    const cierre = tokens[k]!;
    // contract: the comment right before the definition (only blanks in between)
    const antes = comments.filter((c) => c.end <= t.loc.offset && c.loc.offset >= finAnterior && !src.slice(c.end, t.loc.offset).trim()).at(-1);
    const primerToken = tokens[j + 1];
    // between the signature and the "{" (the guide's style), or first thing inside the body
    const entre = comments.find((c) => c.loc.offset > t.loc.offset && c.end <= abre.loc.offset);
    const adentro = comments.find((c) => c.loc.offset > abre.loc.offset && (!primerToken || c.end <= primerToken.loc.offset));
    const c = [entre, adentro, antes].find((x) => x && ES_CONTRATO.test(x.text));
    const desde = antes && ES_CONTRATO.test(antes.text) ? antes.loc.offset : t.loc.offset;
    out.push({
      nombre,
      tipo: t.value,
      params,
      firma: `${t.value} ${nombre}(${params.join(', ')})`,
      contrato: c ? limpiar(c) : undefined,
      codigo: src.slice(desde, cierre.end),
    });
    finAnterior = cierre.end;
    i = k + 1;
  }
  return out;
}

/** "contract + signature" text of a definition, without its body: what students see of a primitive. */
export function soloFirma(d: Pick<DefinicionFuente, 'firma' | 'contrato'>): string {
  if (!d.contrato) return d.firma;
  const lineas = d.contrato.split('\n');
  return `/*\n${lineas.map((l) => (l ? '  ' + l : '')).join('\n')}\n*/\n${d.firma}`;
}
