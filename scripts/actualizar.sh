#!/usr/bin/env bash
# Actualiza a la última versión de main (~1 minuto sin servicio):
#   1. backup   2. revisa que no haya tests editados desde la app sin subir al repo
#   3. git pull   4. reconstruye, copia el contenido nuevo y reinicia (la app importa el contenido al arrancar)
# Para volver atrás: git checkout <versión anterior> && scripts/actualizar.sh --sin-pull (y, si hace falta, scripts/restaurar.sh).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "1/4 Backup antes de actualizar…"
docker compose exec -T backup bash /scripts/respaldar.sh

echo "2/4 Buscando tests editados desde la app…"
# se compara el contenido de la app con la versión que se desplegó la última vez (no con la del repo ahora:
# con --sin-pull el repo puede tener contenido nuevo ya commiteado que la app todavía no tiene)
desplegado=$(cat .desplegado 2>/dev/null || git rev-parse HEAD)
git cat-file -e "$desplegado^{commit}" 2>/dev/null || desplegado=$(git rev-parse HEAD)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/app" "$tmp/base"
docker compose cp app:/app/content/. "$tmp/app/" > /dev/null
git archive "$desplegado" content | tar -x -C "$tmp/base"
if ! diff -rq -x '._*' -x .DS_Store "$tmp/app" "$tmp/base/content" > /dev/null; then
  # lo editado desde la app queda en content/ para poder subirlo
  docker compose cp app:/app/content/. content/ > /dev/null
  git status --short -- content/
  echo
  echo "Hay cambios en content/ hechos desde la app (tests editados) que no están en el repo."
  echo "Subilos antes de actualizar, por ejemplo:"
  echo "  git add content && git commit -m 'Tests editados desde la app' && git push"
  echo "y volvé a correr scripts/actualizar.sh. (Para descartarlos: git checkout -- content/)"
  exit 1
fi

antes=$(git rev-parse --short HEAD)
if [ "${1:-}" != "--sin-pull" ]; then
  echo "3/4 Bajando el código nuevo…"
  git pull --ff-only
fi
echo "    $antes → $(git rev-parse --short HEAD)"

echo "4/4 Reconstruyendo y reiniciando…"
docker compose build app
docker compose stop app
# el contenido del repo reemplaza al del volumen (los archivos quedan del usuario "node" de la imagen)
COPYFILE_DISABLE=1 tar --no-xattrs -C content --exclude='._*' --exclude=.DS_Store -cf - . | docker compose run --rm --no-deps -T --entrypoint bash backup -c \
  'find /contenido-rw -mindepth 1 -delete && tar -xf - --no-same-owner -C /contenido-rw && chown -R 1000:1000 /contenido-rw'
docker compose up -d
git rev-parse HEAD > .desplegado
for i in $(seq 1 60); do
  if curl -fs "http://localhost:${PUERTO:-3000}/api/salud" > /dev/null 2>&1 || docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "Listo: la app responde."
    docker compose logs app 2>&1 | grep -E 'Contenido|contenido' | tail -3 || true
    exit 0
  fi
  sleep 2
done
echo "La app no responde: revisá 'docker compose logs app'. Para volver atrás: git checkout $antes && scripts/actualizar.sh --sin-pull"
exit 1
