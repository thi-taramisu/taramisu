-- Records an upload before its object is written, so that cleanup finds the object if the upload
-- does not finish.
-- name: CreateProjectTitleImageUpload :one
INSERT INTO project_title_image (id, content_type, size_bytes, sha256)
VALUES (sqlc.arg(id), sqlc.arg(content_type), sqlc.arg(size_bytes), sqlc.arg(sha256))
RETURNING *;

-- Publishes an uploaded image as the project's title image. Returns no row if the project is gone
-- or the upload is older than the grace period, after which cleanup may delete its object.
-- name: ReplaceProjectTitleImage :one
WITH locked AS (
    SELECT p.id FROM tara_project p WHERE p.id = sqlc.arg(project_id) AND p.deleted_at IS NULL FOR UPDATE
), image AS (
    UPDATE project_title_image AS upload SET pending = false
    WHERE upload.id = sqlc.arg(id) AND upload.pending AND upload.created_at > now() - interval '10 minutes'
      AND EXISTS (SELECT 1 FROM locked)
    RETURNING upload.*
), changed AS (
    UPDATE tara_project SET version = tara_project.version + 1, title_image_id = image.id FROM image
    WHERE tara_project.id = sqlc.arg(project_id) RETURNING title_image_id
)
SELECT image.* FROM image JOIN changed ON changed.title_image_id = image.id;

-- name: GetProjectTitleImage :one
SELECT image.* FROM project_title_image image
JOIN tara_project p ON p.title_image_id = image.id WHERE p.id = $1;

-- Removing an image that is not there changes nothing, so it keeps the version.
-- name: ClearProjectTitleImage :execrows
UPDATE tara_project SET version = tara_project.version + 1, title_image_id = NULL
WHERE id = $1 AND title_image_id IS NOT NULL;

-- Images no project refers to: replaced, removed, or of deleted projects, and uploads that did not
-- finish within the grace period.
-- name: ListOrphanedProjectTitleImages :many
SELECT image.* FROM project_title_image image
WHERE NOT EXISTS (SELECT 1 FROM tara_project p WHERE p.title_image_id = image.id)
AND (NOT image.pending OR image.created_at < now() - interval '10 minutes')
AND image.id > $1 ORDER BY image.id LIMIT 100;

-- name: DeleteOrphanedProjectTitleImage :exec
DELETE FROM project_title_image image WHERE image.id = $1
AND NOT EXISTS (SELECT 1 FROM tara_project p WHERE p.title_image_id = image.id)
AND (NOT image.pending OR image.created_at < now() - interval '10 minutes');
