# ADR 0007: Tools for the assistant and MCP clients

- Status: Proposed
- Issue: #449
- Related: #448 (MCP server), #450 and #451 (read and write tools), #299 (assistant tools), #426 (prompt injection),
  [ADR 0006](0006-conflicting-edits.md) (conflicting edits)

## Context

The assistant (#299) reads project data through tools, and MCP clients such as Claude Code are to do the same through an MCP
endpoint (#448). The access rules are not in a service layer: authentication runs as middleware, and every operation declares its
project access when it is registered. Archived projects, the audit history, and `If-Match` are handled per operation as well.

## Options

1. **Own toolsets with database access through the store.** Typed results, but every tool repeats the access check; a missing
   check shows data of other projects.
2. **Call the handler methods directly.** Reuses the handlers, but skips the middleware: authentication, access declarations,
   `If-Match`, and logging.
3. **Generate the tools from the OpenAPI spec.** Little code, but 98 operations, descriptions written for developers, and write
   operations included.
4. **Separate MCP service or local binary that calls the public API.** No backend change, but another deployment, and each user
   handles tokens on their own machine.
5. **Tools call the API's own routes** in-process with the caller's token.

## Decision

Option 5. A tool sends a request to the API's own router with the caller's `Authorization` header, so it passes the same
authentication and access checks as a request from the browser and needs no database code.

- MCP offers every `GET` operation with project data as a read tool, listed by operation ID. Its arguments and description come
  from the operation in the OpenAPI spec, so the spec's summaries are written for the model too. The API stops at startup if a
  listed operation is missing, and a test fails if a new `GET` operation is neither a tool nor listed as not offered.
- The MCP endpoint is `/api/v1/mcp`. It is stateless and answers with plain JSON, so any replica can answer and the proxy needs
  no streaming settings.
- MCP clients log in through Authentik. A `401` names the protected resource metadata (RFC 9728), which names Authentik.
  Authentik has no dynamic client registration, so clients use the public client `taramisu` with the local callback
  `http://localhost:33418/callback`.

## Write tools

Write tools are offered only through MCP; the assistant stays read-only, because the app has no confirmation for its actions.

- A write tool calls the `POST`, `PUT`, or `PATCH` route the same way; the route lookup also names the method.
- A change takes the `version` it is based on and sends it as `If-Match`, also when `REQUIRE_IF_MATCH` is off. A `412` goes back
  to the model as a tool error that asks it to read the record again.
- Write tools are marked as not read-only, so the client asks the user before each call. Delete tools come later and are marked
  as destructive.
- Write tools are behind a setting that is off by default.
- MCP clients get their own Authentik client (`taramisu-mcp`), and the API accepts its audience, so the audit history and logs show
  which changes came through MCP. This needs IAM's agreement.

## Consequences

- A new read tool needs one line with a name and an operation ID. A removed route stops the API at startup instead of breaking a
  tool.
- About 30 read tools, one per operation: the model may need several calls where a tool made for a task would need one.
- Tool results are the routes' JSON, including IDs and versions; this costs more tokens than results made for the model.
- Until the write tools come, requests through MCP look like requests from the frontend: same client, same audience.
- Read tools show only what the user can read, in the user's own client. Content written by other users can still steer the
  model (#426); for write tools, the confirmation in the client and the setting limit the damage.
- The Authentik blueprint lists the local callback as a redirect URI.
