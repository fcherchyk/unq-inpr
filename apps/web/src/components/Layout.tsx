import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ROL_TXT, getFondo } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Logo } from './Logo.tsx';
import { TituloTerminal } from './TituloTerminal.tsx';
import { OfflineBanner } from './OfflineBanner.tsx';

export function Layout() {
  const { usuario, salir } = useAuth();
  const sinLeer = useSinLeer(!!usuario);
  if (!usuario) return null;
  const r = usuario.rol;
  return (
    <div className="app">
      <header className="top">
        <NavLink to="/" className="brand"><Logo size={22} /> <TituloTerminal texto="Introducción a la Programación" /></NavLink>
        <nav>
          <NavLink to="/" end>Guía</NavLink>
          {r !== 'alumno' && <NavLink to="/staff/bandeja">Bandeja</NavLink>}
          {r !== 'alumno' && <NavLink to="/docente/progreso">Progreso</NavLink>}
          {r !== 'alumno' && <NavLink to="/docente/tablero">Tablero</NavLink>}
          {r === 'admin' && <NavLink to="/admin/equipo">Equipo</NavLink>}
          {r === 'admin' && <NavLink to="/admin" end>Administración</NavLink>}
        </nav>
        <div className="who">
          <NavLink to="/avisos" className="campana" title={sinLeer ? `${sinLeer} aviso${sinLeer > 1 ? 's' : ''} sin leer` : 'Avisos'} aria-label={sinLeer ? `Avisos: ${sinLeer} sin leer` : 'Avisos'}>
            <span aria-hidden>🔔</span>{sinLeer > 0 && <span className="badge">{sinLeer > 99 ? '99+' : sinLeer}</span>}
          </NavLink>
          <NavLink to="/perfil" title="Mi perfil">
            {usuario.nombre} <span className="rol">{ROL_TXT[r]}{usuario.perfiles.length > 1 ? ' ▾' : ''}</span>
          </NavLink>
          <button className="link" onClick={() => salir()}>Salir</button>
        </div>
      </header>
      <OfflineBanner />
      {usuario.usuario === 'admin' && (
        <div className="banner-admin-inicial">
          Estás usando la cuenta inicial <b>admin</b>, cuya contraseña es pública. En{' '}
          <NavLink to="/admin">Administración → Usuarios</NavLink> importá tu propia cuenta como admin (<code>tu@email,Tu nombre,admin</code>),
          entrá con ella y borrá esta.
        </div>
      )}
      <main>
        <Outlet />
      </main>
    </div>
  );
}

/** unread notices: asked on every page change and once a minute, without extending the session */
function useSinLeer(activo: boolean) {
  const [n, setN] = useState(0);
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    const pedir = () => getFondo<{ sinLeer: number }>('/api/avisos/sin-leer').then((r) => vivo && setN(r.sinLeer)).catch(() => {});
    pedir();
    const t = setInterval(() => document.visibilityState === 'visible' && pedir(), 60_000);
    const alVolver = () => document.visibilityState === 'visible' && pedir();
    const alLeer = () => pedir();
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('avisos-leidos', alLeer);
    return () => {
      vivo = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('avisos-leidos', alLeer);
    };
  }, [activo, pathname, search]);
  return n;
}
