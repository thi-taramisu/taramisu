package handlers_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

// TestRiskCalculationPostgres changes everything risk values are calculated from through the API and
// checks the risks of the threat scenarios after each change. The ratings are those of the headlamp
// example in the frontend mocks: attack potential 21 is LOW, 14 is MEDIUM.
func TestRiskCalculationPostgres(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run against a migrated PostgreSQL database")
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

	var projectID string
	if err := tx.QueryRow(ctx, `INSERT INTO tara_project (name) VALUES ('risk calculation') RETURNING id::text`).Scan(&projectID); err != nil {
		t.Fatal(err)
	}
	item := seedItem(t, ctx, tx, projectID, "Headlamp")
	threat := seedThreatScenario(t, ctx, tx, item, "Spoofed frames")
	other := seedThreatScenario(t, ctx, tx, item, "Shares the second path")
	damage := seedDamageScenario(t, ctx, tx, item, "Glare")
	path1 := seedAttackPath(t, ctx, tx, item, "Camera link")
	path2 := seedAttackPath(t, ctx, tx, item, "Diagnostic port")

	fixture := authtest.NewFixture(t, db.New(tx))
	userID, err := db.New(tx).UpsertIAMUser(ctx, authtest.Subject)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO project_role_assignment (tara_project_id, user_id, project_role) VALUES ($1, $2, 'EDITOR')`, projectID, userID); err != nil {
		t.Fatal(err)
	}
	handler := httpapi.New(db.NewStore(tx), fixture.Manager)
	bearer := "Bearer " + fixture.Token(t, nil)
	call := func(method, path, body string, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", bearer)
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		if rr.Code != want {
			t.Fatalf("%s %s %s: status = %d, want %d: %s", method, path, body, rr.Code, want, rr.Body.String())
		}
		return rr.Body.Bytes()
	}
	id := func(body []byte) string {
		t.Helper()
		var out struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(body, &out); err != nil || out.ID == "" {
			t.Fatalf("no id in %s", body)
		}
		return out.ID
	}
	itemPath := "/api/v1/item-definitions/" + item
	ratings := itemPath + "/damage-scenarios/" + damage + "/impact-ratings"
	risks := func(threat string) handlers.ThreatScenarioRisks {
		t.Helper()
		var out handlers.ThreatScenarioRisks
		if err := json.Unmarshal(call("GET", "/api/v1/threat-scenarios/"+threat+"/risks", "", 200), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	// scores maps the impact rating IDs of the threat's risk values to their scores.
	scores := func(r handlers.ThreatScenarioRisks) map[string]int32 {
		out := map[string]int32{}
		for _, value := range r.RiskValues {
			out[value.ImpactRatingID] = value.RiskScore
		}
		return out
	}
	expect := func(step, threat string, feasibility db.AttackFeasibility, decisive string, want map[string]int32) handlers.ThreatScenarioRisks {
		t.Helper()
		r := risks(threat)
		gotFeasibility, gotDecisive := db.AttackFeasibility(""), ""
		if r.Feasibility != nil {
			gotFeasibility, gotDecisive = r.Feasibility.Rating, r.Feasibility.AttackPathID
		}
		var wantMax *int32
		for _, score := range want {
			if wantMax == nil || score > *wantMax {
				wantMax = &score
			}
		}
		if gotFeasibility != feasibility || gotDecisive != decisive || !maps.Equal(scores(r), want) ||
			fmt.Sprint(deref(r.MaxRiskScore)) != fmt.Sprint(deref(wantMax)) {
			t.Fatalf("%s: feasibility %q from %q, scores %v, max %v; want %q from %q, %v, max %v",
				step, gotFeasibility, gotDecisive, scores(r), deref(r.MaxRiskScore), feasibility, decisive, want, deref(wantMax))
		}
		for _, value := range r.RiskValues {
			if value.DeterminationMethod != db.RiskDeterminationMethodRISKMATRIX {
				t.Fatalf("%s: determination method %q", step, value.DeterminationMethod)
			}
		}
		return r
	}
	valueFor := func(r handlers.ThreatScenarioRisks, impact string) handlers.RiskValue {
		t.Helper()
		for _, value := range r.RiskValues {
			if value.ImpactRatingID == impact {
				return value
			}
		}
		t.Fatalf("no risk value for impact rating %s", impact)
		return handlers.RiskValue{}
	}
	const low = `{"ap_elapsed_time":4,"ap_specialist_expertise":6,"ap_knowledge_of_item":3,"ap_window_of_opportunity":4,"ap_equipment":4}`    // 21
	const medium = `{"ap_elapsed_time":1,"ap_specialist_expertise":3,"ap_knowledge_of_item":3,"ap_window_of_opportunity":4,"ap_equipment":3}` // 14
	rate := func(path, body string) { call("PUT", itemPath+"/attack-paths/"+path+"/feasibility-rating", body, 200) }
	link := func(kind, threat, field, target string) string {
		return id(call("POST", itemPath+"/threat-"+kind+"-links", fmt.Sprintf(`{"threat_scenario_id":%q,%q:%q}`, threat, field, target), 201))
	}
	none := map[string]int32{}

	// released checks that a treatment decision lost its risk value: its version rose by one, and the change
	// is recorded as risk_treatment_decision.updated, in the same transaction as the change that caused it.
	released := func(step, decision, riskValue string, version int32) {
		t.Helper()
		var got handlers.RiskTreatmentDecision
		if err := json.Unmarshal(call("GET", decision, "", 200), &got); err != nil {
			t.Fatal(err)
		}
		if got.RiskValueID != nil || got.Version != version+1 {
			t.Fatalf("%s: decision %+v, want no risk value and version %d", step, got, version+1)
		}
		var before, after *string
		if err := tx.QueryRow(ctx, `SELECT before->>'risk_value_id', after->>'risk_value_id' FROM audit_event
			WHERE event = 'risk_treatment_decision.updated' AND target_id = $1 ORDER BY occurred_at DESC, id DESC LIMIT 1`, got.ID).Scan(&before, &after); err != nil {
			t.Fatalf("%s: no audit event for the decision: %v", step, err)
		}
		if before == nil || *before != riskValue || after != nil {
			t.Fatalf("%s: audit event before %v, after %v; want %s and none", step, deref(before), deref(after), riskValue)
		}
	}
	decide := func(threat, riskValue string) (string, int32) {
		t.Helper()
		path := "/api/v1/threat-scenarios/" + threat + "/risk-treatment-decisions"
		body := call("POST", path, fmt.Sprintf(`{"risk_value_id":%q,"treatment_option":"REDUCING"}`, riskValue), 201)
		var decision handlers.RiskTreatmentDecision
		if err := json.Unmarshal(body, &decision); err != nil {
			t.Fatal(err)
		}
		return path + "/" + decision.ID, decision.Version
	}

	// Ratings alone give no risk values: the threat scenario must be linked to the damage scenario and
	// to a rated attack path.
	safety := id(call("POST", ratings, `{"impact_category":"SAFETY","rating_value":"SEVERE"}`, 201))
	call("POST", ratings, `{"impact_category":"PRIVACY","rating_value":"OMITTED","is_omitted_by_pm_15_07":true}`, 201)
	link("damage", threat, "damage_scenario_id", damage)
	link("damage", other, "damage_scenario_id", damage)
	link("attack-path", threat, "attack_path_id", path1)
	expect("unrated path", threat, "", "", none)
	rate(path1, low)
	expect("rated path", threat, db.AttackFeasibilityLOW, path1, map[string]int32{safety: 3})
	// An impact rating created for a linked damage scenario gets its risk value at once.
	operational := id(call("POST", ratings, `{"impact_category":"OPERATIONAL","rating_value":"MODERATE"}`, 201))
	first := expect("impact rating created", threat, db.AttackFeasibilityLOW, path1, map[string]int32{safety: 3, operational: 2})

	// The most feasible linked path decides; an unrated one changes nothing. Rating a path recalculates
	// every threat scenario linked to it. The risk values keep their IDs, and their version unless the
	// score changed.
	path2Link := link("attack-path", threat, "attack_path_id", path2)
	link("attack-path", other, "attack_path_id", path2)
	expect("second path unrated", threat, db.AttackFeasibilityLOW, path1, map[string]int32{safety: 3, operational: 2})
	rate(path2, medium)
	second := expect("second path rated", threat, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 4, operational: 2})
	expect("shared path", other, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 4, operational: 2})
	if before, after := valueFor(first, safety), valueFor(second, safety); after.ID != before.ID || after.Version != before.Version+1 {
		t.Fatalf("changed score: before %+v, after %+v", before, after)
	}
	if before, after := valueFor(first, operational), valueFor(second, operational); after != before {
		t.Fatalf("unchanged score changed the risk value: before %+v, after %+v", before, after)
	}

	// Changing an impact rating recalculates the threat scenarios of its damage scenario.
	call("PATCH", ratings+"/"+safety, `{"rating_value":"MAJOR"}`, 200)
	expect("impact patched", threat, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 3, operational: 2})
	expect("impact patched, other threat", other, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 3, operational: 2})
	call("PATCH", itemPath+"/attack-paths/"+path2+"/feasibility-rating", `{"ap_elapsed_time":10}`, 200) // 23: LOW
	expect("rating patched, tie", threat, db.AttackFeasibilityLOW, path1, map[string]int32{safety: 2, operational: 2})
	call("PUT", ratings+"/"+safety, `{"impact_category":"SAFETY","rating_value":"SEVERE"}`, 200)
	expect("impact replaced", threat, db.AttackFeasibilityLOW, path1, map[string]int32{safety: 3, operational: 2})
	call("PUT", ratings+"/"+safety, `{"impact_category":"SAFETY","rating_value":"MAJOR"}`, 200)
	rate(path2, medium)
	third := expect("path rated again", threat, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 3, operational: 2})

	// A treatment decision keeps its risk value while it applies. Once it no longer does, the decision keeps
	// its threat scenario, loses the reference with a new version, and the change is recorded.
	safetyValue := valueFor(third, safety).ID
	decision, version := decide(threat, safetyValue)
	call("DELETE", itemPath+"/threat-attack-path-links/"+path2Link, "", 204)
	fourth := expect("path unlinked", threat, db.AttackFeasibilityLOW, path1, map[string]int32{safety: 2, operational: 2})
	if valueFor(fourth, safety).ID != safetyValue || riskValueOf(t, call("GET", decision, "", 200)) != safetyValue {
		t.Fatal("a recalculation replaced a risk value that still applies")
	}
	call("DELETE", itemPath+"/attack-paths/"+path1, "", 204)
	expect("decisive path deleted", threat, "", "", none)
	released("decisive path deleted", decision, safetyValue, version)
	expect("other threat keeps its path", other, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 3, operational: 2})

	// Every change that removes risk values releases the decisions that referred to them: unrating the path
	// (PATCH and PUT), omitting an impact (PATCH and PUT), deleting the rating, and unlinking the path or the
	// damage scenario. checkRelease attaches a decision to the risk value of impact before the change.
	checkRelease := func(step string, r handlers.ThreatScenarioRisks, impact string, change func(), want map[string]int32) handlers.ThreatScenarioRisks {
		t.Helper()
		value := valueFor(r, impact).ID
		decision, version := decide(threat, value)
		change()
		after := risks(threat)
		if !maps.Equal(scores(after), want) {
			t.Fatalf("%s: scores %v, want %v", step, scores(after), want)
		}
		released(step, decision, value, version)
		return after
	}
	path2Link = link("attack-path", threat, "attack_path_id", path2)
	full := map[string]int32{safety: 3, operational: 2}
	r := expect("path linked again", threat, db.AttackFeasibilityMEDIUM, path2, full)
	ratingPath := itemPath + "/attack-paths/" + path2 + "/feasibility-rating"
	checkRelease("rating incomplete (PATCH)", r, safety, func() { call("PATCH", ratingPath, `{"ap_equipment":null}`, 200) }, none)
	rate(path2, medium)
	checkRelease("rating incomplete (PUT)", risks(threat), safety, func() { call("PUT", ratingPath, `{"ap_elapsed_time":1}`, 200) }, none)
	rate(path2, medium)
	checkRelease("impact omitted (PATCH)", risks(threat), safety, func() {
		call("PATCH", ratings+"/"+safety, `{"rating_value":"OMITTED","is_omitted_by_pm_15_07":true}`, 200)
	}, map[string]int32{operational: 2})
	call("PATCH", ratings+"/"+safety, `{"rating_value":"MAJOR","is_omitted_by_pm_15_07":false}`, 200)
	checkRelease("impact omitted (PUT)", risks(threat), safety, func() {
		call("PUT", ratings+"/"+safety, `{"impact_category":"SAFETY","rating_value":"OMITTED","is_omitted_by_pm_15_07":true}`, 200)
	}, map[string]int32{operational: 2})
	call("PUT", ratings+"/"+safety, `{"impact_category":"SAFETY","rating_value":"MAJOR"}`, 200)
	checkRelease("rating deleted", risks(threat), operational, func() { call("DELETE", ratingPath, "", 204) }, none)
	expect("rating deleted, other threat", other, "", "", none)
	rate(path2, medium)
	checkRelease("path unlinked", risks(threat), operational, func() {
		call("DELETE", itemPath+"/threat-attack-path-links/"+path2Link, "", 204)
	}, none)
	link("attack-path", threat, "attack_path_id", path2)

	// Deleting an impact rating or a damage scenario deletes their risk values and releases the decisions.
	operationalValue := valueFor(expect("rated again", threat, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 3, operational: 2}), operational).ID
	decision, version = decide(threat, operationalValue)
	call("DELETE", ratings+"/"+operational, "", 204)
	expect("impact rating deleted", threat, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 3})
	released("impact rating deleted", decision, operationalValue, version)
	var damageLink string
	if err := tx.QueryRow(ctx, `SELECT id::text FROM threat_damage_link WHERE threat_scenario_id = $1`, threat).Scan(&damageLink); err != nil {
		t.Fatal(err)
	}
	checkRelease("damage scenario unlinked", risks(threat), safety, func() {
		call("DELETE", itemPath+"/threat-damage-links/"+damageLink, "", 204)
	}, none)
	expect("damage scenario unlinked", threat, db.AttackFeasibilityMEDIUM, path2, none)
	otherSafety := valueFor(expect("other threat keeps its damage scenario", other, db.AttackFeasibilityMEDIUM, path2, map[string]int32{safety: 3}), safety).ID
	decision, version = decide(other, otherSafety)
	call("DELETE", itemPath+"/damage-scenarios/"+damage, "", 204)
	expect("damage scenario deleted", other, db.AttackFeasibilityMEDIUM, path2, none)
	released("damage scenario deleted", decision, otherSafety, version)
}

func deref[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}

// riskValueOf returns the risk_value_id of a treatment decision, or "" if it has none.
func riskValueOf(t *testing.T, body []byte) string {
	t.Helper()
	var decision handlers.RiskTreatmentDecision
	if err := json.Unmarshal(body, &decision); err != nil {
		t.Fatal(err)
	}
	if decision.RiskValueID == nil {
		return ""
	}
	return *decision.RiskValueID
}
