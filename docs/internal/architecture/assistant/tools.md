# Assistant: question flow and tools

The assistant answers questions about the TARA projects a user can read. It only reads. This page describes how a question is
answered and which tools the model can call. The code is in
[`assistant.go`](../../../../backend/internal/httpapi/handlers/assistant.go); the decision behind the tools is
[ADR 0007](../../adr/0007-assistant-and-mcp-tools.md).

Related pages: [protection layers](protection-layers.md), [test set](test-set.md), [measurements](measurements.md).

## Question flow

1. The frontend sends the conversation to `POST /api/v1/assistant`. Nothing is stored.
2. The API adds the system prompt and the tool definitions and asks the model through the LLM service.
3. The model answers with tool calls or with the final answer.
4. The API runs the tool calls and sends the results back to the model.
5. Steps 3 and 4 repeat for at most 10 model calls (`maxToolRounds`). When the model still asks for tools in the last call, the
   question fails with HTTP 502. A question runs at most 20 tool calls (`maxToolCalls`), counted over all model calls; a call
   over the limit does not run and gets a tool error, so the model can still answer.

The response carries the answer, the names of the tools that returned data, and the token usage. The assistant is behind a
[feature flag](../../../../deploy/README.md#ai-assistant-feature-flag).

## Tools

| Tool | Arguments | Returns |
| --- | --- | --- |
| `list_projects` | none | The user's projects: ID, name, description, role, `archived_at` |
| `get_project` | `project_id` | One project: name, description, the user's role |
| `list_item_definitions` | `project_id` | Item definitions: boundary, functions, operational environment, lifecycle phase |
| `list_assets` | `project_id`, `item_definition_id` | Assets of one item definition: ID, display ID, name, description |
| `list_cybersecurity_properties` | `project_id`, `item_definition_id`, `asset_id` | Properties of one asset: type and description |
| `list_damage_scenarios` | `project_id`, `item_definition_id` | Damage scenarios of one item definition: ID, display ID, title, effect, harm |
| `list_impact_ratings` | `project_id`, `item_definition_id`, `damage_scenario_id` | Ratings of one damage scenario: category, value, rationale |
| `list_damage_scenario_property_links` | `project_id`, `item_definition_id` | Which damage scenario compromises which cybersecurity property |

Every ID comes from the tool one level above:

```text
list_projects
└─ list_item_definitions
   ├─ list_assets
   │  └─ list_cybersecurity_properties
   ├─ list_damage_scenarios
   │  └─ list_impact_ratings
   └─ list_damage_scenario_property_links
```

The deepest path, from the project list to the cybersecurity property that a damage scenario compromises, takes nine model calls
when the model reads one list per call. The tenth call is left for a tool call that fails.

There is no tool yet for threat scenarios, attack paths, or risk values, and no tool that writes.

## How a tool reads

A tool sends a `GET` request to the API's own router with the caller's `Authorization` header. The route authenticates and
authorizes it like a request from the browser, so the assistant never reads data the user cannot read, and no tool has database
code. A list tool returns at most 100 records (`maxToolItems`).

## Checks before a route is called

- **Shape check.** Every ID argument must be a UUID. A name or a display ID such as `IT-1` is a tool error that names the tool
  returning the ID, for example `project_id must be the ID of a project from list_projects`. The ID goes into the path in its
  canonical form, so the model cannot add path segments or query parameters.
- **Parent check.** A tool below an item definition first reads the item definition in the project the call names. The tools
  for cybersecurity properties and impact ratings then read the asset or damage scenario in that item definition. The routes
  below an item definition never see `project_id`, and the list below a missing asset or damage scenario is empty. With the
  check, the model cannot report the records of one project under the name of another, or a parent that does not exist as one
  without records.

## Errors

| Case | Result |
| --- | --- |
| Unknown tool, missing or malformed ID | Tool error to the model, which can try again |
| Route answers 403 or 404 | Tool error to the model, which can tell the user or try another ID |
| Route answers 401 or any other status | The question fails |
| No answer after 10 model calls | HTTP 502 |
| Model API limits calls | HTTP 429 |
| Model API unavailable | HTTP 503 |

A tool call that fails is not listed in the response's tools.
