# Frontend terminology

Issue #259 defines the frontend vocabulary and label casing. These are project UI conventions for ISO/SAE 21434 concepts,
not normative definitions or a replacement for the standard. The PR is the review point for the proposed terminology.

## Concepts

| Concept / code name | English label | German label | Use |
| --- | --- | --- | --- |
| `Project` | Project | Projekt | Container for an assessment and its members. |
| `ItemDefinition` | Item | Item | Assessed item; "item definition" names its definition, not a second element type. |
| `Asset` | Asset | Asset | Object whose cybersecurity properties are analysed. |
| `DamageScenario` | Damage scenario | Schadensszenario | Potential adverse consequence of compromised cybersecurity properties. |
| `ThreatScenario` | Threat scenario | Bedrohungsszenario | Scenario leading to compromise and related damage. |
| `AttackPath` | Attack path | Angriffspfad | Attack steps used to realise a threat scenario. |
| `ImpactRating` | Impact rating | Auswirkungsbewertung | Rating of a damage scenario in one impact category. |
| `AttackFeasibilityRating` | Attack feasibility | Angriffsdurchführbarkeit | Feasibility of an attack path. |
| `RiskValue` | Risk value | Risikowert | Risk derived from impact and attack feasibility. |
| `CiaProperty` | Cybersecurity property | Cybersecurity-Eigenschaft | Confidentiality, integrity or availability. |

German retains the established technical words "Item", "Asset" and "Cybersecurity". Their plurals are "Items", "Assets" and
"Cybersecurity-Eigenschaften". Use the full element names for counts too: "Damage scenarios", not "Damage"; "Threat scenarios",
not "Threats". "Highest risk" and "Höchstes Risiko" label the highest risk value.

## Casing and composition

- English uses sentence case: "New damage scenario", "Add asset", "Harm to road user", "Delete project" and "Zoom in".
- German follows normal German spelling, including capitalised nouns: "Neues Schadensszenario", "Asset hinzufügen" and "Projekt löschen".
- Preserve proper names, standard work-product identifiers and acronyms: TARA, ISO/SAE 21434, C/I/A, CAN, EVITA, STRIDE and WP-09-01.
- Standalone element labels live in `common.entities`; sentence-internal forms live in `common.entitiesInline`.
  For example, English composes "Add" with "damage scenario", while German uses "Schadensszenario hinzufügen".
  Do not lowercase a translated label or a user-provided name in code to compose a sentence.
- Search type labels use the same standalone terms as headings, menus and graph labels.
- "Relations" / "Verknüpfungen" names the UI tab; a relation between two elements is a "link" / "Verknüpfung".
- "Unarchive project" / "Archivierung aufheben" reverses archiving; it does not mean recovering a deleted project.

## Code and translations

Use the existing domain symbols (`DamageScenario`, `ThreatScenario`, `AttackPath`) and English identifiers in code. API enums,
route segments, translation keys, display ID prefixes and database field names are technical contracts, not UI text; changing
label casing does not rename those contracts. Names and descriptions entered by users are data and must not be translated.

Both currently supported languages, English (`en`) and German (`de`), follow this vocabulary. Add corresponding entries and
sentence-internal forms when introducing another language. Update affected UI and browser tests alongside wording changes,
and run the localization check for key parity and interpolation compatibility. Check composed labels in both languages as well.
