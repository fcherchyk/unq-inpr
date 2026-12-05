import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fecha, get } from '../api.ts';

interface ResumenCurso { id: string; nombre: string; alumnos: number; activos: number; avance: number; aRevisar: number; rehacer: number }
interface EjercicioT {
  slug: string; titulo: string; pistasDisponibles: number;
  ok: number; fallidos: number; enProgreso: number; sinEmpezar: number;
  entregasProm: number; conPistas: number; pistasProm: number; okConPistas: number;
}
interface Resp {
  diasActivo: number;
  totalEjercicios: number;
  cursos: ResumenCurso[];
  seleccion: {
    alumnos: number; activos: number;
    unidades: { slug: string; numero: number; titulo: string; ejercicios: EjercicioT[] }[];
    semanas: { hace: number; entregas: number; alumnos: number }[];
    rezagados: { id: number; nombre: string; ultima: string | null; ok: number }[];
    distribucion: number[];
  };
}

const pct = (x: number) => (x > 0 && x < 0.1 ? `${(x * 100).toFixed(1)}%` : `${Math.round(x * 100)}%`);
const SEGMENTOS = [
  { k: 'ok', txt: 'Tests OK', clase: 'seg-ok' },
  { k: 'fallidos', txt: 'Tests fallidos', clase: 'seg-fallidos' },
  { k: 'enProgreso', txt: 'En progreso', clase: 'seg-progreso' },
  { k: 'sinEmpezar', txt: 'Sin empezar', clase: 'seg-nada' },
] as const;

/** Course dashboard: how each course is doing, and where the selected one gets stuck. */
export function Tablero() {
  const [d, setD] = useState<Resp | null>(null);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const curso = params.get('curso') ?? '';
  useEffect(() => {
    get<Resp>('/api/docente/tablero' + (curso ? `?curso=${encodeURIComponent(curso)}` : '')).then(setD).catch((e) => setError(e.message));
  }, [curso]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Cargando…</p>;
  const s = d.seleccion;
  const sel = d.cursos.find((c) => c.id === curso) ?? d.cursos.at(-1)!;
  const ejercicios = s.unidades.flatMap((u) => u.ejercicios.map((e) => ({ ...e, unidad: u.numero })));
  const empezaron = (e: EjercicioT) => e.ok + e.fallidos + e.enProgreso;
  // the hardest: among exercises at least a few students started, most submissions per student, then most hints
  const dificiles = ejercicios
    .filter((e) => empezaron(e) >= Math.min(3, Math.max(1, s.alumnos)))
    .sort((a, b) => b.entregasProm - a.entregasProm || b.conPistas / empezaron(b) - a.conPistas / empezaron(a))
    .slice(0, 5);
  const maxSemana = Math.max(1, ...s.semanas.map((x) => x.entregas));
  // students per number of exercises passed, in at most 20 ranges
  const ancho = Math.max(1, Math.ceil(s.distribucion.length / 20));
  const rangos = Array.from({ length: Math.ceil(s.distribucion.length / ancho) }, (_, i) => {
    const desde = i * ancho;
    const hasta = Math.min(desde + ancho, s.distribucion.length) - 1;
    return { desde, hasta, n: s.distribucion.slice(desde, hasta + 1).reduce((a, b) => a + b, 0) };
  });
  const maxDist = Math.max(1, ...rangos.map((r) => r.n));

  return (
    <div className="tablero">
      <h1>Tablero de cursos</h1>

      <div className="card">
        <h3>Cursos</h3>
        <div className="scroll-x">
          <table className="tabla cursos-resumen">
            <thead>
              <tr><th>Curso</th><th>Alumnos</th><th title={`con actividad en los últimos ${d.diasActivo} días`}>Activos</th><th>Avance promedio</th><th>A revisar</th><th>Rehacer</th></tr>
            </thead>
            <tbody>
              {d.cursos.map((c) => (
                <tr key={c.id || 'todos'} className={(c.id === curso ? 'sel ' : '') + (c.id === '' ? 'total' : '')}>
                  <td><button className="link" onClick={() => setParams(c.id ? { curso: c.id } : {})}>{c.nombre}</button></td>
                  <td className="num">{c.alumnos}</td>
                  <td className="num">{c.activos}{c.alumnos > 0 && <span className="muted small"> ({pct(c.activos / c.alumnos)})</span>}</td>
                  <td>
                    <span className="barra-avance" title={`${pct(c.avance)} de los ${d.totalEjercicios} ejercicios con tests OK, en promedio`}>
                      <span style={{ width: pct(c.avance) }} />
                    </span>{' '}
                    <span className="num">{pct(c.avance)}</span>
                  </td>
                  <td className="num">{c.aRevisar || ''}</td>
                  <td className="num">{c.rehacer || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2>{sel.nombre}</h2>
      <div className="tiles">
        <div className="tile"><div className="valor">{s.alumnos}</div><div className="rotulo">alumnos</div></div>
        <div className="tile"><div className="valor">{s.activos}</div><div className="rotulo">activos en {d.diasActivo} días</div></div>
        <div className="tile"><div className="valor">{pct(sel.avance)}</div><div className="rotulo">avance promedio</div></div>
        <div className="tile"><div className="valor">{sel.aRevisar}</div><div className="rotulo"><Link to={'/staff/bandeja' + (curso ? `?curso=${curso}` : '')}>pedidos a revisar</Link></div></div>
      </div>

      <div className="tablero-fila">
        <div className="card">
          <h3>Entregas por semana</h3>
          <div className="barras" role="img" aria-label={'Entregas por semana: ' + s.semanas.map((x) => x.entregas).join(', ')}>
            {s.semanas.map((x) => (
              <div key={x.hace} className="col" title={`${x.hace === 0 ? 'Esta semana' : `Hace ${x.hace} semana${x.hace > 1 ? 's' : ''}`}: ${x.entregas} entregas de ${x.alumnos} alumnos`}>
                <span className="v">{x.entregas || ''}</span>
                <span className="b" style={{ height: `${(x.entregas / maxSemana) * 100}%` }} />
                <span className="x">{x.hace === 0 ? 'esta' : `-${x.hace}`}</span>
              </div>
            ))}
          </div>
          <p className="muted small">Últimas 8 semanas (la última es la actual).</p>
        </div>
        <div className="card">
          <h3>Ejercicios aprobados por alumno</h3>
          <div className="barras finas" role="img" aria-label="Cantidad de alumnos según cuántos ejercicios tienen con tests OK">
            {rangos.map((r) => (
              <div key={r.desde} className="col" title={`${r.n} alumno${r.n === 1 ? '' : 's'} con ${r.desde === r.hasta ? r.desde : `${r.desde} a ${r.hasta}`} ejercicios OK`}>
                <span className="v">{r.n || ''}</span>
                <span className="b" style={{ height: `${(r.n / maxDist) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="eje-x muted small"><span>0</span><span>{d.totalEjercicios} ejercicios</span></div>
        </div>
      </div>

      {dificiles.length > 0 && (
        <div className="card">
          <h3>Los que más cuestan</h3>
          <table className="tabla">
            <thead><tr><th>Ejercicio</th><th>Entregas por alumno</th><th>Usaron pistas</th><th>Tests fallidos ahora</th></tr></thead>
            <tbody>
              {dificiles.map((e) => (
                <tr key={e.slug}>
                  <td>U{e.unidad} · {e.titulo}</td>
                  <td className="num">{e.entregasProm.toFixed(1)}</td>
                  <td className="num">{e.pistasDisponibles ? `${e.conPistas} de ${empezaron(e)}` : '—'}</td>
                  <td className="num">{e.fallidos || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <h3>Por ejercicio</h3>
        <div className="leyenda small">
          {SEGMENTOS.map((g) => <span key={g.k}><i className={g.clase} /> {g.txt}</span>)}
        </div>
        <table className="tabla por-ejercicio">
          <thead><tr><th>Ejercicio</th><th className="col-barra">Alumnos</th><th>Entregas por alumno</th><th>Pistas</th></tr></thead>
          <tbody>
            {s.unidades.map((u) => [
              <tr key={u.slug} className="unidad"><td colSpan={4}>Unidad {u.numero} · {u.titulo}</td></tr>,
              ...u.ejercicios.map((e) => (
                <tr key={e.slug}>
                  <td>{e.titulo}</td>
                  <td className="col-barra">
                    <span className="apilada" title={SEGMENTOS.map((g) => `${g.txt}: ${e[g.k]}`).join(' · ')}>
                      {SEGMENTOS.map((g) => e[g.k] > 0 && <span key={g.k} className={g.clase} style={{ flexGrow: e[g.k] }} />)}
                    </span>
                    <span className="num small">{e.ok}/{s.alumnos}</span>
                  </td>
                  <td className="num">{empezaron(e) ? e.entregasProm.toFixed(1) : ''}</td>
                  <td className="num" title={e.conPistas ? `${e.conPistas} alumnos vieron en promedio ${e.pistasProm.toFixed(1)} de ${e.pistasDisponibles} pistas; ${e.okConPistas} de ellos ya lo resolvieron` : ''}>
                    {e.pistasDisponibles ? (e.conPistas ? `${e.conPistas} (${e.pistasProm.toFixed(1)}/${e.pistasDisponibles})` : '0') : '—'}
                  </td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
        <p className="muted small">Pistas: cuántos alumnos vieron alguna (y cuántas en promedio, de las que tiene el ejercicio).</p>
      </div>

      <div className="card">
        <h3>Sin actividad hace más de {d.diasActivo} días <span className="muted small">({s.rezagados.length})</span></h3>
        {s.rezagados.length === 0 ? (
          <p className="muted small">Todos trabajaron en los últimos {d.diasActivo} días.</p>
        ) : (
          <table className="tabla">
            <thead><tr><th>Alumno/a</th><th>Última actividad</th><th>Ejercicios OK</th></tr></thead>
            <tbody>
              {s.rezagados.map((a) => (
                <tr key={a.id}><td>{a.nombre}</td><td>{a.ultima ? fecha(a.ultima) : <span className="muted">nunca</span>}</td><td className="num">{a.ok}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
