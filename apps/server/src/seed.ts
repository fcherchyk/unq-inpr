import { existsSync, readFileSync } from 'node:fs';
import { hashPassword, issueTempPassword, type Rol } from './auth.ts';
import type { Db } from './db.ts';
import { accessMail, type Mailer } from './mailer.ts';

interface SeedUser { email: string; nombre: string; rol?: Rol; perfiles?: Rol[]; password?: string; temporal?: boolean }
interface SeedFile {
  usuarios: SeedUser[];
  herramientas_habilitadas?: string[];
}

/** Creates the user if missing and adds any missing profiles. Existing passwords are not touched. */
async function upsertUser(db: Db, u: SeedUser, mailer: Mailer, appUrl: string): Promise<'creado' | 'actualizado' | 'igual'> {
  const perfiles = u.perfiles ?? (u.rol ? [u.rol] : ['alumno']);
  const prev = (await db.query<{ id: number }>('SELECT id FROM usuarios WHERE email = $1', [u.email.toLowerCase()])).rows[0];
  let id = prev?.id;
  if (!id) {
    id = (await db.query<{ id: number }>('INSERT INTO usuarios (email, nombre, perfil_actual) VALUES ($1, $2, $3) RETURNING id', [u.email.toLowerCase(), u.nombre, perfiles[0]])).rows[0]!.id;
    if (u.password && !u.temporal) {
      await db.query('UPDATE usuarios SET password_hash = $2, password_temporal = false WHERE id = $1', [id, await hashPassword(u.password)]);
    } else {
      const pw = await issueTempPassword(db, id);
      await mailer.send(accessMail(u.email, u.nombre, pw, appUrl));
    }
  }
  let added = 0;
  for (const r of perfiles) added += (await db.query('INSERT INTO perfiles (usuario_id, rol) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1', [id, r])).rows.length;
  return !prev ? 'creado' : added ? 'actualizado' : 'igual';
}

/** Local, git-ignored seed (personal accounts for development): applied on every start, only adds what is missing. */
export async function seedLocal(db: Db, path: string, mailer: Mailer, appUrl: string): Promise<string[]> {
  if (!existsSync(path)) return [];
  const seed = JSON.parse(readFileSync(path, 'utf8')) as SeedFile;
  const out: string[] = [];
  for (const u of seed.usuarios) {
    const r = await upsertUser(db, u, mailer, appUrl);
    if (r !== 'igual') out.push(`${u.email} (${r})`);
  }
  return out;
}

/** Loads development users and unlocked tools, only when the database has no users. */
export async function seedIfEmpty(db: Db, seedPath: string, mailer: Mailer, appUrl: string): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM usuarios');
  if (rows[0]!.n > 0) return false;
  const seed = JSON.parse(readFileSync(seedPath, 'utf8')) as SeedFile;
  for (const u of seed.usuarios) await upsertUser(db, u, mailer, appUrl);
  for (const h of seed.herramientas_habilitadas ?? []) await db.query('INSERT INTO herramientas_habilitadas (herramienta) VALUES ($1) ON CONFLICT DO NOTHING', [h]);
  return true;
}

/**
 * Production bootstrap: with an empty database, creates the first admin (ADMIN_EMAIL / ADMIN_NOMBRE) and mails
 * them a temporary password. Everything else is loaded from the app.
 */
export async function seedAdmin(db: Db, email: string, nombre: string, mailer: Mailer, appUrl: string): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM usuarios');
  if (rows[0]!.n > 0) return false;
  await upsertUser(db, { email, nombre, perfiles: ['admin', 'docente'] }, mailer, appUrl);
  return true;
}
