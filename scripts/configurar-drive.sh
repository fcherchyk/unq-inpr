#!/usr/bin/env bash
# Conecta los backups con Google Drive (una vez por máquina). Después de esto, el contenedor "drive" pisa en
# Drive el último backup diario y el último semanal, cifrados, cada vez que hay uno nuevo.
#
#   scripts/configurar-drive.sh
#
# 1. Pide la frase de cifrado: Enter genera una nueva; en una máquina nueva, pegar la de la instalación anterior
#    (sin ella no se pueden leer los backups que ya están en Drive).
# 2. Muestra un enlace: abrirlo en el navegador y entrar con la cuenta de Google donde van los backups.
#    En un servidor sin navegador: entrar por SSH con  ssh -L 53682:127.0.0.1:53682 servidor  y abrir el enlace en tu compu.
# 3. Prueba que se pueda escribir, agrega "drive" a COMPOSE_PROFILES en .env y levanta el contenedor.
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
  echo "Ya hay una configuración en rclone/rclone.conf. Para empezar de cero, borrá esa carpeta y volvé a correr esto."
  exit 1
fi

echo "Frase de cifrado de los backups."
read -rsp "Si tenés la de una instalación anterior, pegala; si no, apretá Enter para generar una nueva: " frase
echo
nueva=no
if [ -z "$frase" ]; then
  frase=$(openssl rand -base64 33 | tr -d '/+=\n' | cut -c1-32)
  nueva=si
fi

echo
echo "Ahora se abre el acceso a Google Drive. Abrí en el navegador el enlace que aparece abajo"
echo "(http://127.0.0.1:53682/auth?...) y entrá con la cuenta de Google donde van los backups."
echo
# el enlace sale por stderr; stdout se descarta porque rclone imprime ahí la configuración, token incluido.
# Un intento anterior que no terminó deja una sección gdrive sin token: se empieza de cero
rm -f rclone/rclone.conf
if ! docker run --rm -it --network host --user "$(id -u):$(id -g)" -v "$PWD/rclone:/config/rclone" $IMG \
  config create gdrive drive scope=drive.file config_is_local=true > /dev/null || ! grep -q '^token = ' rclone/rclone.conf; then
  rm -f rclone/rclone.conf
  echo
  echo "No se completó el acceso a Google Drive. En la pantalla de Google hay que elegir la cuenta, tocar"
  echo "\"Continuar\" y, si aparece, tildar el permiso de Drive. Volvé a correr scripts/configurar-drive.sh."
  exit 1
fi
obscura=$(printf %s "$frase" | rcl $IMG obscure -)
rcl $IMG config create cifrado crypt remote="gdrive:$CARPETA" password="$obscura" --no-obscure > /dev/null
unset obscura

echo "Probando..."
echo "prueba $(date)" | rcl $IMG rcat cifrado:.prueba
rcl $IMG cat cifrado:.prueba > /dev/null
rcl $IMG deletefile cifrado:.prueba
echo "Google Drive responde: los backups van a la carpeta \"$CARPETA\" (cifrados)."

if grep -q '^COMPOSE_PROFILES=' .env; then
  grep -q '^COMPOSE_PROFILES=.*drive' .env || sed -i.bak 's/^COMPOSE_PROFILES=\(.*\)/COMPOSE_PROFILES=\1,drive/' .env
else
  printf '\n# servicios opcionales de docker-compose que se levantan siempre\nCOMPOSE_PROFILES=drive\n' >> .env
fi
rm -f .env.bak backups/.subido-a-drive
docker compose up -d drive > /dev/null
echo "Listo: el contenedor \"drive\" sube el último backup ahora y después de cada backup nuevo (docker compose logs drive)."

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
