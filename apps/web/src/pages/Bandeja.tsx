import { useEffect, useState } from 'react';
import { FiltroCurso, useCursos } from '../components/FiltroCurso.tsx';
import { Link, useSearchParams } from 'react-router-dom';
import { ESTADO_TXT, REVISION_TXT, fecha, get, type Estado, type Revision } from '../api.ts';

const FILTROS = [
  ['a_revisar', 'A revisar'],
  ['auto_aprobados', 'Auto aprobados'],
  ['comentados', 'Comentados'],
  ['rework', 'Rehacer'],
  ['revisados', 'Revisados OK'],
] as const;

interface Item { alumno_id: number; nombre: string; email: string; ejercicio: string; titulo: string; unidad: string | null; estado: Estado; revision: Revision | null; entregas: number; actualizado: string }

export function Bandeja() {
  const [params, setParams] = useSearchParams();
  const filtro = params.get('filtro') ?? 'a_revisar';
  const [data, setData] = useState<{ items: Item[]; conteos: Record<string, number> } | null>(null);
  const [error, setError] = useState('');
  const [buscar, setBuscar] = useState('');
  const curso = params.get('curso') ?? '';
  const cursos = useCursos();
  const ir = (cambios: { filtro?: string; curso?: string }) => {
    const p = { filtro, curso, ...cambios };
    setParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v)));
  };

  useEffect(() => {
    setData(null);
    get(`/api/staff/bandeja?filtro=${filtro}` + (curso ? `&curso=${encodeURIComponent(curso)}` : '')).then(setData).catch((e) => setError(e.message));
  }, [filtro, curso]);

  const items = (data?.items ?? []).filter((i) => !buscar || (i.nombre + i.email + i.titulo).toLowerCase().includes(buscar.toLowerCase()));
  return (
    <div>
      <h1>Bandeja de revisión</h1>
      <div className="tabs">
        {FILTROS.map(([k, t]) => (
          <button key={k} className={filtro === k ? 'on' : ''} onClick={() => ir({ filtro: k })}>
            {t} {data?.conteos[k] ? <span className="badge">{data.conteos[k]}</span> : null}
          </button>
        ))}
        <input placeholder="Buscar alumno o ejercicio…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </div>
      <FiltroCurso cursos={cursos} valor={curso} onCambio={(v) => ir({ curso: v })} />
      {error && <p className="error">{error}</p>}
      {!data ? (
        <p className="muted">Cargando…</p>
      ) : items.length === 0 ? (
        <p className="muted">No hay nada acá.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr><th>Alumno/a</th><th>Ejercicio</th><th>Estado</th><th>Revisión</th><th>Entregas</th><th>Última actividad</th><th /></tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.alumno_id + i.ejercicio}>
                <td>{i.nombre}<div className="muted small">{i.email}</div></td>
                <td>{i.titulo}<div className="muted small">{i.unidad}</div></td>
                <td><span className={'estado ' + i.estado}>{ESTADO_TXT[i.estado]}</span></td>
                <td>{i.revision && <span className={'flag ' + i.revision}>{REVISION_TXT[i.revision]}</span>}</td>
                <td>{i.entregas}</td>
                <td>{fecha(i.actualizado)}</td>
                <td><Link to={`/staff/alumno/${i.alumno_id}/ejercicio/${i.ejercicio}`}>Revisar →</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
