/**
 * Local backup of the student's code, so nothing is lost if the tab is closed (or the browser crashes)
 * before the server saved it — for example while offline. Cleared once the server has that exact code.
 */
interface Respaldo {
  codigo: string;
  /** when it was written (ms) */
  t: number;
}

const clave = (usuario: number, ejercicio: string) => `respaldo:${usuario}:${ejercicio}`;

export function guardarRespaldo(usuario: number, ejercicio: string, codigo: string): void {
  try {
    localStorage.setItem(clave(usuario, ejercicio), JSON.stringify({ codigo, t: Date.now() } satisfies Respaldo));
  } catch {
    // storage full or disabled: the server copy is still the source of truth
  }
}

export function leerRespaldo(usuario: number, ejercicio: string): Respaldo | null {
  try {
    const r = JSON.parse(localStorage.getItem(clave(usuario, ejercicio)) ?? 'null');
    return r && typeof r.codigo === 'string' && typeof r.t === 'number' ? r : null;
  } catch {
    return null;
  }
}

/** Removes the backup only if it holds exactly the code the server just saved (the student may have typed more since). */
export function borrarRespaldoSi(usuario: number, ejercicio: string, codigoGuardado: string): void {
  const r = leerRespaldo(usuario, ejercicio);
  if (r && r.codigo === codigoGuardado) localStorage.removeItem(clave(usuario, ejercicio));
}

export function borrarRespaldo(usuario: number, ejercicio: string): void {
  localStorage.removeItem(clave(usuario, ejercicio));
}
