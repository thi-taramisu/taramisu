-- Queries of the risk calculation (Store.RecalculateRisks, docs/internal/dev-workflow/risk-api.md).

-- Serializes the changes of what the risk values of an item are calculated from, until the transaction ends.
-- Every handler that changes an impact rating, a feasibility rating, an attack path, a damage scenario, or a
-- link of a threat scenario takes it first: a change then reads the links and ratings that an earlier change
-- committed, so no recalculation misses a link or a rating that is being added at the same time.
-- name: LockRiskInputs :exec
SELECT pg_advisory_xact_lock(hashtextextended('risk_calculation:' || sqlc.arg(item_definition_id)::uuid::text, 0));

-- The same lock, for a change of a treatment decision of the threat scenario: a decision that refers to a risk
-- value must not be written while a recalculation removes that risk value.
-- name: LockRiskInputsOfThreatScenario :exec
SELECT pg_advisory_xact_lock(hashtextextended('risk_calculation:' || t.item_definition_id::text, 0))
FROM threat_scenario t WHERE t.id = sqlc.arg(threat_scenario_id);

-- The threat scenarios whose risk values depend on a damage scenario (through its impact ratings) or
-- on an attack path (through its feasibility rating). Pass the one that changed; the other stays NULL.
-- name: ThreatScenariosAffectedByRiskInputs :many
SELECT threat_scenario_id FROM threat_damage_link WHERE damage_scenario_id = sqlc.narg(damage_scenario_id)
UNION
SELECT threat_scenario_id FROM threat_attack_path_link WHERE attack_path_id = sqlc.narg(attack_path_id)
ORDER BY threat_scenario_id;

-- The attack paths linked to the threat scenarios with their feasibility (NULL while not rated), in
-- display order: on equal feasibility, the first one decides.
-- name: ListThreatScenarioAttackPathRatings :many
SELECT l.threat_scenario_id, p.id AS attack_path_id, p.display_number, p.is_partial_early_stage, r.feasibility_rating
FROM threat_attack_path_link l
JOIN attack_path p ON p.id = l.attack_path_id
LEFT JOIN attack_feasibility_rating r ON r.attack_path_id = p.id
WHERE l.threat_scenario_id = ANY(sqlc.arg(threat_scenario_ids)::uuid[])
ORDER BY l.threat_scenario_id, p.display_number, p.id;

-- The rated impact ratings of the damage scenarios linked to the threat scenarios. Impact ratings
-- without a value or omitted per PM-15-07 get no risk value.
-- name: ListThreatScenarioRatedImpacts :many
SELECT l.threat_scenario_id, r.id AS impact_rating_id, r.rating_value
FROM threat_damage_link l
JOIN impact_rating r ON r.damage_scenario_id = l.damage_scenario_id
WHERE l.threat_scenario_id = ANY(sqlc.arg(threat_scenario_ids)::uuid[])
    AND r.rating_value IS NOT NULL AND r.rating_value <> 'OMITTED'
ORDER BY l.threat_scenario_id, r.id;

-- name: ListRiskValuesOfThreatScenarios :many
SELECT * FROM risk_value WHERE threat_scenario_id = ANY(sqlc.arg(threat_scenario_ids)::uuid[]) ORDER BY id;

-- Stores the calculated risk values. An existing one keeps its ID, which treatment decisions refer
-- to, and its version as long as its score stays the same.
-- name: UpsertCalculatedRiskValues :exec
INSERT INTO risk_value (threat_scenario_id, impact_rating_id, risk_score, determination_method)
-- Unnest in the select list pairs the arrays element by element (they have the same length).
SELECT calculated.threat_scenario_id, calculated.impact_rating_id, calculated.risk_score, 'RISK_MATRIX'
FROM (SELECT unnest(sqlc.arg(threat_scenario_ids)::uuid[]) AS threat_scenario_id,
    unnest(sqlc.arg(impact_rating_ids)::uuid[]) AS impact_rating_id,
    unnest(sqlc.arg(risk_scores)::integer[]) AS risk_score) AS calculated
ON CONFLICT (threat_scenario_id, impact_rating_id) DO UPDATE SET
    version = risk_value.version + 1,
    risk_score = EXCLUDED.risk_score,
    determination_method = EXCLUDED.determination_method
WHERE (risk_value.risk_score, risk_value.determination_method)
    IS DISTINCT FROM (EXCLUDED.risk_score, EXCLUDED.determination_method);

-- Clears the reference of the treatment decisions to risk values that are about to be removed: the given
-- ones, those of an impact rating, or those of a damage scenario's impact ratings. The decisions stay with
-- their threat scenario; their version rises, and the caller records the change. Returns each decision as
-- it is now, with the risk value it referred to.
-- name: ReleaseRiskValueReferences :many
UPDATE risk_treatment_decision d
SET version = d.version + 1, risk_value_id = NULL
FROM risk_value v
WHERE d.risk_value_id = v.id AND (
    v.id = ANY(sqlc.narg(risk_value_ids)::uuid[])
    OR v.impact_rating_id = sqlc.narg(impact_rating_id)
    OR v.impact_rating_id IN (SELECT r.id FROM impact_rating r WHERE r.damage_scenario_id = sqlc.narg(damage_scenario_id)))
RETURNING d.id, d.threat_scenario_id, d.risk_value_id, d.treatment_option, d.decision_rationale, d.is_cybersecurity_claim,
    d.version, v.id AS released_risk_value_id;

-- name: DeleteRiskValues :exec
DELETE FROM risk_value WHERE id = ANY(sqlc.arg(ids)::uuid[]);
