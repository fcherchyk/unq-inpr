#!/usr/bin/env bash
# Entrada del contenedor "backup": espera hasta BACKUP_HORA (HH:MM, hora local de TZ) y respalda, todos los días.
set -uo pipefail
HORA=${BACKUP_HORA:-03:00}
echo "Backups diarios a las $HORA ($TZ). Se guardan en /backups."
until pg_isready -q; do sleep 2; done
while true; do
  ahora=$(date +%s)
  prox=$(date -d "today $HORA" +%s)
  [ "$prox" -le "$ahora" ] && prox=$(date -d "tomorrow $HORA" +%s)
  sleep $((prox - ahora))
  bash /scripts/respaldar.sh || echo "$(date '+%F %T') ERROR: el backup falló"
done
