/**
 * Blocks → Gobstones text. The text is what gets saved, run and corrected, so a blocks activity goes
 * through the same pipeline as a text exercise.
 */
import type * as Blockly from 'blockly/core';

/** Raised for blocks that cannot become code yet (an empty socket, a COMPLETAR placeholder). */
export class BloqueIncompleto extends Error {
  constructor(
    message: string,
    public bloqueId: string,
  ) {
    super(message);
  }
}

const PROC_DEF = new Set(['procedures_defnoreturn', 'procedures_defnoreturnnoparams']);
const FUNC_DEF = new Set(['procedures_defreturn', 'procedures_defreturnsimple', 'procedures_defreturnsimplewithparams', 'DefinicionDeFuncionSimpleDeclarativa', 'DefinicionDeFuncionSimpleConParametrosDeclarativa', 'DefinicionDeFuncionDeclarativa']);
const PROC_CALL = new Set(['procedures_callnoreturn', 'procedures_callnoreturnnoparams']);
const FUNC_CALL = new Set(['procedures_callreturn', 'procedures_callreturnsimple', 'procedures_callreturnsimplewithparams', 'procedures_callreturndeclarative', 'procedures_callreturndeclarativesimple', 'procedures_callreturndeclarativesimplewithparams']);

/**
 * Block names may have spaces ("Dibujar cuadrado"); Gobstones identifiers cannot. Same rule as Gobstones Jr:
 * words are joined, each one after the first starting with uppercase. Procedures start uppercase, the rest lowercase.
 */
export function identificador(nombre: string, mayuscula: boolean): string {
  const palabras = nombre.trim().replace(/[^\p{L}\p{N}_'\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!palabras.length) return mayuscula ? 'SinNombre' : 'sinNombre';
  const unido = palabras.map((p, i) => (i === 0 ? p : p[0]!.toUpperCase() + p.slice(1))).join('');
  return (mayuscula ? unido[0]!.toUpperCase() : unido[0]!.toLowerCase()) + unido.slice(1);
}

export interface Generado {
  codigo: string;
  /** source line → block id, to point at the block of an error or of the step being shown */
  lineas: Map<number, string>;
}

/** Primitive (library) block types for this activity: they become calls with arg1..argN. */
export function generar(ws: Blockly.Workspace, primitivas: Set<string>): Generado {
  const lineas: string[] = [];
  const mapa = new Map<number, string>();
  const emitir = (texto: string, b: Blockly.Block | null, nivel: number) => {
    lineas.push('  '.repeat(nivel) + texto);
    if (b) mapa.set(lineas.length, b.id);
  };

  const valor = (b: Blockly.Block, input: string, que: string): string => {
    const hijo = b.getInputTargetBlock(input);
    if (!hijo) throw new BloqueIncompleto(`Falta ${que} en el bloque "${textoDe(b)}".`, b.id);
    return expr(hijo);
  };

  const expr = (b: Blockly.Block): string => {
    if (!b.isEnabled()) throw new BloqueIncompleto('Hay un bloque deshabilitado dentro de una expresión.', b.id);
    switch (b.type) {
      case 'ExpresionCompletar':
        throw new BloqueIncompleto('Hay un bloque COMPLETAR: reemplazalo por una expresión.', b.id);
      case 'math_number':
        return String(b.getFieldValue('NUM'));
      case 'ColorSelector':
        return b.getFieldValue('ColorDropdown');
      case 'DireccionSelector':
        return b.getFieldValue('DireccionDropdown');
      case 'BoolSelector':
        return b.getFieldValue('BoolDropdown');
      case 'variables_get':
        return identificador(b.getField('VAR')!.getText(), false);
      case 'hayBolitas':
      case 'nroBolitas':
      case 'puedeMover':
      case 'siguiente':
      case 'previo':
      case 'opuesto':
        return `${b.type}(${valor(b, 'VALUE', 'el argumento')})`;
      case 'not':
        return `not (${valor(b, 'VALUE', 'la condición')})`;
      case 'OperadorNumerico':
      case 'OperadorLogico': {
        const op = b.getFieldValue('OPERATOR') === 'AND' ? '&&' : b.getFieldValue('OPERATOR');
        return `(${valor(b, 'arg1', 'el primer operando')} ${op} ${valor(b, 'arg2', 'el segundo operando')})`;
      }
      case 'OperadorDeComparacion':
        return `(${valor(b, 'arg1', 'el primer operando')} ${b.getFieldValue('RELATION')} ${valor(b, 'arg2', 'el segundo operando')})`;
    }
    if (FUNC_CALL.has(b.type)) {
      const [nombre, params] = defDe(b);
      return `${identificador(nombre, false)}(${params.map((_, i) => valor(b, `ARG${i}`, `el argumento ${i + 1}`)).join(', ')})`;
    }
    if (primitivas.has(b.type)) return `${b.type}(${argsPrimitiva(b)})`;
    throw new BloqueIncompleto(`El bloque "${textoDe(b)}" no se puede usar como expresión.`, b.id);
  };

  const argsPrimitiva = (b: Blockly.Block) =>
    b.inputList
      .filter((i) => /^arg\d+$/.test(i.name))
      .map((i, k) => valor(b, i.name, `el argumento ${k + 1}`))
      .join(', ');

  const comandos = (primero: Blockly.Block | null, nivel: number) => {
    for (let b = primero; b; b = b.getNextBlock()) if (b.isEnabled()) comando(b, nivel);
  };

  const bloque = (b: Blockly.Block, cabecera: string, input: string, nivel: number) => {
    emitir(cabecera + ' {', b, nivel);
    comandos(b.getInputTargetBlock(input), nivel + 1);
    emitir('}', null, nivel);
  };

  const comando = (b: Blockly.Block, n: number) => {
    switch (b.type) {
      case 'ComandoCompletar':
        throw new BloqueIncompleto('Hay un bloque COMPLETAR: reemplazalo por los comandos que hagan falta.', b.id);
      case 'Poner':
      case 'Sacar':
        return emitir(`${b.type}(${valor(b, 'COLOR', 'el color')})`, b, n);
      case 'Mover':
      case 'IrAlBorde':
        return emitir(`${b.type}(${valor(b, 'DIRECCION', 'la dirección')})`, b, n);
      case 'VaciarTablero':
        return emitir('VaciarTablero()', b, n);
      case 'BOOM':
        return emitir(`BOOM(${JSON.stringify(String(b.getFieldValue('boomDescription')))})`, b, n);
      case 'RepeticionSimple':
        return bloque(b, `repeat (${valor(b, 'count', 'la cantidad de veces')})`, 'block', n);
      case 'RepeticionCondicional':
        // "repetir hasta que" in Gobstones Jr
        return bloque(b, `while (not ${valor(b, 'condicion', 'la condición')})`, 'block', n);
      case 'AlternativaSimple':
        return bloque(b, `if (${valor(b, 'condicion', 'la condición')})`, 'block', n);
      case 'AlternativaCompleta':
        emitir(`if (${valor(b, 'condicion', 'la condición')}) {`, b, n);
        comandos(b.getInputTargetBlock('block1'), n + 1);
        emitir('} else {', null, n);
        comandos(b.getInputTargetBlock('block2'), n + 1);
        return emitir('}', null, n);
      case 'Asignacion':
        return emitir(`${identificador(b.getFieldValue('varName'), false)} := ${valor(b, 'varValue', 'el valor')}`, b, n);
    }
    if (PROC_CALL.has(b.type)) {
      const [nombre, params] = defDe(b);
      return emitir(`${identificador(nombre, true)}(${params.map((_, i) => valor(b, `ARG${i}`, `el argumento ${i + 1}`)).join(', ')})`, b, n);
    }
    if (primitivas.has(b.type)) return emitir(`${b.type}(${argsPrimitiva(b)})`, b, n);
    throw new BloqueIncompleto(`El bloque "${textoDe(b)}" no es un comando.`, b.id);
  };

  // program first, then procedures and functions in the order they are on the canvas
  const tops = ws.getTopBlocks(true).filter((b) => b.isEnabled());
  const programa = tops.find((b) => b.type === 'Program');
  if (programa) {
    bloque(programa, 'program', 'program', 0);
    emitir('', null, 0);
  }
  for (const b of tops) {
    if (PROC_DEF.has(b.type) || FUNC_DEF.has(b.type)) {
      const [nombre, params] = (b as unknown as { getProcedureDef(): [string, string[], boolean] }).getProcedureDef();
      const ps = params.map((p) => identificador(p, false)).join(', ');
      if (PROC_DEF.has(b.type)) bloque(b, `procedure ${identificador(nombre, true)}(${ps})`, 'STACK', 0);
      else {
        emitir(`function ${identificador(nombre, false)}(${ps}) {`, b, 0);
        if (b.getInput('STACK')) comandos(b.getInputTargetBlock('STACK'), 1);
        emitir(`return (${valor(b, 'RETURN', 'lo que devuelve la función')})`, b, 1);
        emitir('}', null, 0);
      }
      emitir('', null, 0);
    }
  }
  return { codigo: lineas.join('\n').trimEnd() + '\n', lineas: mapa };
}

function defDe(b: Blockly.Block): [string, string[]] {
  const c = b as unknown as { getProcedureCall(): string; arguments_?: string[] };
  return [c.getProcedureCall(), c.arguments_ ?? []];
}

function textoDe(b: Blockly.Block): string {
  return b.toString().slice(0, 40);
}
