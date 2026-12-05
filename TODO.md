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

## Avisos de estilo del código: lo que falta

Hechos (indentación y anidación como advertencias que no bloquean, "Arreglar indentación", y en los
resultados de Probar/Entregar). Falta decidir: si se configuran por ejercicio (como `contratos:`) o por
unidad, y si cuentan en el Tablero (por ejemplo, "entregas con avisos de estilo"). La sugerencia de
subtarea solo aparece con "procedimientos" habilitado.

## Clase en vivo y resoluciones compartidas: lo que falta

- En la clase en vivo, poder ejecutar el código sobre el tablero (hoy se ve y se edita el código, pero
  para correrlo hay que abrir el ejercicio).
- La clase en vivo se sincroniza consultando al servidor cada segundo; si se usa con cursos grandes,
  pasar a WebSocket/SSE.
- Una resolución compartida es una copia del momento: si quien la compartió cambia su código, tiene que
  compartirla de nuevo.
