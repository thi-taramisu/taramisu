-- Modify "attachment" table
ALTER TABLE "public"."attachment" ADD COLUMN "item_definition_id" uuid NULL, ADD CONSTRAINT "attachment_item_definition_fkey" FOREIGN KEY ("item_definition_id", "project_id") REFERENCES "public"."item_definition" ("id", "tara_project_id") ON UPDATE NO ACTION ON DELETE SET NULL;
-- Create index "attachment_item_definition_id_idx" to table: "attachment"
CREATE INDEX "attachment_item_definition_id_idx" ON "public"."attachment" ("project_id", "item_definition_id", "created_at", "id") WHERE (item_definition_id IS NOT NULL);
