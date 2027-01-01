# Taramisu backend

Go HTTP API for Taramisu.

- **[Chi](https://github.com/go-chi/chi)** — routing
- **[Huma](https://huma.rocks)** — handlers, OpenAPI 3.1, Swagger UI at `/docs`
- **PostgreSQL** + **pgx** — database
- **sqlc** — queries in `db/queries/` → `internal/db/`
- **Atlas** — migrations from `db/schema.sql` in `db/migrations/`
- **Docker Compose** — Postgres, migrate, optional API container, optional pgAdmin

## Prerequisites

- Docker Compose v2.23.1+, Go 1.27.4+, make, OpenSSL and curl
- [Atlas](https://atlasgo.io/getting-started#installation) v1.4.3 — optional locally (Compose runs `arigaio/atlas:1.4.3`)
- [sqlc](https://docs.sqlc.dev/en/latest/overview/install.html) v1.31.1 — to regenerate or verify `internal/db/` after
  changing `db/queries/` or `db/schema.sql`

## Commands

Run from `backend/`. The full stack uses ports 80, 5432, and 9000; optional pgAdmin uses 5050.

```bash
make up
make pgadmin
make migrate
make test
make openapi
make migrate-diff name=my_change
make migrate-validate
make sqlc
make sqlc-diff
make lint
make fmt
make down
```

`make up` delegates to [`deploy/dev.sh`](../deploy/dev.sh) and starts the `taramisu` Compose project:
API, backend database and migrations, Authentik, frontend, and proxy. Startup provisions Authentik before starting the API.
See the [deployment README](../deploy/README.md) for setup, networking, and migration from the former two-project layout.

Container commands use `iam/.env` and `storage/.env`; `make init` generates them without starting services.
`make db` starts only the backend database, and `make migrate` applies its migrations.
These commands initialize the configuration automatically if needed.

`make pgadmin` starts [pgAdmin](https://www.pgadmin.org/) at <http://localhost:5050> (no login),
connected to the backend database. It remains opt-in through the `tools` profile.

To run the API directly on the host, copy `.env.example` to `.env`, stop the API container with
`docker compose --env-file ../iam/.env --env-file ../storage/.env -f ../deploy/compose.yaml stop api`, and follow
the [host storage setup](../deploy/README.md#seaweedfs-object-storage) before running `make run`.
`make run` and `make test` load the backend `.env`; bare `make` runs tests.
The host process listens on port 8080 directly (`HTTP_ADDR=:8080`). To return to the full Compose stack, run `make up`.

`make down` stops the entire stack, including frontend, proxy, and IAM, and preserves data and secrets.

> **Warning:** `make reset` stops the entire stack and deletes its backend, pgAdmin, Authentik, and storage data volumes.
> It keeps `iam/.env` and `storage/.env`; `make up` provisions a fresh stack afterward.

## Sentry

Reporting is optional: an empty `SENTRY_DSN` keeps JSON logs local. When enabled, Sentry receives application logs
at Info, Warn, and Error, subject to the configured log level. HTTP panics produce an event with a stack trace and the matched route.
Panic values and raw request data stay local, as do request, access-denial, and audit logs.
Application logs sent to Sentry omit raw error attributes.
Request bodies, headers, cookies, query parameters, and automatically collected user
information are excluded. In-flight requests drain before the database pool closes and pending reports flush;
draining lasts up to 60 seconds, as long as a model call may take, and the Compose API stop timeout is 70 seconds
to cover all three phases.

For **host execution** (`make run`), set `SENTRY_DSN`, `SENTRY_ENVIRONMENT=development`, and optionally
`SENTRY_RELEASE` in `backend/.env`. The host sends directly unless `SENTRY_TUNNEL_URL` is configured.

For **Compose/server execution**, set the backend project's `SENTRY_DSN` in **`iam/.env`**. `backend/.env` is not
read by Compose. Backend and frontend Compose builds share `SENTRY_ENVIRONMENT` (default `production`).
The API remains on internal networks and sends through `http://sentry-ingest:8081`; the dedicated ingest proxy forwards only POSTs to
that DSN's Sentry SaaS project envelope endpoint, with TLS verification. Port 8081 is not published and the
public listener has no ingest route. The original DSN stays in SDK envelopes and authentication headers.
See [deployment configuration](../deploy/README.md#sentry-reporting) for frontend build settings and verification.

## Project title images

Owners can `PUT /api/v1/projects/{project_id}/title-image` with exactly one
multipart `file` to upload or replace a title image, and `DELETE` the same URL
to remove it (idempotent, 204). Create the project first, then upload its image;
the same endpoint is used later from settings. PNG and JPEG files are decoded
and validated, with limits of 5 MiB and 20 million pixels. Other formats return
415, excessive size returns 413, and malformed multipart requests return 400.

Project create/read/list/update/replace responses include `title_image_url` when
an image exists. It is a relative authenticated download endpoint, not a public
S3 URL: `GET` requires project read permission and returns the image bytes.
Clients must send their bearer token (for example, fetch a blob for display).
Viewers and Editors cannot upload or remove images (403); non-members get 404.
Project metadata updates preserve the image.

Image metadata and the nullable project reference change atomically. Replaced,
removed, and deleted-project images become unreferenced rows; the existing
storage cleanup worker retries their S3 deletion at startup and every minute.
Replacement/removal also attempt cleanup immediately. Cleanup failure never
removes metadata needed for a later retry. Like attachment uploads, an upload
records its image before writing the object; if the upload fails or is
interrupted, cleanup deletes the unreferenced object after a ten-minute grace
period. Storage configuration and isolated integration test settings are shared
with the attachments API.

## Authentication

The React SPA authenticates directly with Authentik under `/auth/` (hosted Authentik login UI using OIDC Authorization Code Flow with PKCE)
and sends `Authorization: Bearer <JWT>` on every `/api/v1/*` request.
The Go API is 100% stateless across replicas: it verifies incoming `Bearer` JWTs (`RS256`, `iss`, `aud`, `exp`, and required `sub`, `name`,
`email` claims) against Authentik's JWKS keys (`OIDC_JWKS_URL`, cached in memory per replica) and resolves `sub` (`hashed_user_id`) to the local
`iam_user.id` UUID with `UpsertIAMUser` on every request. That only reads a known user; the ID is not cached, because the
account sync may delete the user.
`GET /api/v1/me` returns the authenticated caller's internal `id`, `issuer`, `subject`, `name`, and `email`.

## Authorization

Project roles (Viewer, Editor, Owner) and how to protect an endpoint are specified in
[project roles](../docs/internal/architecture/iam/project-roles.md); the helpers are in
`internal/httpapi/handlers/project_access.go`. Access is denied by default: every `/api/` operation is registered with
`handlers.Register` and an access declaration, and the API panics at startup if one is missing. Members are managed under
`/api/v1/projects/{id}/members`; changes to projects, members, and item definitions are stored in the audit history (`audit_event`).

Adding members and showing member names needs the Authentik Core API through `AUTHENTIK_API_URL` and `AUTHENTIK_API_TOKEN`.
The Compose stack sets both (see [IAM README](../iam/README.md#project-roles-groups-and-api-access)). For `make run` on the
host, copy the token from `iam/.env` into `backend/.env` (see `.env.example`). Without them the API starts,
omits member names, returns 503 for adding members and for `GET /api/v1/groups`, and does not remove deleted accounts and groups.

## MCP endpoint

`/api/v1/mcp` lets MCP clients such as Claude Code read projects as the logged-in user (#448). It is stateless and
answers with plain JSON. Every `GET` operation with project data is a read-only tool (`mcpReadTools` in
`internal/httpapi/handlers/mcp.go`); arguments and descriptions come from the OpenAPI spec. The tools read the routes with
the caller's token, like the assistant's tools, so the same access checks apply. The model runs in the client
([ADR 0007](../docs/internal/adr/0007-assistant-and-mcp-tools.md)).

Clients log in through Authentik: a request without a valid token gets a 401 whose `WWW-Authenticate` names
`/.well-known/oauth-protected-resource/api/v1/mcp` (RFC 9728), and that metadata names Authentik as the authorization server.
Authentik has no dynamic client registration, so the client uses the public client `taramisu` with the local callback
`http://localhost:33418/callback` from the blueprint:

```sh
claude mcp add --transport http --client-id taramisu --callback-port 33418 taramisu http://localhost/api/v1/mcp
```

`--client-id` is the value of `OIDC_CLIENT_ID` (default: `taramisu`).

Then run `/mcp` in Claude Code, select `taramisu` and log in in the browser.

With `MCP_WRITE_ENABLED=true` (in `iam/.env` for the stack), MCP also offers experimental tools that create and change
analysis content (`mcpWriteTools`). A change of an existing record takes its `version` and sends it as `If-Match`. The client
asks before each call; the audit history records the user as the actor. Deleting, members, and project operations are not
offered.

The login metadata builds its URLs from the `Host` and `X-Forwarded-Proto` headers, so reach the API only through the proxy.

## Archived projects

Owners can `POST /api/v1/projects/{id}/archive` and `POST /api/v1/projects/{id}/unarchive`.
Both return the project and are idempotent: repeated archive preserves its original timestamp.
State changes record project.archived or project.unarchived in the audit history.
Project responses include `archived_at` (null for active projects). The project list accepts
`?archived=true` (archived only), `?archived=false` (active only), or neither (both, the existing default).

The shared project authorization blocks project settings and all analysis-content writes while archived
with HTTP 409. Reads, project deletion, and membership maintenance (including leaving) remain available;
normal role and last-Owner rules still apply. Unarchive is Owner-only. Role failures retain 403/404 and
are checked before archive state. Archive state is checked against the database for every write,
without caching. Requests already authorized before archiving may still complete.

New project operations inherit archive protection through `InProject`. Only explicit exceptions use
`.AllowArchived()`: maintenance operations. A read permission on a write operation does not bypass protection.
The assistant (`POST /api/v1/assistant`) belongs to no project; its tools, and the open project named in
`project_id`, read projects through `GET` routes.
Run the backend integration tests with a migrated `TEST_DATABASE_URL` to verify the archive lifecycle,
filters, maintenance exceptions, and rejection of every registered project-content write.

## Logging

The API writes JSON log lines to stderr; `LOG_LEVEL` sets the minimum level (`debug`, `info`, `warn`, `error`; default `info`).

- Every request gets an ID: NGINX sets `X-Request-ID` to its `$request_id`, which also appears in its access log, and the API
  returns it in the response. Log lines written with the request context carry it as `request_id`. Without NGINX (for
  example `make run`), the API keeps an ID the client sends, so such IDs are only trustworthy behind the proxy.
- One `request` line per request with method, path, route, status, duration, and the caller's internal user ID (`actor`).
  Health checks are logged at `debug`.
- Security entries: `authentication failed` (with `reason`) and `access denied` (with `operation`, `status`, and `actor`;
  `warn` for 403, `info` for 404, which also covers records that no longer exist).
- Errors that a handler does not map to an HTTP status are logged as `unexpected error` (or `request cancelled` at `info` if
  the client went away); the client gets a plain 500 without the error text. That text can contain input values, for
  example from PostgreSQL errors. Panics are logged with their stack trace.
- In the Compose stack, set `LOG_LEVEL` in `iam/.env`.

What is logged and what is stored as audit history is described in [Audit and logging](../docs/internal/architecture/audit.md).
Deleting a project only marks it and hides it from all members. At start and once a day, the API deletes projects for good
that were marked more than `PROJECT_DELETE_GRACE_PERIOD` ago (default `720h`, 30 days), and the audit history of a deleted
project after `AUDIT_RETENTION_AFTER_DELETE` (default `8760h`, one year). In the Compose stack, set both in `iam/.env`.
Until the grace period ends, operators can restore a project with `cmd/restore-project`
([deployment guide](../deploy/README.md#restoring-a-deleted-project)). When no Owner of a project can act any more,
operators make a user Owner with `cmd/assign-project-owner` ([deployment guide](../deploy/README.md#giving-a-project-a-new-owner)).
With the Authentik directory configured, the API also deletes, at start and every hour, the users and groups that were
deleted in Authentik ([deleted accounts](../docs/internal/architecture/iam/project-roles.md#deleted-accounts)).

Changes of a record can send its version as `If-Match`; an outdated one is rejected with `412`. With `REQUIRE_IF_MATCH=true`
(default `false`; in the Compose stack in `iam/.env`), a change without it is rejected with `428`
([conflicting edits](../docs/internal/architecture/backend/backend-architecture.md#conflicting-edits)).

## Checks

```sh
curl -f http://localhost/health/ready
make -C ../deploy test
make test
TEST_DATABASE_URL='postgres://taramisu:taramisu@localhost:5432/taramisu?sslmode=disable' make test
```

Database tests need the running stack; they are skipped without `TEST_DATABASE_URL`.
API logs: `docker compose --env-file ../iam/.env --env-file ../storage/.env -f ../deploy/compose.yaml logs api`.

## Item and element attachments

Use `/api/v1/projects/{project_id}/{elements}/{element_id}/attachments` to list or upload
supporting files for an item or one of its elements, where `{elements}` is `item-definitions`,
`assets`, `damage-scenarios`, `threat-scenarios`, or `attack-paths`. Upload one multipart field
named `file` per request. Each file may be up to 10 MiB and must be PDF, PNG, JPEG, GIF, WebP, or
plain text. Listing supports `limit` (1–100, default 100) and `offset` (default 0).

GET and DELETE on the same path with `/{attachment_id}` download or remove that attachment.
List and download require project read permission. Upload and delete require edit permission.
Attachments appear only under their own item or element. Deleting an item or element, also
through the deletion of its item, queues its objects for removal by the same retry worker that
handles project and attachment deletion.

## Database migrations and sqlc drift detection

Migrations must work with the previous version of the API, which keeps serving while they run and are never rolled
back ([updates without downtime](../deploy/README.md#updates-without-downtime)): add tables and nullable columns (or
columns with a default) first; remove or rename what the current code uses only in a later release, once no version
that may still run or serve as a rollback target uses it. Servers can skip releases, e.g. update from v1 straight to v3.

After editing `db/schema.sql` or `db/queries/`, generate the corresponding Atlas migration and refresh the `sqlc` models:

```bash
make migrate-diff name=my_change
make sqlc
```

PostgreSQL extensions are the exception: Atlas without login rejects `CREATE EXTENSION` in `db/schema.sql` and ignores
extensions when it compares, so they are created only in a hand-written migration (`pg_trgm` and `unaccent` for the search,
in `20261123212752_search_extensions.sql`). `db/schema.sql` must not use objects that need them, such as trigram indexes,
because the drift check builds it in a database without extensions. Queries in `db/queries/` may use their functions.

CI verifies that migrations and generated Go models are in sync with `db/schema.sql` and `db/queries/`:

1. **Migration directory integrity (`atlas.sum`):**

   ```bash
   make migrate-validate
   # or directly with Atlas CLI:
   atlas migrate validate --dir file://db/migrations
   ```

2. **No pending schema drift between `db/migrations/` and `db/schema.sql`:**

   ```bash
   make migrate-diff name=drift_check
   git status --porcelain -- db/migrations
   # or directly with Atlas CLI against an empty dev database:
   atlas migrate diff drift_check \
     --dir file://db/migrations \
     --to file://db/schema.sql \
     --dev-url "$TEST_DATABASE_URL"
   test -z "$(git status --porcelain -- db/migrations)"
   ```

3. **`sqlc` generated code in `internal/db/` is up to date:**

   ```bash
   make sqlc-diff
   # or directly:
   sqlc diff
   ```

## Tests and coverage

Run unit tests with `make test`. Without `TEST_DATABASE_URL`, `TestPostgresReadiness` skips;
with it set, the test connects to PostgreSQL and checks `/health/ready` against the migrated database.

For local integration testing, start and migrate the Compose database, then run (Bash):

```bash
make db migrate
export TEST_DATABASE_URL='postgres://taramisu:taramisu@localhost:5432/taramisu?sslmode=disable'
go test -race -v ./...
```

This uses the local development database. To use a separate test database, create it first, then apply
the committed migrations with Atlas 1.4.1 and use the same URL for the tests:

```bash
export TEST_DATABASE_URL='postgres://taramisu:taramisu@localhost:5432/taramisu_test?sslmode=disable'
atlas migrate apply --dir file://db/migrations --url "$TEST_DATABASE_URL"
go test -race -v ./...
```

From `backend/`, generate and inspect statement coverage:

```bash
go test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
go tool cover -html=coverage.out
# Same test and coverage gate as CI (Python 3 required):
go test -race -v -covermode=atomic -coverprofile=coverage.out ./...
python3 scripts/check_coverage.py coverage.out
```

CI starts a dedicated `postgres:17-alpine` service with a fresh `taramisu_test` database, waits for
readiness, validates Atlas migration integrity and schema drift, checks `sqlc` code freshness, and applies
Atlas migrations before testing. `TEST_DATABASE_URL` enables the integration test.
The coverage checker enforces at least **80% statement coverage per package** under `internal/httpapi/...`
and future `internal/service/...`, using exact statement counts. CLI entrypoints (`cmd/`) and
`internal/db/` (including sqlc-generated `models.go` and `*.sql.go`) are excluded from the gate.
It prints a Markdown table and appends it to the GitHub Actions step summary, including when the gate
fails. Missing or empty domain coverage fails the check. The raw profile still contains all tested packages.

## Structure

```text
cmd/api/                       entrypoint
cmd/openapi/                   offline OpenAPI JSON export (stdout)
cmd/restore-project/           operator command: restore a deleted project
cmd/assign-project-owner/      operator command: make a user Owner of a project
db/                            schema, Atlas migrations, sqlc queries
internal/db/                   sqlc-generated query code
internal/httpapi/              router, OpenAPI
internal/httpapi/handlers/     HTTP handlers
internal/logging/              JSON logger, request IDs, request log
```

Health checks: `GET /health/live` and `GET /health/ready` (readiness checks Postgres).

## Item definitions

All routes below require an Authentik-issued Bearer JWT and are under `/api/v1/projects/{project_id}/item-definitions`.

| Method | Path suffix | Result |
| --- | --- | --- |
| GET | (none) | List items, with `limit` (default 50, maximum 100) and `offset` (default 0) |
| POST | (none) | Create an item; return 201 and a `Location` header |
| GET | `/{item_id}` | Read an item |
| PUT | `/{item_id}` | Replace an existing item; omitted optional fields become null |
| PATCH | `/{item_id}` | Update supplied fields; omitted fields stay unchanged |
| DELETE | `/{item_id}` | Delete an item; return 204 |

Create and replace require a nonblank `name` (up to 255 characters) and `scope_type`
(`ITEM` or `COMPONENT`). Optional text fields are `lifecycle_phase`,
`boundary`, `functions`, `operational_environment`, `item_definition_wp_09_01`,
`cybersecurity_specs_wp_10_01`, and `architectural_design`.
The three definition fields can be filled in independently after creating a draft item. The legacy
`item_definition_wp_09_01` remains available for unstructured imported definitions; it is not synchronized
with the three structured fields.
PATCH accepts explicit `null` to clear optional fields; `name` and `scope_type` cannot be null.
The database supplies `id` and `created_at`, which updates preserve.

Use Swagger UI at `/api/docs` and authorize with a Bearer JWT to try the routes. Example
request body for POST:

```json
{
  "name": "Headlamp",
  "scope_type": "ITEM",
  "lifecycle_phase": "development"
}
```

Access uses the [shared project authorization](../docs/internal/architecture/iam/project-roles.md):
Viewers can read; Editors and Owners can create, replace, update, or delete. Direct assignments and
assignable Authentik groups from the signed `taramisu_groups` token claim are supported.

Invalid inputs return 422. Missing or inaccessible projects and items return 404; members whose role
is too low receive 403. Deleting an item also deletes its assets, damage scenarios, threat scenarios,
attack paths, and their dependent properties, links, ratings, risk values, and treatment decisions.
The audit history records this as one `item_definition.deleted` event; the rows deleted with the
item get none. The frontend must ask for confirmation before deletion. Responses use the existing
problem JSON error format without database details.

Regenerate queries with `make sqlc` and the contract with `make openapi`. Run `make test`
for authenticated route/validation tests and set `TEST_DATABASE_URL` to a migrated database
for PostgreSQL CRUD, pagination, role, token-group access, and cascade-deletion tests. Database tests
roll back their fixtures and do not require a live Authentik instance.

## Asset cybersecurity properties and scenario links

[API contract and request examples](../docs/internal/dev-workflow/asset-properties-api.md)
cover assets, cybersecurity properties, and damage/threat scenario links. All routes require a
Bearer JWT and a project role: Viewers can read; Editors and Owners can write. The shared
project check runs before the handler, and SQL restricts records and references to the URL item.

## Risk values and treatment decisions

The backend calculates the risk values (`Store.RecalculateRisks` in `internal/db/risk_calculation.go`) in the
transaction of every change of an impact rating, a feasibility rating, or a link of a threat scenario, and of the
deletion of an attack path; before an impact rating or a damage scenario is deleted, it releases the treatment decisions
of their risk values. These changes take a per-item lock first (`Store.LockRiskInputs`).
`/api/v1/threat-scenarios/{threat_scenario_id}/risk-values` and `/risks` only read them;
`/api/v1/threat-scenarios/{threat_scenario_id}/risk-treatment-decisions` provides authenticated CRUD.
Both use shared project authorization: Viewers can read; Editors and Owners can write.
Non-members receive 404; members with insufficient roles receive 403. Related records and treatment claims are validated.
See [Risk calculation](../docs/internal/architecture/risk-calculation.md) for the rules and the
[risk API](../docs/internal/dev-workflow/risk-api.md) for the methods, fields, pagination, and errors.

## OpenAPI contract

With the Compose stack running: OpenAPI 3.1 at [http://localhost/openapi.json](http://localhost/openapi.json), Swagger UI at
[/api/docs](http://localhost/api/docs) (or `http://localhost:8080/openapi.json` and `http://localhost:8080/docs` when running standalone
on the host via `make run`, default `HTTP_ADDR=:8080`).
Example: `curl -fsS "http://localhost/openapi.json" -o openapi.json`.

For offline use and CI, commit [`openapi.json`](openapi.json) and refresh with `make openapi` (or
`go run ./cmd/openapi > openapi.json`; no DB or running server—`make up`/`make run` do not update the file).
API-changing PRs must include an updated spec; CI regenerates and fails if it is stale.
Source of truth: `internal/httpapi/`.

For host Go runs, configure S3 using [the storage setup](../deploy/README.md#seaweedfs-object-storage)
and the values in `.env.example`.

## Attack feasibility ratings

`/api/v1/item-definitions/{item_definition_id}/attack-paths/{attack_path_id}/feasibility-rating`
supports `rating_method` values `ATTACK_POTENTIAL`, `CVSS`, and `ATTACK_VECTOR`.
Projects expose nullable `default_rating_method` through project POST/GET/list/PUT/PATCH.
Changing it requires Owner (`PermManage`); PATCH omission preserves it, explicit null clears it,
and PUT omission clears it. Values use the same checked text choices as the rating method in #234.

Attack-path POST accepts optional `initial_rating_method`. The API snapshots the explicit value,
otherwise the project's default, otherwise `ATTACK_POTENTIAL`, in the same SQL statement that
creates the path. This snapshot is returned by path GET/list and is unchanged by path PUT/PATCH
or later project-default changes. Existing paths inherit their current rating method during migration,
or `ATTACK_POTENTIAL` if unrated; no existing rating inputs or results are changed.

Rating PUT uses this path snapshot when `rating_method` is omitted. An explicit method overrides it;
PATCH keeps the rating's current method when omitted. Neither operation changes the path's initial
snapshot. Deleting and recreating a rating also uses that snapshot. Selecting a project default or
creating a path does not create a rating with invented inputs: CVSS and attack vector still require
their complete inputs when the rating is saved.

The method belongs to the one-to-one rating record, so method and inputs change atomically.
Existing ratings receive `ATTACK_POTENTIAL`; migration preserves their stored results until the next write.

- Attack potential keeps the five existing nonnegative factors and the optional, sum-checked
  `ap_total_score`. Complete factors derive HIGH for totals <=13, MEDIUM <=19, LOW <=24,
  otherwise VERY_LOW. Incomplete drafts return no feasibility rating.
- CVSS uses **v3.1 exploitability only**, with required `cvss_attack_vector`
  (NETWORK/ADJACENT/LOCAL/PHYSICAL), `cvss_attack_complexity` (LOW/HIGH),
  `cvss_privileges_required` (NONE/LOW/HIGH), `cvss_user_interaction` (NONE/REQUIRED),
  and `cvss_scope` (UNCHANGED/CHANGED). Scope selects the privileges weight.
  The formula is `8.22 * AV * AC * PR * UI` from the
  [FIRST specification](https://www.first.org/cvss/v3.1/specification-document).
  Full-precision scores map to HIGH >=2.96, MEDIUM >=2.00, LOW >=1.06, otherwise VERY_LOW.
- Attack vector requires `attack_vector`: NETWORK maps to HIGH, ADJACENT to MEDIUM,
  LOCAL to LOW, and PHYSICAL to VERY_LOW.

These thresholds and vector mappings are application policy and should be reviewed by the
backend team against its chosen ISO/SAE 21434 approach. They are not the CVSS severity bands.
Inputs from another method are rejected with HTTP 422. PUT replaces all inputs; PATCH retains
omitted inputs, so switching methods must clear incompatible fields with null and provide the
new method's required fields in the same request. `rating_method` cannot be null.
The legacy `feasibility_rating` request field remains accepted, but the server derives its value.

The SQL write queries construct the proposed row, calculate scores, and persist the result in
one statement. PATCH locks its source row before merging fields. Database constraints enforce
method/input consistency, including for direct SQL writes; derivation runs through the API queries.
