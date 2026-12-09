# ADR 0007: Tools for the assistant and MCP clients

- Status: Proposed
- Issue: #449
- Related: #448 (MCP server), #450 and #451 (read and write tools), #299 (assistant tools), #426 (prompt injection),
  #488 (assistant proposals), [ADR 0006](0006-conflicting-edits.md) (conflicting edits)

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

Write tools are experimental: they are offered only through MCP and only when a setting, off by default, turns them on. The
assistant gets no write tools; it proposes changes that the user applies in the panel ([below](#assistant-proposals)).

- Offered: the `POST` and `PATCH` operations of analysis content, and the `PUT` that creates the attack feasibility rating. Not
  offered: other `PUT` operations, which clear omitted fields, deleting, members and roles (#426), project operations, and
  attachments. A test fails if a new write operation is in neither list.
- A change sends the `version` it is based on as `If-Match`; a `412` goes back as a tool error that asks to read the record again.
- The tools are marked as not read-only, so the client asks the user before each call. The user can turn this off; a
  confirmation in Taramisu itself comes later, if time allows.
- The audit history records the user as the actor, as for every change ([audit](../architecture/audit.md), principle 1).

## Assistant proposals

The panel is the confirmation that the assistant was missing. The model never writes: it proposes, the API checks the proposal
without writing, and the frontend applies it after the user clicks Apply (#488).

Options:

1. **Write tools that wait for the user.** The tool loop pauses until the user confirms in the panel. Needs state on the server
   that survives across requests and replicas, and a question that waits longer than the proxy timeout.
2. **Proposals that the frontend applies.** No state on the server; the changes go through the normal routes.
3. **Proposals that the API applies in one database transaction.** All or nothing, but every route uses its own connection, so
   this needs write code outside the routes, against option 5 above.

Option 2.

- The assistant has one tool, `propose_changes`, with a summary and 1 to 10 steps. A step names an operation ID from the same
  list as the MCP write tools, its path parameters, its body and, for an update, the `version` it is based on. A step can use
  the ID of a record that an earlier step creates as `$N`.
- The API checks every step and writes nothing: the operation is in the list; the IDs are UUIDs or valid `$N` references; the
  body matches the route's request schema in write mode, so read-only fields are rejected; the parent belongs to the project, as
  for the read tools; the user's role allows changes and the project is not archived; an update names an existing record and its
  current `version`. A failed check goes back to the model as a tool error.
- The model only learns that the change is proposed. The checked proposal goes to the panel in the assistant's response, not
  through the model.
- The panel draws the proposal from the checked data, with the current and the new value of every field; the model's summary is
  only a heading, because content in the project can steer the model (#426). The user applies or discards it.
- On Apply the frontend sends the steps in order to the normal routes with the user's token and `If-Match`
  ([ADR 0006](0006-conflicting-edits.md)), and fills in `$N` from earlier steps. It stops at the first error and shows which steps
  were applied. Afterwards a note in the conversation tells the model what the user did.
- The API keeps no proposal. A proposal that was changed in the browser can only do what the user may do anyway, so the routes
  stay the only security boundary; the checks are there so the model gets early feedback and the user sees a proposal that can be
  applied.
- The audit history records the user as the actor and an `ai_suggestion.applied` event for every applied step
  ([audit](../architecture/audit.md)).

## Consequences

- A new read tool needs one line with a name and an operation ID. A removed route stops the API at startup instead of breaking a
  tool.
- About 30 read tools, one per operation: the model may need several calls where a tool made for a task would need one.
- Tool results are the routes' JSON, including IDs and versions; this costs more tokens than results made for the model.
- Requests through MCP look like requests from the frontend: same client, same audience, same audit events. Telling them apart
  needs an own Authentik client or an event for the origin, as planned for the assistant (`ai_suggestion.applied`).
- Read tools show only what the user can read, in the user's own client. Content written by other users can still steer the
  model (#426); for write tools, the confirmation in the client and the setting limit the damage.
- The Authentik blueprint lists the local callback as a redirect URI.
- There are two ways to change data with a model: MCP write tools, confirmed in the client, and assistant proposals, confirmed in
  the panel. Both use the same list of operations, so a new write operation is added once.
- A proposal can be applied only in part when a later step fails, for example because a record changed in the meantime. The
  panel shows which steps were applied; there is no rollback.
- Checking a proposal reads the records it changes, which costs requests and time within the assistant's limits of model and
  tool calls.
