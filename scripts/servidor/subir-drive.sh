#!/bin/sh
# Entrada del contenedor "drive" (imagen rclone, perfil "drive" de docker-compose).
# Cada vez que aparece un backup diario nuevo en /backups, pisa en Google Drive:
#   ultimo-dia/     el backup diario más nuevo
#   ultima-semana/  el semanal más nuevo (mientras no haya ninguno, el diario más viejo: unos 7 días atrás)
# Todo se sube cifrado (remoto "cifrado" de /config/rclone/rclone.conf, lo arma scripts/configurar-drive.sh).
set -u
B=/backups
REMOTO=${DRIVE_REMOTO:-cifrado:}
CONF=/config/rclone/rclone.conf
marca="$B/.subido-a-drive"

mas_nuevo() { find "$B/$1" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort | tail -n 1; }
mas_viejo() { find "$B/$1" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort | head -n 1; }

# sync deja la carpeta de Drive igual a la local; --ignore-times sube siempre (un backup nuevo puede pesar lo mismo)
subir() {
  rclone sync "$1" "$REMOTO$2" --ignore-times --quiet &&
    echo "$(basename "$1")" | rclone rcat "$REMOTO$2/de-cuando.txt"
}

until grep -q '^\[cifrado\]' "$CONF" 2>/dev/null; do
  echo "$(date '+%F %T') Falta configurar Google Drive: correr scripts/configurar-drive.sh en la máquina. Reviso de nuevo en 10 minutos."
  sleep 600
done
echo "$(date '+%F %T') Subida a Google Drive activada: pisa ultimo-dia/ y ultima-semana/ con cada backup nuevo."

while true; do
  d=$(mas_nuevo diarios)
  if [ -n "$d" ] && [ "$d" != "$(cat "$marca" 2>/dev/null)" ]; then
    s=$(mas_nuevo semanales)
    [ -n "$s" ] || s=$(mas_viejo diarios)
    if subir "$d" ultimo-dia && subir "$s" ultima-semana; then
      echo "$d" > "$marca"
      echo "$(date '+%F %T') Subido a Drive: último día $(basename "$d"), última semana $(basename "$s")."
    else
      echo "$(date '+%F %T') ERROR: no se pudo subir a Drive; reintento en 15 minutos."
      sleep 600
    fi
  fi
  sleep 300
done
