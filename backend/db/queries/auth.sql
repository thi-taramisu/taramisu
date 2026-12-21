-- The internal ID of a token subject, created on first use. A known subject is only read, so that
-- resolving it on every request costs no write.
-- name: UpsertIAMUser :one
WITH found AS (
    SELECT id FROM iam_user WHERE external_iam_sub = sqlc.arg(subject)::text
), created AS (
    INSERT INTO iam_user (external_iam_sub)
    SELECT sqlc.arg(subject)::text WHERE NOT EXISTS (SELECT 1 FROM found)
    ON CONFLICT (external_iam_sub)
    DO UPDATE SET external_iam_sub = EXCLUDED.external_iam_sub
    RETURNING id
)
SELECT id::text FROM found
UNION ALL
SELECT id::text FROM created;

-- Whether an internal user ID exists; for changes whose actor is not taken from a token.
-- name: IAMUserExists :one
SELECT EXISTS (SELECT 1 FROM iam_user WHERE id = $1);
