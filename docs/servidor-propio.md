# Servidor propio (Mac mini, servidor de la universidad)

Todo corre con Docker Compose: la app, Postgres y un contenedor que hace el backup diario.

## Qué hay que conservar

| Dato | Dónde vive | Cómo se respalda |
|---|---|---|
| Usuarios, progreso, **código de los alumnos** (borradores y entregas), comentarios, cursos | Postgres (volumen `plataforma_postgres`) | `pg_dump` diario |
| Contenido de la guía, incluidos los tests editados desde la app | volumen `plataforma_contenido` | `tar` diario |
| Configuración y claves | `.env` y `rclone/rclone.conf` (no se suben al repo) | a mano, en un lugar seguro |
| Frase de cifrado de los backups de Drive | solo vos (la muestra `scripts/configurar-drive.sh` una vez) | gestor de contraseñas |

El código de los alumnos **no** está en archivos: está en la base.

## Instalar

1. Instalar Docker: en macOS, [OrbStack](https://orbstack.dev) o Docker Desktop; en Linux, Docker Engine con el plugin compose.
2. Clonar el repo y crear la configuración:
   ```bash
   git clone https://github.com/fcherchyk/unq-inpr.git && cd unq-inpr
   cp .env.example .env
   ```
   Completar en `.env` por lo menos `APP_URL`, `POSTGRES_PASSWORD` (una clave larga al azar: `openssl rand -hex 16`)
   y `SMTP_URL` (sin mail nadie puede usar "Olvidé mi contraseña").
3. Levantar:
   ```bash
   docker compose up -d --build
   ```
4. Con la base vacía se crea el **admin inicial**: usuario `admin`, contraseña `admin1234`. Entrar con él
   (`http://localhost:3000`), crear tu propio admin en Administración → Usuarios, entrar con ese y borrar
   el inicial. Hacerlo **antes** de publicar la app: esa contraseña figura en este repo.

## Backups

- **Automático**: todos los días a `BACKUP_HORA` (por defecto 03:00) en `./backups/`, con rotación
  (7 diarios, 4 semanales, 12 mensuales). Cada backup es una carpeta con `base.dump` y `contenido.tar.gz`,
  y se verifica que el volcado se pueda leer.
- **Ahora**: `scripts/backup.sh`
- **Restaurar**: `scripts/restaurar.sh backups/diarios/<fecha>`. Reemplaza toda la base y el contenido;
  antes hace un backup del estado actual por las dudas.
- **Copia en Google Drive** (importante: un backup en el mismo disco no protege si el disco se rompe).
  El contenedor `drive` pisa en el Drive de una cuenta de Google dos carpetas, `ultimo-dia/` y `ultima-semana/`,
  cada vez que hay un backup nuevo. Se suben **cifrados** (también los nombres de archivo), con una frase que
  hay que guardar fuera de la máquina. Configurarlo una vez:
  1. **Acceso propio en Google Cloud** (el acceso compartido de rclone se retira en 2026), con la cuenta de
     Google donde van los backups, en [console.cloud.google.com](https://console.cloud.google.com):
     1. Crear un proyecto (por ejemplo `inpr-backups`).
     2. Buscar **Google Drive API** y tocar **Habilitar**.
     3. **Google Auth Platform → Comenzar**: nombre de la app, mail de asistencia, público **Externo**, mail de contacto.
     4. **Público → Publicar app**. En modo "Prueba" Google corta el acceso a los 7 días.
     5. **Clientes → Crear cliente → App de escritorio**. Anotar el ID y el secreto de cliente.
  2. Correr el script: pide el ID y el secreto, la frase (Enter genera una) y muestra un enlace para entrar
     con la cuenta de Google.
     ```bash
     scripts/configurar-drive.sh
     ```
  El acceso queda en `rclone/rclone.conf` (no se sube al repo); Google solo le da acceso a los archivos que crea.
  En un servidor sin navegador, entrar con `ssh -L 53682:127.0.0.1:53682 servidor` y abrir el enlace en tu compu.
  Ver qué subió: `docker compose logs drive`.
  Cambiar la frase (genera una nueva y vuelve a subir todo): `scripts/cambiar-frase-drive.sh`.
- **Restaurar desde Drive** (por ejemplo en una máquina nueva: primero `scripts/configurar-drive.sh` pegando la
  frase guardada):
  ```bash
  scripts/bajar-drive.sh ultimo-dia      # o ultima-semana
  scripts/restaurar.sh backups/desde-drive/ultimo-dia
  ```
- **Probar una restauración** una vez por mes (en otra máquina o en una copia).
- Ver el historial de backups: `docker compose logs backup`.

## Reinicios

- Todos los servicios tienen `restart: unless-stopped`: si se caen se levantan solos, y arrancan cuando arranca Docker.
- La app tiene chequeo de salud (`/api/salud`); `docker compose ps` muestra si está `healthy`.
- Las sesiones están en la base: un reinicio no desloguea a nadie. Si la app está caída un momento, el
  borrador del alumno queda en su navegador y se sube cuando vuelve.
- Reiniciar a mano: `docker compose restart app`. Ver qué pasa: `docker compose logs -f app`.

## Actualizar

```bash
scripts/actualizar.sh
```

Hace un backup, revisa que no haya tests editados desde la app sin subir al repo (si los hay, frena y
dice cómo subirlos), baja el código nuevo, reconstruye y reinicia (~1 minuto sin servicio). Al arrancar,
la app importa el contenido nuevo; si tuviera errores, sigue con la versión anterior y lo deja en el log.
Los cambios de la base se aplican solos. Conviene actualizar fuera del horario de clase.

Volver atrás: `git checkout <versión anterior> && scripts/actualizar.sh --sin-pull`, y si la base quedó
incompatible, `scripts/restaurar.sh` con el backup que hizo la actualización.

## Mac mini como servidor (prueba de concepto)

- **Que no se duerma**: Ajustes → Energía: evitar el reposo automático y activar "Arrancar automáticamente
  después de un corte de luz". Por terminal: `sudo pmset -a sleep 0 autorestart 1`.
- **Docker al iniciar**: en OrbStack, Ajustes → "Start at login". Y que la sesión del usuario se abra sola
  (Ajustes → Usuarios → inicio de sesión automático), porque OrbStack corre dentro de la sesión.
- **Publicarlo sin abrir puertos** con un túnel de Cloudflare (HTTPS incluido, no expone tu IP):
  1. Tener un dominio en Cloudflare (gratis si ya tenés uno; también sirve un subdominio).
  2. En Cloudflare Zero Trust → Networks → Tunnels → Create a tunnel (tipo cloudflared). Copiar el token.
  3. En el túnel, agregar un *public hostname* (ej. `inpr.tudominio.com`) apuntando a `http://app:3000`.
  4. En `.env`: `TUNNEL_TOKEN=<token>` y `APP_URL=https://inpr.tudominio.com`.
  5. `docker compose --profile tunel up -d`
  Alternativa sin dominio propio: [Tailscale Funnel](https://tailscale.com/kb/1223/funnel).
- **Para probar un rato** (por ejemplo desde el celular), sin dominio ni cuenta: `scripts/tunel-temporal.sh`
  da una dirección `https://<palabras>.trycloudflare.com` que dura mientras corre (cambia cada vez). Si se piden
  muchas seguidas, Cloudflare deja de dar direcciones nuevas por un rato.
- **Mail**: una cuenta de Gmail con [contraseña de aplicación](https://support.google.com/accounts/answer/185833):
  `SMTP_URL=smtps://cuenta%40gmail.com:<contraseña-de-aplicación>@smtp.gmail.com:465` (límite ~500 mails por día).
- **Datos de alumnos**: antes de usar alumnos reales, consultarlo con la universidad.

## Seguridad al publicarla

Lo que ya hace la app:
- **Límite de intentos**: 5 contraseñas mal por cuenta o 20 por IP en 15 minutos bloquean esa cuenta o IP
  durante 15 minutos; lo mismo con los enlaces de "Olvidé mi contraseña" inválidos. Detrás del túnel la IP
  real sale de los encabezados de Cloudflare (`TRUST_PROXY=1`, el valor por defecto en docker-compose).
  Los contadores están en memoria: reiniciar la app los borra.
- **Solo local**: el puerto 3000 escucha en `127.0.0.1`; desde afuera se entra únicamente por el túnel, con
  HTTPS. `ESCUCHAR_EN=0.0.0.0` en `.env` la abre a la red local (sin HTTPS: solo si hay un proxy en otra máquina);
  en ese caso poner también `TRUST_PROXY=0`.
- **Links de los mails**: usan la dirección pública con la que entró la persona (también la de un túnel
  temporal de `scripts/tunel-temporal.sh`); si el pedido no llegó por el túnel, `APP_URL`.
- **Encabezados de seguridad**: política de contenido (solo scripts propios, Google Fonts y el video de YouTube),
  no se puede meter en un marco de otra página, y con HTTPS el navegador no vuelve a usar HTTP (HSTS).
- Sesión que no se recuerda al cerrar el navegador y vence a los 30 minutos sin actividad.

Lo que tenés que hacer vos:
- `APP_URL` con `https://` (cookies seguras y HSTS).
- Contraseñas largas para todas las cuentas de staff; nada de claves de prueba.
- Mientras sea una prueba, poner **Cloudflare Access** delante (Zero Trust → Access → Applications): solo
  entran los emails que autorices, con un código por mail. Gratis hasta 50 usuarios.
- En la máquina: FileVault, actualizaciones automáticas, firewall de macOS, Docker/OrbStack al día.
- Backups fuera de la máquina y cifrados (tienen el código de los alumnos y los hashes de las contraseñas):
  `scripts/configurar-drive.sh`, y la frase de cifrado guardada en un gestor de contraseñas.

## Mudarse a otra máquina

1. En la máquina nueva: instalar, clonar, copiar el `.env` (cambiar `APP_URL` si cambia el dominio) y `docker compose up -d --build`.
2. En la vieja: `scripts/backup.sh` y `docker compose stop app` (desde acá no se pierde nada).
3. Copiar la carpeta del último backup a la nueva y correr ahí `scripts/restaurar.sh backups/diarios/<fecha> --si`.
4. Apuntar el dominio (o el túnel: mismo `TUNNEL_TOKEN`) a la máquina nueva.

Que una sea ARM (Mac) y otra x86 no importa: la imagen se construye en cada máquina y el volcado no
depende de la arquitectura.

## Qué pedirle a la universidad

- Máquina virtual Linux (Ubuntu 24.04 LTS): 2 vCPU, 4 GB de RAM, 40 GB de disco.
- Acceso SSH con permiso para usar Docker (Docker Engine + compose instalados, o permiso para instalarlos).
- Un subdominio con HTTPS (puertos 80/443, o detrás de su proxy).
- Un relay SMTP institucional (o usuario y clave SMTP de una cuenta institucional).
- Salida a internet hacia GitHub y Docker Hub.
- Dónde guardar los backups fuera de la máquina (o si ya respaldan la VM).
- Si hay una política sobre dónde pueden estar los datos de los alumnos.
