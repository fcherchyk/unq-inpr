#!/usr/bin/env bash
# Baja de Google Drive (y descifra) un backup, para restaurarlo con scripts/restaurar.sh.
#
#   scripts/bajar-drive.sh [ultimo-dia|ultima-semana]
#
# En una máquina nueva, primero scripts/configurar-drive.sh con la frase de cifrado que guardaste.
set -euo pipefail
cd "$(dirname "$0")/.."
cual=${1:-ultimo-dia}
case "$cual" in
  ultimo-dia | ultima-semana) ;;
  *) echo "Uso: scripts/bajar-drive.sh [ultimo-dia|ultima-semana]"; exit 2 ;;
esac
[ -f rclone/rclone.conf ] || { echo "Falta rclone/rclone.conf: corré scripts/configurar-drive.sh con la frase de cifrado que guardaste."; exit 1; }
destino="backups/desde-drive/$cual"
mkdir -p "$destino"
find "$destino" -mindepth 1 -delete
docker run --rm -v "$PWD/rclone:/config/rclone" -v "$PWD/backups:/backups" rclone/rclone:1 copy "cifrado:$cual" "/backups/desde-drive/$cual"
[ -f "$destino/base.dump" ] || { echo "En Drive no hay nada en $cual todavía."; exit 1; }
echo "Bajado en $destino (backup del $(cat "$destino/de-cuando.txt"))."
echo "Para restaurarlo:  scripts/restaurar.sh $destino"
