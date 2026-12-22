#!/bin/sh
# Installs and updates taramisu on a Linux host with Docker (#110).
# Installs and updates taramisu on a Linux host with Docker (#110).
# Run it as the user that owns the checkout, e.g. through the sudoers rule in deploy/README.md:
#
#   sudo -u taramisu deploy/taramisu-ctl.sh                   # apply the installed version again; fresh clone: newest release
#   sudo -u taramisu deploy/taramisu-ctl.sh --update          # install the newest version of the channel if it is newer
#   sudo -u taramisu deploy/taramisu-ctl.sh                   # apply the installed version again; fresh clone: newest release
#   sudo -u taramisu deploy/taramisu-ctl.sh --update          # install the newest version of the channel if it is newer
#   sudo -u taramisu deploy/taramisu-ctl.sh --version v0.3.0  # install a specific release (also rollback)
#   sudo -u taramisu deploy/taramisu-ctl.sh --prune           # also remove taramisu images no container uses
#   sudo -u taramisu deploy/taramisu-ctl.sh --channel main    # follow main instead of releases (dev VM)
#
# A host follows one channel, saved in .git/taramisu-channel: "release" (default) installs release tags
# with their images, "main" installs the newest commit on main with its sha-<commit> images.
# One Git commit selects both the checkout (compose files, nginx config, blueprints, migrations)
# and the images, so they always fit together.
#   sudo -u taramisu deploy/taramisu-ctl.sh --channel main    # follow main instead of releases (dev VM)
#
# A host follows one channel, saved in .git/taramisu-channel: "release" (default) installs release tags
# with their images, "main" installs the newest commit on main with its sha-<commit> images.
# One Git commit selects both the checkout (compose files, nginx config, blueprints, migrations)
# and the images, so they always fit together.
set -eu
cd "$(dirname "$0")"

usage() {
    echo 'Usage: deploy/taramisu-ctl.sh [--channel release|main] [--update | --version vX.Y.Z] [--prune]' >&2
    echo 'Usage: deploy/taramisu-ctl.sh [--channel release|main] [--update | --version vX.Y.Z] [--prune]' >&2
    exit 2
}

log() { printf '==> %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

release_pattern='^v[0-9]+\.[0-9]+\.[0-9]+$'

# Git on the repository root; no pager, because the script runs through sudo without a terminal setup.
# Git gets no lock descriptor: its background maintenance could otherwise hold the lock after this run.
repo_git() { git -C .. --no-pager "$@" 9>&-; }

# True if version $1 (e.g. 29.1.3, 2.40.3+ds1-0ubuntu1 or v5.5.0) is at least $2 (major.minor.patch).
at_least() {
    have=$(printf '%s\n' "${1#v}" | sed 's/[^0-9.].*//')
    printf '%s\n%s\n' "$2" "$have" | sort -t . -k 1,1n -k 2,2n -k 3,3n | head -n 1 | grep -qx "$2"
}
# Git gets no lock descriptor: its background maintenance could otherwise hold the lock after this run.
repo_git() { git -C .. --no-pager "$@" 9>&-; }

# True if version $1 (e.g. 29.1.3, 2.40.3+ds1-0ubuntu1 or v5.5.0) is at least $2 (major.minor.patch).
at_least() {
    have=$(printf '%s\n' "${1#v}" | sed 's/[^0-9.].*//')
    printf '%s\n%s\n' "$2" "$have" | sort -t . -k 1,1n -k 2,2n -k 3,3n | head -n 1 | grep -qx "$2"
}

check_prerequisites() {
    # Root would leave iam/.env and .git objects owned by root, so the next regular run fails.
    [ "$(id -u)" -ne 0 ] || die 'do not run as root; use: sudo -u taramisu deploy/taramisu-ctl.sh ...'
    for tool in git curl openssl flock; do
    for tool in git curl openssl flock; do
        command -v "$tool" > /dev/null 2>&1 || die "$tool is required"
    done
    docker compose version > /dev/null 2>&1 \
        || die 'Docker Engine with the Compose plugin is required, see https://docs.docker.com/engine/install/'
    docker info > /dev/null 2>&1 \
        || die 'cannot reach the Docker daemon; use: sudo -u taramisu deploy/taramisu-ctl.sh ...'
    # Healthchecks with start_interval need Engine 25. Updates without downtime rely on Compose recreating only the
    # services whose own definition changed; older versions (2.29) also recreated dependent services, which would
    # stop containers just replaced by deploy/roll.sh. Tested with Compose 2.40 and 5.
    at_least "$(docker version --format '{{.Server.Version}}')" 25.0.0 \
        || die "Docker Engine 25 or newer is required (found $(docker version --format '{{.Server.Version}}'))"
    at_least "$(docker compose version --short)" 2.40.0 \
        || die "Docker Compose 2.40 or newer is required (found $(docker compose version --short))"
    # Healthchecks with start_interval need Engine 25. Updates without downtime rely on Compose recreating only the
    # services whose own definition changed; older versions (2.29) also recreated dependent services, which would
    # stop containers just replaced by deploy/roll.sh. Tested with Compose 2.40 and 5.
    at_least "$(docker version --format '{{.Server.Version}}')" 25.0.0 \
        || die "Docker Engine 25 or newer is required (found $(docker version --format '{{.Server.Version}}'))"
    at_least "$(docker compose version --short)" 2.40.0 \
        || die "Docker Compose 2.40 or newer is required (found $(docker compose version --short))"
}

# Release tag of the current checkout, empty if HEAD is not a release.
installed_version() {
    repo_git tag --points-at HEAD --list 'v*' --sort=-v:refname | grep -E "$release_pattern" | head -n 1
}

newest_version() {
    repo_git tag --list 'v*' --sort=-v:refname | grep -E "$release_pattern" | head -n 1
}

# Timer and manual runs must not deploy at the same time. The lock lives in .git, so no checkout removes or tracks it,
# and the script keeps holding it when it continues as the script of a new version.
lock() {
    [ -z "${TARAMISU_CTL_LOCKED:-}" ] || return 0
    exec 9>> ../.git/taramisu-ctl.lock
    flock -n 9 || die 'another taramisu-ctl.sh run is in progress'
    export TARAMISU_CTL_LOCKED=1
}

# Host state lives in .git next to the lock, so checkouts neither remove nor track it:
# the channel the host follows, and the channel and commit of the last successful deployment.
channel_file=../.git/taramisu-channel
deployed_file=../.git/taramisu-deployed

# Saved channel, empty if none is saved.
saved_channel() {
    if [ -e "$channel_file" ]; then
        cat "$channel_file"
    fi
}

# Saves a channel given with --channel, so later runs (and the update timer) stay on it.
save_channel() {
    [ -n "$channel_arg" ] || return 0
    [ "$(saved_channel)" != "$channel_arg" ] || return 0
    echo "$channel_arg" > "$channel_file"
    log "This host follows the $channel_arg channel from now on"
}

# True if the last successful deployment installed this channel and commit.
deployed() {
    [ -e "$deployed_file" ] && [ "$(cat "$deployed_file")" = "$1 $2" ]
}

# Images that publish.yml builds for every commit on main; keep in sync with its matrix.
published_images='api frontend docs storage-bootstrap'

# True if all images with this tag are in GHCR, false if one is missing. They are public, so no login is needed.
# Other errors, such as no network, stop the script, so they do not look like images that are still building.
images_published() {
    for image in $published_images; do
        if ! error=$(docker manifest inspect "ghcr.io/thi-taramisu/taramisu-$image:$1" 2>&1 > /dev/null); then
            case "$error" in
                *'manifest unknown'*) return 1 ;;
                *) die "cannot check the image taramisu-$image:$1 in GHCR: $error" ;;
            esac
        fi
    done
}

# Image tag that publish.yml gives a commit (docker/metadata-action type=sha).
commit_tag() {
    printf 'sha-%.7s\n' "$1"
}

# Timer and manual runs must not deploy at the same time. The lock lives in .git, so no checkout removes or tracks it,
# and the script keeps holding it when it continues as the script of a new version.
lock() {
    [ -z "${TARAMISU_CTL_LOCKED:-}" ] || return 0
    exec 9>> ../.git/taramisu-ctl.lock
    flock -n 9 || die 'another taramisu-ctl.sh run is in progress'
    export TARAMISU_CTL_LOCKED=1
}

# Host state lives in .git next to the lock, so checkouts neither remove nor track it:
# the channel the host follows, and the channel and commit of the last successful deployment.
channel_file=../.git/taramisu-channel
deployed_file=../.git/taramisu-deployed

# Saved channel, empty if none is saved.
saved_channel() {
    if [ -e "$channel_file" ]; then
        cat "$channel_file"
    fi
}

# Saves a channel given with --channel, so later runs (and the update timer) stay on it.
save_channel() {
    [ -n "$channel_arg" ] || return 0
    [ "$(saved_channel)" != "$channel_arg" ] || return 0
    echo "$channel_arg" > "$channel_file"
    log "This host follows the $channel_arg channel from now on"
}

# True if the last successful deployment installed this channel and commit.
deployed() {
    [ -e "$deployed_file" ] && [ "$(cat "$deployed_file")" = "$1 $2" ]
}

# Images that publish.yml builds for every commit on main; keep in sync with its matrix.
published_images='api frontend docs storage-bootstrap'

# True if all images with this tag are in GHCR, false if one is missing. They are public, so no login is needed.
# Other errors, such as no network, stop the script, so they do not look like images that are still building.
images_published() {
    for image in $published_images; do
        if ! error=$(docker manifest inspect "ghcr.io/thi-taramisu/taramisu-$image:$1" 2>&1 > /dev/null); then
            case "$error" in
                *'manifest unknown'*) return 1 ;;
                *) die "cannot check the image taramisu-$image:$1 in GHCR: $error" ;;
            esac
        fi
    done
}

# Image tag that publish.yml gives a commit (docker/metadata-action type=sha).
commit_tag() {
    printf 'sha-%.7s\n' "$1"
}

# Secrets live in iam/.env, generated by the same code as for local development.
ensure_env() {
    if [ -e ../iam/.env ]; then
        log 'Keeping existing iam/.env'
    else
        log 'Generating iam/.env with random secrets'
    fi
    ./dev.sh --init > /dev/null
    # On the server the proxy must accept connections from outside, locally it stays on 127.0.0.1.
    if ! grep -q '^PROXY_BIND=' ../iam/.env; then
        echo 'PROXY_BIND=0.0.0.0' >> ../iam/.env
        log 'Proxy will listen on all interfaces (PROXY_BIND=0.0.0.0 in iam/.env)'
    fi
    empty=$(grep -E '^[A-Z_]+=$' ../iam/.env | cut -d= -f1 | tr '\n' ' ')
    [ -z "$empty" ] || die "empty variables in iam/.env: $empty"
    log "iam/.env ok ($(stat -c %a ../iam/.env))"
}

# Server stack: compose.yaml only (no dev ports), images from GHCR instead of local builds.
compose() { docker compose --env-file ../iam/.env --env-file ../storage/.env -f compose.yaml "$@"; }
compose() { docker compose --env-file ../iam/.env --env-file ../storage/.env -f compose.yaml "$@"; }

# Waits until all given services report healthy. Unlike "compose up --wait" it keeps waiting
# when a service is briefly unhealthy, e.g. while Authentik migrates its database on first start.
wait_healthy() {
    timeout=$1
    shift
    waited=0
    for service in "$@"; do
        while :; do
            id=$(compose ps -q "$service")
            [ -n "$id" ] || die "$service is not running"
            status=$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id")
            case "$status" in
                'running healthy') break ;;
                running*) ;;
                *) die "$service stopped ($status); see: docker compose -f deploy/compose.yaml logs $service" ;;
            esac
            [ "$waited" -lt "$timeout" ] || die "$service not healthy after ${timeout}s ($status)"
            sleep 5
            waited=$((waited + 5))
        done
    done
}

# Loads the current proxy/nginx.conf. Tests first, so a broken config keeps the old one running. The proxy mounts
# the proxy directory, so it sees files that Git replaced. Runs before containers are replaced: a reloaded worker
# starts with the container addresses NGINX knew before (deploy/roll.sh).
reload_proxy() {
    compose exec -T proxy nginx -t -q || die 'nginx config test failed; the proxy keeps its old config'
    # nginx reports even a successful reload on stderr, so show its output only on failure.
    reload_output=$(compose exec -T proxy nginx -s reload 2>&1) || die "nginx reload failed: $reload_output"
}

backup_databases() {
    log 'Backing up the databases'
    # Created by us, otherwise Docker creates it as root and the backup user cannot write.
    mkdir -p -m 700 ../backups
    # The backup containers run as the checkout owner, so the files belong to it.
    BACKUP_UID=$(id -u)
    BACKUP_GID=$(id -g)
    export BACKUP_UID BACKUP_GID
    compose build --pull --quiet db-backup authentik-db-backup
    compose up -d --no-build --wait --wait-timeout 120 authentik-db db
    compose run --rm --no-deps -T authentik-db-backup \
        || die 'Authentik database backup failed; nothing was changed'
    compose run --rm --no-deps -T db-backup \
        || die 'database backup failed; nothing was changed'
}

# Same order as dev.sh: Authentik first, because the API needs its OIDC provider.
# Updates replace the LLM service, API, frontend and docs without downtime (deploy/roll.sh).
start_stack() {
    log 'Starting Authentik (several minutes on the first start, which migrates its database)'
    compose up -d --no-build authentik-db authentik-server authentik-worker
    wait_healthy 600 authentik-db authentik-server authentik-worker
    # Blueprint output may contain secrets.
    blueprint_log=../iam/.blueprint.log
    : > "$blueprint_log"
    chmod 600 "$blueprint_log"
    # Ours must come last: applied later, Authentik's own blueprints would reset what ours change,
    # such as the login title (#344).
    log 'Waiting for Authentik to apply its own blueprints'
    if ! compose exec -T authentik-worker ak shell < authentik-blueprints-wait.py > "$blueprint_log" 2>&1; then
        die 'Authentik did not finish applying its own blueprints. Details: iam/.blueprint.log (private; may contain secrets)'
    fi
    log 'Applying Authentik blueprints'
    # Ours must come last: applied later, Authentik's own blueprints would reset what ours change,
    # such as the login title (#344).
    log 'Waiting for Authentik to apply its own blueprints'
    if ! compose exec -T authentik-worker ak shell < authentik-blueprints-wait.py > "$blueprint_log" 2>&1; then
        die 'Authentik did not finish applying its own blueprints. Details: iam/.blueprint.log (private; may contain secrets)'
    fi
    log 'Applying Authentik blueprints'
    if ! compose exec -T authentik-worker ak apply_blueprint $(grep -v '^#' authentik-blueprints.txt) > "$blueprint_log" 2>&1; then
        die 'Authentik provisioning failed. Details: iam/.blueprint.log (private; may contain secrets)'
    fi
    rm "$blueprint_log"
    # Everything except the services the proxy forwards to, which are replaced one by one below.
    # The old API keeps serving while the migrations run, so they must stay compatible with it (deploy/README.md).
    log 'Starting the databases, storage and support services'
    # The one-shot jobs are left out: "up --wait" fails on a container that has exited, even successfully.
    # Without any service names, "up" would replace the whole stack at once, so a failed query stops here.
    services=$(compose config --services) || die 'cannot read the services from the Compose files'
    support=$(echo "$services" | grep -vxE 'llm|api|frontend|docs|proxy|migrate|storage-init|storage-config') \
        || die 'no databases or support services found in the Compose files'
    # shellcheck disable=SC2086 # one service name per line
    compose up -d --no-build --wait --wait-timeout 300 $support
    # Run explicitly, so their exit codes count and the new API starts only on the migrated schema. Through their own
    # containers rather than "run", so the final "up" finds them current and has nothing left to recreate.
    log 'Preparing storage and running migrations'
    compose up --no-build --no-deps --exit-code-from storage-init storage-init > /dev/null \
        || die 'storage bucket initialization failed'
    compose up --no-build --no-deps --no-log-prefix --exit-code-from migrate migrate \
        || die 'database migrations failed; the running version keeps serving'
    # A running proxy gets its new configuration first, so it already routes to the containers started below.
    # Compose recreates it only if its own service definition changed. The configuration is tested in a container of
    # its own first, so an invalid one never replaces the running proxy.
    if [ -n "$(compose ps -q proxy)" ]; then
        compose run --rm --no-deps -T proxy nginx -t -q > /dev/null \
            || die 'nginx config test failed; the proxy keeps running with its old config'
        compose up -d --no-build --no-deps --wait proxy
        reload_proxy
    fi
    # The LLM service first, so the new API finds its new version; the old API keeps working with it.
    ./roll.sh llm api frontend docs
    log 'Starting the API, frontend, docs and proxy'
    # Everything except the services the proxy forwards to, which are replaced one by one below.
    # The old API keeps serving while the migrations run, so they must stay compatible with it (deploy/README.md).
    log 'Starting the databases, storage and support services'
    # The one-shot jobs are left out: "up --wait" fails on a container that has exited, even successfully.
    # Without any service names, "up" would replace the whole stack at once, so a failed query stops here.
    services=$(compose config --services) || die 'cannot read the services from the Compose files'
    support=$(echo "$services" | grep -vxE 'llm|api|frontend|docs|proxy|migrate|storage-init|storage-config') \
        || die 'no databases or support services found in the Compose files'
    # shellcheck disable=SC2086 # one service name per line
    compose up -d --no-build --wait --wait-timeout 300 $support
    # Run explicitly, so their exit codes count and the new API starts only on the migrated schema. Through their own
    # containers rather than "run", so the final "up" finds them current and has nothing left to recreate.
    log 'Preparing storage and running migrations'
    compose up --no-build --no-deps --exit-code-from storage-init storage-init > /dev/null \
        || die 'storage bucket initialization failed'
    compose up --no-build --no-deps --no-log-prefix --exit-code-from migrate migrate \
        || die 'database migrations failed; the running version keeps serving'
    # A running proxy gets its new configuration first, so it already routes to the containers started below.
    # Compose recreates it only if its own service definition changed. The configuration is tested in a container of
    # its own first, so an invalid one never replaces the running proxy.
    if [ -n "$(compose ps -q proxy)" ]; then
        compose run --rm --no-deps -T proxy nginx -t -q > /dev/null \
            || die 'nginx config test failed; the proxy keeps running with its old config'
        compose up -d --no-build --no-deps --wait proxy
        reload_proxy
    fi
    # The LLM service first, so the new API finds its new version; the old API keeps working with it.
    ./roll.sh llm api frontend docs
    log 'Starting the API, frontend, docs and proxy'
    compose up -d --no-build --wait --wait-timeout 300 --remove-orphans
    if ! curl --fail --silent --max-time 2 --retry 15 --retry-connrefused --retry-delay 1 \
        --retry-max-time 30 http://localhost/health/ready > /dev/null; then
        die 'API not ready through the proxy; see: docker compose -f deploy/compose.yaml logs api proxy'
    fi
}

# Removes only our own images; images of other projects on the host stay.
prune_images() {
    log 'Removing unused taramisu images'
    docker image ls --filter 'reference=ghcr.io/thi-taramisu/*' \
        --format '{{if eq .Tag "<none>"}}{{.ID}}{{else}}{{.Repository}}:{{.Tag}}{{end}}' \
        | while read -r image; do
            # Docker refuses to remove an image that a container still uses, so those stay.
            if docker image rm "$image" > /dev/null 2>&1; then
                log "Removed $image"
            fi
        done
}

# Running services with tag and image digest, so an update or rollback can be checked.
show_status() {
    log 'Running services'
    {
        printf 'SERVICE\tSTATUS\tIMAGE\tDIGEST\n'
        for id in $(compose ps -q); do
            docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}	{{.State.Status}}{{if .State.Health}} ({{.State.Health.Status}}){{end}}	{{.Config.Image}}	{{.Image}}' "$id"
        done | while IFS="$(printf '\t')" read -r service status image image_id; do
            digest=$(docker image inspect --format '{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}' "$image_id")
            digest=${digest#*@sha256:}
            printf '%s\t%s\t%s\t%.12s\n' "$service" "$status" "$image" "${digest:--}"
        done | sort
    } | awk -F '\t' '
        { for (i = 1; i <= NF; i++) { cell[NR, i] = $i; if (length($i) > width[i]) width[i] = length($i) } }
        END { for (r = 1; r <= NR; r++) { for (i = 1; i <= 4; i++) printf "%-" width[i] "s  ", cell[r, i]; print "" } }'
}

update=false
version=
prune=false
channel_arg=
channel_arg=
while [ "$#" -gt 0 ]; do
    case "$1" in
        --update) update=true ;;
        --version)
            [ "$#" -ge 2 ] || usage
            version=$2
            shift
            ;;
        --version=*) version=${1#--version=} ;;
        --channel)
            [ "$#" -ge 2 ] || usage
            channel_arg=$2
            shift
            ;;
        --channel=*) channel_arg=${1#--channel=} ;;
        --channel)
            [ "$#" -ge 2 ] || usage
            channel_arg=$2
            shift
            ;;
        --channel=*) channel_arg=${1#--channel=} ;;
        --prune) prune=true ;;
        *) usage ;;
    esac
    shift
done
if $update && [ -n "$version" ]; then
    usage
fi
if [ -n "$version" ]; then
    printf '%s\n' "$version" | grep -Eq "$release_pattern" || die "invalid version '$version', expected vX.Y.Z"
fi
case "$channel_arg" in
    '' | release | main) ;;
    *) die "invalid channel '$channel_arg', expected release or main" ;;
esac
case "$channel_arg" in
    '' | release | main) ;;
    *) die "invalid channel '$channel_arg', expected release or main" ;;
esac

check_prerequisites
lock

# Channel of the installed version: the saved one; release on hosts installed before channels existed;
# empty on a fresh clone, which has installed nothing yet.
installed_channel=$(saved_channel)
if [ -z "$installed_channel" ] && [ -e ../iam/.env ]; then
    installed_channel=release
fi
channel=${channel_arg:-${installed_channel:-release}}
case "$channel" in
    release | main) ;;
    *) die "invalid saved channel '$channel' in .git/taramisu-channel; choose one with --channel release or --channel main" ;;
esac
if [ "$channel" = main ] && [ -n "$version" ]; then
    die 'this host follows main, --version selects a release; revert the change on main, or switch with --channel release'
fi
save_channel
head_commit=$(repo_git rev-parse HEAD)
# Continue with the script of the new version, because sh reads this file while it runs.
continue_with() {
    if $prune; then
        exec ./taramisu-ctl.sh "$@" --prune
    fi
    exec ./taramisu-ctl.sh "$@"
}

if [ "$channel" = main ]; then
    log 'Fetching main'
    repo_git fetch --quiet origin '+refs/heads/main:refs/remotes/origin/main' || die 'git fetch failed'
    # Without --update, a host that already follows main applies its checkout again.
    if $update || [ "$installed_channel" != main ]; then
        target=$(repo_git rev-parse refs/remotes/origin/main)
    else
        target=$head_commit
    fi
    # A failed deployment is not "deployed", so the update timer repeats it.
    if $update && deployed main "$target"; then
        log "Already up to date with main ($(commit_tag "$target"))"
        exit 0
    fi
    # Check before switching, so the checkout keeps matching the running stack.
    # TARAMISU_IMAGE_TAG (deploy/test-bootstrap.sh) replaces the commit's images, so they need no check.
    tag=$(commit_tag "$target")
    if [ -z "${TARAMISU_IMAGE_TAG:-}" ] && ! images_published "$tag"; then
        if $update; then
            # The update timer tries again later.
            log "Images $tag are not published yet (publish workflow still running or failed); nothing changed"
            exit 0
        fi
        die "images $tag are not published yet (publish workflow still running or failed); try again in a few minutes"
    fi
    if [ "$head_commit" != "$target" ]; then
        repo_git cat-file -e "$target:deploy/taramisu-ctl.sh" 2> /dev/null \
            || die "commit $target is older than taramisu-ctl.sh and cannot be installed with it"
        repo_git diff --quiet HEAD || die 'the checkout has local changes; remove them first (git status)'
        log "Switching the checkout from $(commit_tag "$head_commit") to main $(commit_tag "$target")"
        repo_git checkout --quiet --detach "$target"
        continue_with --channel main
    fi
    log "Main $(commit_tag "$head_commit")"
    # TARAMISU_IMAGE_TAG overrides the image tag only for deploy/test-bootstrap.sh, whose test commits have no images.
    export TARAMISU_VERSION="${TARAMISU_IMAGE_TAG:-$(commit_tag "$head_commit")}"
else
    log 'Fetching release tags'
    repo_git fetch --quiet --tags origin || die 'git fetch failed'
    installed=$(installed_version)
    if [ -n "$version" ]; then
        repo_git rev-parse --quiet --verify "refs/tags/$version" > /dev/null || die "release $version does not exist"
        target=$version
    elif $update || [ -z "$installed" ] || [ "$installed_channel" != release ]; then
        target=$(newest_version)
        [ -n "$target" ] || die 'no release tag vX.Y.Z found'
    else
        target=$installed
    fi
    repo_git cat-file -e "$target:deploy/taramisu-ctl.sh" 2> /dev/null \
        || die "release $target is older than taramisu-ctl.sh and cannot be installed with it"
lock

# Channel of the installed version: the saved one; release on hosts installed before channels existed;
# empty on a fresh clone, which has installed nothing yet.
installed_channel=$(saved_channel)
if [ -z "$installed_channel" ] && [ -e ../iam/.env ]; then
    installed_channel=release
fi
channel=${channel_arg:-${installed_channel:-release}}
case "$channel" in
    release | main) ;;
    *) die "invalid saved channel '$channel' in .git/taramisu-channel; choose one with --channel release or --channel main" ;;
esac
if [ "$channel" = main ] && [ -n "$version" ]; then
    die 'this host follows main, --version selects a release; revert the change on main, or switch with --channel release'
fi
save_channel
head_commit=$(repo_git rev-parse HEAD)
# Continue with the script of the new version, because sh reads this file while it runs.
continue_with() {
    if $prune; then
        exec ./taramisu-ctl.sh "$@" --prune
    fi
    exec ./taramisu-ctl.sh "$@"
}

if [ "$channel" = main ]; then
    log 'Fetching main'
    repo_git fetch --quiet origin '+refs/heads/main:refs/remotes/origin/main' || die 'git fetch failed'
    # Without --update, a host that already follows main applies its checkout again.
    if $update || [ "$installed_channel" != main ]; then
        target=$(repo_git rev-parse refs/remotes/origin/main)
    else
        target=$head_commit
    fi
    # A failed deployment is not "deployed", so the update timer repeats it.
    if $update && deployed main "$target"; then
        log "Already up to date with main ($(commit_tag "$target"))"
        exit 0
    fi
    # Check before switching, so the checkout keeps matching the running stack.
    # TARAMISU_IMAGE_TAG (deploy/test-bootstrap.sh) replaces the commit's images, so they need no check.
    tag=$(commit_tag "$target")
    if [ -z "${TARAMISU_IMAGE_TAG:-}" ] && ! images_published "$tag"; then
        if $update; then
            # The update timer tries again later.
            log "Images $tag are not published yet (publish workflow still running or failed); nothing changed"
            exit 0
        fi
        die "images $tag are not published yet (publish workflow still running or failed); try again in a few minutes"
    fi
    if [ "$head_commit" != "$target" ]; then
        repo_git cat-file -e "$target:deploy/taramisu-ctl.sh" 2> /dev/null \
            || die "commit $target is older than taramisu-ctl.sh and cannot be installed with it"
        repo_git diff --quiet HEAD || die 'the checkout has local changes; remove them first (git status)'
        log "Switching the checkout from $(commit_tag "$head_commit") to main $(commit_tag "$target")"
        repo_git checkout --quiet --detach "$target"
        continue_with --channel main
    fi
    log "Main $(commit_tag "$head_commit")"
    # TARAMISU_IMAGE_TAG overrides the image tag only for deploy/test-bootstrap.sh, whose test commits have no images.
    export TARAMISU_VERSION="${TARAMISU_IMAGE_TAG:-$(commit_tag "$head_commit")}"
else
    log 'Fetching release tags'
    repo_git fetch --quiet --tags origin || die 'git fetch failed'
    installed=$(installed_version)
    if [ -n "$version" ]; then
        repo_git rev-parse --quiet --verify "refs/tags/$version" > /dev/null || die "release $version does not exist"
        target=$version
    elif $update || [ -z "$installed" ] || [ "$installed_channel" != release ]; then
        target=$(newest_version)
        [ -n "$target" ] || die 'no release tag vX.Y.Z found'
    else
        target=$installed
    fi
    repo_git cat-file -e "$target:deploy/taramisu-ctl.sh" 2> /dev/null \
        || die "release $target is older than taramisu-ctl.sh and cannot be installed with it"

    # Compare commits, not tag names: several release tags can point at the same commit.
    target_commit=$(repo_git rev-parse "refs/tags/$target^{commit}")
    if $update && deployed release "$target_commit"; then
        log "Already up to date with the newest release $target"
        exit 0
    fi
    if [ "$head_commit" != "$target_commit" ]; then
        repo_git diff --quiet HEAD || die 'the checkout has local changes; remove them first (git status)'
        log "Switching the checkout from ${installed:-$(repo_git rev-parse --short HEAD)} to $target"
        repo_git checkout --quiet --detach "refs/tags/$target"
        # Older release scripts know no --channel; release is their only channel.
        continue_with --version "$target"
    fi
    # Compare commits, not tag names: several release tags can point at the same commit.
    target_commit=$(repo_git rev-parse "refs/tags/$target^{commit}")
    if $update && deployed release "$target_commit"; then
        log "Already up to date with the newest release $target"
        exit 0
    fi
    if [ "$head_commit" != "$target_commit" ]; then
        repo_git diff --quiet HEAD || die 'the checkout has local changes; remove them first (git status)'
        log "Switching the checkout from ${installed:-$(repo_git rev-parse --short HEAD)} to $target"
        repo_git checkout --quiet --detach "refs/tags/$target"
        # Older release scripts know no --channel; release is their only channel.
        continue_with --version "$target"
    fi

    log "Release $target"
    # The release tag is also the image tag. TARAMISU_IMAGE_TAG overrides it only for deploy/test-bootstrap.sh,
    # whose test release has no published images.
    export TARAMISU_VERSION="${TARAMISU_IMAGE_TAG:-$target}"
fi
    log "Release $target"
    # The release tag is also the image tag. TARAMISU_IMAGE_TAG overrides it only for deploy/test-bootstrap.sh,
    # whose test release has no published images.
    export TARAMISU_VERSION="${TARAMISU_IMAGE_TAG:-$target}"
fi
ensure_env
log 'Pulling images'
compose pull --quiet
backup_databases
backup_databases
start_stack
echo "$channel $head_commit" > "$deployed_file"
echo "$channel $head_commit" > "$deployed_file"
if $prune; then
    prune_images
fi
show_status