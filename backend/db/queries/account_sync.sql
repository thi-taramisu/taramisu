-- Account sync: removes users whose Authentik account was deleted
-- (docs/internal/architecture/iam/project-roles.md#deleted-accounts). present is the list of every
-- Authentik account's token subject, active or not.

-- Lets one replica at a time sync accounts; released when the transaction ends.
-- name: TryAccountSyncLock :one
SELECT pg_try_advisory_xact_lock(475001);

-- How many of the known users Authentik still lists; the sync refuses a list that has none of them.
-- name: CountPresentIAMUsers :one
SELECT count(*) FILTER (WHERE external_iam_sub = ANY(sqlc.arg(present)::text[]))::bigint AS present,
       count(*)::bigint AS total
FROM iam_user;

-- Users that were already missing before cutoff and are still missing: their account was deleted.
-- name: ListDeletedIAMUsers :many
SELECT id FROM iam_user
WHERE missing_since <= sqlc.arg(cutoff)::timestamptz AND NOT (external_iam_sub = ANY(sqlc.arg(present)::text[]))
ORDER BY id;

-- Projects in which one of these users has the Owner role, including projects marked as deleted.
-- name: ListProjectsOwnedByUsers :many
SELECT DISTINCT tara_project_id FROM project_role_assignment
WHERE user_id = ANY(sqlc.arg(user_ids)::uuid[]) AND project_role = 'OWNER'
ORDER BY tara_project_id;

-- Of these projects, those without any user Owner.
-- name: ListProjectsWithoutUserOwner :many
SELECT p.id FROM tara_project p
WHERE p.id = ANY(sqlc.arg(project_ids)::uuid[]) AND NOT EXISTS (
    SELECT 1 FROM project_role_assignment a
    WHERE a.tara_project_id = p.id AND a.user_id IS NOT NULL AND a.project_role = 'OWNER')
ORDER BY p.id;

-- Deletes the users. Their role assignments and favourites are deleted with them; their files stay,
-- without an uploader.
-- name: DeleteIAMUsers :execrows
DELETE FROM iam_user WHERE id = ANY(sqlc.arg(user_ids)::uuid[]);

-- Notes the users that Authentik no longer lists, for the next run to confirm.
-- name: MarkMissingIAMUsers :execrows
UPDATE iam_user SET missing_since = now()
WHERE missing_since IS NULL AND NOT (external_iam_sub = ANY(sqlc.arg(present)::text[]));

-- Forgets the mark of users that Authentik lists again, for example after a temporary gap in the list.
-- name: ClearPresentIAMUsers :execrows
UPDATE iam_user SET missing_since = NULL
WHERE missing_since IS NOT NULL AND external_iam_sub = ANY(sqlc.arg(present)::text[]);

-- Groups: present is the list of every Authentik group's ID. Deleting a group also deletes its role
-- assignments. Group Owners do not count as Owners, so no project loses its Owner this way.

-- How many of the known groups Authentik still lists; the sync leaves groups alone if it lists none.
-- name: CountPresentIAMGroups :one
SELECT count(*) FILTER (WHERE external_iam_group_id = ANY(sqlc.arg(present)::text[]))::bigint AS present,
       count(*)::bigint AS total
FROM iam_group;

-- Groups that were already missing before cutoff and are still missing: they were deleted.
-- name: ListDeletedIAMGroups :many
SELECT id FROM iam_group
WHERE missing_since <= sqlc.arg(cutoff)::timestamptz AND NOT (external_iam_group_id = ANY(sqlc.arg(present)::text[]))
ORDER BY id;

-- name: DeleteIAMGroups :execrows
DELETE FROM iam_group WHERE id = ANY(sqlc.arg(group_ids)::uuid[]);

-- name: MarkMissingIAMGroups :execrows
UPDATE iam_group SET missing_since = now()
WHERE missing_since IS NULL AND NOT (external_iam_group_id = ANY(sqlc.arg(present)::text[]));

-- name: ClearPresentIAMGroups :execrows
UPDATE iam_group SET missing_since = NULL
WHERE missing_since IS NOT NULL AND external_iam_group_id = ANY(sqlc.arg(present)::text[]);
