import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Rol, SessionUser } from './auth.ts';
import type { Db } from './db.ts';
import type { Ejercicio } from './progress.ts';

/**
 * Text pages (welcome, access and channels, course rules, news), solutions shared read-only with other users,
 * and live classes: a staff member shares their editor; whoever holds the control edits, everyone else watches.
 */

type Avisar = (req: FastifyRequest, usuarioId: number, tipo: 'compartido' | 'vivo', texto: string, link: string, conMail?: boolean) => Promise<void>;

interface Deps {
  db: Db;
  need: (req: FastifyRequest, min?: Rol) => SessionUser;
  avisar: Avisar;
  fail: (status: number, message: string, code?: string) => never;
  body: <T extends z.ZodTypeAny>(schema: T, req: FastifyRequest) => z.infer<T>;
  ejercicio: (slug: string) => Ejercicio | undefined;
  publico: (e: Ejercicio, staff: boolean) => unknown;
}

/** a user who opened the live class in the last seconds is "present" */
const PRESENTE_SEG = 20;
/** a live class nobody ended stops being offered after this */
const VIVO_HORAS = 12;

const esStaff = (u: SessionUser) => u.rol !== 'alumno';

/** SQL: the user ($n) is a recipient, directly or through one of their courses, of rows in `tabla` (alias t) */
const destinatario = (tabla: string, fk: string, alias: string, n: number) =>
  `EXISTS (SELECT 1 FROM ${tabla} d WHERE d.${fk} = ${alias}.id AND (d.usuario_id = $${n} OR d.curso_id IN (SELECT curso_id FROM alumnos_cursos WHERE usuario_id = $${n})))`;

/** Shares visible to the user, by exercise: their own and those shared with them (directly or with a course of theirs). */
export async function compartidosPara(db: Db, u: SessionUser): Promise<Map<string, { id: number; autor: string; propio: boolean; creado: string }[]>> {
  const { rows } = await db.query<{ id: number; ejercicio: string; autor: string; propio: boolean; creado: string }>(
    `SELECT c.id, c.ejercicio, a.nombre AS autor, c.autor_id = $1 AS propio, c.creado
       FROM compartidos c JOIN usuarios a ON a.id = c.autor_id
      WHERE a.activo AND (c.autor_id = $1 OR ${destinatario('compartidos_con', 'compartido_id', 'c', 1)})
      ORDER BY c.id`,
    [u.id],
  );
  const out = new Map<string, { id: number; autor: string; propio: boolean; creado: string }[]>();
  for (const r of rows) out.set(r.ejercicio, [...(out.get(r.ejercicio) ?? []), { id: r.id, autor: r.autor, propio: r.propio, creado: r.creado }]);
  return out;
}

/** Live classes the user can join now (also offered to their owner). */
export async function vivoActivasPara(db: Db, u: SessionUser, ejercicio: (slug: string) => Ejercicio | undefined) {
  const { rows } = await db.query<{ id: number; docente: string; ejercicio: string; propia: boolean }>(
    `SELECT v.id, d.nombre AS docente, v.ejercicio, v.docente_id = $1 AS propia
       FROM vivo v JOIN usuarios d ON d.id = v.docente_id
      WHERE v.activa AND v.creado > now() - interval '${VIVO_HORAS} hours'
        AND (v.docente_id = $1 OR ${destinatario('vivo_invitados', 'vivo_id', 'v', 1)})
      ORDER BY v.id DESC`,
    [u.id],
  );
  return rows.map((r) => ({ ...r, titulo: ejercicio(r.ejercicio)?.titulo ?? r.ejercicio }));
}

/** Text pages for the banner and the buttons: titles and whether they have text. */
export async function paginasResumen(db: Db) {
  const { rows } = await db.query<{ slug: string; titulo: string; orden: number; actualizado: string; vacia: boolean }>(
    `SELECT slug, titulo, orden, actualizado, btrim(texto) = '' AS vacia FROM paginas ORDER BY orden, slug`,
  );
  return rows;
}

const destinosSchema = z.object({
  usuarios: z.array(z.number().int()).max(1000).default([]),
  cursos: z.array(z.number().int()).max(100).default([]),
});

export function registrarColaboracion(app: FastifyInstance, d: Deps) {
  const { db, need, avisar, fail, body } = d;

  // ───────────── páginas ─────────────
  app.get('/api/paginas', async (req) => {
    need(req);
    return { paginas: await paginasResumen(db) };
  });

  app.get<{ Params: { slug: string } }>('/api/paginas/:slug', async (req) => {
    need(req);
    const { rows } = await db.query(
      `SELECT p.slug, p.titulo, p.texto, p.actualizado, u.nombre AS por FROM paginas p LEFT JOIN usuarios u ON u.id = p.actualizado_por WHERE p.slug = $1`,
      [req.params.slug],
    );
    return rows[0] ?? fail(404, 'No existe esa página.');
  });

  app.put<{ Params: { slug: string } }>('/api/admin/paginas/:slug', async (req) => {
    const u = need(req, 'admin');
    const { titulo, texto } = body(z.object({ titulo: z.string().trim().min(1).max(120), texto: z.string().max(100_000) }), req);
    const { rows } = await db.query(
      'UPDATE paginas SET titulo = $2, texto = $3, actualizado = now(), actualizado_por = $4 WHERE slug = $1 RETURNING slug, actualizado',
      [req.params.slug, titulo, texto, u.id],
    );
    return rows[0] ?? fail(404, 'No existe esa página.');
  });

  // ───────────── destinatarios ─────────────
  /**
   * Who the user can share with or invite. Staff: every course and every active user. Students: their courses,
   * their classmates and the staff.
   */
  const destinos = async (u: SessionUser) => {
    const staff = esStaff(u);
    const cursos = (await db.query<{ id: number; nombre: string }>(
      staff
        ? 'SELECT id, nombre FROM cursos ORDER BY nombre'
        : 'SELECT c.id, c.nombre FROM cursos c JOIN alumnos_cursos ac ON ac.curso_id = c.id WHERE ac.usuario_id = $1 ORDER BY c.nombre',
      staff ? [] : [u.id],
    )).rows;
    const usuarios = (await db.query<{ id: number; nombre: string; staff: boolean }>(
      `SELECT u.id, u.nombre, EXISTS (SELECT 1 FROM perfiles p WHERE p.usuario_id = u.id AND p.rol <> 'alumno') AS staff
         FROM usuarios u
        WHERE u.activo AND u.id <> $1
          AND ($2 OR EXISTS (SELECT 1 FROM perfiles p WHERE p.usuario_id = u.id AND p.rol <> 'alumno')
                  OR EXISTS (SELECT 1 FROM alumnos_cursos a JOIN alumnos_cursos b ON a.curso_id = b.curso_id WHERE a.usuario_id = u.id AND b.usuario_id = $1))
        ORDER BY u.nombre`,
      [u.id, staff],
    )).rows;
    return { cursos, usuarios };
  };

  /** checks the chosen recipients are allowed, and expands them to people (without the author) */
  const personas = async (u: SessionUser, elegidos: { usuarios: number[]; cursos: number[] }) => {
    const ok = await destinos(u);
    const us = new Set(ok.usuarios.map((x) => x.id));
    const cs = new Set(ok.cursos.map((x) => x.id));
    if (elegidos.usuarios.some((id) => !us.has(id)) || elegidos.cursos.some((id) => !cs.has(id))) fail(403, 'No podés compartir con alguno de los elegidos.');
    const deCursos = elegidos.cursos.length
      ? (await db.query<{ id: number }>(
          'SELECT DISTINCT u.id FROM alumnos_cursos ac JOIN usuarios u ON u.id = ac.usuario_id WHERE ac.curso_id = ANY($1::int[]) AND u.activo',
          [elegidos.cursos],
        )).rows.map((r) => r.id)
      : [];
    return [...new Set([...elegidos.usuarios, ...deCursos])].filter((id) => id !== u.id);
  };

  app.get('/api/destinos', async (req) => destinos(need(req)));

  // ───────────── resoluciones compartidas ─────────────
  app.post<{ Params: { slug: string } }>('/api/ejercicios/:slug/compartir', async (req) => {
    const u = need(req);
    const e = d.ejercicio(req.params.slug) ?? fail(404, 'No existe ese ejercicio.');
    const { codigo, ...elegidos } = body(destinosSchema.extend({ codigo: z.string().min(1).max(100_000) }), req);
    if (!elegidos.usuarios.length && !elegidos.cursos.length) fail(400, 'Elegí con quién compartir.');
    const avisados = await personas(u, elegidos);
    const id = await db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: number }>('INSERT INTO compartidos (autor_id, ejercicio, codigo) VALUES ($1, $2, $3) RETURNING id', [u.id, e.slug, codigo]);
      const cid = rows[0]!.id;
      for (const x of elegidos.usuarios) await tx.query('INSERT INTO compartidos_con (compartido_id, usuario_id) VALUES ($1, $2)', [cid, x]);
      for (const x of elegidos.cursos) await tx.query('INSERT INTO compartidos_con (compartido_id, curso_id) VALUES ($1, $2)', [cid, x]);
      return cid;
    });
    // in-app only: sharing with a course must not send a mail to each student
    for (const p of avisados) await avisar(req, p, 'compartido', `${u.nombre} compartió su resolución de «${e.titulo}»`, `/compartido/${id}`, false);
    return { id, personas: avisados.length };
  });

  const compartidoVisible = async (u: SessionUser, id: number) => {
    const { rows } = await db.query<{ id: number; autor_id: number; autor: string; ejercicio: string; codigo: string; creado: string }>(
      `SELECT c.id, c.autor_id, a.nombre AS autor, c.ejercicio, c.codigo, c.creado FROM compartidos c JOIN usuarios a ON a.id = c.autor_id
        WHERE c.id = $1 AND ($3 OR c.autor_id = $2 OR ${destinatario('compartidos_con', 'compartido_id', 'c', 2)})`,
      [id, u.id, esStaff(u)],
    );
    return rows[0] ?? fail(404, 'No existe esa resolución compartida, o no fue compartida con vos.');
  };

  app.get<{ Params: { id: string } }>('/api/compartidos/:id', async (req) => {
    const u = need(req);
    const c = await compartidoVisible(u, Number(req.params.id));
    const e = d.ejercicio(c.ejercicio) ?? fail(404, 'Ese ejercicio ya no existe.');
    const con = (await db.query<{ nombre: string }>(
      `SELECT coalesce(u.nombre, 'curso ' || cu.nombre) AS nombre FROM compartidos_con cc
         LEFT JOIN usuarios u ON u.id = cc.usuario_id LEFT JOIN cursos cu ON cu.id = cc.curso_id WHERE cc.compartido_id = $1`,
      [c.id],
    )).rows.map((r) => r.nombre);
    await db.query(`UPDATE avisos SET leido = now() WHERE usuario_id = $1 AND leido IS NULL AND link = $2`, [u.id, `/compartido/${c.id}`]);
    return { id: c.id, autor: c.autor, propio: c.autor_id === u.id, creado: c.creado, codigo: c.codigo, con, ejercicio: d.publico(e, false) };
  });

  app.delete<{ Params: { id: string } }>('/api/compartidos/:id', async (req) => {
    const u = need(req);
    const { rows } = await db.query('DELETE FROM compartidos WHERE id = $1 AND autor_id = $2 RETURNING id', [Number(req.params.id), u.id]);
    if (!rows.length) fail(404, 'Solo quien compartió una resolución puede dejar de compartirla.');
    await db.query(`DELETE FROM avisos WHERE link = $1`, [`/compartido/${req.params.id}`]);
    return { ok: true };
  });

  // ───────────── clases en vivo ─────────────
  interface Vivo { id: number; docente_id: number; ejercicio: string; codigo: string; version: number; control_id: number | null; activa: boolean }
  const vivoVisible = async (u: SessionUser, id: number): Promise<Vivo> => {
    const { rows } = await db.query<Vivo>(
      `SELECT v.id, v.docente_id, v.ejercicio, v.codigo, v.version, v.control_id, v.activa FROM vivo v
        WHERE v.id = $1 AND ($3 OR v.docente_id = $2 OR ${destinatario('vivo_invitados', 'vivo_id', 'v', 2)})`,
      [id, u.id, esStaff(u)],
    );
    return rows[0] ?? fail(404, 'No existe esa clase en vivo, o no te invitaron.');
  };
  const invitar = async (req: FastifyRequest, u: SessionUser, v: { id: number; ejercicio: string }, elegidos: { usuarios: number[]; cursos: number[] }) => {
    const avisados = await personas(u, elegidos);
    for (const x of elegidos.usuarios) await db.query('INSERT INTO vivo_invitados (vivo_id, usuario_id) VALUES ($1, $2)', [v.id, x]);
    for (const x of elegidos.cursos) await db.query('INSERT INTO vivo_invitados (vivo_id, curso_id) VALUES ($1, $2)', [v.id, x]);
    const t = d.ejercicio(v.ejercicio)?.titulo ?? v.ejercicio;
    for (const p of avisados) await avisar(req, p, 'vivo', `${u.nombre} te invitó a una clase en vivo: «${t}»`, `/vivo/${v.id}`, false);
    return avisados.length;
  };

  app.post('/api/vivo', async (req) => {
    const u = need(req, 'ayudante');
    const { ejercicio, codigo, ...elegidos } = body(destinosSchema.extend({ ejercicio: z.string(), codigo: z.string().max(100_000).default('') }), req);
    const e = d.ejercicio(ejercicio) ?? fail(404, 'No existe ese ejercicio.');
    const { rows } = await db.query<{ id: number }>(
      'INSERT INTO vivo (docente_id, ejercicio, codigo, control_id) VALUES ($1, $2, $3, $1) RETURNING id',
      [u.id, e.slug, codigo],
    );
    const v = { id: rows[0]!.id, ejercicio: e.slug };
    await db.query('INSERT INTO vivo_presentes (vivo_id, usuario_id) VALUES ($1, $2)', [v.id, u.id]);
    const personas = await invitar(req, u, v, elegidos);
    return { id: v.id, personas };
  });

  app.get('/api/vivo', async (req) => ({ clases: await vivoActivasPara(db, need(req), d.ejercicio) }));

  /** polled by everyone in the class: marks them present; the code comes only when it changed since `v` */
  app.get<{ Params: { id: string }; Querystring: { v?: string } }>('/api/vivo/:id', async (req) => {
    const u = need(req);
    const v = await vivoVisible(u, Number(req.params.id));
    if (v.activa)
      await db.query(
        'INSERT INTO vivo_presentes (vivo_id, usuario_id) VALUES ($1, $2) ON CONFLICT (vivo_id, usuario_id) DO UPDATE SET visto = now()',
        [v.id, u.id],
      );
    const presentes = (await db.query<{ id: number; nombre: string }>(
      `SELECT u.id, u.nombre FROM vivo_presentes p JOIN usuarios u ON u.id = p.usuario_id
        WHERE p.vivo_id = $1 AND p.visto > now() - interval '${PRESENTE_SEG} seconds' ORDER BY u.nombre`,
      [v.id],
    )).rows;
    const nombres = (await db.query<{ id: number; nombre: string }>('SELECT id, nombre FROM usuarios WHERE id = ANY($1::int[])', [[v.docente_id, v.control_id ?? 0]])).rows;
    const nombre = (id: number | null) => (id ? (nombres.find((n) => n.id === id)?.nombre ?? '?') : null);
    const base = { id: v.id, activa: v.activa, version: v.version, docente: { id: v.docente_id, nombre: nombre(v.docente_id) }, control: v.control_id ? { id: v.control_id, nombre: nombre(v.control_id) } : null, presentes };
    if (req.query.v !== undefined && Number(req.query.v) === v.version) return base;
    const e = d.ejercicio(v.ejercicio);
    await db.query(`UPDATE avisos SET leido = now() WHERE usuario_id = $1 AND leido IS NULL AND link = $2`, [u.id, `/vivo/${v.id}`]);
    return { ...base, codigo: v.codigo, ejercicio: e ? d.publico(e, false) : null };
  });

  app.put<{ Params: { id: string } }>('/api/vivo/:id/codigo', async (req) => {
    const u = need(req);
    const { codigo } = body(z.object({ codigo: z.string().max(100_000) }), req);
    const { rows } = await db.query<{ version: number }>(
      'UPDATE vivo SET codigo = $3, version = version + 1 WHERE id = $1 AND control_id = $2 AND activa RETURNING version',
      [Number(req.params.id), u.id, codigo],
    );
    return rows[0] ?? fail(409, 'Ya no tenés el control de la edición.', 'SIN_CONTROL');
  });

  /** the teacher gives the control to anyone present (or takes it back); whoever has it can give it back */
  app.post<{ Params: { id: string } }>('/api/vivo/:id/control', async (req) => {
    const u = need(req);
    const { usuario } = body(z.object({ usuario: z.number().int() }), req);
    const v = await vivoVisible(u, Number(req.params.id));
    if (!v.activa) fail(409, 'La clase ya terminó.');
    const esDocente = v.docente_id === u.id;
    if (!esDocente && !(v.control_id === u.id && usuario === v.docente_id)) fail(403, 'Solo quien da la clase puede pasar el control.');
    if (usuario !== v.docente_id) {
      const presente = await db.query(
        `SELECT 1 FROM vivo_presentes WHERE vivo_id = $1 AND usuario_id = $2 AND visto > now() - interval '${PRESENTE_SEG} seconds'`,
        [v.id, usuario],
      );
      if (!presente.rows.length) fail(400, 'Esa persona no está en la clase ahora.');
    }
    await db.query('UPDATE vivo SET control_id = $2 WHERE id = $1', [v.id, usuario]);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/vivo/:id/invitar', async (req) => {
    const u = need(req, 'ayudante');
    const v = await vivoVisible(u, Number(req.params.id));
    if (v.docente_id !== u.id) fail(403, 'Solo quien da la clase puede invitar.');
    return { personas: await invitar(req, u, v, body(destinosSchema, req)) };
  });

  app.post<{ Params: { id: string } }>('/api/vivo/:id/terminar', async (req) => {
    const u = need(req);
    const { rows } = await db.query('UPDATE vivo SET activa = false, terminada = now(), control_id = NULL WHERE id = $1 AND docente_id = $2 RETURNING id', [Number(req.params.id), u.id]);
    if (!rows.length) fail(403, 'Solo quien da la clase puede terminarla.');
    return { ok: true };
  });
}
