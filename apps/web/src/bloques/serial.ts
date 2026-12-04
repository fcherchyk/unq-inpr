/**
 * A blocks solution is stored as its Gobstones code plus the blocks themselves, in a trailing comment:
 *   <code>
 *   /*@BLOQUES@<base64 of the Blockly JSON>@*\/
 * The interpreter ignores comments, so the server corrects it like any text solution, and the editor can
 * restore the exact blocks (incomplete ones too, which have no code yet).
 */
const MARCA = /\n?\/\*@BLOQUES@([A-Za-z0-9+/=]*)@\*\/\s*$/;

const aBase64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const deBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export function empaquetar(codigo: string, bloques: unknown): string {
  return `${codigo.trimEnd()}\n/*@BLOQUES@${aBase64(JSON.stringify(bloques))}@*/\n`;
}

export function desempaquetar(texto: string): { codigo: string; bloques: unknown | null } {
  const m = MARCA.exec(texto);
  if (!m) return { codigo: texto, bloques: null };
  try {
    return { codigo: texto.slice(0, m.index).trimEnd() + '\n', bloques: JSON.parse(deBase64(m[1]!)) };
  } catch {
    return { codigo: texto.slice(0, m.index), bloques: null };
  }
}

/** The code without the blocks comment, for showing it (review, comments). */
export const soloCodigo = (texto: string) => texto.replace(MARCA, '\n');
