#!/usr/bin/env bash
# Publica la app con una dirección temporal https://<palabras>.trycloudflare.com (gratis, sin cuenta), para probar
# desde el celular o mostrarla. Dura mientras esto corra: Ctrl-C la corta. Cada vez la dirección es otra.
# La app no hay que tocarla: los links de los mails usan la dirección con la que entró cada persona.
#
#   scripts/tunel-temporal.sh
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose ps --status running app 2>/dev/null | grep -q app || { echo "La app no está corriendo: docker compose up -d"; exit 1; }
docker rm -f tunel-temporal > /dev/null 2>&1 || true
# sin --rm: si cloudflared falla al arrancar, hay que poder leer por qué
docker run -d --name tunel-temporal --network plataforma_default cloudflare/cloudflared:latest \
  tunnel --no-autoupdate --url http://app:3000 > /dev/null
trap 'docker rm -f tunel-temporal > /dev/null 2>&1; echo; echo "Túnel cortado."' EXIT
echo "Abriendo el túnel..."
url=
for _ in $(seq 1 30); do
  url=$(docker logs tunel-temporal 2>&1 | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | head -1 || true)
  [ -n "$url" ] && break
  if [ "$(docker inspect -f '{{.State.Running}}' tunel-temporal 2>/dev/null)" != true ]; then
    if docker logs tunel-temporal 2>&1 | grep -q 'status 429'; then
      echo "Cloudflare no está dando direcciones nuevas por un rato (se pidieron muchas seguidas). Probá de nuevo en 15-30 minutos."
    else
      echo "cloudflared se cortó al arrancar:"; docker logs tunel-temporal 2>&1 | tail -3
    fi
    exit 1
  fi
  sleep 2
done
[ -n "$url" ] || { echo "Cloudflare no dio una dirección; probá de nuevo en un rato."; exit 1; }
for _ in $(seq 1 15); do curl -fs -m 5 "$url/api/salud" > /dev/null && break; sleep 2; done
echo
echo "  La app está en:  $url"
echo
echo "Es pública mientras esto corra. Ctrl-C para cortarla."
docker wait tunel-temporal > /dev/null
