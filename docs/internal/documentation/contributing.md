# Authoring user documentation

These rules apply to the user documentation that Docusaurus publishes: the English pages in `docs/external/` and their
[German translations](#languages). They add to the general [documentation rules](../../../.github/instructions/documentation.instructions.md)
and [docs/AGENTS.md](../../AGENTS.md). Where this guide differs from the general rules, this guide takes precedence; the
[differences](#differences-from-the-general-rules) are listed at the end.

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

The landing page and the user-guide pages fit on about one screen. Only examples and detail pages may be long.

## Entry pages and detail pages

- Detail pages own the facts: field meanings, exceptions, limits such as maximum sizes, permissions and validation
  rules live only there.
- Entry pages link to the detail page for these facts.

## In-app guidance

The Guidance tab in the application shows sections of the detail pages for the open element or the focused field.
The Documentation team is responsible for the whole path from the text to the element:

- Mark the section in both languages with the same `<!-- guidance: … -->` key.
- Connect the key to the corresponding element or field in the frontend, as described in the
  [frontend README](../../../frontend/README.md), and check in the application that the right section appears.
- Write a marked section so that it makes sense without the surrounding page. It still links to related facts instead
  of repeating them.

## Writing

- Start each page with one sentence that says what the reader can do or learn there, for example "Export a project
  to move it to another server.", not "This page describes how to export a project."
- Address the reader as "you".
- Give each task its own heading with numbered steps. Keep exceptions and field explanations out of the steps.
- Write interface labels in bold, exactly as the application shows them.
- Use the domain terms from the glossary. Avoid implementation terms such as backend, mock data or frontend state.
- Where the reader has to judge, name what to consider and give an example instead of hedging.
- Use the same example system across pages, so that examples build on each other.

## Languages

Every page is required in English and German.

- Write the English page in `docs/external/` and the German page under the same relative path in
  `docs/docusaurus/i18n/de/docusaurus-plugin-content-docs/current/`.
- Add, change, rename and delete both versions in the same pull request.
- Keep the facts, the order of the sections and the examples the same. Translate the meaning, not word for word.
- Use the German labels exactly as the application shows them and the German terms from the
  [terminology](../frontend-terminology.md). Address the reader as "du".

## Content status

- Describe only behaviour that is available on `main` and checked in the application.
- If a known gap or defect affects users, state it once on the page of the affected task and remove it when it is
  fixed.
- Record user-visible changes in the release notes.

## Standards and learning resources

- Explain concepts in your own words and cite ISO/SAE 21434:2021 by clause. Do not reproduce normative text.
- Link to learning resources that are publicly reachable and maintained. Say when a source requires purchase.

## Images

Add screenshots only where text cannot show the location of a control. Crop them to the relevant area, provide alt
text and update them with the interface.

## Differences from the general rules

Each item names the general rule it changes. **Instead** replaces that rule for user documentation; **Also** adds to it.

- **Purpose** ([general][general-purpose]). Instead of "an answer in under a minute": measure every page by what the
  reader came to it for. The landing page, getting started, examples and background pages also orient and teach.
- **Lead with the answer** ([general][general-write]). Also: the opening sentence from [Writing](#writing) is not a
  preamble. After it, lead with the steps, the table or the decision.
- **Prose** ([general][general-write]). Instead of "prose only for reasoning": use prose for a concept or a judgement
  that has no other form.
- **Where a fact belongs** ([general][general-place]). Instead: users see neither check output nor code comments. If a
  label, hint or error message would answer the question better, open an issue. Until the application shows it,
  document the fact on the page that owns it, and remove it afterwards.
- **One fact in one place** ([general][general-place]). Also: if new users are likely to confuse two terms, such as
  damage scenario and impact rating, distinguish them in one sentence at their first use on a page and link to the
  glossary. Apart from the German translation, this is the only allowed restatement of a fact.
- **Negative scoping** ([general][general-write]). Instead of "unless readers demonstrably confuse the two", only two
  exceptions: the term distinction above, and what Taramisu does not do where readers would otherwise rely on it.
- **Link and stop** ([general][general-write]). Instead: give at most one sentence per link on why to follow it, for
  example "To decide which risks need treatment, see Risk and treatment." Do not summarise the linked page.
- **Changelogs** ([general][general-write]). Instead: only the release notes contain change history. Add entries, but
  do not shorten, rewrite or delete past ones, even when they are outdated.
- **Future work** ([general][general-write]). Instead: do not mention planned features, even confirmed ones; create an
  issue for them.
- **Shortening** ([general][general-edit]). Also: a page may grow by a required example, a term distinction or a link
  sentence.
- **Verification** ([general][general-edit]). Also: check steps, interface labels and known gaps against the
  application, and file formats, field names and API details against the code.
- **Renaming** ([general][general-edit]). Also: search for slugs and sidebar entries.

[general-purpose]: ../../../.github/instructions/documentation.instructions.md#documentation-rules
[general-write]: ../../../.github/instructions/documentation.instructions.md#write
[general-place]: ../../../.github/instructions/documentation.instructions.md#decide-whether-a-doc-is-the-right-place
[general-edit]: ../../../.github/instructions/documentation.instructions.md#edit-existing-docs

## Changing these rules

Adjust these rules when they do not serve readers well. In the same change, check every user documentation page in
both languages against the new rules, so that the documentation stays consistent and readers find their way around it
intuitively.
