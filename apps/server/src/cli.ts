/**
 * Administración por línea de comandos (para cuando todavía no hay admin, o para tareas en lote).
 *
 *   crear-usuario --nombre "Ana" (--usuario ana | --email ana@x.com) [--password clave | --sin-password]
 *                 [--perfiles admin,docente,alumno] [--curso "Comisión 1"]
 *
 * Si el usuario ya existe (por email o usuario), le agrega los perfiles y, si se pasa --password, la reemplaza.
 * Sin --password necesita --email: se le manda una contraseña temporal. Con --sin-password no se le manda nada
 * y elige su contraseña con "Olvidé mi contraseña" (hace falta SMTP_URL para que le llegue el enlace).
 * Usa la misma base que el servidor (DATABASE_URL, o PGlite en DATA_DIR; con PGlite el servidor tiene que estar detenido).
 *
 * En Docker:  docker compose exec app node_modules/.bin/tsx apps/server/src/cli.ts crear-usuario --usuario fede ...
 */
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { passwordProblem, ROLES, type Rol } from './auth.ts';
import { migrate, openPglite, openPostgres } from './db.ts';
import { outboxMailer, smtpMailer } from './mailer.ts';
import { upsertUser } from './seed.ts';

const [cmd, ...rest] = process.argv.slice(2);
const args: Record<string, string> = {};
const FLAGS = ['sin-password'];
for (let i = 0; i < rest.length; i++) {
  const k = rest[i]!;
  if (k.startsWith('--') && FLAGS.includes(k.slice(2))) {
    args[k.slice(2)] = 'si';
    continue;
  }
  if (!k.startsWith('--') || rest[i + 1] === undefined) {
    console.error(`Argumento inválido: ${k}`);
    process.exit(2);
  }
  args[k.slice(2)] = rest[++i]!;
}

if (cmd !== 'crear-usuario') {
  console.error('Uso: cli.ts crear-usuario --nombre "Nombre" (--usuario u | --email e) [--password p | --sin-password] [--perfiles admin,docente,alumno] [--curso "Curso"]');
  process.exit(2);
}

const perfiles = (args.perfiles ?? 'alumno').split(',').map((p) => p.trim()) as Rol[];
const malos = perfiles.filter((p) => !ROLES.includes(p));
if (malos.length) {
  console.error(`Perfil desconocido: ${malos.join(', ')} (válidos: ${ROLES.join(', ')})`);
  process.exit(2);
}
if (!args.nombre) {
  console.error('Falta --nombre.');
  process.exit(2);
}
if (args['sin-password'] && args.password) {
  console.error('--password y --sin-password no van juntos.');
  process.exit(2);
}
if (args.password && passwordProblem(args.password))
  console.warn(`Aviso: contraseña débil para "${args.usuario ?? args.email}" (${passwordProblem(args.password)}). Cambiala antes de publicar la plataforma.`);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const dataDir = resolve(process.env.DATA_DIR ?? join(root, 'data'));
const db = process.env.DATABASE_URL ? await openPostgres(process.env.DATABASE_URL) : await openPglite(join(dataDir, 'pglite'));
await migrate(db);
const appUrl = (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const mailer = process.env.SMTP_URL ? smtpMailer(process.env.SMTP_URL, process.env.MAIL_FROM ?? 'Plataforma <no-responder@localhost>') : outboxMailer(join(dataDir, 'outbox'));
try {
  const r = await upsertUser(db, { nombre: args.nombre, usuario: args.usuario, email: args.email, password: args.password, sinPassword: !!args['sin-password'], perfiles }, mailer, appUrl, true);
  if (args.curso && perfiles.includes('alumno')) {
    await db.query('INSERT INTO cursos (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING', [args.curso]);
    await db.query(
      `INSERT INTO alumnos_cursos (usuario_id, curso_id)
       SELECT u.id, c.id FROM usuarios u, cursos c WHERE (u.usuario = $1 OR u.email = $2) AND c.nombre = $3 ON CONFLICT DO NOTHING`,
      [args.usuario?.toLowerCase() ?? null, args.email?.toLowerCase() ?? null, args.curso],
    );
  }
  console.log(`${args.usuario ?? args.email}: ${r} (${perfiles.join(', ')})`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await db.close();
}
