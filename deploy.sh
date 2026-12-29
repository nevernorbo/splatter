#!/usr/bin/env bash
# Builds Live captions and (re)starts it with docker-compose.yml, which holds all container settings.
# Safe to re-run after every update: ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

CONTAINER=captions
HEALTHY_TIMEOUT=60 # Seconds

fail() {
  echo "$1" >&2
  exit 1
}

# The Cloudflare tunnel reaches the container through this network, at http://captions:8080
NETWORK=${CLOUDFLARE_NETWORK:-cloudflare-network}
docker network inspect "$NETWORK" >/dev/null 2>&1 ||
  fail "Docker network \"$NETWORK\" doesn't exist. Start your Cloudflare tunnel first, or set CLOUDFLARE_NETWORK."

echo "==> Building image"
docker compose build

echo "==> Starting container and waiting for it to become healthy"
if ! docker compose up -d --wait --wait-timeout "$HEALTHY_TIMEOUT"; then
  echo "Live captions did not become healthy. Recent logs:" >&2
  docker compose logs --tail 50 >&2 || true
  exit 1
fi

networks=$(docker container inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$CONTAINER")
grep -qxF "$NETWORK" <<<"$networks" ||
  fail "Live captions is running, but not on \"$NETWORK\", so the Cloudflare tunnel can't reach it."

docker image prune -f --filter label=app=captions >/dev/null # Remove the previous image
echo "Live captions is running at http://${CONTAINER}:8080 on \"$NETWORK\""
echo "Logs: docker logs -f ${CONTAINER}"
