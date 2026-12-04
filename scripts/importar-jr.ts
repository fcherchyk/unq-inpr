/**
 * Imports the inquiry activities of the Gobstones Jr course "curso-InPr-UNQ"
 * (https://github.com/gobstonescursos/curso-InPr-UNQ) as blocks exercises.
 *
 *   npx tsx scripts/importar-jr.ts <path to the repo's Proyectos folder>
 *
 * For each project: statement (images extracted to content/media/jr/<slug>/), boards, the activity's own
 * procedures ("extra.gbs") as given code, toolbox restrictions, initial blocks, attire (cell images), and tests
 * obtained by running the course's reference solution on every board. Projects whose solution cannot be run
 * here (lists, records, …) or that have none stay as drafts: they can be done and reviewed, not auto-approved.
 * Re-running replaces what it generated before (files named 00-jr-* / 90-jr-* and media/jr).
 */
import { corregir, ejecutar, parse, type BoardSpec, type FeatureId } from '../packages/lang-core/src/index.ts';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parse as parseYaml, stringify } from 'yaml';

const ORIGEN = process.argv[2];
if (!ORIGEN || !existsSync(ORIGEN)) {
  console.error('Uso: npx tsx scripts/importar-jr.ts <carpeta Proyectos del repo curso-InPr-UNQ>');
  process.exit(1);
}
const CONTENT = join(import.meta.dirname, '..', 'content');
const MEDIA = join(CONTENT, 'media', 'jr');
const REPO = 'https://github.com/gobstonescursos/curso-InPr-UNQ';

const leer = (f: string) => readFileSync(f, 'utf8').replace(/^﻿/, '');
const slugify = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ── units and the features unlocked up to each one ──
const unidades = readdirSync(join(CONTENT, 'unidades')).filter((d) => statSync(join(CONTENT, 'unidades', d)).isDirectory()).sort();
const herramientas = readdirSync(join(CONTENT, 'herramientas')).map((f) => parseYaml(leer(join(CONTENT, 'herramientas', f))) as { slug: string; nombre: string; habilita: FeatureId[] });
const habilitadasHasta = (n: number) => {
  const s = new Set<FeatureId>();
  for (const d of unidades.slice(0, n)) {
    const u = parseYaml(leer(join(CONTENT, 'unidades', d, 'unidad.yaml'))) as { herramientas?: string[] };
    for (const h of herramientas) if (u.herramientas?.includes(h.slug)) h.habilita.forEach((f) => s.add(f));
  }
  return s;
};

// ── Gobstones Jr formats ──
const COLOR: Record<string, string> = { Azul: 'azul', Negro: 'negro', Rojo: 'rojo', Verde: 'verde' };
function gbb(src: string): BoardSpec {
  let ancho = 1, alto = 1;
  let cabezal: [number, number] = [0, 0];
  const celdas: Record<string, Record<string, number>> = {};
  for (const l of src.split(/\r?\n/)) {
    const t = l.trim().split(/\s+/);
    if (t[0] === 'size') [ancho, alto] = [+t[1]!, +t[2]!];
    else if (t[0] === 'head') cabezal = [+t[1]!, +t[2]!];
    else if (t[0] === 'cell')
      for (let i = 3; i + 1 < t.length; i += 2) if (+t[i + 1]! > 0) (celdas[`${t[1]},${t[2]}`] ??= {})[COLOR[t[i]!]!] = +t[i + 1]!;
  }
  return { ancho, alto, cabezal, ...(Object.keys(celdas).length ? { celdas } : {}) } as BoardSpec;
}

/** Gobstones Jr's TypeCheck(value, example, "message") has no equivalent here: dropped from the given code. */
const sinTypeCheck = (src: string) => src.replace(/^[ \t]*TypeCheck\([^\n]*\)[ \t]*;?[ \t]*\n/gm, '');

function parsea(src: string): string | null {
  try {
    parse(src);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

function enunciadoDe(md: string, slug: string): string {
  let n = 0;
  const dir = join(MEDIA, slug);
  let out = md
    .replace(/^\s*#[^\n]*\n/, '') // "#Proyecto 3.1. Título": the title is shown apart
    .replace(/!\[([^\]]*)\]\(data:image\/(png|jpe?g|gif);base64,([^)\s]+)\)/g, (_, alt: string, ext: string, b64: string) => {
      mkdirSync(dir, { recursive: true });
      const f = `imagen-${++n}.${ext === 'jpeg' ? 'jpg' : ext}`;
      writeFileSync(join(dir, f), Buffer.from(b64, 'base64'));
      return `![${alt}](/media/jr/${slug}/${f})`;
    })
    .replace(/^(>\s*)?<\/?center>\s*$/gm, '')
    .replace(/^\[Enunciado en PDF\]\[PDF\]\s*$/gm, '')
    .replace(/^\[PDF\]:.*$/gm, '');
  // tips about Gobstones Jr's own menus do not apply here
  out = out.replace(/(^>.*\n?)+/gm, (q) => (/tutorial|men[uú] de arriba/i.test(q) ? '' : q));
  return out.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function vestimentaDe(dir: string, slug: string, activa: string | null) {
  const ad = join(dir, 'assets', 'attires');
  if (!existsSync(ad)) return undefined;
  const opciones = readdirSync(ad).filter((d) => existsSync(join(ad, d, 'config.yml')));
  const elegida = opciones.find((o) => o === activa) ?? opciones[0];
  if (!elegida) return undefined;
  const cfg = parseYaml(leer(join(ad, elegida, 'config.yml')).replace(/\t/g, '    ')) as { name?: string; rules: { image: string; when: Record<string, number | string>; head?: boolean }[] };
  // the same attire is shared by many activities: images are stored once, named by their content
  const destino = join(MEDIA, 'vestimentas');
  mkdirSync(destino, { recursive: true });
  const EN: Record<string, string> = { blue: 'azul', black: 'negro', red: 'rojo', green: 'verde' };
  // rules that write text instead of an image (cards) are not supported yet
  const reglas = cfg.rules.filter((r) => r.image && existsSync(join(ad, elegida, r.image))).map((r) => {
    const datos = readFileSync(join(ad, elegida, r.image));
    const f = createHash('sha1').update(datos).digest('hex').slice(0, 16) + '.png';
    if (!existsSync(join(destino, f))) copyFileSync(join(ad, elegida, r.image), join(destino, f));
    const cuando: Record<string, number | string> = {};
    for (const [k, v] of Object.entries(r.when ?? {})) if (EN[k]) cuando[EN[k]!] = typeof v === 'number' ? v : String(v).trim();
    return { imagen: `jr/vestimentas/${f}`, cuando, ...(r.when && 'head' in r.when ? { cabezal: Boolean(r.when.head) } : r.head !== undefined ? { cabezal: r.head } : {}) };
  });
  if (!reglas.length) return undefined;
  return { nombre: cfg.name ?? elegida, activa: true, reglas };
}

// ── clean what a previous run generated ──
for (const u of unidades) {
  const ed = join(CONTENT, 'unidades', u, 'ejercicios');
  for (const f of existsSync(ed) ? readdirSync(ed) : []) if (/^(00|90)-jr-/.test(f)) rmSync(join(ed, f));
}
rmSync(MEDIA, { recursive: true, force: true });

// ── import ──
const resumen: Record<string, number> = {};
const informe: string[] = [];
for (const grupo of readdirSync(ORIGEN).sort((a, b) => parseInt(a) - parseInt(b))) {
  const numGrupo = parseInt(grupo);
  if (!numGrupo) continue;
  const practica = numGrupo === 12;
  const nUnidad = practica ? 11 : numGrupo;
  const unidadDir = unidades[nUnidad - 1];
  if (!unidadDir) continue;
  for (const proy of readdirSync(join(ORIGEN, grupo)).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))) {
    const dir = join(ORIGEN, grupo, proy);
    if (!existsSync(join(dir, 'meta.yml'))) continue;
    const meta = parseYaml(leer(join(dir, 'meta.yml')).replace(/\t/g, '    ')) as {
      name: string;
      attire?: { active?: string | null };
      blocks?: { visible?: string[]; disabled?: string[] };
    };
    const id = /^([\d.]+)\./.exec(proy)?.[1]?.replace(/\.$/, '') ?? '';
    const titulo = meta.name.trim();
    const slug = `jr-${nUnidad}-${id.replace(/\./g, '-')}-${slugify(titulo)}`.replace(/-+/g, '-').slice(0, 70).replace(/-$/, '');
    const notas: string[] = [];

    const tableros = existsSync(join(dir, 'assets/boards'))
      ? readdirSync(join(dir, 'assets/boards')).filter((f) => f.endsWith('.gbb')).sort().map((f) => gbb(leer(join(dir, 'assets/boards', f))))
      : [];
    let api: string | undefined = existsSync(join(dir, 'extra.gbs')) ? sinTypeCheck(leer(join(dir, 'extra.gbs'))).trim() : undefined;
    if (api === '') api = undefined;
    let apiCruda: string | undefined;
    if (api && parsea(api)) {
      apiCruda = api;
      api = undefined;
      notas.push('Usa herramientas (por ejemplo listas o registros) que la plataforma todavía no ejecuta.');
    }

    // reference solution: the first one that runs on every board and passes with the tools of its unit
    const sd = join(dir, 'assets/solutions');
    const candidatas = !apiCruda && tableros.length && existsSync(sd) ? readdirSync(sd).filter((x) => x.endsWith('.gbs')).sort().map((f) => leer(join(sd, f))) : [];
    const testsDe = (code: string) =>
      tableros.map((t, i) => {
        const r = ejecutar(code, api, t, 'program', 500_000);
        return { nombre: tableros.length > 1 ? `Tablero ${i + 1}` : 'Tablero del proyecto', inicial: t, esperado: { celdas: r.final?.celdas ?? {}, cabezal: 'ignorar' as const }, ...(i >= 3 ? { oculto: true } : {}) };
      });
    let solucion: string | undefined;
    let tests: ReturnType<typeof testsDe> = [];
    let motivo = '';
    for (const code of candidatas) {
      if (parsea(code) || !tableros.every((t) => ejecutar(code, api, t, 'program', 500_000).ok)) continue;
      const ts = testsDe(code);
      const res = corregir(code, { api, contratos: 'ninguno', limite_pasos: 500_000, tests: ts.map((t) => ({ ...t, ejecutar: 'program' })) }, { enabled: habilitadasHasta(nUnidad), tools: herramientas });
      if (res.passed) {
        solucion = code;
        tests = ts;
        break;
      }
      motivo ||= [...res.diagnostics.map((d) => d.message), ...res.tests.filter((t) => !t.ok).map((t) => t.mensaje)].join(' | ');
    }
    const borrador = !tests.length;
    if (motivo && !solucion) informe.push(`  ${slug}: ninguna solución aprueba en su unidad → borrador (${motivo.slice(0, 150)})`);
    if (!solucion && !apiCruda)
      notas.push(motivo ? 'Las soluciones del curso usan herramientas de unidades posteriores; queda para revisión docente.' : candidatas.length ? 'La solución del curso no corre sobre sus tableros; queda para revisión docente.' : 'Es una actividad de exploración: no tiene una solución para comparar.');

    const ejercicio: Record<string, unknown> = {
      slug,
      titulo,
      seccion: practica ? 'Práctica integradora (bloques)' : 'Indagación con bloques',
      fuente: `Gobstones Jr · curso InPr UNQ · proyecto ${numGrupo}.${id}`,
      modo: 'bloques',
      enunciado: enunciadoDe(leer(join(dir, 'description.md')), slug) + (notas.length ? `\n> ${notas.join(' ')}\n` : ''),
      contratos: 'ninguno',
      limite_pasos: 500_000,
      ...(api ? { api } : {}),
      ...(tableros[0] ? { tablero: tableros[0] } : {}),
      ...(borrador && tableros.length > 1 ? { tableros: tableros.slice(1) } : {}),
      bloques: {
        ...(meta.blocks?.visible ? { visibles: meta.blocks.visible } : {}),
        ...(meta.blocks?.disabled?.length ? { deshabilitados: meta.blocks.disabled } : {}),
        ...(existsSync(join(dir, 'content.gbk')) && leer(join(dir, 'content.gbk')).trim() ? { inicial: leer(join(dir, 'content.gbk')).trim() } : {}),
      },
      ...(() => {
        const v = vestimentaDe(dir, slug, meta.attire?.active ?? null);
        return v ? { vestimenta: v } : {};
      })(),
      tests,
      borrador,
      // explorations of the first unit without automatic checking: hidden until we decide how to run them (TODO.md)
      ...(borrador && nUnidad === 1 && !practica ? { oculto: true } : {}),
    };

    const prefijo = practica ? '90' : '00';
    const archivo = join(CONTENT, 'unidades', unidadDir, 'ejercicios', `${prefijo}-jr-${String(numGrupo).padStart(2, '0')}-${id.split('.').map((x) => x.padStart(2, '0')).join('-')}-${slugify(titulo).slice(0, 40)}`);
    writeFileSync(archivo + '.yaml', `# importado de ${REPO} — no editar a mano: correr scripts/importar-jr.ts\n` + stringify(ejercicio, { lineWidth: 0 }));
    if (solucion && !borrador) writeFileSync(archivo + '.solucion.gbs', solucion);
    if (apiCruda) writeFileSync(archivo + '.extra-original.gbs', apiCruda);
    const k = borrador ? (apiCruda ? 'borrador: lenguaje no soportado' : 'borrador: sin solución ejecutable') : 'con tests';
    resumen[k] = (resumen[k] ?? 0) + 1;
  }
}
console.log(resumen);
if (informe.length) console.log(informe.join('\n'));
