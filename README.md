# Plataforma Gobstones — MVP

Monorepo (npm workspaces, TypeScript):

| Paquete | Qué hace |
|---|---|
| `packages/lang-core` | Parser, intérprete, chequeo de herramientas bloqueadas, contratos, estructura y tests de Gobstones. Corre igual en el navegador y en el servidor. |
| `packages/content` | Esquema (Zod) y cargador del contenido YAML. Valida todo o nada y verifica las soluciones de referencia. |
| `apps/server` | API (Fastify + Postgres, o PGlite en desarrollo): login con contraseña temporal, progresión, entregas, revisiones, comentarios con respuestas, avisos (en la app y por mail), pistas vistas, tablero de cursos, tablero del equipo docente, administración. |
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

## Cursos

Un curso solo agrupa alumnos: sirve para filtrar el progreso y la bandeja, y para compartir resoluciones o invitar a una clase en vivo
con todo el curso. No da ni quita permisos: todos los docentes y ayudantes ven todos los
cursos y todo el progreso. Un alumno puede estar en varios. Se crean en Administración → Cursos, se
asignan en Administración → Usuarios, o con una cuarta columna `curso` en el CSV de importación
(los cursos que no existen se crean).

## Contraseñas

- Alta: contraseña temporal por mail, vale 14 días, y se cambia obligatoriamente al primer ingreso.
- **Olvidé mi contraseña** (en el login): llega un enlace de un solo uso que vale 1 hora; al usarlo se
  cierran las otras sesiones. La respuesta es la misma exista o no el email, y se manda como mucho un
  mail por minuto por usuario.

## Despliegue

Una sola imagen Docker sirve la API y la web compilada (`Dockerfile`). `docker-compose.yml` levanta la
app con Postgres, el backup diario y, si se configuran, la copia cifrada en Google Drive y el túnel de
Cloudflare. La guía completa (backups, Mac mini, seguridad, mudanza) está en
[docs/servidor-propio.md](docs/servidor-propio.md); acá va lo necesario para tenerla andando.

### Requisitos del servidor

**Hardware**

| | Mínimo | Recomendado (un curso entero, con clases en vivo) |
|---|---|---|
| CPU | 1 vCPU (x86-64 o ARM) | 2 vCPU |
| RAM | 2 GB | 4 GB |
| Disco | 20 GB | 40 GB (SSD) |

Referencia medida en producción, en reposo: la app usa ~100 MB de RAM y Postgres ~35 MB. En disco, las
imágenes ocupan ~2 GB; la caché de construcción de Docker crece con cada actualización (limpiarla con
`docker builder prune`), y los backups rotados (7 diarios, 4 semanales, 12 mensuales) arrancan en ~150 MB
y crecen con el código de los alumnos. La mayor carga es la clase en vivo: cada participante consulta
al servidor una vez por segundo.

**Software**

- Linux (por ejemplo Ubuntu 24.04 LTS) con Docker Engine y el plugin `docker compose`, o macOS con
  [OrbStack](https://orbstack.dev) o Docker Desktop.
- `git`. No hace falta Node: la imagen se construye dentro de Docker.

**Acceso y red**

- SSH a la máquina con un usuario que pueda usar Docker (grupo `docker` o `sudo`).
- **Salida** a internet: GitHub (bajar el repo), Docker Hub y el registro de npm (construir la imagen),
  el servidor SMTP (puerto 465 o 587) y, si se usan, Cloudflare (túnel, puerto 443) y Google Drive (backups).
- **Entrada**, una de dos:
  - **Túnel de Cloudflare** (lo que usa hoy la app): no se abre ningún puerto; hace falta un dominio
    o subdominio administrado en Cloudflare.
  - **Proxy con HTTPS** de la institución en los puertos 80/443, que reenvíe a la app (puerto 3000).
    En ese caso `ESCUCHAR_EN=0.0.0.0` y `TRUST_PROXY=0` en `.env`.
- Una cuenta de mail para mandar (relay SMTP institucional o Gmail con contraseña de aplicación): sin
  mail no llegan las contraseñas temporales ni "Olvidé mi contraseña".
- Un lugar fuera de la máquina para los backups (Google Drive con `scripts/configurar-drive.sh`, u otro).

### Bajar el repo y desplegar

1. Clonar el repo:
   ```bash
   git clone https://github.com/fcherchyk/unq-inpr.git
   cd unq-inpr
   ```
2. Crear la configuración a partir del ejemplo (`.env` no se sube al repo):
   ```bash
   cp .env.example .env
   ```
   Completar por lo menos:
   - `APP_URL`: la dirección pública, con `https://`.
   - `POSTGRES_PASSWORD`: una clave larga al azar (`openssl rand -hex 16`).
   - `SMTP_URL` y `MAIL_FROM`: el mail saliente.
   - `TUNNEL_TOKEN`: si se publica con el túnel de Cloudflare (ver la guía).
3. Construir y levantar (la primera vez tarda unos minutos):
   ```bash
   docker compose up -d --build
   ```
   Con túnel: `docker compose --profile tunel up -d --build`, o `COMPOSE_PROFILES=tunel` en `.env`.
4. Comprobar que anda: `docker compose ps` debe mostrar la app como `healthy`, y
   `curl http://localhost:3000/api/salud` responde. La app queda en `http://localhost:3000` (solo desde
   esa máquina) y en `APP_URL` desde afuera.
5. Con la base vacía se crea el **admin inicial `admin` / `admin1234`**. Entrar con él, crear tu propio
   admin en Administración → Usuarios, entrar con ese y borrar el inicial. Hacerlo **antes** de publicar
   la app: esa contraseña figura en este repo. En producción no se cargan los usuarios de prueba.
6. Primeros pasos en la app: cargar los cursos y los alumnos (Administración → Usuarios, por CSV), escribir
   la Bienvenida, los Accesos y el Reglamento (Administración → Páginas y novedades) y habilitar las
   herramientas a medida que avanza la cursada (las de la primera unidad ya lo están).
7. Configurar la copia de los backups fuera de la máquina: `scripts/configurar-drive.sh` (ver la guía).

### Actualizar

```bash
scripts/actualizar.sh
```

Hace un backup, frena si hay tests editados desde la app sin subir al repo, baja el código nuevo
(`git pull`), reconstruye y reinicia (~1 minuto sin servicio). Los cambios de la base y del contenido se
aplican solos al arrancar. Con `--sin-pull` despliega el código que ya está en la carpeta, sin bajar nada.
Conviene hacerlo fuera del horario de clase.

El compose también hace un **backup diario** (base + contenido) con rotación en `./backups/`. Scripts:
`scripts/backup.sh` (ahora), `scripts/restaurar.sh <carpeta>`, `scripts/configurar-drive.sh` (copia cifrada del
último día y la última semana en Google Drive) y `scripts/bajar-drive.sh`. Sin Docker:
`npm ci && npm run build && npm start` (Node 26 y un Postgres en `DATABASE_URL`).

### Variables de entorno

| Variable | Para qué |
|---|---|
| `NODE_ENV=production` | sin usuarios de prueba, escucha en 0.0.0.0, sirve la web compilada |
| `APP_URL` | dirección pública (enlaces de los mails); con `https` las cookies son seguras |
| `DATABASE_URL` | Postgres; sin ella usa PGlite en `DATA_DIR` |
| `SMTP_URL`, `MAIL_FROM` | mail saliente; sin `SMTP_URL` los mails quedan en `DATA_DIR/outbox` |
| `PORT` / `API_PORT` | puerto (en desarrollo, `API_PORT`, por defecto 3001) |
| `CONTENT_DIR`, `DATA_DIR`, `WEB_DIR` | carpetas de contenido, datos y web compilada |
| `POSTGRES_PASSWORD` | clave de la base que arma docker-compose |
| `PUERTO`, `ESCUCHAR_EN` | puerto local de la app (3000) y desde dónde se la ve (`127.0.0.1`: solo esa máquina; `0.0.0.0`: la red, detrás de un proxy con HTTPS) |
| `TRUST_PROXY` | `1` (por defecto): la IP real sale de los encabezados del túnel; `0` si se expone con `ESCUCHAR_EN=0.0.0.0` |
| `TUNNEL_TOKEN`, `COMPOSE_PROFILES` | token del túnel de Cloudflare; servicios opcionales a levantar (`tunel`, `drive`) |
| `BACKUP_HORA`, `TZ` | hora del backup diario y zona horaria |
| `INACTIVIDAD_MIN` | minutos sin actividad hasta que se cierra la sesión (30) |

Los tests editados desde la app se escriben en `CONTENT_DIR`: en Docker conviene que sea un volumen
(el compose ya lo hace) y llevar esos cambios al repo. `GET /api/salud` responde si la app y la base
están bien.

**CI** (`.github/workflows/ci.yml`, en cada push y PR): tipos, validación del contenido, tests con
PGlite, tests del servidor contra un Postgres real, build de la web, y construir y arrancar la imagen.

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

### Primitivas y biblioteca

En cada ejercicio de texto, la solapa **Primitivas** muestra lo que se puede usar sin definirlo, como un
archivo con la firma y el contrato de cada cosa (sin la implementación, que la pone el sistema):

- **Del ejercicio**: lo que define su `api:` (el código dado; el staff puede ver la implementación).
- **Biblioteca**: lo que definió el alumno en los ejercicios de biblioteca que ya resolvió (tests OK o
  marcado OK por el staff). Un ejercicio es de biblioteca con `biblioteca: true` (lo que piden sus
  `define_...`, o todo lo que define la solución) o `biblioteca: [Nombre, ...]`; si no se dice, cuenta como
  de biblioteca si el enunciado dice "BIBLIOTECA". La implementación es la de la solución de referencia
  (`.solucion.gbs`) o, si no hay, la última entrega del alumno. Si el alumno define algo con el mismo
  nombre, vale lo suyo.
- **Gobstones**: comandos, expresiones y valores primitivos, solo los que habilitan las herramientas ya vistas.

En el editor, autocompletar ofrece todo eso más las palabras clave de las herramientas habilitadas y los
valores (colores, direcciones, booleanos); Ctrl/⌘+clic sobre una primitiva abre su firma y contrato.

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
