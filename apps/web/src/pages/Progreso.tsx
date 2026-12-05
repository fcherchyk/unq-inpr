import { Fragment, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiltroCurso, useCursos } from '../components/FiltroCurso.tsx';
import { ESTADO_TXT, REVISION_TXT, get, type Estado, type Revision } from '../api.ts';

interface Resp {
  unidades: { slug: string; numero: number; titulo: string; ejercicios: { slug: string; titulo: string }[] }[];
  alumnos: { id: number; nombre: string; email: string; cursos: string[]; estados: Record<string, { estado: Estado; revision: Revision | null; entregas: number; pistas: number }>; pedidosPorUnidad: Record<string, number> }[];
}
const CORTO: Record<Estado, string> = { bloqueado: '', disponible: '·', en_progreso: '◐', tests_fallidos: '✗', tests_ok: '✓' };

export function Progreso() {
  const [d, setD] = useState<Resp | null>(null);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const curso = params.get('curso') ?? '';
  const cursos = useCursos();
  useEffect(() => {
    get<Resp>('/api/docente/progreso' + (curso ? `?curso=${encodeURIComponent(curso)}` : '')).then(setD).catch((e) => setError(e.message));
  }, [curso]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Cargando…</p>;
  const unidades = d.unidades.filter((u) => u.ejercicios.length > 0);
  return (
    <div>
      <h1>Progreso</h1>
      <FiltroCurso cursos={cursos} valor={curso} onCambio={(v) => setParams(v ? { curso: v } : {})} />
      <p className="muted small">✓ tests OK · ✗ tests fallidos · ◐ en progreso · · disponible. El número junto a cada unidad es la cantidad de pedidos de revisión.</p>
      <div className="scroll-x">
        <table className="tabla progreso">
          <thead>
            <tr>
              <th>Alumno/a</th>
              {unidades.map((u) => <th key={u.slug} colSpan={u.ejercicios.length + 1} title={u.titulo}>U{u.numero}</th>)}
            </tr>
          </thead>
          <tbody>
            {d.alumnos.length === 0 && <tr><td className="muted">No hay alumnos{curso ? ' en este curso' : ''}.</td></tr>}
            {d.alumnos.map((a) => (
              <tr key={a.id}>
                <td className="nombre" title={a.cursos.join(', ')}>{a.nombre}{!curso && a.cursos.length > 0 && <span className="muted small"> · {a.cursos.join(', ')}</span>}</td>
                {unidades.map((u) => (
                  <Fragment key={u.slug}>
                    {u.ejercicios.map((e) => {
                      const s = a.estados[e.slug]!;
                      return (
                        <td key={e.slug} className={'celda ' + s.estado + (s.revision ? ' r-' + s.revision : '')} title={`${e.titulo}: ${ESTADO_TXT[s.estado]}${s.revision ? ' · ' + REVISION_TXT[s.revision] : ''} · ${s.entregas} entregas${s.pistas ? ` · vio ${s.pistas} pista${s.pistas > 1 ? 's' : ''}` : ''}`}>
                          {s.estado !== 'bloqueado' && s.estado !== 'disponible' ? <Link to={`/staff/alumno/${a.id}/ejercicio/${e.slug}`}>{CORTO[s.estado]}</Link> : CORTO[s.estado]}
                        </td>
                      );
                    })}
                    <td className="pedidos" title="Pedidos de revisión en la unidad">{a.pedidosPorUnidad[u.slug] ?? ''}</td>
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
