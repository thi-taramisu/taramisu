-- name: ListRiskValues :many
SELECT * FROM risk_value
WHERE risk_value.threat_scenario_id = sqlc.arg(threat_scenario_id)
ORDER BY id LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: GetRiskValue :one
SELECT * FROM risk_value
WHERE risk_value.threat_scenario_id = sqlc.arg(threat_scenario_id)
  AND risk_value.id = sqlc.arg(id);
