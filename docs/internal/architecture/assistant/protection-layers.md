# Assistant: protection layers

Status: layers 1 and 2 are implemented; layer 1 is not measured yet. Layers 3 to 7 are planned; the order is tracked in
[#426](https://github.com/thi-taramisu/taramisu/issues/426).

The layers keep the assistant from presenting invented data as project data. They are adapted from the concept note of
2026-11-26 (see #426) and do not use LangChain. Work runs in alternating rounds: one round adds tools along the TARA tree, the
next adds one layer, and each step is [measured](measurements.md) before the next one starts.

## Layers

| # | Layer | Catches | When | Status |
| --- | --- | --- | --- | --- |
| 1 | Prompt rules | Everything, but not reliably | [#432](https://github.com/thi-taramisu/taramisu/issues/432) | Implemented, not measured yet |
| 2 | Shape check | An argument that is not a UUID, such as `DS-01`; the error names the tool to call | With each new tool | Implemented |
| 3 | Provenance check | A valid-looking UUID that no tool result returned in this conversation | After the read tools | Planned |
| 4 | Final answer check | Unknown IDs or broken links in the answer; warning only | After the read tools | Planned |
| 5 | Forcing gate | An action claimed without a tool call, a tool call written as text, an invalid tool call | After testing forced tool choice on SAIA | Planned |
| 6 | Domain rules | Values against ISO/SAE 21434; fixed rules are computed in code | With write tools | Planned |
| 7 | User confirmation | Every write | With write tools | Planned |

Write tools come after the read tools, and delete tools come last.

## What the layers do

- **Layer 1** tells the model what to do: answer only from tool results, write no ID that no tool returned, and say "not found"
  instead of guessing. The model can follow the rules but does not have to. The six rules are in the system prompt
  (`assistantSystemPrompt`).
- **Layers 2 to 5** are checks in code, which the model cannot skip. Layer 2 is described in
  [Checks before a route is called](tools.md#checks-before-a-route-is-called).
- **Layer 3** matters most for write tools. For a read tool, the route already answers 404 for an ID that does not exist.
- **Layer 4** reads the finished answer. It does not find invented names.
- **Layers 6 and 7** come with write tools: the assistant proposes a change, and the user confirms it.

## Not a layer

- **Access.** The tools read with the caller's token, so the assistant never shows data the user cannot read. See
  [How a tool reads](tools.md#how-a-tool-reads).
- **Parent check.** An item definition must be in the project the call names; see
  [Checks before a route is called](tools.md#checks-before-a-route-is-called).
- **Mix-ups between the user's own projects.** No layer catches the model choosing the wrong one of two readable projects. The
  test set measures it in the category `cross_project`.
