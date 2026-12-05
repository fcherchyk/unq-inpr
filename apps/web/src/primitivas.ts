import { definicionesFuente, soloFirma, type FeatureId } from '@pg/lang-core';

/**
 * What a student can use in an exercise, beyond what they define: Gobstones' own primitives, the exercise's
 * primitives (its given code) and their library (what they defined in library exercises already solved).
 * They see the signature and the contract; the implementation is provided by the system.
 */
export type Origen = 'gobstones' | 'ejercicio' | 'biblioteca';

export interface PrimitivaDisp {
  nombre: string;
  /** procedure / function: invocable; valor: literal or enumerated value */
  tipo: 'procedure' | 'function' | 'valor';
  params: string[];
  /** "procedure Poner(color)", or the value itself */
  firma: string;
  contrato?: string;
  origen: Origen;
  /** library: the exercise it comes from */
  ejercicio?: { slug: string; titulo: string };
  /** values: their type (Color, Dirección, Booleano) */
  tipoValor?: string;
}

interface Builtin {
  nombre: string;
  tipo: PrimitivaDisp['tipo'];
  params?: string[];
  contrato: string;
  feature: FeatureId;
  tipoValor?: string;
}

const B: Builtin[] = [
  { nombre: 'Poner', tipo: 'procedure', params: ['color'], feature: 'comandos', contrato: 'PROPÓSITO: Pone una bolita del color dado en la celda actual.\nPARÁMETROS:\n  * color: Color - el color de la bolita a poner.' },
  { nombre: 'Sacar', tipo: 'procedure', params: ['color'], feature: 'comandos', contrato: 'PROPÓSITO: Saca una bolita del color dado de la celda actual.\nPRECONDICIONES: Hay al menos una bolita de ese color en la celda actual.\nPARÁMETROS:\n  * color: Color - el color de la bolita a sacar.' },
  { nombre: 'Mover', tipo: 'procedure', params: ['dirección'], feature: 'comandos', contrato: 'PROPÓSITO: Mueve el cabezal una celda en la dirección dada.\nPRECONDICIONES: Hay una celda en esa dirección.\nPARÁMETROS:\n  * dirección: Dirección - hacia dónde mover el cabezal.' },
  { nombre: 'IrAlBorde', tipo: 'procedure', params: ['dirección'], feature: 'comandos', contrato: 'PROPÓSITO: Lleva el cabezal al borde del tablero en la dirección dada.\nPARÁMETROS:\n  * dirección: Dirección - hacia qué borde ir.' },
  { nombre: 'VaciarTablero', tipo: 'procedure', feature: 'comandos', contrato: 'PROPÓSITO: Saca todas las bolitas de todas las celdas del tablero.' },
  { nombre: 'BOOM', tipo: 'procedure', params: ['mensaje'], feature: 'boom', contrato: 'PROPÓSITO: Hace fallar el programa con el mensaje dado.\nPARÁMETROS:\n  * mensaje: texto entre comillas.' },
  { nombre: 'hayBolitas', tipo: 'function', params: ['color'], feature: 'sensores', contrato: 'PROPÓSITO: Indica si hay al menos una bolita del color dado en la celda actual.\nTIPO: Booleano\nPARÁMETROS:\n  * color: Color' },
  { nombre: 'nroBolitas', tipo: 'function', params: ['color'], feature: 'sensores', contrato: 'PROPÓSITO: Describe cuántas bolitas del color dado hay en la celda actual.\nTIPO: Número\nPARÁMETROS:\n  * color: Color' },
  { nombre: 'puedeMover', tipo: 'function', params: ['dirección'], feature: 'sensores', contrato: 'PROPÓSITO: Indica si el cabezal se puede mover en la dirección dada sin caerse del tablero.\nTIPO: Booleano\nPARÁMETROS:\n  * dirección: Dirección' },
  { nombre: 'siguiente', tipo: 'function', params: ['valor'], feature: 'enumeraciones', contrato: 'PROPÓSITO: Describe el siguiente del valor dado (color, dirección, número o booleano), en forma circular.\nTIPO: el mismo del valor\nPARÁMETROS:\n  * valor: Color, Dirección, Número o Booleano' },
  { nombre: 'previo', tipo: 'function', params: ['valor'], feature: 'enumeraciones', contrato: 'PROPÓSITO: Describe el anterior del valor dado (color, dirección, número o booleano), en forma circular.\nTIPO: el mismo del valor\nPARÁMETROS:\n  * valor: Color, Dirección, Número o Booleano' },
  { nombre: 'opuesto', tipo: 'function', params: ['valor'], feature: 'enumeraciones', contrato: 'PROPÓSITO: Describe la dirección opuesta (o el número con el signo cambiado, o el booleano negado).\nTIPO: el mismo del valor\nPARÁMETROS:\n  * valor: Dirección, Número o Booleano' },
  { nombre: 'minColor', tipo: 'function', feature: 'enumeraciones', contrato: 'PROPÓSITO: Describe el primer color (Azul).\nTIPO: Color' },
  { nombre: 'maxColor', tipo: 'function', feature: 'enumeraciones', contrato: 'PROPÓSITO: Describe el último color (Verde).\nTIPO: Color' },
  { nombre: 'minDir', tipo: 'function', feature: 'enumeraciones', contrato: 'PROPÓSITO: Describe la primera dirección (Norte).\nTIPO: Dirección' },
  { nombre: 'maxDir', tipo: 'function', feature: 'enumeraciones', contrato: 'PROPÓSITO: Describe la última dirección (Oeste).\nTIPO: Dirección' },
  ...['Azul', 'Negro', 'Rojo', 'Verde'].map((c): Builtin => ({ nombre: c, tipo: 'valor', feature: 'comandos', tipoValor: 'Color', contrato: 'Color.' })),
  ...['Norte', 'Este', 'Sur', 'Oeste'].map((d): Builtin => ({ nombre: d, tipo: 'valor', feature: 'comandos', tipoValor: 'Dirección', contrato: 'Dirección.' })),
  { nombre: 'True', tipo: 'valor', feature: 'literales_booleanos', tipoValor: 'Booleano', contrato: 'Booleano: verdadero.' },
  { nombre: 'False', tipo: 'valor', feature: 'literales_booleanos', tipoValor: 'Booleano', contrato: 'Booleano: falso.' },
];

/** keywords, each with the feature (tool) that unlocks it */
export const PALABRAS: { palabra: string; feature: FeatureId }[] = [
  { palabra: 'program', feature: 'programa' },
  { palabra: 'procedure', feature: 'procedimientos' },
  { palabra: 'function', feature: 'funciones' },
  { palabra: 'return', feature: 'funciones' },
  { palabra: 'repeat', feature: 'repeticion' },
  { palabra: 'while', feature: 'mientras' },
  { palabra: 'if', feature: 'alternativa' },
  { palabra: 'elseif', feature: 'alternativa' },
  { palabra: 'else', feature: 'alternativa' },
  { palabra: 'not', feature: 'logicos' },
  { palabra: 'div', feature: 'numericas' },
  { palabra: 'mod', feature: 'numericas' },
];

const firmaDe = (tipo: 'procedure' | 'function', nombre: string, params: string[]) => `${tipo} ${nombre}(${params.join(', ')})`;

/** Gobstones' primitives the student can use with the tools unlocked (all of them when `habilitadas` is null) */
export function primitivasGobstones(habilitadas: ReadonlySet<string> | null): PrimitivaDisp[] {
  return B.filter((b) => !habilitadas || habilitadas.has(b.feature)).map((b) => ({
    nombre: b.nombre,
    tipo: b.tipo,
    params: b.params ?? [],
    firma: b.tipo === 'valor' ? b.nombre : firmaDe(b.tipo, b.nombre, b.params ?? []),
    contrato: b.contrato,
    origen: 'gobstones',
    tipoValor: b.tipoValor,
  }));
}

/** every Gobstones primitive by name, unlocked or not (hover and "go to" still explain a locked one) */
export const TODAS_GOBSTONES = new Map(primitivasGobstones(null).map((p) => [p.nombre, p]));

/** the exercise's primitives: what its given code defines (helpers starting with "aux" stay hidden) */
export function primitivasEjercicio(api: string | undefined): PrimitivaDisp[] {
  if (!api?.trim()) return [];
  return definicionesFuente(api)
    .filter((d) => !/^aux/i.test(d.nombre))
    .map((d) => ({ nombre: d.nombre, tipo: d.tipo, params: d.params, firma: d.firma, contrato: d.contrato, origen: 'ejercicio' }));
}

/** text of a "file" with the signatures and contracts, without the implementations */
export function archivoDeFirmas(ps: PrimitivaDisp[]): string {
  return ps.map((p) => soloFirma(p)).join('\n\n');
}
