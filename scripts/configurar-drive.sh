#!/usr/bin/env bash
# Conecta los backups con Google Drive (una vez por máquina). Después de esto, el contenedor "drive" pisa en
# Drive el último backup diario y el último semanal, cifrados, cada vez que hay uno nuevo.
#
#   scripts/configurar-drive.sh
#
# Antes: crear un acceso propio en Google Cloud (ID y secreto de cliente "App de escritorio") con la cuenta
# donde van los backups; los pasos están en docs/servidor-propio.md.
#
# 1. Pide el ID y el secreto de cliente.
# 2. Pide la frase de cifrado: Enter genera una nueva; en una máquina nueva, pegar la de la instalación anterior
#    (sin ella no se pueden leer los backups que ya están en Drive).
# 3. Muestra un enlace: abrirlo en el navegador y entrar con la cuenta de Google donde van los backups.
#    En un servidor sin navegador: entrar por SSH con  ssh -L 53682:127.0.0.1:53682 servidor  y abrir el enlace en tu compu.
# 4. Prueba que se pueda escribir, agrega "drive" a COMPOSE_PROFILES en .env y (re)inicia el contenedor.
#
# Queda en rclone/rclone.conf (no se sube al repo). Permiso pedido a Google: solo los archivos que crea rclone.
set -euo pipefail
cd "$(dirname "$0")/.."
IMG=rclone/rclone:1
CARPETA=${DRIVE_CARPETA:-plataforma-inpr-backups}
mkdir -p rclone
chmod 700 rclone
# con el usuario de esta máquina, para que rclone.conf quede a su nombre (en Linux, si no, sería de root)
rcl() { docker run --rm -i --user "$(id -u):$(id -g)" -v "$PWD/rclone:/config/rclone" "$@"; }

if [ -f rclone/rclone.conf ] && grep -q '^\[cifrado\]' rclone/rclone.conf; then
  echo "Ya hay una conexión con Google Drive. Reemplazarla deja de usar la anterior: si cambia la frase o el acceso"
  echo "de Google, conviene borrar antes la carpeta \"$CARPETA\" en drive.google.com."
  read -rp "¿Reemplazarla? (s/N): " si
  [ "$si" = s ] || [ "$si" = S ] || { echo "No cambié nada."; exit 0; }
fi

echo
echo "1) Acceso propio de Google (Google Cloud → Clientes → App de escritorio)."
read -rp "   ID de cliente (termina en .apps.googleusercontent.com): " client_id
client_id=$(printf %s "$client_id" | tr -d '[:space:]')
case "$client_id" in
  *.apps.googleusercontent.com) ;;
  *) echo "Eso no parece un ID de cliente de Google. No cambié nada."; exit 1 ;;
esac
read -rsp "   Secreto de cliente (no se ve al pegarlo): " client_secret
echo
client_secret=$(printf %s "$client_secret" | tr -d '[:space:]')
[ -n "$client_secret" ] || { echo "Falta el secreto de cliente. No cambié nada."; exit 1; }

echo
echo "2) Frase de cifrado de los backups."
echo "   Apretá SOLO Enter para generar una nueva (lo normal; no pegues nada acá)."
echo "   Únicamente si estás reinstalando y tenés la frase de antes, pegala."
read -rsp "   Frase: " frase
echo
nueva=no
if [ -z "$frase" ]; then
  frase=$(openssl rand -base64 33 | tr -d '/+=\n' | cut -c1-32)
  nueva=si
elif [ "$frase" = "$client_secret" ]; then
  echo "   Eso es el secreto de cliente, no una frase. No cambié nada: volvé a correr el script y en la frase apretá solo Enter."
  exit 1
else
  read -rsp "   Pegala de nuevo para confirmar: " otra
  echo
  [ "$frase" = "$otra" ] || { echo "Las dos no coinciden. No cambié nada."; exit 1; }
  unset otra
fi

echo
echo "3) Abrí en el navegador el enlace http://127.0.0.1:53682/auth?... que aparece abajo y entrá con la cuenta"
echo "   de Google donde van los backups. (El aviso \"Failed to open browser automatically\" es normal.)"
echo
rm -f rclone/rclone.conf
# el enlace sale por stderr; stdout se descarta porque rclone imprime ahí la configuración, token incluido.
# Sin -t: con una terminal Docker junta stderr y stdout, y el enlace tampoco se vería.
if ! docker run --rm -i --network host --user "$(id -u):$(id -g)" -v "$PWD/rclone:/config/rclone" $IMG \
  config create gdrive drive scope=drive.file client_id="$client_id" client_secret="$client_secret" config_is_local=true > /dev/null ||
  ! grep -q '^token = ' rclone/rclone.conf; then
  rm -f rclone/rclone.conf
  echo
  echo "No se completó el acceso a Google Drive. En la pantalla de Google hay que elegir la cuenta, tocar"
  echo "\"Continuar\" y, si aparece, tildar el permiso de Drive. Volvé a correr scripts/configurar-drive.sh."
  exit 1
fi
obscura=$(printf %s "$frase" | rcl $IMG obscure -)
rcl $IMG config create cifrado crypt remote="gdrive:$CARPETA" password="$obscura" --no-obscure > /dev/null
unset obscura

echo "4) Probando..."
echo "prueba $(date)" | rcl $IMG rcat cifrado:.prueba
rcl $IMG cat cifrado:.prueba > /dev/null
rcl $IMG deletefile cifrado:.prueba
echo "   Google Drive responde: los backups van a la carpeta \"$CARPETA\" (cifrados)."

if grep -q '^COMPOSE_PROFILES=' .env; then
  grep -q '^COMPOSE_PROFILES=.*drive' .env || sed -i.bak 's/^COMPOSE_PROFILES=\(.*\)/COMPOSE_PROFILES=\1,drive/' .env
else
  printf '\n# servicios opcionales de docker-compose que se levantan siempre\nCOMPOSE_PROFILES=drive\n' >> .env
fi
rm -f .env.bak backups/.subido-a-drive
unset client_secret
docker compose up -d --force-recreate drive > /dev/null 2>&1
echo "   Listo: el contenedor \"drive\" sube el último backup ahora y después de cada backup nuevo (docker compose logs drive)."

if [ "$nueva" = si ]; then
  echo
  echo "================================================================"
  echo " FRASE DE CIFRADO (guardala fuera de esta máquina, por ejemplo"
  echo " en un gestor de contraseñas). Sin ella, los backups de Drive no"
  echo " se pueden abrir si esta máquina se pierde:"
  echo
  echo "   $frase"
  echo "================================================================"
fi
unset frase
