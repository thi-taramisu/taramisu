---
description: "Use when writing or editing documentation: READMEs, ADRs, how-tos, reference pages, docs/internal, docs/external."
applyTo: "docs/**/*.md,docs/**/*.mdx,**/README.md"
---

# Documentation rules

A reader opens a doc to get an answer in under a minute. Every sentence that does not serve that answer is a defect.
These rules are mandatory. Do not trade them for completeness.

ADRs and meeting records are records, and status and future work are part of them by design. The rules on status
banners, future work, shortening and deleting stale content do not apply to them, whether you write or edit one.
Keep ADR status lines and proposed decisions, and meeting status updates, plans and tasks as recorded.
A proposal or draft in `docs/internal` keeps its status line, such as "Status: proposal for #218, under team review",
until the team decides on it. Then update or remove the line.

User documentation in `docs/external/` and its German translations also follow the
[authoring guide](../../docs/internal/documentation/contributing.md). Where the guide differs from these rules, the
guide takes precedence; it lists the
[differences](../../docs/internal/documentation/contributing.md#differences-from-the-general-rules).

## Decide whether a doc is the right place

Put knowledge where people run into a problem. Write a doc only if none of these fit:

- Failure output of a check or CI job prints the fix.
- A label, hint or error message in the application.
- A one-line comment next to the code.

One fact lives in one place. Link to the primary source; never restate it.

- Setup, build, test, CI: the area README linked from the root `AGENTS.md`
- Architecture, design, internal how-tos and decisions: `docs/internal`
- User-facing features: `docs/external`, with a German translation

## Write

- Lead with the answer: the command, the table, the decision. Background comes after, and only if needed.
- Commands, tables and lists beat prose. Use prose only for reasoning that has no other form.
- Short sentences. Active voice. Present tense.

Never write:

- Preambles: status or version banners, "This comment describes ...", an overview that repeats the title.
- Negative scoping ("This is not X; it does not cover Y") unless readers demonstrably confuse the two.
- Hedging: "might", "should probably", "it is worth noting", "in general", "typically".
- Summaries of linked docs. Link and stop.
- History or changelogs inside living docs. Git keeps history.
- Speculative future work. Create an issue instead.
- Closing summaries that repeat the body.

## Edit existing docs

- Leave every doc you touch shorter than you found it, unless you add a genuinely new fact.
- Delete stale content without hesitation. If nobody would notice it missing, remove it.
- Verify commands, option names and output keys against the code before keeping them. Fix wrong facts on sight.
- Before deleting or renaming a file, grep the repository for links to it and fix them.

## Before you finish

- Reread and cut every sentence a hurried reader would skip.
- Run `npx markdownlint-cli2 <file>` as described in the
  [linting guide](../../docs/internal/dev-workflow/linting.md). Fix all issues.
