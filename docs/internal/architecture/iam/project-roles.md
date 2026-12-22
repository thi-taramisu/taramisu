# Project roles and permissions

Status: proposal for [#143](https://github.com/thi-taramisu/taramisu/issues/143), under team review.
Implementation follows in [#186](https://github.com/thi-taramisu/taramisu/issues/186). Earlier role lists in other documents were
unagreed examples; this document replaces them once approved.

## TL;DR

- A project has three roles: **Viewer** reads, **Editor** also changes the analysis, **Owner** also manages the project.
- Every user approved in Authentik can create projects and becomes the first Owner of each project they create.
- Roles can be given to a single user or to an Authentik group. If several apply, the highest one counts.
- Every project keeps at least one Owner who is a user, not a group.
- The backend checks every request. Users without any role get `404 Not Found`; users whose role is too low get `403 Forbidden`.

## Who can do what

The rows follow the features planned in the [wireframe concept](../../concepts/wireframes/concept-descriptions.md),
[frontend routes](../../frontend-routes.md), and the [project brief](../../../external/overview.md#intended-scope).

| Action | Viewer | Editor | Owner |
| --- | :-: | :-: | :-: |
| See the project in the project list; open the workspace, results, graph, and risk views | ✓ | ✓ | ✓ |
| Use the guidance sidebar | ✓ | ✓ | ✓ |
| Export the project | ✓ | ✓ | ✓ |
| Mark the project as a favourite (personal, does not change the project) | ✓ | ✓ | ✓ |
| See the member list | ✓ | ✓ | ✓ |
| Leave the project: remove your own direct assignment (not as the last Owner), see [leaving](#leaving-a-project) | ✓ | ✓ | ✓ |
| Create, edit, and delete analysis content: items, assets, cybersecurity properties, damage and threat scenarios, attack paths, ratings, risk values, treatment decisions, relations, files | – | ✓ | ✓ |
| Apply AI assistant suggestions | – | ✓ | ✓ |
| Change project settings: name, description, image, default rating method, AI toggle | – | – | ✓ |
| Add or remove members and groups; change their roles | – | – | ✓ |
| Archive, unarchive, or delete the project | – | – | ✓ |

Actions that need no project role:

- **Create a project**: every active user. The creator becomes Owner. Import creates a new project in the first version, so the
  same rule applies to importing.
- **Approve and remove accounts**: done by Authentik administrators ([registration flow](registration-flow.md),
  [removing a person](account-removal.md)). Authentik administrators get no automatic access to projects; there is no
  application-wide admin role in Taramisu.

Not covered yet: comments, reviews, and approvals. See [Open questions](#open-questions).

## How a request is checked

Two questions are answered for every API request: *who are you?* (authentication) and *what may you do in this project?*
(authorization).

```mermaid
sequenceDiagram
    participant B as Browser (SPA)
    participant A as API (Go)
    participant D as PostgreSQL
    B->>A: GET /api/v1/projects/{id}/... with Authorization: Bearer <token>
    A->>A: 1. Verify token signature and expiry (who are you?)
    A->>A: 2. Read user ID and group IDs from the token
    A->>D: 3. Find the project ID for the requested record
    A->>D: 4. Look up the caller's highest role in that project
    alt role is high enough
        A->>D: 5. Run the actual query
        A-->>B: 200 / 201 / 204
    else member, but role too low
        A-->>B: 403 Forbidden
    else no role in the project
        A-->>B: 404 Not Found
    end
```

1. **Token.** After login, the browser holds an access token (a *JWT*: a signed JSON document issued by Authentik). It sends the
   token with every API call. The API checks the signature, so nobody can forge or change it.
2. **Identity.** A *claim* is a field inside the token. The API reads `sub` (the user) and `taramisu_groups` (the user's
   Authentik groups that can be assigned to projects). A *middleware*, code that runs before every handler, does steps 1–2 and
   stores the result in the *request context*, an object passed along to all code handling this request.
3. **Project.** Records such as assets or risk values belong to an item definition or threat scenario, which belongs to a project.
   The API follows that chain to find the project ID.
4. **Role.** The API reads the role assignments for that project, both for the user and for the user's groups, and takes the
   highest one.
5. **Decision.** The role is mapped to a permission (see [Permissions](#permissions)). Only if it is sufficient does the handler
   touch the data.

The request flow including token refresh is described in [request flows](../request-flows.md).

## Protecting a new endpoint

The helpers live in [`project_access.go`](../../../../backend/internal/httpapi/handlers/project_access.go) (#186).

Access is **denied by default**. Every operation under `/api/` declares, when it is registered, which permission it needs and
which record leads to its project. The check then runs centrally before the handler, so a handler cannot forget it. If an
operation has no declaration, the API refuses to start and every test fails.

```go
Register(api, huma.Operation{
    OperationID: "update-asset",
    Method:      http.MethodPatch,
    Path:        "/api/v1/item-definitions/{item_definition_id}/assets/{id}",
}, InProject(h.access, ScopeItemDefinition, PermEdit), h.Update)
```

What the lines mean, for readers new to Go:

- `Register` connects a URL to a handler function (`h.Update`) and adds the check described by its third argument.
- `InProject(...)` says the operation belongs to a project. `ScopeItemDefinition` says where the project comes from: the
  `{item_definition_id}` in the path (step 3). There are scopes for projects and threat scenarios too.
- `PermEdit` names *what* the operation does, not *who* may do it. Which roles have which permission is defined in one place
  only.
- Inside the handler, the caller is already allowed. The handler can read the caller's role from the request context (step 2)
  if it needs it, for example to let members remove only themselves.
- Operations without a project, such as the project list or `GET /api/v1/me`, use `WithoutProject()` instead of `InProject`.

Checklist for every endpoint:

- [ ] Register it with `InProject` and the scope of the record's parent, or with `WithoutProject()` if it has no project.
- [ ] Use `PermRead` for `GET`, `PermEdit` for changes to analysis content, `PermManage` for settings, members, archive, and delete.
- [ ] Keep the record's parent in every SQL `WHERE` clause so a record cannot be reached through another project.
- [ ] Test `401` without a token, `404` for a non-member, `403` for a role that is too low, and success for the lowest allowed role.

## Archived projects

The implementation for #233 adds an archive check to shared project authorization. An archived
project is readable by its members. After the normal role check succeeds, all project settings
and analysis-content writes return `409 Conflict`; this includes child-resource writes resolved
through an item definition or threat scenario. A database error fails closed.

Owners may archive, unarchive, delete the project, and manage its members while archived. Members may
still leave under the existing last-Owner rules. These maintenance operations explicitly declare
`.AllowArchived()`; all other project writes inherit protection. Archive state is read on each write
request, without caching. An in-flight request authorized before the archive operation may finish.

Both archive and unarchive are idempotent. Project responses expose a nullable `archived_at` timestamp;
the project list supports `archived=true` or `archived=false`, with omission returning both states.

## Permissions

| Permission | Roles | Used for |
| --- | --- | --- |
| `read` | Viewer, Editor, Owner | All `GET` requests, export, member list, leaving the project |
| `edit` | Editor, Owner | Creating, changing, and deleting analysis content |
| `manage` | Owner | Project settings, members, archive, delete |

Three permissions are enough because no role differs from another in only part of a permission: every role can read
everything in a project, and only Owners manage it. A finer split (for example `members.read`) would add names without
changing who may do what. A role that does not fit this order, such as a Reviewer who may approve but not edit, gets its own
permission instead of a place in the order (see [Open questions](#open-questions)).

## Assignments and groups

- A user or group has exactly one role per project. Changing a role replaces it.
- If a user has a direct role and roles through groups, the highest role counts (Viewer < Editor < Owner).
- Groups are managed in Authentik only. Taramisu has no group editor.
- Only Authentik groups with the attribute `taramisu_assignable: true` can be assigned. This keeps administrator and system
  groups out of the selection.
- Group membership is read from the token claim `taramisu_groups` (group UUIDs). It is not copied into the database.
- Owners add users by the email address of their active Authentik account; case does not matter. Because every user can
  create a project, every user can find out whether an email address has an active account (`201` or `422`). This is
  accepted for an internal tool whose users are approved in Authentik.
- Authentik does not enforce unique email addresses (see [Identifier collisions](registration-flow.md#identifier-collisions)).
  If several active accounts share the email, the request fails with `409` until an administrator fixes it, like login
  by that email.

### Leaving a project

- Leaving removes only your own direct assignment. Access through a group stays until an Authentik administrator removes you
  from the group, or an Owner removes the group's assignment, which affects every member of that group.
- There is no way to opt out of a group's access for a single person. A user who has access only through a group has no
  assignment of their own to remove.
- The same applies when an Owner removes someone's direct assignment: access through a group stays.

### Favourites

- Every role can mark a project as a favourite (`PUT` and `DELETE /api/v1/projects/{id}/favorite`, permission `read`, `204`;
  repeating either request changes nothing). Favourites are personal: `is_favorite` in the project list and project
  responses and the filter `GET /api/v1/projects?favorite=true` only reflect the caller's own favourites.
- Removing a user's direct assignment, by an Owner or by leaving, also removes that user's favourite of the project, even
  if the user keeps access through a group.
- Losing access through a group cannot remove the favourite, because group membership is not stored in the database. The
  favourite stays hidden, since the project list and project requests only return projects the caller has a role in, and
  shows up again if access is granted again.
- A deleted project is hidden from the favourites like from every list; its favourites are kept, so a restore brings
  them back. Deleting the project for good after the grace period, or deleting the user, deletes the favourite
  (`ON DELETE CASCADE`); deleting a favourite never changes the project.

## When changes take effect

| Change | Takes effect |
| --- | --- |
| Role added, changed, or removed in Taramisu | With the next request; roles are not cached |
| User added to or removed from an Authentik group | With the next access token, at the latest after 10 minutes |
| Group deleted in Authentik | Access: with the next access token, at the latest after 10 minutes. Its assignments removed from Taramisu: within about two hours ([deleted accounts](#deleted-accounts)) |
| Account deactivated or deleted in Authentik | With the next access token, at the latest after 10 minutes; token refresh fails |
| Account deleted in Authentik: its roles and favourites removed from Taramisu | Within about two hours ([deleted accounts](#deleted-accounts)) |

This delay is accepted: an access token stays valid until it expires (`access_token_validity: minutes=10` in the Authentik
blueprint). Revoking access faster would need a check against Authentik on every request.

## Ownership

- The creator of a project becomes its Owner. The project and the Owner assignment are created in one database statement, so a
  new project always has an Owner.
- To transfer ownership, an Owner makes another member Owner and then lowers their own role or leaves the project.
- At least one **user** with the Owner role must remain. Group Owners do not count, because group membership can change in
  Authentik without Taramisu noticing. Removing or downgrading the last user Owner returns `409 Conflict`. Changes to the
  members of one project run one after another, so two Owners cannot both step down at the same time.
- If an Authentik administrator deletes or deactivates the account of the only Owner, no Owner can act any more; members
  keep their roles and can still work on the content. Taramisu has no application-wide admin role, so an operator makes a
  user Owner at the members' request with a command outside the application
  ([deployment guide](../../../../deploy/README.md#giving-a-project-a-new-owner)). If the account was only deactivated,
  reactivating it is enough. To avoid this, administrators follow the procedure for
  [removing a person](account-removal.md).

## Deleted accounts

Accounts are deleted in Authentik only; Taramisu follows on its own ([#475](https://github.com/thi-taramisu/taramisu/issues/475)).

- At start and then every hour, the API reads the list of all Authentik accounts, active and deactivated. A user missing
  from it is first only noted as missing. If the user is still missing at a later run, at least 30 minutes later, the API deletes
  the user. So a deleted account disappears from Taramisu within about two hours.
- Deleting the user also deletes their role assignments and favourites. Their uploaded files stay in their project,
  without an uploader. No other table refers to the user; the audit history keeps only the ID (below).
- If the user was the only user Owner of a project, the project has no Owner left. The API logs a warning with the
  project ID, and an operator [gives it a new Owner](../../../../deploy/README.md#giving-a-project-a-new-owner).
- A deactivated account is still listed, so it keeps its roles until it is deleted.
- The sync changes nothing if Authentik is unavailable, if its list cannot be read completely, or if the list contains
  none of the users Taramisu knows, which points to a wrong Authentik instance. A user missing from a single list is
  kept as long as a later list includes them again. Noting users as missing logs a warning with their number, so an
  operator can notice an incomplete list (for example after the API account's permission was narrowed) before the next run.
- The check for a wrong instance only holds until the first sign-in there: that creates a user Taramisu knows, and the
  next runs then remove every other user. After pointing the API at another Authentik, or setting Authentik up again
  with an empty database, watch for the warning above. If it notes users as missing who still exist, stop the API before
  the next run, and start it again only once Authentik lists them again (the right instance, or Authentik restored from
  its backup); the first complete list clears the marks.
- These deletions are changes of the system, so they record no audit event. The audit history keeps the user's
  internal ID; once the user is deleted, Taramisu can no longer link it to an account. Erasure requests for the audit
  history are open in [#274](https://github.com/thi-taramisu/taramisu/issues/274).
- Authentik never issues the subject of a deleted account again (subject mode `hashed_user_id` in the blueprint). A new
  account with the same username or email address is a new user without the previous roles.

Groups deleted in Authentik are removed the same way, with their role assignments
([#551](https://github.com/thi-taramisu/taramisu/issues/551)):

- The API reads the list of all Authentik groups in the same run and deletes a group that is still missing at a later
  run. Group Owners do not count as Owners, so no project loses its Owner this way.
- A group that only lost the attribute `taramisu_assignable` still exists and is kept. Its members no longer get access
  through it, but its assignments stay until an Owner removes them, so that an attribute removed by mistake costs no
  assignments.
- If the group list cannot be read, for example because the API token may no longer read groups, or if it is empty,
  groups are left unchanged and the API logs a warning. Deleted accounts are still removed. A list that holds none of
  the groups Taramisu knows is accepted, because every assigned group may have been deleted. As with users, noting
  groups as missing logs a warning with their number.
- A wrong Authentik instance is caught only by the check of the user list, so after its first sign-in the groups are
  removed with the users. What the users section says about a wrong instance applies to them too.

## Deleting a project

- Only Owners delete a project ([#236](https://github.com/thi-taramisu/taramisu/issues/236)). The deletion includes all
  items and their content.
- Deleting first only marks the project. From that moment it behaves like a project that does not exist: it is missing from
  the project list, and every request to it or its content returns `404 Not Found`, for Owners too. The access check
  enforces this in one place, so no handler has to.
- Within the grace period (30 days by default) an operator can restore the project with its content and members
  ([deployment guide](../../../../deploy/README.md#restoring-a-deleted-project)). Taramisu has no application-wide admin
  role, so there is no restore in the API or the user interface.
- After the grace period the API deletes the project for good.
- A content change that passed the access check just before the deletion can still be stored. It stays hidden with the
  project and is there again after a restore.
- Archiving ([#233](https://github.com/thi-taramisu/taramisu/issues/233)) is separate: an archived project stays visible
  and read-only. An archived project can be deleted, and restoring a deleted project does not change whether it is archived.

## Audit

Proposed decision ([#218](https://github.com/thi-taramisu/taramisu/issues/218)): the API stores one event in the audit history for each
of these changes, in the same transaction as the change. Rejected changes (for example the `409` for the last Owner) store
nothing.

| Event | Recorded values |
| --- | --- |
| `member.added` | Actor, project, member ID; after: role, user or group, and the operator if an operator made the user Owner |
| `member.role_changed`, including ownership transfer | Actor, project, member ID; role before and after, user or group, and the operator as for `member.added` |
| `member.removed`, including leaving the project | Actor, project, member ID; before: role, user or group. When someone left, the actor is that user |
| `project.deleted` | Actor, project; before: name and role assignments (role, user or group). Recorded when the deletion is requested |
| `project.restored` | Actor (the user named by the operator), project; after: name and the operator who ran the restore |

Actor, user, and group are internal IDs, never names or email addresses. Events are kept for the project's lifetime and one
year after its deletion; at first only operators read them. Each event is also written as an `audit` log line with IDs and
roles only. The table, retention, readers, and further events (such as `project.created`, which records the first Owner) are
described in [Audit and logging](../audit.md).

## User interface

- The project list contains only projects with a role and shows the caller's role.
- The interface hides or disables actions the caller's role does not allow. The backend still enforces every rule.
- The project settings page (General) is available to Owners only.
- Every project member can view user and group assignments. Owners can add, change, and remove assignments.
  Other members can remove their own direct assignment. The last direct user Owner must remain.
- The removal confirmation explains that other assignments can still grant access.
- A `403` shows "You do not have permission for this action"; a `404` shows the normal "not found" page.

## Storage

| Table | Change |
| --- | --- |
| `project_role_assignment` | One row per user or group and project (`UNIQUE (tara_project_id, user_id)` and `UNIQUE (tara_project_id, group_id)`) |
| `project_role` enum | Values ordered by rank: `VIEWER`, `EDITOR`, `OWNER`; `REVIEWER` pending, see [Open questions](#open-questions) |
| `iam_group` | Unchanged: maps an Authentik group UUID (`external_iam_group_id`) to an internal ID |
| `iam_user_group_member` | Removed; membership comes from the token |
| `project_favorite` | Personal favourites (#232): one row per user and project, deleted with the user or the project |

The database still stores no names or email addresses. Member lists get them from the Authentik API at runtime
([request flows, section 3](../request-flows.md)).

## Open questions

- **Reviewer role.** The mock project model includes Reviewer. The membership API supports Viewer, Editor and Owner. The
  frontend team is asked in the PR which functions are planned (for example the item review tab). If functions are named, Reviewer
  gets its own column; otherwise `REVIEWER` is removed. The role is defined only once its workflow is agreed. If a Reviewer may
  approve without editing, approving becomes a separate permission rather than a level between Viewer and Editor.
