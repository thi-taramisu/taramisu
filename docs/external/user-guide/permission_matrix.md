---
title: Permissions
sidebar_position: 3
---

Look up which actions each project role allows, how direct and group assignments combine, and when changes take effect.

## Permission matrix

Each user or group holds one role per project (**Viewer**, **Editor**, or **Owner**). If multiple assignments apply to the same user, the highest role counts (**Viewer**, then **Editor**, then **Owner**).

| Action | Viewer | Editor | Owner |
| --- | :-: | :-: | :-: |
| See the project in the project list; open workspace, results, graph, and risk views | ✓ | ✓ | ✓ |
| Use the guidance sidebar | ✓ | ✓ | ✓ |
| Export the project | ✓ | ✓ | ✓ |
| Mark the project as a favourite (personal setting) | ✓ | ✓ | ✓ |
| View the member list | ✓ | ✓ | ✓ |
| Leave the project by removing your own direct assignment (except as the last direct **Owner**) | ✓ | ✓ | ✓ |
| Create, edit, and delete analysis content (items, assets, cybersecurity properties, damage and threat scenarios, attack paths, ratings, risk values, treatment decisions, relations, files) | – | ✓ | ✓ |
| Apply AI assistant suggestions | – | ✓ | ✓ |
| Change project settings (name, description, image, default rating method, AI toggle) | – | – | ✓ |
| Add or remove members and groups; change their roles | – | – | ✓ |
| Archive, unarchive, or delete the project | – | – | ✓ |

## Actions that require no project role

- **Create or import a project**: Every active user can create a project. Import creates a new project. The creator becomes the first **Owner**.
- **Account approval**: Account administrators manage accounts outside Taramisu. Administrator status in the identity provider does not grant automatic access to any project; Taramisu has no application-wide admin role.

## Assignment and group rules

- **Direct vs. group access**: **Owners** add individual users by their active account email address or assign groups marked as assignable by Taramisu administrators. 
- **No per-user group opt-out**: Removing a user's direct assignment (by an **Owner** or by leaving) does not remove access granted through a group.
- **Last user Owner**: Every project keeps at least one direct user with the **Owner** role. Group **Owners** do not satisfy this requirement. Removing or downgrading the last direct user **Owner** is blocked.
- **Duplicate emails**: If multiple active accounts share the same email address, adding that user fails until an administrator resolves the duplicate.

## Favourites and access removal

- Removing a user's direct assignment removes that user's personal favourite for the project, even if they retain access through a group.
- Losing access through a group hides the favourite rather than deleting it. If access is granted again, the favourite reappears.
- Deleting a project hides its favourites; restoring the project restores them.

## Archived projects

An archived project cannot be opened until an **Owner** unarchives it.

- Analysis content and project settings cannot be changed.
- Only **Owners** can archive, unarchive, or delete the project.