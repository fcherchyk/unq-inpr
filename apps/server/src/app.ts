import cookie from '@fastify/cookie';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { archivoDeEjercicio, leerTests, loadGuide, reemplazarTests, testsComoYaml } from '@pg/content';
import { writeFileSync } from 'node:fs';
import type { Guide } from '@pg/content/schema';
import { corregir, definicionesFuente, type DefinicionFuente } from '@pg/lang-core';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ES_ALUMNO,
  INACTIVIDAD_MIN,
  RANK,
  createSession,
  hashPassword,
  issueTempPassword,
  passwordProblem,
  sessionUser,
  usuarioPorId,
  verifyPassword,
  type Rol,
  type SessionUser,
} from './auth.ts';
import type { Db } from './db.ts';
import { accessMail, avisoMail, resetMail, type Mailer } from './mailer.ts';
import { tableroDocente, tableroStaff } from './tableros.ts';
import { compartidosPara, paginasResumen, registrarColaboracion, vivoActivasPara } from './colaboracion.ts';
import { LimiteIntentos, encabezadosSeguridad, ipCliente, minutos } from './seguridad.ts';
import {
  Contenido,
  calcularEstados,
  checkContext,
  filasDe,
  herramientasHabilitadas,
  herramientasIniciales,
  puedeMarcar,
  type Ejercicio,
  type Revision,
} from './progress.ts';

export interface AppOptions {
  db: Db;
  mailer: Mailer;
  contentDir: string;
  appUrl?: string;
  secureCookies?: boolean;
  logger?: boolean;
  /** on startup, take the content from disk when it changed (production: updates bring new exercises) */
  contenidoDesdeDisco?: boolean;
  /** built web app (apps/web/dist): served with fallback to index.html for client-side routes */
  webDir?: string;
  /** behind a tunnel or reverse proxy: take the visitor's IP from CF-Connecting-IP / X-Forwarded-For */
  confiarProxy?: boolean;
  /** failed attempts allowed in 15 minutes, per account and per IP (tests lower them) */
  limites?: { porCuenta?: number; porIp?: number };
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}
const fail = (status: number, message: string, code?: string): never => {
  throw new HttpError(status, message, code);
};

function body<T extends z.ZodTypeAny>(schema: T, req: FastifyRequest): z.infer<T> {
  const r = schema.safeParse(req.body ?? {});
  if (!r.success) fail(400, 'Datos inválidos: ' + r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; '));
  return r.data;
}

const COOKIE = 'sid';

export type TipoAviso = 'comentario' | 'respuesta' | 'revision' | 'compartido' | 'vivo';

/** Loads the latest stored content version, or imports it from disk the first time. */
export async function cargarContenido(db: Db, contentDir: string, por?: number): Promise<Contenido> {
  if (por === undefined) {
    const { rows } = await db.query<{ id: number; guia: Guide }>('SELECT id, guia FROM contenido_versiones ORDER BY id DESC LIMIT 1');
    if (rows[0]) return new Contenido(rows[0].guia, rows[0].id);
  }
  const { guide, errors } = loadGuide(contentDir, { verificarSoluciones: true });
  if (!guide) throw new HttpError(400, 'El contenido tiene errores:\n' + errors.map((e) => `${e.file}: ${e.message}`).join('\n'));
  const { rows } = await db.query<{ id: number }>('INSERT INTO contenido_versiones (guia, creado_por) VALUES ($1, $2) RETURNING id', [
    JSON.stringify(guide),
    por ?? null,
  ]);
  return new Contenido(guide, rows[0]!.id);
}

/** What a student may see of an exercise: hidden tests keep only their name. */
function ejercicioPublico(e: Ejercicio, staff: boolean) {
  // the reference implementation of a library exercise is its solution: never sent
  const { bibliotecaRef: _ref, ...resto } = e as Ejercicio & { bibliotecaRef?: unknown };
  return {
    ...resto,
    tests: e.tests.map((t) => (t.oculto && !staff ? { nombre: t.nombre, oculto: true } : t)),
  };
}

/**
 * Comments of a student on an exercise. A comment is "historico" when the student asked for review again
 * after it was written (asked explicitly, or resubmitted after a rework): it belongs to an earlier round.
 */
const SQL_COMENTARIOS = `SELECT c.id, c.tipo, c.linea_desde, c.linea_hasta, c.texto, c.creado, c.entrega_id, a.nombre AS autor,
       coalesce((SELECT json_agg(json_build_object('id', r.id, 'texto', r.texto, 'creado', r.creado, 'autor', ra.nombre,
                                                   'esAlumno', r.autor_id = c.alumno_id) ORDER BY r.id)
                   FROM respuestas r JOIN usuarios ra ON ra.id = r.autor_id WHERE r.comentario_id = c.id), '[]'::json) AS respuestas,
       c.creado < coalesce((SELECT max(h.creado) FROM historial_revision h
                         WHERE h.usuario_id = c.alumno_id AND h.ejercicio = c.ejercicio AND h.revision = 'to_review'), '-infinity') AS historico
  FROM comentarios c JOIN usuarios a ON a.id = c.autor_id WHERE c.alumno_id = $1 AND c.ejercicio = $2 ORDER BY c.id`;

/** JSON with sorted keys and no undefined values: jsonb reorders keys, so plain stringify cannot compare. */
function canonico(v: unknown): string {
  const ord = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(ord) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ord((x as Record<string, unknown>)[k])])) : x;
  return JSON.stringify(ord(JSON.parse(JSON.stringify(v))));
}

/**
 * Startup in production: if the content on disk changed (an update brought new exercises), it becomes the
 * current version. If it has errors, the app keeps the last good version and logs why.
 */
export async function sincronizarContenido(db: Db, contentDir: string, log: (m: string) => void = console.log): Promise<Contenido> {
  const { rows } = await db.query<{ id: number; guia: Guide }>('SELECT id, guia FROM contenido_versiones ORDER BY id DESC LIMIT 1');
  const ultima = rows[0];
  let cargado: ReturnType<typeof loadGuide>;
  try {
    cargado = loadGuide(contentDir, { verificarSoluciones: true });
  } catch (e) {
    cargado = { errors: [{ file: '?', message: (e as Error).message }] };
  }
  const { guide, errors } = cargado;
  if (!guide) {
    log('El contenido del disco tiene errores; sigo con la versión guardada:\n' + errors.map((e) => `${e.file}: ${e.message}`).join('\n'));
    if (ultima) return new Contenido(ultima.guia, ultima.id);
    throw new HttpError(400, 'El contenido tiene errores y no hay ninguna versión guardada.');
  }
  if (ultima && canonico(ultima.guia) === canonico(guide)) return new Contenido(ultima.guia, ultima.id);
  const ins = await db.query<{ id: number }>('INSERT INTO contenido_versiones (guia) VALUES ($1) RETURNING id', [JSON.stringify(guide)]);
  log(`Contenido actualizado desde el disco: versión ${ins.rows[0]!.id}.`);
  return new Contenido(guide, ins.rows[0]!.id);
}

export async function buildApp(opts: AppOptions) {
  const { db, mailer } = opts;
  const appUrl = opts.appUrl ?? 'http://localhost:5173';
  let contenido = opts.contenidoDesdeDisco ? await sincronizarContenido(db, opts.contentDir) : await cargarContenido(db, opts.contentDir);

  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 512 * 1024 });
  await app.register(cookie);
  app.decorateRequest('user', null);

  const encabezados = encabezadosSeguridad(!!opts.secureCookies);
  app.addHook('onSend', async (_req, reply) => {
    reply.headers(encabezados);
  });

  // brute force: failed logins per account and per IP, and password-reset requests per IP
  const VENTANA = 15 * 60_000;
  const fallosCuenta = new LimiteIntentos(opts.limites?.porCuenta ?? 5, VENTANA);
  const fallosIp = new LimiteIntentos(opts.limites?.porIp ?? 20, VENTANA);
  const pedidosIp = new LimiteIntentos(opts.limites?.porIp ?? 20, VENTANA);
  const ip = (req: FastifyRequest) => ipCliente(req, !!opts.confiarProxy);
  /**
   * Base of the links in mails. Behind the tunnel (confiarProxy: the app is only reachable through it) it is the
   * public address the person used, so a temporary tunnel address works too; otherwise APP_URL. Never from the
   * Host header of a direct request: anyone could forge it and get someone else's reset link.
   */
  const urlPublica = (req: FastifyRequest): string => {
    const host = req.headers.host;
    if (opts.confiarProxy && req.headers['x-forwarded-proto'] === 'https' && host && /^[a-z0-9.-]+(:\d+)?$/i.test(host)) return `https://${host}`;
    return appUrl;
  };

  // ───────────── avisos ─────────────
  const titulo = (slug: string) => contenido.ejercicio(slug)?.titulo ?? slug;
  const linkAlumno = (slug: string) => `/ejercicio/${slug}?ver=comentarios`;
  const linkStaff = (alumnoId: number, slug: string) => `/staff/alumno/${alumnoId}/ejercicio/${slug}`;
  /**
   * Leaves a notice for the user and, if they want mails, mails it. Only one mail per link while the previous
   * one is unread and recent: a review with ten line comments sends a single mail. A mail failure does not
   * undo what the person did; it is logged.
   */
  const avisar = async (req: FastifyRequest, usuarioId: number, tipo: TipoAviso, texto: string, link: string, conMail = true) => {
    const d = (await db.query<{ email: string | null; nombre: string; avisos_mail: boolean; activo: boolean }>(
      'SELECT email, nombre, avisos_mail, activo FROM usuarios WHERE id = $1',
      [usuarioId],
    )).rows[0];
    if (!d?.activo) return;
    const reciente = await db.query(
      `SELECT 1 FROM avisos WHERE usuario_id = $1 AND link = $2 AND mail AND leido IS NULL AND creado > now() - interval '1 hour' LIMIT 1`,
      [usuarioId, link],
    );
    const mandar = conMail && !!d.email && d.avisos_mail && !reciente.rows.length;
    await db.query('INSERT INTO avisos (usuario_id, tipo, texto, link, mail) VALUES ($1, $2, $3, $4, $5)', [usuarioId, tipo, texto, link, mandar]);
    if (mandar)
      await mailer.send(avisoMail(d.email!, d.nombre, texto, link, urlPublica(req))).catch((err) => app.log.error(err, 'no se pudo mandar el mail de aviso'));
  };
  /** opening a page marks its notices as read */
  const leerAvisos = (usuarioId: number, link: string) =>
    db.query(`UPDATE avisos SET leido = now() WHERE usuario_id = $1 AND leido IS NULL AND split_part(link, '?', 1) = $2`, [usuarioId, link]);
  const frenar = (ms: number) => {
    if (ms) fail(429, `Demasiados intentos. Probá de nuevo en ${minutos(ms)} minuto${minutos(ms) === 1 ? '' : 's'}.`, 'DEMASIADOS_INTENTOS');
  };

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message, code: err.code });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: (err as Error).message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Error interno del servidor.' });
  });

  app.addHook('preHandler', async (req) => {
    // "x-sin-actividad: 1" marks background requests (polling), which must not keep the session alive
    req.user = await sessionUser(db, req.cookies[COOKIE], req.headers['x-sin-actividad'] !== '1');
  });

  /** Requires a logged-in user with at least `min` role. Users with a temporary password must change it first. */
  const need = (req: FastifyRequest, min: Rol = 'alumno'): SessionUser => {
    const u = req.user;
    if (!u) return fail(401, 'Tenés que iniciar sesión.', 'NO_AUTH');
    if (u.password_temporal) return fail(403, 'Tenés que cambiar tu contraseña temporal.', 'DEBE_CAMBIAR_PASSWORD');
    if (RANK[u.rol] < RANK[min]) return fail(403, 'No tenés permiso para esto.', 'SIN_PERMISO');
    return u;
  };
  const needExactly = (req: FastifyRequest, roles: Rol[]) => {
    const u = need(req);
    if (!roles.includes(u.rol)) fail(403, 'No tenés permiso para esto.', 'SIN_PERMISO');
    return u;
  };
  const setCookie = (reply: FastifyReply, token: string) =>
    // session cookie (no maxAge): the browser forgets it when it closes; the server ends it after INACTIVIDAD_MIN idle minutes
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: !!opts.secureCookies });

  const estadosDe = async (userId: number) =>
    calcularEstados(contenido, await herramientasHabilitadas(db, contenido), await filasDe(db, userId));

  // ───────────── imágenes de las guías (públicas) ─────────────
  const mediaRoot = resolve(opts.contentDir, 'media');
  const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
  app.get<{ Params: { '*': string } }>('/media/*', async (req, reply) => {
    const file = resolve(mediaRoot, req.params['*']);
    const type = MIME[extname(file).toLowerCase()];
    if (!file.startsWith(mediaRoot + sep) || !type || !existsSync(file)) return reply.code(404).send({ error: 'No existe.' });
    return reply.type(type).header('cache-control', 'public, max-age=3600').send(readFileSync(file));
  });

  app.get('/api/salud', async () => {
    await db.query('SELECT 1');
    return { ok: true, contenido: contenido.version };
  });

  // ───────────── web compilada (producción) ─────────────
  if (opts.webDir && existsSync(join(opts.webDir, 'index.html'))) {
    const webRoot = resolve(opts.webDir);
    const indexHtml = readFileSync(join(webRoot, 'index.html'));
    const TIPOS: Record<string, string> = { ...MIME, '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.cur': 'image/x-icon' };
    app.setNotFoundHandler((req, reply) => {
      const path = decodeURIComponent(req.url.split('?')[0]!);
      if (req.method !== 'GET' || path.startsWith('/api/')) return reply.code(404).send({ error: 'No existe.' });
      const file = resolve(webRoot, '.' + path);
      if (file.startsWith(webRoot + sep) && existsSync(file) && statSync(file).isFile()) {
        // Vite puts a content hash in asset names: they can be cached for good
        const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300';
        return reply.type(TIPOS[extname(file).toLowerCase()] ?? 'application/octet-stream').header('cache-control', cache).send(readFileSync(file));
      }
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(indexHtml);
    });
  }

  // ───────────── auth ─────────────
  app.post('/api/auth/login', async (req, reply) => {
    // "usuario" is a username or an email (usernames never contain "@"); "email" is the older name of the field
    const b = body(z.object({ usuario: z.string().optional(), email: z.string().optional(), password: z.string() }), req);
    const id = (b.usuario ?? b.email ?? '').trim().toLowerCase();
    const password = b.password;
    const claveIp = ip(req);
    frenar(Math.max(fallosIp.bloqueo(claveIp), fallosCuenta.bloqueo(id)));
    const { rows } = await db.query<{ id: number; password_hash: string | null; password_temporal: boolean; vencida: boolean; activo: boolean }>(
      `SELECT id, password_hash, password_temporal, activo, (password_temporal AND password_expira < now()) AS vencida
         FROM usuarios WHERE ${id.includes('@') ? 'email' : 'usuario'} = $1`,
      [id],
    );
    const u = rows[0];
    if (!u || !u.activo || !(await verifyPassword(password, u.password_hash))) {
      fallosIp.fallo(claveIp);
      fallosCuenta.fallo(id);
      fail(401, 'Usuario o contraseña incorrectos.');
    }
    fallosCuenta.limpiar(id);
    if (u!.vencida) fail(401, 'Tu contraseña temporal venció. Pedile a la cátedra que te reenvíe el acceso.', 'PASSWORD_VENCIDA');
    const token = await createSession(db, u!.id);
    setCookie(reply, token);
    return { usuario: await sessionUser(db, token), inactividadMin: INACTIVIDAD_MIN };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const t = req.cookies[COOKIE];
    if (t) await db.query('DELETE FROM sesiones WHERE token = $1', [t]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    if (!req.user) fail(401, 'Tenés que iniciar sesión.', 'NO_AUTH');
    return { usuario: req.user, inactividadMin: INACTIVIDAD_MIN };
  });

  /** Switches the active profile; it is remembered for the next login. */
  app.post('/api/auth/perfil', async (req) => {
    const u = need(req);
    const { rol } = body(z.object({ rol: z.enum(['alumno', 'ayudante', 'docente', 'admin']) }), req);
    if (!u.perfiles.includes(rol)) fail(403, 'No tenés ese perfil.', 'SIN_PERMISO');
    await db.query('UPDATE usuarios SET perfil_actual = $2 WHERE id = $1', [u.id, rol]);
    return { usuario: await usuarioPorId(db, u.id) };
  });

  app.post('/api/auth/cambiar-password', async (req, reply) => {
    const u = req.user ?? fail(401, 'Tenés que iniciar sesión.', 'NO_AUTH');
    const { actual, nueva } = body(z.object({ actual: z.string(), nueva: z.string() }), req);
    const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM usuarios WHERE id = $1', [u.id]);
    if (!(await verifyPassword(actual, rows[0]?.password_hash ?? null))) fail(400, 'La contraseña actual no es correcta.');
    const problem = passwordProblem(nueva);
    if (problem) fail(400, problem);
    if (nueva === actual) fail(400, 'La contraseña nueva tiene que ser distinta de la actual.');
    await db.query('UPDATE usuarios SET password_hash = $2, password_temporal = false, password_expira = NULL WHERE id = $1', [u.id, await hashPassword(nueva)]);
    await db.query('DELETE FROM sesiones WHERE usuario_id = $1', [u.id]);
    setCookie(reply, await createSession(db, u.id));
    return { usuario: { ...u, password_temporal: false } };
  });

  // ───────────── olvidé mi contraseña ─────────────
  const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
  /**
   * Always answers the same, whether the email exists or not (it does not reveal who has an account).
   * Active users get a one-time link valid for 1 hour; at most one mail per minute per user.
   */
  app.post('/api/auth/olvide', async (req) => {
    const { email } = body(z.object({ email: z.string().trim().toLowerCase() }), req);
    frenar(pedidosIp.bloqueo(ip(req)));
    pedidosIp.fallo(ip(req));
    // accepts the email or the username; a user without an email cannot get the link
    const u = (await db.query<{ id: number; nombre: string; email: string }>(
      `SELECT id, nombre, email FROM usuarios WHERE (email = $1 OR usuario = $1) AND email IS NOT NULL AND activo`,
      [email],
    )).rows[0];
    if (u) {
      const reciente = await db.query(`SELECT 1 FROM restablecer_password WHERE usuario_id = $1 AND creado > now() - interval '1 minute'`, [u.id]);
      if (!reciente.rows.length) {
        const token = randomBytes(32).toString('base64url');
        await db.query(`INSERT INTO restablecer_password (token_hash, usuario_id, expira) VALUES ($1, $2, now() + interval '1 hour')`, [hashToken(token), u.id]);
        await mailer.send(resetMail(u.email, u.nombre, `${urlPublica(req)}/restablecer?token=${token}`));
      }
    }
    return { ok: true, mensaje: 'Si ese email tiene una cuenta, te mandamos un enlace para elegir una contraseña nueva. Revisá tu correo (y la carpeta de spam).' };
  });

  /** Sets a new password from a reset link; the link stops working and every other session is closed. */
  app.post('/api/auth/restablecer', async (req, reply) => {
    const { token, nueva } = body(z.object({ token: z.string().min(10), nueva: z.string() }), req);
    const problem = passwordProblem(nueva);
    if (problem) fail(400, problem);
    frenar(fallosIp.bloqueo(ip(req)));
    const r = (await db.query<{ usuario_id: number }>(
      `SELECT r.usuario_id FROM restablecer_password r JOIN usuarios u ON u.id = r.usuario_id
        WHERE r.token_hash = $1 AND r.usado IS NULL AND r.expira > now() AND u.activo`,
      [hashToken(token)],
    )).rows[0] ?? (fallosIp.fallo(ip(req)), fail(400, 'El enlace no es válido o ya venció. Pedí uno nuevo desde "Olvidé mi contraseña".', 'TOKEN_INVALIDO'));
    await db.transaction(async (tx) => {
      await tx.query('UPDATE restablecer_password SET usado = now() WHERE usuario_id = $1 AND usado IS NULL', [r.usuario_id]);
      await tx.query('UPDATE usuarios SET password_hash = $2, password_temporal = false, password_expira = NULL WHERE id = $1', [r.usuario_id, await hashPassword(nueva)]);
      await tx.query('DELETE FROM sesiones WHERE usuario_id = $1', [r.usuario_id]);
    });
    const t = await createSession(db, r.usuario_id);
    setCookie(reply, t);
    return { usuario: await sessionUser(db, t) };
  });

  // ───────────── guía y ejercicios ─────────────
  app.get('/api/guia', async (req) => {
    const u = need(req);
    const habilitadas = await herramientasHabilitadas(db, contenido);
    const alumno = u.rol === 'alumno';
    const estados = alumno ? calcularEstados(contenido, habilitadas, await filasDe(db, u.id)) : null;
    const compartidos = await compartidosPara(db, u);
    return {
      titulo: contenido.guia.titulo,
      herramientas: contenido.guia.herramientas.map((t) => ({ slug: t.slug, nombre: t.nombre, descripcion: t.descripcion, habilitada: habilitadas.has(t.slug) })),
      unidades: contenido.guia.unidades.map((un) => ({
        slug: un.slug,
        numero: un.numero,
        titulo: un.titulo,
        resumen: un.resumen,
        guia: un.guia,
        herramientas: un.herramientas,
        // staff can open everything; abiertaAlumnos says whether the unit is open for students
        abierta: !alumno || un.herramientas.every((h) => habilitadas.has(h)),
        abiertaAlumnos: un.herramientas.every((h) => habilitadas.has(h)),
        videos: un.videos,
        actividades_papel: un.actividades_papel,
        ejercicios: un.ejercicios.map((e) => ({
          slug: e.slug,
          titulo: e.titulo,
          seccion: e.seccion,
          borrador: e.borrador,
          ...(estados ? estados.get(e.slug)! : { estado: 'disponible', revision: null, entregas: 0 }),
          compartidos: compartidos.get(e.slug) ?? [],
        })),
      })),
    };
  });

  const abrirEjercicio = async (u: SessionUser, slug: string) => {
    const e = contenido.ejercicio(slug) ?? fail(404, 'No existe ese ejercicio.');
    const habilitadas = await herramientasHabilitadas(db, contenido);
    // staff profiles have no locks: every exercise, with every tool
    if (u.rol !== 'alumno') return { e, habilitadas: new Set(contenido.guia.herramientas.map((t) => t.slug)), estado: null };
    const estado = calcularEstados(contenido, habilitadas, await filasDe(db, u.id)).get(slug)!;
    if (estado.estado === 'bloqueado') fail(403, 'Este ejercicio todavía está bloqueado: resolvé primero los anteriores.', 'BLOQUEADO');
    return { e, habilitadas, estado };
  };

  /**
   * The student's library for an exercise: what the library exercises they already solved define (passing tests,
   * or marked OK by staff). The implementation is the reference solution's, or else their own last submission.
   * Staff (trying exercises themselves) get every library exercise that has a reference implementation.
   */
  const bibliotecaDe = async (u: SessionUser, actual: Ejercicio): Promise<{ hay: boolean; codigo: string; primitivas: (Omit<DefinicionFuente, 'codigo'> & { ejercicio: { slug: string; titulo: string } })[] }> => {
    const vacia = { hay: false, codigo: '', primitivas: [] };
    if (actual.modo === 'bloques') return vacia;
    type ConRef = Ejercicio & { bibliotecaRef?: { nombres: string[] | null; codigo?: string } };
    const libs = (contenido.orden as ConRef[]).filter((x) => x.bibliotecaRef && x.slug !== actual.slug && x.modo !== 'bloques');
    if (!libs.length) return vacia;
    let codigoDe: (x: ConRef) => string | undefined;
    if (u.rol !== 'alumno') codigoDe = (x) => x.bibliotecaRef!.codigo;
    else {
      const slugs = libs.map((x) => x.slug);
      const [hechos, propios] = await Promise.all([
        db.query<{ ejercicio: string }>(
          `SELECT ejercicio FROM progreso WHERE usuario_id = $1 AND ejercicio = ANY($2::text[]) AND (estado = 'tests_ok' OR revision = 'reviewed_ok')`,
          [u.id, slugs],
        ),
        // their own code, for library exercises without a reference solution: last passing submission, else last one, else the draft
        db.query<{ ejercicio: string; codigo: string }>(
          `SELECT DISTINCT ON (ejercicio) ejercicio, codigo FROM (
             SELECT ejercicio, codigo, CASE WHEN aprobada THEN 0 ELSE 1 END AS pref, creado FROM entregas WHERE usuario_id = $1 AND ejercicio = ANY($2::text[])
             UNION ALL SELECT ejercicio, codigo, 2, actualizado FROM borradores WHERE usuario_id = $1 AND ejercicio = ANY($2::text[])) t
           ORDER BY ejercicio, pref, creado DESC`,
          [u.id, slugs],
        ),
      ]);
      const hecho = new Set(hechos.rows.map((r) => r.ejercicio));
      const suyo = new Map(propios.rows.map((r) => [r.ejercicio, r.codigo]));
      codigoDe = (x) => (hecho.has(x.slug) ? x.bibliotecaRef!.codigo ?? suyo.get(x.slug) : undefined);
    }
    const codigos: string[] = [];
    const prims = new Map<string, Omit<DefinicionFuente, 'codigo'> & { ejercicio: { slug: string; titulo: string } }>();
    for (const x of libs) {
      const src = codigoDe(x);
      if (!src) continue;
      const defs = definicionesFuente(src);
      if (!defs.length) continue;
      codigos.push(defs.map((d) => d.codigo).join('\n\n'));
      const nombres = x.bibliotecaRef!.nombres;
      for (const { codigo: _c, ...d } of defs) if (!nombres || nombres.includes(d.nombre)) prims.set(d.nombre, { ...d, ejercicio: { slug: x.slug, titulo: x.titulo } });
    }
    return { hay: true, codigo: codigos.join('\n\n'), primitivas: [...prims.values()] };
  };

  app.get<{ Params: { slug: string } }>('/api/ejercicios/:slug', async (req) => {
    const u = need(req);
    const { e, habilitadas, estado } = await abrirEjercicio(u, req.params.slug);
    const i = contenido.orden.indexOf(e);
    const [biblioteca, borrador, pistas, ultima, comentarios] = await Promise.all([
      bibliotecaDe(u, e),
      db.query<{ codigo: string; actualizado: string }>('SELECT codigo, actualizado FROM borradores WHERE usuario_id = $1 AND ejercicio = $2', [u.id, e.slug]),
      db.query<{ n: number }>('SELECT count(*)::int AS n FROM pistas_vistas WHERE usuario_id = $1 AND ejercicio = $2', [u.id, e.slug]),
      db.query('SELECT id, aprobada, resultado, creado FROM entregas WHERE usuario_id = $1 AND ejercicio = $2 ORDER BY id DESC LIMIT 1', [u.id, e.slug]),
      db.query(
        `${SQL_COMENTARIOS}`,
        [u.id, e.slug],
      ),
    ]);
    const ctx = checkContext(contenido, habilitadas);
    await leerAvisos(u.id, `/ejercicio/${e.slug}`);
    return {
      ejercicio: ejercicioPublico(e, u.rol !== 'alumno'),
      unidad: contenido.unidad(e.unidad)?.titulo,
      estado,
      codigo: borrador.rows[0]?.codigo ?? e.plantilla ?? '',
      guardado: borrador.rows[0]?.actualizado ?? null,
      ultimaEntrega: ultima.rows[0] ?? null,
      comentarios: comentarios.rows,
      pistasVistas: pistas.rows[0]!.n,
      biblioteca,
      contexto: { enabled: [...ctx.enabled], tools: ctx.tools },
      anterior: contenido.orden[i - 1]?.slug ?? null,
      siguiente: contenido.orden[i + 1]?.slug ?? null,
    };
  });

  app.put<{ Params: { slug: string } }>('/api/ejercicios/:slug/borrador', async (req) => {
    const u = needExactly(req, ['alumno']);
    const { codigo } = body(z.object({ codigo: z.string().max(100_000) }), req);
    const { e, estado } = await abrirEjercicio(u, req.params.slug);
    const { rows } = await db.query<{ actualizado: string }>(
      `INSERT INTO borradores (usuario_id, ejercicio, codigo) VALUES ($1, $2, $3)
       ON CONFLICT (usuario_id, ejercicio) DO UPDATE SET codigo = EXCLUDED.codigo, actualizado = now() RETURNING actualizado`,
      [u.id, e.slug, codigo],
    );
    if (estado!.estado === 'disponible')
      await db.query(`INSERT INTO progreso (usuario_id, ejercicio, estado) VALUES ($1, $2, 'en_progreso') ON CONFLICT DO NOTHING`, [u.id, e.slug]);
    return { guardado: rows[0]!.actualizado, estado: estado!.estado === 'disponible' ? 'en_progreso' : estado!.estado };
  });

  app.post<{ Params: { slug: string } }>('/api/ejercicios/:slug/entregas', async (req) => {
    const u = needExactly(req, ['alumno']);
    const { codigo } = body(z.object({ codigo: z.string().max(100_000) }), req);
    const { e, habilitadas, estado } = await abrirEjercicio(u, req.params.slug);
    const { codigo: codigoBiblioteca } = await bibliotecaDe(u, e);
    const resultado = corregir(codigo, { ...e, codigoBiblioteca }, checkContext(contenido, habilitadas));
    const aprobada = resultado.passed && !e.borrador;
    const previo = estado!;
    const nuevoEstado = previo.estado === 'tests_ok' || aprobada ? 'tests_ok' : 'tests_fallidos';
    // after a "rework", a new passing submission goes back to the staff inbox
    const nuevaRevision: Revision | null = previo.revision === 'rework' && aprobada ? 'to_review' : previo.revision;
    const entregaId = await db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: number }>(
        'INSERT INTO entregas (usuario_id, ejercicio, codigo, aprobada, resultado) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [u.id, e.slug, codigo, aprobada, JSON.stringify(resultado)],
      );
      await tx.query(
        `INSERT INTO progreso (usuario_id, ejercicio, estado, revision, entregas) VALUES ($1, $2, $3, $4, 1)
         ON CONFLICT (usuario_id, ejercicio) DO UPDATE SET estado = $3, revision = $4, entregas = progreso.entregas + 1, actualizado = now()`,
        [u.id, e.slug, nuevoEstado, nuevaRevision],
      );
      await tx.query(
        `INSERT INTO borradores (usuario_id, ejercicio, codigo) VALUES ($1, $2, $3)
         ON CONFLICT (usuario_id, ejercicio) DO UPDATE SET codigo = EXCLUDED.codigo, actualizado = now()`,
        [u.id, e.slug, codigo],
      );
      if (nuevaRevision !== previo.revision)
        await tx.query('INSERT INTO historial_revision (usuario_id, ejercicio, revision, por) VALUES ($1, $2, $3, $1)', [u.id, e.slug, nuevaRevision]);
      return rows[0]!.id;
    });
    const estados = await estadosDe(u.id);
    const i = contenido.orden.indexOf(e);
    const sig = contenido.orden[i + 1];
    return {
      entrega: entregaId,
      aprobada,
      resultado,
      estado: estados.get(e.slug),
      siguiente: sig ? { slug: sig.slug, titulo: sig.titulo, estado: estados.get(sig.slug)!.estado } : null,
    };
  });

  /** the student opened hints 1..vistas of the exercise (only students' views are recorded) */
  app.post<{ Params: { slug: string } }>('/api/ejercicios/:slug/pistas', async (req) => {
    const u = need(req);
    const { e } = await abrirEjercicio(u, req.params.slug);
    const { vistas } = body(z.object({ vistas: z.number().int().min(0).max(100) }), req);
    const n = Math.min(vistas, e.hints?.length ?? 0);
    if (u.rol === 'alumno' && n > 0)
      await db.query('INSERT INTO pistas_vistas (usuario_id, ejercicio, pista) SELECT $1, $2, g FROM generate_series(1, $3::int) g ON CONFLICT DO NOTHING', [u.id, e.slug, n]);
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM pistas_vistas WHERE usuario_id = $1 AND ejercicio = $2', [u.id, e.slug]);
    return { pistasVistas: rows[0]!.n };
  });

  app.post<{ Params: { slug: string } }>('/api/ejercicios/:slug/pedir-revision', async (req) => {
    const u = needExactly(req, ['alumno']);
    const { e, estado } = await abrirEjercicio(u, req.params.slug);
    if (estado!.estado !== 'tests_ok' && estado!.estado !== 'tests_fallidos') fail(409, 'Primero entregá el ejercicio: la revisión es sobre una entrega.');
    if (estado!.revision === 'to_review') return { revision: 'to_review', yaPedida: true };
    await db.transaction(async (tx) => {
      await tx.query(`UPDATE progreso SET revision = 'to_review', actualizado = now() WHERE usuario_id = $1 AND ejercicio = $2`, [u.id, e.slug]);
      await tx.query('INSERT INTO pedidos_revision (usuario_id, ejercicio, unidad) VALUES ($1, $2, $3)', [u.id, e.slug, e.unidad]);
      await tx.query(`INSERT INTO historial_revision (usuario_id, ejercicio, revision, por) VALUES ($1, $2, 'to_review', $1)`, [u.id, e.slug]);
    });
    return { revision: 'to_review', yaPedida: false };
  });

  // ───────────── cursos: solo agrupan alumnos ─────────────
  /** `?curso=<id>` → only students of that course; `?curso=sin` → students without a course. */
  const filtroCurso = (q: string | undefined, alias: string, n: number): { sql: string; params: unknown[] } => {
    if (!q) return { sql: 'true', params: [] };
    if (q === 'sin') return { sql: `NOT EXISTS (SELECT 1 FROM alumnos_cursos ac WHERE ac.usuario_id = ${alias}.id)`, params: [] };
    const id = Number(q);
    if (!Number.isInteger(id)) fail(400, 'Curso inválido.');
    return { sql: `EXISTS (SELECT 1 FROM alumnos_cursos ac WHERE ac.usuario_id = ${alias}.id AND ac.curso_id = $${n})`, params: [id] };
  };
  const cursoPorNombre = async (nombre: string): Promise<number> => {
    await db.query('INSERT INTO cursos (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING', [nombre]);
    return (await db.query<{ id: number }>('SELECT id FROM cursos WHERE nombre = $1', [nombre])).rows[0]!.id;
  };

  app.get('/api/cursos', async (req) => {
    need(req, 'ayudante');
    const { rows } = await db.query(
      `SELECT c.id, c.nombre, count(u.id)::int AS alumnos FROM cursos c
         LEFT JOIN alumnos_cursos ac ON ac.curso_id = c.id LEFT JOIN usuarios u ON u.id = ac.usuario_id AND u.activo
        GROUP BY c.id ORDER BY c.nombre`,
    );
    return { cursos: rows };
  });

  app.post('/api/admin/cursos', async (req) => {
    need(req, 'admin');
    const { nombre } = body(z.object({ nombre: z.string().trim().min(1).max(80) }), req);
    if ((await db.query('SELECT 1 FROM cursos WHERE nombre = $1', [nombre])).rows.length) fail(409, `Ya existe el curso "${nombre}".`);
    return { id: await cursoPorNombre(nombre) };
  });

  app.put<{ Params: { id: string } }>('/api/admin/cursos/:id', async (req) => {
    need(req, 'admin');
    const { nombre } = body(z.object({ nombre: z.string().trim().min(1).max(80) }), req);
    const id = Number(req.params.id);
    if ((await db.query('SELECT 1 FROM cursos WHERE nombre = $1 AND id <> $2', [nombre, id])).rows.length) fail(409, `Ya existe el curso "${nombre}".`);
    const { rows } = await db.query('UPDATE cursos SET nombre = $2 WHERE id = $1 RETURNING id', [id, nombre]);
    if (!rows.length) fail(404, 'No existe ese curso.');
    return { ok: true };
  });

  /** Deleting a course only ungroups its students: nothing of theirs is lost. */
  app.delete<{ Params: { id: string } }>('/api/admin/cursos/:id', async (req) => {
    need(req, 'admin');
    await db.query('DELETE FROM cursos WHERE id = $1', [Number(req.params.id)]);
    return { ok: true };
  });

  /** Replaces the courses of a student. */
  app.put<{ Params: { id: string } }>('/api/admin/usuarios/:id/cursos', async (req) => {
    need(req, 'admin');
    const { cursos } = body(z.object({ cursos: z.array(z.number().int()).max(50) }), req);
    const id = Number(req.params.id);
    if (!(await db.query('SELECT 1 FROM usuarios WHERE id = $1', [id])).rows.length) fail(404, 'No existe ese usuario.');
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM alumnos_cursos WHERE usuario_id = $1', [id]);
      for (const c of new Set(cursos)) await tx.query('INSERT INTO alumnos_cursos (usuario_id, curso_id) SELECT $1, id FROM cursos WHERE id = $2', [id, c]);
    });
    return { ok: true };
  });

  // ───────────── staff: bandeja, revisión, comentarios ─────────────
  const FILTROS = {
    a_revisar: `p.revision = 'to_review'`,
    auto_aprobados: `p.estado = 'tests_ok' AND p.revision IS NULL`,
    comentados: `p.revision = 'commented'`,
    rework: `p.revision = 'rework'`,
    revisados: `p.revision = 'reviewed_ok'`,
  } as const;

  app.get<{ Querystring: { filtro?: string; curso?: string } }>('/api/staff/bandeja', async (req) => {
    need(req, 'ayudante');
    const filtro = (req.query.filtro ?? 'a_revisar') as keyof typeof FILTROS;
    if (!FILTROS[filtro]) fail(400, 'Filtro desconocido.');
    const fc = filtroCurso(req.query.curso, 'u', 1);
    const { rows } = await db.query<{ alumno_id: number; nombre: string; email: string; ejercicio: string; estado: string; revision: string | null; entregas: number; actualizado: string }>(
      `SELECT p.usuario_id AS alumno_id, u.nombre, u.email, p.ejercicio, p.estado, p.revision, p.entregas, p.actualizado
         FROM progreso p JOIN usuarios u ON u.id = p.usuario_id
        WHERE u.activo AND ${ES_ALUMNO('u')} AND ${FILTROS[filtro]} AND ${fc.sql}
        ORDER BY p.actualizado ASC LIMIT 500`,
      fc.params,
    );
    const conteos = await db.query<{ filtro: string; n: number }>(
      `SELECT k AS filtro, count(*)::int AS n FROM (
         SELECT CASE WHEN p.revision = 'to_review' THEN 'a_revisar'
                     WHEN p.estado = 'tests_ok' AND p.revision IS NULL THEN 'auto_aprobados'
                     WHEN p.revision = 'commented' THEN 'comentados'
                     WHEN p.revision = 'rework' THEN 'rework'
                     WHEN p.revision = 'reviewed_ok' THEN 'revisados' END AS k
           FROM progreso p JOIN usuarios u ON u.id = p.usuario_id WHERE u.activo AND ${ES_ALUMNO('u')} AND ${fc.sql}) t
        WHERE k IS NOT NULL GROUP BY k`,
      fc.params,
    );
    return {
      filtro,
      conteos: Object.fromEntries(conteos.rows.map((r) => [r.filtro, r.n])),
      items: rows.map((r) => {
        const e = contenido.ejercicio(r.ejercicio);
        return { ...r, titulo: e?.titulo ?? r.ejercicio, unidad: e ? contenido.unidad(e.unidad)?.titulo : null, orden: e?.orden ?? 0 };
      }),
    };
  });

  app.get<{ Params: { alumno: string; slug: string } }>('/api/staff/alumnos/:alumno/ejercicios/:slug', async (req) => {
    const yo = need(req, 'ayudante');
    const alumnoId = Number(req.params.alumno);
    await leerAvisos(yo.id, linkStaff(alumnoId, req.params.slug));
    const e = contenido.ejercicio(req.params.slug) ?? fail(404, 'No existe ese ejercicio.');
    const al = (await db.query<{ id: number; nombre: string; email: string }>(`SELECT u.id, u.nombre, u.email FROM usuarios u WHERE u.id = $1 AND ${ES_ALUMNO('u')}`, [alumnoId])).rows[0] ?? fail(404, 'No existe ese alumno.');
    const [prog, entregas, comentarios, historial, borrador, pistas] = await Promise.all([
      db.query('SELECT estado, revision, entregas, actualizado FROM progreso WHERE usuario_id = $1 AND ejercicio = $2', [alumnoId, e.slug]),
      db.query('SELECT id, codigo, aprobada, resultado, creado FROM entregas WHERE usuario_id = $1 AND ejercicio = $2 ORDER BY id DESC LIMIT 50', [alumnoId, e.slug]),
      db.query(
        `${SQL_COMENTARIOS}`,
        [alumnoId, e.slug],
      ),
      db.query(
        `SELECT h.revision, h.creado, a.nombre AS por FROM historial_revision h JOIN usuarios a ON a.id = h.por
          WHERE h.usuario_id = $1 AND h.ejercicio = $2 ORDER BY h.id`,
        [alumnoId, e.slug],
      ),
      db.query('SELECT codigo, actualizado FROM borradores WHERE usuario_id = $1 AND ejercicio = $2', [alumnoId, e.slug]),
      db.query('SELECT pista, vista FROM pistas_vistas WHERE usuario_id = $1 AND ejercicio = $2 ORDER BY pista', [alumnoId, e.slug]),
    ]);
    return {
      alumno: al,
      ejercicio: ejercicioPublico(e, true),
      unidad: contenido.unidad(e.unidad)?.titulo,
      progreso: prog.rows[0] ?? null,
      entregas: entregas.rows,
      comentarios: comentarios.rows,
      historial: historial.rows,
      borrador: borrador.rows[0] ?? null,
      pistas: pistas.rows,
    };
  });

  app.post('/api/staff/revision', async (req) => {
    const u = need(req, 'ayudante');
    const { alumnoId, ejercicio, revision } = body(
      z.object({ alumnoId: z.number().int(), ejercicio: z.string(), revision: z.enum(['reviewed_ok', 'commented', 'rework']).nullable() }),
      req,
    );
    if (!puedeMarcar(u.rol, revision, false))
      fail(403, revision === 'rework' ? 'Solo un docente puede pedir que se rehaga un ejercicio.' : 'No tenés permiso para esto.', 'SIN_PERMISO');
    const { rows } = await db.query<{ estado: string }>('SELECT estado FROM progreso WHERE usuario_id = $1 AND ejercicio = $2', [alumnoId, ejercicio]);
    const p = rows[0];
    if (!p || p.estado === 'en_progreso') fail(409, 'Solo se pueden marcar ejercicios que ya tienen una entrega con tests.');
    await db.transaction(async (tx) => {
      await tx.query('UPDATE progreso SET revision = $3, actualizado = now() WHERE usuario_id = $1 AND ejercicio = $2', [alumnoId, ejercicio, revision]);
      await tx.query('INSERT INTO historial_revision (usuario_id, ejercicio, revision, por) VALUES ($1, $2, $3, $4)', [alumnoId, ejercicio, revision, u.id]);
    });
    const que = { reviewed_ok: `revisó tu ejercicio «${titulo(ejercicio)}» y está bien`, commented: `dejó comentarios en tu ejercicio «${titulo(ejercicio)}»`, rework: `te pidió que rehagas el ejercicio «${titulo(ejercicio)}»` };
    if (revision && alumnoId !== u.id) await avisar(req, alumnoId, 'revision', `${u.nombre} ${que[revision]}`, linkAlumno(ejercicio));
    return { revision };
  });

  app.post('/api/staff/comentarios', async (req) => {
    const u = need(req, 'ayudante');
    const c = body(
      z
        .object({
          alumnoId: z.number().int(),
          ejercicio: z.string(),
          tipo: z.enum(['linea', 'bloque', 'ejercicio']),
          lineaDesde: z.number().int().min(1).optional(),
          lineaHasta: z.number().int().min(1).optional(),
          texto: z.string().trim().min(1).max(5000),
          entregaId: z.number().int().optional(),
        })
        .refine((c) => c.tipo === 'ejercicio' || c.lineaDesde !== undefined, 'Un comentario de línea o bloque necesita la línea.'),
      req,
    );
    if (!contenido.ejercicio(c.ejercicio)) fail(404, 'No existe ese ejercicio.');
    const entrega =
      c.entregaId ??
      (await db.query<{ id: number }>('SELECT id FROM entregas WHERE usuario_id = $1 AND ejercicio = $2 ORDER BY id DESC LIMIT 1', [c.alumnoId, c.ejercicio])).rows[0]?.id ??
      null;
    const desde = c.tipo === 'ejercicio' ? null : c.lineaDesde!;
    const hasta = c.tipo === 'ejercicio' ? null : c.tipo === 'linea' ? desde : Math.max(c.lineaHasta ?? desde!, desde!);
    const { rows } = await db.query(
      `INSERT INTO comentarios (alumno_id, ejercicio, autor_id, entrega_id, tipo, linea_desde, linea_hasta, texto)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, tipo, linea_desde, linea_hasta, texto, creado, entrega_id`,
      [c.alumnoId, c.ejercicio, u.id, entrega, c.tipo, desde, hasta, c.texto],
    );
    // commenting marks the exercise as "commented" unless a stronger flag is already set
    const upd = await db.query(
      `UPDATE progreso SET revision = 'commented', actualizado = now()
        WHERE usuario_id = $1 AND ejercicio = $2 AND estado <> 'en_progreso' AND (revision IS NULL OR revision = 'to_review') RETURNING 1`,
      [c.alumnoId, c.ejercicio],
    );
    if (upd.rows.length)
      await db.query(`INSERT INTO historial_revision (usuario_id, ejercicio, revision, por) VALUES ($1, $2, 'commented', $3)`, [c.alumnoId, c.ejercicio, u.id]);
    if (c.alumnoId !== u.id) await avisar(req, c.alumnoId, 'comentario', `${u.nombre} comentó tu ejercicio «${titulo(c.ejercicio)}»`, linkAlumno(c.ejercicio));
    return { comentario: { ...rows[0], autor: u.nombre, respuestas: [] } };
  });

  /**
   * Reply to a review comment: the student whose work it is, or staff. The other side of the thread is notified:
   * the student when staff replies; the comment's author (and staff who replied before) when the student does.
   */
  app.post<{ Params: { id: string } }>('/api/comentarios/:id/respuestas', async (req) => {
    const u = need(req);
    const { texto } = body(z.object({ texto: z.string().trim().min(1).max(5000) }), req);
    const c = (await db.query<{ id: number; alumno_id: number; autor_id: number; ejercicio: string }>(
      'SELECT id, alumno_id, autor_id, ejercicio FROM comentarios WHERE id = $1',
      [Number(req.params.id)],
    )).rows[0] ?? fail(404, 'No existe ese comentario.');
    const esAlumno = c.alumno_id === u.id;
    if (!esAlumno && RANK[u.rol] < RANK.ayudante) fail(403, 'No tenés permiso para esto.', 'SIN_PERMISO');
    const { rows } = await db.query<{ id: number; texto: string; creado: string }>(
      'INSERT INTO respuestas (comentario_id, autor_id, texto) VALUES ($1, $2, $3) RETURNING id, texto, creado',
      [c.id, u.id, texto],
    );
    const t = titulo(c.ejercicio);
    if (esAlumno) {
      const staff = (await db.query<{ id: number }>(
        `SELECT $2::int AS id UNION SELECT autor_id FROM respuestas WHERE comentario_id = $1 AND autor_id <> $3`,
        [c.id, c.autor_id, c.alumno_id],
      )).rows.map((r) => r.id).filter((id) => id !== u.id);
      for (const id of staff) await avisar(req, id, 'respuesta', `${u.nombre} respondió tu comentario en «${t}»`, linkStaff(c.alumno_id, c.ejercicio));
    } else {
      await avisar(req, c.alumno_id, 'respuesta', `${u.nombre} respondió en tu ejercicio «${t}»`, linkAlumno(c.ejercicio));
      if (c.autor_id !== u.id && c.autor_id !== c.alumno_id)
        await avisar(req, c.autor_id, 'respuesta', `${u.nombre} respondió tu comentario en «${t}»`, linkStaff(c.alumno_id, c.ejercicio));
    }
    return { respuesta: { ...rows[0], autor: u.nombre, esAlumno } };
  });

  app.get('/api/avisos', async (req) => {
    const u = need(req);
    const [lista, conf] = await Promise.all([
      db.query('SELECT id, tipo, texto, link, creado, leido IS NOT NULL AS leido FROM avisos WHERE usuario_id = $1 ORDER BY id DESC LIMIT 100', [u.id]),
      db.query<{ avisos_mail: boolean; email: string | null }>('SELECT avisos_mail, email FROM usuarios WHERE id = $1', [u.id]),
    ]);
    return { avisos: lista.rows, mail: conf.rows[0]!.avisos_mail, tieneEmail: !!conf.rows[0]!.email };
  });

  /** polled by the bell, with "x-sin-actividad: 1" so it does not keep the session alive */
  app.get('/api/avisos/sin-leer', async (req) => {
    const u = need(req);
    const [{ rows }, paginas, vivo] = await Promise.all([
      db.query<{ n: number }>('SELECT count(*)::int AS n FROM avisos WHERE usuario_id = $1 AND leido IS NULL', [u.id]),
      paginasResumen(db),
      vivoActivasPara(db, u, (slug) => contenido.ejercicio(slug)),
    ]);
    // also what the header shows: the news banner and the live classes the user can join
    const nov = paginas.find((p) => p.slug === 'novedades');
    return { sinLeer: rows[0]!.n, novedades: nov && !nov.vacia ? { titulo: nov.titulo, actualizado: nov.actualizado } : null, vivo };
  });

  /** marks the given notices (or all of them) as read */
  app.post('/api/avisos/leidos', async (req) => {
    const u = need(req);
    const { ids } = body(z.object({ ids: z.array(z.number().int()).max(500).optional() }), req);
    if (ids) await db.query('UPDATE avisos SET leido = now() WHERE usuario_id = $1 AND leido IS NULL AND id = ANY($2::int[])', [u.id, ids]);
    else await db.query('UPDATE avisos SET leido = now() WHERE usuario_id = $1 AND leido IS NULL', [u.id]);
    return { ok: true };
  });

  app.put('/api/avisos/mail', async (req) => {
    const u = need(req);
    const { activo } = body(z.object({ activo: z.boolean() }), req);
    await db.query('UPDATE usuarios SET avisos_mail = $2 WHERE id = $1', [u.id, activo]);
    return { mail: activo };
  });

  // ───────────── docente: tests de un ejercicio ─────────────
  const archivoTests = (slug: string) => {
    return archivoDeEjercicio(opts.contentDir, slug) ?? fail(404, 'No encontré el archivo de ese ejercicio.', 'NO_EXISTE');
  };
  app.get<{ Params: { slug: string } }>('/api/docente/ejercicios/:slug/tests', async (req) => {
    need(req, 'docente');
    return { yaml: testsComoYaml(archivoTests(req.params.slug)) };
  });
  /**
   * Replaces the tests of an exercise (YAML list). The file on disk changes and the content is reloaded
   * all-or-nothing, checking the reference solution: if anything fails, the file goes back as it was.
   */
  app.put<{ Params: { slug: string } }>('/api/docente/ejercicios/:slug/tests', async (req) => {
    const u = need(req, 'docente');
    const { yaml } = body(z.object({ yaml: z.string().max(400_000) }), req);
    const file = archivoTests(req.params.slug);
    let tests;
    try {
      tests = leerTests(yaml);
    } catch (e) {
      fail(400, (e as Error).message, 'TESTS_INVALIDOS');
    }
    const antes = reemplazarTests(file, tests!);
    try {
      contenido = await cargarContenido(db, opts.contentDir, u.id);
    } catch (e) {
      writeFileSync(file, antes);
      throw e;
    }
    return { version: contenido.version, tests: tests!.length };
  });

  // ───────────── docente: progreso del curso ─────────────
  app.get<{ Querystring: { curso?: string } }>('/api/docente/progreso', async (req) => {
    need(req, 'ayudante');
    const habilitadas = await herramientasHabilitadas(db, contenido);
    const fc = filtroCurso(req.query.curso, 'u', 1);
    const alumnos = (await db.query<{ id: number; nombre: string; email: string; cursos: string[] }>(
      `SELECT u.id, u.nombre, u.email,
              coalesce((SELECT array_agg(c.nombre ORDER BY c.nombre) FROM alumnos_cursos ac JOIN cursos c ON c.id = ac.curso_id WHERE ac.usuario_id = u.id), '{}') AS cursos
         FROM usuarios u WHERE ${ES_ALUMNO('u')} AND u.activo AND ${fc.sql} ORDER BY u.nombre`,
      fc.params,
    )).rows;
    const filas = (await db.query<{ usuario_id: number; ejercicio: string; estado: 'en_progreso'; revision: Revision | null; entregas: number }>(
      'SELECT usuario_id, ejercicio, estado, revision, entregas FROM progreso',
    )).rows;
    const pedidos = (await db.query<{ usuario_id: number; unidad: string; n: number }>('SELECT usuario_id, unidad, count(*)::int AS n FROM pedidos_revision GROUP BY usuario_id, unidad')).rows;
    const pistas = new Map((await db.query<{ usuario_id: number; ejercicio: string; n: number }>(
      'SELECT usuario_id, ejercicio, count(*)::int AS n FROM pistas_vistas GROUP BY usuario_id, ejercicio',
    )).rows.map((p) => [`${p.usuario_id}:${p.ejercicio}`, p.n]));
    return {
      unidades: contenido.guia.unidades.map((u) => ({ slug: u.slug, numero: u.numero, titulo: u.titulo, ejercicios: u.ejercicios.map((e) => ({ slug: e.slug, titulo: e.titulo })) })),
      alumnos: alumnos.map((a) => {
        const est = calcularEstados(contenido, habilitadas, filas.filter((f) => f.usuario_id === a.id));
        return {
          ...a,
          estados: Object.fromEntries([...est].map(([k, v]) => [k, { ...v, pistas: pistas.get(`${a.id}:${k}`) ?? 0 }])),
          pedidosPorUnidad: Object.fromEntries(pedidos.filter((p) => p.usuario_id === a.id).map((p) => [p.unidad, p.n])),
        };
      }),
    };
  });

  /** course dashboard: a summary per course, and the detail of the selected one ('' = all, 'sin' = without a course) */
  app.get<{ Querystring: { curso?: string } }>('/api/docente/tablero', async (req) => {
    need(req, 'ayudante');
    const curso = req.query.curso ?? '';
    if (curso !== '' && curso !== 'sin' && !Number.isInteger(Number(curso))) fail(400, 'Curso inválido.');
    return tableroDocente(db, contenido, await herramientasHabilitadas(db, contenido), curso);
  });

  // ───────────── admin ─────────────
  /** what each staff member did on students' work: marks, comments, replies, time to answer a review request */
  app.get<{ Querystring: { dias?: string } }>('/api/admin/staff', async (req) => {
    need(req, 'admin');
    const dias = Number(req.query.dias ?? 30);
    if (!Number.isInteger(dias) || dias < 0 || dias > 3650) fail(400, 'Período inválido.');
    return tableroStaff(db, dias);
  });

  app.get('/api/admin/usuarios', async (req) => {
    need(req, 'admin');
    const { rows } = await db.query(
      `SELECT u.id, u.email, u.usuario, u.nombre, u.perfil_actual, u.activo, u.password_temporal, u.password_expira, u.creado,
              u.password_hash IS NULL AS sin_password,
              coalesce((SELECT array_agg(p.rol) FROM perfiles p WHERE p.usuario_id = u.id), '{}') AS perfiles,
              coalesce((SELECT array_agg(ac.curso_id) FROM alumnos_cursos ac WHERE ac.usuario_id = u.id), '{}') AS cursos
         FROM usuarios u ORDER BY u.nombre`,
    );
    return { usuarios: rows };
  });

  /**
   * Creates the user (and mails a temporary password), or — if the email already exists —
   * adds the profile to that user. Returns what happened.
   */
  type Alta = { id: number; resultado: 'creado' | 'perfil_agregado' | 'ya_existia'; password?: string };
  const crearUsuario = async (base: string, email: string, nombre: string, rol: Rol, curso?: string): Promise<Alta> => {
    const r = await crearUsuarioSinCurso(base, email, nombre, rol);
    if (curso && rol === 'alumno') await db.query('INSERT INTO alumnos_cursos (usuario_id, curso_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r.id, await cursoPorNombre(curso)]);
    return r;
  };
  const crearUsuarioSinCurso = async (base: string, email: string, nombre: string, rol: Rol): Promise<Alta> => {
    const prev = (await db.query<{ id: number }>('SELECT id FROM usuarios WHERE email = $1', [email])).rows[0];
    if (prev) {
      const { rows } = await db.query('INSERT INTO perfiles (usuario_id, rol) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1', [prev.id, rol]);
      return { id: prev.id, resultado: rows.length ? 'perfil_agregado' : 'ya_existia' };
    }
    const { rows } = await db.query<{ id: number }>('INSERT INTO usuarios (email, nombre, perfil_actual) VALUES ($1, $2, $3) RETURNING id', [email, nombre, rol]);
    const id = rows[0]!.id;
    await db.query('INSERT INTO perfiles (usuario_id, rol) VALUES ($1, $2)', [id, rol]);
    const pw = await issueTempPassword(db, id);
    await mailer.send(accessMail(email, nombre, pw, base));
    // without real mail nobody would get it: the admin sees it and hands it over
    return { id, resultado: 'creado', ...(mailer.entrega ? {} : { password: pw }) };
  };

  const ROLES = ['alumno', 'ayudante', 'docente', 'admin'] as const;

  app.post('/api/admin/usuarios', async (req) => {
    need(req, 'admin');
    const { email, nombre, rol, curso } = body(
      z.object({ email: z.string().trim().toLowerCase().email(), nombre: z.string().trim().min(1), rol: z.enum(ROLES).default('alumno'), curso: z.string().trim().max(80).optional() }),
      req,
    );
    const r = await crearUsuario(urlPublica(req), email, nombre, rol, curso || undefined);
    if (r.resultado === 'ya_existia') fail(409, `Ese usuario ya tiene el perfil ${rol}.`);
    return r;
  });

  /** CSV: email,nombre[,rol][,curso] — one per line; a header line is ignored. Missing courses are created. */
  app.post('/api/admin/usuarios/importar', async (req) => {
    need(req, 'admin');
    const { csv } = body(z.object({ csv: z.string().max(1_000_000) }), req);
    const creados: string[] = [];
    const perfilesAgregados: string[] = [];
    const existentes: string[] = [];
    const errores: { linea: number; error: string }[] = [];
    const accesos: { email: string; password: string }[] = [];
    const lines = csv.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!.trim();
      if (!line) continue;
      const [emailRaw, nombreRaw, rolRaw, cursoRaw] = line.split(/[,;\t]/).map((s) => s.trim().replace(/^"|"$/g, ''));
      if (i === 0 && /^e-?mail$/i.test(emailRaw ?? '')) continue;
      const email = (emailRaw ?? '').toLowerCase();
      const rol = (rolRaw || 'alumno').toLowerCase();
      if (!z.string().email().safeParse(email).success) { errores.push({ linea: i + 1, error: `email inválido: "${emailRaw}"` }); continue; }
      if (!nombreRaw) { errores.push({ linea: i + 1, error: 'falta el nombre' }); continue; }
      if (!(ROLES as readonly string[]).includes(rol)) { errores.push({ linea: i + 1, error: `rol desconocido: "${rolRaw}"` }); continue; }
      const r = await crearUsuario(urlPublica(req), email, nombreRaw, rol as Rol, cursoRaw || undefined);
      (r.resultado === 'creado' ? creados : r.resultado === 'perfil_agregado' ? perfilesAgregados : existentes).push(email);
      if (r.password) accesos.push({ email, password: r.password });
    }
    return { creados, perfilesAgregados, existentes, errores, accesos, mailReal: mailer.entrega };
  });

  app.post<{ Params: { id: string } }>('/api/admin/usuarios/:id/perfiles', async (req) => {
    need(req, 'admin');
    const { rol } = body(z.object({ rol: z.enum(ROLES) }), req);
    const id = Number(req.params.id);
    if (!(await db.query('SELECT 1 FROM usuarios WHERE id = $1', [id])).rows.length) fail(404, 'No existe ese usuario.');
    await db.query('INSERT INTO perfiles (usuario_id, rol) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, rol]);
    return { ok: true };
  });

  app.delete<{ Params: { id: string; rol: string } }>('/api/admin/usuarios/:id/perfiles/:rol', async (req) => {
    const me = need(req, 'admin');
    const id = Number(req.params.id);
    if (id === me.id && req.params.rol === 'admin') fail(400, 'No te podés sacar el perfil admin a vos mismo.');
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM perfiles WHERE usuario_id = $1', [id]);
    if ((rows[0]?.n ?? 0) <= 1) fail(400, 'El usuario tiene que conservar al menos un perfil. Para quitarle el acceso, dalo de baja.');
    await db.query('DELETE FROM perfiles WHERE usuario_id = $1 AND rol = $2', [id, req.params.rol]);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/usuarios/:id/reenviar', async (req) => {
    need(req, 'admin');
    const { rows } = await db.query<{ id: number; email: string; nombre: string }>('SELECT id, email, nombre FROM usuarios WHERE id = $1', [Number(req.params.id)]);
    const u = rows[0] ?? fail(404, 'No existe ese usuario.');
    if (!u.email) fail(400, 'Ese usuario no tiene email: no se le puede mandar un acceso.');
    const pw = await issueTempPassword(db, u.id);
    await db.query('UPDATE usuarios SET activo = true WHERE id = $1', [u.id]);
    await mailer.send(accessMail(u.email, u.nombre, pw, urlPublica(req)));
    return { ok: true, ...(mailer.entrega ? {} : { password: pw }) };
  });

  /**
   * Deletes an account for good (with a student's code and progress). Not allowed for yourself, nor for staff
   * who already commented or reviewed students' work: those are deactivated instead, so the history stays.
   */
  app.delete<{ Params: { id: string } }>('/api/admin/usuarios/:id', async (req) => {
    const me = need(req, 'admin');
    const id = Number(req.params.id);
    if (id === me.id) fail(400, 'No te podés borrar a vos mismo: pedíselo a otro admin.');
    const u = (await db.query<{ nombre: string }>('SELECT nombre FROM usuarios WHERE id = $1', [id])).rows[0] ?? fail(404, 'No existe ese usuario.');
    const { rows } = await db.query<{ n: number }>(
      `SELECT ((SELECT count(*) FROM comentarios WHERE autor_id = $1 AND alumno_id <> $1)
             + (SELECT count(*) FROM historial_revision WHERE por = $1 AND usuario_id <> $1)
             + (SELECT count(*) FROM respuestas r JOIN comentarios c ON c.id = r.comentario_id WHERE r.autor_id = $1 AND c.alumno_id <> $1))::int AS n`,
      [id],
    );
    if (rows[0]!.n > 0) fail(409, `${u.nombre} ya comentó o revisó trabajos de alumnos: para no perder ese historial, dalo de baja en vez de borrarlo.`);
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM comentarios WHERE autor_id = $1', [id]);
      await tx.query('DELETE FROM historial_revision WHERE por = $1', [id]);
      await tx.query('UPDATE contenido_versiones SET creado_por = NULL WHERE creado_por = $1', [id]);
      await tx.query('UPDATE herramientas_habilitadas SET habilitada_por = NULL WHERE habilitada_por = $1', [id]);
      await tx.query('DELETE FROM usuarios WHERE id = $1', [id]);
    });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/usuarios/:id/baja', async (req) => {
    const me = need(req, 'admin');
    const id = Number(req.params.id);
    if (id === me.id) fail(400, 'No te podés dar de baja a vos mismo.');
    await db.query('UPDATE usuarios SET activo = false WHERE id = $1', [id]);
    await db.query('DELETE FROM sesiones WHERE usuario_id = $1', [id]);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/usuarios/:id/alta', async (req) => {
    need(req, 'admin');
    await db.query('UPDATE usuarios SET activo = true WHERE id = $1', [Number(req.params.id)]);
    return { ok: true };
  });

  app.get('/api/admin/herramientas', async (req) => {
    need(req, 'admin');
    const habilitadas = await herramientasHabilitadas(db, contenido);
    return {
      herramientas: contenido.guia.herramientas.map((t) => ({
        ...t,
        habilitada: habilitadas.has(t.slug),
        siempre: herramientasIniciales(contenido).includes(t.slug),
        unidades: contenido.guia.unidades.filter((u) => u.herramientas.includes(t.slug)).map((u) => u.numero),
      })),
    };
  });

  app.put<{ Params: { slug: string } }>('/api/admin/herramientas/:slug', async (req) => {
    const u = need(req, 'admin');
    const { habilitada } = body(z.object({ habilitada: z.boolean() }), req);
    if (!contenido.guia.herramientas.some((t) => t.slug === req.params.slug)) fail(404, 'No existe esa herramienta.');
    if (!habilitada && herramientasIniciales(contenido).includes(req.params.slug)) fail(400, 'Las herramientas de la primera unidad están siempre habilitadas.');
    if (habilitada)
      await db.query('INSERT INTO herramientas_habilitadas (herramienta, habilitada_por) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.params.slug, u.id]);
    else await db.query('DELETE FROM herramientas_habilitadas WHERE herramienta = $1', [req.params.slug]);
    return { habilitada };
  });

  app.get('/api/admin/contenido', async (req) => {
    need(req, 'admin');
    const { rows } = await db.query('SELECT v.id, v.creado, u.nombre AS por FROM contenido_versiones v LEFT JOIN usuarios u ON u.id = v.creado_por ORDER BY v.id DESC LIMIT 20');
    return { actual: contenido.version, versiones: rows };
  });

  /** Re-imports the content directory (all-or-nothing): on errors nothing changes. */
  app.post('/api/admin/contenido/recargar', async (req) => {
    const u = need(req, 'admin');
    contenido = await cargarContenido(db, opts.contentDir, u.id);
    return { version: contenido.version, ejercicios: contenido.orden.length };
  });

  registrarColaboracion(app, { db, need, avisar, fail, body, ejercicio: (slug) => contenido.ejercicio(slug), publico: (e, staff) => ejercicioPublico(e, staff) });

  return app;
}
