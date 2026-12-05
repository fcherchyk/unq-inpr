import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, del, fecha, get, post, put } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { ElegirDestinos, algunoElegido, type Elegidos } from '../components/Destinos.tsx';
import { Markdown } from '../components/Markdown.tsx';
import { VistaCodigo } from '../components/VistaCodigo.tsx';
import type { EjercicioData } from './Ejercicio.tsx';

// ───────────── text pages (bienvenida, accesos, reglamento, novedades) ─────────────

export function Pagina() {
  const { slug = '' } = useParams();
  const { usuario } = useAuth();
  const [p, setP] = useState<{ titulo: string; texto: string; actualizado: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setP(null);
    get(`/api/paginas/${slug}`).then(setP).catch((e) => setError(e.message));
  }, [slug]);
  if (error) return <p className="error">{error}</p>;
  if (!p) return <p className="muted">Cargando…</p>;
  return (
    <article className="pagina">
      <Link to="/">← Guía</Link>
      <h1>{p.titulo}</h1>
      {p.texto.trim() ? <Markdown texto={p.texto} /> : <p className="muted">Todavía no hay nada escrito acá.</p>}
      <p className="muted small">
        Actualizado: {fecha(p.actualizado)}
        {usuario?.rol === 'admin' && <> · <Link to="/admin?tab=paginas">Editar</Link></>}
      </p>
    </article>
  );
}

/** buttons to the course pages, at the top of the guide (only the ones with text; all of them for the admin) */
export function BotonesPaginas() {
  const { usuario } = useAuth();
  const [ps, setPs] = useState<{ slug: string; titulo: string; vacia: boolean }[]>([]);
  useEffect(() => {
    get<{ paginas: typeof ps }>('/api/paginas').then((r) => setPs(r.paginas.filter((p) => p.slug !== 'novedades'))).catch(() => {});
  }, []);
  const visibles = ps.filter((p) => !p.vacia || usuario?.rol === 'admin');
  if (!visibles.length) return null;
  return (
    <nav className="botones-paginas" aria-label="Información de la cursada">
      {visibles.map((p) => (
        <Link key={p.slug} to={`/pagina/${p.slug}`} className={'boton-pagina' + (p.vacia ? ' vacia' : '')} title={p.vacia ? 'Vacía: los alumnos no la ven hasta que tenga texto' : undefined}>
          {p.titulo}
        </Link>
      ))}
    </nav>
  );
}

// ───────────── shared solutions ─────────────

/** "Compartir" panel of the exercise screen: a read-only copy of the current code for the chosen people/courses */
export function Compartir({ slug, codigo, onCerrar }: { slug: string; codigo: string; onCerrar: () => void }) {
  const [el, setEl] = useState<Elegidos>({ usuarios: [], cursos: [] });
  const [msg, setMsg] = useState('');
  const [enviando, setEnviando] = useState(false);
  const compartir = async () => {
    setEnviando(true);
    try {
      const r = await post<{ id: number; personas: number }>(`/api/ejercicios/${slug}/compartir`, { codigo, ...el });
      setMsg(`Listo: lo ${r.personas === 1 ? 've 1 persona' : `ven ${r.personas} personas`} (solo lectura). Si después cambiás tu código, compartilo de nuevo.`);
      setEl({ usuarios: [], cursos: [] });
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <div className="panel-compartir card">
      <h3>Compartir mi resolución</h3>
      <p className="muted small">Se comparte una copia de cómo está tu código ahora. Quienes elijas lo ven debajo del ejercicio en la guía, sin poder cambiarlo.</p>
      <ElegirDestinos valor={el} onChange={setEl} />
      {msg && <p className="aviso small">{msg}</p>}
      <div className="acciones">
        <button className="primary" onClick={compartir} disabled={!algunoElegido(el) || enviando || !codigo.trim()}>Compartir</button>
        <button onClick={onCerrar}>Cerrar</button>
      </div>
    </div>
  );
}

interface Compartido { id: number; autor: string; propio: boolean; creado: string; codigo: string; con: string[]; ejercicio: EjercicioData }

export function VerCompartido() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [c, setC] = useState<Compartido | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    get<Compartido>(`/api/compartidos/${id}`).then(setC).catch((e) => setError(e.message));
  }, [id]);
  if (error) return <p className="error">{error}</p>;
  if (!c) return <p className="muted">Cargando…</p>;
  const dejar = async () => {
    if (!confirm('¿Dejar de compartir esta resolución? Quienes la veían ya no van a poder abrirla.')) return;
    await del(`/api/compartidos/${c.id}`);
    nav('/');
  };
  return (
    <div className="compartido">
      <Link to={`/ejercicio/${c.ejercicio.slug}`}>← {c.ejercicio.titulo}</Link>
      <h1>Resolución de {c.propio ? 'vos' : c.autor}</h1>
      <p className="muted">
        «{c.ejercicio.titulo}» · compartida el {fecha(c.creado)} con {c.con.join(', ')} · <b>solo lectura</b>
        {c.propio && <> · <button className="link peligro" onClick={dejar}>Dejar de compartir</button></>}
      </p>
      <details className="enunciado-plegado">
        <summary>Enunciado</summary>
        <Markdown texto={c.ejercicio.enunciado} />
      </details>
      <VistaCodigo ejercicio={c.ejercicio} codigo={c.codigo} soloLectura />
    </div>
  );
}

// ───────────── live class ─────────────

/** "Clase en vivo" panel of the exercise screen (staff): invite a course and/or students and open the class */
export function EmpezarVivo({ slug, codigo, onCerrar }: { slug: string; codigo: string; onCerrar: () => void }) {
  const nav = useNavigate();
  const [el, setEl] = useState<Elegidos>({ usuarios: [], cursos: [] });
  const [msg, setMsg] = useState('');
  const empezar = async () => {
    try {
      const r = await post<{ id: number }>('/api/vivo', { ejercicio: slug, codigo, ...el });
      nav(`/vivo/${r.id}`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="panel-compartir card">
      <h3>Clase en vivo</h3>
      <p className="muted small">Quienes invites ven tu editor en tiempo real. Podés pasarle el control a cualquiera de los presentes para que escriba, y retomarlo cuando quieras.</p>
      <ElegirDestinos valor={el} onChange={setEl} />
      {msg && <p className="error small">{msg}</p>}
      <div className="acciones">
        <button className="primary" onClick={empezar} disabled={!algunoElegido(el)}>Empezar la clase</button>
        <button onClick={onCerrar}>Cerrar</button>
      </div>
    </div>
  );
}

interface EstadoVivo {
  id: number; activa: boolean; version: number;
  docente: { id: number; nombre: string }; control: { id: number; nombre: string } | null;
  presentes: { id: number; nombre: string }[];
  codigo?: string; ejercicio?: EjercicioData | null;
}

/** how often everyone asks for the class state, and how long the editor waits before sending what was typed */
const CADA_MS = 1000;
const ENVIAR_MS = 300;

export function Vivo() {
  const { id = '' } = useParams();
  const { usuario } = useAuth();
  const [st, setSt] = useState<EstadoVivo | null>(null);
  const [ej, setEj] = useState<EjercicioData | null>(null);
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [invitar, setInvitar] = useState(false);
  const [el, setEl] = useState<Elegidos>({ usuarios: [], cursos: [] });
  const [msg, setMsg] = useState('');
  const version = useRef<number | null>(null);
  /** what this user typed and has not been confirmed by the server yet */
  const pendiente = useRef<string | null>(null);
  const tEnvio = useRef(0);
  const tengoControl = !!st?.activa && st.control?.id === usuario?.id;
  const soyDocente = st?.docente.id === usuario?.id;
  const control = useRef(tengoControl);
  control.current = tengoControl;

  useEffect(() => {
    let vivo = true;
    let t = 0;
    const pedir = async () => {
      try {
        const q = version.current === null ? '' : `?v=${version.current}`;
        const r = await get<EstadoVivo>(`/api/vivo/${id}${q}`);
        if (!vivo) return;
        setSt(r);
        if (r.ejercicio) setEj(r.ejercicio);
        // while this user holds the control, their own editor is the source of truth
        if (r.codigo !== undefined) {
          const yoEscribo = control.current && r.control?.id === usuario?.id;
          if (!yoEscribo || version.current === null) setCodigo(r.codigo);
        }
        version.current = r.version;
        setError('');
        if (r.activa) t = window.setTimeout(pedir, CADA_MS);
      } catch (e) {
        if (!vivo) return;
        setError(e instanceof ApiError && e.status === 404 ? e.message : 'Se cortó la conexión: reintentando…');
        if (!(e instanceof ApiError && e.status === 404)) t = window.setTimeout(pedir, CADA_MS * 3);
      }
    };
    pedir();
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [id, usuario?.id]);

  const enviar = async () => {
    const c = pendiente.current;
    if (c === null) return;
    try {
      const r = await put<{ version: number }>(`/api/vivo/${id}/codigo`, { codigo: c });
      if (pendiente.current === c) pendiente.current = null;
      version.current = r.version;
    } catch (e) {
      pendiente.current = null;
      setMsg((e as Error).message);
    }
  };
  const alEditar = (c: string) => {
    if (!control.current) return;
    setCodigo(c);
    pendiente.current = c;
    clearTimeout(tEnvio.current);
    tEnvio.current = window.setTimeout(enviar, ENVIAR_MS);
  };
  const pasar = async (usuarioId: number) => {
    // what the current holder typed goes out before the control changes hands
    if (pendiente.current !== null) {
      clearTimeout(tEnvio.current);
      await enviar();
    }
    try {
      await post(`/api/vivo/${id}/control`, { usuario: usuarioId });
      version.current = null; // ask for the code again
      setMsg('');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const terminar = async () => {
    if (!confirm('¿Terminar la clase en vivo? Los invitados dejan de verla.')) return;
    if (pendiente.current !== null) await enviar();
    await post(`/api/vivo/${id}/terminar`);
    setSt((s) => (s ? { ...s, activa: false, control: null } : s));
  };
  const mandarInvitaciones = async () => {
    try {
      const r = await post<{ personas: number }>(`/api/vivo/${id}/invitar`, el);
      setMsg(`Invitaste a ${r.personas} persona${r.personas === 1 ? '' : 's'} más.`);
      setEl({ usuarios: [], cursos: [] });
      setInvitar(false);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  if (!st) return error ? <p className="error">{error}</p> : <p className="muted">Entrando a la clase…</p>;
  return (
    <div className="vivo">
      <header className="vivo-head">
        <h1>
          {st.activa ? <span className="en-vivo">● En vivo</span> : <span className="tag gris">Terminada</span>} {ej?.titulo ?? 'Clase'}
        </h1>
        <p className="muted">
          Da la clase: <b>{soyDocente ? 'vos' : st.docente.nombre}</b>
          {st.activa && (
            <>
              {' '}· Escribe: <b className="quien-escribe">{st.control ? (st.control.id === usuario?.id ? 'vos' : st.control.nombre) : 'nadie'}</b>
            </>
          )}
          {ej && <> · <Link to={`/ejercicio/${ej.slug}`}>abrir el ejercicio</Link></>}
        </p>
      </header>
      {error && <p className="aviso small">{error}</p>}
      {msg && <p className="aviso small">{msg}</p>}
      {st.activa && tengoControl && !soyDocente && (
        <p className="aviso small">
          Tenés el control: lo que escribas lo ven todos. <button className="link" onClick={() => pasar(st.docente.id)}>Devolver el control</button>
        </p>
      )}
      <div className="vivo-cuerpo">
        <div className="vivo-editor">
          {ej && (
            <details className="enunciado-plegado">
              <summary>Enunciado</summary>
              <Markdown texto={ej.enunciado} />
            </details>
          )}
          {ej ? <VistaCodigo ejercicio={ej} codigo={codigo} soloLectura={!tengoControl} onChange={alEditar} /> : <p className="muted">El ejercicio ya no existe.</p>}
        </div>
        <aside className="vivo-lado card">
          <h3>Presentes ({st.presentes.length})</h3>
          <ul className="presentes">
            {st.presentes.map((p) => (
              <li key={p.id}>
                <span>
                  {p.nombre}
                  {p.id === st.docente.id && <span className="tag gris">docente</span>}
                  {st.control?.id === p.id && <span className="tag">escribe</span>}
                </span>
                {soyDocente && st.activa && st.control?.id !== p.id && (
                  <button className="link small" onClick={() => pasar(p.id)}>{p.id === usuario?.id ? 'Retomar el control' : 'Darle el control'}</button>
                )}
              </li>
            ))}
          </ul>
          {soyDocente && st.activa && (
            <>
              {invitar ? (
                <>
                  <ElegirDestinos valor={el} onChange={setEl} />
                  <div className="acciones">
                    <button className="primary" onClick={mandarInvitaciones} disabled={!algunoElegido(el)}>Invitar</button>
                    <button onClick={() => setInvitar(false)}>Cancelar</button>
                  </div>
                </>
              ) : (
                <button onClick={() => setInvitar(true)}>Invitar a más personas</button>
              )}
              <button className="peligro terminar" onClick={terminar}>Terminar la clase</button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
