import { NavLink, Outlet } from 'react-router-dom';
import { ROL_TXT } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Logo } from './Logo.tsx';
import { TituloTerminal } from './TituloTerminal.tsx';
import { OfflineBanner } from './OfflineBanner.tsx';

export function Layout() {
  const { usuario, salir } = useAuth();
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
          {r === 'admin' && <NavLink to="/admin">Administración</NavLink>}
        </nav>
        <div className="who">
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
