-- The backend calculates the aggregated attack feasibility and the highest risk value of a threat scenario
-- when they are read (#360).
ALTER TABLE "public"."threat_scenario" DROP CONSTRAINT "threat_scenario_max_risk_score_check", DROP COLUMN "aggregated_attack_feasibility", DROP COLUMN "max_risk_score";
-- A recalculation removes risk values that no longer apply; decisions keep their threat scenario and only
-- lose the reference. Written by hand: Atlas drops the column list of SET NULL, which would also clear
-- the NOT NULL threat_scenario_id.
ALTER TABLE "public"."risk_treatment_decision" DROP CONSTRAINT "risk_treatment_decision_risk_threat_fk", ADD CONSTRAINT "risk_treatment_decision_risk_threat_fk" FOREIGN KEY ("risk_value_id", "threat_scenario_id") REFERENCES "public"."risk_value" ("id", "threat_scenario_id") ON UPDATE NO ACTION ON DELETE SET NULL ("risk_value_id");
