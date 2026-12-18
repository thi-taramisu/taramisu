# Authoring user documentation

These rules apply to `docs/external/`, which Docusaurus publishes. They add to the general
[documentation rules](../../../.github/instructions/documentation.instructions.md) and [docs/AGENTS.md](../../AGENTS.md).

## Readers

Write for people who perform or review a TARA with Taramisu. Assume they know the vehicle system they assess, but
not Taramisu and not every detail of ISO/SAE 21434. Readers who integrate with the API are a separate audience and
are served only by the API reference.

## Structure

Readers move from orientation to their task and only then to details. Each level stays short and links to the next.

| Level | Location | Content |
| --- | --- | --- |
| Landing page | `overview.md` | Who Taramisu is for, what they can do with it, what it offers, what they should bring, where to learn missing basics, where to start |
| Getting started | `getting-started/` | Sign in and open or create a first project, in a few minutes |
| User guide | `user-guide/` | One page per common use case: prerequisites, numbered steps, result, links to the details |
| Examples | `examples/` | Worked cases that apply the user guide end to end to one example system |
| Details | `reference/` | Element and field explanations, roles and permissions, file formats, glossary |
| Background | `concepts/` | TARA in brief and how Taramisu maps its workflow |
| Release notes | `release-notes.md` | User-visible changes per release |

The landing page and the user-guide pages fit on about one screen. Only detail pages may be long.

## Entry pages and detail pages

- Entry pages summarise in one sentence at most and link to the detail page for exceptions, field meanings and rules.
- Detail pages own the facts: field meanings, limits, permissions and validation rules live only there.
- A section with a `<!-- guidance: … -->` marker can be shown alone in the application. It must make sense
  without the surrounding page, but it still links to related facts instead of repeating them.

## Writing

- Start each page with one sentence that says what the reader can do or learn there.
- Address the reader as "you".
- Give each task its own heading with numbered steps. Keep exceptions and field explanations out of the steps.
- Write interface labels in bold, exactly as the application shows them.
- Use the domain terms from the glossary. Avoid implementation terms such as backend, mock data or frontend state.
- Use the same example system across pages, so that examples build on each other.

## Content status

- Describe only behaviour that is available on `main` and checked in the application.
- If a limitation affects users, state it once on the page of the affected task and remove it when it is fixed.
- Record user-visible changes in the release notes.

## Standards and learning resources

- Explain concepts in your own words and cite ISO/SAE 21434:2021 by clause. Do not reproduce normative text.
- Link to learning resources that are publicly reachable and maintained. Say when a source requires purchase.

## Images

Add screenshots only where text cannot show the location of a control. Crop them to the relevant area, provide alt
text and update them with the interface.

## Changing these rules

Adjust these rules when they do not serve readers well. In the same change, check every page in `docs/external/`
against the new rules, so that the documentation stays consistent and readers find their way around it intuitively.
