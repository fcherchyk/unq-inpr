/**
 * Toolbox like Gobstones Jr's, filtered by the activity's `visibles` list (block types and category names,
 * as in the activities' meta.yml) and with `deshabilitados` shown greyed out.
 */
import type { Primitiva } from './definiciones.ts';

type Item = { kind: 'block'; type: string; disabled?: boolean; inputs?: Record<string, unknown> } | { kind: 'category'; name: string; colour?: string; custom?: string; expanded?: string; contents?: Item[] } | { kind: 'sep' };

const sombra = (tipo: string, campo: string, valor: string) => ({ shadow: { type: tipo, fields: { [campo]: valor } } });
const COLOR = { COLOR: sombra('ColorSelector', 'ColorDropdown', 'Rojo') };
const DIR = { DIRECCION: sombra('DireccionSelector', 'DireccionDropdown', 'Norte') };

/** category → blocks; aliases are names used by some activities for the same thing */
const ESTRUCTURA: { grupo: string; categorias: { nombre: string; alias?: string[]; bloques?: [string, Record<string, unknown>?][]; custom?: string; colour: string }[] }[] = [
  {
    grupo: 'COMANDOS',
    categorias: [
      { nombre: 'Comandos primitivos', alias: ['Comandos básicos'], colour: '#5b80a5', bloques: [['Poner', COLOR], ['Sacar', COLOR], ['Mover', DIR], ['IrAlBorde', DIR], ['VaciarTablero'], ['BOOM']] },
      { nombre: 'Procedimientos primitivos', colour: '#5b67a5', custom: 'PRIMITIVOS_PROC' },
      { nombre: 'Mis procedimientos', colour: '#5ba55b', custom: 'MIS_PROCEDIMIENTOS' },
      { nombre: 'Alternativas', colour: '#a5745b', bloques: [['AlternativaSimple'], ['AlternativaCompleta']] },
      { nombre: 'Repeticiones', colour: '#a5745b', bloques: [['RepeticionSimple', { count: { shadow: { type: 'math_number', fields: { NUM: 2 } } } }], ['RepeticionCondicional']] },
      { nombre: 'Asignación', colour: '#a5745b', custom: 'ASIGNACION' },
    ],
  },
  {
    grupo: 'EXPRESIONES',
    categorias: [
      { nombre: 'Valores literales', colour: '#5ba58c', bloques: [['math_number'], ['ColorSelector'], ['DireccionSelector'], ['BoolSelector']] },
      { nombre: 'Expresiones primitivas', alias: ['Expresiones básicas'], colour: '#5ba58c', bloques: [['hayBolitas', { VALUE: sombra('ColorSelector', 'ColorDropdown', 'Rojo') }], ['puedeMover', { VALUE: sombra('DireccionSelector', 'DireccionDropdown', 'Norte') }], ['nroBolitas', { VALUE: sombra('ColorSelector', 'ColorDropdown', 'Rojo') }]] },
      { nombre: 'Funciones primitivas', alias: ['FuncionesPrimitivas'], colour: '#5b67a5', custom: 'PRIMITIVAS_FUNC' },
      { nombre: 'Mis funciones', colour: '#5ba55b', custom: 'MIS_FUNCIONES' },
      { nombre: 'Operadores', colour: '#745ba5', bloques: [['OperadorNumerico'], ['OperadorDeComparacion'], ['OperadorLogico'], ['not'], ['siguiente'], ['previo'], ['opuesto']] },
    ],
  },
  {
    grupo: 'DEFINICIONES',
    categorias: [
      { nombre: 'Procedimientos', colour: '#5ba55b', bloques: [['procedures_defnoreturnnoparams'], ['procedures_defnoreturn']] },
      { nombre: 'Funciones', colour: '#5ba55b', bloques: [['procedures_defreturnsimple'], ['procedures_defreturn']] },
    ],
  },
];

/** names used in `visibles` for single blocks that are not their type */
const ALIAS_BLOQUE: Record<string, string> = { Numero: 'math_number', Color: 'ColorSelector', Direccion: 'DireccionSelector', Booleano: 'BoolSelector', OperadorDeNegacion: 'not', Asignacion: 'Asignación' };

export function armarToolbox(opts: { visibles?: string[]; deshabilitados?: string[]; primitivas: Primitiva[] }) {
  const vis = opts.visibles ? new Set(opts.visibles.map((v) => ALIAS_BLOQUE[v] ?? v)) : null;
  const off = new Set((opts.deshabilitados ?? []).map((v) => ALIAS_BLOQUE[v] ?? v));
  const ver = (...nombres: string[]) => !vis || nombres.some((n) => vis.has(n));
  const contents: Item[] = [];
  for (const g of ESTRUCTURA) {
    const cats: Item[] = [];
    for (const c of g.categorias) {
      const nombres = [c.nombre, ...(c.alias ?? [])];
      if (c.custom) {
        const hay = c.custom === 'PRIMITIVOS_PROC' ? opts.primitivas.some((p) => p.tipo === 'procedimiento') : c.custom === 'PRIMITIVAS_FUNC' ? opts.primitivas.some((p) => p.tipo === 'funcion') : true;
        if (hay && ver(...nombres)) cats.push({ kind: 'category', name: c.nombre, colour: c.colour, custom: c.custom });
        continue;
      }
      const todaLaCategoria = ver(...nombres) && !!vis;
      const bloques = (c.bloques ?? [])
        .filter(([t]) => !vis || todaLaCategoria || vis.has(t))
        .map(([t, inputs]): Item => ({ kind: 'block', type: t, ...(inputs ? { inputs } : {}), ...(off.has(t) ? { disabled: true } : {}) }));
      if (bloques.length) cats.push({ kind: 'category', name: c.nombre, colour: c.colour, contents: bloques });
    }
    if (cats.length) contents.push({ kind: 'category', name: g.grupo, colour: '#888', expanded: 'true', contents: cats });
  }
  return { kind: 'categoryToolbox', contents };
}
