-- Create the project and make its creator the first Owner in one statement,
-- so a project never exists without an Owner.
-- name: CreateTaraProject :one
WITH project AS (
    INSERT INTO tara_project (name, description, default_rating_method)
    VALUES (sqlc.arg(name), sqlc.narg(description), sqlc.narg(default_rating_method))
    RETURNING *
), owner AS (
    INSERT INTO project_role_assignment (tara_project_id, user_id, project_role)
    SELECT id, sqlc.arg(owner_id), 'OWNER' FROM project
)
SELECT id, name, description, archived_at, default_rating_method, created_at, version FROM project;

-- name: GetTaraProject :one
SELECT * FROM tara_project WHERE id = $1 AND deleted_at IS NULL;

-- The project before a settings change, locked until the transaction ends (see LockTaraProject).
-- name: GetTaraProjectForUpdate :one
SELECT * FROM tara_project WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE;

-- List only projects the caller has a role in, with the caller's highest role and favourite flag.
-- Projects marked as deleted are left out. only_favorites restricts the list to the caller's favourites.
-- name: ListTaraProjects :many
WITH visible AS (
SELECT p.id, p.name, p.description, p.archived_at, p.default_rating_method, p.created_at, p.version, max(a.project_role)::project_role AS role,
    bool_or(f.user_id IS NOT NULL)::boolean AS is_favorite
FROM tara_project p
JOIN project_role_assignment a ON a.tara_project_id = p.id
LEFT JOIN iam_group g ON g.id = a.group_id
LEFT JOIN project_favorite f ON f.tara_project_id = p.id AND f.user_id = sqlc.arg(user_id)
WHERE p.deleted_at IS NULL
  AND (a.user_id = sqlc.arg(user_id) OR g.external_iam_group_id = ANY(sqlc.arg(group_ids)::text[]))
  AND (sqlc.narg('archived')::boolean IS NULL OR (p.archived_at IS NOT NULL) = sqlc.narg('archived')::boolean)
GROUP BY p.id
HAVING NOT sqlc.arg(only_favorites)::boolean OR bool_or(f.user_id IS NOT NULL)
)
SELECT p.*,
    GREATEST(p.created_at, (SELECT max(e.occurred_at) FROM audit_event e WHERE e.tara_project_id = p.id))::timestamptz AS updated_at,
    (SELECT count(*) FROM item_definition i WHERE i.tara_project_id = p.id) AS items,
    (SELECT count(*) FROM asset a WHERE a.tara_project_id = p.id) AS assets,
    (SELECT count(DISTINCT a.item_definition_id) FROM asset a WHERE a.tara_project_id = p.id) AS items_with_assets,
    (SELECT count(*) FROM damage_scenario d WHERE d.tara_project_id = p.id) AS damages,
    (SELECT count(DISTINCT a.id) FROM asset a
     JOIN asset_cybersecurity_property c ON c.asset_id = a.id
     JOIN damage_scenario_asset_property l ON l.asset_cybersecurity_property_id = c.id
     WHERE a.tara_project_id = p.id) AS assets_with_damage,
    (SELECT count(*) FROM threat_scenario t WHERE t.tara_project_id = p.id) AS threats,
    (SELECT count(DISTINCT d.id) FROM damage_scenario d
     JOIN threat_damage_link l ON l.damage_scenario_id = d.id
     WHERE d.tara_project_id = p.id) AS damages_with_threats,
    (SELECT count(*) FROM attack_path a WHERE a.tara_project_id = p.id) AS paths,
    (SELECT count(DISTINCT t.id) FROM threat_scenario t
     JOIN threat_attack_path_link l ON l.threat_scenario_id = t.id
     WHERE t.tara_project_id = p.id) AS threats_with_paths,
    risks.unrated, risks.highest_risk, risks.risk_counts
FROM visible p
CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE score IS NULL) AS unrated,
        coalesce(max(score), 0)::integer AS highest_risk,
        ARRAY[count(*) FILTER (WHERE score = 1), count(*) FILTER (WHERE score = 2),
              count(*) FILTER (WHERE score = 3), count(*) FILTER (WHERE score = 4),
              count(*) FILTER (WHERE score = 5)]::bigint[] AS risk_counts
    FROM (
        SELECT max(r.risk_score) AS score
        FROM threat_scenario t LEFT JOIN risk_value r ON r.threat_scenario_id = t.id
        WHERE t.tara_project_id = p.id
        GROUP BY t.id
    ) AS threat_scores
) AS risks
ORDER BY p.created_at DESC, p.id;

-- name: ReplaceTaraProject :one
UPDATE tara_project SET version = tara_project.version + 1, name = $2, description = $3, default_rating_method = sqlc.narg(default_rating_method) WHERE id = $1 RETURNING *;

-- name: UpdateTaraProject :one
UPDATE tara_project
SET version = tara_project.version + 1, name = COALESCE(sqlc.narg('name'), name),
    description = CASE WHEN sqlc.arg('set_description')::boolean THEN sqlc.narg('description')::text ELSE description END,
    default_rating_method = CASE WHEN sqlc.arg('set_default_rating_method')::boolean THEN sqlc.narg('default_rating_method')::text ELSE default_rating_method END
WHERE id = @id
RETURNING *;

-- Marks the project as deleted: it is hidden from everyone at once and deleted for good after the
-- grace period (PurgeDeletedTaraProjects). Returns the project's name for the audit history; no row
-- if it does not exist or is already marked (the Store's lock on the project finds that first).
-- name: MarkTaraProjectDeleted :one
UPDATE tara_project SET version = tara_project.version + 1, deleted_at = now() WHERE id = $1 AND deleted_at IS NULL
RETURNING id, name;

-- name: ArchiveTaraProject :one
UPDATE tara_project SET version = tara_project.version + 1, archived_at = COALESCE(archived_at, now()) WHERE id = $1 RETURNING *;

-- name: UnarchiveTaraProject :one
UPDATE tara_project SET version = tara_project.version + 1, archived_at = NULL WHERE id = $1 RETURNING *;

-- Takes the mark back; no row if the project does not exist or is not marked as deleted.
-- name: RestoreTaraProject :one
UPDATE tara_project SET version = tara_project.version + 1, deleted_at = NULL WHERE id = $1 AND deleted_at IS NOT NULL
RETURNING id, name;

-- The projects that were marked as deleted before the cutoff, oldest first.
-- name: ListPurgeableTaraProjects :many
SELECT id FROM tara_project WHERE deleted_at < sqlc.arg(cutoff)::timestamptz ORDER BY deleted_at;

-- Lets one replica at a time delete projects for good; released when the transaction ends.
-- name: TryProjectPurgeLock :one
SELECT pg_try_advisory_xact_lock(236001);

-- Deletes one project that was marked as deleted before the cutoff, with all its content
-- (ON DELETE CASCADE). No row if it was restored in the meantime.
-- name: PurgeDeletedTaraProject :one
DELETE FROM tara_project WHERE id = sqlc.arg(id) AND deleted_at < sqlc.arg(cutoff)::timestamptz
RETURNING id;
