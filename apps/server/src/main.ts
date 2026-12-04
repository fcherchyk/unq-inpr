import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { migrate, openPglite } from './db.ts';
import { outboxMailer } from './mailer.ts';
import { seedIfEmpty, seedLocal } from './seed.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const dataDir = resolve(process.env.DATA_DIR ?? join(root, 'data'));
const contentDir = resolve(process.env.CONTENT_DIR ?? join(root, 'content'));
const port = Number(process.env.API_PORT ?? 3001);
const appUrl = process.env.APP_URL ?? 'http://localhost:5173';

mkdirSync(dataDir, { recursive: true });
const db = await openPglite(join(dataDir, 'pglite'));
await migrate(db);
const mailer = outboxMailer(join(dataDir, 'outbox'));
if (await seedIfEmpty(db, process.env.SEED_FILE ?? join(here, '../dev-seed.json'), mailer, appUrl))
  console.log('Base vacía: se cargaron los usuarios de apps/server/dev-seed.json (los mails quedan en data/outbox).');
const locales = await seedLocal(db, process.env.LOCAL_SEED_FILE ?? join(here, '../dev-seed.local.json'), mailer, appUrl);
if (locales.length) console.log('Usuarios de apps/server/dev-seed.local.json: ' + locales.join(', '));

const app = await buildApp({ db, mailer, contentDir, appUrl, logger: false });
if (process.argv.includes('--solo-seed')) {
  await db.close();
  process.exit(0);
}
await app.listen({ port, host: '127.0.0.1' });
console.log(`Servidor en http://127.0.0.1:${port}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, async () => {
    await app.close();
    await db.close();
    process.exit(0);
  });
