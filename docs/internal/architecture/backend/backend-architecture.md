# Backend Architecture Overview

## Architecture

``` text
router.go
   |
   | Calls Register(api) on each handler
   v
newAPI / API handler
   |
   | Handles requests and business logic
   v
Store interface
   |
   +----> Real Store
   |         |
   |         +----> Integration tests
   |         |      (PostgreSQL, rolled-back transaction)
   |         |
   |         v
   |      Generated DB code
   |         |
   |         v
   |      *.sql files
   |      (queries for sqlc)
   |
   +----> Fake Store
             |
             v
          Unit tests
```

## Responsibilities

- **`router.go`** - Sets up the API and authentication, and calls `handlers.NewX(queries).Register(api)` once per resource. It does not
  list routes itself. `Queries` embeds the store interface of every resource.
- **`Register(api)`** - Method on each handler. Maps all routes of that resource (paths, methods, tag, security, status codes) to the
  handler's methods in the same file.
- **`newAPI`****/****`API`** - Holds dependencies and implements HTTP handlers and business logic.
- **`Store`** **interface** - Provides database operations through an interface.
- **Real Store** - Executes database queries through generated DB code.
- **`*.sql`****files** - Define SQL queries. Generated DB code can be created with `make sqlc`.
- **Fake Store** - Implements the same interface for tests, avoiding a real database.

## Core Principle

The API depends on an abstraction (`Store`), not directly on the database. Production uses the real Store; tests inject the Fake Store.

## Adding a Resource

1. In the handler file, add `NewX(store)` and `Register(api)`, which registers all routes of the resource.
2. Embed the resource's store interface in `Queries` in `router.go`.
3. Add `handlers.NewX(queries).Register(api)` to `newAPI`.

A missing `Register` call in step 3 compiles, but the routes return `404`. A route test through `httpapi.New` catches it.

## Conflicting edits

A change based on an outdated state is rejected instead of silently overwriting someone else's change. Why Taramisu uses
optimistic concurrency control with HTTP preconditions instead of edit locks is recorded in
[ADR 0006](../../adr/0006-conflicting-edits.md); this section describes the contract and how handlers implement it.

- **Version.** Every editable table has a `version` column. Every update raises it (`version = <table or alias>.version + 1`); deletes
  and cascades do not need to. `TestEveryUpdateRaisesTheVersion` checks the queries, because Atlas manages triggers only in
  its paid edition. Tables without fields to overwrite (links) and tables that are never edited are listed as exceptions in
  that test.
- **Responses.** Records return their version as the `version` field, so that lists carry it too, and single records also as
  the `ETag` header, for example `"3"`.
- **Requests.** `PUT`, `PATCH`, and `DELETE` send the version they are based on as `If-Match: "3"`. If the record has changed
  in the meantime, the API answers `412 Precondition Failed` with the current `ETag`, changes nothing, and records no audit
  event. `*` matches any version. A missing record is still `404`.
- **Proxies.** `If-Match` uses the strong comparison (RFC 9110), so a weak tag such as `W/"3"` never matches. nginx turns
  the `ETag` into a weak one when it compresses a response, so the proxy must not enable gzip for `/api/`. Clients that build
  `If-Match` from the `version` field are not affected.
- **Saving without a change** keeps the version: `Store.Audit` rolls back a change that records no event, so others who read
  the record before can still save. The handler then returns the record as it was before the change, because the record that
  the update returned carries a version that was never committed.
- **Scope.** The version covers the record's own fields, not the lists of records below it. Creating a record needs no
  version.
- **Create or replace.** The `PUT` of an attack feasibility rating creates it if the attack path has none. `If-Match`
  replaces an existing rating and fails with `412` if there is none, without `ETag`, because there is no version yet;
  `If-None-Match: *` creates a missing rating and fails with `412` and the current `ETag` if one exists.
- **Required header.** With `REQUIRE_IF_MATCH=true`, a change of a versioned record without `If-Match` (or
  `If-None-Match: *` for the create-or-replace `PUT`) is rejected with `428 Precondition Required`, after the access check
  and before the input is validated. The default is `false`, so that the current frontend, which does not send the header
  yet, can still save; turn it on once every client sends it. Creating a record, deleting threat-damage and
  threat-attack-path links, and deleting attachments never need the header.

In a handler, embed `IfMatch` in the input of the operation and call `check` with the version of the record that the change
has locked (`FOR UPDATE` or `FOR NO KEY UPDATE`) inside `Audit`. The row stays locked until the commit, so no other change can
come in between the check and the write. Return the result of `updated` instead of building the audit change with
`db.Updated` directly; it returns the record as before when nothing changed. A `DELETE` gets its own input type, so that the
`GET` of the same record does not accept `If-Match`. Store methods that lock the record themselves take a `db.VersionCheck`
instead. `TestEveryChangeIsDeclaredForVersions` lists every `PUT`, `PATCH`, and `DELETE` as versioned or unversioned (links); a
new operation must be added to one of the lists.

## Testing Routes

Route tests send real HTTP requests through `httpapi.New`, so the router, the authentication middleware and the handler are all exercised
together. Handlers are not registered on a bare `humatest` API, because that skips routing and authentication.

- **Fake Store** - Replaces the database, not the router. A fake must satisfy the `Queries` interface passed to `httpapi.New`; embed the
  interfaces it does not implement.
- **Authentication** - `/api/` routes require a Bearer JWT. Tests call `authtest.NewManagerAndToken(t)`
  (`backend/internal/auth/authtest/authtest.go`), which returns a real `*auth.Manager` backed by a local JWKS server and a valid
  `Bearer <JWT>` value. Pass the manager to `httpapi.New` and set the value as the `Authorization` header of each request. Tests that need
  custom claims use `authtest.NewFixture` and `Fixture.Token`; tests should not sign their own tokens.
- **Unauthenticated requests** - Tests that expect `401` send the request without the `Authorization` header.

### Two test types per resource

- **Unit test** - Wide matrix (status codes, validation, error mapping) with a fake store. No database, always runs.
- **Integration test** - One lifecycle (create, get, update, replace, delete) through `httpapi.New` against `db.New(tx)`. It runs inside a
  transaction that is rolled back and skips without `TEST_DATABASE_URL`.

Both go through the same entry point. Only the store differs. Run the integration tests with the stack's database, see the backend README.
