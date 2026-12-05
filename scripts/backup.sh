#!/usr/bin/env bash
# Hace un backup ahora (además del nocturno). Uso: scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T backup bash /scripts/respaldar.sh
