# Removing a person

Status: proposal for [#474](https://github.com/thi-taramisu/taramisu/issues/474), under team review.

## TL;DR

- When a person leaves, an Authentik administrator **deactivates** their account. Deleting is reserved for erasure requests
  and for registrations that were never approved.
- People cannot delete their own account; they ask an administrator.
- Before the account is removed, the person hands over the Owner role in projects where they are the only Owner.
- Access ends at the latest 10 minutes after the account is deactivated or deleted. Owners can end direct access at once by
  removing the person's project roles; access through Authentik groups ends only with the account.

## Deactivate or delete

| | Deactivate | Delete |
| --- | --- | --- |
| Undo | Reactivating restores sign-in; project roles and group memberships are kept unless someone removed them | Not possible |
| Sign-in and token renewal | End at once; access tokens already issued stay valid for up to 10 minutes | Same |
| Registering again | Not possible: the username and email address stay reserved | Possible, but as a new user without the previous projects; Owners add them again |
| Name and email address in Authentik | Kept | Removed |

Deactivate when someone leaves the team or when in doubt. Delete when the person asks for their data to be erased, or for a
registration that was never approved, which has no data in Taramisu.

## Why people cannot delete their own account

Administrators approve every account ([registration flow](registration-flow.md)), so they also remove them. A self-service
deletion would skip the handover below and could leave projects without an Owner who can act. People who want their data
erased ask an administrator instead. No unenrollment flow is configured in Authentik; keep it that way.

## Steps

1. Ask the person to make another person Owner (a user, not a group) in every project where they are the only Owner. The
   members page in each project's settings shows who is Owner.
2. If access must end at once, the projects' Owners remove the person's roles; this takes effect with the next request.
   Access through Authentik groups, and otherwise all access, ends within 10 minutes of the next step.
3. In Authentik, open **Directory → Users**, select the account, and disable **Active**, or delete the account.
4. If a project is left without an Owner who can act, its members ask an operator to
   [give it a new Owner](../../../../deploy/README.md#giving-a-project-a-new-owner).
