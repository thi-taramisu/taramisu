# Documentation instructions

The Documentation team maintains this file; other teams document and review their own areas.
Shared instructions are in [../AGENTS.md](../AGENTS.md).

## References

- [README.md](README.md): audiences, publication boundaries, and local preview.
- [Docusaurus README](docusaurus/README.md): tooling, build commands, and deployment settings.
- [Documentation rules](../.github/instructions/documentation.instructions.md): where a fact belongs and how to write it.
- [Authoring guide](internal/documentation/contributing.md): readers, structure, languages, in-app guidance, writing and content
  rules, and differences from the documentation rules for user documentation.
- [Linting guide](internal/dev-workflow/linting.md): shared Markdown rules and commands.

## Editing rules

- Follow the README's content split. Only `external/` and its German translations are published;
  internal content must not become a Docusaurus source.
- Write concise Markdown: internal documents in English, user documentation in English and German.
  Check relative links and referenced assets; Markdown lint does not validate their existence.
- Follow the documentation rules everywhere. In `docs/external/` and its German translations, also follow the
  authoring guide; where it differs, it takes precedence.
- The Documentation team also connects guidance sections to their elements in the frontend; see
  [In-app guidance](internal/documentation/contributing.md#in-app-guidance).
- In internal documents, keep meeting records distinct from current implementation status.
  Mark proposals, prototypes, and unverified interpretations as such.
- For documents relevant to the whole team, follow the
  [agreed review window](internal/meetings/onsite-2026-10-06.md#4-documentation-strategy): at least 24 hours or everyone's approval.

## Verification

Run Markdown lint for Markdown changes. Use the Docusaurus README's typecheck and build commands when published content or
site tooling changes; internal Markdown-only changes do not need a site build. Check steps and interface labels in user
documentation against the application on `main` before publishing them.
