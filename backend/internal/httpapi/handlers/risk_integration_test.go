package handlers_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

func TestRiskPostgresLifecycle(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := tx.Rollback(ctx); err != nil && !errors.Is(err, pgx.ErrTxClosed) {
			t.Error(err)
		}
	}()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	const item = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
	const otherItem = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
	const otherThreat = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
	const otherImpact = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
	const damage = "ffffffff-ffff-4fff-8fff-ffffffffffff"
	const otherDamage = "99999999-9999-4999-8999-999999999999"
	queries := db.NewStore(tx)
	fixture := authtest.NewFixture(t, queries)
	a := &riskAPI{handler: httpapi.New(queries, fixture.Manager), token: "Bearer " + fixture.Token(t, nil)}
	createdProject := a.call("POST", "/api/v1/projects", `{"name":"Risk test"}`)
	var projectBody handlers.TaraProjectBody
	if createdProject.Code != 201 || json.Unmarshal(createdProject.Body.Bytes(), &projectBody) != nil {
		t.Fatalf("create project: %d %s", createdProject.Code, createdProject.Body)
	}
	project := projectBody.ID
	// Fixed IDs, so the display numbers are set here too. Like every insert that bypasses the create
	// queries, it raises the counters to the highest number (docs/internal/architecture/data-model.md#27-display-ids).
	exec(`INSERT INTO item_definition(id,tara_project_id,display_number,name,scope_type) VALUES($1,$3,1,'First','ITEM'),($2,$3,2,'Other','ITEM')`, item, otherItem, project)
	exec(`INSERT INTO threat_scenario(id,item_definition_id,tara_project_id,display_number,title) VALUES($1,$2,$5,1,'Threat'),($3,$4,$5,2,'Other threat')`, riskThreat, item, otherThreat, otherItem, project)
	exec(`INSERT INTO damage_scenario(id,item_definition_id,tara_project_id,display_number,title) VALUES($1,$2,$5,1,'Damage'),($3,$4,$5,2,'Other damage')`, damage, item, otherDamage, otherItem, project)
	const attackPath = "abababab-abab-4bab-8bab-abababababab"
	exec(`INSERT INTO attack_path(id,item_definition_id,tara_project_id,display_number,title,initial_rating_method) VALUES($1,$2,$3,1,'Path','ATTACK_VECTOR')`, attackPath, item, project)
	exec(`INSERT INTO display_id_counter(tara_project_id,element_type,last_number) VALUES($1,'ITEM',2),($1,'THREAT_SCENARIO',2),($1,'DAMAGE_SCENARIO',2),($1,'ATTACK_PATH',1)`, project)
	exec(`INSERT INTO impact_rating(id,damage_scenario_id,impact_category,rating_value) VALUES($1,$2,'SAFETY','MAJOR'),($3,$4,'SAFETY','SEVERE')`, riskImpact, damage, otherImpact, otherDamage)
	exec(`INSERT INTO attack_feasibility_rating(attack_path_id,rating_method,attack_vector,feasibility_rating) VALUES($1,'ATTACK_VECTOR','ADJACENT','MEDIUM')`, attackPath)
	call := func(method, path, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		exec("SAVEPOINT risk_request")
		w := a.call(method, path, body)
		if w.Code >= 400 {
			exec("ROLLBACK TO SAVEPOINT risk_request")
		}
		exec("RELEASE SAVEPOINT risk_request")
		if w.Code != want {
			t.Fatalf("%s %s %s: got %d, want %d: %s", method, path, body, w.Code, want, w.Body)
		}
		return w
	}
	readValue := func(w *httptest.ResponseRecorder) handlers.RiskValue {
		t.Helper()
		var out handlers.RiskValue
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	readDecision := func(w *httptest.ResponseRecorder) handlers.RiskTreatmentDecision {
		t.Helper()
		var out handlers.RiskTreatmentDecision
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	values := riskPrefix + "/risk-values"
	decisions := riskPrefix + "/risk-treatment-decisions"
	empty := call("GET", values, "", 200)
	if strings.TrimSpace(empty.Body.String()) != "[]" {
		t.Fatalf("empty list: %s", empty.Body)
	}
	// The risk value is calculated once the damage scenario and the rated attack path are linked.
	exec(`INSERT INTO threat_damage_link(threat_scenario_id,damage_scenario_id) VALUES($1,$2)`, riskThreat, damage)
	exec(`INSERT INTO threat_attack_path_link(threat_scenario_id,attack_path_id) VALUES($1,$2)`, riskThreat, attackPath)
	if _, err := queries.RecalculateRisks(ctx, []pgtype.UUID{riskTestUUID(riskThreat)}); err != nil {
		t.Fatal(err)
	}
	var listed []handlers.RiskValue
	w := call("GET", values+"?limit=1&offset=0", "", 200)
	if json.Unmarshal(w.Body.Bytes(), &listed) != nil || len(listed) != 1 {
		t.Fatalf("pagination: %s", w.Body)
	}
	value := listed[0]
	path := values + "/" + value.ID
	// MAJOR impact and MEDIUM feasibility give 3 in the risk matrix.
	if value.ThreatScenarioID != riskThreat || value.ImpactRatingID != riskImpact || value.RiskScore != 3 || value.DeterminationMethod != db.RiskDeterminationMethodRISKMATRIX {
		t.Fatalf("calculated risk: %+v", value)
	}
	if got := readValue(call("GET", path, "", 200)); got != value {
		t.Fatalf("get = %+v, want %+v", got, value)
	}
	call("GET", "/api/v1/threat-scenarios/"+otherThreat+"/risk-values/"+value.ID, "", 404)
	for _, method := range []string{"PUT", "PATCH", "DELETE"} {
		call(method, path, `{"risk_score":5}`, 405)
	}
	if got := call("GET", values+"?limit=1&offset=1", "", 200); strings.TrimSpace(got.Body.String()) != "[]" {
		t.Fatal("offset ignored")
	}
	decision := readDecision(call("POST", decisions, `{"risk_value_id":"`+value.ID+`","treatment_option":"RETAINING","is_cybersecurity_claim":true,"decision_rationale":"Accepted"}`, 201))
	dpath := decisions + "/" + decision.ID
	decision = readDecision(call("GET", dpath, "", 200))
	if decision.RiskValueID == nil || *decision.RiskValueID != value.ID || !decision.IsCybersecurityClaim {
		t.Fatal("decision fields not persisted")
	}
	call("PATCH", dpath, `{"is_cybersecurity_claim":false}`, 422)
	call("POST", decisions, `{"treatment_option":"SHARING"}`, 422)
	foreignDecision := `{"risk_value_id":"` + value.ID + `","treatment_option":"REDUCING"}`
	otherDecisions := "/api/v1/threat-scenarios/" + otherThreat + "/risk-treatment-decisions"
	call("POST", otherDecisions, foreignDecision, 404)
	other := readDecision(call("POST", otherDecisions, treatmentJSON, 201))
	call("PUT", otherDecisions+"/"+other.ID, foreignDecision, 404)
	call("PATCH", otherDecisions+"/"+other.ID, `{"risk_value_id":"`+value.ID+`"}`, 404)
	call("GET", otherDecisions+"/"+decision.ID, "", 404)
	decision = readDecision(call("PATCH", dpath, `{"treatment_option":"REDUCING","is_cybersecurity_claim":false,"risk_value_id":null,"decision_rationale":null}`, 200))
	if decision.RiskValueID != nil || decision.DecisionRationale != nil || decision.IsCybersecurityClaim {
		t.Fatal("nullable PATCH or false ignored")
	}
	decision = readDecision(call("PATCH", dpath, `{"risk_value_id":"`+value.ID+`","decision_rationale":"New rationale"}`, 200))
	if decision.RiskValueID == nil || decision.DecisionRationale == nil || decision.TreatmentOption != db.RiskTreatmentOptionREDUCING {
		t.Fatal("PATCH lost omitted fields")
	}
	decision = readDecision(call("PUT", dpath, treatmentJSON, 200))
	if decision.RiskValueID != nil || decision.DecisionRationale == nil {
		t.Fatal("PUT did not clear omitted reference")
	}
	decision = readDecision(call("PUT", dpath, `{"treatment_option":"AVOIDING"}`, 200))
	if decision.DecisionRationale != nil {
		t.Fatal("PUT did not clear omitted rationale")
	}
	call("GET", decisions+"?limit=1&offset=0", "", 200)
	// Project roles are enforced for reads and writes, including inherited group assignments.
	exec(`UPDATE project_role_assignment SET project_role='VIEWER' WHERE tara_project_id=$1`, project)
	for _, read := range []string{values, path, riskPrefix + "/risks", decisions, dpath} {
		call("GET", read, "", 200)
	}
	for _, method := range []string{"POST", "PUT", "PATCH", "DELETE"} {
		target := dpath
		if method == "POST" {
			target = decisions
		}
		call(method, target, treatmentJSON, 403)
	}
	exec(`DELETE FROM project_role_assignment WHERE tara_project_id=$1`, project)
	call("GET", values, "", 404)
	call("GET", decisions, "", 404)
	const group = "88888888-8888-4888-8888-888888888888"
	const externalGroup = "77777777-7777-4777-8777-777777777777"
	exec(`INSERT INTO iam_group(id,external_iam_group_id) VALUES($1,$2)`, group, externalGroup)
	exec(`INSERT INTO project_role_assignment(tara_project_id,group_id,project_role) VALUES($1,$2,'EDITOR')`, project, group)
	// A group assignment alone grants nothing until the signed token carries that group.
	call("PATCH", dpath, `{"decision_rationale":"Group"}`, 404)
	a.token = "Bearer " + fixture.Token(t, map[string]any{"taramisu_groups": []string{externalGroup}})
	call("GET", values, "", 200)
	call("GET", decisions, "", 200)
	call("PATCH", dpath, `{"decision_rationale":"Group"}`, 200)
	call("DELETE", dpath, "", 204)
	call("DELETE", dpath, "", 404)
	call("DELETE", otherDecisions+"/"+other.ID, "", 204)
}
