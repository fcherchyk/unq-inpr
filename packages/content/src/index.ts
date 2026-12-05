import { corregir, parse, type FeatureId } from '@pg/lang-core';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { Exercise, Tool, Unit, type ExerciseT, type Guide } from './schema.ts';

export * from './schema.ts';
export * from './editar.ts';

export interface LoadError {
  file: string;
  message: string;
}

function readYaml(file: string): unknown {
  return parseYaml(readFileSync(file, 'utf8'));
}

function zodErrors(file: string, err: z.ZodError): LoadError[] {
  return err.issues.map((i) => ({ file, message: `${i.path.join('.') || '(raíz)'}: ${i.message}` }));
}

/**
 * Loads and validates a guide folder:
 *   guia.yaml, herramientas/*.yaml, unidades/<nn-slug>/unidad.yaml, unidades/<nn-slug>/ejercicios/<nn-slug>.yaml
 * All or nothing: returns errors per file and no guide if anything is wrong.
 * With `verificarSoluciones`, every exercise that has a `solucion.gbs` next to it must pass its own tests
 * using only the tools unlocked up to its unit.
 */
export function loadGuide(dir: string, opts: { verificarSoluciones?: boolean } = {}): { guide?: Guide; errors: LoadError[] } {
  const errors: LoadError[] = [];
  const rel = (f: string) => relative(dir, f);

  const guiaFile = join(dir, 'guia.yaml');
  if (!existsSync(guiaFile)) return { errors: [{ file: 'guia.yaml', message: 'No existe.' }] };
  const guia = z.object({ titulo: z.string() }).safeParse(readYaml(guiaFile));
  if (!guia.success) return { errors: zodErrors('guia.yaml', guia.error) };

  const tools: z.infer<typeof Tool>[] = [];
  for (const f of listYaml(join(dir, 'herramientas'))) {
    const r = Tool.safeParse(readYaml(f));
    if (r.success) tools.push(r.data);
    else errors.push(...zodErrors(rel(f), r.error));
  }
  const toolSlugs = new Set(tools.map((t) => t.slug));

  const unidades: Guide['unidades'] = [];
  const unitsDir = join(dir, 'unidades');
  const seenSlugs = new Set<string>();
  let orden = 0;
  /** features unlocked by the tools of this unit and the previous ones (unit dirs sort by number) */
  const enabled = new Set<FeatureId>();
  const unitDirs = existsSync(unitsDir) ? readdirSync(unitsDir).filter((d) => statSync(join(unitsDir, d)).isDirectory()).sort() : [];
  for (const ud of unitDirs) {
    const uf = join(unitsDir, ud, 'unidad.yaml');
    const r = Unit.safeParse(readYaml(uf));
    if (!r.success) {
      errors.push(...zodErrors(rel(uf), r.error));
      continue;
    }
    const unit = r.data;
    for (const t of unit.herramientas) if (!toolSlugs.has(t)) errors.push({ file: rel(uf), message: `herramientas: "${t}" no existe en herramientas/.` });
    for (const t of tools) if (unit.herramientas.includes(t.slug)) t.habilita.forEach((f) => enabled.add(f));
    const ejercicios: Guide['unidades'][number]['ejercicios'] = [];
    for (const ef of listYaml(join(unitsDir, ud, 'ejercicios'))) {
      const er = Exercise.safeParse(readYaml(ef));
      if (!er.success) {
        errors.push(...zodErrors(rel(ef), er.error));
        continue;
      }
      const ex = er.data;
      if (seenSlugs.has(ex.slug)) errors.push({ file: rel(ef), message: `slug: "${ex.slug}" está repetido.` });
      seenSlugs.add(ex.slug);
      errors.push(...checkCode(rel(ef), ex));
      if (opts.verificarSoluciones) {
        const sol = ef.replace(/\.yaml$/, '.solucion.gbs');
        if (existsSync(sol) && !ex.borrador) {
          const res = corregir(readFileSync(sol, 'utf8'), ex, { enabled: new Set(enabled), tools });
          if (!res.passed) {
            const why = [...res.diagnostics.map((d) => d.message), ...res.tests.filter((t) => !t.ok).map((t) => `${t.nombre}: ${t.mensaje}`)];
            errors.push({ file: rel(sol), message: 'La solución de referencia no aprueba: ' + why.join(' | ') });
          }
        }
      }
      if (!ex.oculto) ejercicios.push({ ...ex, unidad: unit.slug, orden: ++orden });
    }
    unidades.push({ ...unit, ejercicios });
  }
  unidades.sort((a, b) => a.numero - b.numero);
  if (errors.length) return { errors };
  return { guide: { titulo: guia.data.titulo, herramientas: tools, unidades }, errors };
}

function listYaml(d: string): string[] {
  if (!existsSync(d)) return [];
  return readdirSync(d)
    // hidden files (macOS "._x.yaml" copies, editor backups) are not content
    .filter((f) => f.endsWith('.yaml') && !f.startsWith('.'))
    .sort()
    .map((f) => join(d, f));
}

function checkCode(file: string, ex: ExerciseT): LoadError[] {
  const out: LoadError[] = [];
  if (ex.api?.trim()) {
    try {
      parse(ex.api);
    } catch (e) {
      out.push({ file, message: `api: ${(e as Error).message}` });
    }
  }
  return out;
}

/** Flat list of exercises in the order students must solve them. */
export function exerciseOrder(g: Guide): Guide['unidades'][number]['ejercicios'] {
  return g.unidades.flatMap((u) => u.ejercicios);
}
