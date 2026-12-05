import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { migrate, openPglite, openPostgres } from './db.ts';
import { outboxMailer, smtpMailer } from './mailer.ts';
import { seedAdmin, seedIfEmpty, seedLocal } from './seed.ts';

/**
 * Configuration (environment variables):
 *   NODE_ENV=production   no development users; binds 0.0.0.0; secure cookies when APP_URL is https
 *   DATABASE_URL          Postgres; without it, PGlite in DATA_DIR (development)
 *   SMTP_URL, MAIL_FROM   real mail; without SMTP_URL, mails are written to DATA_DIR/outbox
 *   APP_URL               public address, used in mailed links (default http://localhost:5173)
 *   ADMIN_EMAIL, ADMIN_NOMBRE   first admin, created when the database has no users (production)
 *   CONTENT_DIR, WEB_DIR, API_PORT (or PORT in production, as hosting platforms set it), HOST, DATA_DIR
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const prod = process.env.NODE_ENV === 'production';
const dataDir = resolve(process.env.DATA_DIR ?? join(root, 'data'));
const contentDir = resolve(process.env.CONTENT_DIR ?? join(root, 'content'));
const webDir = resolve(process.env.WEB_DIR ?? join(root, 'apps/web/dist'));
// in development PORT belongs to the web dev server (Vite proxies /api to 3001)
const port = Number(process.env.API_PORT ?? (prod ? process.env.PORT : undefined) ?? 3001);
const host = process.env.HOST ?? (prod ? '0.0.0.0' : '127.0.0.1');
const appUrl = (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, '');

if (prod && !process.env.DATABASE_URL) console.warn('Aviso: NODE_ENV=production sin DATABASE_URL: se usa PGlite en ' + dataDir);
if (prod && !process.env.SMTP_URL) console.warn('Aviso: sin SMTP_URL los mails no se envían: quedan en ' + join(dataDir, 'outbox'));

mkdirSync(dataDir, { recursive: true });
const db = process.env.DATABASE_URL ? await openPostgres(process.env.DATABASE_URL) : await openPglite(join(dataDir, 'pglite'));
await migrate(db);
const mailer = process.env.SMTP_URL ? smtpMailer(process.env.SMTP_URL, process.env.MAIL_FROM ?? 'Plataforma de programación <no-responder@localhost>') : outboxMailer(join(dataDir, 'outbox'));

if (prod) {
  if (process.env.ADMIN_EMAIL && (await seedAdmin(db, process.env.ADMIN_EMAIL.toLowerCase(), process.env.ADMIN_NOMBRE ?? 'Admin', mailer, appUrl)))
    console.log(`Base vacía: se creó el admin ${process.env.ADMIN_EMAIL} y se le mandó una contraseña temporal.`);
} else {
  if (await seedIfEmpty(db, process.env.SEED_FILE ?? join(here, '../dev-seed.json'), mailer, appUrl))
    console.log('Base vacía: se cargaron los usuarios de apps/server/dev-seed.json (los mails quedan en data/outbox).');
  const locales = await seedLocal(db, process.env.LOCAL_SEED_FILE ?? join(here, '../dev-seed.local.json'), mailer, appUrl);
  if (locales.length) console.log('Usuarios de apps/server/dev-seed.local.json: ' + locales.join(', '));
}

const app = await buildApp({ db, mailer, contentDir, appUrl, logger: prod, secureCookies: appUrl.startsWith('https://'), webDir: prod ? webDir : undefined, contenidoDesdeDisco: prod, confiarProxy: process.env.TRUST_PROXY === '1' });
if (process.argv.includes('--solo-seed')) {
  await db.close();
  process.exit(0);
}
await app.listen({ port, host });
console.log(`Servidor en http://${host}:${port}` + (prod ? ` (público: ${appUrl})` : ''));

for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, async () => {
    await app.close();
    await db.close();
    process.exit(0);
  });
