import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Rol } from './api.ts';
import { useAuth } from './auth.tsx';
import { Layout } from './components/Layout.tsx';
import { Admin } from './pages/Admin.tsx';
import { Bandeja } from './pages/Bandeja.tsx';
import { CambiarPassword } from './pages/CambiarPassword.tsx';
import { Ejercicio } from './pages/Ejercicio.tsx';
import { Guia } from './pages/Guia.tsx';
import { Login } from './pages/Login.tsx';
import { Avisos } from './pages/Avisos.tsx';
import { Equipo } from './pages/Equipo.tsx';
import { Tablero } from './pages/Tablero.tsx';
import { Perfil } from './pages/Perfil.tsx';
import { Progreso } from './pages/Progreso.tsx';
import { Olvide, Restablecer } from './pages/Restablecer.tsx';
import { Revision } from './pages/Revision.tsx';
import { Pagina, VerCompartido, Vivo } from './pages/Colaboracion.tsx';

function Requiere({ roles, children }: { roles?: Rol[]; children: ReactNode }) {
  const { usuario, cargando } = useAuth();
  if (cargando) return <p className="muted pad">Cargando…</p>;
  if (!usuario) return <Navigate to="/login" replace />;
  if (usuario.password_temporal) return <Navigate to="/cambiar-password" replace />;
  if (roles && !roles.includes(usuario.rol)) return <p className="error pad">No tenés permiso para ver esta página.</p>;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/cambiar-password" element={<CambiarPassword />} />
      <Route path="/olvide" element={<Olvide />} />
      <Route path="/restablecer" element={<Restablecer />} />
      <Route element={<Requiere><Layout /></Requiere>}>
        <Route index element={<Guia />} />
        <Route path="ejercicio/:slug" element={<Ejercicio />} />
        <Route path="perfil" element={<Perfil />} />
        <Route path="avisos" element={<Avisos />} />
        <Route path="pagina/:slug" element={<Pagina />} />
        <Route path="compartido/:id" element={<VerCompartido />} />
        <Route path="vivo/:id" element={<Vivo />} />
        <Route path="staff/bandeja" element={<Requiere roles={['ayudante', 'docente', 'admin']}><Bandeja /></Requiere>} />
        <Route path="staff/alumno/:alumno/ejercicio/:slug" element={<Requiere roles={['ayudante', 'docente', 'admin']}><Revision /></Requiere>} />
        <Route path="docente/progreso" element={<Requiere roles={['ayudante', 'docente', 'admin']}><Progreso /></Requiere>} />
        <Route path="docente/tablero" element={<Requiere roles={['ayudante', 'docente', 'admin']}><Tablero /></Requiere>} />
        <Route path="admin/equipo" element={<Requiere roles={['admin']}><Equipo /></Requiere>} />
        <Route path="admin" element={<Requiere roles={['admin']}><Admin /></Requiere>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
