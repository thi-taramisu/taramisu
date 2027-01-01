-- Modify "asset" table
ALTER TABLE "public"."asset" ADD COLUMN "excluded_properties" jsonb NOT NULL DEFAULT '{}';
