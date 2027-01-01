# Frontend routes

Status: implemented with placeholder pages (#30). The routes follow the wireframes in the [Whimsical concept
board](https://whimsical.com/taramisu-concept-MeRaRm6cqUmmG6KBFgjiim), sections "Concept 2: Hierarchical Workspace with Relations" and
"Graph Concept". Backend endpoints are out of scope here.

Pages and Filetree navigation render in the browser through React Router.

In the filetree, right-click or use Shift+F10 on a row to expand or collapse its whole branch.
The project row and the empty space around tree rows offer actions for the whole tree.
Editors can also create eligible child elements from a parent row.
The create dialog starts with that parent and shows the destination before saving.
The workspace header shows the current project role with an explanation of its access.
Asset Definition lists linked damage scenarios, direct threat targets, and threats reached through damage.
The Relations tab is where the links are managed.
Deployment serves the static Vite build with an SPA fallback; see the [frontend README](../../frontend/README.md#client-rendering-and-deployment).

The interface supports English and German through the account menu's language selector (#256; [ADR 0004](adr/0004-frontend-internationalization.md)).
Working navigation, dialogs, forms, validation, and accessibility labels use translations.
Stored data, demo diagrams, and unfinished-feature placeholders remain unchanged.
Switching language keeps the same URLs and entered values. Authentik manages its own language separately.

## Basis

The elements follow the ISO/SAE 21434 steps in the project scope (see course slides):

```text
Project
  └── Item                       (item definition, system diagram, item boundary)
        └── Asset                (+ cybersecurity properties C / I / A)
              └── Damage scenario      (impact per category S / F / O / P)
                    └── Threat scenario
                          └── Attack path   (+ attack feasibility rating)
```

In Concept 2 this hierarchy is the tree in the sidebar of the project workspace. Selecting an element opens its page on the right, with
tabs. Relations between scenarios are many-to-many (see #43 and PR #29), so an entity can appear under several relation branches. These
navigation branches do not define ownership.

Assets, damage scenarios, threat scenarios and attack paths each belong to exactly one item through `item_definition_id`, as defined in
the [data model](architecture/data-model.md) and `backend/db/schema.sql`. In the URL, `projectId` identifies the workspace and access-control
scope; it does not replace that item ownership. The owning item and breadcrumb context come from entity data. Future API lookups must
verify that the entity's owning item belongs to the requested project.

## Route table

| Route | Page | Wireframe | Auth |
| --- | --- | --- | --- |
| `/` | Redirect to `/projects` | | user |
| `/signed-out` | Sign-out confirmation with a link to sign in again | | public |
| `/auth/callback` | OIDC callback and sign-in errors | | public |
| `/projects` | Project list | Project / Start | user |
| `/projects/:projectId/settings` | Project settings, General | Project Settings (1) | user (planned: manage) |
| `/projects/:projectId/settings/members` | Backend project settings, Members | Project Settings (2) | user (owners manage assignments, leaving returns to the project list if access ends) |
| `/projects/:projectId` | Project workspace (header, element tree) with the project page: Coverage | Add Items / Layout | user (planned: read) |
| `/projects/:projectId/risk-overview` | Project page: Risk Overview | Summary / Item Summary | user (planned: read) |
| `/projects/:projectId/items/:itemId` | Item: Definition (form, supporting files, React Flow diagram) | Items / Item Definition | user (planned: read, edit needs write) |
| `…/items/:itemId/assets` | Item: Assets relations list | Items / Item Assets | user (planned: read) |
| `…/items/:itemId/review` | Item: Review | | user (planned: read) |
| `/projects/:projectId/assets/:assetId` | Asset: Definition (incl. C / I / A) | Assets / Asset Definition | user (planned: read) |
| `…/assets/:assetId/risks`, `…/relations` | Asset: Risks, Relations | Asset Relation, Asset Summary | user (planned: read) |
| `/projects/:projectId/damage-scenarios/:id` | Damage scenario: Definition | DS Definition | user (planned: read) |
| `…/damage-scenarios/:id/impact`, `…/relations` | Damage scenario: Impact (S / F / O / P), Relations | DS Impact, DS Relation | user (planned: read) |
| `/projects/:projectId/threat-scenarios/:id` | Threat scenario: Definition | TS Definition | user (planned: read) |
| `…/threat-scenarios/:id/risks`, `…/treatment`, `…/relations` | Threat scenario: Risks, Treatment, Relations | TS Risks, TS Treatment, TS Relations | user (planned: read) |
| `/projects/:projectId/attack-paths/:id` | Attack path: Definition (steps) | AP Definition | user (planned: read) |
| `…/attack-paths/:id/rating`, `…/relations` | Attack path: Rating, Relations | AP Definition (rating), AP Relations | user (planned: read) |
| any element route + `?view=graph` | Graph view of the element and its relations | Graph Concept | user (planned: read) |
| `*` | Not found | | public |

Auth values: public means no login, user means logged in, and read, write and manage are the project permissions from
[project roles](architecture/iam/project-roles.md#permissions): read for Viewer, Editor and Owner, write (`edit`) for Editor and
Owner, manage for Owner only. The shared session guard requires sign-in on all application routes (#315);
project role guards follow with the frontend role ticket. Signed-out users see a redirect state without application content.
Sign-in preserves the requested path and query, including after failed refresh or an API 401.
Callback failures remain on the public callback page until the user retries. Repeated API rejections within one minute require
a manual retry to prevent a redirect loop. Restoring a different login discards the previous login's cache and open pages.

Project files (#415): import a JSON export from the project list to open the newly created project.
General settings offers a JSON download for server-backed projects.

Projects (#248): the list, creating, renaming (Settings, General), archiving, restoring (#361) and deleting use `/api/v1/projects`.
Favorites are persisted by the backend (#375). Project covers are generated from the project ID. Each project opens its own workspace.

Project page (#494): the project is the top element of the tree, above the items, and the first step of all breadcrumbs. Its page is shown
when a project is opened and has the subpages Coverage (the project URL itself) and Risk Overview. There is no graph of the whole project,
so `?view=graph` only takes effect once an element is selected.

Coverage leads through the TARA in five numbered steps along an upright bar, with the names and colours of the project list
(`features/projects/stages.ts`): items, assets, damage scenarios, threat scenarios and attack paths. The impact ratings belong to the
damage scenarios and the feasibility ratings to the attack paths. The treatment stands apart below them in a neutral colour, as the
project list does not count it. The project list counts neither the fields of an item nor the ratings, so a step can be open here although
its part of the bar is full there.

The usual order, each step for all items before the next one, is only a suggestion: the first step with open work is selected and marked
as the suggested next one, but every step can be opened at any time. Going back from an element returns to its step. Later steps without
any progress are "Not started". In a project without items the first step offers to define one; Risk Overview offers the same.

The card below lists the work of the selected step by task, e.g. "Derive damage scenarios" and "Rate the impact of damage scenarios", each
entry with a link to the tab where it is done. The number of open entries is the one next to the step. Items are done once the fields
needed for a complete item definition are filled in. An asset without a cybersecurity property is open work of the assets, as no damage
scenario can be linked to it. The treatment entries lead to the Treatment tab of the threat scenario; without any risk value the treatment
is "Not needed". "Review links" lists what is not counted as open: unassigned elements, cybersecurity properties that lead to no damage
scenario, and threat scenarios whose targets do not lead to a linked damage scenario. There is no overall percentage, as it is not agreed
when a TARA is complete (#458).

Risk Overview replaces the Risks tab of the items. It places every threat scenario in the risk matrix by its highest risk value, next to
the number of threat scenarios per risk value; selecting a field or a value filters the list below. "Treatment open" narrows both to the
threat scenarios without a treatment decision. The list has one row per threat scenario, grouped by item and sorted by risk, which opens
the assets, the damage scenario and the decisive attack path behind the value. A warning sign marks a value that open work can still
change (partial or unrated attack path, unrated impact category, a damage scenario that no target leads to); its tooltip and the opened
row say why. Threat scenarios without a risk value are folded at the end of their item as "not rated". The values are those of the threat
scenario's Risks tab and the backend: every linked damage scenario counts (see [risk calculation](architecture/risk-calculation.md)). A
treatment is open until every risk value has a decision. A decision without a risk value leaves it partly open, as it may have lost its
risk value and cannot be told from one for the whole threat scenario.

Coverage is filled in item by item, so the page can be used while a large project is still loading. Until all items are loaded, a step shows
the open work found so far or "Loading…", but never "Done" or "Not started", and the next step is only suggested once no earlier step can
change it. The highest risk follows at the end. The steps appear with the list of the items, and the items are analysed once the tree is
loaded. If an item cannot be loaded, the others stay and the steps it could change are "Unknown" until a retry succeeds. Risk Overview still
waits for all items, so its counts do not change meanwhile.

Both subpages load the same analysis of each item (`content.analysis`, `frontend/src/api/itemAnalysis.ts`), two items at a time
(`frontend/src/api/queries/analysisQueue.ts`). Items that have not started yet are not loaded once the page is left. In projects from the
backend it reads the lists and links once per item, and the impact ratings, feasibility ratings, risks and treatment decisions with one
request per element, so large projects take many requests until an endpoint returns them together. Decisions are made on the Treatment tab
of the threat scenario; saving one loads the analyses of the project again.

Items (#250): projects from the backend show their items from `/api/v1/projects/{project_id}/item-definitions` in the tree. The Definition
tab edits every field of the item: name, boundary, functions and operational environment (labelled as needed for a complete item
definition), scope type, lifecycle phase, and the optional unstructured item definition [WP-09-01], cybersecurity specifications
[WP-10-01] and architectural design. The create dialog and the Definition tab show the scope types as cards with a short explanation
and explain the selected lifecycle phase below its field (#570).

Element forms show **Save** beside the view controls and at the end of the form. Both submit the same edits and share the saving,
saved and read-only states.

Selected forms also offer **Next** at the bottom (#565). Item Definition leads to Assets. An asset with a saved cybersecurity property
leads to Relations, then to Risks once a damage scenario is linked. Damage scenarios lead to Impact until a rating is saved, then to
Relations. Attack Path Definition leads to Rating. **Next** preserves route context and explains which changes or prerequisites need
to be saved first.

The pencil next to the heading of an element leads editors to the name field on its Definition tab, from every tab and the graph
(#625). It is not shown to read-only users or in archived projects.

Assets (#251): projects from the backend create, show, edit and delete their assets through
`/api/v1/item-definitions/{item_definition_id}/assets` and the C / I / A properties through its `cybersecurity-properties`. "+ New"
offers items and assets. The asset table of an item shows the scenario counts but no highest risk and no component column,
and the asset's Risks and Relations tabs are derived from the scenario links (#254). The asset page has "Delete asset", which
returns to the item. Real assets have no display ID yet; it follows with `display_id` from the backend. The create dialog and the
Definition tab show the C / I / A properties as cards with a short explanation (#573).

Threat scenarios (#254): projects from the backend create, show, edit and delete their threat scenarios through
`/api/v1/item-definitions/{item_definition_id}/threat-scenarios`; saving and deleting send the version that was shown (`If-Match`), so a
change made meanwhile is reported instead of overwritten. "+ New" offers every element type. A threat scenario linked to a damage scenario
is listed below it, otherwise as "Unassigned". The Definition tab edits the targets, the Relations tab links damage scenarios and
attack paths (`threat-damage-links`, `threat-attack-path-links`) and the Risks tab shows the risk values the backend calculates
(`/api/v1/threat-scenarios/{threat_scenario_id}/risks`, #413). The Treatment tab (#356) is described below. The
threat scenario page has "Delete threat scenario", which returns to the item.

The Treatment tab lists every risk of the threat scenario from the highest down, with the impact category and damage scenario it comes
from and how it is treated. A decision is made for one risk or for several open ones at once; the backend stores one per risk value
(`/api/v1/threat-scenarios/{threat_scenario_id}/risk-treatment-decisions`), so if saving fails halfway, the risks saved before stay
decided. Trying again first reloads the decisions and does not create those again that were stored although their response got lost;
if the draft or the stored decision changed meanwhile, the dialog shows the stored one for editing instead of overwriting it, so a change
by another reviewer is kept. A risk can have several options. For sharing and retaining the
rationale is required and recorded as the cybersecurity claim. Decisions without a risk value, made for the whole threat scenario or left
when their risk value disappeared, are listed separately and can be assigned to a risk.

The "+ New" menu briefly explains each element type. The create dialogs give more detail (#571).

Item pages (#94) include the "+ New → Item" dialog, delete confirmation and the Definition and Assets tabs.
The local graph prototype (#184) adds a relation view for every element via `?view=graph`, with
`&graphMode=minimal` for compact node labels. Other unimplemented views render placeholders.
The tab list per element type is in `frontend/src/features/workspace/entities.ts`.

The damage scenario Relations tab (#185) links assets (with C / I / A) and threat scenarios of the owning item through the
item-scoped API. The threat scenario and attack path Relations tabs share components from `frontend/src/features/relations/`.
Elements without a parent link appear in their item’s "Unassigned" section (#258) until they are linked.
Links can also be made by dragging an element in the tree onto a parent of the same item (#349), and elements can be moved that way
through **Move** in the toast; the Relations tabs stay the way to link without dragging. Undoing a move also
restores the targets of the threat scenarios that were removed with the old link. Dropping an element of any type on the delete zone
deletes it after a confirmation (#498); if its own page is open, the workspace goes to its item, or to the project for an item.

The threat scenario page (#194) has the Definition tab (name, cause, elicitation, technical notes, targets) and the Relations tab (damage
scenarios, attack paths). Its Risks tab shows the backend risk values based on the impact of the linked damage scenarios
and the most feasible linked attack path.

The attack path page (#195) has the Definition tab (name, analysis approach, partial flag, steps), the Rating tab (attack potential with
the five factors, total and feasibility) and the Relations tab (threat scenarios). All of them use the backend (#253, #254).

The asset page (#196) has the Definition tab (name, identification source, description and the C / I / A properties with their
description), the Risks tab (one row per damage scenario × threat scenario of the asset, with the risk calculated as on the threat
scenario's Risks tab) and the Relations tab (damage scenarios with their properties; threat scenarios that target the asset or reach it
only via damage, both read-only). The fields follow the data model: the wireframe's
"Group" is not in the data model, so it is left out. A property that leads to a damage scenario can only be removed after its links are
removed. The Risks tab has no treatment column yet.

Assets are created in the "New Asset" dialog ("+ New → Asset", or "Add Asset" on the item's Assets tab with the item fixed): only the name
is required; item and C / I / A properties are optional (the wireframe's "Component / Interface" is not in the data model either), and a
similar existing asset of the item is pointed out. "Create & open" opens the new asset's Definition tab.

Threat scenarios and attack paths are created in the "New Threat Scenario" and "New Attack Path" dialogs
(#332), from "+ New" or from
"Create new …" on a Relations tab (with the item fixed). Both ask for the name, the item and the elements one level up: damage scenarios for
a threat scenario, threat scenarios for an attack path. On the page of such an element, the dialog starts linked to it. Links are optional,
as for damage scenarios: without them the element starts in the "Unassigned" section of its item (#258). The other fields follow on the
element's page. The dialogs share `CreateLinkedElementDialog` and the item and "Link to" fields in `frontend/src/features/workspace/`.

## Decisions

These were the open questions in the first draft of this page. The wireframes answer most of them:

1. **One page per TARA step or tabs?** Neither in the old sense: there is one page per element (item, asset, …), selected in the tree, and
   each element page has tabs. The tabs are child routes (`…/impact`, `…/relations`), so they can be linked and the browser back button
   works.
2. **Several items per project?** Yes, the tree shows several items per project, so items have their own id in the URL.
3. **Deep links to single entities?** Yes, every element has its own URL. Creating elements ("+ New") happens in dialogs without their own
   route.
4. **Flat or nested URLs?** Flat per type under the project (`/projects/:projectId/threat-scenarios/:id`). This is a routing convention;
   each entity still has one owning item. Keeping the variable asset/scenario relation chain out of the URL allows links to stay stable
   when those relations change. The owning item and breadcrumb chips come from the data, not from the URL.
5. **Where do graphs live?** The "Graph" switch beside the element title turns the selected element's page into a graph of its relations (Graph
   Concept). This is a view mode, so it is a query parameter (`?view=graph`) and not a separate route. It stays on when you select another
   element in the tree. The item definition diagram (React Flow) is the Definition tab of an item.
6. **Unassigned elements?** "Flexible Definition" in the wireframes adds an "Unassigned" section to the items in the tree for elements
   without a link upwards (#258); it is only shown while the item has such elements. They keep the same flat URLs, so no extra route
   is needed. The breadcrumbs show "Unassigned" as a step without a link between the item and the element.

## Open questions

1. **Project authorization:** OIDC sign-in and session guards are implemented. Project role guards remain for the frontend role ticket.
2. **Read-only sharing:** is a public read-only link per project wanted?
3. **Archive:** the project list wireframe has an "Archive" entry. Separate route (`/projects/archive`) or a filter on `/projects`?

## Global Spotlight search (#193)

Search is a shared overlay, without its own URL. It is available from the shared header on the project list, workspace and settings,
and Ctrl/Cmd + K on any route. Opening within `/projects/:projectId/*` applies a removable project filter.
Signed-in routes outside the live project directory start with all accessible projects.
Selecting a result closes the overlay and opens `/projects/:projectId` or the existing `entityPath` for that element. Element URLs stay flat.
An empty project opens its workspace. Unknown projects show the not-found page.
The project sidebar links to the project's settings. The header breadcrumb links back to the project list from the workspace
and settings. In settings, the project name also links back to the workspace.

Signed-in search uses `GET /api/v1/search` with project and element-type filters and follows the returned offset for more results.
The backend enforces project access. Result URLs use the shared route helpers.
Projects open in the workspace. Elements open on their usual detail pages with the current user’s project permissions.

## Relation graph (#184)

The graph is centered on the entity in the route. Selecting a node opens its details with **Edit**,
**Jump to**, and links to its other neighbors. Jumping changes the route and preserves the graph mode;
Edit opens the normal detail page (some entity editors are still placeholders). The tree also preserves
the display mode. The normal and minimal variants share the same entities and relations.

The graph reads current item relations via `useRelationGraph` and deduplicates shared tree occurrences. Unassigned elements (#258)
are included without a relation to their item.
Attack paths point to threats, which point to damage scenarios.
A threat view also includes the linked asset as context. New damage scenarios and saved names are
reflected after the existing project-query invalidation. Failed requests show an error and Retry,
rather than presenting incomplete data as a valid empty graph.

The focused view names the current element and shows its nearby relations. Tree links also include their hierarchy context.
The graph shares threat risk queries with the Details tabs and uses the same highest score per damage scenario.
Only linked, decisive attack paths receive a derived score. Relations without a score use neutral dashed lines.
A failed risk request leaves the graph usable with an unavailable status and a retry action.

The first version starts with a neighborhood layout and supports dragging individual nodes, pan, zoom and Fit.
Positions are kept in component state per focused element across normal/minimal mode changes; reloading resets them.
**Reset layout** restores the default positions and fits the graph. Dragging does not open node details.
The canvas handles pointer updates internally and saves positions when the drag ends. Connection ports
are determined by the default relation layout and remain fixed when nodes move, including across a neighbor.
Moving a node never changes the source/target entities, arrow direction, or risk of a relation.

Shared elements can appear below several parents. Breadcrumbs list every available path in a dropdown (#255), and tree links select
their own occurrence. The optional `hierarchy` query parameter stores the sequence of element types and technical IDs; labels and
relations are still read from the current tree. Tab and graph switches preserve the selection. A missing path falls back to the
first available path, or the existing unavailable state when no path remains.

Graph node ID links (#390) open the element definition in the current project. They remove `view` and `graphMode` while
preserving unrelated query parameters. The destination selects its closest occurrence in the filetree and includes the owning
item for damage scenarios. Both modes link the ID, or the name when no ID exists. Links support
keyboard activation; clicking elsewhere on the node retains inspection, and dragging does not navigate.

Double-clicking the node background navigates to that element with `view=graph` and preserves the current graph mode and filters.
The node becomes the graph focus; this does not replace the ID link to the definition or single-click inspection.

## Damage scenarios in real projects (#252)

Damage-scenario links retain the flat route and include `?itemId=…`; tab navigation preserves this hint.
Older links resolve the owning item once through the selected project's item definitions. Requests use item-scoped backend routes.
Real unlinked scenarios are visible in their item’s "Unassigned" section.
Deleting returns to that item.

## Backend attack paths (#253)

Attack path URLs remain flat: `/projects/:projectId/attack-paths/:entityId` with Definition, Rating
and Relations child tabs. The API resolves the owning item within the requested project's item list;
it does not infer ownership from a display ID or fetch another project's content.

Real attack paths are listed below the threat scenarios they are linked to, the others in the
"Unassigned" section of their item; they can be created with or without a link (#254). Definition, attack-potential
rating, relations and deletion use the backend. Writes use the
displayed record version to detect conflicting edits; links have no version.
