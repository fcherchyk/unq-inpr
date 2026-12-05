import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, get, post, setAuthProblemHandler, type Usuario } from './api.ts';

interface AuthCtx {
  usuario: Usuario | null;
  cargando: boolean;
  setUsuario: (u: Usuario | null) => void;
  salir: () => Promise<void>;
}
const Ctx = createContext<AuthCtx>(null!);
export const useAuth = () => useContext(Ctx);

/** Pages that work without a session. */
export const PUBLICAS = ['/login', '/olvide', '/restablecer'];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [cargando, setCargando] = useState(true);
  const nav = useNavigate();

  useEffect(() => {
    setAuthProblemHandler((code) => {
      if (code === 'NO_AUTH') {
        setUsuario(null);
        // public pages (login, forgot / reset password) stay where they are
        if (!PUBLICAS.includes(window.location.pathname)) nav('/login');
      } else nav('/cambiar-password');
    });
    get<{ usuario: Usuario }>('/api/auth/me')
      .then((r) => setUsuario(r.usuario))
      .catch((e) => {
        if (!(e instanceof ApiError)) console.warn(e);
      })
      .finally(() => setCargando(false));
  }, [nav]);

  const salir = useCallback(async () => {
    await post('/api/auth/logout').catch(() => {});
    setUsuario(null);
    nav('/login');
  }, [nav]);

  return <Ctx.Provider value={{ usuario, cargando, setUsuario, salir }}>{children}</Ctx.Provider>;
}
