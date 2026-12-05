import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ROL_TXT, fecha, get, type Rol } from '../api.ts';

interface Persona {
  id: number; nombre: string; perfiles: Rol[]; activo: boolean;
  aprobados: number; comentados: number; rehacer: number; desmarcados: number;
  comentarios: number; respuestas: number; alumnos: number; ejerciciosRevisados: number;
  primerasRespuestas: number; medianaHoras: number | null; ultima: string | null;
}
interface Resp { dias: number; pendientes: number; pendienteMasViejo: string | null; personas: Persona[] }

const PERIODOS = [{ v: '7', txt: '7 días' }, { v: '30', txt: '30 días' }, { v: '0', txt: 'Todo' }];
const horas = (h: number | null) => (h === null ? '' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)} h` : `${(h / 24).toFixed(1)} días`);
const MARCAS = [
  { k: 'aprobados', txt: 'Revisado OK', clase: 'seg-ok' },
  { k: 'comentados', txt: 'Comentado', clase: 'seg-comentado' },
  { k: 'rehacer', txt: 'Rehacer', clase: 'seg-fallidos' },
] as const;

/** Admin: what each ayudante / docente did on students' work. */
export function Equipo() {
  const [d, setD] = useState<Resp | null>(null);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const dias = params.get('dias') ?? '30';
  useEffect(() => {
    get<Resp>(`/api/admin/staff?dias=${dias}`).then(setD).catch((e) => setError(e.message));
  }, [dias]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Cargando…</p>;
  const total = (p: Persona) => p.aprobados + p.comentados + p.rehacer;
  const personas = [...d.personas].sort((a, b) => total(b) + b.comentarios + b.respuestas - (total(a) + a.comentarios + a.respuestas) || a.nombre.localeCompare(b.nombre));
  const max = Math.max(1, ...personas.map(total));
  const sum = (k: keyof Persona) => personas.reduce((s, p) => s + (p[k] as number), 0);
  const sinActividad = personas.filter((p) => total(p) + p.comentarios + p.respuestas === 0);

  return (
    <div className="tablero">
      <div className="fila-titulo">
        <h1>Equipo docente</h1>
        <div className="segmentado" role="group" aria-label="Período">
          {PERIODOS.map((p) => (
            <button key={p.v} className={dias === p.v ? 'activo' : ''} aria-pressed={dias === p.v} onClick={() => setParams({ dias: p.v })}>{p.txt}</button>
          ))}
        </div>
      </div>

      <div className="tiles">
        <div className="tile"><div className="valor">{sum('aprobados') + sum('comentados') + sum('rehacer')}</div><div className="rotulo">revisiones marcadas</div></div>
        <div className="tile"><div className="valor">{sum('comentarios')}</div><div className="rotulo">comentarios</div></div>
        <div className="tile"><div className="valor">{sum('respuestas')}</div><div className="rotulo">respuestas</div></div>
        <div className="tile">
          <div className="valor">{d.pendientes}</div>
          <div className="rotulo">pedidos esperando ahora{d.pendienteMasViejo && <><br />el más viejo: {fecha(d.pendienteMasViejo)}</>}</div>
        </div>
      </div>

      <div className="card">
        <div className="leyenda small">
          {MARCAS.map((g) => <span key={g.k}><i className={g.clase} /> {g.txt}</span>)}
        </div>
        <div className="scroll-x">
          <table className="tabla equipo">
            <thead>
              <tr>
                <th>Persona</th>
                <th className="col-barra">Revisiones marcadas</th>
                <th>Comentarios</th>
                <th>Respuestas</th>
                <th title="Alumnos distintos con algo marcado o comentado">Alumnos</th>
                <th title="Ejercicios de alumnos distintos que marcó o comentó">Ejercicios</th>
                <th title="Mediana del tiempo entre que un alumno pide revisión y esta persona la marca, cuando fue la primera en hacerlo">Tarda en responder</th>
                <th>Última actividad</th>
              </tr>
            </thead>
            <tbody>
              {personas.map((p) => (
                <tr key={p.id} className={p.activo ? '' : 'inactivo'}>
                  <td>
                    {p.nombre}
                    <div className="muted small">{p.perfiles.map((r) => ROL_TXT[r]).join(', ')}{!p.activo && ' · dado de baja'}</div>
                  </td>
                  <td className="col-barra">
                    <span className="apilada corta" style={{ width: `${(total(p) / max) * 100}%` }} title={MARCAS.map((g) => `${g.txt}: ${p[g.k]}`).join(' · ')}>
                      {MARCAS.map((g) => p[g.k] > 0 && <span key={g.k} className={g.clase} style={{ flexGrow: p[g.k] }} />)}
                    </span>
                    {total(p) > 0 && <div className="muted small">{total(p)}: {p.aprobados} OK · {p.comentados} comentado · {p.rehacer} rehacer</div>}
                  </td>
                  <td className="num">{p.comentarios || ''}</td>
                  <td className="num">{p.respuestas || ''}</td>
                  <td className="num">{p.alumnos || ''}</td>
                  <td className="num">{p.ejerciciosRevisados || ''}</td>
                  <td className="num" title={p.primerasRespuestas ? `sobre ${p.primerasRespuestas} pedidos` : ''}>{horas(p.medianaHoras)}</td>
                  <td>{p.ultima ? fecha(p.ultima) : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sinActividad.length > 0 && (
          <p className="muted small">Sin actividad en el período: {sinActividad.map((p) => p.nombre).join(', ')}.</p>
        )}
      </div>
    </div>
  );
}
