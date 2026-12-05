import { FEATURES, type FeatureId } from '@pg/lang-core';
import { z } from 'zod';

const featureIds = Object.keys(FEATURES) as [FeatureId, ...FeatureId[]];
export const Feature = z.enum(featureIds);

const balls = z
  .object({ azul: z.number().int().min(0), negro: z.number().int().min(0), rojo: z.number().int().min(0), verde: z.number().int().min(0) })
  .partial()
  .strict();

const cellKey = z.string().regex(/^\s*\d+\s*,\s*\d+\s*$/, 'Las celdas se escriben "x,y"');

export const BoardSpec = z
  .object({
    ancho: z.number().int().min(1).max(30),
    alto: z.number().int().min(1).max(30),
    cabezal: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
    celdas: z.record(cellKey, balls).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    const [x, y] = b.cabezal ?? [0, 0];
    if (x >= b.ancho || y >= b.alto) ctx.addIssue({ code: 'custom', message: `El cabezal (${x},${y}) está fuera del tablero de ${b.ancho}x${b.alto}.` });
    for (const k of Object.keys(b.celdas ?? {})) {
      const [cx, cy] = k.split(',').map((n) => Number(n.trim()));
      if (cx >= b.ancho || cy >= b.alto) ctx.addIssue({ code: 'custom', message: `La celda ${k} está fuera del tablero de ${b.ancho}x${b.alto}.` });
    }
  });

export const StructureCheck = z.union([
  z.object({ define_procedimiento: z.string() }).strict(),
  z.object({ define_funcion: z.string() }).strict(),
  z.object({ usa: Feature }).strict(),
  z.object({ no_usa: z.array(Feature) }).strict(),
  z.object({ invoca: z.string() }).strict(),
]);

export const TestCase = z
  .object({
    nombre: z.string(),
    inicial: BoardSpec,
    /** si falta, se usa el "ejecutar" del ejercicio */
    ejecutar: z.string().optional(),
    esperado: z
      .object({
        celdas: z.record(cellKey, balls).optional(),
        cabezal: z.union([z.tuple([z.number().int(), z.number().int()]), z.literal('ignorar')]).optional(),
        retorno: z.union([z.number(), z.boolean(), z.string()]).optional(),
        boom: z.boolean().optional(),
      })
      .strict(),
    oculto: z.boolean().optional(),
  })
  .strict();

const cantidad = z.union([z.number().int().min(0), z.literal('*'), z.literal('+')]);

/** Imágenes que reemplazan el dibujo de las celdas según sus bolitas (las "vestimentas" de Gobstones Jr). */
export const Vestimenta = z
  .object({
    nombre: z.string(),
    /** se ve con la vestimenta puesta al abrir el ejercicio */
    activa: z.boolean().default(true),
    reglas: z.array(
      z
        .object({
          /** ruta bajo /media */
          imagen: z.string(),
          /** cantidad exacta, '*' (cualquiera) o '+' (al menos una); un color que falta vale 0 */
          cuando: z.object({ azul: cantidad, negro: cantidad, rojo: cantidad, verde: cantidad }).partial().strict(),
          /** si la regla depende de que el cabezal esté (o no) en la celda */
          cabezal: z.boolean().optional(),
        })
        .strict(),
    ),
  })
  .strict();

export const Bloques = z
  .object({
    /** bloques y categorías que se muestran (como el "visible" de Gobstones Jr); si falta, todos */
    visibles: z.array(z.string()).optional(),
    /** se muestran pero no se pueden usar */
    deshabilitados: z.array(z.string()).default([]),
    /** bloques con los que arranca (XML de Gobstones Jr) */
    inicial: z.string().optional(),
  })
  .strict();

export const Exercise = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    titulo: z.string(),
    seccion: z.string().optional(),
    enunciado: z.string(),
    /** código dado (solo lectura) que el alumno puede usar: ve las firmas y los contratos, no la implementación */
    api: z.string().optional(),
    /**
     * ejercicio de biblioteca: lo que define pasa a la biblioteca del alumno cuando lo resuelve, y queda disponible
     * (firma y contrato) en los ejercicios siguientes. true = lo que piden los "define_..." de la estructura (o todo
     * lo que define la solución); o la lista de nombres. Si falta y el enunciado empieza con "BIBLIOTECA", vale true.
     */
    biblioteca: z.union([z.boolean(), z.array(z.string())]).optional(),
    /** código con el que arranca el editor */
    plantilla: z.string().optional(),
    contratos: z.enum(['ninguno', 'proposito', 'completo']).default('completo'),
    estructura: z.array(StructureCheck).default([]),
    limite_pasos: z.number().int().positive().max(1_000_000).optional(),
    /** tablero que se muestra al abrir el ejercicio y con el que corre "Ejecutar" */
    tablero: BoardSpec.optional(),
    /** qué corre "Ejecutar": "program" o una invocación como "Dibujar()" */
    ejecutar: z.string().default('program'),
    tests: z.array(TestCase).default([]),
    hints: z.array(z.string()).default([]),
    /** borrador: el ejercicio todavía no tiene tests y no se puede aprobar automáticamente */
    borrador: z.boolean().default(false),
    /** oculto: se valida pero no aparece en la guía (pendiente, ver TODO.md) */
    oculto: z.boolean().default(false),
    fuente: z.string().optional(),
    /** texto (CodeMirror) o bloques (Blockly, como Gobstones Jr) */
    modo: z.enum(['texto', 'bloques']).default('texto'),
    bloques: Bloques.optional(),
    vestimenta: Vestimenta.optional(),
    /** tableros iniciales para elegir al ejecutar (además de los de los tests visibles) */
    tableros: z.array(BoardSpec).default([]),
  })
  .strict()
  .superRefine((e, ctx) => {
    // the Gobstones Jr activities often have a single board
    const minimo = e.modo === 'bloques' ? 1 : 2;
    if (!e.borrador && e.tests.length < minimo)
      ctx.addIssue({ code: 'custom', message: `Un ejercicio publicado necesita al menos ${minimo} test${minimo > 1 ? 's' : ''} (o marcarse como borrador).` });
  })
  .transform((e) => ({ ...e, tests: e.tests.map((t) => ({ ...t, ejecutar: t.ejecutar ?? e.ejecutar })) }));

export const Slide = z
  .object({
    titulo: z.string(),
    puntos: z.array(z.string()).default([]),
    codigo: z.string().optional(),
  })
  .strict();

export const Video = z
  .object({
    youtube: z.string().regex(/^[\w-]{11}$/),
    titulo: z.string(),
    duracion: z.string().optional(),
    capitulos: z.array(z.object({ t: z.string(), titulo: z.string() }).strict()).default([]),
    diapositivas: z.array(Slide).default([]),
  })
  .strict();

export const Tool = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    nombre: z.string(),
    descripcion: z.string(),
    habilita: z.array(Feature),
  })
  .strict();

export const PaperActivity = z.object({ titulo: z.string(), enunciado: z.string() }).strict();

export const Unit = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    numero: z.number().int().min(1),
    titulo: z.string(),
    guia: z.string().optional(),
    resumen: z.string().default(''),
    herramientas: z.array(z.string()).default([]),
    videos: z.array(Video).default([]),
    actividades_papel: z.array(PaperActivity).default([]),
  })
  .strict();

export type ExerciseT = z.infer<typeof Exercise>;
export type UnitT = z.infer<typeof Unit>;
export type ToolT = z.infer<typeof Tool>;
export type VideoT = z.infer<typeof Video>;

/** The whole guide, resolved and ordered: what the server stores as a content version. */
export interface Guide {
  titulo: string;
  herramientas: ToolT[];
  unidades: (UnitT & { ejercicios: (ExerciseT & { unidad: string; orden: number; bibliotecaRef?: BibliotecaRef })[] })[];
}

/** what a library exercise adds to the student's library */
export interface BibliotecaRef {
  /** names that become library primitives; null = everything the solution defines */
  nombres: string[] | null;
  /** the reference implementation (the definitions of the reference solution), if there is one; never sent to students for this exercise */
  codigo?: string;
}
