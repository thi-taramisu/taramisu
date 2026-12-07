#!/usr/bin/env bash
# Checks the network segmentation of the running stack (architecture overview, #87):
# allowed paths must be reachable, forbidden paths must not be.
#
# A throwaway busybox container joins one network at a time and tries to open a TCP connection.
# This tests the network itself, so it also covers distroless images like the API, which have no shell.
# Allowed paths use service names, as the services do. Forbidden paths use the target's IP address in its own network:
# Docker's DNS does not resolve a name outside its networks, so a name would fail even if traffic were possible.
#
# Usage: make -C deploy check-networks   (the stack must be running, e.g. make -C deploy up)
set -euo pipefail

PROJECT=${COMPOSE_PROJECT_NAME:-taramisu} # Compose prefixes network names with the project name
IMAGE=busybox:1.37
INTERNET=1.1.1.1:443 # IP instead of a hostname, so the check does not depend on DNS
failures=0

# check <network> <host:port> <expected: open|closed> <description>
check() {
  local network=${PROJECT}_$1 target=$2 expected=$3 description=$4
  local actual=closed
  if docker run --rm --network "$network" "$IMAGE" nc -z -w 2 "${target%:*}" "${target#*:}" >/dev/null 2>&1; then
    actual=open
  fi

  if [ "$actual" = "$expected" ]; then
    printf '  ok    %-16s -> %-24s %-6s  %s\n' "$1" "$target" "$actual" "$description"
  else
    printf '  FAIL  %-16s -> %-24s %-6s  %s (expected %s)\n' "$1" "$target" "$actual" "$description" "$expected"
    failures=$((failures + 1))
  fi
}

# IP of a service in one of its networks, e.g. ip_of db app-db; fails if the service is not running.
# Found by its Compose labels: after an update without downtime the container is no longer the one numbered 1.
ip_of() {
  local id ip
  id=$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$1" \
    --filter "label=com.docker.compose.oneoff=False" | head -n 1)
  [ -n "$id" ] || { echo "$1 is not running; is the stack running?" >&2; exit 1; }
  ip=$(docker inspect -f "{{with index .NetworkSettings.Networks \"${PROJECT}_$2\"}}{{.IPAddress}}{{end}}" "$id") || exit 1
  [ -n "$ip" ] || { echo "$1 has no address in network $2; is the stack running?" >&2; exit 1; }
  echo "$ip"
}

docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull -q "$IMAGE" >/dev/null

db=$(ip_of db app-db)
authentik_db=$(ip_of authentik-db iam-db)
api=$(ip_of api proxy)
frontend=$(ip_of frontend proxy)
docs=$(ip_of docs proxy)
llm=$(ip_of llm llm)

echo "Allowed:"
check proxy  frontend:80              open "proxy forwards to the frontend"
check proxy  api:8080                 open "proxy forwards to the API"
check proxy  docs:80                  open "proxy forwards to the docs"
check proxy  authentik-server:9000    open "proxy and API reach Authentik (/auth/, JWKS)"
check app-db db:5432                  open "API reaches the database"
check iam-db authentik-db:5432        open "Authentik reaches its database"
check llm    llm:8080                 open "API reaches the LLM service"
check edge   "$INTERNET"              open "edge has internet access (shows that the check itself works)"
check llm-egress "$INTERNET"          open "LLM service reaches the model API on the internet"

echo "Forbidden:"
check proxy  "$db:5432"               closed "proxy network cannot reach the database"
check proxy  "$authentik_db:5432"     closed "proxy network cannot reach the Authentik database"
check app-db "$authentik_db:5432"     closed "API cannot reach the Authentik database"
check iam-db "$db:5432"               closed "Authentik cannot reach the application database"
check edge   "$api:8080"              closed "edge cannot reach the API directly"
check edge   "$frontend:80"           closed "edge cannot reach the frontend directly"
check edge   "$docs:80"               closed "edge cannot reach the docs directly"
check edge   "$db:5432"               closed "edge cannot reach the database"
check edge   "$llm:8080"              closed "edge cannot reach the LLM service, which holds the API key"
check proxy  "$llm:8080"              closed "proxy network cannot reach the LLM service"
check llm    "$db:5432"               closed "LLM service cannot reach the database"
check proxy  "$INTERNET"              closed "API, frontend, docs and Authentik server have no internet access"
check app-db "$INTERNET"              closed "database network has no internet access"
check iam-db "$INTERNET"              closed "Authentik database network has no internet access"
check llm    "$INTERNET"              closed "API has no internet access through the llm network"

if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed"
  exit 1
fi
echo "All checks passed"
