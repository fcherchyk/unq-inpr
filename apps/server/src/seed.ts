import { existsSync, readFileSync } from 'node:fs';
import { RE_USUARIO, hashPassword, issueTempPassword, type Rol } from './auth.ts';
import type { Db } from './db.ts';
import { accessMail, type Mailer } from './mailer.ts';

export interface SeedUser { email?: string; usuario?: string; nombre: string; rol?: Rol; perfiles?: Rol[]; password?: string; temporal?: boolean;
  /** no valid password: the person chooses one with "Olvidé mi contraseña" (needs an email) */
  sinPassword?: boolean }
interface SeedFile {
  usuarios: SeedUser[];
  herramientas_habilitadas?: string[];
}

/**
 * Creates the user if missing (found by email or username) and adds any missing profiles.
 * Existing passwords are not touched unless `pisarPassword`.
 */
export async function upsertUser(db: Db, u: SeedUser, mailer: Mailer, appUrl: string, pisarPassword = false): Promise<'creado' | 'actualizado' | 'igual'> {
  const perfiles = u.perfiles ?? (u.rol ? [u.rol] : ['alumno']);
  const email = u.email?.toLowerCase() ?? null;
  const usuario = u.usuario?.toLowerCase() ?? null;
  if (!email && !usuario) throw new Error(`"${u.nombre}" necesita email o usuario.`);
  if (usuario && !RE_USUARIO.test(usuario)) throw new Error(`Usuario inválido: "${usuario}" (3 a 30 letras minúsculas, números, punto, guion o guion bajo).`);
  const prev = (await db.query<{ id: number }>('SELECT id FROM usuarios WHERE email = $1 OR usuario = $2', [email, usuario])).rows[0];
  let id = prev?.id;
  let cambio = false;
  if (!id) {
    id = (await db.query<{ id: number }>('INSERT INTO usuarios (email, usuario, nombre, perfil_actual) VALUES ($1, $2, $3, $4) RETURNING id', [email, usuario, u.nombre, perfiles[0]])).rows[0]!.id;
    if (u.sinPassword) {
      if (!email) throw new Error(`"${usuario}" no tiene email: sin contraseña no podría entrar nunca.`);
    } else if (u.password && !u.temporal) {
      await db.query('UPDATE usuarios SET password_hash = $2, password_temporal = false WHERE id = $1', [id, await hashPassword(u.password)]);
    } else if (email) {
      const pw = await issueTempPassword(db, id);
      await mailer.send(accessMail(email, u.nombre, pw, appUrl));
    } else throw new Error(`"${usuario}" no tiene email: hace falta una contraseña.`);
  } else {
    if (usuario) cambio = (await db.query('UPDATE usuarios SET usuario = $2 WHERE id = $1 AND usuario IS DISTINCT FROM $2 RETURNING 1', [id, usuario])).rows.length > 0 || cambio;
    if (pisarPassword && u.password) {
      await db.query('UPDATE usuarios SET password_hash = $2, password_temporal = false, password_expira = NULL, activo = true WHERE id = $1', [id, await hashPassword(u.password)]);
      cambio = true;
    }
  }
  let added = 0;
  for (const r of perfiles) added += (await db.query('INSERT INTO perfiles (usuario_id, rol) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1', [id, r])).rows.length;
  return !prev ? 'creado' : added || cambio ? 'actualizado' : 'igual';
}

/** Local, git-ignored seed (personal accounts for development): applied on every start, only adds what is missing. */
export async function seedLocal(db: Db, path: string, mailer: Mailer, appUrl: string): Promise<string[]> {
  if (!existsSync(path)) return [];
  const seed = JSON.parse(readFileSync(path, 'utf8')) as SeedFile;
  const out: string[] = [];
  for (const u of seed.usuarios) {
    const r = await upsertUser(db, u, mailer, appUrl);
    if (r !== 'igual') out.push(`${u.usuario ?? u.email} (${r})`);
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

/** Known account of a new installation: whoever installs it logs in, creates their own admin and deletes this one. */
export const ADMIN_INICIAL = { usuario: 'admin', password: 'admin1234' } as const;

/** Production bootstrap: with an empty database, creates the initial admin (ADMIN_INICIAL). */
export async function seedAdminInicial(db: Db, mailer: Mailer, appUrl: string): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM usuarios');
  if (rows[0]!.n > 0) return false;
  await upsertUser(db, { ...ADMIN_INICIAL, nombre: 'Administrador inicial', perfiles: ['admin'] }, mailer, appUrl);
  return true;
}
