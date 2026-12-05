export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

/** Thrown when the request never reached the server (no connection). */
export class OfflineError extends Error {
  constructor() {
    super('Sin conexión con el servidor.');
  }
}

let onAuthProblem: ((code: string) => void) | null = null;
export const setAuthProblemHandler = (fn: (code: string) => void) => (onAuthProblem = fn);

export async function api<T = any>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { ...headers, 'content-type': 'application/json' } : headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new OfflineError();
  }
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (!r.ok) {
    const code = data?.code as string | undefined;
    if (code === 'NO_AUTH' || code === 'DEBE_CAMBIAR_PASSWORD') onAuthProblem?.(code);
    throw new ApiError(r.status, data?.error ?? `Error ${r.status}`, code);
  }
  return data as T;
}

export const get = <T = any>(url: string) => api<T>('GET', url);
export const post = <T = any>(url: string, body: unknown = {}) => api<T>('POST', url, body);
export const put = <T = any>(url: string, body: unknown) => api<T>('PUT', url, body);
export const del = <T = any>(url: string) => api<T>('DELETE', url);
/** background request (polling): does not count as activity, so it does not keep the session alive */
export const getFondo = <T = any>(url: string) => api<T>('GET', url, undefined, { 'x-sin-actividad': '1' });

export interface Aviso {
  id: number;
  tipo: 'comentario' | 'respuesta' | 'revision' | 'compartido' | 'vivo';
  texto: string;
  link: string;
  creado: string;
  leido: boolean;
}

export type Rol = 'alumno' | 'ayudante' | 'docente' | 'admin';
export interface Usuario {
  id: number;
  email: string | null;
  usuario: string | null;
  nombre: string;
  /** active profile */
  rol: Rol;
  perfiles: Rol[];
  password_temporal: boolean;
}

export const ROL_TXT: Record<Rol, string> = { alumno: 'Alumno/a', ayudante: 'Ayudante', docente: 'Docente', admin: 'Admin' };
export const ROL_DESC: Record<Rol, string> = {
  alumno: 'Resolver los ejercicios de la guía, entregar y pedir revisiones.',
  ayudante: 'Revisar entregas y comentar el código.',
  docente: 'Revisar, pedir que se rehagan ejercicios y ver el progreso del curso.',
  admin: 'Todo lo anterior, más usuarios, herramientas habilitadas y contenido.',
};
export type Estado = 'bloqueado' | 'disponible' | 'en_progreso' | 'tests_fallidos' | 'tests_ok';
export type Revision = 'to_review' | 'reviewed_ok' | 'commented' | 'rework';

export const ESTADO_TXT: Record<Estado, string> = {
  bloqueado: 'Bloqueado',
  disponible: 'Disponible',
  en_progreso: 'En progreso',
  tests_fallidos: 'Tests fallidos',
  tests_ok: 'Tests OK',
};
export const REVISION_TXT: Record<Revision, string> = {
  to_review: 'A revisar',
  reviewed_ok: 'Revisado OK',
  commented: 'Comentado',
  rework: 'Rehacer',
};

export function fecha(s: string | null | undefined): string {
  if (!s) return '';
  return new Date(s).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
}
