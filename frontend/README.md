# Taramisu frontend

React + TypeScript + Vite, with [shadcn/ui](https://ui.shadcn.com) and Tailwind CSS for UI components, [React Flow](https://reactflow.dev)
(`@xyflow/react`) for diagrams, Vitest for unit/component tests and Playwright for end-to-end tests.

## Commands

```bash
npm ci
npm run dev        # Vite dev server on http://localhost:5173
npm run build      # type check + static production build in dist/
npm run preview    # preview the production build on http://localhost:4173
npm run lint -- --deny-warnings
npm run typecheck  # app, tooling and E2E TypeScript
npm run test:coverage # unit/integration tests, 70% minimum
npm run generate:api  # regenerate src/api/schema.d.ts from ../backend/openapi.json
npm test           # run tests once
npm run test:watch # tests in watch mode
npm run test:e2e   # Playwright against the production preview
```

See the [testing workflow](../docs/internal/dev-workflow/frontend-testing.md) for the coverage policy and test commands.

## Structure

```text
src/
  api/                         # everything the app reads from the backend, real and mocked (see "API client")
  components/ui/               # shadcn/ui components (added via the shadcn CLI, owned by us)
  lib/                         # shared helpers
  pages/                       # route-level components
  features/api-status/         # example: typed GET /health/live on the real backend
  features/workspace/          # project workspace: layout with element tree, "+ New" menu, element pages with tabs, example data
  features/graph/              # local relation graph prototype, normal/minimal modes (#184)
  features/items/              # item pages: create/delete dialogs, tabs
  features/assets/             # item assets tab, "New Asset" dialog and asset pages: Definition with C / I / A, Risks and Relations tabs
  features/damage-scenarios/   # damage scenario pages: create dialog, Definition, Impact and Relations tabs
  features/threat-scenarios/   # threat scenario pages: create dialog, Definition with targets, Risks and Relations tabs
  features/attack-paths/       # attack path pages: create dialog, Definition with steps, Rating and Relations tabs
  features/relations/          # shared Relations tab parts: section with linked elements, "+ Add …" dialog, read-only section
  features/search/             # global Spotlight overlay, project/type filters and keyboard navigation
  features/project-settings/   # project settings sections
  features/item-definition/    # Item definition diagram (React Flow example, headlamp system)
  test/setup.ts                # jest-dom matchers, browser API mocks for jsdom
  test/renderApp.tsx           # renders the app with fresh mock item and project APIs and query cache
```

All routes from the concept exist, most of them as placeholders. Start at `/projects` and open a project, or the hard-coded example project,
e.g. `/projects/headlamp/items/i-01` for the item pages. The project list and the items of a project come from the backend
(`/api/v1/projects`, `/api/v1/projects/{project_id}/item-definitions`), and so do their assets, damage scenarios, threat scenarios,
attack paths and the risks the backend calculates. The example project is served by the mock APIs, so its changes last until reload.
The route concept is in [`docs/internal/frontend-routes.md`](../docs/internal/frontend-routes.md).

The workspace `Filetree` takes a project ID and `TreeNode` entries. It uses shadcn/ui disclosure controls, keeps each occurrence of a shared
entity independently expandable, highlights the active entity on its subpages, and preserves URL query parameters (including graph view).
Entries show the element name only; the code (e.g. `A-01`) stays in the accessible names of tree links and toggles, so screen readers
can tell same-named elements apart. The element's page header shows its ID as `#` plus the number (e.g. `A-01` → `#01`) next to the type.
Branches start expanded; navigating to a hidden descendant reveals its ancestors. Use Tab to reach links and disclosure buttons, Enter to
follow links, and Enter/Space to toggle branches. Arrow Up/Down and Home/End move between visible links and "Unassigned" toggles; Arrow
Right expands a branch or moves to its first child, and Arrow Left collapses it or moves to its parent. Overflowing labels scroll on hover
or keyboard focus and reset on leave; reduced-motion preferences disable the animation.

An item with elements that have no link upwards yet ends with an "Unassigned" section (Flexible Definition wireframe) that counts them:
damage scenarios without an asset, threat scenarios without a damage scenario and attack paths without a threat scenario, grouped by type.
Items without such elements have no section. The mock API derives the section from the links (`ItemContentService.unassigned`), so an
element moves to its linked positions as soon as it is linked and back once its last link is removed. Damage scenarios created without
assets start there.

Drag and drop in the tree (#349) adds links:

- Damage scenarios, threat scenarios and attack paths can be dragged onto a parent of their item that they are not linked to yet: damage
  scenario → asset, threat scenario → damage scenario, attack path → threat scenario. Assets without C / I / A properties are no target.
- Valid targets are highlighted, collapsed branches open when an element is held over them, and the pointer carries a card with the icon,
  type, ID and name.
- A drop links right away; existing links stay, as elements can have several parents. A toast names both elements by type and ID and
  offers an undo, so there is nothing to confirm. An asset link gets all properties of the asset; they are refined on the Relations tab.
- An element dragged from below a parent (not from "Unassigned") gets **Move** before the undo in its toast: it removes the link
  to that parent. The undo of the move restores the old link, for a damage scenario with its properties, and removes the new one.
- While an item is dragged, a delete zone appears at the bottom centre. Dropping the item there opens its delete confirmation, which stays
  a dialog because deleting cannot be undone. `isDeletable` in `treeDragDrop.ts` decides what the zone offers; only items so far, so it
  has to be extended once other element types can be deleted.
- Dragging uses the native HTML drag and drop of the browser and is only offered in editable projects; the Relations tabs remain the way
  to link without dragging. `e2e/tree-drag-drop.spec.ts` covers the drag in Chromium.
- Toasts go through `showToast` in `src/components/toast/` ([ADR 0008](../docs/internal/adr/0008-frontend-toasts.md)).

Element detail pages show breadcrumbs for the selected position in the project tree. Shared elements offer
a dropdown with all paths (#255).
Selecting an occurrence in the hierarchy selects that exact path. The `hierarchy` query parameter preserves the choice across tabs,
graph toggles, browser history and reloads. Invalid or removed paths fall back to the first available path.
Segments display the element code and name, or just the name when no code exists (including items). Parent links preserve query
parameters; long labels wrap without shortening. If the path cannot be loaded, the breadcrumb shows "Path unavailable".
Elements in an "Unassigned" section get an "Unassigned" step after their item, as in the tree; it has no page, so it is not a link.

## API client

The client is typed against the backend's spec `backend/openapi.json`; the reasoning behind the setup is in
[ADR 0001](../docs/internal/adr/0001-frontend-api-client.md). After an API change, regenerate both files and commit them:

```bash
cd backend && make openapi            # backend/openapi.json
cd ../frontend && npm run generate:api  # src/api/schema.d.ts
```

CI regenerates `schema.d.ts` and fails if it differs from the committed file, also when only `backend/openapi.json` changed.

The paths in the spec are complete (`/api/v1/me`, `/health/live`): the backend mounts them that way and `proxy/nginx.conf`
forwards the full URI. So the base URL is only the origin: same origin by default, `VITE_API_BASE_URL` for a backend elsewhere. For
`npm run dev`, Vite forwards `/api`, `/auth` and `/health` to `VITE_API_PROXY_TARGET` (default `http://localhost`, the Compose proxy).

`src/api/` keeps real and mocked data apart:

```text
src/api/
  client.ts, schema.d.ts   # REAL: openapi-fetch client, types generated from backend/openapi.json
  queries/backend.ts       # REAL: hooks on the client (health, current user)
  projects.ts              # REAL: ProjectService on /api/v1/projects, with mocked extras (see below)
  items.ts                 # REAL: ItemService on /api/v1/projects/{project_id}/item-definitions (see below)
  assets.ts                # REAL: AssetService on /api/v1/item-definitions/{item_definition_id}/assets and their properties
  threatScenarios.ts       # REAL: ThreatScenarioService on .../threat-scenarios, their asset property links and risks
  attackPaths.ts           # REAL: attack paths and feasibility ratings
  owners.ts                # finds the item of an element on item-scoped routes, whose page URL has only the element ID
  pagination.ts            # reads all pages of a list route
  unwrap.ts                # turns openapi-fetch results into data or an ApiError
  projectFeatures.ts       # which element types a project can show
  errors.ts                # ApiError, which every service rejects with
  models/                  # domain types of the views; hand-written until their routes are in the spec
  services/                # service interfaces the views use (e.g. ItemService, ProjectService)
  queries/items.ts, queries/projects.ts # TanStack Query hooks on the services
  queries/session.ts       # ends the cached data with the session; `useSessionMutation` for all mutations
  ApiProvider.tsx          # provides the client and the service implementations
  mocks/                   # MOCK: in-memory services and their seed data (mocks/data/)
```

`ApiProvider` provides real services for projects, items, assets, damage scenarios, threat scenarios and
attack paths. Tests pass mocks through the `api` prop. Implement newly connected services on the typed client, reject errors as
`ApiError` with the HTTP status, and derive the model from `components['schemas']` in `schema.d.ts`.

Project archive status comes from `archived_at` in the API. `favorite`, `owner` and `image` come from `mocks/mockProjectExtras.ts`, kept in
memory by project ID and reset on reload; each is marked with the issue that moves it to the backend. The example project (`headlamp`) is
served by the mock project and item APIs until it exists in the backend; the real services hand its calls to them
(`isExampleProject` in `mocks/data/headlamp.ts`). Real items show their assets and the elements linked upwards in the tree; damage
scenarios without an asset, threat scenarios without a damage scenario and attack paths without a threat scenario are "Unassigned", as
in the example project. Components ask `canShowElements(projectId, type)` (`projectFeatures.ts`) per element type, e.g. to show the tabs
built on the scenarios (Risks, asset Relations) as placeholders and to offer in "+ New" only the types the project has; `hasScenarios`
hides the scenario columns of the asset table. All types are connected now; a new type is added there once its routes are.
The E2E tests run without a backend and stub
`/api/v1/projects`, item, asset, threat scenario and attack path routes with `e2e/support/projectsApi.ts`, `e2e/support/itemsApi.ts`,
`e2e/support/assetsApi.ts` and `e2e/support/threatScenariosApi.ts`. Components never import from `mocks/` except for data that has no
service yet (project settings, example project).

Whether the current user can change a project comes from `useProjectAccess(projectId).canEdit` in `queries/projects.ts`. Components use it
instead of checking `archived` or the role themselves: they disable New, hide delete and link actions and show forms disabled.
Only Owners and Editors can edit; Viewers and Reviewers are read-only. The backend rejects writes to archived projects itself
(#233), so this only shapes the UI.

Each login owns a query client. Signing out or restoring a different session discards the old cache and mounted page state.
Refreshing the current login keeps its cache. Mutations use `useSessionMutation` to skip cache updates and optimistic rollbacks
when the session ends before a request completes.

## Global search

Open Search from the shared project header, or press **Ctrl/Cmd + K** on any route. The centered dialog
focuses its input, searches names, titles and element display IDs (for example `TS-1`), and opens the selected result with Enter.
Arrow Up/Down moves through results; Escape, the close button or an outside click closes the dialog and returns focus.
The dialog stays anchored near the top with a fixed-height, scrollable results area. Input is debounced by 250 ms; filters apply
immediately. While typing, previous results stay visible but cannot be opened until the current search finishes.

Project and element-type filters can be combined. Toggle a selected type button to remove that type; project chips have a remove button.
Several types or projects are ORed within that filter; project and type filters
are ANDed. Opening in a project workspace or its settings starts with that project's filter when it appears in the search directory.
Remove its chip to search all accessible
projects. The project list and signed-in example routes such as `/projects/headlamp` start without a project filter.
A new search session resets the query and filters. Signing out closes an open search.
Results include the project, type and ID. Further matches are available through **Load more results**.

Start with `item:` or type `item` and press Tab to activate the Item filter and keep typing a name or ID.
The same works with `project`, `asset`, `damage`, `threat` and `attack`, or the full English/German type names.
Commands add to the selected type filters without changing project filters; toggle the type button to remove one.
Tab keeps its normal focus behavior for other text, and Shift+Tab always moves backwards.
Search labels and counts follow the header's English/German language choice; entity names and route IDs stay unchanged.

The project picker is a non-modal popover with its own local name/ID lookup. It keeps multiple selections checked, shows up to 50
matches initially and offers **Show more projects** for browsing. Arrow keys and Enter work across these batches. Escape closes the
picker first and returns focus to its trigger; the global query and selected filters stay intact.

Signed-in search uses the authenticated client for `GET /api/v1/search` and loads its project filter choices
from `GET /api/v1/projects`. Enter a query to search. The server scopes matches to accessible projects and supplies
the offset for the next page. Signed-out example sessions use the in-memory project and element stores.
Selecting a match opens its project or element URL.
Projects open in the workspace. Elements open on their usual detail pages with the current user’s project permissions.

## Sentry

For the Vite dev server, copy `.env.example` to `.env.local` and set `VITE_SENTRY_DSN` from the frontend Sentry project.
An empty DSN disables reporting. `VITE_SENTRY_ENVIRONMENT` defaults to the Vite mode when unset or empty;
`VITE_SENTRY_RELEASE` is optional. The SDK captures browser exceptions, unhandled rejections, and React render errors.
Never put a Sentry auth token in a `VITE_` variable.

For the full **Compose stack**, put `VITE_SENTRY_DSN` and the shared `SENTRY_ENVIRONMENT` in **`iam/.env`**,
then rebuild with `make -C deploy up`. Compose does not read `frontend/.env.local` automatically. Backend and frontend
Compose settings default to `production`; set `SENTRY_ENVIRONMENT=development` for a development stack.
Vite embeds these values during the build; changing container runtime variables cannot update a built image.

The **GHCR publishing workflow** passes the repository Actions variable `VITE_SENTRY_DSN` into the frontend build,
uses `SENTRY_ENVIRONMENT` (default `production`), and records the Git commit as the frontend release.
Configure those repository variables before publishing. A deployment using a prebuilt GHCR image must use the
same environment name for its runtime backend; changing frontend settings requires publishing a new image.

Source-map uploads are not configured; production stack traces may reference bundled code.

## UI components

We use [shadcn/ui](https://ui.shadcn.com) (see [ADR 0002](../docs/internal/adr/0002-frontend-ui-library.md)). Add new components with the
CLI, which puts the source into `src/components/ui`:

```bash
npx shadcn@latest add select
```

Import them via the `@/` alias, e.g. `import { Button } from '@/components/ui/button'`. The CSS entry point is `src/index.css`; the Tailwind
v4 configuration, the Neutral palette and semantic TARA rating tokens are split into `src/styles/`. See the [colour sheet](src/styles/README.md).

## Client rendering and deployment

The frontend is a client-rendered React application. `src/main.tsx` mounts it with `createRoot`, and React Router handles navigation in the
browser. The Filetree and existing shadcn controls use this same setup. The item diagram is loaded on demand to keep
React Flow out of the initial bundle.

Build with Node 24 and `npm run build`, then serve the static `dist/` directory. Configure the web server to serve `index.html` for
application routes so direct links and browser refreshes work. Unknown application routes show the React not-found page; the static SPA
fallback can still return HTTP 200. `npm run preview` is for local verification of this build.

## Element display IDs

Display IDs use a type prefix and an unpadded number, for example AS-1, DS-12, TS-3, AP-100 and IT-1.
Mock data and newly created mock elements use this format directly.
Headers, breadcrumbs, graph labels, tables and relation pickers use this presentation.
Internal IDs and route parameters keep their original values. Item codes are displayed when supplied
by the tree, using the IT prefix; no code is invented from an item's internal UUID.

## Action feedback and loading

Use `showToast` for the outcome of an action, for example saving an element or removing a link.
Use the same [toast component](../docs/internal/adr/0008-frontend-toasts.md) for all features.
Keep validation, version conflicts that require a form reload, and errors the user needs to act on inside the form or dialog.
A create dialog that stays open can confirm creation there.

For the first load of a page or section, use the matching skeleton with a translated loading label.
Keep rendered data and form inputs in place during a background refresh, and render errors and empty results separately.

## Localization checks

Run `npm run check:localization` from `frontend/`. Frontend PR lint runs the same command.
The English and German resources in the registered common and UI namespaces must have matching keys,
nonempty string translations and matching interpolation expressions. The check reports unknown literal
keys in `t(...)` and `i18n.t(...)`, including conditional branches and plural keys. Reviewers should
verify computed keys, variable-based lookups and translation quality.

Literal JSX text and user-facing attributes such as labels, titles and placeholders produce advisory warnings.
Tests, mocks, fixtures and stories are excluded. For intentional text, put a comment
such as `{/* i18n-allow-next-line */}` immediately above the line reported in the warning.
The exception applies only to hardcoded text on that line.

Graph node IDs are keyboard-accessible links to their detail pages in both display modes (#390); elements without an ID link their name.
ID links leave graph mode, preserving unrelated query parameters. Clicking elsewhere on a node still opens its inspector.
Drag nodes using their background or icon; moving the pointer over a link does not follow it.

Double-clicking a node background focuses that element within the graph, preserving display mode and other query parameters.
Single-click inspection remains available. Double-clicking does not zoom the canvas, and dragging never follows a link.

## Damage scenario API (#252)

Damage scenarios and impact ratings use the typed backend client for real projects. Headlamp remains an isolated mock example.
This integration builds on the item and project CRUD services from #250 and #248.

The New menu can create a damage scenario in an existing item. Backend scenarios without asset links appear in the item’s "Unassigned" section.
Definition changes use PATCH; deleting a scenario removes its ratings and links and returns to the item.
The real creation flow supports asset property links as well as an initially unlinked scenario.

The adapter carries the owning item in damage-scenario links (`?itemId=…`) and caches ownership identifiers for older links.
It loads complete paginated collections and briefly caches asset/property metadata in the project query cache.
Relations translate C/I/A selections to backend cybersecurity-property IDs. Impact ratings are read per scenario and saved per
category with POST or PUT, including incomplete drafts and clearing a rating. Existing rows require the original form version
through `If-Match`; a missing version blocks the write. Partial saves reload persisted ratings while preserving the draft for retry.
A concurrency conflict requires reloading the form rather than silently adopting a newer version.
If initial asset links fail, creation attempts to delete the new scenario and preserves the initial error even if cleanup fails.
Backend errors retain their HTTP status and never switch a real request to mock data.

Backend display codes are used when available; none are synthesized. The asset table shows the scenario
counts (#254); see below for the columns it leaves out.
The threat-relations section names the linked threat scenarios through the threat scenario adapter (#254).
Frontend API and browser tests intercept HTTP requests using the OpenAPI contract;
they do not replace a deployed-backend acceptance test.

Analysis content is editable by owners and editors only; archived projects remain read-only.
Successful damage scenario and impact rating saves update the query cache immediately, then refresh
related views in the background. A failed refresh keeps the saved data. Logout or an account change
cancels pending project queries and clears project and analysis data from the cache; token refresh
preserves it.

## Threat scenario API (#254)

Real projects use `src/api/threatScenarios.ts` for threat scenarios, their targets (`threat-scenario-asset-properties`) and the
risks the backend calculates (`/api/v1/threat-scenarios/{threat_scenario_id}/risks`). `src/api/threatLinks.ts` reads and changes the
`threat-damage-links` and `threat-attack-path-links` for the damage scenario, threat scenario and attack path adapters alike; links have
no version, so they are removed without `If-Match`. Writes of threat scenarios and targets need the version that was shown and are
refused with 428 without it, as for damage scenarios.

A target has to lead to a linked damage scenario (RQ-15-03). The backend does not check this, so the adapter rejects other targets with
422 and removes targets that no longer lead to one after a link, an asset property link or a damage scenario is removed, as the mock does.
Creating a threat scenario or an attack path with links deletes the new element again when a link fails.

The asset relations, the scenario counts of the asset table and the asset Risks tab are derived from the links. The asset table
leaves the highest risk empty and has no Component / interface column, since backend assets have no such field. The risk table of
an item is not part of #254 and stays a placeholder for backend projects (`hasItemRiskTable`).

## Attack path API integration (#253)

The attack path adapter builds on the project and item services from #314/#345. Real projects use
`src/api/attackPaths.ts` for paginated attack path lists, creation, definition edits, deletion and
attack-potential feasibility ratings (load, replace and delete). The example project stays in memory.
The adapter uses the OpenAPI spec and generated TypeScript types, maps `display_id` to the view's
`code`, and normalizes omitted optional fields to null without losing zero scores.
Item and attack-path collections share `src/api/pagination.ts` (`readAllPages`, merged with #381).
The adapter remembers each path's owning item within its project and shares concurrent owner lookups;
item access is still checked on every call and definitions are always read from the backend.

Use **+ New → Attack Path**, select its owning item and, optionally, the threat scenarios it realizes (#254).
Paths without a threat scenario are listed in the item's "Unassigned" section. Definition and rating writes send the version the
user actually edited as `If-Match`; a new rating sends `If-None-Match: *`. A stale version keeps the
form input and shows a conflict message. Rating saves explicitly send `ATTACK_POTENTIAL`, independent
of the method inherited from the project when the path was created. Viewers and archived projects have no edit actions.
Deletion asks for confirmation and removes the path's rating and links, while linked threats stay.

The Relations tab links threat scenarios of the same item (#254). The backend supports further rating methods since #283; this editor still
only offers Attack Potential and leaves existing CVSS/Attack Vector ratings read-only.
The editable step format is an array of objects containing only
`description` strings. Paths with other step JSON still load and can be renamed and rated; their
steps are shown as read-only and left out of every save, so no data is lost.

Focused regression checks:

```sh
npm test -- src/api/attackPaths.test.ts src/features/attack-paths/BackendAttackPaths.test.tsx
```

## Element attachments (mock, #496)

The meta sidebar lists attachments of the selected element. Its project-tree view groups files by the navigation hierarchy;
shared elements appear once under their first path. Uploads and downloads use a separate mock service, and deletion requires
confirmation. Viewers and archived projects cannot upload or delete files.

Files and their metadata stay in memory for the current app session and disappear on reload. Only the Headlamp example has
sample text files. Nothing is uploaded to the backend or included in project export; backend integration follows in #500.
The item definition's former Supporting files placeholder is replaced by this tab. The UI builds on the meta sidebar from #536.

Files can also be dropped on a hierarchy row, the selected element page or its Attachments tab (#501).
The highlighted target names the destination. A shared upload queue shows each file's progress and error independently;
PDF, PNG, JPEG, GIF, WebP and plain text up to 10 MiB are accepted. Viewers and archived projects cannot drop files.
Internal tree dragging still creates or moves links; only external file drags enter the upload queue.
This builds on the mock attachment service from #552. Real storage and transport progress depend on #500.
