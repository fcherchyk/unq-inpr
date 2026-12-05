import type { CheckResult } from '@pg/lang-core';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ESTADO_TXT, REVISION_TXT, fecha, get, post, type Estado, type Revision as Rev } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Editor, type Resaltado } from '../components/Editor.tsx';
import { Markdown } from '../components/Markdown.tsx';
import { soloCodigo } from '../bloques/serial.ts';
import { ListaComentarios, type Comentario } from '../components/Comentarios.tsx';
import { Resultados } from './Ejercicio.tsx';

interface Entrega { id: number; codigo: string; aprobada: boolean; resultado: CheckResult; creado: string }
interface Detalle {
  alumno: { id: number; nombre: string; email: string };
  ejercicio: { slug: string; titulo: string; enunciado: string; hints?: string[] };
  unidad?: string;
  progreso: { estado: Estado; revision: Rev | null; entregas: number; actualizado: string } | null;
  entregas: Entrega[];
  comentarios: Comentario[];
  historial: { revision: Rev | null; creado: string; por: string }[];
  borrador: { codigo: string; actualizado: string } | null;
  pistas: { pista: number; vista: string }[];
}

export function Revision() {
  const { alumno = '', slug = '' } = useParams();
  const { usuario } = useAuth();
  const [d, setD] = useState<Detalle | null>(null);
  const [error, setError] = useState('');
  const [entregaSel, setEntregaSel] = useState<number | 'borrador' | null>(null);
  const [lineas, setLineas] = useState<[number, number]>([1, 1]);
  const [tipo, setTipo] = useState<'linea' | 'bloque' | 'ejercicio'>('linea');
  const [texto, setTexto] = useState('');
  const [msg, setMsg] = useState('');
  const docente = usuario?.rol === 'docente' || usuario?.rol === 'admin';

  const cargar = () =>
    get<Detalle>(`/api/staff/alumnos/${alumno}/ejercicios/${slug}`)
      .then((r) => {
        setD(r);
        window.dispatchEvent(new Event('avisos-leidos'));
        setEntregaSel((s) => s ?? r.entregas[0]?.id ?? (r.borrador ? 'borrador' : null));
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    cargar();
  }, [alumno, slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const entrega = d?.entregas.find((e) => e.id === entregaSel);
  // blocks solutions carry the blocks in a trailing comment: reviewers see (and comment on) the code
  const codigo = soloCodigo(entregaSel === 'borrador' ? d?.borrador?.codigo ?? '' : entrega?.codigo ?? '');
  const resaltar = useMemo<Resaltado[]>(() => {
    const out: Resaltado[] = (d?.comentarios ?? [])
      .filter((c) => c.linea_desde && (entregaSel === 'borrador' ? !c.historico : c.entrega_id === entregaSel))
      .map((c) => ({ desde: c.linea_desde!, hasta: c.linea_hasta ?? c.linea_desde!, clase: 'cm-comentario' }));
    if (tipo !== 'ejercicio') out.push({ desde: lineas[0], hasta: tipo === 'linea' ? lineas[0] : lineas[1], clase: 'cm-seleccion' });
    return out;
  }, [d?.comentarios, entregaSel, lineas, tipo]);

  const comentar = async () => {
    if (!d || !texto.trim()) return;
    try {
      await post('/api/staff/comentarios', {
        alumnoId: d.alumno.id, ejercicio: d.ejercicio.slug, tipo, texto,
        lineaDesde: tipo === 'ejercicio' ? undefined : lineas[0], lineaHasta: tipo === 'bloque' ? lineas[1] : undefined,
        entregaId: typeof entregaSel === 'number' ? entregaSel : undefined,
      });
      setTexto('');
      setMsg('Comentario guardado.');
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const marcar = async (revision: Rev | null) => {
    if (!d) return;
    try {
      await post('/api/staff/revision', { alumnoId: d.alumno.id, ejercicio: d.ejercicio.slug, revision });
      setMsg(revision ? `Marcado como "${REVISION_TXT[revision]}".` : 'Se quitó la marca.');
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Cargando…</p>;
  const p = d.progreso;
  const conEntrega = p && p.estado !== 'en_progreso';

  return (
    <div className="revision">
      <div className="ej-head">
        <Link to="/staff/bandeja">← Bandeja</Link>
        <h1>{d.ejercicio.titulo}</h1>
        <span className="muted">{d.unidad}</span>
        <span>· <b>{d.alumno.nombre}</b> <span className="muted">{d.alumno.email}</span></span>
        {p && <span className={'estado ' + p.estado}>{ESTADO_TXT[p.estado]}</span>}
        {p?.revision && <span className={'flag ' + p.revision}>{REVISION_TXT[p.revision]}</span>}
      </div>
      <div className="rev-grid">
        <section>
          <div className="toolbar">
            <label>
              Código:{' '}
              <select value={String(entregaSel ?? '')} onChange={(e) => setEntregaSel(e.target.value === 'borrador' ? 'borrador' : Number(e.target.value))}>
                {d.entregas.map((e, i) => (
                  <option key={e.id} value={e.id}>
                    Entrega {d.entregas.length - i} · {fecha(e.creado)} · {e.aprobada ? '✓ aprobada' : '✗ no aprobada'}
                  </option>
                ))}
                {d.borrador && <option value="borrador">Borrador actual · {fecha(d.borrador.actualizado)}</option>}
              </select>
            </label>
          </div>
          <Editor valor={codigo} soloLectura resaltar={resaltar} onSeleccion={(a, b) => setLineas([a, b])} alto="420px" />
          {entrega && (
            <div className="panel">
              <h3>Resultado de la corrección automática</h3>
              <Resultados r={entrega.resultado} />
            </div>
          )}
          <details>
            <summary>Enunciado</summary>
            <Markdown texto={d.ejercicio.enunciado} />
          </details>
        </section>
        <aside>
          <div className="card">
            <h3>Marcar</h3>
            {!conEntrega && <p className="muted small">Todavía no hay una entrega con tests.</p>}
            <div className="botones">
              <button disabled={!conEntrega} onClick={() => marcar('reviewed_ok')}>✓ Revisado OK</button>
              <button disabled={!conEntrega} onClick={() => marcar('commented')}>💬 Comentado</button>
              {docente && <button disabled={!conEntrega} className="peligro" onClick={() => marcar('rework')}>↺ Rehacer</button>}
              {docente && p?.revision && <button disabled={!conEntrega} onClick={() => marcar(null)}>Quitar marca</button>}
            </div>
            {!docente && <p className="muted small">"Rehacer" solo lo puede marcar un docente.</p>}
          </div>
          <div className="card">
            <h3>Comentar</h3>
            <div className="radios">
              {(['linea', 'bloque', 'ejercicio'] as const).map((t) => (
                <label key={t}><input type="radio" checked={tipo === t} onChange={() => setTipo(t)} /> {t === 'linea' ? 'Línea' : t === 'bloque' ? 'Bloque' : 'Ejercicio'}</label>
              ))}
            </div>
            {tipo !== 'ejercicio' && (
              <p className="muted small">
                {tipo === 'linea' ? `Línea ${lineas[0]}` : `Líneas ${lineas[0]}–${lineas[1]}`} (seleccioná en el código para cambiarla)
              </p>
            )}
            <textarea rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribí el comentario (admite Markdown)…" />
            <button className="primary" onClick={comentar} disabled={!texto.trim()}>Guardar comentario</button>
          </div>
          {msg && <p className="aviso">{msg}</p>}
          <div className="card">
            <h3>Comentarios</h3>
            {d.comentarios.length === 0 ? <p className="muted small">Sin comentarios.</p> : <ListaComentarios comentarios={d.comentarios} onResponder={async (id, t) => { await post(`/api/comentarios/${id}/respuestas`, { texto: t }); await cargar(); }} />}
          </div>
          {d.ejercicio.hints?.length ? (
            <div className="card">
              <h3>Pistas</h3>
              {d.pistas.length === 0 ? (
                <p className="muted small">No vio ninguna de las {d.ejercicio.hints.length} pistas.</p>
              ) : (
                <>
                  <p className="small">Vio {d.pistas.length} de {d.ejercicio.hints.length} pistas.</p>
                  <ul className="small">{d.pistas.map((p) => <li key={p.pista}>Pista {p.pista} · {fecha(p.vista)}</li>)}</ul>
                </>
              )}
            </div>
          ) : null}
          <div className="card">
            <h3>Historial</h3>
            <ul className="small">
              {d.historial.map((h, i) => <li key={i}>{fecha(h.creado)} · {h.por}: {h.revision ? REVISION_TXT[h.revision] : 'sin marca'}</li>)}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
