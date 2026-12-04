/**
 * Completa los ejercicios de las unidades 1–4: tests, tablero, pistas, nivel de contratos y solución de referencia.
 * Conserva el enunciado extraído de la guía cuando el archivo ya existe.
 * Uso: npx tsx scripts/autorar-u1-u4.ts
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';

type Cell = Partial<Record<'azul' | 'negro' | 'rojo' | 'verde', number>>;
type Cells = Record<string, Cell>;
interface Board { ancho: number; alto: number; cabezal?: [number, number]; celdas?: Cells }
interface Test { nombre: string; inicial: Board; ejecutar?: string; esperado: { celdas?: Cells; cabezal?: [number, number] | 'ignorar'; boom?: boolean }; oculto?: boolean }
interface Spec {
  file: string;
  slug?: string;
  titulo?: string;
  seccion?: string;
  enunciado?: string;
  contratos: 'ninguno' | 'proposito' | 'completo';
  ejecutar?: string;
  plantilla?: string;
  estructura?: unknown[];
  tablero: Board;
  tests: Test[];
  hints: string[];
  solucion: string;
}

const ROOT = 'content/unidades';

/** celdas de un rectángulo [x0..x0+w) × [y0..y0+h) con el mismo contenido */
function rect(x0: number, y0: number, w: number, h: number, c: Cell): Cells {
  const out: Cells = {};
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out[`${x},${y}`] = { ...c };
  return out;
}
const at = (x: number, y: number, c: Cell): Cells => ({ [`${x},${y}`]: c });
const cada = { azul: 1, negro: 1, rojo: 1, verde: 1 };
const azulejo = { verde: 1, negro: 5, rojo: 9 };

const P = (body: string) => `program {\n  ${body.trim().replace(/\n/g, '\n  ')}\n}\n`;

const specs: Spec[] = [
  // ───────────── Unidad 1 ─────────────
  {
    file: '01-programas-y-contratos/ejercicios/01-p1-reemplazando-bolitas',
    contratos: 'ninguno',
    plantilla: 'program {\n  \n}\n',
    tablero: { ancho: 3, alto: 3, cabezal: [1, 1], celdas: at(1, 1, { rojo: 1 }) },
    tests: [
      { nombre: 'Una roja sola', inicial: { ancho: 3, alto: 3, cabezal: [1, 1], celdas: at(1, 1, { rojo: 1 }) }, esperado: { celdas: at(1, 1, { verde: 1 }), cabezal: [1, 1] } },
      { nombre: 'Varias rojas y verdes', inicial: { ancho: 2, alto: 2, cabezal: [0, 1], celdas: at(0, 1, { rojo: 3, verde: 2 }) }, esperado: { celdas: at(0, 1, { rojo: 2, verde: 3 }), cabezal: [0, 1] } },
      { nombre: 'No toca las otras celdas', inicial: { ancho: 3, alto: 1, cabezal: [0, 0], celdas: { '0,0': { rojo: 1 }, '1,0': { rojo: 1 } } }, esperado: { celdas: { '0,0': { verde: 1 }, '1,0': { rojo: 1 } } }, oculto: true },
    ],
    hints: [
      'Reemplazar es dos acciones: sacar una y poner otra.',
      'Los comandos son Sacar(color) y Poner(color). El color se escribe con mayúscula: Rojo, Verde.',
      'program { Sacar(Rojo) ... } — falta solo un comando.',
    ],
    solucion: P('Sacar(Rojo)\nPoner(Verde)'),
  },
  {
    file: '01-programas-y-contratos/ejercicios/02-p1-moviendo-bolitas',
    contratos: 'ninguno',
    plantilla: 'program {\n  \n}\n',
    tablero: { ancho: 3, alto: 2, cabezal: [0, 0], celdas: at(0, 0, { negro: 1 }) },
    tests: [
      { nombre: 'Desde la esquina', inicial: { ancho: 3, alto: 2, cabezal: [0, 0], celdas: at(0, 0, { negro: 1 }) }, esperado: { celdas: at(1, 0, { negro: 1 }), cabezal: [1, 0] } },
      { nombre: 'Con otras bolitas alrededor', inicial: { ancho: 4, alto: 3, cabezal: [1, 2], celdas: { '1,2': { negro: 2, azul: 1 }, '2,2': { rojo: 1 } } }, esperado: { celdas: { '1,2': { negro: 1, azul: 1 }, '2,2': { rojo: 1, negro: 1 } }, cabezal: [2, 2] } },
    ],
    hints: [
      'Pensalo en pasos: sacar la negra de acá, ir al Este, ponerla allá.',
      'Mover(Este) cambia la celda actual: lo que hagas después ocurre en la nueva celda.',
    ],
    solucion: P('Sacar(Negro)\nMover(Este)\nPoner(Negro)'),
  },
  {
    file: '01-programas-y-contratos/ejercicios/03-p1-poniendo-en-vecinas',
    contratos: 'ninguno',
    plantilla: 'program {\n  \n}\n',
    tablero: { ancho: 3, alto: 3, cabezal: [1, 1] },
    tests: [
      { nombre: 'En el centro', inicial: { ancho: 3, alto: 3, cabezal: [1, 1] }, esperado: { celdas: at(1, 2, { azul: 1 }), cabezal: 'ignorar' } },
      { nombre: 'Con bolitas previas', inicial: { ancho: 2, alto: 2, cabezal: [0, 0], celdas: at(0, 1, { azul: 2 }) }, esperado: { celdas: at(0, 1, { azul: 3 }), cabezal: 'ignorar' } },
    ],
    hints: ['La bolita va en la celda vecina al Norte: primero hay que llegar ahí.', 'Mover(Norte) y después Poner(Azul).'],
    solucion: P('Mover(Norte)\nPoner(Azul)'),
  },
  {
    file: '01-programas-y-contratos/ejercicios/04-p1-cuadrados-verdes',
    titulo: 'Cuadrados verdes (poner)',
    enunciado: `Escribir un programa que ponga un cuadrado de tamaño 3 con bolitas de color Verde, con centro en la celda actual (dejando el cabezal en dicha celda al finalizar).

Escribí el **propósito** del programa como comentario, entre \`program\` y la llave:

\`\`\`gobstones
program
  /*
    PROPÓSITO: ...
  */
{
  ...
}
\`\`\`

Para pensar:

a. ¿Qué ocurre si el tablero ya tenía bolitas verdes? ¿Es esto un problema, o el efecto obtenido es acorde al propósito?

b. ¿Qué ocurriría si desde la celda actual no hay espacio para colocar las bolitas necesarias para que se cumpla el propósito?

![](media/P1/image5.png)          ![](media/P1/image4.png)

(A) tablero inicial — (B) tablero final`,
    contratos: 'proposito',
    plantilla: 'program\n  /*\n    PROPÓSITO: \n  */\n{\n  \n}\n',
    tablero: { ancho: 5, alto: 5, cabezal: [2, 2] },
    tests: [
      { nombre: 'Tablero vacío 3x3', inicial: { ancho: 3, alto: 3, cabezal: [1, 1] }, esperado: { celdas: rect(0, 0, 3, 3, { verde: 1 }), cabezal: [1, 1] } },
      { nombre: 'Tablero 5x5 con verdes', inicial: { ancho: 5, alto: 5, cabezal: [2, 2], celdas: at(2, 2, { verde: 2 }) }, esperado: { celdas: { ...rect(1, 1, 3, 3, { verde: 1 }), '2,2': { verde: 3 } }, cabezal: [2, 2] } },
      { nombre: 'Sin espacio: el programa hace BOOM', inicial: { ancho: 3, alto: 3, cabezal: [0, 0] }, esperado: { boom: true } },
    ],
    hints: [
      'Elegí un recorrido: por ejemplo, empezar en la esquina Suroeste del cuadrado y avanzar fila por fila.',
      'Los movimientos en diagonal no existen: para ir a la esquina hacé Mover(Sur) y Mover(Oeste).',
      'Al final volvé al centro con los movimientos opuestos.',
      'El propósito dice QUÉ hace el programa, no cómo: "Poner un cuadrado verde de lado 3 con centro en la celda actual."',
    ],
    solucion: `program
  /*
    PROPÓSITO: Poner un cuadrado de bolitas verdes de lado 3 con centro en la celda actual.
  */
{
  Mover(Sur) Mover(Oeste)
  Poner(Verde) Mover(Este) Poner(Verde) Mover(Este) Poner(Verde)
  Mover(Norte)
  Poner(Verde) Mover(Oeste) Poner(Verde) Mover(Oeste) Poner(Verde)
  Mover(Norte)
  Poner(Verde) Mover(Este) Poner(Verde) Mover(Este) Poner(Verde)
  Mover(Sur) Mover(Oeste)
}
`,
  },
  {
    file: '01-programas-y-contratos/ejercicios/04b-p1-sacando-cuadrados-verdes',
    slug: 'p1-sacando-cuadrados-verdes',
    titulo: 'Cuadrados verdes (sacar)',
    seccion: 'Programas que pueden fallar',
    enunciado: `Escribir un programa que saque un cuadrado de tamaño 3 con bolitas de color Verde (saca una bolita de cada celda), siendo la celda actual el centro del cuadrado, y dejando el cabezal en dicha celda al finalizar. Escribí su propósito.

Para pensar: ¿qué sucede si no hay al menos una bolita Verde en cada una de las celdas necesarias? ¿Y si el tablero no tiene el tamaño adecuado?

![](media/P1/image4.png)          ![](media/P1/image5.png)

(B) tablero inicial — (A) tablero final`,
    contratos: 'proposito',
    plantilla: 'program\n  /*\n    PROPÓSITO: \n  */\n{\n  \n}\n',
    tablero: { ancho: 5, alto: 5, cabezal: [2, 2], celdas: rect(1, 1, 3, 3, { verde: 1 }) },
    tests: [
      { nombre: 'Cuadrado exacto', inicial: { ancho: 3, alto: 3, cabezal: [1, 1], celdas: rect(0, 0, 3, 3, { verde: 1 }) }, esperado: { celdas: {}, cabezal: [1, 1] } },
      { nombre: 'Con más verdes en algunas celdas', inicial: { ancho: 4, alto: 4, cabezal: [2, 1], celdas: { ...rect(1, 0, 3, 3, { verde: 1 }), '3,2': { verde: 4 } } }, esperado: { celdas: at(3, 2, { verde: 3 }), cabezal: [2, 1] } },
      { nombre: 'Falta una verde: BOOM', inicial: { ancho: 3, alto: 3, cabezal: [1, 1], celdas: { ...rect(0, 0, 3, 3, { verde: 1 }), '2,2': {} } }, esperado: { boom: true } },
    ],
    hints: ['Es el mismo recorrido que el ejercicio anterior, cambiando Poner por Sacar.', 'Sacar sin bolitas hace BOOM: eso es parte de la precondición del programa.'],
    solucion: `program
  /*
    PROPÓSITO: Sacar una bolita verde de cada celda del cuadrado de lado 3 con centro en la celda actual.
  */
{
  Mover(Sur) Mover(Oeste)
  Sacar(Verde) Mover(Este) Sacar(Verde) Mover(Este) Sacar(Verde)
  Mover(Norte)
  Sacar(Verde) Mover(Oeste) Sacar(Verde) Mover(Oeste) Sacar(Verde)
  Mover(Norte)
  Sacar(Verde) Mover(Este) Sacar(Verde) Mover(Este) Sacar(Verde)
  Mover(Sur) Mover(Oeste)
}
`,
  },
  {
    file: '01-programas-y-contratos/ejercicios/06-p1-sacando-un-cuadrado',
    contratos: 'completo',
    plantilla: 'program\n  /*\n    PROPÓSITO: \n    PRECONDICIONES:\n      * \n  */\n{\n  \n}\n',
    tablero: { ancho: 2, alto: 2, cabezal: [0, 0], celdas: rect(0, 0, 2, 2, cada) },
    tests: [
      { nombre: 'El tablero de la figura', inicial: { ancho: 2, alto: 2, cabezal: [0, 0], celdas: rect(0, 0, 2, 2, cada) }, esperado: { celdas: {}, cabezal: 'ignorar' } },
      { nombre: 'En un tablero más grande', inicial: { ancho: 4, alto: 3, cabezal: [1, 1], celdas: { ...rect(1, 1, 2, 2, cada), '1,1': { azul: 2, negro: 1, rojo: 1, verde: 1 }, '0,0': { rojo: 3 } } }, esperado: { celdas: { '1,1': { azul: 1 }, '0,0': { rojo: 3 } }, cabezal: 'ignorar' } },
    ],
    hints: [
      'Primero el contrato: ¿qué hace? (propósito) y ¿cuándo funciona? (precondiciones).',
      'La precondición tiene que hablar del tablero inicial: ¿hay lugar al Norte y al Este? ¿hay bolitas para sacar en cada celda?',
      'En cada celda del cuadrado hay que sacar una bolita de cada uno de los cuatro colores.',
    ],
    solucion: `program
  /*
    PROPÓSITO: Sacar un cuadrado multicolor de lado 2 cuyo vértice inferior izquierdo es la celda actual.
    PRECONDICIONES:
      * Hay al menos una celda al Norte y una al Este de la celda actual.
      * Cada celda del cuadrado tiene al menos una bolita de cada color.
  */
{
  Sacar(Azul) Sacar(Negro) Sacar(Rojo) Sacar(Verde)
  Mover(Este)
  Sacar(Azul) Sacar(Negro) Sacar(Rojo) Sacar(Verde)
  Mover(Norte)
  Sacar(Azul) Sacar(Negro) Sacar(Rojo) Sacar(Verde)
  Mover(Oeste)
  Sacar(Azul) Sacar(Negro) Sacar(Rojo) Sacar(Verde)
}
`,
  },
];

// ───────────── Unidad 2 ─────────────
const U2 = '02-procedimientos/ejercicios/';
specs.push(
  {
    file: U2 + '01-p2-iniciales',
    enunciado: undefined,
    contratos: 'completo',
    ejecutar: 'program',
    estructura: [{ usa: 'procedimientos' }],
    tablero: { ancho: 12, alto: 6, cabezal: [0, 0] },
    tests: [
      { nombre: 'Termina en la celda inicial (tablero 12x6)', inicial: { ancho: 12, alto: 6, cabezal: [0, 0] }, esperado: { cabezal: [0, 0] } },
      { nombre: 'Termina en la celda inicial (tablero 15x8)', inicial: { ancho: 15, alto: 8, cabezal: [1, 1] }, esperado: { cabezal: [1, 1] } },
    ],
    hints: [
      'Este ejercicio tiene una parte libre: los tests solo verifican que el programa no falle y que el cabezal vuelva. El dibujo lo revisa un docente: pedí revisión al terminar.',
      'Definí un procedimiento por letra, por ejemplo DibujarLetraFVerde(), con su contrato.',
      'Para que las letras se puedan combinar, conviene que todas empiecen y terminen en el mismo lugar relativo (por ejemplo, la esquina inferior izquierda de la letra).',
    ],
    solucion: `program
  /*
    PROPÓSITO: Dibujar las iniciales F C (F verde para el nombre, C roja para el apellido), dejando el cabezal en la celda inicial.
    PRECONDICIONES:
      * Hay al menos 6 celdas al Este y 4 al Norte de la celda actual.
  */
{
  DibujarFVerde()
  Mover(Este) Mover(Este) Mover(Este) Mover(Este)
  DibujarCRoja()
  Mover(Oeste) Mover(Oeste) Mover(Oeste) Mover(Oeste)
}

procedure DibujarFVerde()
  /*
    PROPÓSITO: Dibujar una F verde de 3x5 con su esquina inferior izquierda en la celda actual.
    PRECONDICIONES:
      * Hay al menos 2 celdas al Este y 4 al Norte de la celda actual.
  */
{
  Poner(Verde) Mover(Norte) Poner(Verde) Mover(Norte) Poner(Verde) Mover(Este) Poner(Verde)
  Mover(Oeste) Mover(Norte) Poner(Verde) Mover(Norte) Poner(Verde) Mover(Este) Poner(Verde) Mover(Este) Poner(Verde)
  Mover(Oeste) Mover(Oeste) Mover(Sur) Mover(Sur) Mover(Sur) Mover(Sur)
}

procedure DibujarCRoja()
  /*
    PROPÓSITO: Dibujar una C roja de 3x5 con su esquina inferior izquierda en la celda actual.
    PRECONDICIONES:
      * Hay al menos 2 celdas al Este y 4 al Norte de la celda actual.
  */
{
  Mover(Este) Mover(Este) Poner(Rojo) Mover(Oeste) Poner(Rojo) Mover(Oeste) Poner(Rojo)
  Mover(Norte) Poner(Rojo) Mover(Norte) Poner(Rojo) Mover(Norte) Poner(Rojo) Mover(Norte) Poner(Rojo)
  Mover(Este) Poner(Rojo) Mover(Este) Poner(Rojo)
  Mover(Oeste) Mover(Oeste) Mover(Sur) Mover(Sur) Mover(Sur) Mover(Sur)
}
`,
  } as Spec,
  {
    file: U2 + '02-p2-por-arriba',
    contratos: 'completo',
    ejecutar: 'DibujarRectánguloRojoYNegroDe5x3()',
    estructura: [
      { define_procedimiento: 'DibujarRectánguloRojoYNegroDe5x3' },
      { define_procedimiento: 'DibujarLíneaRojaYNegraDeTamaño5HaciaElEste' },
      { define_procedimiento: 'PonerUnaNegraYUnaRoja' },
      { define_procedimiento: 'Mover4VecesAlOeste' },
      { invoca: 'DibujarLíneaRojaYNegraDeTamaño5HaciaElEste' },
    ],
    tablero: { ancho: 5, alto: 3, cabezal: [0, 0] },
    tests: [
      { nombre: 'Tablero justo de 5x3', inicial: { ancho: 5, alto: 3, cabezal: [0, 0] }, esperado: { celdas: rect(0, 0, 5, 3, { negro: 1, rojo: 1 }), cabezal: 'ignorar' } },
      { nombre: 'Tablero 7x5 desde (1,1)', inicial: { ancho: 7, alto: 5, cabezal: [1, 1] }, esperado: { celdas: rect(1, 1, 5, 3, { negro: 1, rojo: 1 }), cabezal: 'ignorar' } },
      { nombre: 'La línea vuelve al inicio', ejecutar: 'DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()', inicial: { ancho: 6, alto: 1, cabezal: [1, 0] }, esperado: { celdas: rect(1, 0, 5, 1, { negro: 1, rojo: 1 }), cabezal: [1, 0] } },
    ],
    hints: [
      'Top-down: escribí DibujarRectánguloRojoYNegroDe5x3() usando DibujarLíneaRojaYNegraDeTamaño5HaciaElEste() aunque todavía no exista.',
      'Si la línea deja el cabezal donde empezó, el rectángulo es: línea, Mover(Norte), línea, Mover(Norte), línea.',
      'La línea: PonerUnaNegraYUnaRoja() y Mover(Este) cuatro veces, una última PonerUnaNegraYUnaRoja(), y Mover4VecesAlOeste() para volver.',
    ],
    solucion: `procedure DibujarRectánguloRojoYNegroDe5x3()
  /*
    PROPÓSITO: Poner un rectángulo sólido de 5 celdas de ancho y 3 de alto, desde la celda actual hacia el Este y hacia el Norte.
    PRECONDICIONES:
      * Hay al menos 4 celdas al Este y 2 celdas al Norte de la celda actual.
  */
{
  DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()
  Mover(Norte)
  DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()
  Mover(Norte)
  DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()
}

procedure DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()
  /*
    PROPÓSITO: Poner una negra y una roja en 5 celdas hacia el Este desde la actual, dejando el cabezal en la celda inicial.
    PRECONDICIONES:
      * Hay al menos 4 celdas al Este de la celda actual.
  */
{
  PonerUnaNegraYUnaRoja() Mover(Este)
  PonerUnaNegraYUnaRoja() Mover(Este)
  PonerUnaNegraYUnaRoja() Mover(Este)
  PonerUnaNegraYUnaRoja() Mover(Este)
  PonerUnaNegraYUnaRoja()
  Mover4VecesAlOeste()
}

procedure PonerUnaNegraYUnaRoja()
  /*
    PROPÓSITO: Poner una bolita negra y una roja en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Negro)
  Poner(Rojo)
}

procedure Mover4VecesAlOeste()
  /*
    PROPÓSITO: Mover el cabezal 4 celdas al Oeste.
    PRECONDICIONES:
      * Hay al menos 4 celdas al Oeste de la celda actual.
  */
{
  Mover(Oeste) Mover(Oeste) Mover(Oeste) Mover(Oeste)
}
`,
  },
  {
    file: U2 + '03-p2-por-abajo',
    contratos: 'completo',
    ejecutar: 'DibujarCuadradoMulticolorDeLado4()',
    estructura: [
      { define_procedimiento: 'PonerUnaDeCada' },
      { define_procedimiento: 'Mover3VecesAlOeste' },
      { define_procedimiento: 'DibujarLíneaMulticolorDeLargo4' },
      { define_procedimiento: 'DibujarCuadradoMulticolorDeLado4' },
      { invoca: 'DibujarLíneaMulticolorDeLargo4' },
    ],
    tablero: { ancho: 4, alto: 4, cabezal: [0, 0] },
    tests: [
      { nombre: 'PonerUnaDeCada()', ejecutar: 'PonerUnaDeCada()', inicial: { ancho: 1, alto: 1 }, esperado: { celdas: at(0, 0, cada), cabezal: [0, 0] } },
      { nombre: 'Línea de largo 4', ejecutar: 'DibujarLíneaMulticolorDeLargo4()', inicial: { ancho: 5, alto: 1, cabezal: [1, 0] }, esperado: { celdas: rect(1, 0, 4, 1, cada), cabezal: [1, 0] } },
      { nombre: 'Cuadrado en tablero 4x4', inicial: { ancho: 4, alto: 4 }, esperado: { celdas: rect(0, 0, 4, 4, cada), cabezal: [0, 0] } },
      { nombre: 'Cuadrado en tablero 6x6 desde (1,2)', inicial: { ancho: 6, alto: 6, cabezal: [1, 2] }, esperado: { celdas: rect(1, 2, 4, 4, cada), cabezal: [1, 2] } },
    ],
    hints: [
      'Bottom-up: empezá por PonerUnaDeCada() y Mover3VecesAlOeste(), que solo usan primitivas.',
      'La línea pone y avanza al Este 3 veces, pone en la última celda, y vuelve con Mover3VecesAlOeste().',
      'El cuadrado son 4 líneas una arriba de la otra; al final hay que volver 3 veces al Sur.',
    ],
    solucion: `procedure PonerUnaDeCada()
  /*
    PROPÓSITO: Poner una bolita de cada color en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Azul) Poner(Negro) Poner(Rojo) Poner(Verde)
}

procedure Mover3VecesAlOeste()
  /*
    PROPÓSITO: Mover el cabezal 3 celdas al Oeste.
    PRECONDICIONES:
      * Hay al menos 3 celdas al Oeste de la celda actual.
  */
{
  Mover(Oeste) Mover(Oeste) Mover(Oeste)
}

procedure DibujarLíneaMulticolorDeLargo4()
  /*
    PROPÓSITO: Poner una bolita de cada color en 4 celdas hacia el Este, dejando el cabezal en la celda inicial.
    PRECONDICIONES:
      * Hay al menos 3 celdas al Este de la celda actual.
  */
{
  PonerUnaDeCada() Mover(Este)
  PonerUnaDeCada() Mover(Este)
  PonerUnaDeCada() Mover(Este)
  PonerUnaDeCada()
  Mover3VecesAlOeste()
}

procedure DibujarCuadradoMulticolorDeLado4()
  /*
    PROPÓSITO: Poner un cuadrado sólido de 4x4 con una bolita de cada color, hacia el Este y el Norte, dejando el cabezal en la celda inicial.
    PRECONDICIONES:
      * Hay al menos 3 celdas al Este y 3 al Norte de la celda actual.
  */
{
  DibujarLíneaMulticolorDeLargo4() Mover(Norte)
  DibujarLíneaMulticolorDeLargo4() Mover(Norte)
  DibujarLíneaMulticolorDeLargo4() Mover(Norte)
  DibujarLíneaMulticolorDeLargo4()
  Mover(Sur) Mover(Sur) Mover(Sur)
}
`,
  },
  {
    file: U2 + '04-p2-guarda-de-azulejos',
    contratos: 'completo',
    ejecutar: 'PonerGuardaDe5Azulejos()',
    estructura: [{ define_procedimiento: 'PonerGuardaDe5Azulejos' }],
    tablero: { ancho: 5, alto: 2, cabezal: [0, 0] },
    tests: [
      { nombre: 'Desde la esquina suroeste', inicial: { ancho: 5, alto: 2 }, esperado: { celdas: rect(0, 0, 5, 1, azulejo), cabezal: 'ignorar' } },
      { nombre: 'Tablero 8x3 desde (2,1)', inicial: { ancho: 8, alto: 3, cabezal: [2, 1] }, esperado: { celdas: rect(2, 1, 5, 1, azulejo), cabezal: 'ignorar' } },
    ],
    hints: [
      'Una subtarea natural: PonerAzulejo(), que pone 1 verde, 5 negras y 9 rojas en la celda actual.',
      'Con PonerAzulejo() la guarda es: azulejo, Mover(Este), azulejo, ... cinco veces.',
      'Si PonerAzulejo() queda muy largo, dividilo: PonerCincoNegras(), PonerNueveRojas().',
    ],
    solucion: `procedure PonerGuardaDe5Azulejos()
  /*
    PROPÓSITO: Poner una guarda horizontal de 5 azulejos desde la celda actual hacia el Este.
    PRECONDICIONES:
      * Hay al menos 4 celdas al Este de la celda actual.
  */
{
  PonerAzulejo() Mover(Este)
  PonerAzulejo() Mover(Este)
  PonerAzulejo() Mover(Este)
  PonerAzulejo() Mover(Este)
  PonerAzulejo()
}

procedure PonerAzulejo()
  /*
    PROPÓSITO: Poner un azulejo (1 verde, 5 negras y 9 rojas) en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Verde)
  PonerCincoNegras()
  PonerCincoRojas() Poner(Rojo) Poner(Rojo) Poner(Rojo) Poner(Rojo)
}

procedure PonerCincoNegras()
  /*
    PROPÓSITO: Poner 5 bolitas negras en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Negro) Poner(Negro) Poner(Negro) Poner(Negro) Poner(Negro)
}

procedure PonerCincoRojas()
  /*
    PROPÓSITO: Poner 5 bolitas rojas en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Rojo) Poner(Rojo) Poner(Rojo) Poner(Rojo) Poner(Rojo)
}
`,
  },
  {
    file: U2 + '05-p2-dia-de-la-memoria',
    contratos: 'completo',
    ejecutar: 'RegistrarLaFechaDelDíaDeLaMemoria()',
    limite_pasos: 20000,
    estructura: [{ define_procedimiento: 'RegistrarLaFechaDelDíaDeLaMemoria' }],
    tablero: { ancho: 3, alto: 1, cabezal: [0, 0] },
    tests: [
      { nombre: 'Tablero de 3x1', inicial: { ancho: 3, alto: 1 }, esperado: { celdas: { '0,0': { azul: 24 }, '1,0': { rojo: 3 }, '2,0': { verde: 1976 } }, cabezal: 'ignorar' } },
      { nombre: 'Tablero 5x2 desde (1,1)', inicial: { ancho: 5, alto: 2, cabezal: [1, 1] }, esperado: { celdas: { '1,1': { azul: 24 }, '2,1': { rojo: 3 }, '3,1': { verde: 1976 } }, cabezal: 'ignorar' } },
    ],
    hints: [
      '1976 Poner seguidos no es una buena idea. ¿Qué procedimientos te ayudarían a poner muchas bolitas?',
      'Si tenés Poner10Verdes(), podés escribir Poner100Verdes() usándolo 10 veces, y Poner1000Verdes() usando ese.',
      '1976 = 1000 + 9 × 100 + 7 × 10 + 6.',
    ],
    solucion: `procedure RegistrarLaFechaDelDíaDeLaMemoria()
  /*
    PROPÓSITO: Registrar la fecha 24/3/1976: 24 azules en la celda actual, 3 rojas en la lindante al Este y 1976 verdes en la siguiente.
    PRECONDICIONES:
      * Hay al menos 2 celdas al Este de la celda actual.
  */
{
  Poner10Azules() Poner10Azules() Poner(Azul) Poner(Azul) Poner(Azul) Poner(Azul)
  Mover(Este)
  Poner(Rojo) Poner(Rojo) Poner(Rojo)
  Mover(Este)
  Poner1000Verdes()
  Poner100Verdes() Poner100Verdes() Poner100Verdes()
  Poner100Verdes() Poner100Verdes() Poner100Verdes()
  Poner100Verdes() Poner100Verdes() Poner100Verdes()
  Poner10Verdes() Poner10Verdes() Poner10Verdes() Poner10Verdes()
  Poner10Verdes() Poner10Verdes() Poner10Verdes()
  Poner(Verde) Poner(Verde) Poner(Verde) Poner(Verde) Poner(Verde) Poner(Verde)
}

procedure Poner10Azules()
  /*
    PROPÓSITO: Poner 10 bolitas azules en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Azul) Poner(Azul) Poner(Azul) Poner(Azul) Poner(Azul)
  Poner(Azul) Poner(Azul) Poner(Azul) Poner(Azul) Poner(Azul)
}

procedure Poner10Verdes()
  /*
    PROPÓSITO: Poner 10 bolitas verdes en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Verde) Poner(Verde) Poner(Verde) Poner(Verde) Poner(Verde)
  Poner(Verde) Poner(Verde) Poner(Verde) Poner(Verde) Poner(Verde)
}

procedure Poner100Verdes()
  /*
    PROPÓSITO: Poner 100 bolitas verdes en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner10Verdes() Poner10Verdes() Poner10Verdes() Poner10Verdes() Poner10Verdes()
  Poner10Verdes() Poner10Verdes() Poner10Verdes() Poner10Verdes() Poner10Verdes()
}

procedure Poner1000Verdes()
  /*
    PROPÓSITO: Poner 1000 bolitas verdes en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner100Verdes() Poner100Verdes() Poner100Verdes() Poner100Verdes() Poner100Verdes()
  Poner100Verdes() Poner100Verdes() Poner100Verdes() Poner100Verdes() Poner100Verdes()
}
`,
  } as Spec,
  {
    file: U2 + '06-p2-guarda-de-azulejos-en-l',
    contratos: 'completo',
    ejecutar: 'PonerGuardaEnL()',
    estructura: [{ define_procedimiento: 'PonerGuardaEnL' }],
    tablero: { ancho: 3, alto: 3, cabezal: [0, 0] },
    tests: [
      { nombre: 'La figura (3x3)', inicial: { ancho: 3, alto: 3 }, esperado: { celdas: { ...rect(0, 0, 3, 1, azulejo), ...rect(0, 1, 1, 2, azulejo) }, cabezal: [0, 0] } },
      { nombre: 'Tablero 5x5 desde (1,1)', inicial: { ancho: 5, alto: 5, cabezal: [1, 1] }, esperado: { celdas: { ...rect(1, 1, 3, 1, azulejo), ...rect(1, 2, 1, 2, azulejo) }, cabezal: [1, 1] } },
    ],
    hints: [
      'Mirá la figura: la L tiene 3 azulejos hacia el Este y 3 hacia el Norte, compartiendo la esquina.',
      'Reutilizá PonerAzulejo() del ejercicio anterior (copialo a este archivo con su contrato).',
      'No te olvides de volver a la celda inicial.',
    ],
    solucion: `procedure PonerGuardaEnL()
  /*
    PROPÓSITO: Poner una guarda en L de azulejos, 3 hacia el Este y 3 hacia el Norte desde la celda actual, dejando el cabezal en la celda inicial.
    PRECONDICIONES:
      * Hay al menos 2 celdas al Este y 2 al Norte de la celda actual.
  */
{
  PonerAzulejo() Mover(Este) PonerAzulejo() Mover(Este) PonerAzulejo()
  Mover(Oeste) Mover(Oeste)
  Mover(Norte) PonerAzulejo() Mover(Norte) PonerAzulejo()
  Mover(Sur) Mover(Sur)
}

procedure PonerAzulejo()
  /*
    PROPÓSITO: Poner un azulejo (1 verde, 5 negras y 9 rojas) en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Verde)
  Poner(Negro) Poner(Negro) Poner(Negro) Poner(Negro) Poner(Negro)
  Poner(Rojo) Poner(Rojo) Poner(Rojo) Poner(Rojo) Poner(Rojo)
  Poner(Rojo) Poner(Rojo) Poner(Rojo) Poner(Rojo)
}
`,
  },
  {
    file: U2 + '07-p2-el-bosque-parte-1',
    contratos: 'completo',
    ejecutar: 'PonerUnÁrbol()',
    estructura: ['PonerUnaSemilla', 'PonerUnÁrbol', 'PonerUnaBomba', 'PonerUnNutriente', 'SacarUnaSemilla', 'SacarUnÁrbol', 'SacarUnaBomba', 'SacarUnNutriente'].map((n) => ({ define_procedimiento: n })),
    tablero: { ancho: 3, alto: 3, cabezal: [1, 1], celdas: at(1, 1, { verde: 1, rojo: 2, azul: 3, negro: 1 }) },
    tests: [
      ...([['PonerUnaSemilla', 'rojo'], ['PonerUnÁrbol', 'verde'], ['PonerUnaBomba', 'negro'], ['PonerUnNutriente', 'azul']] as const).map(([p, c]) => ({
        nombre: `${p}()`, ejecutar: `${p}()`, inicial: { ancho: 2, alto: 1, cabezal: [1, 0] as [number, number], celdas: at(1, 0, { [c]: 1 }) }, esperado: { celdas: at(1, 0, { [c]: 2 }), cabezal: [1, 0] as [number, number] },
      })),
      ...([['SacarUnaSemilla', 'rojo'], ['SacarUnÁrbol', 'verde'], ['SacarUnaBomba', 'negro'], ['SacarUnNutriente', 'azul']] as const).map(([p, c]) => ({
        nombre: `${p}()`, ejecutar: `${p}()`, inicial: { ancho: 2, alto: 1, cabezal: [0, 0] as [number, number], celdas: at(0, 0, { ...cada, [c]: 2 }) }, esperado: { celdas: at(0, 0, cada), cabezal: [0, 0] as [number, number] },
      })),
    ],
    hints: [
      'Cada procedimiento es un solo comando primitivo, pero el nombre habla del problema (el bosque), no de las bolitas.',
      'Escribí el contrato de cada uno; la precondición de los Sacar dice qué tiene que haber en la celda.',
    ],
    solucion: (['PonerUnaSemilla:Poner:Rojo:una semilla', 'PonerUnÁrbol:Poner:Verde:un árbol', 'PonerUnaBomba:Poner:Negro:una bomba', 'PonerUnNutriente:Poner:Azul:un nutriente', 'SacarUnaSemilla:Sacar:Rojo:una semilla', 'SacarUnÁrbol:Sacar:Verde:un árbol', 'SacarUnaBomba:Sacar:Negro:una bomba', 'SacarUnNutriente:Sacar:Azul:un nutriente'])
      .map((s) => {
        const [n, cmd, col, what] = s.split(':');
        const pre = cmd === 'Sacar' ? `\n      * Hay al menos ${what} en la celda actual.` : ' Ninguna.';
        return `procedure ${n}()\n  /*\n    PROPÓSITO: ${cmd} ${what} en la celda actual.\n    PRECONDICIONES:${pre}\n  */\n{\n  ${cmd}(${col})\n}\n`;
      })
      .join('\n'),
  },
  {
    file: U2 + '08-p2-reloj-analogico',
    contratos: 'completo',
    ejecutar: 'DibujarRelojAnalógicoSimplificado()',
    estructura: [{ define_procedimiento: 'DibujarRelojAnalógicoSimplificado' }],
    tablero: { ancho: 5, alto: 5, cabezal: [2, 2] },
    tests: [
      { nombre: 'Tablero 5x5 desde el centro', inicial: { ancho: 5, alto: 5, cabezal: [2, 2] }, esperado: { celdas: { '2,4': { rojo: 12 }, '4,2': { rojo: 3 }, '2,0': { rojo: 6 }, '0,2': { rojo: 9 } }, cabezal: 'ignorar' } },
      { nombre: 'Tablero 7x6 desde (3,2)', inicial: { ancho: 7, alto: 6, cabezal: [3, 2] }, esperado: { celdas: { '3,4': { rojo: 12 }, '5,2': { rojo: 3 }, '3,0': { rojo: 6 }, '1,2': { rojo: 9 } }, cabezal: 'ignorar' } },
    ],
    hints: [
      'Subtareas posibles: PonerElDoce(), PonerElTres(), PonerElSeis(), PonerElNueve(), cada una partiendo del centro y volviendo a él.',
      'Para poner muchas rojas sin repetir código, armá procedimientos como PonerTresRojas().',
      'Los números están a 2 celdas del centro: Mover(Norte) Mover(Norte) para el 12.',
    ],
    solucion: `procedure DibujarRelojAnalógicoSimplificado()
  /*
    PROPÓSITO: Poner los números 12, 3, 6 y 9 del reloj (en bolitas rojas) a dos celdas del centro, que es la celda actual.
    PRECONDICIONES:
      * Hay al menos 2 celdas en cada dirección desde la celda actual.
  */
{
  Mover(Norte) Mover(Norte) PonerTresRojas() PonerTresRojas() PonerTresRojas() PonerTresRojas()
  Mover(Sur) Mover(Sur)
  Mover(Este) Mover(Este) PonerTresRojas()
  Mover(Oeste) Mover(Oeste)
  Mover(Sur) Mover(Sur) PonerTresRojas() PonerTresRojas()
  Mover(Norte) Mover(Norte)
  Mover(Oeste) Mover(Oeste) PonerTresRojas() PonerTresRojas() PonerTresRojas()
  Mover(Este) Mover(Este)
}

procedure PonerTresRojas()
  /*
    PROPÓSITO: Poner 3 bolitas rojas en la celda actual.
    PRECONDICIONES: Ninguna.
  */
{
  Poner(Rojo) Poner(Rojo) Poner(Rojo)
}
`,
  },
);

// ───────────── Unidad 3 ─────────────
const U3 = '03-repeticion-simple/ejercicios/';
const contrato = (prop: string, pre = 'Ninguna.') => `  /*\n    PROPÓSITO: ${prop}\n    PRECONDICIONES:${pre.startsWith('*') ? '\n      ' + pre : ' ' + pre}\n  */`;
specs.push(
  {
    file: U3 + '01-p3-moviendo-tres-veces-al-norte',
    contratos: 'completo',
    ejecutar: 'Mover3VecesAlNorte()',
    estructura: [{ define_procedimiento: 'Mover3VecesAlNorte' }, { usa: 'repeticion' }],
    tablero: { ancho: 3, alto: 5, cabezal: [1, 0] },
    tests: [
      { nombre: 'Columna de 4', inicial: { ancho: 1, alto: 4 }, esperado: { cabezal: [0, 3], celdas: {} } },
      { nombre: 'Desde (2,1)', inicial: { ancho: 5, alto: 5, cabezal: [2, 1] }, esperado: { cabezal: [2, 4] } },
      { nombre: 'Sin lugar: BOOM', inicial: { ancho: 2, alto: 3 }, esperado: { boom: true } },
    ],
    hints: ['repeat (3) { ... } repite tres veces lo que está entre llaves.', 'Adentro del repeat va un solo comando: Mover(Norte).'],
    solucion: `procedure Mover3VecesAlNorte()\n${contrato('Mover el cabezal 3 celdas al Norte.', '* Hay al menos 3 celdas al Norte de la celda actual.')}\n{\n  repeat (3) { Mover(Norte) }\n}\n`,
  },
  {
    file: U3 + '02-p3-moviendo-tres-veces-al-este',
    contratos: 'completo',
    ejecutar: 'Mover3VecesAlEste()',
    estructura: [{ define_procedimiento: 'Mover3VecesAlEste' }, { usa: 'repeticion' }],
    tablero: { ancho: 5, alto: 3, cabezal: [0, 1] },
    tests: [
      { nombre: 'Fila de 4', inicial: { ancho: 4, alto: 1 }, esperado: { cabezal: [3, 0], celdas: {} } },
      { nombre: 'Desde (1,2)', inicial: { ancho: 6, alto: 3, cabezal: [1, 2] }, esperado: { cabezal: [4, 2] } },
      { nombre: 'Sin lugar: BOOM', inicial: { ancho: 3, alto: 2 }, esperado: { boom: true } },
    ],
    hints: ['Es igual al anterior cambiando la dirección.', 'Pensá en la pregunta b: ¿cuánto código se repite entre estos procedimientos? En la unidad de parámetros lo resolvemos.'],
    solucion: `procedure Mover3VecesAlEste()\n${contrato('Mover el cabezal 3 celdas al Este.', '* Hay al menos 3 celdas al Este de la celda actual.')}\n{\n  repeat (3) { Mover(Este) }\n}\n`,
  },
  {
    file: U3 + '03-p3-y-ahora-para-algo-completamente-distinto',
    contratos: 'completo',
    ejecutar: 'Poner6DeColorNegro()',
    estructura: [{ define_procedimiento: 'Poner6DeColorNegro' }, { usa: 'repeticion' }],
    tablero: { ancho: 3, alto: 3, cabezal: [1, 1] },
    tests: [
      { nombre: 'Celda vacía', inicial: { ancho: 1, alto: 1 }, esperado: { celdas: at(0, 0, { negro: 6 }), cabezal: [0, 0] } },
      { nombre: 'Celda con bolitas', inicial: { ancho: 2, alto: 2, cabezal: [1, 1], celdas: at(1, 1, { negro: 1, rojo: 2 }) }, esperado: { celdas: at(1, 1, { negro: 7, rojo: 2 }), cabezal: [1, 1] } },
    ],
    hints: ['Con repeat, ¿cuántas veces hay que poner?'],
    solucion: `procedure Poner6DeColorNegro()\n${contrato('Poner 6 bolitas negras en la celda actual.')}\n{\n  repeat (6) { Poner(Negro) }\n}\n`,
  },
  {
    file: U3 + '04-p3-y-6-verdes',
    contratos: 'completo',
    ejecutar: 'Poner6DeColorVerde()',
    estructura: [{ define_procedimiento: 'Poner6DeColorVerde' }, { usa: 'repeticion' }],
    tablero: { ancho: 3, alto: 3, cabezal: [1, 1] },
    tests: [
      { nombre: 'Celda vacía', inicial: { ancho: 1, alto: 1 }, esperado: { celdas: at(0, 0, { verde: 6 }), cabezal: [0, 0] } },
      { nombre: 'Celda con bolitas', inicial: { ancho: 2, alto: 1, cabezal: [1, 0], celdas: at(1, 0, { verde: 4, azul: 1 }) }, esperado: { celdas: at(1, 0, { verde: 10, azul: 1 }), cabezal: [1, 0] } },
    ],
    hints: ['Igual que el anterior, otro color. ¿Notás el patrón? Lo vamos a generalizar con parámetros.'],
    solucion: `procedure Poner6DeColorVerde()\n${contrato('Poner 6 bolitas verdes en la celda actual.')}\n{\n  repeat (6) { Poner(Verde) }\n}\n`,
  },
  {
    file: U3 + '05-p3-dibujando-un-rectangulo-con-repeticiones',
    contratos: 'completo',
    ejecutar: 'DibujarRectánguloRojoYNegroDe5x3()',
    estructura: [{ define_procedimiento: 'DibujarRectánguloRojoYNegroDe5x3' }, { usa: 'repeticion' }],
    tablero: { ancho: 5, alto: 3, cabezal: [0, 0] },
    tests: [
      { nombre: 'Tablero justo de 5x3', inicial: { ancho: 5, alto: 3 }, esperado: { celdas: rect(0, 0, 5, 3, { negro: 1, rojo: 1 }), cabezal: 'ignorar' } },
      { nombre: 'Tablero 8x6 desde (2,2)', inicial: { ancho: 8, alto: 6, cabezal: [2, 2] }, esperado: { celdas: rect(2, 2, 5, 3, { negro: 1, rojo: 1 }), cabezal: 'ignorar' } },
    ],
    hints: [
      'Reusá la estrategia de P2 "Por arriba": líneas de 5 celdas, una sobre la otra.',
      'La línea: repeat (4) { PonerUnaNegraYUnaRoja() Mover(Este) } y una más al final.',
      'Para volver al inicio de la línea: repeat (4) { Mover(Oeste) }.',
    ],
    solucion: `procedure DibujarRectánguloRojoYNegroDe5x3()
${contrato('Poner un rectángulo sólido de 5x3 con una negra y una roja por celda, hacia el Este y el Norte.', '* Hay al menos 4 celdas al Este y 2 al Norte de la celda actual.')}
{
  repeat (2) {
    DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()
    Mover(Norte)
  }
  DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()
}

procedure DibujarLíneaRojaYNegraDeTamaño5HaciaElEste()
${contrato('Poner una negra y una roja en 5 celdas hacia el Este, dejando el cabezal en la celda inicial.', '* Hay al menos 4 celdas al Este de la celda actual.')}
{
  repeat (4) {
    PonerUnaNegraYUnaRoja()
    Mover(Este)
  }
  PonerUnaNegraYUnaRoja()
  repeat (4) { Mover(Oeste) }
}

procedure PonerUnaNegraYUnaRoja()
${contrato('Poner una negra y una roja en la celda actual.')}
{
  Poner(Negro)
  Poner(Rojo)
}
`,
  },
  {
    file: U3 + '06-p3-pintando-el-tablero',
    contratos: 'completo',
    ejecutar: 'PintarElTableroDeAzul()',
    estructura: [{ define_procedimiento: 'PintarElTableroDeAzul' }, { usa: 'repeticion' }],
    tablero: { ancho: 10, alto: 7, cabezal: [0, 0] },
    tests: [
      { nombre: 'Desde la esquina suroeste', inicial: { ancho: 10, alto: 7 }, esperado: { celdas: rect(0, 0, 10, 7, { azul: 1 }), cabezal: 'ignorar' } },
      { nombre: 'Desde el medio del tablero', inicial: { ancho: 10, alto: 7, cabezal: [5, 3] }, esperado: { celdas: rect(0, 0, 10, 7, { azul: 1 }), cabezal: 'ignorar' } },
    ],
    hints: [
      'El cabezal puede estar en cualquier celda: empezá yendo a una esquina con IrAlBorde.',
      'Subtarea sugerida: PintarFilaDeAzul(), que pinta las 10 celdas de una fila y vuelve al Oeste.',
      'Son 7 filas: repetí pintar fila y subir 6 veces, y pintá la última.',
    ],
    solucion: `procedure PintarElTableroDeAzul()
${contrato('Poner exactamente una bolita azul en cada celda del tablero.', '* El tablero tiene 10 columnas y 7 filas, y está vacío.')}
{
  IrAlBorde(Sur)
  IrAlBorde(Oeste)
  repeat (6) {
    PintarFilaDeAzul()
    Mover(Norte)
  }
  PintarFilaDeAzul()
}

procedure PintarFilaDeAzul()
${contrato('Poner una azul en las 10 celdas de la fila desde la actual hacia el Este, y volver a la celda inicial.', '* Hay al menos 9 celdas al Este de la celda actual.')}
{
  repeat (9) {
    Poner(Azul)
    Mover(Este)
  }
  Poner(Azul)
  IrAlBorde(Oeste)
}
`,
  },
);

// ───────────── Unidad 4 (ejercicios propios) ─────────────
const U4 = '04-parametros/ejercicios/';
specs.push(
  {
    file: U4 + '01-u4-poner-de-color',
    slug: 'u4-poner-de-color',
    titulo: 'Poner N de un color',
    seccion: 'Parámetros',
    enunciado: `En la unidad anterior escribimos \`Poner6DeColorNegro()\` y \`Poner6DeColorVerde()\`, que son casi iguales. Con parámetros podemos escribir un único procedimiento.

Escribir el procedimiento \`Poner_DeColor_(cantidad, color)\` que ponga \`cantidad\` bolitas de color \`color\` en la celda actual.

Recordá documentar los parámetros en el contrato:

\`\`\`gobstones
procedure Poner_DeColor_(cantidad, color)
  /*
    PROPÓSITO: ...
    PRECONDICIONES: ...
    PARÁMETROS:
      * cantidad: Número - ...
      * color: Color - ...
  */
\`\`\``,
    contratos: 'completo',
    ejecutar: 'Poner_DeColor_(6, Negro)',
    estructura: [{ define_procedimiento: 'Poner_DeColor_' }, { usa: 'parametros' }],
    tablero: { ancho: 3, alto: 3, cabezal: [1, 1] },
    tests: [
      { nombre: 'Poner_DeColor_(6, Negro)', ejecutar: 'Poner_DeColor_(6, Negro)', inicial: { ancho: 1, alto: 1 }, esperado: { celdas: at(0, 0, { negro: 6 }), cabezal: [0, 0] } },
      { nombre: 'Poner_DeColor_(3, Verde) con verdes previas', ejecutar: 'Poner_DeColor_(3, Verde)', inicial: { ancho: 2, alto: 1, cabezal: [1, 0], celdas: at(1, 0, { verde: 2 }) }, esperado: { celdas: at(1, 0, { verde: 5 }), cabezal: [1, 0] } },
      { nombre: 'Poner_DeColor_(0, Rojo) no pone nada', ejecutar: 'Poner_DeColor_(0, Rojo)', inicial: { ancho: 1, alto: 1 }, esperado: { celdas: {} } },
    ],
    hints: ['El parámetro se usa como cualquier valor: repeat (cantidad) { ... }.', 'Adentro del repeat: Poner(color). Sin mayúscula: color es el parámetro, no un color fijo.'],
    solucion: `procedure Poner_DeColor_(cantidad, color)
  /*
    PROPÓSITO: Poner cantidad bolitas de color color en la celda actual.
    PRECONDICIONES: Ninguna.
    PARÁMETROS:
      * cantidad: Número - la cantidad de bolitas a poner.
      * color: Color - el color de las bolitas a poner.
  */
{
  repeat (cantidad) { Poner(color) }
}
`,
  },
  {
    file: U4 + '02-u4-mover-veces-hacia',
    slug: 'u4-mover-veces-hacia',
    titulo: 'Mover N veces hacia',
    seccion: 'Parámetros',
    enunciado: `Generalizar \`Mover3VecesAlNorte()\` y \`Mover3VecesAlEste()\`: escribir \`Mover_VecesAl_(cantidad, dirección)\` que mueva el cabezal \`cantidad\` celdas en la dirección dada.

¿Cuál es la precondición? Tiene que mencionar a los parámetros.`,
    contratos: 'completo',
    ejecutar: 'Mover_VecesAl_(3, Norte)',
    estructura: [{ define_procedimiento: 'Mover_VecesAl_' }, { usa: 'parametros' }],
    tablero: { ancho: 5, alto: 5, cabezal: [0, 0] },
    tests: [
      { nombre: 'Mover_VecesAl_(3, Norte)', ejecutar: 'Mover_VecesAl_(3, Norte)', inicial: { ancho: 1, alto: 4 }, esperado: { cabezal: [0, 3] } },
      { nombre: 'Mover_VecesAl_(2, Oeste)', ejecutar: 'Mover_VecesAl_(2, Oeste)', inicial: { ancho: 5, alto: 2, cabezal: [4, 1] }, esperado: { cabezal: [2, 1] } },
      { nombre: 'Sin lugar: BOOM', ejecutar: 'Mover_VecesAl_(4, Este)', inicial: { ancho: 3, alto: 1 }, esperado: { boom: true } },
    ],
    hints: ['Es la misma idea que Poner_DeColor_: repeat (cantidad) con Mover(dirección) adentro.', 'Precondición: "Hay al menos cantidad celdas en la dirección dada desde la celda actual."'],
    solucion: `procedure Mover_VecesAl_(cantidad, dirección)
  /*
    PROPÓSITO: Mover el cabezal cantidad celdas hacia dirección.
    PRECONDICIONES:
      * Hay al menos cantidad celdas hacia dirección desde la celda actual.
    PARÁMETROS:
      * cantidad: Número - la cantidad de celdas a mover.
      * dirección: Dirección - hacia dónde mover.
  */
{
  repeat (cantidad) { Mover(dirección) }
}
`,
  },
  {
    file: U4 + '03-u4-linea-de-color-hacia',
    slug: 'u4-linea-de-color-hacia',
    titulo: 'Línea de un color hacia una dirección',
    seccion: 'Parámetros',
    enunciado: `Escribir \`DibujarLíneaDe_Hacia_DeLargo_(color, dirección, largo)\` que, repetidamente, ponga una bolita de \`color\` en la celda actual y avance una celda hacia \`dirección\`, \`largo\` veces. Al terminar, el cabezal queda en la celda siguiente al final de la línea.

Por ejemplo, \`DibujarLíneaDe_Hacia_DeLargo_(Rojo, Este, 3)\` desde (0,0) pone rojas en (0,0), (1,0) y (2,0) y deja el cabezal en (3,0).

¿Cuál es la precondición? Tiene que mencionar a los parámetros.`,
    contratos: 'completo',
    ejecutar: 'DibujarLíneaDe_Hacia_DeLargo_(Rojo, Este, 3)',
    estructura: [{ define_procedimiento: 'DibujarLíneaDe_Hacia_DeLargo_' }, { usa: 'parametros' }],
    tablero: { ancho: 5, alto: 5, cabezal: [0, 0] },
    tests: [
      { nombre: 'Rojo, Este, 3', ejecutar: 'DibujarLíneaDe_Hacia_DeLargo_(Rojo, Este, 3)', inicial: { ancho: 4, alto: 1 }, esperado: { celdas: rect(0, 0, 3, 1, { rojo: 1 }), cabezal: [3, 0] } },
      { nombre: 'Azul, Norte, 2', ejecutar: 'DibujarLíneaDe_Hacia_DeLargo_(Azul, Norte, 2)', inicial: { ancho: 3, alto: 5, cabezal: [1, 1] }, esperado: { celdas: rect(1, 1, 1, 2, { azul: 1 }), cabezal: [1, 3] } },
      { nombre: 'Verde, Oeste, 2', ejecutar: 'DibujarLíneaDe_Hacia_DeLargo_(Verde, Oeste, 2)', inicial: { ancho: 4, alto: 1, cabezal: [3, 0] }, esperado: { celdas: rect(2, 0, 2, 1, { verde: 1 }), cabezal: [1, 0] }, oculto: true },
      { nombre: 'Sin lugar: BOOM', ejecutar: 'DibujarLíneaDe_Hacia_DeLargo_(Rojo, Este, 3)', inicial: { ancho: 3, alto: 1 }, esperado: { boom: true } },
    ],
    hints: [
      'Lo que se repite es "poner y avanzar": repeat (largo) { ... }.',
      'Adentro: Poner(color) y Mover(dirección), usando los parámetros.',
      'Precondición: hay al menos largo celdas hacia dirección desde la actual (porque avanza también después de la última).',
    ],
    solucion: `procedure DibujarLíneaDe_Hacia_DeLargo_(color, dirección, largo)
  /*
    PROPÓSITO: Poner una bolita de color en largo celdas desde la actual hacia dirección, dejando el cabezal en la celda siguiente al final de la línea.
    PRECONDICIONES:
      * Hay al menos largo celdas hacia dirección desde la celda actual.
    PARÁMETROS:
      * color: Color - color de las bolitas.
      * dirección: Dirección - hacia dónde se dibuja la línea.
      * largo: Número - cantidad de celdas de la línea.
  */
{
  repeat (largo) {
    Poner(color)
    Mover(dirección)
  }
}
`,
  },
);

// ───────────── escritura ─────────────
for (const s of specs) {
  const yamlPath = join(ROOT, s.file + '.yaml');
  const prev = existsSync(yamlPath) ? (parse(readFileSync(yamlPath, 'utf8')) as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {
    slug: s.slug ?? prev.slug,
    titulo: s.titulo ?? prev.titulo,
    seccion: s.seccion ?? prev.seccion,
    fuente: prev.fuente,
    enunciado: s.enunciado ?? prev.enunciado,
    contratos: s.contratos,
    ...(s.ejecutar && s.ejecutar !== 'program' ? { ejecutar: s.ejecutar } : {}),
    ...(s.plantilla ? { plantilla: s.plantilla } : {}),
    ...(s.estructura?.length ? { estructura: s.estructura } : {}),
    ...((s as { limite_pasos?: number }).limite_pasos ? { limite_pasos: (s as { limite_pasos?: number }).limite_pasos } : {}),
    tablero: s.tablero,
    tests: s.tests,
    hints: s.hints,
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  writeFileSync(yamlPath, stringify(out, { lineWidth: 0, flowCollectionPadding: true }));
  writeFileSync(join(ROOT, s.file + '.solucion.gbs'), s.solucion);
  console.log('ok', s.file);
}

// "Parece pero no es" es una pregunta conceptual: pasa a actividad (no bloquea la progresión)
const pareceFile = join(ROOT, '01-programas-y-contratos/ejercicios/05-p1-parece-pero-no-es.yaml');
if (existsSync(pareceFile)) {
  const ex = parse(readFileSync(pareceFile, 'utf8'));
  const unitPath = join(ROOT, '01-programas-y-contratos/unidad.yaml');
  const unit = parse(readFileSync(unitPath, 'utf8'));
  unit.actividades_papel = [{ titulo: ex.titulo, enunciado: ex.enunciado }, ...(unit.actividades_papel ?? [])];
  writeFileSync(unitPath, stringify(unit, { lineWidth: 0 }));
  rmSync(pareceFile);
  console.log('movido a actividades:', ex.titulo);
}
