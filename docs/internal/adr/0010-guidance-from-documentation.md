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

## Open work before rollout

- **German guidance.** The demo has English excerpts and labels them when the UI
  is German. Enable German in Docusaurus, author a translated guide with matching
  keys, and index both locales. Try field then element in the UI language before
  falling back to labeled English. Test both a translated field and a missing one.
- **Links and images.** Resolve relative links and out-of-excerpt anchors to the
  published page using its locale, slug and docs base URL. Bundle referenced
  public images with their alt text. Verify one link, anchor and image under
  `/docs/` and fail the build on unresolved local references.
- **Coverage and ownership.** The demo reads one guide. Extend discovery to the
  approved public guides and validate duplicate keys per locale and malformed
  markers in CI. Track implementation under the [guidance epic](https://github.com/thi-taramisu/taramisu/issues/502)
  and field content in the [damage-scenario guide task](https://github.com/thi-taramisu/taramisu/issues/506).

The prototype satisfies the ticket’s working-demo criterion locally. Review of
this recommendation and creation of any missing follow-up tasks remain open.
