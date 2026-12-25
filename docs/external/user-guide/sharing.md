---
title: Sharing a project
sidebar_position: 2
---

Share a Taramisu project with other users or groups, change their roles, or leave a project.

## Roles

Each member has one role per project. If a user has both a direct role and a role through a group, the highest role applies (**Viewer** < **Editor** < **Owner**).

Creating or importing a project makes you its first **Owner**. For the full permission breakdown, see [Permission Matrix](./permission_matrix.md).

## Add a user or group

You need the **Owner** role.

1. Open the project and go to **Settings** on the left sidebar.
2. Select **Members** and then **Add member**.
3. Enter the user's email address or select an assignable group.
4. Choose **Viewer**, **Editor**, or **Owner** and save.

## Create a group

Contact your administrator to create a group and make it available for project assignments.

## Change a member's role

You need the **Owner** role.

1. Open **Members** in the project's settings.
2. Locate the user or group and select a new role.

To transfer ownership, assign **Owner** to another direct user first, then lower your own role or leave the project.

**Note:** Lowering your own role takes effect immediately and removes your previous permissions. Verify the change before saving. 

## Remove a member or group

You need the **Owner** role.

1. Open **Members** in the project's settings.
2. Click on **X** next to the user or group and confirm.

Removing a user's direct assignment also removes their personal favourite for that project. It does not remove access granted through a group.

## Leave a project

1. Open **Members** in the project's settings.
2. Click on the **X** button next to your account

Leaving removes only your direct assignment and your personal favourite. If you also belong to a group assigned to the project, your access continues through that group.

## Timing and limitations

- Role changes in Taramisu apply on the next request. Group membership changes and account deactivations take effect after the user's current session token expires (up to 10 minutes).
- Every project keeps at least one direct user **Owner**; group **Owners** do not count. If that user's account is deleted, the project can only be recovered by an operator in the database.
- Users cannot opt out of access granted through a group.
