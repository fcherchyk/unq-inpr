#!/usr/bin/env bash
# Un backup: volcado de la base (pg_dump, formato custom) + carpeta de contenido.
# Corre dentro del contenedor "backup" (imagen postgres). Rotación: 7 diarios, 4 semanales, 12 mensuales.
set -euo pipefail
B=/backups
mkdir -p "$B/diarios" "$B/semanales" "$B/mensuales"
t=$(date +%Y-%m-%d_%H%M%S)
tmp="$B/.en-curso-$t"
mkdir -p "$tmp"
pg_dump --format=custom --no-owner --file "$tmp/base.dump"
tar -czf "$tmp/contenido.tar.gz" -C /contenido .
# verifica que el volcado se pueda leer antes de darlo por bueno
pg_restore --list "$tmp/base.dump" > /dev/null
mv "$tmp" "$B/diarios/$t"
if [ "$(date +%u)" = 7 ]; then cp -r "$B/diarios/$t" "$B/semanales/$t"; fi
if [ "$(date +%d)" = 01 ]; then cp -r "$B/diarios/$t" "$B/mensuales/$t"; fi
# deja los N más nuevos de cada carpeta (los nombres empiezan con la fecha, así que ordenan bien)
rotar() { find "$B/$1" -mindepth 1 -maxdepth 1 -type d | sort | head -n -"$2" | xargs -r rm -rf; }
rotar diarios 7
rotar semanales 4
rotar mensuales 12
echo "$(date '+%F %T') backup listo: $B/diarios/$t ($(du -sh "$B/diarios/$t" | cut -f1))"
