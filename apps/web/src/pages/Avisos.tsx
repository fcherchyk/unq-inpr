import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fecha, get, post, put, type Aviso } from '../api.ts';

const ICONO: Record<Aviso['tipo'], string> = { comentario: '💬', respuesta: '↩️', revision: '📋', compartido: '📎', vivo: '🔴' };

export function Avisos() {
  const [d, setD] = useState<{ avisos: Aviso[]; mail: boolean; tieneEmail: boolean } | null>(null);
  const [error, setError] = useState('');
  const nav = useNavigate();
  const cargar = () => get('/api/avisos').then(setD).catch((e) => setError(e.message));
  useEffect(() => {
    cargar();
  }, []);
  const avisar = () => window.dispatchEvent(new Event('avisos-leidos'));

  const abrir = async (a: Aviso) => {
    if (!a.leido) await post('/api/avisos/leidos', { ids: [a.id] }).catch(() => {});
    avisar();
    nav(a.link);
  };
  const todos = async () => {
    await post('/api/avisos/leidos', {});
    avisar();
    cargar();
  };
  const mail = async (activo: boolean) => {
    try {
      await put('/api/avisos/mail', { activo });
      setD((p) => (p ? { ...p, mail: activo } : p));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Cargando…</p>;
  const sinLeer = d.avisos.filter((a) => !a.leido).length;
  return (
    <div className="avisos-pagina">
      <div className="fila-titulo">
        <h2>Avisos</h2>
        {sinLeer > 0 && <button onClick={todos}>Marcar todo como leído</button>}
      </div>
      {d.avisos.length === 0 ? (
        <p className="muted">Todavía no hay avisos. Acá aparecen los comentarios, las respuestas y las revisiones de tus ejercicios.</p>
      ) : (
        <ul className="avisos">
          {d.avisos.map((a) => (
            <li key={a.id} className={a.leido ? 'leido' : 'nuevo'}>
              <button className="aviso-item" onClick={() => abrir(a)}>
                <span className="icono" aria-hidden>{ICONO[a.tipo]}</span>
                <span className="texto">{a.texto}</span>
                <span className="cuando muted small">{fecha(a.creado)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="card avisos-mail">
        <label>
          <input type="checkbox" checked={d.mail} disabled={!d.tieneEmail} onChange={(e) => mail(e.target.checked)} /> Recibir también estos avisos por mail
        </label>
        <p className="muted small">
          {d.tieneEmail
            ? 'Como mucho un mail por ejercicio mientras no lo hayas abierto: una revisión con muchos comentarios llega en un solo mail.'
            : 'Tu cuenta no tiene email, así que los avisos solo aparecen acá.'}
        </p>
      </div>
    </div>
  );
}
