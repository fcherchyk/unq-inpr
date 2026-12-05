#!/usr/bin/env bash
# Restaura un backup: reemplaza TODA la base y el contenido por los del backup.
# Uso: scripts/restaurar.sh backups/diarios/2026-12-05_030000
set -euo pipefail
cd "$(dirname "$0")/.."
dir=${1:?Uso: scripts/restaurar.sh <carpeta del backup, ej. backups/diarios/2026-12-05_030000>}
[ -f "$dir/base.dump" ] || { echo "No encuentro $dir/base.dump"; exit 1; }
nombre=$(basename "$dir")
if [ "${2:-}" != "--si" ]; then
  read -r -p "Esto reemplaza la base y el contenido actuales por el backup $nombre. ¿Seguir? (escribí si) " r
  [ "$r" = "si" ] || { echo "Cancelado."; exit 1; }
fi
echo "Haciendo un backup del estado actual por las dudas…"
docker compose exec -T backup bash /scripts/respaldar.sh || echo "(no se pudo: sigo igual)"
docker compose stop app
echo "Restaurando la base…"
docker compose exec -T db bash -c 'dropdb -U "$POSTGRES_USER" --force --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose exec -T db bash -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < "$dir/base.dump"
if [ -f "$dir/contenido.tar.gz" ]; then
  echo "Restaurando el contenido…"
  docker compose run --rm --no-deps -T --entrypoint bash backup -c 'find /contenido-rw -mindepth 1 -delete && tar -xzf - --no-same-owner -C /contenido-rw && chown -R 1000:1000 /contenido-rw' < "$dir/contenido.tar.gz"
fi
docker compose start app
echo "Listo: restaurado $nombre."
