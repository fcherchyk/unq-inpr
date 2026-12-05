import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Markdown } from '../components/Markdown.tsx';
import { ROL_TXT, del, fecha, get, post, put, type Rol } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { FiltroCurso, type Curso } from '../components/FiltroCurso.tsx';

const ROLES: Rol[] = ['alumno', 'ayudante', 'docente', 'admin'];

interface U { id: number; email: string | null; usuario: string | null; nombre: string; perfiles: Rol[]; cursos: number[]; activo: boolean; password_temporal: boolean; password_expira: string | null; sin_password: boolean }
/** temporary passwords to hand over in person, when the server has no mail configured */
type Acceso = { email: string; password: string };
interface H { slug: string; nombre: string; descripcion: string; habilita: string[]; habilitada: boolean; siempre?: boolean; unidades: number[] }

export function Admin() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'usuarios' | 'cursos' | 'herramientas' | 'paginas' | 'contenido'>(params.get('tab') === 'paginas' ? 'paginas' : 'usuarios');
  return (
    <div>
      <h1>Administración</h1>
      <div className="tabs">
        <button className={tab === 'usuarios' ? 'on' : ''} onClick={() => setTab('usuarios')}>Usuarios</button>
        <button className={tab === 'cursos' ? 'on' : ''} onClick={() => setTab('cursos')}>Cursos</button>
        <button className={tab === 'herramientas' ? 'on' : ''} onClick={() => setTab('herramientas')}>Herramientas</button>
        <button className={tab === 'paginas' ? 'on' : ''} onClick={() => setTab('paginas')}>Páginas y novedades</button>
        <button className={tab === 'contenido' ? 'on' : ''} onClick={() => setTab('contenido')}>Contenido</button>
      </div>
      {tab === 'usuarios' && <Usuarios />}
      {tab === 'cursos' && <Cursos />}
      {tab === 'herramientas' && <Herramientas />}
      {tab === 'paginas' && <Paginas />}
      {tab === 'contenido' && <Contenido />}
    </div>
  );
}

function Usuarios() {
  const { usuario: yo } = useAuth();
  const [us, setUs] = useState<U[]>([]);
  const [accesos, setAccesos] = useState<Acceso[]>([]);
  const [csv, setCsv] = useState('');
  const [msg, setMsg] = useState('');
  const [cursos, setCursos] = useState<Curso[]>([]);
  const [filtro, setFiltro] = useState('');
  const cargar = () => {
    get<{ usuarios: U[] }>('/api/admin/usuarios').then((r) => setUs(r.usuarios));
    get<{ cursos: Curso[] }>('/api/cursos').then((r) => setCursos(r.cursos));
  };
  useEffect(() => {
    cargar();
  }, []);
  const nombreCurso = (id: number) => cursos.find((c) => c.id === id)?.nombre ?? '?';
  const cambiarCursos = async (u: U, ids: number[]) => {
    try {
      await put(`/api/admin/usuarios/${u.id}/cursos`, { cursos: ids });
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const visibles = us.filter((u) => !filtro || (filtro === 'sin' ? u.perfiles.includes('alumno') && !u.cursos.length : u.cursos.includes(Number(filtro))));
  const accion = async (u: U, a: 'reenviar' | 'baja' | 'alta') => {
    if (a === 'baja' && !confirm(`¿Dar de baja a ${u.nombre}? No va a poder entrar; su progreso se conserva.`)) return;
    try {
      const r = await post<{ password?: string }>(`/api/admin/usuarios/${u.id}/${a}`);
      if (r.password) {
        setAccesos([{ email: u.email!, password: r.password }]);
        setMsg(`Se generó una contraseña temporal para ${u.nombre}.`);
      } else setMsg(a === 'reenviar' ? `Se envió un acceso nuevo a ${u.email}.` : a === 'baja' ? `${u.nombre} quedó dado de baja.` : `${u.nombre} quedó activo.`);
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const borrar = async (u: U) => {
    const alumno = u.perfiles.includes('alumno');
    if (!confirm(`¿Borrar la cuenta de ${u.nombre} para siempre?${alumno ? ' También se borran su código, entregas y progreso.' : ''} No se puede deshacer. (Para que solo no pueda entrar, usá "Dar de baja".)`)) return;
    try {
      await del(`/api/admin/usuarios/${u.id}`);
      setMsg(`Se borró la cuenta de ${u.nombre}.`);
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const perfil = async (u: U, rol: Rol, quitar: boolean) => {
    try {
      if (quitar) await del(`/api/admin/usuarios/${u.id}/perfiles/${rol}`);
      else await post(`/api/admin/usuarios/${u.id}/perfiles`, { rol });
      setMsg(quitar ? `Se quitó el perfil ${ROL_TXT[rol]} a ${u.nombre}.` : `${u.nombre} ahora también tiene el perfil ${ROL_TXT[rol]}.`);
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const importar = async () => {
    try {
      const r = await post<{ creados: string[]; perfilesAgregados: string[]; existentes: string[]; errores: { linea: number; error: string }[]; accesos: Acceso[] }>('/api/admin/usuarios/importar', { csv });
      setAccesos(r.accesos);
      setMsg(`Creados: ${r.creados.length}. Perfil agregado a usuarios existentes: ${r.perfilesAgregados.length}. Sin cambios: ${r.existentes.length}.` + (r.errores.length ? ' Errores: ' + r.errores.map((e) => `línea ${e.linea}: ${e.error}`).join('; ') : ''));
      if (!r.errores.length) setCsv('');
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <>
      <div className="card">
        <h3>Importar usuarios</h3>
        <p className="muted small">Una línea por persona: <code>email,nombre</code>, <code>email,nombre,rol</code> (alumno, ayudante, docente, admin) o <code>email,nombre,rol,curso</code>. Los cursos que no existen se crean. A cada usuario nuevo le llega por mail una contraseña temporal que vale 14 días. Si el email ya existe, se le agrega el perfil.</p>
        <textarea rows={5} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={'email,nombre,rol,curso\nana@ejemplo.com,Ana Pérez,alumno,Comisión 1'} />
        <button className="primary" onClick={importar} disabled={!csv.trim()}>Importar y enviar accesos</button>
      </div>
      {msg && <p className="aviso">{msg}</p>}
      {accesos.length > 0 && (
        <div className="card accesos">
          <h3>Contraseñas temporales</h3>
          <p className="muted small">El servidor no tiene mail configurado (<code>SMTP_URL</code>), así que no le llegó a nadie: pasáselas a cada persona. Valen 14 días y al entrar tienen que elegir una nueva. No se vuelven a mostrar.</p>
          <table className="tabla">
            <tbody>{accesos.map((a) => <tr key={a.email}><td>{a.email}</td><td><code>{a.password}</code></td></tr>)}</tbody>
          </table>
          <button onClick={() => setAccesos([])}>Ya las copié</button>
        </div>
      )}
      <FiltroCurso cursos={cursos} valor={filtro} onCambio={setFiltro} />
      <table className="tabla">
        <thead><tr><th>Nombre</th><th>Usuario / email</th><th>Perfiles</th><th>Cursos</th><th>Acceso</th><th /></tr></thead>
        <tbody>
          {visibles.map((u) => (
            <tr key={u.id} className={u.activo ? '' : 'inactivo'}>
              <td>{u.nombre}</td>
              <td>{u.usuario && <b>{u.usuario}</b>}{u.usuario && u.email && <br />}{u.email && <span className="small">{u.email}</span>}</td>
              <td>
                <div className="chips">
                  {u.perfiles.map((r) => (
                    <span key={r} className="chip">
                      {ROL_TXT[r]}
                      {u.perfiles.length > 1 && <button title={`Quitar perfil ${ROL_TXT[r]}`} onClick={() => perfil(u, r, true)}>×</button>}
                    </span>
                  ))}
                  {u.perfiles.length < ROLES.length && (
                    <select value="" onChange={(e) => e.target.value && perfil(u, e.target.value as Rol, false)} aria-label={`Agregar perfil a ${u.nombre}`}>
                      <option value="">+ perfil</option>
                      {ROLES.filter((r) => !u.perfiles.includes(r)).map((r) => <option key={r} value={r}>{ROL_TXT[r]}</option>)}
                    </select>
                  )}
                </div>
              </td>
              <td>
                {u.perfiles.includes('alumno') ? (
                  <div className="chips">
                    {u.cursos.map((c) => (
                      <span key={c} className="chip">
                        {nombreCurso(c)}
                        <button title={`Sacar de ${nombreCurso(c)}`} onClick={() => cambiarCursos(u, u.cursos.filter((x) => x !== c))}>×</button>
                      </span>
                    ))}
                    {cursos.some((c) => !u.cursos.includes(c.id)) && (
                      <select value="" onChange={(e) => e.target.value && cambiarCursos(u, [...u.cursos, Number(e.target.value)])} aria-label={`Agregar a ${u.nombre} a un curso`}>
                        <option value="">+ curso</option>
                        {cursos.filter((c) => !u.cursos.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                      </select>
                    )}
                  </div>
                ) : <span className="muted small">—</span>}
              </td>
              <td className="small">{!u.activo ? 'Dado de baja' : u.sin_password ? 'Sin contraseña: la elige con "Olvidé mi contraseña"' : u.password_temporal ? `Temporal, vence ${fecha(u.password_expira)}` : 'Activo'}</td>
              <td className="acciones">
                {u.email && <button onClick={() => accion(u, 'reenviar')}>Reenviar acceso</button>}
                {u.id !== yo?.id && (u.activo ? <button className="peligro" onClick={() => accion(u, 'baja')}>Dar de baja</button> : <button onClick={() => accion(u, 'alta')}>Reactivar</button>)}
                {u.id !== yo?.id && <button className="peligro" onClick={() => borrar(u)}>Borrar</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Cursos() {
  const [cs, setCs] = useState<Curso[]>([]);
  const [nuevo, setNuevo] = useState('');
  const [msg, setMsg] = useState('');
  const cargar = () => get<{ cursos: Curso[] }>('/api/cursos').then((r) => setCs(r.cursos));
  useEffect(() => {
    cargar();
  }, []);
  const hacer = async (f: () => Promise<unknown>, ok: string) => {
    try {
      await f();
      setMsg(ok);
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const crear = () => hacer(() => post('/api/admin/cursos', { nombre: nuevo.trim() }), `Se creó el curso "${nuevo.trim()}".`).then(() => setNuevo(''));
  const renombrar = (c: Curso) => {
    const n = prompt('Nuevo nombre del curso', c.nombre)?.trim();
    if (n && n !== c.nombre) hacer(() => put(`/api/admin/cursos/${c.id}`, { nombre: n }), `El curso ahora se llama "${n}".`);
  };
  const borrar = (c: Curso) => {
    if (confirm(`¿Borrar el curso "${c.nombre}"? Sus ${c.alumnos} alumnos quedan sin ese curso; no se pierde nada de su trabajo.`))
      hacer(() => del(`/api/admin/cursos/${c.id}`), `Se borró el curso "${c.nombre}".`);
  };
  return (
    <>
      <p className="muted">Los cursos agrupan alumnos para filtrar el progreso y la bandeja (y, más adelante, para invitarlos a una clase en vivo). Todos los docentes y ayudantes ven todos los cursos. Un alumno puede estar en más de uno; se asignan en Usuarios o con la columna <code>curso</code> del CSV.</p>
      <div className="card fila">
        <input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Nombre del curso (ej. Comisión 1 · mañana)" onKeyDown={(e) => e.key === 'Enter' && nuevo.trim() && crear()} />
        <button className="primary" onClick={crear} disabled={!nuevo.trim()}>Crear curso</button>
      </div>
      {msg && <p className="aviso">{msg}</p>}
      {cs.length ? (
        <table className="tabla">
          <thead><tr><th>Curso</th><th>Alumnos activos</th><th /></tr></thead>
          <tbody>
            {cs.map((c) => (
              <tr key={c.id}>
                <td>{c.nombre}</td>
                <td>{c.alumnos}</td>
                <td className="acciones">
                  <button onClick={() => renombrar(c)}>Renombrar</button>
                  <button className="peligro" onClick={() => borrar(c)}>Borrar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Todavía no hay cursos.</p>}
    </>
  );
}

function Herramientas() {
  const [hs, setHs] = useState<H[]>([]);
  const cargar = () => get<{ herramientas: H[] }>('/api/admin/herramientas').then((r) => setHs(r.herramientas));
  useEffect(() => {
    cargar();
  }, []);
  const toggle = async (h: H) => {
    await put(`/api/admin/herramientas/${h.slug}`, { habilitada: !h.habilitada });
    cargar();
  };
  return (
    <>
      <p className="muted">Una unidad se abre cuando todas sus herramientas están habilitadas; las de la primera unidad lo están siempre. Dentro de una unidad, los ejercicios se desbloquean en orden.</p>
      <table className="tabla">
        <thead><tr><th>Herramienta</th><th>Unidad</th><th>Habilita</th><th>Estado</th></tr></thead>
        <tbody>
          {hs.map((h) => (
            <tr key={h.slug}>
              <td><b>{h.nombre}</b><div className="muted small">{h.descripcion}</div></td>
              <td>{h.unidades.join(', ')}</td>
              <td className="small">{h.habilita.join(', ') || '—'}</td>
              <td>
                {h.siempre ? (
                  <span className="muted small">Siempre (primera unidad)</span>
                ) : (
                  <label className="switch">
                    <input type="checkbox" checked={h.habilitada} onChange={() => toggle(h)} /> {h.habilitada ? 'Habilitada' : 'Bloqueada'}
                  </label>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Contenido() {
  const [d, setD] = useState<{ actual: number; versiones: { id: number; creado: string; por: string | null }[] } | null>(null);
  const [msg, setMsg] = useState('');
  const cargar = () => get('/api/admin/contenido').then(setD);
  useEffect(() => {
    cargar();
  }, []);
  const recargar = async () => {
    setMsg('Validando…');
    try {
      const r = await post<{ version: number; ejercicios: number }>('/api/admin/contenido/recargar');
      setMsg(`Contenido actualizado: versión ${r.version}, ${r.ejercicios} ejercicios.`);
      cargar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="card">
      <p>El contenido (unidades, videos, ejercicios y tests) vive en la carpeta <code>content/</code> como archivos YAML. Al recargar se valida todo: si hay un error no se cambia nada.</p>
      <button className="primary" onClick={recargar}>Recargar contenido</button>
      {msg && <pre className="aviso">{msg}</pre>}
      {d && (
        <ul className="small">
          {d.versiones.map((v) => <li key={v.id}>{v.id === d.actual ? <b>v{v.id} (actual)</b> : `v${v.id}`} · {fecha(v.creado)} · {v.por ?? 'inicial'}</li>)}
        </ul>
      )}
    </div>
  );
}

interface PaginaAdmin { slug: string; titulo: string; texto: string; actualizado: string }

/** the course pages (welcome, access and channels, rules) and the news banner, in Markdown */
function Paginas() {
  const [ps, setPs] = useState<PaginaAdmin[]>([]);
  const [sel, setSel] = useState('novedades');
  useEffect(() => {
    get<{ paginas: { slug: string }[] }>('/api/paginas').then(async (r) => setPs(await Promise.all(r.paginas.map((p) => get<PaginaAdmin>(`/api/paginas/${p.slug}`)))));
  }, []);
  const p = ps.find((x) => x.slug === sel);
  return (
    <>
      <p className="muted">
        Se escriben en Markdown (<code># Título</code>, <code>**negrita**</code>, <code>- lista</code>, <code>[texto](https://…)</code>). Las páginas aparecen como botones arriba de la guía cuando tienen texto.
        Las <b>novedades</b> se muestran como un banner arriba de todo, con el título; al guardarlas, vuelve a aparecer para todos aunque lo hayan cerrado.
      </p>
      <div className="tabs secundarias">
        {ps.map((x) => (
          <button key={x.slug} className={sel === x.slug ? 'on' : ''} onClick={() => setSel(x.slug)}>{x.slug === 'novedades' ? 'Novedades (banner)' : x.titulo}</button>
        ))}
      </div>
      {p && <EditarPagina key={p.slug} p={p} onGuardada={(n) => setPs((a) => a.map((x) => (x.slug === n.slug ? n : x)))} />}
    </>
  );
}

function EditarPagina({ p, onGuardada }: { p: PaginaAdmin; onGuardada: (p: PaginaAdmin) => void }) {
  const [titulo, setTitulo] = useState(p.titulo);
  const [texto, setTexto] = useState(p.texto);
  const [msg, setMsg] = useState('');
  const cambios = titulo !== p.titulo || texto !== p.texto;
  const guardar = async () => {
    try {
      const r = await put<{ actualizado: string }>(`/api/admin/paginas/${p.slug}`, { titulo, texto });
      onGuardada({ ...p, titulo, texto, actualizado: r.actualizado });
      setMsg(p.slug === 'novedades' && texto.trim() ? 'Guardado: el banner de novedades se muestra de nuevo a todos.' : 'Guardado.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="editar-pagina">
      <label>
        {p.slug === 'novedades' ? 'Título (es lo que dice el banner)' : 'Título (es lo que dice el botón)'}
        <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} />
      </label>
      <div className="md-editor">
        <label>
          Texto
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={18} spellCheck />
        </label>
        <div>
          <span className="muted small">Vista previa</span>
          <div className="md-preview card">{texto.trim() ? <Markdown texto={texto} /> : <p className="muted">Vacía: {p.slug === 'novedades' ? 'no se muestra el banner.' : 'los alumnos no ven el botón.'}</p>}</div>
        </div>
      </div>
      <div className="acciones">
        <button className="primary" onClick={guardar} disabled={!cambios || !titulo.trim()}>Guardar</button>
        <Link to={`/pagina/${p.slug}`}>Ver la página</Link>
        {msg && <span className="muted">{msg}</span>}
      </div>
    </div>
  );
}
