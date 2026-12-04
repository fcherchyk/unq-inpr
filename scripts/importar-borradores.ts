/**
 * Turns the drafts extracted from the .docx guides (content/borradores/Pn.json) into exercise files.
 * - Coding exercises → unidades/<unit>/ejercicios/NN-slug.yaml with `borrador: true` (only if the file does not exist yet:
 *   authored exercises are never overwritten).
 * - "EN PAPEL" exercises → actividades_papel of the unit.
 * Usage: npx tsx scripts/importar-borradores.ts
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument, stringify } from 'yaml';

const root = 'content';
const unitsDir = join(root, 'unidades');

interface Draft {
  unidad: string;
  titulo: string;
  secciones: { titulo: string; ejercicios: { titulo: string; enunciado: string; en_papel: boolean; imagenes: string[] }[] }[];
}

function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
    .replace(/-$/, '');
}

const unitFolders = readdirSync(unitsDir);
let created = 0;
for (const f of readdirSync(join(root, 'borradores')).filter((f) => /^P\d+\.json$/.test(f))) {
  const draft: Draft = JSON.parse(readFileSync(join(root, 'borradores', f), 'utf8'));
  const folder = unitFolders.find((u) => {
    const doc = parseDocument(readFileSync(join(unitsDir, u, 'unidad.yaml'), 'utf8'));
    return doc.get('guia') === draft.unidad;
  });
  if (!folder) {
    console.warn(`Sin unidad para ${draft.unidad}`);
    continue;
  }
  const exDir = join(unitsDir, folder, 'ejercicios');
  const existing = existsSync(exDir) ? readdirSync(exDir) : [];
  const papel: { titulo: string; enunciado: string }[] = [];
  let n = 0;
  for (const sec of draft.secciones) {
    for (const ex of sec.ejercicios) {
      const titulo = ex.titulo.trim();
      if (!titulo || titulo.length > 80) continue; // headings misused in the .docx
      if (ex.en_papel) {
        papel.push({ titulo, enunciado: ex.enunciado });
        continue;
      }
      n++;
      const slug = `${draft.unidad.toLowerCase()}-${slugify(titulo)}`;
      if (existing.some((e) => e.endsWith(`-${slug}.yaml`) || e.includes(slug))) continue;
      const file = join(exDir, `${String(n).padStart(2, '0')}-${slug}.yaml`);
      const body = {
        slug,
        titulo,
        ...(sec.titulo ? { seccion: sec.titulo.charAt(0) + sec.titulo.slice(1).toLowerCase() } : {}),
        fuente: `Guía ${draft.unidad}`,
        borrador: true,
        enunciado: ex.enunciado,
      };
      writeFileSync(file, stringify(body, { lineWidth: 0 }));
      created++;
    }
  }
  const unitFile = join(unitsDir, folder, 'unidad.yaml');
  const doc = parseDocument(readFileSync(unitFile, 'utf8'));
  doc.set('actividades_papel', papel);
  writeFileSync(unitFile, doc.toString({ lineWidth: 0 }));
}
if (existsSync(join(root, 'borradores', 'media'))) cpSync(join(root, 'borradores', 'media'), join(root, 'media'), { recursive: true });
console.log(`${created} ejercicios borrador creados.`);
