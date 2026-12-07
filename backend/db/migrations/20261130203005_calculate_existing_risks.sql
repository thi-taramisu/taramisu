-- Calculates the risk values of all existing threat scenarios once, as Store.RecalculateRisks does after every
-- change (#360): risk values typed in by clients before are corrected, missing ones are added, and those that do
-- not follow from the ratings and links are removed. Treatment decisions that referred to a removed one lose the
-- reference and get a new version. TestCalculateExistingRisksMatchesRecalculation checks that this SQL gives the
-- same risk values as the Go calculation (internal/db/risk_calculation.go); it runs this file again, so the file
-- must stay repeatable and contain only these statements.
CREATE TEMPORARY TABLE calculated_risk AS
WITH feasibility AS (
    -- attack_feasibility is declared from HIGH to VERY_LOW, so min() is the most feasible rated linked path.
    SELECT l.threat_scenario_id, min(r.feasibility_rating) AS rating
    FROM threat_attack_path_link l
    JOIN attack_feasibility_rating r ON r.attack_path_id = l.attack_path_id
    WHERE r.feasibility_rating IS NOT NULL
    GROUP BY l.threat_scenario_id
)
SELECT l.threat_scenario_id, i.id AS impact_rating_id,
    CASE i.rating_value
        WHEN 'SEVERE' THEN CASE f.rating WHEN 'HIGH' THEN 5 WHEN 'MEDIUM' THEN 4 WHEN 'LOW' THEN 3 ELSE 2 END
        WHEN 'MAJOR' THEN CASE f.rating WHEN 'HIGH' THEN 4 WHEN 'MEDIUM' THEN 3 WHEN 'LOW' THEN 2 ELSE 1 END
        WHEN 'MODERATE' THEN CASE f.rating WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 WHEN 'LOW' THEN 2 ELSE 1 END
        ELSE 1
    END AS risk_score
FROM threat_damage_link l
JOIN impact_rating i ON i.damage_scenario_id = l.damage_scenario_id
JOIN feasibility f ON f.threat_scenario_id = l.threat_scenario_id
WHERE i.rating_value IN ('SEVERE', 'MAJOR', 'MODERATE', 'NEGLIGIBLE');

UPDATE risk_treatment_decision d SET version = d.version + 1, risk_value_id = NULL
FROM risk_value v
WHERE d.risk_value_id = v.id AND NOT EXISTS (
    SELECT 1 FROM calculated_risk c WHERE c.threat_scenario_id = v.threat_scenario_id AND c.impact_rating_id = v.impact_rating_id);

DELETE FROM risk_value v WHERE NOT EXISTS (
    SELECT 1 FROM calculated_risk c WHERE c.threat_scenario_id = v.threat_scenario_id AND c.impact_rating_id = v.impact_rating_id);

INSERT INTO risk_value (threat_scenario_id, impact_rating_id, risk_score, determination_method)
SELECT threat_scenario_id, impact_rating_id, risk_score, 'RISK_MATRIX' FROM calculated_risk
ON CONFLICT (threat_scenario_id, impact_rating_id) DO UPDATE SET
    version = risk_value.version + 1,
    risk_score = EXCLUDED.risk_score,
    determination_method = EXCLUDED.determination_method
WHERE (risk_value.risk_score, risk_value.determination_method)
    IS DISTINCT FROM (EXCLUDED.risk_score, EXCLUDED.determination_method);

DROP TABLE calculated_risk;
