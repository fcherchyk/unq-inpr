/**
 * Gobstones blocks for Blockly. Block types, field and input names follow Gobstones Jr (gobstones-blocks),
 * so the activities' .gbk files (initial blocks) load as they are.
 */
import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as Es from 'blockly/msg/es';

Blockly.setLocale(Es as unknown as Record<string, string>);

export const COLORES = ['Azul', 'Negro', 'Rojo', 'Verde'] as const;
export const DIRECCIONES = ['Norte', 'Este', 'Sur', 'Oeste'] as const;
const opciones = (xs: readonly string[]): [string, string][] => xs.map((x) => [x, x]);

// block colours (hue) per family, close to Gobstones Jr
export const HUE = { comando: 205, control: 30, expresion: 160, operador: 270, definicion: 120, programa: 100, primitiva: 230, completar: 0 } as const;

let registrados = false;

export function registrarBloques() {
  if (registrados) return;
  registrados = true;

  Blockly.defineBlocksWithJsonArray([
    {
      type: 'Program',
      message0: 'programa %1 %2',
      args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'program' }],
      colour: HUE.programa,
      tooltip: 'El programa: lo que se ejecuta.',
    },
    { type: 'Poner', message0: 'Poner %1', args0: [{ type: 'input_value', name: 'COLOR' }], previousStatement: null, nextStatement: null, colour: HUE.comando, tooltip: 'Pone una bolita del color indicado en la celda actual.' },
    { type: 'Sacar', message0: 'Sacar %1', args0: [{ type: 'input_value', name: 'COLOR' }], previousStatement: null, nextStatement: null, colour: HUE.comando, tooltip: 'Saca una bolita del color indicado de la celda actual.' },
    { type: 'Mover', message0: 'Mover %1', args0: [{ type: 'input_value', name: 'DIRECCION' }], previousStatement: null, nextStatement: null, colour: HUE.comando, tooltip: 'Mueve el cabezal una celda en la dirección indicada.' },
    { type: 'IrAlBorde', message0: 'Ir al borde %1', args0: [{ type: 'input_value', name: 'DIRECCION' }], previousStatement: null, nextStatement: null, colour: HUE.comando, tooltip: 'Lleva el cabezal al borde del tablero en esa dirección.' },
    { type: 'VaciarTablero', message0: 'Vaciar tablero', previousStatement: null, nextStatement: null, colour: HUE.comando },
    { type: 'BOOM', message0: 'BOOM %1', args0: [{ type: 'field_input', name: 'boomDescription', text: 'Ingresar motivo...' }], previousStatement: null, nextStatement: null, colour: HUE.comando, tooltip: 'Hace explotar el programa con ese mensaje.' },
    {
      type: 'RepeticionSimple',
      message0: 'repetir %1 veces %2 %3',
      args0: [{ type: 'input_value', name: 'count' }, { type: 'input_dummy' }, { type: 'input_statement', name: 'block' }],
      previousStatement: null, nextStatement: null, colour: HUE.control, inputsInline: true,
    },
    {
      type: 'RepeticionCondicional',
      message0: 'repetir hasta que %1 %2 %3',
      args0: [{ type: 'input_value', name: 'condicion' }, { type: 'input_dummy' }, { type: 'input_statement', name: 'block' }],
      previousStatement: null, nextStatement: null, colour: HUE.control, inputsInline: true,
    },
    {
      type: 'AlternativaSimple',
      message0: 'si %1 %2 %3',
      args0: [{ type: 'input_value', name: 'condicion' }, { type: 'input_dummy' }, { type: 'input_statement', name: 'block' }],
      previousStatement: null, nextStatement: null, colour: HUE.control, inputsInline: true,
    },
    {
      type: 'AlternativaCompleta',
      message0: 'si %1 %2 %3 si no %4 %5',
      args0: [{ type: 'input_value', name: 'condicion' }, { type: 'input_dummy' }, { type: 'input_statement', name: 'block1' }, { type: 'input_dummy' }, { type: 'input_statement', name: 'block2' }],
      previousStatement: null, nextStatement: null, colour: HUE.control, inputsInline: true,
    },
    {
      type: 'Asignacion',
      message0: '%1 := %2',
      args0: [{ type: 'field_input', name: 'varName', text: 'nombre de variable' }, { type: 'input_value', name: 'varValue' }],
      previousStatement: null, nextStatement: null, colour: HUE.control, inputsInline: true,
    },
    { type: 'ColorSelector', message0: '%1', args0: [{ type: 'field_dropdown', name: 'ColorDropdown', options: opciones(COLORES) }], output: 'Color', colour: HUE.expresion },
    { type: 'DireccionSelector', message0: '%1', args0: [{ type: 'field_dropdown', name: 'DireccionDropdown', options: opciones(DIRECCIONES) }], output: 'Direccion', colour: HUE.expresion },
    { type: 'BoolSelector', message0: '%1', args0: [{ type: 'field_dropdown', name: 'BoolDropdown', options: opciones(['True', 'False']) }], output: 'Bool', colour: HUE.expresion },
    { type: 'hayBolitas', message0: 'hay bolitas %1', args0: [{ type: 'input_value', name: 'VALUE' }], output: 'Bool', colour: HUE.expresion, inputsInline: true },
    { type: 'nroBolitas', message0: 'nro bolitas %1', args0: [{ type: 'input_value', name: 'VALUE' }], output: 'Number', colour: HUE.expresion, inputsInline: true },
    { type: 'puedeMover', message0: 'puede mover %1', args0: [{ type: 'input_value', name: 'VALUE' }], output: 'Bool', colour: HUE.expresion, inputsInline: true },
    {
      type: 'OperadorNumerico',
      message0: '%1 %2 %3',
      args0: [{ type: 'input_value', name: 'arg1' }, { type: 'field_dropdown', name: 'OPERATOR', options: [['+', '+'], ['-', '-'], ['*', '*'], ['div', 'div'], ['mod', 'mod'], ['^', '^']] }, { type: 'input_value', name: 'arg2' }],
      output: 'Number', colour: HUE.operador, inputsInline: true,
    },
    {
      type: 'OperadorDeComparacion',
      message0: '%1 %2 %3',
      args0: [{ type: 'input_value', name: 'arg1' }, { type: 'field_dropdown', name: 'RELATION', options: [['==', '=='], ['/=', '/='], ['<', '<'], ['<=', '<='], ['>', '>'], ['>=', '>=']] }, { type: 'input_value', name: 'arg2' }],
      output: 'Bool', colour: HUE.operador, inputsInline: true,
    },
    {
      type: 'OperadorLogico',
      message0: '%1 %2 %3',
      args0: [{ type: 'input_value', name: 'arg1' }, { type: 'field_dropdown', name: 'OPERATOR', options: [['y también', 'AND'], ['o bien', '||']] }, { type: 'input_value', name: 'arg2' }],
      output: 'Bool', colour: HUE.operador, inputsInline: true,
    },
    { type: 'not', message0: 'no %1', args0: [{ type: 'input_value', name: 'VALUE' }], output: 'Bool', colour: HUE.operador, inputsInline: true },
    { type: 'siguiente', message0: 'siguiente %1', args0: [{ type: 'input_value', name: 'VALUE' }], output: null, colour: HUE.operador, inputsInline: true },
    { type: 'previo', message0: 'previo %1', args0: [{ type: 'input_value', name: 'VALUE' }], output: null, colour: HUE.operador, inputsInline: true },
    { type: 'opuesto', message0: 'opuesto %1', args0: [{ type: 'input_value', name: 'VALUE' }], output: null, colour: HUE.operador, inputsInline: true },
    // "complete this" placeholders used in the activities' initial blocks
    { type: 'ComandoCompletar', message0: 'COMPLETAR', previousStatement: null, nextStatement: null, colour: HUE.completar, tooltip: 'Reemplazá este bloque por los comandos que hagan falta.' },
    { type: 'ExpresionCompletar', message0: 'COMPLETAR', output: null, colour: HUE.completar, tooltip: 'Reemplazá este bloque por una expresión.' },
  ]);

  // Gobstones Jr variants of the procedure and function blocks → Blockly's built-in ones
  const B = Blockly.Blocks as Record<string, object>;
  const alias = (nuevo: string, base: string) => {
    if (!B[nuevo]) B[nuevo] = B[base]!;
  };
  alias('procedures_defnoreturnnoparams', 'procedures_defnoreturn');
  alias('procedures_callnoreturnnoparams', 'procedures_callnoreturn');
  for (const t of ['procedures_defreturnsimple', 'procedures_defreturnsimplewithparams', 'DefinicionDeFuncionSimpleDeclarativa', 'DefinicionDeFuncionSimpleConParametrosDeclarativa', 'DefinicionDeFuncionDeclarativa'])
    alias(t, 'procedures_defreturn');
  for (const t of ['procedures_callreturnsimple', 'procedures_callreturnsimplewithparams', 'procedures_callreturndeclarative', 'procedures_callreturndeclarativesimple', 'procedures_callreturndeclarativesimplewithparams'])
    alias(t, 'procedures_callreturn');
}

/** A procedure or function given by the activity (its "extra" code), shown as a primitive block. */
export interface Primitiva {
  nombre: string;
  tipo: 'procedimiento' | 'funcion';
  params: string[];
  /** label with "_" where each argument goes (from @ATTRIBUTE@block_name@...@) */
  etiqueta?: string;
  ayuda?: string;
}

/** Reads the procedures and functions defined in the activity's code, with their block labels. */
export function primitivasDe(api: string | undefined): Primitiva[] {
  if (!api?.trim()) return [];
  const out: Primitiva[] = [];
  const re = /((?:\/\*@ATTRIBUTE@[^@]*@[\s\S]*?@\*\/\s*)*)\b(procedure|function)\s+([\wÀ-ÿ']+)\s*\(([^)]*)\)/g;
  for (let m; (m = re.exec(api)); ) {
    const attrs = m[1] ?? '';
    const nombre = m[3]!;
    if (/^aux/i.test(nombre)) continue; // helpers stay hidden, as in Gobstones Jr
    const etiqueta = /@ATTRIBUTE@block_name@([\s\S]*?)@\*\//.exec(attrs)?.[1]?.trim();
    const ayuda = /@ATTRIBUTE@tooltip@([\s\S]*?)@\*\//.exec(attrs)?.[1]?.trim();
    const params = m[4]!.split(',').map((p) => p.trim()).filter(Boolean);
    out.push({ nombre, tipo: m[2] === 'procedure' ? 'procedimiento' : 'funcion', params, etiqueta, ayuda });
  }
  return out;
}

/** "MoverALuchoAl_" → "Mover A Lucho Al _"; used when there is no block_name attribute. */
function etiquetaPorDefecto(nombre: string) {
  return nombre.replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, '$1 $2').replace(/_/g, ' _ ').replace(/\s+/g, ' ').trim();
}

/** Defines (or redefines) one block per primitive; block type = procedure name, inputs arg1..argN. */
export function registrarPrimitivas(ps: Primitiva[]) {
  for (const p of ps) {
    const texto = p.etiqueta ?? etiquetaPorDefecto(p.nombre);
    const huecos = (texto.match(/_/g) ?? []).length;
    let i = 0;
    // each "_" in the label becomes an argument socket; arguments without a "_" go at the end
    let message = texto.replace(/_/g, () => `%${++i}`);
    for (let k = huecos; k < p.params.length; k++) message += ` %${++i}`;
    const args = p.params.map((_, k) => ({ type: 'input_value', name: `arg${k + 1}` }));
    const def: Record<string, unknown> = {
      type: p.nombre,
      message0: message.replace(/%(\d+)/g, (_, n) => (Number(n) <= args.length ? `%${n}` : '')),
      args0: args,
      colour: HUE.primitiva,
      inputsInline: true,
      tooltip: p.ayuda ?? '',
    };
    if (p.tipo === 'procedimiento') Object.assign(def, { previousStatement: null, nextStatement: null });
    else def.output = null;
    delete (Blockly.Blocks as Record<string, unknown>)[p.nombre];
    Blockly.defineBlocksWithJsonArray([def]);
  }
}
