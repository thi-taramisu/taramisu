# ADR 0009: Assistant proposals that the user applies

- Status: Proposed
- Issue: #488
- Related: [ADR 0007](0007-assistant-and-mcp-tools.md) (tools for the assistant and MCP clients), [ADR 0006](0006-conflicting-edits.md)
  (conflicting edits), #455 (MCP write tools), #426 (prompt injection)

## Context

ADR 0007 keeps the assistant read-only, "because the app has no confirmation for its actions". The panel can be that
confirmation: the model never writes; it proposes, the API checks the proposal without writing, and the user applies it in the
panel (#488). This ADR follows ADR 0007 instead of amending it, because ADR 0007 is accepted. Once this ADR is accepted, the
sentence about the read-only assistant in ADR 0007 points here.

## Options

1. **Write tools that wait for the user.** The tool loop pauses until the user confirms in the panel. Needs state on the server
   that survives across requests and replicas, and a question that waits longer than the proxy timeout.
2. **Proposals that the frontend applies.** No state on the server; the changes go through the normal routes.
3. **Proposals that the API applies in one database transaction.** All or nothing, but every route uses its own connection, so
   this needs write code outside the routes, against option 5 of ADR 0007.

## Decision

Option 2.

- The assistant has one tool, `propose_changes`, with a summary and 1 to 10 steps. A step names an operation ID from the list of
  the MCP write tools (ADR 0007), its path parameters, its body and, for a change of an existing record, the `version` it is based
  on. A step can use the ID of a record that an earlier step creates as `$N`.
- `replace-attack-feasibility-rating` stays in the list. It creates or replaces the rating of an attack path, so the check reads
  the current rating: without one, the step is a create and is sent with `If-None-Match: *`; with one, the step needs its
  current `version` and is sent with `If-Match`, like an update.
- The API checks every step and writes nothing: the operation is in the list; the IDs are UUIDs or valid `$N` references; the
  body matches the route's request schema in write mode, so read-only fields are rejected; fields that the route derives and
  ignores, such as `feasibility_rating` of the attack feasibility rating, are rejected too, even where the schema does not mark
  them read-only; the parent belongs to the project, as for the read tools; the user's role allows changes and the project is
  not archived; a change of an existing record names the record and its current `version`. A failed check goes back to the model
  as a tool error that names the step and the field.
- The model only learns that the change is proposed. The checked proposal goes to the panel in the assistant's response, not
  through the model.
- The panel draws the proposal from the checked data, with the current and the new value of every field; the model's summary is
  only a heading, because content in the project can steer the model (#426). When a step changes inputs of derived values, such as
  the feasibility rating or risk values, the card says that they are recalculated on Apply. The user applies or discards the
  proposal.
- On Apply the frontend sends the steps in order to the normal routes with the user's token and `If-Match`
  ([ADR 0006](0006-conflicting-edits.md)), and fills in `$N` from earlier steps. It stops at the first error and shows which steps
  were applied. Afterwards a note in the conversation tells the model what the user did.
- The API keeps no proposal. A proposal that was changed in the browser can only do what the user may do anyway, so the routes
  stay the only security boundary; the checks are there so the model gets early feedback and the user sees a proposal that can be
  applied.
- The audit history records the user as the actor, as for every change ([audit](../architecture/audit.md), principle 1). Applied
  proposals write no `ai_suggestion.applied` event: the routes cannot tell an applied step from a manual edit and never see the
  model, and a marker header from the browser could be set by anyone. Recording the origin of a change stays open, as for MCP in
  ADR 0007.

## Consequences

- There are two ways to change data with a model: MCP write tools, confirmed in the client, and assistant proposals, confirmed in
  the panel. Both use the same list of operations, so a new write operation is added once; a new operation with derived fields
  also needs them in the check.
- A proposal can be applied only in part when a later step fails, for example because a record changed in the meantime. The panel
  shows which steps were applied; there is no rollback.
- Checking a proposal reads the records it changes, which costs requests and time within the assistant's limits of model and tool
  calls.
- The tool's schema names the allowed operations but not their 24 request bodies, so that every model call does not pay for all of
  them. The model learns the fields from the read tools' results and from tool errors that name the field. In the #426 baseline the
  model repeated a rejected call until it ran out of model calls in 6 of 7 unanswered questions, so the test set counts repeated
  rejected proposals; if the model loops, the bodies go into the tool schema.
- The audit history does not show which changes came from a proposal.
