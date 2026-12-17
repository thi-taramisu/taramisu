# On-site User Testing · 2026-12-15

## Condensed transcript

The session followed a first-time user through registration, project setup, a threat analysis and risk assessment (TARA), and the risk views.

### Registration and project setup

- A password was rejected for being too short. The length requirement became clear after submitting the form.
  [Password requirements #568](https://github.com/thi-taramisu/taramisu/issues/568)
- Creating a project returned to the project list. Opening the new workspace or starting its first item took another action.
  [Open the new project #569](https://github.com/thi-taramisu/taramisu/issues/569)

### Item definition and assets

- The first item raised a question about when to choose Item or Component. The **Boundary** field prompted a second question about
  the expected detail and whether to describe individual components or provide a sketch. A short example would help show what is in
  scope, what is outside it, and which interfaces cross the boundary.
  [Scope and lifecycle phase #570](https://github.com/thi-taramisu/taramisu/issues/570) ·
  [Boundary example #564](https://github.com/thi-taramisu/taramisu/issues/564)
- The **New** menu did not explain how an item differs from an asset. Required fields also looked different in registration and in
  the workspace. An item definition needs some fields for completeness even when it can already be saved.
  [Element types #571](https://github.com/thi-taramisu/taramisu/issues/571) ·
  [Required fields #572](https://github.com/thi-taramisu/taramisu/issues/572)
- At asset creation, the meaning of the cybersecurity properties and how they relate to damage needed explanation. After saving the
  asset, it was unclear where to continue to create or link a damage scenario.
  [Asset properties #573](https://github.com/thi-taramisu/taramisu/issues/573) ·
  [Next step #565](https://github.com/thi-taramisu/taramisu/issues/565)

### Saving and assessing scenarios

- A complete-looking form had a disabled **Save** button. It was unclear whether the values were already saved or more input was
  needed. Leaving a form to edit a related element raised concern about losing the draft.
  [Save status #562](https://github.com/thi-taramisu/taramisu/issues/562) ·
  [Protect unsaved edits #563](https://github.com/thi-taramisu/taramisu/issues/563) ·
  [Save shortcut #578](https://github.com/thi-taramisu/taramisu/issues/578)
- In **Impact**, several German level names were truncated. The difference between an unrated category and a deliberately omitted
  one, and when a rationale is required, needed explanation.
  [Impact ratings #574](https://github.com/thi-taramisu/taramisu/issues/574) ·
  [Omission and rationale #575](https://github.com/thi-taramisu/taramisu/issues/575)

### Threat targets and attack path assignment

- An expected property was missing from the threat target list. The relationship had to be explained. A property is eligible when
  it is associated with a damage scenario linked to the threat. Declaring it on the asset is one step in that chain.
  [Missing threat targets #567](https://github.com/thi-taramisu/taramisu/issues/567) ·
  [Validate target relationships #540](https://github.com/thi-taramisu/taramisu/issues/540)
- An attack path appeared under **Unassigned**, although it was expected under the threat scenario. The **Link to** control in the
  create dialog was overlooked. Opening the dialog from the relevant threat scenario can preselect it. A clearer assignment summary
  and an easier way to link an unassigned entry would help in both flows.
  [Attack path assignment #566](https://github.com/thi-taramisu/taramisu/issues/566) ·
  [Link unassigned entries #576](https://github.com/thi-taramisu/taramisu/issues/576) ·
  [Create children from the tree #579](https://github.com/thi-taramisu/taramisu/issues/579)

### Risk views

- The asset's **Risks** tab showed **Risk 5** while the graph displayed **Not rated** for the same related elements. The graph also
  showed a sample-data label in a regular project. The tree and graph show different scopes, and similar names make it harder to
  identify which element is selected.
  [Graph risk bug #561](https://github.com/thi-taramisu/taramisu/issues/561) ·
  [Graph focus and identity #577](https://github.com/thi-taramisu/taramisu/issues/577)

## Additional follow-ups

- [Workspace colours and contrast #580](https://github.com/thi-taramisu/taramisu/issues/580)
- [Searchable relation dropdowns #581](https://github.com/thi-taramisu/taramisu/issues/581)
- [Remove frontend mocks #558](https://github.com/thi-taramisu/taramisu/issues/558) and
  [keep demo data out of production #582](https://github.com/thi-taramisu/taramisu/issues/582)
