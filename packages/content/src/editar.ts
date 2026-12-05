/**
 * Editing an exercise's tests from the app (docente): the YAML file on disk is the source of truth, so the
 * change is written there, keeping the rest of the file (fields, comments) as it is.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, isScalar, parse as parseYaml, parseDocument, visit, type Node } from 'yaml';
import { z } from 'zod';
import { TestCase } from './schema.ts';

/** Path of the YAML file that defines the exercise `slug` (hidden ones included), or null. */
export function archivoDeEjercicio(dir: string, slug: string): string | null {
  const unidades = join(dir, 'unidades');
  if (!existsSync(unidades)) return null;
  for (const u of readdirSync(unidades).sort()) {
    const ed = join(unidades, u, 'ejercicios');
    if (!statSync(join(unidades, u)).isDirectory() || !existsSync(ed)) continue;
    for (const f of readdirSync(ed).filter((x) => x.endsWith('.yaml') && !x.startsWith('.'))) {
      const file = join(ed, f);
      const doc = parseYaml(readFileSync(file, 'utf8')) as { slug?: unknown } | null;
      if (doc?.slug === slug) return file;
    }
  }
  return null;
}

/** Short collections of plain values ([0, 0], { verde: 1 }) are written on one line. */
function compacto<T extends Node>(n: T): T {
  visit(n, {
    Seq: (_, s) => void (s.flow = s.items.every((i) => isScalar(i))),
    Map: (_, m) => void (m.flow = m.items.every((p) => isScalar(p.value))),
  });
  return n;
}

/** The tests of the exercise in `file`, as YAML text. */
export function testsComoYaml(file: string): string {
  const datos = parseYaml(readFileSync(file, 'utf8')) as { tests?: unknown[] };
  const doc = new Document(datos.tests ?? []);
  compacto(doc.contents!);
  return doc.toString({ flowCollectionPadding: false });
}

/**
 * Parses and validates tests written as YAML (a list of tests). Throws with a readable message.
 */
export function leerTests(texto: string): z.infer<typeof TestCase>[] {
  let datos: unknown;
  try {
    datos = parseYaml(texto);
  } catch (e) {
    throw new Error('El YAML no es válido: ' + (e as Error).message);
  }
  const r = z.array(TestCase).safeParse(datos ?? []);
  if (!r.success) throw new Error(r.error.issues.map((i) => `${i.path.length ? 'test ' + i.path.join('.') : '(lista)'}: ${i.message}`).join('; '));
  const nombres = new Set<string>();
  for (const t of r.data) {
    if (nombres.has(t.nombre)) throw new Error(`Hay dos tests llamados "${t.nombre}".`);
    nombres.add(t.nombre);
  }
  return r.data;
}

/** Replaces the `tests` of the exercise in `file`; returns the previous file text, to undo. */
export function reemplazarTests(file: string, tests: z.infer<typeof TestCase>[]): string {
  const antes = readFileSync(file, 'utf8');
  const doc = parseDocument(antes);
  doc.set('tests', compacto(doc.createNode(tests)));
  writeFileSync(file, doc.toString());
  return antes;
}
