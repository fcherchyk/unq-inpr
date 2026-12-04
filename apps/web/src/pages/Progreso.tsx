import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ESTADO_TXT, REVISION_TXT, get, type Estado, type Revision } from '../api.ts';

interface Resp {
  unidades: { slug: string; numero: number; titulo: string; ejercicios: { slug: string; titulo: string }[] }[];
  alumnos: { id: number; nombre: string; email: string; estados: Record<string, { estado: Estado; revision: Revision | null; entregas: number }>; pedidosPorUnidad: Record<string, number> }[];
}
const CORTO: Record<Estado, string> = { bloqueado: '', disponible: '·', en_progreso: '◐', tests_fallidos: '✗', tests_ok: '✓' };

export function Progreso() {
  const [d, setD] = useState<Resp | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    get<Resp>('/api/docente/progreso').then(setD).catch((e) => setError(e.message));
  }, []);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Cargando…</p>;
  const unidades = d.unidades.filter((u) => u.ejercicios.length > 0);
  return (
    <div>
      <h1>Progreso del curso</h1>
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
            {d.alumnos.map((a) => (
              <tr key={a.id}>
                <td className="nombre">{a.nombre}</td>
                {unidades.map((u) => (
                  <Fragment key={u.slug}>
                    {u.ejercicios.map((e) => {
                      const s = a.estados[e.slug]!;
                      return (
                        <td key={e.slug} className={'celda ' + s.estado + (s.revision ? ' r-' + s.revision : '')} title={`${e.titulo}: ${ESTADO_TXT[s.estado]}${s.revision ? ' · ' + REVISION_TXT[s.revision] : ''} · ${s.entregas} entregas`}>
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
