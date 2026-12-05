import { SIEMPRE_HABILITADAS, type CheckContext, type FeatureId, type ToolInfo } from '@pg/lang-core';
import type { Guide } from '@pg/content/schema';
import type { Db } from './db.ts';

export type Estado = 'bloqueado' | 'disponible' | 'en_progreso' | 'tests_fallidos' | 'tests_ok';
export type Revision = 'to_review' | 'reviewed_ok' | 'commented' | 'rework';
export type Ejercicio = Guide['unidades'][number]['ejercicios'][number];

/** The loaded guide plus lookup helpers. */
export class Contenido {
  readonly orden: Ejercicio[];
  private bySlug: Map<string, Ejercicio>;
  constructor(readonly guia: Guide, readonly version: number) {
    this.orden = guia.unidades.flatMap((u) => u.ejercicios);
    this.bySlug = new Map(this.orden.map((e) => [e.slug, e]));
  }
  ejercicio(slug: string): Ejercicio | undefined {
    return this.bySlug.get(slug);
  }
  unidad(slug: string) {
    return this.guia.unidades.find((u) => u.slug === slug);
  }
  tools(): ToolInfo[] {
    return this.guia.herramientas.map((t) => ({ slug: t.slug, nombre: t.nombre, habilita: t.habilita }));
  }
}

/** the first unit's tools: always enabled, so a course can never start with everything locked */
export function herramientasIniciales(c: Contenido): string[] {
  const primera = [...c.guia.unidades].sort((a, b) => a.numero - b.numero)[0];
  return primera?.herramientas ?? [];
}

export async function herramientasHabilitadas(db: Db, c: Contenido): Promise<Set<string>> {
  const { rows } = await db.query<{ herramienta: string }>('SELECT herramienta FROM herramientas_habilitadas');
  return new Set([...herramientasIniciales(c), ...rows.map((r) => r.herramienta)]);
}

export function checkContext(c: Contenido, habilitadas: Set<string>): CheckContext {
  const enabled = new Set<FeatureId>(SIEMPRE_HABILITADAS);
  for (const t of c.guia.herramientas) if (habilitadas.has(t.slug)) t.habilita.forEach((f) => enabled.add(f));
  return { enabled, tools: c.tools() };
}

export interface FilaProgreso {
  ejercicio: string;
  estado: Exclude<Estado, 'bloqueado' | 'disponible'>;
  revision: Revision | null;
  entregas: number;
}

export interface EstadoEjercicio {
  estado: Estado;
  revision: Revision | null;
  entregas: number;
}

/**
 * Exercises go in order and cannot be skipped:
 * - one with a stored row shows its stored state (en_progreso / tests_fallidos / tests_ok);
 * - otherwise it is "disponible" when the previous one passed its tests and all tools of its unit are unlocked;
 * - otherwise "bloqueado".
 */
export function calcularEstados(c: Contenido, habilitadas: Set<string>, filas: FilaProgreso[]): Map<string, EstadoEjercicio> {
  const byEx = new Map(filas.map((f) => [f.ejercicio, f]));
  const out = new Map<string, EstadoEjercicio>();
  let anteriorOk = true;
  for (const u of c.guia.unidades) {
    const abierta = u.herramientas.every((h) => habilitadas.has(h));
    for (const e of u.ejercicios) {
      const f = byEx.get(e.slug);
      let estado: Estado;
      if (f) estado = f.estado;
      else estado = anteriorOk && abierta ? 'disponible' : 'bloqueado';
      out.set(e.slug, { estado, revision: f?.revision ?? null, entregas: f?.entregas ?? 0 });
      // an exercise without automatic tests cannot be passed on its own: it does not hold back the next one
      anteriorOk = e.borrador ? anteriorOk && estado !== 'bloqueado' : estado === 'tests_ok';
    }
  }
  return out;
}

export async function filasDe(db: Pick<Db, 'query'>, userId: number): Promise<FilaProgreso[]> {
  const { rows } = await db.query<FilaProgreso>('SELECT ejercicio, estado, revision, entregas FROM progreso WHERE usuario_id = $1', [userId]);
  return rows;
}

/** Who may set which review flag. */
export function puedeMarcar(rol: string, flag: Revision | null, propio: boolean): boolean {
  switch (flag) {
    case 'to_review':
      return rol === 'alumno' && propio;
    case 'reviewed_ok':
    case 'commented':
      return rol === 'ayudante' || rol === 'docente' || rol === 'admin';
    case 'rework':
      return rol === 'docente' || rol === 'admin';
    case null:
      return rol === 'docente' || rol === 'admin';
  }
}
