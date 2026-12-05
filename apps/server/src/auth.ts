import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from './db.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type Rol = 'alumno' | 'ayudante' | 'docente' | 'admin';
export const RANK: Record<Rol, number> = { alumno: 0, ayudante: 1, docente: 2, admin: 3 };

export const TEMP_PASSWORD_DAYS = 14;
/** A session ends after this many minutes without requests (each request extends it). */
export const INACTIVIDAD_MIN = Number(process.env.INACTIVIDAD_MIN ?? 30);

/** Usernames: 3–30 lowercase letters, digits, dot, dash or underscore (never "@", so they cannot look like an email). */
export const RE_USUARIO = /^[a-z0-9._-]{3,30}$/;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [alg, s, k] = stored.split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const want = Buffer.from(k, 'base64');
  const got = await scrypt(pw, Buffer.from(s, 'base64'), want.length);
  return timingSafeEqual(want, got);
}

/** Readable temporary password: no ambiguous characters (0/O, 1/l/I). */
export function generateTempPassword(len = 10): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'La contraseña tiene que tener al menos 8 caracteres.';
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return 'La contraseña tiene que combinar letras y números.';
  return null;
}

export interface SessionUser {
  id: number;
  email: string | null;
  usuario: string | null;
  nombre: string;
  /** active profile: the last one the user selected (if they still have it), else their highest */
  rol: Rol;
  perfiles: Rol[];
  password_temporal: boolean;
}

export const ROLES: Rol[] = ['alumno', 'ayudante', 'docente', 'admin'];

export function perfilActivo(perfiles: Rol[], elegido: string | null): Rol {
  if (elegido && perfiles.includes(elegido as Rol)) return elegido as Rol;
  return [...perfiles].sort((a, b) => RANK[b] - RANK[a])[0]!;
}

/** Same check as a student filter in SQL: `${ES_ALUMNO('u')}` */
export const ES_ALUMNO = (alias: string) => `EXISTS (SELECT 1 FROM perfiles pf WHERE pf.usuario_id = ${alias}.id AND pf.rol = 'alumno')`;

export async function createSession(db: Db, userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO sesiones (token, usuario_id, expira) VALUES ($1, $2, now() + make_interval(mins => $3))`, [token, userId, INACTIVIDAD_MIN]);
  // housekeeping: sessions that expired long ago
  await db.query(`DELETE FROM sesiones WHERE expira < now() - interval '1 day'`);
  return token;
}

/**
 * A live session is extended on every request: it only ends after INACTIVIDAD_MIN minutes without activity.
 * Background requests (the notices bell polling) pass `extender = false`, so they do not keep it alive.
 */
export async function sessionUser(db: Db, token: string | undefined, extender = true): Promise<SessionUser | null> {
  if (!token) return null;
  const { rows } = extender
    ? await db.query<{ usuario_id: number }>(
        `UPDATE sesiones SET expira = now() + make_interval(mins => $2) WHERE token = $1 AND expira > now() RETURNING usuario_id`,
        [token, INACTIVIDAD_MIN],
      )
    : await db.query<{ usuario_id: number }>('SELECT usuario_id FROM sesiones WHERE token = $1 AND expira > now()', [token]);
  return rows[0] ? usuarioPorId(db, rows[0].usuario_id) : null;
}

export async function usuarioPorId(db: Pick<Db, 'query'>, id: number): Promise<SessionUser | null> {
  const { rows } = await db.query<{ id: number; email: string | null; usuario: string | null; nombre: string; perfil_actual: string | null; password_temporal: boolean; perfiles: Rol[] | null }>(
    `SELECT u.id, u.email, u.usuario, u.nombre, u.perfil_actual, u.password_temporal,
            (SELECT array_agg(p.rol ORDER BY p.rol) FROM perfiles p WHERE p.usuario_id = u.id) AS perfiles
       FROM usuarios u WHERE u.id = $1 AND u.activo`,
    [id],
  );
  const r = rows[0];
  if (!r || !r.perfiles?.length) return null;
  const perfiles = [...r.perfiles].sort((a, b) => RANK[a] - RANK[b]);
  return { id: r.id, email: r.email, usuario: r.usuario, nombre: r.nombre, password_temporal: r.password_temporal, perfiles, rol: perfilActivo(perfiles, r.perfil_actual) };
}

/** Sets a new temporary password valid for 14 days; returns it so it can be mailed. */
export async function issueTempPassword(db: Pick<Db, 'query'>, userId: number): Promise<string> {
  const pw = generateTempPassword();
  await db.query(
    `UPDATE usuarios SET password_hash = $2, password_temporal = true, password_expira = now() + interval '${TEMP_PASSWORD_DAYS} days' WHERE id = $1`,
    [userId, await hashPassword(pw)],
  );
  await db.query('DELETE FROM sesiones WHERE usuario_id = $1', [userId]);
  return pw;
}
