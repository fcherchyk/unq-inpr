import { useState } from 'react';
import { fecha } from '../api.ts';
import { Markdown } from './Markdown.tsx';

export interface Respuesta {
  id: number;
  texto: string;
  creado: string;
  autor: string;
  /** written by the student whose work it is (otherwise, by staff) */
  esAlumno: boolean;
}

export interface Comentario {
  id: number;
  tipo: 'linea' | 'bloque' | 'ejercicio';
  linea_desde: number | null;
  linea_hasta: number | null;
  texto: string;
  creado: string;
  autor: string;
  entrega_id: number | null;
  /** written before the student's latest review request: it belongs to an earlier round */
  historico: boolean;
  respuestas: Respuesta[];
}

/** saves a reply; rejects with the error to show */
export type Responder = (comentarioId: number, texto: string) => Promise<void>;

const donde = (c: Comentario) =>
  c.tipo === 'ejercicio' ? 'sobre el ejercicio' : c.linea_desde === c.linea_hasta ? `línea ${c.linea_desde}` : `líneas ${c.linea_desde}–${c.linea_hasta}`;

function Item({ c, onResponder }: { c: Comentario; onResponder?: Responder }) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const enviar = async () => {
    if (!onResponder || !texto.trim()) return;
    setEnviando(true);
    setError('');
    try {
      await onResponder(c.id, texto.trim());
      setTexto('');
      setAbierto(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <div className={'comentario' + (c.historico ? ' historico' : '')}>
      <div className="meta">{c.autor} · {fecha(c.creado)} · {donde(c)}</div>
      <Markdown texto={c.texto} />
      {(c.respuestas ?? []).map((r) => (
        <div key={r.id} className={'respuesta' + (r.esAlumno ? ' del-alumno' : '')}>
          <div className="meta">{r.autor} · {fecha(r.creado)}</div>
          <Markdown texto={r.texto} />
        </div>
      ))}
      {onResponder && !abierto && (
        <button className="link responder" onClick={() => setAbierto(true)}>Responder</button>
      )}
      {onResponder && abierto && (
        <div className="responder-caja">
          <textarea rows={3} autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribí tu respuesta (admite Markdown)…" aria-label="Respuesta" />
          <div className="fila">
            <button className="primary" onClick={enviar} disabled={!texto.trim() || enviando}>{enviando ? 'Enviando…' : 'Responder'}</button>
            <button className="link" onClick={() => { setAbierto(false); setError(''); }}>Cancelar</button>
          </div>
          {error && <p className="error small">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** Current comments first; the ones from earlier review rounds below, muted. */
export function ListaComentarios({ comentarios, onResponder }: { comentarios: Comentario[]; onResponder?: Responder }) {
  const vigentes = comentarios.filter((c) => !c.historico);
  const viejos = comentarios.filter((c) => c.historico);
  return (
    <div className="comentarios">
      {vigentes.length === 0 && <p className="muted small">No hay comentarios vigentes.</p>}
      {vigentes.map((c) => <Item key={c.id} c={c} onResponder={onResponder} />)}
      {viejos.length > 0 && (
        <>
          <h4 className="comentarios-viejos">Comentarios anteriores <span className="muted small">(de revisiones previas)</span></h4>
          {viejos.map((c) => <Item key={c.id} c={c} onResponder={onResponder} />)}
        </>
      )}
    </div>
  );
}
