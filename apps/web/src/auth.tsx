import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, get, post, setAuthProblemHandler, type Usuario } from './api.ts';

interface AuthCtx {
  usuario: Usuario | null;
  cargando: boolean;
  setUsuario: (u: Usuario | null) => void;
  salir: (motivo?: 'inactividad') => Promise<void>;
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
        // public pages (login, forgot / reset password) stay where they are; otherwise the server ended the session
        if (!PUBLICAS.includes(window.location.pathname)) nav('/login?motivo=sesion');
      } else nav('/cambiar-password');
    });
    get<{ usuario: Usuario; inactividadMin?: number }>('/api/auth/me')
      .then((r) => {
        setUsuario(r.usuario);
        if (r.inactividadMin) inactividadMin.current = r.inactividadMin;
      })
      .catch((e) => {
        if (!(e instanceof ApiError)) console.warn(e);
      })
      .finally(() => setCargando(false));
  }, [nav]);

  const salir = useCallback(async (motivo?: 'inactividad') => {
    await post('/api/auth/logout').catch(() => {});
    setUsuario(null);
    nav(motivo ? `/login?motivo=${motivo}` : '/login');
  }, [nav]);

  // Inactivity: after INACTIVIDAD minutes without using the page (mouse, keyboard, touch, scroll) the session
  // is closed. While the person is active, a light request every few minutes keeps the server session alive.
  const inactividadMin = useRef(30);
  useEffect(() => {
    if (!usuario) return;
    let ultimaActividad = Date.now();
    let ultimoPing = Date.now();
    const actividad = () => (ultimaActividad = Date.now());
    const eventos = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    eventos.forEach((e) => window.addEventListener(e, actividad, { passive: true, capture: true }));
    const t = window.setInterval(() => {
      const ahora = Date.now();
      const limite = inactividadMin.current * 60_000;
      if (ahora - ultimaActividad >= limite) {
        salir('inactividad');
        return;
      }
      if (ultimaActividad > ultimoPing && ahora - ultimoPing >= Math.min(5 * 60_000, limite / 3)) {
        ultimoPing = ahora;
        get('/api/auth/me').catch(() => {});
      }
    }, 20_000);
    return () => {
      clearInterval(t);
      eventos.forEach((e) => window.removeEventListener(e, actividad, { capture: true }));
    };
  }, [usuario?.id, salir]); // eslint-disable-line react-hooks/exhaustive-deps

  return <Ctx.Provider value={{ usuario, cargando, setUsuario, salir }}>{children}</Ctx.Provider>;
}
