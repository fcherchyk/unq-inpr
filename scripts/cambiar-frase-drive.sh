#!/usr/bin/env bash
# Cambia la frase de cifrado de los backups en Google Drive por una nueva generada al azar, borra lo que había
# subido con la frase anterior (va a la papelera de Drive) y vuelve a subir el último día y la última semana.
# No hace falta volver a entrar con la cuenta de Google.
#
#   scripts/cambiar-frase-drive.sh
set -euo pipefail
cd "$(dirname "$0")/.."
IMG=rclone/rclone:1
grep -q '^\[cifrado\]' rclone/rclone.conf 2>/dev/null || { echo "Todavía no está conectado Google Drive: corré scripts/configurar-drive.sh."; exit 1; }
rcl() { docker run --rm -i --user "$(id -u):$(id -g)" -v "$PWD/rclone:/config/rclone" "$IMG" "$@"; }
carpeta=$(sed -n '/^\[cifrado\]/,/^\[/s/^remote = //p' rclone/rclone.conf)

echo "Se va a generar una frase nueva y los backups de Drive se vuelven a subir cifrados con ella."
read -rp "¿Seguir? (s/N): " si
[ "$si" = s ] || [ "$si" = S ] || { echo "No cambié nada."; exit 0; }

docker compose stop drive > /dev/null 2>&1 || true
frase=$(openssl rand -base64 33 | tr -d '/+=\n' | cut -c1-32)
obscura=$(printf %s "$frase" | rcl obscure -)
rcl config update cifrado password="$obscura" --no-obscure > /dev/null
unset obscura
# lo subido con la frase anterior ya no se puede leer con la nueva
rcl purge "$carpeta" 2> /dev/null || true
rm -f backups/.subido-a-drive
docker compose up -d --force-recreate drive > /dev/null 2>&1
echo "Listo: el contenedor \"drive\" vuelve a subir el último día y la última semana (docker compose logs drive)."
echo
echo "================================================================"
echo " FRASE DE CIFRADO NUEVA (guardala fuera de esta máquina, por"
echo " ejemplo en un gestor de contraseñas). Sin ella, los backups de"
echo " Drive no se pueden abrir si esta máquina se pierde:"
echo
echo "   $frase"
echo "================================================================"
unset frase
