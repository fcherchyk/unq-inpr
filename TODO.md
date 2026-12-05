# Pendientes

## Indagación con bloques — unidad 1 (P1)

Actividades del curso de Gobstones Jr que están importadas pero **ocultas** (`oculto: true`) porque no se
pueden corregir solas. Hay que decidir cómo se resuelven (¿se dan por hechas al ejecutarlas? ¿las revisa la
cátedra? ¿se les escriben tests?) y recién ahí mostrarlas.

| Actividad | Archivo | Por qué |
|---|---|---|
| La simulación de le docente robot | `content/unidades/01-programas-y-contratos/ejercicios/00-jr-01-01-01-la-simulacion-de-le-docente-robot.yaml` | Exploración: solo se ejecuta un programa ya armado, no hay solución para comparar. |
| El docente, el granjero y las bolitas | `content/unidades/01-programas-y-contratos/ejercicios/00-jr-01-01-02-el-docente-el-granjero-y-las-bolitas.yaml` | Exploración sin solución para comparar. |
| Haz lo que yo digo… | `content/unidades/01-programas-y-contratos/ejercicios/00-jr-01-06-01-haz-lo-que-yo-digo.yaml` | Exploración sin solución para comparar. |
| Puede fallar | `content/unidades/01-programas-y-contratos/ejercicios/00-jr-01-06-02-puede-fallar.yaml` | Exploración de errores (BOOM): el resultado esperado es que falle. |

## Otros pendientes de las actividades de Gobstones Jr

- Listas, registros y `choose` en el lenguaje: 22 actividades (unidades 10 y 11, y algunas de 4, 8 y 9) quedan como borrador.
- Vestimentas que escriben texto en lugar de una imagen (las cartas de las unidades 10 y 11).
- Programas interactivos (`InteractiveProgram`).
- Los tests editados por un docente desde la plataforma en una actividad importada se pierden si se vuelve a correr `scripts/importar-jr.ts`.

## Avisos de estilo del código (sugerencias, no bloquean la entrega)

Hoy la corrección no mira la indentación ni la anidación. Agregar **advertencias** (no errores: la entrega
se aprueba igual) en el editor mientras se escribe y en el resultado de "Probar" / "Entregar":

- **Indentación**: cada bloque `{ }` un nivel más adentro que su encabezado (`program`, `procedure`,
  `function`, `repeat`, `while`, `if`/`elseif`/`else`), el `}` alineado con su encabezado y la misma unidad
  en todo el archivo. Ofrecer "Arreglar indentación" (reindentar el archivo) desde el aviso.
- **Anidación**: como máximo un bloque de control adentro del cuerpo de un procedimiento, función o
  programa. Si hay un bloque adentro de otro (por ejemplo un `if` adentro de un `repeat`), sugerir sacar
  el de adentro a una subtarea: "Este `if` está adentro de un `repeat`: ¿y si lo hacés un procedimiento
  (por ejemplo `ProcesarCelda()`)?", marcando la línea del bloque de adentro.

A decidir: si el nivel se configura por ejercicio (como `contratos:`) o por unidad, si el staff ve estos
avisos en la revisión, y si cuentan en el Tablero (por ejemplo, "entregas con avisos de estilo").
