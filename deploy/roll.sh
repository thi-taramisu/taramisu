#!/bin/sh
# Replaces the running containers of stateless services without failed requests (#443):
# it starts the new containers next to the old ones, waits until they are healthy and the proxy has served a request
# from them, and only then stops the old ones, which finish their requests while new ones go to the new containers.
# It is a step of taramisu-ctl.sh, which sets the version and holds the deployment lock; do not run it on a server by
# hand. deploy/stack_test.py runs it against the local stack: deploy/roll.sh --dev --force api
# (--dev adds compose.dev.yaml, --force replaces current containers as well).
#
# A service that is not running is left to "docker compose up", which starts it. Each service needs a healthcheck;
# api, frontend and docs also an NGINX upstream with "resolve" (proxy/nginx.conf).
set -eu
cd "$(dirname "$0")"

log() { printf '==> %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

files='-f compose.yaml'
force=false
while [ "$#" -gt 0 ]; do
    case "$1" in
        --dev) files='-f compose.yaml -f compose.dev.yaml' ;;
        --force) force=true ;;
        -*) die "unknown option $1" ;;
        *) break ;;
    esac
    shift
done
[ "$#" -gt 0 ] || die 'usage: deploy/roll.sh [--dev] [--force] SERVICE...'

# shellcheck disable=SC2086 # $files holds several arguments.
compose() { docker compose --env-file ../iam/.env --env-file ../storage/.env $files "$@"; }

# Container IDs of a service, separated by single spaces with one around them, so " $id " finds an exact ID.
# One-off containers ("compose run", e.g. restore-project in the API image) are no replicas and are left alone.
# A failed query stops the deployment instead of looking like a service without containers.
ids() {
    found=$(compose ps -q "$@" "$service") || die "cannot list the $service containers"
    list=
    for id in $found; do
        [ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.oneoff"}}' "$id")" = True ] \
            || list="$list $id"
    done
    printf '%s ' "$list"
}

# Docker's DNS lists a new container as soon as it starts, before it listens. A request NGINX sends in that moment
# is refused and retried elsewhere, but marks the new container down for fail_timeout. Stopping the old containers
# before that has expired would leave NGINX without a server it considers up. A healthy container refuses nothing,
# so waiting fail_timeout after it became healthy is enough; it also covers the resolver TTL.
fail_timeout=$(sed -n 's/.*fail_timeout=\([0-9][0-9]*\)s.*/\1/p' ../proxy/nginx.conf | sort -n | tail -n 1)
resolver_valid=$(sed -n 's/^resolver .*valid=\([0-9][0-9]*\)s.*/\1/p' ../proxy/nginx.conf)
[ -n "$fail_timeout" ] && [ -n "$resolver_valid" ] \
    || die 'cannot read "fail_timeout=" and "resolver ... valid=" from proxy/nginx.conf'

# Path through the proxy for a service; empty for a service the proxy does not forward to.
proxy_path() {
    case "$1" in
        api) echo /health/ready ;;
        frontend) echo / ;;
        docs) echo /docs/ ;;
    esac
}

# Sends a tagged request through the proxy. NGINX re-resolves the service names on its own every "valid=" seconds;
# no reload, which made requests fail in tests while the new workers resolved the names again.
request() {
    compose exec -T proxy wget -q -T 5 -U "$2" -O /dev/null "http://127.0.0.1$1" > /dev/null 2>&1
}

# True once the proxy access log shows a request tagged $1 that one of the addresses $2... answered with 200
# (the last upstream it tried, in the log_format of proxy/nginx.conf).
served_by() {
    tag=$1
    shift
    compose logs --no-color --since 2m proxy 2> /dev/null | grep -F "\"$tag\"" \
        | sed -n 's/.* upstream: \(.*\) status: \(.*\) response_time:.*/\1|\2/p' \
        | while IFS='|' read -r addresses statuses; do
            address=${addresses##*, }
            status=${statuses##*, }
            [ "$status" = 200 ] || continue
            for ip in "$@"; do
                [ "${address%:*}" = "$ip" ] && echo yes
            done
        done | grep -q yes
}

# Waits until all given containers are healthy.
wait_healthy() {
    waited=0
    for id in "$@"; do
        while :; do
            status=$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id")
            case "$status" in
                'running healthy') break ;;
                running*) ;;
                *) return 1 ;;
            esac
            [ "$waited" -lt 300 ] || return 1
            sleep 1
            waited=$((waited + 1))
        done
    done
}

# Removes the containers that were started for a replacement; the old ones keep serving. Stopped with SIGTERM, as
# healthy ones may already serve requests.
abort() {
    for id in $new; do
        docker stop "$id" > /dev/null 2>&1 || true
        docker rm -f "$id" > /dev/null 2>&1 || true
    done
    die "$1; the old $service containers keep serving"
}

roll() {
    service=$1
    # Stopped containers would be restarted by --scale with their old configuration instead of new ones, and one
    # that keeps restarting would be taken for a new one.
    stale=$(ids -a --status exited --status created --status restarting --status dead)
    for id in $stale; do
        docker rm -f "$id" > /dev/null
    done
    running=$(ids)
    [ -n "$(echo "$running" | tr -d ' ')" ] || return 0
    wanted=$(compose config --hash "$service" | awk '{ print $2 }')
    outdated=0
    for id in $running; do
        hash=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$id")
        # A tag published again (publish.yml allows it) keeps the configuration but brings another image.
        image=$(docker inspect --format '{{.Image}}' "$id")
        current=$(docker image inspect --format '{{.Id}}' "$(docker inspect --format '{{.Config.Image}}' "$id")" 2> /dev/null || true)
        if $force || [ "$hash" != "$wanted" ] || { [ -n "$current" ] && [ "$image" != "$current" ]; }; then
            outdated=$((outdated + 1))
        fi
    done
    [ "$outdated" -gt 0 ] || return 0
    # All running containers are replaced, also current ones next to outdated ones: an interrupted replacement leaves
    # such containers, and which side was confirmed to work is unknown (after a rollback it is the current one).
    # Every running container keeps serving until the new ones are confirmed. One new container per outdated one,
    # so the count returns to what it was before the interrupted replacement instead of growing with each one.
    count=$(echo "$running" | wc -w | tr -d ' ')

    log "Replacing $service without downtime"
    new=
    # --no-recreate keeps the old containers serving; the additional ones start with the current configuration.
    # No --wait: it would also check the old containers, and an unhealthy old one must not block its replacement.
    started=true
    compose up -d --no-build --no-deps --no-recreate --scale "$service=$((count + outdated))" "$service" || started=false
    # Exactly the containers that were not running before, also after a failed start.
    all=$(ids -a) || abort "cannot list the $service containers"
    for id in $all; do
        case "$running" in
            *" $id "*) ;;
            *) new="$new $id" ;;
        esac
    done
    $started || abort "starting new $service containers failed"
    [ -n "$new" ] || abort "no new $service container started"
    # shellcheck disable=SC2086 # one argument per container
    wait_healthy $new || abort "new $service containers did not become healthy"

    path=$(proxy_path "$service")
    # A failed query must not look like a stack without proxy, which would skip the check below.
    proxy=$(compose ps -q proxy) || abort "cannot tell whether the proxy runs"
    if [ -n "$path" ] && [ -n "$proxy" ]; then
        sleep $((fail_timeout + 1))
        new_ips=$(for id in $new; do
            docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$id"
        done)
        tag="taramisu-roll/$$/$service/new"
        attempt=0
        # shellcheck disable=SC2086 # one argument per address
        until served_by "$tag" $new_ips; do
            attempt=$((attempt + 1))
            [ "$attempt" -le 30 ] || abort "the proxy did not route to the new $service containers"
            request "$path" "$tag" || true
            sleep 1
        done
    fi

    for id in $running; do
        # SIGTERM lets the container finish its requests (stop_grace_period); NGINX retries refused connections elsewhere.
        docker stop "$id" > /dev/null
        docker rm "$id" > /dev/null
    done

    if [ -n "$path" ] && [ -n "$proxy" ]; then
        # Once NGINX has re-resolved without the old addresses, check that it still serves the service.
        sleep $((resolver_valid + 1))
        attempt=0
        until request "$path" "taramisu-roll/$$/$service/after"; do
            attempt=$((attempt + 1))
            [ "$attempt" -le 10 ] || die "the proxy does not serve $service after the replacement"
            sleep 1
        done
    fi
}

for service in "$@"; do
    roll "$service"
done
