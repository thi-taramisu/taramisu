# Local development stack

The `taramisu` Compose project includes the backend, Authentik, SeaweedFS, frontend, proxy, and documentation.
`compose.yaml` is the entry point; the included files describe each component.
Use Docker Engine 25+ (healthchecks with `start_interval`), Docker Compose v2.40+ (includes, inline configs, and
updates that recreate only changed services), make, OpenSSL, and curl.

## Commands

Run from the repository root:

```sh
make -C deploy init          # Generate missing secrets and validate configuration; no containers
make -C deploy up            # Provision Authentik, start the API, then frontend, docs, and proxy
make -C deploy db            # Start only the backend database
make -C deploy migrate       # Apply backend migrations
make -C deploy pgadmin       # Optional database UI on localhost:5050
make -C deploy migrate-diff name=my_change
make -C deploy down          # Stop the whole stack, preserving data and secrets
make -C deploy check-networks # Check the network segmentation of the running stack
make -C deploy backup        # run database backup for both db and authentik-db
```

The same commands remain available through `make -C backend`. Backend `run`, `test`, `sqlc`, `openapi`, `lint`, and `fmt`
remain backend-specific. Both `down` commands now stop frontend and proxy as well as backend and IAM.
The stack restarts with Docker (`restart: unless-stopped`) until it is stopped with `down`.

Run `make -C deploy loadtest` against the running stack to exercise authenticated project listing.
See [API load testing](../docs/internal/dev-workflow/load-testing.md) for requirements, thresholds, and results.

> **Warning:** `make -C deploy reset` (or `make -C backend reset`) deletes all six stack data volumes,
> including Authentik accounts and pgAdmin settings. Use `down` for a normal stop. Reset keeps `iam/.env` and `storage/.env`.

## Configuration and startup

`dev.sh` generates missing secrets in ignored `iam/.env` with mode 600. Docker must be running so it can first check for existing IAM data.
If an Authentik database volume already exists without `iam/.env`, startup stops instead of generating incompatible credentials.
Restore the matching secrets file before continuing. An existing file is reused and must contain all required values.
It validates the complete Compose configuration before starting any containers. Backend host settings in `backend/.env`
are used by `make run` and `make test`; they are not loaded for container commands.

Startup first verifies a password-authenticated query to the Authentik database, then waits for server and worker health.
It waits until Authentik has applied its own blueprints, which would otherwise reset values that ours set,
then applies the built-in and custom blueprints before starting the API.
The API waits for backend migrations, Authentik health, and storage bucket initialization. The script additionally checks `/health/ready`
before starting frontend and proxy.
It validates and reloads nginx so configuration changes and rebuilt API containers take effect on repeat starts.
A provisioning failure stops startup and writes a private `iam/.blueprint.log`, which may contain secrets.

Use `make up` for initial startup and configuration changes. A raw `docker compose up` does not generate secrets
or apply the custom blueprints.
For inspection and service-specific commands, supply both environment files, the root Compose file and the dev override:

```sh
docker compose --env-file iam/.env --env-file storage/.env -f deploy/compose.yaml -f deploy/compose.dev.yaml ps
docker compose --env-file iam/.env --env-file storage/.env -f deploy/compose.yaml -f deploy/compose.dev.yaml logs api authentik-server authentik-worker
docker compose --env-file iam/.env --env-file storage/.env -f deploy/compose.yaml -f deploy/compose.dev.yaml stop api
```

Current local addresses:

- Frontend: <http://localhost>
- Documentation: <http://localhost/docs/>
- API through the proxy: <http://localhost/api/v1/me> (requires `Authorization: Bearer <JWT>`)
- API Swagger UI: <http://localhost/api/docs> (OpenAPI spec: <http://localhost/openapi.json>)
- Authentik (via proxy): <http://localhost/auth/if/admin/>

`APP_URL` defaults to `http://localhost` and defines the public origin, OIDC callback (`${APP_URL}/auth/callback`),
post-logout return URL (`${APP_URL}/signed-out`), and Authentik's Base URL on its first start.
Authentik runs under `AUTHENTIK_WEB__PATH=/auth/` behind NGINX (`location /auth/`), so the public OIDC issuer is
`${APP_URL}/auth/application/o/taramisu/`, while the Go API fetches JWKS keys internally via
`http://authentik-server:9000/auth/application/o/taramisu/jwks/`.
The NGINX proxy load-balances `/api/v1/` across backend replicas (`least_conn` + runtime DNS resolution), routes `/api/docs` and
`/openapi.json` to the backend's Swagger UI and OpenAPI spec, and routes `/auth/callback` to the frontend SPA.
The API container has no host port binding in Compose, so scaling replicas (`--scale api=N`) works without port collisions.

## Networks and data

The networks follow the network segmentation of the architecture overview (#87). Compose owns every network and prefixes it
with the project name (for example `taramisu_proxy`); no externally created network is required.

| Network | `internal` | Members | Purpose |
| --- | --- | --- | --- |
| `edge` | no | proxy | published ports and internet access |
| `proxy` | yes | proxy, frontend, API, docs, Authentik server | proxy forwards requests (incl. `/auth/` to Authentik); API fetches JWKS from `authentik-server:9000` |
| `app-db` | yes | API, db, migrate, dev-db, pgAdmin | application database |
| `iam-db` | yes | Authentik server, worker, and database | IAM database |
| `storage` | yes | API, storage, storage-config, storage-init | private object storage |
| `llm` | yes | API, LLM service | API sends model requests to the LLM service |
| `llm-egress` | no | LLM service | internet access to the model API (SAIA); separate from `edge`, so the proxy cannot reach the service that holds the key |
| `dev-app` | no | db, pgAdmin | only from `compose.dev.yaml`, so these services can publish ports locally |
| `dev-iam` | no | Authentik server | only from `compose.dev.yaml`, separate from `dev-app` so Authentik cannot reach the application database |

Two containers can only reach each other if they share a network. The proxy can reach the frontend, the API, docs and Authentik, but no
database; the API cannot reach the Authentik database. Internal networks have no internet access, and containers that are only in
internal networks cannot publish ports. `compose.dev.yaml` therefore adds the `dev-app` and `dev-iam` networks together with the local ports
(db 5432, pgAdmin 5050, Authentik 9000). `dev.sh` and the Makefile always load it; without it only the proxy publishes a port.

For the default project name `taramisu`, volume names preserve the former Authentik branch's data:

- Backend database: `taramisu-backend_postgres_data`
- pgAdmin: `taramisu-backend_pgadmin_data`
- Authentik database: `taramisu-iam_authentik_database`
- Authentik files: `taramisu-iam_authentik_data`

Before the first startup after switching from the two-project layout, stop the old `taramisu-backend` and `taramisu-iam`
projects using their previous Compose files or your container manager. Preserve their volumes and `iam/.env`.
Do not run old and new database containers against the same volume simultaneously. Compose may warn that reused volumes
were created by the former projects; their names and data are intentionally retained.

Other checkouts may have volumes named `backend_postgres_data` or `deploy_postgres_data`; those are not selected automatically.
Check `docker volume ls` and migrate or explicitly override the volume names before using data from those layouts.

`COMPOSE_PROJECT_NAME` (or Docker Compose `-p`) changes both container/network names and the volume prefixes.
Use a separate checkout, secrets file, and free host ports as well when running multiple stacks.

## AI assistant (feature flag)

The assistant is off by default, so it can be merged and deployed before it is ready for every user. To turn it on, set
both in `iam/.env` and restart with `make -C deploy up`:

```sh
ASSISTANT_ENABLED=true
LLM_API_KEY=...   # personal SAIA key from https://saia.gwdg.de/keys
```

With the flag off, the API does not send questions to the LLM service (the assistant endpoint answers 503), and
`GET /api/v1/assistant` reports `{"enabled": false}`, so the workspace and the project list hide the Assistant button and panel.
With the flag on but no `LLM_API_KEY`, the panel is shown and answers that the assistant is not available.

## Assistant tracing with Langfuse (optional)

The LLM service can report every model call to a self-hosted [Langfuse](https://langfuse.com): messages, answer, tool calls,
token usage, duration and errors. All calls of one assistant question form one trace. Langfuse is not part of this stack.
For a request through the proxy, the trace has the ID of the request: the `X-Request-ID` response header, which the API
and proxy logs carry too.
It stores the full prompts, including project data, so only use an instance you run yourself, not Langfuse Cloud.

1. Start Langfuse on your machine with its [Docker Compose setup](https://langfuse.com/self-hosting/deployment/docker-compose).
   Publish `langfuse-web` on `127.0.0.1:3000` and on the Docker bridge (usually `172.17.0.1:3000`), not on all interfaces.
   Its other ports clash with this stack (5432, 9000) and are not needed from the host.
2. In Langfuse, create a project and an API key pair.
3. Set in `iam/.env` and restart with `make -C deploy up`:

   ```sh
   LANGFUSE_HOST=http://host.docker.internal:3000
   LANGFUSE_PUBLIC_KEY=pk-lf-...
   LANGFUSE_SECRET_KEY=sk-lf-...
   ```

Without these variables nothing is sent. `compose.dev.yaml` maps `host.docker.internal` to the host for the LLM service.
Reports are sent in the background; when Langfuse is unreachable, the LLM service logs a warning and the assistant keeps working.

## Assistant test set

[`assistant-test-set/`](assistant-test-set) measures how often the assistant answers correctly and how often it invents
data. It runs by hand against the local stack and the real model, not in CI. How to seed, run and read it is described in
the [assistant documentation](../docs/internal/architecture/assistant/test-set.md).

## Checks

```sh
make -C deploy test
make -C backend test
make -C deploy check-networks   # needs the running stack
```

The deployment tests need Python 3 and the Compose CLI, but no running Docker daemon.
They validate the real merged model, networks, volumes, and paths, while stubbing container operations and HTTP requests.
They cover startup ordering, first-run secrets, missing secrets with existing data, repeat starts, Makefile commands, and failure handling.
A live check should also start a fresh stack, verify readiness/login redirects, and restart it to check persistence.
`check-networks` starts a throwaway busybox container in one network at a time and tries to open TCP connections: allowed paths must be
reachable, forbidden paths (for example proxy → database, API → Authentik database, internet from internal networks) must not be.
Forbidden paths use the target's IP address, because Docker's DNS does not resolve service names outside their networks.

## Server (VM) setup and updates

`taramisu-ctl.sh` installs and updates taramisu on a Linux host with Docker (ARM64 or x86_64).
Unlike `dev.sh` it uses only `compose.yaml` (no dev ports) and pulls the API, frontend, docs, and storage bootstrap images from GHCR.
One Git commit selects both the checkout (compose files, nginx config, Authentik blueprints, migrations) and the images,
so they always fit together. A host follows one of two channels:

| Channel | For | Installs | Image tag |
| --- | --- | --- | --- |
| `release` (default) | production, demo | a release tag `vX.Y.Z` | `vX.Y.Z` |
| `main` | dev VM | the newest commit on `main` | `sha-<7-character commit>` |

The [publish workflow](../docs/internal/dev-workflow/docker-publishing.md) builds both kinds of images:
on every push to `main` and for every release tag.

### Prerequisites

Docker Engine 25+ with the Compose plugin 2.40+ ([install docs](https://docs.docker.com/engine/install/)), `git`, `curl`, `openssl`
and `flock` (util-linux). The script checks them and does not install anything.

### Host setup (once, as root)

1. Create a `taramisu` user as the only member of the `docker` group, and clone over HTTPS as that user
   (no GitHub account needed):

   ```sh
   useradd --system --create-home --groups docker taramisu
   install -d -o taramisu -g taramisu /opt/taramisu
   sudo -u taramisu git clone https://github.com/thi-taramisu/taramisu.git /opt/taramisu
   ```

2. Allow the people who deploy to run only this script as `taramisu`, not root or a shell:

   ```text
   # /etc/sudoers.d/taramisu (edit with visudo -f)
   %taramisu-admins ALL=(taramisu) NOPASSWD: /opt/taramisu/deploy/taramisu-ctl.sh
   ```

3. Configure Docker in `/etc/docker/daemon.json` and restart Docker before the first deployment
   (not in the compose files, because Docker Desktop has neither):

   ```json
   {
     "log-driver": "journald",
     "log-opts": { "tag": "{{.Name}}", "labels": "com.docker.compose.service" },
     "bip": "10.212.0.1/24",
     "default-address-pools": [ { "base": "10.213.0.0/16", "size": 24 } ]
   }
   ```

   - **Address ranges:** the stack creates about ten networks. By default Docker takes them from 172.17.0.0/16 to
     172.31.0.0/16 and 192.168.0.0/16 and cannot see address ranges that only exist behind the host's gateway, such as a VPN.
     If a stack network overlaps the address of someone connected over SSH, the host sends their replies into that network
     and the connection breaks. Choose ranges that neither the host's networks nor the VPN or LAN of the people who
     connect use; the values above are an example.
   - **Logs:** members of the `systemd-journal` group can read the logs without Docker access or sudo, for example
     `journalctl COM_DOCKER_COMPOSE_SERVICE=api -f` for all API containers, also those an update starts next to the old
     ones (they are numbered on, so a container name such as `taramisu-api-1` does not last). journald handles rotation.
     This group can read the whole system journal. Docker applies log settings when it creates a container, so after
     changing them, recreate the stack's containers (`docker compose ... up -d --force-recreate`).

### Usage

```sh
sudo -u taramisu /opt/taramisu/deploy/taramisu-ctl.sh                   # apply the installed version again; fresh clone: newest release
sudo -u taramisu /opt/taramisu/deploy/taramisu-ctl.sh --update          # install the newest version of the channel if it is newer
sudo -u taramisu /opt/taramisu/deploy/taramisu-ctl.sh --version v0.3.0  # install a specific release (also rollback)
sudo -u taramisu /opt/taramisu/deploy/taramisu-ctl.sh --prune           # also remove taramisu images no container uses
sudo -u taramisu /opt/taramisu/deploy/taramisu-ctl.sh --channel main    # follow main from now on and install its newest commit
sudo -u taramisu /opt/taramisu/deploy/taramisu-ctl.sh --channel release # back to releases: install the newest release
```

- The script refuses to run as root, because root would own `iam/.env` and Git objects and break the next regular run.
- `--channel` is saved in `.git/taramisu-channel`; later runs without it stay on that channel.
  On a checkout older than channels, `--channel` is unknown; move the checkout to `main` first, as root:
  `sudo -u taramisu git -C /opt/taramisu fetch origin main && sudo -u taramisu git -C /opt/taramisu checkout --detach FETCH_HEAD`.
- It fetches the release tags (or `main`), checks out the selected commit (detached) and continues with the script of that version.
  Versions older than the script cannot be installed with it. Database migrations are not rolled back, so going from `main`
  back to an older release only works while the database changes since then stay compatible with it.
- `--update` changes nothing if the newest version is already installed successfully; a failed deployment is repeated.
  On `main`, images of the newest commit must be in GHCR first, because the publish workflow needs a few minutes after a merge.
  Until then `--update` changes nothing, while the other commands stop with an error.
- Only one run at a time: a second run stops with an error while another one, for example the update timer, is deploying.
- On the first run it generates `iam/.env` with the same code as `dev.sh` and adds `PROXY_BIND=0.0.0.0` unless the
  file already sets it, so the proxy accepts connections from outside. Locally, and behind [Caddy](#https-with-caddy),
  the proxy stays on `127.0.0.1`.
- Every run pulls the images, runs pending migrations, replaces changed containers (see below),
  waits for the health checks
  (up to 10 minutes for Authentik, whose first start migrates its database), checks `/health/ready` through the proxy
  and ends with a table of services, image tags and digests.
- `--prune` removes only `ghcr.io/thi-taramisu/*` images; images of other projects on the host stay.
- Long-running containers have `restart: unless-stopped`: they come back after a crash, a Docker restart or a reboot
  of the host, without a run of the script. A container that crashes on start keeps restarting, so the run then ends
  with a timeout instead of an error; `docker compose ps` and the container's logs show the cause.
- The images are public, so no GHCR login is needed. The docs image contains its site URL from the repository variable `DOCS_SITE_URL`.

### Updates without downtime

An update replaces the LLM service, API, frontend and docs without failed requests (`deploy/roll.sh`, a step of
`taramisu-ctl.sh`). For each service whose configuration or image changed, it starts new containers next to the old
ones and stops the old ones only once the new ones are healthy and, behind the proxy, NGINX has served a request from
them. If that does not happen, it removes the new containers and stops the update; the old ones keep serving.
Each replaced service adds about NGINX's `fail_timeout` plus a few seconds.

- **Traffic before the healthcheck:** Docker's DNS lists a new container right away. The API therefore opens its port
  only once its readiness query succeeds; for frontend and docs NGINX retries a server error, 403 or 404 on another
  instance, as a broken static build answers with those.
- **Old and new side by side:** for `/assets/` and `/docs/` NGINX asks the other instance when one answers 404, so a
  page of one version finds files that only its own build has.
- **Running requests** get up to 60 seconds to finish (API and LLM service, `stop_grace_period` 70 s), as long as a
  model call may take. A stopping API, frontend or docs container then stays for at least 3 seconds without accepting
  connections, so NGINX retries them at once elsewhere until it has resolved the name without the old address.
- **Migrations run first and must work with the previous API version**, which serves for up to about a minute: add
  tables and nullable columns (or columns with a default) in one release, remove or rename only in a later one.
- **Short interruptions remain** when Authentik's version or configuration changes (1–2 minutes without login), when
  the proxy's service definition changes, and when an update pulls a new image for a moving tag such as
  `postgres:17-alpine` or `nginx:1.31-alpine`. Changes to `proxy/nginx.conf` only need a reload. The configuration is
  tested first in both cases, so an invalid one stops the update and the running proxy keeps its old configuration.
- A browser tab with the old frontend, or a page loaded in the moment the last old frontend container stops, may ask
  for old files that no longer exist; reloading the page helps.
- The final `docker compose up` scales a service started with `--scale` back to the Compose files' count, without these
  checks; set `deploy.replicas` to keep more instances.

Two notes on `PROXY_BIND=0.0.0.0`: ports published by Docker bypass UFW (filter in the `DOCKER-USER` chain or in the
provider's firewall), and without [HTTPS](#https-with-caddy) the server must not be reachable from the internet.
`PROXY_BIND` in `iam/.env` can also be an internal or VPN address instead; with HTTPS it stays `127.0.0.1`.

### HTTPS with Caddy

[Caddy](https://caddyserver.com) on the host terminates HTTPS in front of the stack: it obtains and renews a
Let's Encrypt certificate, redirects HTTP to HTTPS and forwards everything to the stack's proxy on `127.0.0.1:80`.
Only Caddy and SSH are reachable from outside, and UFW filters them, unlike ports published by Docker.
The stack's proxy passes on that the browser used HTTPS, so Authentik builds `https://` URLs for login and logout.

Prerequisites: a DNS `A` record for the domain points to the host, and ports 80 and 443 are open in the provider's
firewall for all sources (Let's Encrypt checks from several places in the world, so a geo-IP filter breaks it).

1. Before the first deployment, add `PROXY_BIND=127.0.0.1` and `APP_URL=https://<domain>` to `iam/.env`
   (generate the file with `sudo -u taramisu /opt/taramisu/deploy/dev.sh --init` first). On a running host, change
   both and run `taramisu-ctl.sh` once; it also updates the login redirects in Authentik. Authentik keeps the Base URL
   from its first start, so also change it in the Authentik admin interface under **System** > **Settings**.
2. Install Caddy from its [Debian repository](https://caddyserver.com/docs/install#debian-ubuntu-raspbian)
   (distribution packages may be outdated) and write `/etc/caddy/Caddyfile`:

   ```text
   {
       # The stack's proxy holds 127.0.0.1:80, so Caddy only listens on the public address.
       default_bind <public IPv4 address>
   }

   <domain> {
       # No encode: compressed API responses would get weak ETags, which If-Match never matches.
       reverse_proxy 127.0.0.1:80
   }
   ```

3. `systemctl restart caddy`, then check `journalctl -u caddy` for `certificate obtained successfully`.
   Caddy retries on its own if the ports were still closed.
4. Allow only SSH and the web ports: `ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable`.
5. Set the repository variable `DOCS_SITE_URL` to `https://<domain>` for the next docs image (optional; links inside the
   docs are relative).

The local stack and the SSH tunnel keep using plain HTTP: requests that do not come through Caddy keep the scheme of the proxy.

### Automatic updates (dev VM)

The dev VM follows `main`, so every merged pull request reaches it without anyone deploying by hand.
A systemd timer on the VM runs `taramisu-ctl.sh --update --prune` 5 minutes after the previous run has finished.
The VM fetches from GitHub and GHCR; GitHub needs no access to the VM and no deployment secrets.
A merge is live a few minutes after the publish workflow has finished: up to about 5 minutes until the next check,
plus the deployment itself.

Set up once, as root, after the host setup above:

```sh
sudo -u taramisu /opt/taramisu/deploy/taramisu-ctl.sh --channel main
install -m 644 /opt/taramisu/deploy/systemd/taramisu-update.service /opt/taramisu/deploy/systemd/taramisu-update.timer \
  /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now taramisu-update.timer
```

The units are copied, not linked, because every update replaces the checkout they would point to.
Copy them again when they change in the repository. If the service user has another name than `taramisu`,
set it with `systemctl edit taramisu-update.service` (`[Service]` and `User=<name>`).

```sh
systemctl list-timers taramisu-update.timer  # next check
journalctl -u taramisu-update -f             # output of the update runs, including the status table
systemctl stop taramisu-update.timer         # pause updates, for example during a demo; start continues them
```

- A failed run marks `taramisu-update.service` as failed, and the next run repeats the deployment.
- If the publish workflow failed for the newest commit, the VM stays on its version and logs that the images are missing.
- Roll back on the dev VM by reverting the change on `main`. Migrations are not rolled back, so they must stay compatible
  with the previous version of the API.
- The same timer also works on a release host, but only once the newest release contains channels: older release scripts
  restart the whole stack on every `--update`.

### Testing without a VM

`deploy/test-bootstrap.sh` runs the script in a throwaway privileged `docker:dind` container: a `taramisu` user in the
`docker` group owns a real clone with all tags plus test releases made from the working tree: `v99.0.0`, `v99.0.1`,
and `v99.0.2` on the same commit as `v99.0.1`, followed by one more commit on `main`. Its origin is a local repository
in the container. The test commits have no published images, so the test uses the `latest` images.
The first run takes about 10–15 minutes.

```sh
deploy/test-bootstrap.sh       # install the newest test release, ends with the status table
deploy/test-bootstrap.sh sh    # or a shell as taramisu, e.g. to try --version v99.0.0 and --update
```

In the shell, `test-main-commit` adds a commit to `main` on the origin, like a merged pull request.
To try the main channel, run `deploy/taramisu-ctl.sh --channel main`, then `test-main-commit` and `deploy/taramisu-ctl.sh --update`.
With `env -u TARAMISU_IMAGE_TAG` in front, `--update` checks GHCR and finds no images for the test commit.

### Live multi-replica and failover verification

```sh
make -C deploy test-stack
```

Requires a running stack (`make -C deploy up`); the runner does not start one.
It obtains an access token through the OIDC PKCE flow against Authentik via NGINX (`/auth/`), checks its claims,
and temporarily scales `api` to 2 replicas.
It checks that the login page shows the title from `iam/blueprints/branding.yaml`.
It verifies direct token acceptance and rejection on each replica's container IP
and that sequential requests through NGINX reach both replicas.
Under continuous load, it verifies that no request fails while a replica is stopped (`docker stop`, SIGTERM)
or killed (`docker kill`, SIGKILL).
In rolling-deploy order, it starts a replacement replica, stops an old one, and verifies that NGINX serves the new one
and drops the old one, and that the new replica accepts the token with a cold cache.
Finally it runs `deploy/roll.sh --dev --force llm api frontend docs`, the step every update runs, under continuous load on
the API, the frontend and the docs, and expects no failed request and only new containers afterwards. It also replaces
the frontend without load, after which the first requests must succeed, and after an interrupted update that left a
broken version next to the working one, which must keep serving until its replacement does.
It restores the initial replica count on success, failure, and SIGINT/SIGTERM (exit code 130; 2 if the restore fails);
further signals are ignored while it restores.
Cleanup verifies the restored replicas directly and reloads NGINX to clear stale upstream addresses
and passive failure state. The failover tests themselves verify runtime recovery without a reload.
`python3 deploy/stack_test.py --self-check`, run by `make -C deploy test`, checks offline that `proxy/nginx.conf`
still matches the timings and log format the runner parses.
To run single tests, pass their names, e.g. `python3 deploy/stack_test.py MultiReplicaFailoverTest.test_04_sigterm_stop_failover`.
Proxy requests are tagged with `User-Agent: stack-test/<run>/<phase>` so access-log checks ignore other traffic.
For HTTP URLs using `localhost`, the runner connects to `127.0.0.1` while preserving the original
Host header, URLs, cookies, and OIDC issuer. Compose publishes the proxy on IPv4; avoiding a failed IPv6
connection attempt keeps the load frequent enough to exercise the outage window on Windows too.

Failover mechanics in `proxy/nginx.conf`, which the runner reads its timings from:

- Retry: `proxy_next_upstream` resends a request to the other replica when its connection is refused (logged as `502`)
  or times out after `proxy_connect_timeout 2s` (`504`); the access log records both attempts in `$upstream_addr` and `$upstream_status`.
- Passive health check: `max_fails=1 fail_timeout=10s` marks a replica down for 10 seconds after one failed attempt.
- Runtime re-resolution: `resolver 127.0.0.11 valid=2s` re-queries Docker's embedded DNS, which drops a stopped container's address,
  so NGINX removes it from the upstream pool within the TTL.
  The test waits until `fail_timeout` and the TTL have passed and then expects no further attempts on the dead replica.

> **Worktrees and multiple checkouts:** Compose uses fixed host ports and the project name `taramisu`,
> so every checkout and worktree talks to the same running stack.
> Bind mounts such as the proxy's `nginx.conf` point to the checkout that last recreated the container;
> run `make -C deploy up` from your main checkout when you finish in a worktree.

## Restoring a deleted project

Deleting a project in the application only hides it; the API deletes it for good after `PROJECT_DELETE_GRACE_PERIOD`
(default 30 days, set in `iam/.env`). Until the API has done that, which it does at start and once a day, an operator can
restore the project with its content and members. The command is part of the API image since this feature. Run from the
repository root; on the VM that is `/opt/taramisu`, as root with `sudo -u taramisu` in front, because only the `taramisu`
user may use Docker there:

```bash
docker compose --env-file iam/.env -f deploy/compose.yaml run --rm --no-deps --entrypoint /restore-project api \
  -project <project id> -actor <user id> -operator <your name>
```

- Deleted projects that can still be restored: `SELECT id, name, deleted_at FROM tara_project WHERE deleted_at IS NOT NULL;`
- The actor is the `iam_user.id` recorded for the `project.restored` event, for example the Owner who asked for the
  restore: `actor_user_id` of the project's latest `project.deleted` event in `audit_event`
  ([Audit and logging](../docs/internal/architecture/audit.md#who-may-read-the-history)). If that account has been deleted
  since, name another member.
- The operator is your own name or user name (letters, digits, `.`, `_`, `@`, `-`). The event records it, because the
  actor alone does not show who ran the restore.
- If no Owner of the restored project can act any more, [give it a new Owner](#giving-a-project-a-new-owner).

## Giving a project a new Owner

A project can lose every Owner who can act, for example when an Authentik administrator deletes or deactivates the account
of its only Owner ([ownership](../docs/internal/architecture/iam/project-roles.md#ownership)). When the API removes a
deleted account that was a project's only Owner, it logs the warning `projects without an Owner after removing deleted
accounts` with the project IDs. If the account was only deactivated, reactivating it is enough. Otherwise, at the request
of the project's members, an operator makes a user Owner. The command is part of the API image since this feature; run it
like the [restore command](#restoring-a-deleted-project):

```bash
docker compose --env-file iam/.env -f deploy/compose.yaml run --rm --no-deps --entrypoint /assign-project-owner api \
  -project <project id> -email <email of the new Owner> -operator <your name>
```

- The new Owner needs an active Authentik account with this email address. A member keeps their assignment, raised to Owner;
  anyone else is added as Owner and sees the project in their project list.
- A project marked as deleted must be [restored](#restoring-a-deleted-project) first.
- The audit history records the change with the new Owner as the actor and your name as the operator, like a restore.

To find the project by name, with the Authentik `uid` of its current user Owners (empty if it has none; projects marked as
deleted are left out):

```sql
SELECT p.id, p.name, u.external_iam_sub AS owner_uid FROM tara_project p
LEFT JOIN project_role_assignment a ON a.tara_project_id = p.id AND a.project_role = 'OWNER' AND a.user_id IS NOT NULL
LEFT JOIN iam_user u ON u.id = a.user_id
WHERE p.deleted_at IS NULL AND p.name ILIKE '%<name>%';
```

## Database password mismatch

`POSTGRES_PASSWORD` initializes a new database; changing `PG_PASS` in `iam/.env` does not update a password stored in an existing volume.
The database health check uses a network connection with that password, so a mismatch stops startup before Authentik starts.
A socket-based `pg_isready` check cannot detect this mismatch.

If logs report `password authentication failed for user "authentik"`, restore the matching `iam/.env` or deliberately update the database
role password to the configured value. Keep the other original Authentik secrets as well. For disposable local data, `make -C deploy reset`
removes all stack data volumes; the next `make up` initializes them with the current secrets.

## Documentation service

`compose.docs.yaml` builds from the repository root and publishes only
`docs/external/`. Nginx forwards `/docs/` over the internal `proxy`
network. Neither the docs nor the API container binds a host port; all HTTP traffic enters through the proxy on port 80.

`DOCS_SITE_URL` defaults to `http://localhost`. Set it to the public origin
(e.g. `https://tara.security.science`) when building. The container fixes
`DOCS_BASE_URL=/docs/`. DNS and TLS require separate configuration.

After changing the content or origin, rebuild the docs. NGINX learns the new container address within a few seconds
(`resolve` upstream); requests in that moment may fail:

```sh
docker compose --env-file iam/.env --env-file storage/.env -f deploy/compose.yaml up --build -d docs
```

## Standalone author preview

With Node.js 24 and npm, no application stack needed:

```sh
cd docs/docusaurus
npm ci
npm start
```

Open <http://localhost:3001> for live preview at `/`.
See the [tooling guide](../docs/docusaurus/README.md) for other build options.

## SeaweedFS object storage

`make up` starts SeaweedFS on the private `storage` network and creates the application bucket automatically.
Only SeaweedFS, the API and provisioning jobs join this network; storage has no published ports or console.
The API uses a separate bucket-scoped key and `http://storage:8333`.
The server allows 32 volumes of 1 GiB each (about 32 GiB total before overhead).
When no writable space remains, uploads fail until you free space or increase capacity.

`make init` creates `storage/.env` for storage credentials; existing IAM credentials stay unchanged.
Older IAM files also receive the service-account token required by the current backend.
If storage data already exists, restore missing credentials from backup instead.
To rotate keys, stop `api` and `storage`, update the file, then run `make up`.

For host Go development, complete initial setup first, then run from the repository root:

```sh
docker compose --env-file iam/.env --env-file storage/.env -f deploy/compose.yaml \
  -f deploy/compose.dev.yaml -f deploy/compose.storage-dev.yaml up -d --build --wait storage-init db authentik-server authentik-worker
docker compose --env-file iam/.env --env-file storage/.env -f deploy/compose.yaml stop api
```

Copy the bucket-scoped credentials and bucket name into `backend/.env`; use `S3_ENDPOINT=http://localhost:8333`, then `make -C backend run`.

**Backups:** stop `api`, `storage-init`, and `storage`, then archive the entire `${COMPOSE_PROJECT_NAME}-storage_data`
volume, including filer metadata, preserving ownership. Keep an encrypted off-host copy alongside `storage/.env` and the image version.
Restore into an empty volume with storage stopped, start the same version, and verify object contents through S3.
The `storage_config` volume is regenerated from `storage/.env`. `down` preserves volumes; `reset` deletes them.

Run `make -C deploy test-storage` for isolated live S3, network, rotation, and restore checks (requires Linux Docker and Python 3).

## Sentry reporting

The Compose stack reads **`iam/.env`**. `backend/.env` only configures a backend started on the host, and
`frontend/.env.local` only configures a frontend built/run directly with Vite. To enable the Compose stack:

```dotenv
SENTRY_DSN=https://PUBLIC_KEY@o123.ingest.de.sentry.io/BACKEND_PROJECT_ID
VITE_SENTRY_DSN=https://PUBLIC_KEY@o123.ingest.de.sentry.io/FRONTEND_PROJECT_ID
SENTRY_ENVIRONMENT=production
```

Use the actual DSNs from each Sentry project's client-key settings. Empty DSNs disable reporting. Optional
`SENTRY_RELEASE` and `VITE_SENTRY_RELEASE` identify releases. Backend and frontend Compose settings share
`SENTRY_ENVIRONMENT` and default to `production`. Rebuild the frontend after changes with `make -C deploy up`.

For prebuilt GHCR images, set repository Actions variables `VITE_SENTRY_DSN` and optionally `SENTRY_ENVIRONMENT`
before publishing. The latter defaults to `production`; configure the deployed backend with the same name.
Frontend DSNs are public in browser JavaScript; Sentry auth tokens must never be used as build arguments.

The API keeps its internal-only networks. Its Sentry HTTP transport routes envelopes to the dedicated ingest proxy's unpublished
port 8081 while retaining the original DSN. The proxy accepts only POSTs for the configured backend project and
forwards them to that DSN's Sentry SaaS HTTPS host with certificate verification. Other paths/projects/methods are
rejected; incoming cookies and Authorization headers are removed. This is not a general outbound proxy, and the
public port 80 listener exposes no ingest endpoint. With no backend DSN, the internal listener rejects all requests.
The ingest configuration is generated on startup. The API depends on this service, so it starts first and remains
available until the API has drained requests, closed its pool, and flushed reports during shutdown.

`make -C deploy test` checks configuration and defaults. After starting the stack, run
`python3 deploy/sentry_smoke_test.py` from the repository root (or pass `--api-image IMAGE`). It uses temporary
isolated networks and a local TLS collector to verify actual SDK delivery, upstream verification, method/project
restrictions, API network isolation, and the absence of a public ingest route. No test event reaches Sentry.
The existing full-stack test continues to cover real OIDC logins, API replicas, and failover.

## Database backups

Two one-shot containers back up the databases `db-backup` and `authentik-db-backup`.

- **Local development:** Run `make -C deploy backup` (it starts the databases if they are not running).
- **Server:** `deploy/taramisu-ctl.sh` runs both backups before each deployment or any migration. A failed backup stops the deployment.

There is no schedule; a backup is made when you run it or when a server deployment runs.

### What a backup looks like

`backups/<UTC timestamp>_<database>/` (ignored by Git, owned by the checkout owner, never by root) contains:

- `<database>.dump.age`: a `pg_dump -Fc` dump, encrypted with `age` for the public keys listed in `BACKUP_PUBLIC_KEYS`
- `sha256sums.txt`: checksum of the encrypted file, so integrity can be checked without the private key

### Configuration

| Variable | Where | Default | Meaning |
| --- | --- | --- | --- |
| `BACKUP_RETENTION_DAYS` | `iam/.env` | `15` | Backups older than this many days are deleted (whole number, 1 to 36500) |
| `BACKUP_PUBLIC_KEYS` | `iam/.env` | | Public keys (`age1...`), comma separated (no space in between), one per team member |
| `VERIFY_RESTORE` | `iam/.env` | `false` | `true` restores the dump into a scratch database and compares the table count |

### Retention

After each successful backup, the script deletes backups of that database whose folder timestamp (UTC) is older than
`BACKUP_RETENTION_DAYS` days (15 days by default). The two databases are handled independently.
A failed backup deletes nothing, so the last good backups survive a broken database.
Backups are made manually or per server deployment.

### Keys

Only public keys are on the server, so it can create backups but not read them.
Run `age-keygen -o taramisu-backup.key`, keep that file private, and add the `age1...` to `BACKUP_PUBLIC_KEYS`. It applies to new backups only.

### Restore

Do this on a machine that has the private key:

```sh
cd backups/<timestamp>_<database>
sha256sum -c sha256sums.txt
age -d -i /path/to/taramisu-backup.key -o <database>.dump <database>.dump.age

cd ../../deploy
c="docker compose --env-file ../iam/.env -f compose.yaml -f compose.dev.yaml"   # on the server: -f compose.yaml only
$c exec -T <db-service> sh -c 'createdb -U "$POSTGRES_USER" restore_test'
$c exec -T <db-service> sh -c 'pg_restore --no-owner -U "$POSTGRES_USER" -d restore_test' < ../backups/<timestamp>_<database>/<database>.dump
$c exec -T <db-service> sh -c 'psql -U "$POSTGRES_USER" -d restore_test -c "\dt"'
$c exec -T <db-service> sh -c 'dropdb -U "$POSTGRES_USER" restore_test'
rm ../backups/<timestamp>_<database>/<database>.dump    # the plaintext dump
```

`<db-service>` is `db` for the Taramisu database and `authentik-db` for Authentik.

The restored data only works with the original `AUTHENTIK_SECRET_KEY` and `PG_PASS` from `iam/.env`.
