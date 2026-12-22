# ADR 0010 — Build contextual guidance from documentation Markdown

**Proposed for [#503](https://github.com/thi-taramisu/taramisu/issues/503).**

Extract annotated sections from public Markdown when building the frontend.
Docusaurus publishes the full guide. The Guidance tab displays the excerpt for the
selected field, falling back to the open element and then the sidebar’s empty state.
Both builds use the same source revision, and reading help requires no docs-site request.

| Option | Trade-off |
| --- | --- |
| Build-time extraction (recommended) | Fields and help ship together. A wording correction requires a frontend rebuild. |
| Runtime fetch | Docs can ship independently, but the app needs a versioned endpoint and must handle outages and older clients. |
| Shared content package | Each consumer can pin a version, at the cost of a package release and dependency updates in the same repository. |

## Authoring and demo result

Put a stable key immediately before a heading. An HTML comment keeps the mapping
beside the text and lets authors translate or rename the heading independently.

```markdown
<!-- guidance: damage-scenario.road-user-harm -->
## Describe harm to a road user

Who could be harmed if the function fails, and under what driving conditions?
```

The extractor includes the heading and its subsections until the next marked
section, a heading of equal or higher level, or the end of the document.

The local experiment on `experiment/503-markdown-guidance` demonstrated both
element and field guidance in the Headlamp example. Focusing **Harm To Road User**
changed the sidebar excerpt. Moving focus into the sidebar preserved it, and
navigating to an unsupported element restored the empty state. The same example
text appeared in the built docs and frontend bundle. The frontend Docker build
also passed with the public docs supplied as a named build context.

## Implementation

The [follow-up implementation](https://github.com/thi-taramisu/taramisu/issues/619)
uses the same markers for items, assets, damage scenarios, threat scenarios and
attack paths. The frontend build rejects malformed markers, empty sections,
duplicate keys within a locale and missing local files.

- **Languages.** The sidebar tries the field and then the topic in the UI language.
  If neither exists in German, it repeats the lookup in English and labels the
  fallback. The [damage scenario guide](../../external/reference/damage-scenarios.md)
  has a [German translation](../../docusaurus/i18n/de/docusaurus-plugin-content-docs/current/reference/damage-scenarios.md).
- **Links and images.** Links and anchors open the published page under `/docs/`
  or `/docs/de/`. Vite bundles local images and the sidebar preserves their alt text.
- **Authoring.** Keep translations and field keys aligned using the
  [guidance conventions](../../../frontend/README.md#contextual-guidance).
  Additional content is tracked under the [guidance epic](https://github.com/thi-taramisu/taramisu/issues/502).
