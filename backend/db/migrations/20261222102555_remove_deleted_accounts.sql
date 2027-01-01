-- Modify "iam_user" table
ALTER TABLE "public"."iam_user" ADD COLUMN "missing_since" timestamptz NULL;
-- Modify "attachment" table
ALTER TABLE "public"."attachment" DROP CONSTRAINT "attachment_uploaded_by_fkey", ALTER COLUMN "uploaded_by" DROP NOT NULL, ADD CONSTRAINT "attachment_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "public"."iam_user" ("id") ON UPDATE NO ACTION ON DELETE SET NULL;
