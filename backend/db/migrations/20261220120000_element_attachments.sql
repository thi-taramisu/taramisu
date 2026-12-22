-- Modify "asset" table
ALTER TABLE "public"."asset" ADD CONSTRAINT "asset_id_project_key" UNIQUE ("id", "tara_project_id");
-- Modify "attack_path" table
ALTER TABLE "public"."attack_path" ADD CONSTRAINT "attack_path_id_project_key" UNIQUE ("id", "tara_project_id");
-- Modify "damage_scenario" table
ALTER TABLE "public"."damage_scenario" ADD CONSTRAINT "damage_scenario_id_project_key" UNIQUE ("id", "tara_project_id");
-- Modify "threat_scenario" table
ALTER TABLE "public"."threat_scenario" ADD CONSTRAINT "threat_scenario_id_project_key" UNIQUE ("id", "tara_project_id");
-- Drop index "attachment_item_definition_id_idx" from table: "attachment"
DROP INDEX "public"."attachment_item_definition_id_idx";
-- Modify "attachment" table
ALTER TABLE "public"."attachment" ADD CONSTRAINT "attachment_one_parent" CHECK (num_nonnulls(item_definition_id, asset_id, damage_scenario_id, threat_scenario_id, attack_path_id) <= 1), ADD COLUMN "asset_id" uuid NULL, ADD COLUMN "damage_scenario_id" uuid NULL, ADD COLUMN "threat_scenario_id" uuid NULL, ADD COLUMN "attack_path_id" uuid NULL, ADD COLUMN "parent_id" uuid NULL GENERATED ALWAYS AS (COALESCE(item_definition_id, asset_id, damage_scenario_id, threat_scenario_id, attack_path_id)) STORED, ADD CONSTRAINT "attachment_asset_fkey" FOREIGN KEY ("asset_id", "project_id") REFERENCES "public"."asset" ("id", "tara_project_id") ON UPDATE NO ACTION ON DELETE SET NULL, ADD CONSTRAINT "attachment_attack_path_fkey" FOREIGN KEY ("attack_path_id", "project_id") REFERENCES "public"."attack_path" ("id", "tara_project_id") ON UPDATE NO ACTION ON DELETE SET NULL, ADD CONSTRAINT "attachment_damage_scenario_fkey" FOREIGN KEY ("damage_scenario_id", "project_id") REFERENCES "public"."damage_scenario" ("id", "tara_project_id") ON UPDATE NO ACTION ON DELETE SET NULL, ADD CONSTRAINT "attachment_threat_scenario_fkey" FOREIGN KEY ("threat_scenario_id", "project_id") REFERENCES "public"."threat_scenario" ("id", "tara_project_id") ON UPDATE NO ACTION ON DELETE SET NULL;
-- Create index "attachment_parent_id_idx" to table: "attachment"
CREATE INDEX "attachment_parent_id_idx" ON "public"."attachment" ("project_id", "parent_id", "created_at", "id") WHERE (parent_id IS NOT NULL);
