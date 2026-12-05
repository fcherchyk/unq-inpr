import { ES_ALUMNO } from './auth.ts';
import type { Db } from './db.ts';
import { calcularEstados, type Contenido, type Estado, type FilaProgreso } from './progress.ts';

/** a student is "active" if they did something (draft, run, submission) in the last N days */
export const DIAS_ACTIVO = 7;
const SEMANAS = 8;

interface Alumno {
  id: number;
  nombre: string;
  cursos: number[];
  ultima: string | null;
}

/**
 * Course dashboard for staff. Always returns a summary row per course (plus "Sin curso" and the total);
 * the detail (per exercise, per week, students falling behind) is for the selected group:
 * curso = '' → everyone, 'sin' → students without a course, otherwise a course id.
 */
export async function tableroDocente(db: Db, contenido: Contenido, habilitadas: Set<string>, curso: string) {
  const alumnos = (await db.query<Alumno>(
    `SELECT u.id, u.nombre,
            coalesce((SELECT array_agg(ac.curso_id) FROM alumnos_cursos ac WHERE ac.usuario_id = u.id), '{}') AS cursos,
            greatest((SELECT max(actualizado) FROM progreso WHERE usuario_id = u.id),
                     (SELECT max(actualizado) FROM borradores WHERE usuario_id = u.id),
                     (SELECT max(creado) FROM entregas WHERE usuario_id = u.id)) AS ultima
       FROM usuarios u WHERE u.activo AND ${ES_ALUMNO('u')} ORDER BY u.nombre`,
  )).rows;
  const [filas, pistas, cursos, entregas] = await Promise.all([
    db.query<FilaProgreso & { usuario_id: number }>('SELECT usuario_id, ejercicio, estado, revision, entregas FROM progreso'),
    db.query<{ usuario_id: number; ejercicio: string; n: number }>('SELECT usuario_id, ejercicio, count(*)::int AS n FROM pistas_vistas GROUP BY usuario_id, ejercicio'),
    db.query<{ id: number; nombre: string }>('SELECT id, nombre FROM cursos ORDER BY nombre'),
    db.query<{ usuario_id: number; semana: number }>(
      `SELECT usuario_id, floor(extract(epoch FROM now() - creado) / 604800)::int AS semana FROM entregas WHERE creado > now() - make_interval(days => ${SEMANAS * 7})`,
    ),
  ]);
  const porAlumno = new Map<number, (FilaProgreso & { usuario_id: number })[]>();
  for (const f of filas.rows) (porAlumno.get(f.usuario_id) ?? porAlumno.set(f.usuario_id, []).get(f.usuario_id)!).push(f);
  const estados = new Map(alumnos.map((a) => [a.id, calcularEstados(contenido, habilitadas, porAlumno.get(a.id) ?? [])]));
  const pistasDe = new Map(pistas.rows.map((p) => [`${p.usuario_id}:${p.ejercicio}`, p.n]));
  const total = contenido.orden.length;
  const limite = Date.now() - DIAS_ACTIVO * 86_400_000;
  const activo = (a: Alumno) => !!a.ultima && Date.parse(a.ultima) > limite;
  const okDe = (a: Alumno) => [...estados.get(a.id)!.values()].filter((s) => s.estado === 'tests_ok').length;

  const resumen = (nombre: string, id: string, grupo: Alumno[]) => {
    let aRevisar = 0;
    let rehacer = 0;
    for (const a of grupo)
      for (const s of estados.get(a.id)!.values()) {
        if (s.revision === 'to_review') aRevisar++;
        if (s.revision === 'rework') rehacer++;
      }
    return {
      id,
      nombre,
      alumnos: grupo.length,
      activos: grupo.filter(activo).length,
      /** average share of the guide's exercises with passing tests, 0..1 */
      avance: grupo.length && total ? grupo.reduce((s, a) => s + okDe(a), 0) / (grupo.length * total) : 0,
      aRevisar,
      rehacer,
    };
  };
  const sinCurso = alumnos.filter((a) => a.cursos.length === 0);
  const resumenes = [
    ...cursos.rows.map((c) => resumen(c.nombre, String(c.id), alumnos.filter((a) => a.cursos.includes(c.id)))),
    ...(sinCurso.length ? [resumen('Sin curso', 'sin', sinCurso)] : []),
    resumen('Todos', '', alumnos),
  ];

  const grupo = curso === '' ? alumnos : curso === 'sin' ? sinCurso : alumnos.filter((a) => a.cursos.includes(Number(curso)));
  const ids = new Set(grupo.map((a) => a.id));

  const unidades = contenido.guia.unidades
    .filter((u) => u.ejercicios.length)
    .map((u) => ({
      slug: u.slug,
      numero: u.numero,
      titulo: u.titulo,
      ejercicios: u.ejercicios.map((e) => {
        const c: Record<Estado, number> = { bloqueado: 0, disponible: 0, en_progreso: 0, tests_fallidos: 0, tests_ok: 0 };
        let entregasTot = 0;
        let empezaron = 0;
        let conPistas = 0;
        let pistasTot = 0;
        let okConPistas = 0;
        for (const a of grupo) {
          const s = estados.get(a.id)!.get(e.slug)!;
          c[s.estado]++;
          if (s.estado === 'en_progreso' || s.estado === 'tests_fallidos' || s.estado === 'tests_ok') {
            empezaron++;
            entregasTot += s.entregas;
          }
          const p = pistasDe.get(`${a.id}:${e.slug}`) ?? 0;
          if (p) {
            conPistas++;
            pistasTot += p;
            if (s.estado === 'tests_ok') okConPistas++;
          }
        }
        return {
          slug: e.slug,
          titulo: e.titulo,
          pistasDisponibles: e.hints?.length ?? 0,
          ok: c.tests_ok,
          fallidos: c.tests_fallidos,
          enProgreso: c.en_progreso,
          sinEmpezar: c.disponible + c.bloqueado,
          /** average submissions among the students who started it */
          entregasProm: empezaron ? entregasTot / empezaron : 0,
          conPistas,
          pistasProm: conPistas ? pistasTot / conPistas : 0,
          okConPistas,
        };
      }),
    }));

  const semanas = Array.from({ length: SEMANAS }, (_, i) => ({ hace: SEMANAS - 1 - i, entregas: 0, alumnos: new Set<number>() }));
  for (const r of entregas.rows) {
    if (!ids.has(r.usuario_id) || r.semana >= SEMANAS) continue;
    const s = semanas[SEMANAS - 1 - r.semana]!;
    s.entregas++;
    s.alumnos.add(r.usuario_id);
  }

  const rezagados = grupo
    .filter((a) => !activo(a))
    .map((a) => ({ id: a.id, nombre: a.nombre, ultima: a.ultima, ok: okDe(a) }))
    .sort((x, y) => x.ok - y.ok || (Date.parse(x.ultima ?? '0') || 0) - (Date.parse(y.ultima ?? '0') || 0));

  return {
    diasActivo: DIAS_ACTIVO,
    totalEjercicios: total,
    cursos: resumenes,
    seleccion: {
      alumnos: grupo.length,
      activos: grupo.filter(activo).length,
      unidades,
      semanas: semanas.map((s) => ({ hace: s.hace, entregas: s.entregas, alumnos: s.alumnos.size })),
      rezagados,
      /** students per number of exercises passed (0..total) */
      distribucion: Array.from({ length: total + 1 }, (_, n) => grupo.filter((a) => okDe(a) === n).length),
    },
  };
}

/**
 * Staff work, for the admin: per person (ayudantes, docentes, admins) what they did on students' work in the period.
 * dias = 0 → since the start.
 */
export async function tableroStaff(db: Db, dias: number) {
  const en = (col: string) => `($1::int = 0 OR ${col} >= now() - make_interval(days => $1::int))`;
  const [staff, coms, resps, revs, tiempos, pendientes, atendidos] = await Promise.all([
    db.query<{ id: number; nombre: string; perfiles: string[]; activo: boolean }>(
      `SELECT u.id, u.nombre, u.activo,
              (SELECT array_agg(p.rol ORDER BY p.rol) FROM perfiles p WHERE p.usuario_id = u.id AND p.rol <> 'alumno') AS perfiles
         FROM usuarios u WHERE EXISTS (SELECT 1 FROM perfiles p WHERE p.usuario_id = u.id AND p.rol IN ('ayudante', 'docente', 'admin'))
        ORDER BY u.nombre`,
    ),
    db.query<{ por: number; n: number; ultima: string }>(
      `SELECT autor_id AS por, count(*)::int AS n, max(creado) AS ultima
         FROM comentarios WHERE autor_id <> alumno_id AND ${en('creado')} GROUP BY autor_id`,
      [dias],
    ),
    db.query<{ por: number; n: number; ultima: string }>(
      `SELECT r.autor_id AS por, count(*)::int AS n, max(r.creado) AS ultima
         FROM respuestas r JOIN comentarios c ON c.id = r.comentario_id WHERE r.autor_id <> c.alumno_id AND ${en('r.creado')} GROUP BY r.autor_id`,
      [dias],
    ),
    db.query<{ por: number; revision: string | null; n: number; ultima: string }>(
      `SELECT por, revision, count(*)::int AS n, max(creado) AS ultima
         FROM historial_revision WHERE por <> usuario_id AND ${en('creado')} GROUP BY por, revision`,
      [dias],
    ),
    // first answer to each review request: time from the request to the first mark by staff
    db.query<{ por: number; n: number; mediana: number }>(
      `SELECT h.por, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM h.creado - p.creado)) / 3600 AS mediana
         FROM historial_revision h
         JOIN LATERAL (SELECT creado FROM pedidos_revision p WHERE p.usuario_id = h.usuario_id AND p.ejercicio = h.ejercicio AND p.creado <= h.creado
                        ORDER BY p.creado DESC LIMIT 1) p ON true
        WHERE h.por <> h.usuario_id AND ${en('h.creado')}
          AND NOT EXISTS (SELECT 1 FROM historial_revision h2 WHERE h2.usuario_id = h.usuario_id AND h2.ejercicio = h.ejercicio
                            AND h2.por <> h2.usuario_id AND h2.creado >= p.creado AND h2.id < h.id)
        GROUP BY h.por`,
      [dias],
    ),
    db.query<{ n: number; mas_viejo: string | null }>(
      `SELECT count(*)::int AS n, min(p.actualizado) AS mas_viejo FROM progreso p JOIN usuarios u ON u.id = p.usuario_id
        WHERE p.revision = 'to_review' AND u.activo AND ${ES_ALUMNO('u')}`,
    ),
    db.query<{ por: number; alumnos: number; ejercicios: number }>(
      `SELECT por, count(DISTINCT usuario_id)::int AS alumnos, count(DISTINCT (usuario_id, ejercicio))::int AS ejercicios FROM (
         SELECT por, usuario_id, ejercicio FROM historial_revision WHERE por <> usuario_id AND ${en('creado')}
         UNION ALL SELECT autor_id, alumno_id, ejercicio FROM comentarios WHERE autor_id <> alumno_id AND ${en('creado')}) t
        GROUP BY por`,
      [dias],
    ),
  ]);
  const max = (...xs: (string | undefined)[]) => xs.filter(Boolean).sort().at(-1) ?? null;
  const personas = staff.rows.map((s) => {
    const c = coms.rows.find((r) => r.por === s.id);
    const r = resps.rows.find((x) => x.por === s.id);
    const v = revs.rows.filter((x) => x.por === s.id);
    const cuenta = (rev: string | null) => v.find((x) => x.revision === rev)?.n ?? 0;
    const t = tiempos.rows.find((x) => x.por === s.id);
    const at = atendidos.rows.find((x) => x.por === s.id);
    return {
      id: s.id,
      nombre: s.nombre,
      perfiles: s.perfiles ?? [],
      activo: s.activo,
      aprobados: cuenta('reviewed_ok'),
      comentados: cuenta('commented'),
      rehacer: cuenta('rework'),
      desmarcados: cuenta(null),
      comentarios: c?.n ?? 0,
      respuestas: r?.n ?? 0,
      /** distinct students, and student exercises, they marked or commented on */
      alumnos: at?.alumnos ?? 0,
      ejerciciosRevisados: at?.ejercicios ?? 0,
      primerasRespuestas: t?.n ?? 0,
      medianaHoras: t ? Number(t.mediana) : null,
      ultima: max(c?.ultima, r?.ultima, ...v.map((x) => x.ultima)),
    };
  });
  return { dias, pendientes: pendientes.rows[0]!.n, pendienteMasViejo: pendientes.rows[0]!.mas_viejo, personas };
}
