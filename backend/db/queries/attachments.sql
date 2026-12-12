-- name: CreateAttachment :one
INSERT INTO attachment (project_id, item_definition_id, asset_id, damage_scenario_id, threat_scenario_id, attack_path_id,
                        file_name, content_type, size_bytes, sha256, s3_object_key, uploaded_by, delete_pending)
VALUES (sqlc.arg(project_id), sqlc.narg(item_definition_id), sqlc.narg(asset_id), sqlc.narg(damage_scenario_id),
        sqlc.narg(threat_scenario_id), sqlc.narg(attack_path_id), sqlc.arg(file_name), sqlc.arg(content_type),
        sqlc.arg(size_bytes), sqlc.arg(sha256), sqlc.arg(s3_object_key), sqlc.arg(uploaded_by), true)
RETURNING *;

-- name: CompleteAttachmentUpload :one
UPDATE attachment SET delete_pending = false
WHERE id = $1 AND project_id = $2 AND delete_pending
  AND created_at > now() - interval '10 minutes'
RETURNING *;

-- name: ListAttachments :many
SELECT * FROM attachment
WHERE project_id = sqlc.arg(project_id)
  AND parent_id IS NOT DISTINCT FROM sqlc.narg(parent_id)::uuid
  AND NOT delete_pending
ORDER BY created_at, id LIMIT sqlc.arg('limit') OFFSET sqlc.arg('offset');

-- name: GetAttachment :one
SELECT * FROM attachment
WHERE project_id = sqlc.arg(project_id) AND id = sqlc.arg(id)
  AND parent_id IS NOT DISTINCT FROM sqlc.narg(parent_id)::uuid;

-- name: DeleteAttachment :exec
DELETE FROM attachment WHERE id = $1 AND (delete_pending OR project_id IS NULL);

-- name: MarkAttachmentDeleting :execrows
UPDATE attachment SET delete_pending = true
WHERE project_id = sqlc.arg(project_id) AND id = sqlc.arg(id)
  AND parent_id IS NOT DISTINCT FROM sqlc.narg(parent_id)::uuid;

-- name: ListPendingAttachmentDeletions :many
SELECT * FROM attachment WHERE (delete_pending OR project_id IS NULL) AND created_at < now() - interval '10 minutes' AND id > $1 ORDER BY id LIMIT 100;

-- Projects of elements with attachments; item definitions and threat scenarios are in project_access.sql.

-- name: ProjectIDForAsset :one
SELECT tara_project_id FROM asset WHERE id = $1;

-- name: ProjectIDForDamageScenario :one
SELECT tara_project_id FROM damage_scenario WHERE id = $1;

-- name: ProjectIDForAttackPath :one
SELECT tara_project_id FROM attack_path WHERE id = $1;
