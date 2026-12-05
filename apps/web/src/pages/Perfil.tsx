import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROL_DESC, ROL_TXT, post, type Rol, type Usuario } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Icono } from '../components/Icono.tsx';
import { DESC, DIMENSIONES, NOMBRE_DIM, NOMBRE_TEMA, OPCIONES, useApariencia, type Apariencia, type Opcion } from '../tema.ts';

export function Perfil() {
  const { usuario, setUsuario } = useAuth();
  const nav = useNavigate();
  const [error, setError] = useState('');
  const [cambiando, setCambiando] = useState<Rol | null>(null);
  const [ap, setAp] = useApariencia();
  if (!usuario) return null;

  const elegir = async (rol: Rol) => {
    if (rol === usuario.rol) return;
    setError('');
    setCambiando(rol);
    try {
      const r = await post<{ usuario: Usuario }>('/api/auth/perfil', { rol });
      setUsuario(r.usuario);
      nav('/');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCambiando(null);
    }
  };

  return (
    <div className="perfil">
      <h1>Mi perfil</h1>
      <div className="card">
        <p><b>{usuario.nombre}</b></p>
        <p className="muted">{[usuario.usuario, usuario.email].filter(Boolean).join(' · ')}</p>
        <Link to="/cambiar-password">Cambiar contraseña</Link>
      </div>
      <div className="card">
        <h3>Perfil con el que estás trabajando</h3>
        {usuario.perfiles.length === 1 ? (
          <p>Tenés un solo perfil: <b>{ROL_TXT[usuario.rol]}</b>.</p>
        ) : (
          <>
            <p className="muted small">Tenés más de un perfil. El que elijas queda guardado para la próxima vez que entres.</p>
            <div className="perfiles" role="radiogroup">
              {usuario.perfiles.map((r) => (
                <button
                  key={r}
                  role="radio"
                  aria-checked={r === usuario.rol}
                  className={'perfil-op' + (r === usuario.rol ? ' on' : '')}
                  disabled={!!cambiando}
                  onClick={() => elegir(r)}
                >
                  <b>{ROL_TXT[r]}</b> {r === usuario.rol && <span className="tag">actual</span>}
                  <span className="muted small">{ROL_DESC[r]}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
      <Apariencias ap={ap} setAp={setAp} />
    </div>
  );
}

/** sample colors and typeface of each full theme, so the cards show them whatever look is active */
const MUESTRA: Record<Opcion, { colores: string[]; fuente: string }> = {
  actual: { colores: ['#24292f', '#0969da', '#1a7f37', '#f6f7f9'], fuente: 'system-ui' },
  a: { colores: ['#2f4a39', '#3f7d58', '#c0533a', '#f6f1e7'], fuente: "'Fraunces', serif" },
  b: { colores: ['#0b3a4a', '#0e7c86', '#e0614f', '#eef5f6'], fuente: "'Space Grotesk', sans-serif" },
  c: { colores: ['#2a1d5c', '#6c47ff', '#ffb703', '#f0466e'], fuente: "'Bricolage Grotesque', sans-serif" },
};

function Apariencias({ ap, setAp }: { ap: Apariencia; setAp: (a: Apariencia) => void }) {
  const completo = (o: Opcion) => DIMENSIONES.every((d) => ap[d] === o);
  return (
    <div className="card">
      <h3>Apariencia (prueba A/B/C)</h3>
      <p className="muted small">Elegí un tema completo o mezclá partes de cada uno. Se guarda en este navegador.</p>
      <div className="temas" role="radiogroup" aria-label="Tema completo">
        {OPCIONES.map((o) => (
          <button key={o} role="radio" aria-checked={completo(o)} className={'tema-op' + (completo(o) ? ' on' : '')}
            onClick={() => setAp({ paleta: o, fuente: o, iconos: o, forma: o })}>
            <span className="swatches">{MUESTRA[o].colores.map((c) => <i key={c} style={{ background: c }} />)}</span>
            <span className="muestra-fuente" style={{ fontFamily: MUESTRA[o].fuente }}>{NOMBRE_TEMA[o]}</span>
          </button>
        ))}
      </div>
      <h4>Mezclar</h4>
      <div className="mezcla">
        {DIMENSIONES.map((d) => (
          <div key={d} style={{ display: 'contents' }}>
            <b className="small">{NOMBRE_DIM[d]}</b>
            <div className="seg" role="radiogroup" aria-label={NOMBRE_DIM[d]}>
              {OPCIONES.map((o) => (
                <button key={o} role="radio" aria-checked={ap[d] === o} className={ap[d] === o ? 'on' : ''} onClick={() => setAp({ ...ap, [d]: o })}>
                  {o === 'actual' ? 'Actual' : o.toUpperCase()}
                </button>
              ))}
            </div>
            <span className="muted small desc">{DESC[d][ap[d]]}</span>
          </div>
        ))}
      </div>
      <div className="vista-previa" aria-label="Vista previa">
        <button><Icono n="ejecutar" /> Ejecutar</button>
        <button><Icono n="tests" /> Probar tests</button>
        <button className="primary"><Icono n="entregar" /> Entregar</button>
        <button><Icono n="revision" /> Pedir revisión</button>
        <span className="estado tests_ok">Tests OK</span>
        <span className="estado en_progreso">En progreso</span>
        <span className="estado tests_fallidos">Tests fallidos</span>
        <span className="flag to_review">A revisar</span>
        <span className="tag"><Icono n="candado" /> Bloqueada</span>
      </div>
    </div>
  );
}
