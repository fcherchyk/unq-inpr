import { useState } from 'react';

/**
 * A/B/C test of the look. Each dimension can be picked separately, so any mix can be tried.
 * Stored on this device (localStorage) and applied as data-* attributes on <html>; the CSS lives in temas.css.
 */
export type Opcion = 'actual' | 'a' | 'b' | 'c';
export const DIMENSIONES = ['paleta', 'fuente', 'iconos', 'forma'] as const;
export type Dimension = (typeof DIMENSIONES)[number];
export type Apariencia = Record<Dimension, Opcion>;

export const OPCIONES: Opcion[] = ['actual', 'a', 'b', 'c'];
export const NOMBRE_TEMA: Record<Opcion, string> = { actual: 'Actual', a: 'A · Huerta', b: 'B · Laguna', c: 'C · Recreo' };
export const NOMBRE_DIM: Record<Dimension, string> = { paleta: 'Paleta', fuente: 'Tipografía', iconos: 'Íconos', forma: 'Botones y etiquetas' };
/** short description of each option per dimension */
export const DESC: Record<Dimension, Record<Opcion, string>> = {
  paleta: { actual: 'Gris y azul (GitHub)', a: 'Crema, verde salvia y terracota', b: 'Agua: verde azulado, arena y coral', c: 'Violeta, girasol y rosa' },
  fuente: { actual: 'Fuente del sistema', a: 'Fraunces + Nunito (serif suave y redondeada)', b: 'Space Grotesk + DM Sans (geométrica)', c: 'Bricolage Grotesque + Lexend (lúdica, muy legible)' },
  iconos: { actual: 'Emojis', a: 'Dibujo redondeado con relleno suave', b: 'Línea fina', c: 'Rellenos y gruesos' },
  forma: { actual: 'Rectángulos con borde', a: 'Píldoras y tarjetas con sombra difusa', b: 'Contorno fino, etiquetas en versalitas', c: 'Botones “de apretar” con relieve' },
};

const CLAVE = 'apariencia';
const DEFECTO: Apariencia = { paleta: 'a', fuente: 'a', iconos: 'a', forma: 'a' };

export function leerApariencia(): Apariencia {
  try {
    return { ...DEFECTO, ...JSON.parse(localStorage.getItem(CLAVE) ?? '{}') };
  } catch {
    return DEFECTO;
  }
}

export function aplicarApariencia(a: Apariencia) {
  for (const d of DIMENSIONES) document.documentElement.dataset[d] = a[d];
}

export function useApariencia(): [Apariencia, (a: Apariencia) => void] {
  const [a, setA] = useState(leerApariencia);
  return [
    a,
    (n) => {
      setA(n);
      aplicarApariencia(n);
      localStorage.setItem(CLAVE, JSON.stringify(n));
    },
  ];
}
