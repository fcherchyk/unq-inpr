# Plataforma Gobstones — MVP

Monorepo (npm workspaces, TypeScript):

| Paquete | Qué hace |
|---|---|
| `packages/lang-core` | Parser, intérprete, chequeo de herramientas bloqueadas, contratos, estructura y tests de Gobstones. Corre igual en el navegador y en el servidor. |
| `packages/content` | Esquema (Zod) y cargador del contenido YAML. Valida todo o nada y verifica las soluciones de referencia. |
| `apps/server` | API (Fastify + PGlite): login con contraseña temporal, progresión, entregas, revisiones, comentarios, administración. |
| `apps/web` | Cliente (React + Vite + CodeMirror): guía con videos y resúmenes, editor, tablero paso a paso, bandeja de revisión, progreso, admin. |
| `content/` | Guía por defecto: 11 unidades, 13 herramientas, videos del canal y ejercicios de las guías P1–P11. |

## Correr

```bash
npm install
npm run dev          # servidor en :3001 y web en http://localhost:5173
npm test             # tests de lang-core y del servidor
npm run typecheck
npm run content:check  # valida content/ y verifica las soluciones
```

La primera vez que arranca con la base vacía carga los usuarios de prueba de
`apps/server/dev-seed.json` (admin, docente, ayudante y alumnos). Los mails (contraseñas
temporales) se escriben en `data/outbox/`. Para empezar de cero, borrar `data/`.

Cuentas personales de desarrollo: `apps/server/dev-seed.local.json` (no se versiona). Se aplica en
cada arranque y solo agrega usuarios o perfiles que falten.

## Perfiles

Un usuario puede tener varios perfiles (alumno, ayudante, docente, admin). Si tiene más de uno, lo
elige en **Mi perfil** (clic en su nombre, arriba a la derecha) y queda guardado para la próxima vez
que entre. El admin agrega o quita perfiles desde Administración → Usuarios; importar un email que
ya existe con otro rol le agrega ese perfil.

Variables: `API_PORT` (3001), `DATA_DIR` (`./data`), `CONTENT_DIR` (`./content`), `APP_URL`.

## Progresión

- Estados por alumno y ejercicio: `bloqueado → disponible → en_progreso → tests_fallidos → tests_ok`.
- Los ejercicios van en orden: uno está disponible cuando el anterior pasó los tests **y** todas
  las herramientas de su unidad están habilitadas (las habilita el admin).
- Una vez en `tests_ok` no se pierde aunque una entrega posterior falle.
- Marca de revisión: `to_review` (la pide el alumno; se cuentan los pedidos por unidad),
  `reviewed_ok` y `commented` (ayudante o docente), `rework` (solo docente). Si después de un
  `rework` el alumno vuelve a aprobar, la marca vuelve a `to_review`.

## Contenido

`content/unidades/NN-slug/unidad.yaml` + `ejercicios/*.yaml`. Un ejercicio con
`<archivo>.solucion.gbs` al lado se verifica: la solución debe aprobar usando solo las
herramientas habilitadas hasta su unidad. `borrador: true` = sin tests (no se aprueba solo).

Unidades 1–4 tienen tests. Unidades 5–11 están importadas de las guías como borradores.
Un borrador no frena la progresión: el siguiente ejercicio se habilita igual.

### Editor de código

Tab indenta y Shift+Tab desindenta (con varias líneas seleccionadas, a todas). Enter indenta según las
llaves abiertas. F12 o Cmd/Ctrl+clic sobre un nombre va a su definición; al pasar el mouse muestra la
firma y el contrato (PROPÓSITO / PRECONDICIONES) de procedimientos y funciones, incluidos los del código
disponible del ejercicio, y una descripción de las primitivas. Ctrl+Espacio autocompleta. Para salir del
editor con el teclado: Esc y después Tab.

### Editar tests desde la app

Docentes y admin ven una solapa **Tests** en cada ejercicio con los tests en YAML. Al guardar, el
servidor valida el formato, escribe el YAML del ejercicio en `content/` (sin tocar el resto del
archivo) y recarga el contenido verificando la solución de referencia: si algo falla, el archivo vuelve
a como estaba y se muestra el error. Ojo: en las actividades de Gobstones Jr, volver a correr el
importador pisa los tests editados.

### Actividades de indagación con bloques (Gobstones Jr)

Cada unidad empieza con las actividades del curso de Gobstones Jr
[curso-InPr-UNQ](https://github.com/gobstonescursos/curso-InPr-UNQ) (`modo: bloques`), que se resuelven
con bloques (Blockly) como en Gobstones Jr. Los bloques generan Gobstones texto: eso es lo que se guarda,
se corrige y se revisa (los bloques viajan en un comentario al final). El editor tiene dos solapas,
**Bloques** (solo en estas actividades) y **Código**, editable: si se edita el código a mano, eso es lo
que se corre y se entrega hasta que se vuelvan a tocar los bloques. Usar una herramienta que todavía
no se vio da error al ejecutar, probar o entregar. Se importan con:

```bash
npx tsx scripts/importar-jr.ts <carpeta Proyectos del repo curso-InPr-UNQ>
```

El importador trae el enunciado (imágenes a `content/media/jr/`), los tableros, los procedimientos propios
de cada actividad (`api`, que se usan como primitivas aunque tengan parámetros), los bloques visibles, los
bloques iniciales y la vestimenta. Los tests salen de correr la solución del curso sobre cada tablero.
Las actividades que usan listas o registros, o cuya solución usa herramientas de unidades posteriores,
quedan como borrador.
