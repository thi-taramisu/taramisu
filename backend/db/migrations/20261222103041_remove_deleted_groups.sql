-- Modify "iam_group" table
ALTER TABLE "public"."iam_group" ADD COLUMN "missing_since" timestamptz NULL;
