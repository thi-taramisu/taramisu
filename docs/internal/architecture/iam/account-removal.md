# Removing a person

Status: agreed for [#474](https://github.com/thi-taramisu/taramisu/issues/474); Taramisu's part is implemented in [#475](https://github.com/thi-taramisu/taramisu/issues/475).

## TL;DR

- When a person leaves, an Authentik administrator **deletes** their account. Taramisu then removes the person's project
  roles and favourites on its own within about two hours ([deleted accounts](project-roles.md#deleted-accounts)).
- People cannot delete their own account; they ask an administrator.
- Before the account is deleted, the person hands over the Owner role in projects where they are the only user Owner.
- Access ends at the latest 10 minutes after the account is deleted. Owners can end direct access at once by removing the
  person's project roles; access through Authentik groups cannot end sooner. Where the person is the only user Owner, their
  role can only be removed after someone else became Owner, by handover or by an operator.

## Delete or deactivate

| | Delete | Deactivate |
| --- | --- | --- |
| When | When someone leaves | Only for a while, when it is unclear whether the person returns |
| Undo | Not possible | Reactivating restores sign-in; project roles and group memberships are kept unless someone removed them |
| Sign-in and token renewal | End at once; access tokens already issued stay valid for up to 10 minutes | Same |
| Data in Taramisu | Roles and favourites removed within about two hours; uploaded files stay without an uploader | Kept |
| Name and email address in Authentik | Removed from the directory; Authentik's event log keeps the username and email address until its events expire (one year by default) | Kept |
| Registering again | Possible, but as a new user without the previous projects; Owners add them again | Not possible: the username and email address stay reserved |

A deactivated account looks like a registration awaiting approval; note in the account why it was deactivated, so that it is
not approved by mistake. A deactivated person cannot sign in to hand over the Owner role, and meanwhile projects where they
are the only user Owner have no Owner who can act. So ask for the handover before deactivating, if the person is reachable.

Delete the account once it is clear the person does not return. If they still are the only user Owner of a project, first
reactivate the account briefly so that they can hand over, or have an operator [give the project a new Owner](../../../../deploy/README.md#giving-a-project-a-new-owner).
Taramisu then follows as for any deleted account.

## Why people cannot delete their own account

Administrators approve every account ([registration flow](registration-flow.md)), so they also remove them. A self-service
deletion would skip the handover below and could leave projects without an Owner who can act. People who want their
account deleted ask an administrator instead. No unenrollment flow is configured in Authentik; keep it that way.

## Steps

1. Ask the person to make another user (not a group) Owner in every project where they are the only user Owner. The members
   page in each project's settings shows who is Owner. If the person cannot or does not hand over, an operator
   [gives those projects a new Owner](../../../../deploy/README.md#giving-a-project-a-new-owner).
2. If access must end at once, the projects' Owners remove the person's roles; this takes effect with the next request.
   Removing the only user Owner is refused, so in those projects this works only after step 1. Otherwise, and for access
   through Authentik groups, access ends within 10 minutes of the next step.
3. In Authentik, open **Directory → Users**, select the account, and delete it.
4. Taramisu removes the person's roles and favourites within about two hours. If a project is left without an Owner, the
   API logs a warning, and an operator [gives it a new Owner](../../../../deploy/README.md#giving-a-project-a-new-owner).
