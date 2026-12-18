---
title: Project workflow
sidebar_position: 1
---

:::info Current implementation status
The TARA assessment workflow and underlying data model are still under
discussion. This guide does not define a normative ISO/SAE 21434 process.
:::

## Project overview

The TARAmisu Main Page provides an initial interface for organizing
and managing TARA projects.

The project overview lists active projects you can access. Use **Favorites** for starred projects, **Shared with me** for projects
you can access without being an owner, **Not started** for projects without items, or **Archive** for archived projects.

## Search projects and elements

Select **Search** in the sidebar or the search icon in the project header.
You can also press **Ctrl + K** (Windows/Linux) or **Cmd + K** (macOS) from any page.

Type a name or ID, such as `TS-1`. Results show the element's name, type, ID and project.
Use the arrow keys and Enter, or click a result, to open it. Select **Load more results** if more matches are available.
Press Escape, select Close or click outside the dialog to dismiss it.

Use the type buttons and project selector to narrow the results. Multiple selected types are included;
project filters narrow the matches further. Toggle a selected type button to remove it; remove a project using its filter chip.
Select **Clear filters** to remove all selections.
You can also type `item:` or type `item` and press Tab to select the Item filter, then continue with the search text.
For example, `item: headlamp` searches items named headlamp. Use `project`, `asset`, `damage`, `threat` or `attack`
for the other types. This adds the same filters as the buttons; toggle a selected button to remove its filter.
The project selector lets you search its list by name or ID without leaving the search dialog. Choose several projects using the
checkbox marks; use **Show more projects** to browse additional matches. Escape closes the project selector first.
Opening search from a project starts with that project selected. Remove its filter to search across projects;
the project overview starts without a project filter.

Search includes elements that have yet to be linked in the tree. Results are limited to projects you can access.

## Display mode

Open your account menu in the header and choose **Light** or **Dark** under **Appearance**.
The browser remembers your choice.

## Creating a project

1. Open the Projects page.
2. Select **Create project**.
3. Enter a project name. A name containing only spaces is rejected.
4. Select **Create** or press Enter.

The project appears in the active overview with a generated cover. Open it to start your first item.

## Managing favorites

Each active project provides a star button.

- Select the star to add a project to Favorites.
- Select it again to remove the project from Favorites.

Favorited projects are displayed separately from the full list
of active projects.

Archived projects are not shown in the Favorites section.

## Archiving a project

1. Locate the project in the active project overview.
2. Open its action menu.
3. Select **Archive project**.
4. Confirm with **Archive project** in the dialog.

The project is removed from the active overview and appears in
the Archive view.

An archived project is read-only for all members. Its elements
and general settings can be viewed but not changed, and a notice
below the project header says so. Members can still be managed.

Project owners can also archive a project from its settings:
open **Settings**, select **Archive project** under
**Danger zone**, and confirm in the dialog.

### Unarchiving a project

1. Open **Archive** from the sidebar.
2. Locate the archived project.
3. Select **Unarchive project**.

The project returns to the active overview and can be edited
again.

Its previous favorite status is preserved.

Owners can also unarchive a project from its settings.

## Deleting a project

Only a project owner can delete a project.

1. Find the project in the overview and open its action menu.
2. Select **Delete project** and confirm the warning.
3. Type the project name exactly as displayed and select **Delete project** again.

Owners can also open **Settings** and select **Delete project** under **Danger zone**.

Deletion removes the project from every member's view immediately. An operator can restore it during the recovery period.
The default period is 30 days. After that, the project and its contents are deleted permanently.

## Opening a project workspace

Open a project from the overview or search. The filetree shows its items and linked elements. If the project is empty, select
**Define the first item**. Use **Settings** to view the project's details and manage it according to your role.

## Further documentation

The assessment workflow will be documented as additional functionality
becomes available, including assessment context, assets, threat scenarios,
damage scenarios, attack paths, and review processes.

Assessment methods and terminology require validation against the
project's ISO/SAE 21434 mapping before being presented as authoritative
guidance.

Related topics:

- [Define an item](define-item.md)
- [Identify assets](identify-assets.md)
- [Sharing](sharing.md)
- [Import and export](import-export.md)
- [TARA context](../concepts/tara.md)
