import { useEffect, useState } from 'react';
import { get } from '../api.ts';

export interface Elegidos { usuarios: number[]; cursos: number[] }
interface Opciones { cursos: { id: number; nombre: string }[]; usuarios: { id: number; nombre: string; staff: boolean }[] }

/** Picks courses and/or people to share with or invite (only those the server allows for this user). */
export function ElegirDestinos({ valor, onChange }: { valor: Elegidos; onChange: (e: Elegidos) => void }) {
  const [op, setOp] = useState<Opciones | null>(null);
  const [filtro, setFiltro] = useState('');
  useEffect(() => {
    get<Opciones>('/api/destinos').then(setOp).catch(() => setOp({ cursos: [], usuarios: [] }));
  }, []);
  if (!op) return <p className="muted small">Cargando…</p>;
  const alternar = (k: keyof Elegidos, id: number) =>
    onChange({ ...valor, [k]: valor[k].includes(id) ? valor[k].filter((x) => x !== id) : [...valor[k], id] });
  const f = filtro.trim().toLowerCase();
  const personas = op.usuarios.filter((u) => !f || u.nombre.toLowerCase().includes(f));
  return (
    <div className="destinos">
      {op.cursos.length > 0 && (
        <fieldset>
          <legend>Cursos</legend>
          {op.cursos.map((c) => (
            <label key={c.id} className="opcion">
              <input type="checkbox" checked={valor.cursos.includes(c.id)} onChange={() => alternar('cursos', c.id)} /> {c.nombre}
            </label>
          ))}
        </fieldset>
      )}
      <fieldset>
        <legend>Personas {valor.usuarios.length > 0 && <span className="muted">({valor.usuarios.length} elegida{valor.usuarios.length > 1 ? 's' : ''})</span>}</legend>
        <input type="search" placeholder="Buscar por nombre" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Buscar personas" />
        <div className="lista-personas">
          {personas.map((u) => (
            <label key={u.id} className="opcion">
              <input type="checkbox" checked={valor.usuarios.includes(u.id)} onChange={() => alternar('usuarios', u.id)} /> {u.nombre}
              {u.staff && <span className="tag gris">docente</span>}
            </label>
          ))}
          {!personas.length && <p className="muted small">Nadie con ese nombre.</p>}
        </div>
      </fieldset>
    </div>
  );
}

export const algunoElegido = (e: Elegidos) => e.usuarios.length + e.cursos.length > 0;
