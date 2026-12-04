import { loadGuide } from './index.ts';

const dir = process.argv[2] ?? 'content';
const { guide, errors } = loadGuide(dir, { verificarSoluciones: true });
if (errors.length) {
  for (const e of errors) console.error(`✗ ${e.file}: ${e.message}`);
  console.error(`\n${errors.length} error(es). No se importa nada.`);
  process.exit(1);
}
for (const u of guide!.unidades) {
  const pub = u.ejercicios.filter((e) => !e.borrador).length;
  console.log(`✓ ${String(u.numero).padStart(2)} ${u.titulo}: ${u.ejercicios.length} ejercicios (${pub} con tests), ${u.videos.length} videos`);
}
console.log(`\n${guide!.herramientas.length} herramientas. Contenido válido.`);
