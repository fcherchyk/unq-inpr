import { fecha } from '../api.ts';
import { Markdown } from './Markdown.tsx';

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
}

const donde = (c: Comentario) =>
  c.tipo === 'ejercicio' ? 'sobre el ejercicio' : c.linea_desde === c.linea_hasta ? `línea ${c.linea_desde}` : `líneas ${c.linea_desde}–${c.linea_hasta}`;

function Item({ c }: { c: Comentario }) {
  return (
    <div className={'comentario' + (c.historico ? ' historico' : '')}>
      <div className="meta">{c.autor} · {fecha(c.creado)} · {donde(c)}</div>
      <Markdown texto={c.texto} />
    </div>
  );
}

/** Current comments first; the ones from earlier review rounds below, muted. */
export function ListaComentarios({ comentarios }: { comentarios: Comentario[] }) {
  const vigentes = comentarios.filter((c) => !c.historico);
  const viejos = comentarios.filter((c) => c.historico);
  return (
    <div className="comentarios">
      {vigentes.length === 0 && <p className="muted small">No hay comentarios vigentes.</p>}
      {vigentes.map((c) => <Item key={c.id} c={c} />)}
      {viejos.length > 0 && (
        <>
          <h4 className="comentarios-viejos">Comentarios anteriores <span className="muted small">(de revisiones previas)</span></h4>
          {viejos.map((c) => <Item key={c.id} c={c} />)}
        </>
      )}
    </div>
  );
}
