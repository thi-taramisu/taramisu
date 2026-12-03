package handlers_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

const riskThreat = "11111111-1111-4111-8111-111111111111"
const riskID = "22222222-2222-4222-8222-222222222222"
const riskImpact = "33333333-3333-4333-8333-333333333333"
const riskPrefix = "/api/v1/threat-scenarios/" + riskThreat
const treatmentJSON = `{"treatment_option":"REDUCING","decision_rationale":"Mitigate"}`

func riskTestUUID(value string) pgtype.UUID {
	var id pgtype.UUID
	if err := id.Scan(value); err != nil {
		panic(err)
	}
	return id
}

type riskFake struct {
	handlers.AssetCybersecurityPropertyStore
	handlers.DamagePropertyLinkStore
	handlers.ThreatPropertyLinkStore

	handlers.StatusReader
	handlers.TaraProjectStore
	handlers.AssetStore
	handlers.ProjectAccessStore
	handlers.ProjectMemberStore
	handlers.ItemDefinitionStore
	handlers.AttackPathStore
	handlers.AttackFeasibilityRatingStore
	handlers.ThreatAttackPathLinkStore
	handlers.DamageScenarioStore
	handlers.ThreatScenarioStore
	handlers.ImpactRatingStore
	handlers.ThreatDamageLinkStore
	handlers.SearchStore
	allowed        bool
	accessErr, err error
	access         db.GetProjectRoleParams
	role           db.ProjectRole
	scenario       pgtype.UUID
	lookupErr      error
	calls          int
	paths          []db.ListThreatScenarioAttackPathRatingsRow
	values         []db.RiskValue // nil: one risk value
	treatmentPatch db.PatchRiskTreatmentDecisionParams
}

func (s *riskFake) GetProjectRole(_ context.Context, p db.GetProjectRoleParams) (db.ProjectRole, error) {
	s.access = p
	if s.accessErr != nil {
		return "", s.accessErr
	}
	if !s.allowed {
		return "", pgx.ErrNoRows
	}
	if s.role == "" {
		return db.ProjectRoleEDITOR, nil
	}
	return s.role, nil
}
func (s *riskFake) ProjectIDForThreatScenario(_ context.Context, id pgtype.UUID) (pgtype.UUID, error) {
	s.scenario = id
	return riskTestUUID("aaaaaaaa-0000-4000-8000-000000000100"), s.lookupErr
}
func (s *riskFake) value() db.RiskValue {
	return db.RiskValue{ID: riskTestUUID(riskID), ThreatScenarioID: riskTestUUID(riskThreat), ImpactRatingID: riskTestUUID(riskImpact), RiskScore: 3, DeterminationMethod: db.RiskDeterminationMethodRISKMATRIX}
}
func (s *riskFake) treatment() db.RiskTreatmentDecision {
	return db.RiskTreatmentDecision{ID: riskTestUUID(riskID), ThreatScenarioID: riskTestUUID(riskThreat), TreatmentOption: db.RiskTreatmentOptionREDUCING}
}
func (s *riskFake) ListRiskValues(context.Context, db.ListRiskValuesParams) ([]db.RiskValue, error) {
	s.calls++
	return []db.RiskValue{s.value()}, s.err
}
func (s *riskFake) GetRiskValue(context.Context, db.GetRiskValueParams) (db.RiskValue, error) {
	s.calls++
	return s.value(), s.err
}
func (s *riskFake) GetThreatScenarioRisks(_ context.Context, id pgtype.UUID) (db.ThreatScenarioRisks, error) {
	s.calls++
	if id != riskTestUUID(riskThreat) {
		return db.ThreatScenarioRisks{}, errors.New("unexpected threat scenario")
	}
	values := s.values
	if values == nil {
		values = []db.RiskValue{s.value()}
	}
	return db.ThreatScenarioRisks{AttackPaths: s.paths, RiskValues: values}, s.err
}
func (s *riskFake) ListRiskTreatmentDecisions(context.Context, db.ListRiskTreatmentDecisionsParams) ([]db.RiskTreatmentDecision, error) {
	s.calls++
	return []db.RiskTreatmentDecision{s.treatment()}, s.err
}
func (s *riskFake) GetRiskTreatmentDecision(context.Context, db.GetRiskTreatmentDecisionParams) (db.RiskTreatmentDecision, error) {
	s.calls++
	return s.treatment(), s.err
}
func (s *riskFake) CreateRiskTreatmentDecision(context.Context, db.CreateRiskTreatmentDecisionParams) (db.RiskTreatmentDecision, error) {
	s.calls++
	return s.treatment(), s.err
}
func (s *riskFake) ReplaceRiskTreatmentDecision(context.Context, db.ReplaceRiskTreatmentDecisionParams) (db.RiskTreatmentDecision, error) {
	s.calls++
	return s.treatment(), s.err
}
func (s *riskFake) PatchRiskTreatmentDecision(_ context.Context, p db.PatchRiskTreatmentDecisionParams) (db.RiskTreatmentDecision, error) {
	s.treatmentPatch = p
	s.calls++
	return s.treatment(), s.err
}
func (s *riskFake) DeleteRiskTreatmentDecision(context.Context, db.DeleteRiskTreatmentDecisionParams) (pgtype.UUID, error) {
	s.calls++
	return riskTestUUID(riskID), s.err
}

type riskAPI struct {
	handler http.Handler
	token   string
}

func newRiskAPI(t *testing.T, store httpapi.Queries) *riskAPI {
	t.Helper()
	manager, token := authtest.NewManagerAndToken(t)
	return &riskAPI{handler: httpapi.New(store, manager), token: token}
}
func (a *riskAPI) call(method, path, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	if a.token != "" {
		r.Header.Set("Authorization", a.token)
	}
	w := httptest.NewRecorder()
	a.handler.ServeHTTP(w, r)
	return w
}

// riskOperations are the routes of risk values and treatment decisions with a valid request each.
// Risk values are calculated, so they can only be read.
func riskOperations() []struct {
	method, path, body string
	status             int
} {
	values := riskPrefix + "/risk-values"
	decisions := riskPrefix + "/risk-treatment-decisions"
	return []struct {
		method, path, body string
		status             int
	}{
		{"GET", values, "", 200}, {"GET", values + "/" + riskID, "", 200}, {"GET", riskPrefix + "/risks", "", 200},
		{"POST", decisions, treatmentJSON, 201}, {"GET", decisions, "", 200}, {"GET", decisions + "/" + riskID, "", 200},
		{"PUT", decisions + "/" + riskID, treatmentJSON, 200}, {"PATCH", decisions + "/" + riskID, `{}`, 200}, {"DELETE", decisions + "/" + riskID, "", 204},
	}
}

func TestRiskRoutes(t *testing.T) {
	s := &riskFake{allowed: true}
	a := newRiskAPI(t, s)
	for _, tc := range riskOperations() {
		t.Run(tc.method+tc.path, func(t *testing.T) {
			w := a.call(tc.method, tc.path, tc.body)
			if w.Code != tc.status {
				t.Fatalf("got %d: %s", w.Code, w.Body)
			}
			if tc.method == http.MethodPost && w.Header().Get("Location") != tc.path+"/"+riskID {
				t.Fatal("incorrect Location")
			}
			if s.access.UserID != riskTestUUID(authtest.UserID) || s.scenario != riskTestUUID(riskThreat) || s.access.ProjectID != riskTestUUID("aaaaaaaa-0000-4000-8000-000000000100") {
				t.Fatalf("incorrect authorization: %+v", s.access)
			}
			token := a.token
			a.token = ""
			w = a.call(tc.method, tc.path, tc.body)
			a.token = token
			if w.Code != 401 {
				t.Fatalf("unauthenticated: %d", w.Code)
			}
			s.allowed = false
			w = a.call(tc.method, tc.path, tc.body)
			s.allowed = true
			if w.Code != 404 {
				t.Fatalf("inaccessible: %d", w.Code)
			}
			s.accessErr = errors.New("private details")
			w = a.call(tc.method, tc.path, tc.body)
			s.accessErr = nil
			if w.Code != 500 || strings.Contains(w.Body.String(), "private details") {
				t.Fatalf("authorization error: %d %s", w.Code, w.Body)
			}
			for _, failure := range []struct {
				err    error
				status int
			}{
				{pgx.ErrNoRows, 404}, {&pgconn.PgError{Code: "23505"}, 409}, {&pgconn.PgError{Code: "23503"}, 409}, {&pgconn.PgError{Code: "23514"}, 422}, {errors.New("private details"), 500},
			} {
				s.err = failure.err
				w = a.call(tc.method, tc.path, tc.body)
				s.err = nil
				if w.Code != failure.status || strings.Contains(w.Body.String(), "private details") {
					t.Fatalf("database error: %d %s", w.Code, w.Body)
				}
			}
		})
	}
}

// Risk values are calculated by the backend: the API has no routes to change them.
func TestRiskValuesAreReadOnly(t *testing.T) {
	s := &riskFake{allowed: true}
	a := newRiskAPI(t, s)
	values := riskPrefix + "/risk-values"
	body := `{"impact_rating_id":"` + riskImpact + `","risk_score":3,"determination_method":"RISK_MATRIX"}`
	for _, tc := range []struct{ method, path string }{
		{"POST", values}, {"PUT", values + "/" + riskID}, {"PATCH", values + "/" + riskID}, {"DELETE", values + "/" + riskID},
	} {
		if w := a.call(tc.method, tc.path, body); w.Code != http.StatusMethodNotAllowed {
			t.Errorf("%s %s: got %d, want 405: %s", tc.method, tc.path, w.Code, w.Body)
		}
	}
	if s.calls != 0 {
		t.Fatal("a write to a risk value reached the store")
	}
}

func TestThreatScenarioRisks(t *testing.T) {
	low, high := db.AttackFeasibilityLOW, db.AttackFeasibilityHIGH
	path := func(id string, number int32, rating *db.AttackFeasibility) db.ListThreatScenarioAttackPathRatingsRow {
		return db.ListThreatScenarioAttackPathRatingsRow{ThreatScenarioID: riskTestUUID(riskThreat), AttackPathID: riskTestUUID(id), DisplayNumber: number, FeasibilityRating: rating}
	}
	value := func(id string, score int32) db.RiskValue {
		return db.RiskValue{ID: riskTestUUID(id), ThreatScenarioID: riskTestUUID(riskThreat), ImpactRatingID: riskTestUUID(riskImpact), RiskScore: score, DeterminationMethod: db.RiskDeterminationMethodRISKMATRIX}
	}
	const p1, p2, p3 = "aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002", "aaaaaaaa-0000-4000-8000-000000000003"
	for _, tc := range []struct {
		name   string
		paths  []db.ListThreatScenarioAttackPathRatingsRow
		values []db.RiskValue
		want   string
	}{
		{"nothing linked", nil, []db.RiskValue{}, `{"attack_paths":[],"risk_values":[]}`},
		{"unrated path", []db.ListThreatScenarioAttackPathRatingsRow{path(p1, 1, nil)}, []db.RiskValue{},
			`{"attack_paths":[{"id":"` + p1 + `","feasibility_rating":null,"is_partial_early_stage":false}],"risk_values":[]}`},
		{"most feasible path decides, the first on a tie", []db.ListThreatScenarioAttackPathRatingsRow{path(p1, 1, &low), path(p2, 2, &high), path(p3, 3, &high)},
			[]db.RiskValue{value(riskID, 3), value("bbbbbbbb-0000-4000-8000-000000000001", 5)}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &riskFake{allowed: true, paths: tc.paths, values: tc.values}
			w := newRiskAPI(t, s).call("GET", riskPrefix+"/risks", "")
			if w.Code != 200 {
				t.Fatalf("got %d: %s", w.Code, w.Body)
			}
			if tc.want != "" {
				var got, want any
				if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
					t.Fatal(err)
				}
				if err := json.Unmarshal([]byte(tc.want), &want); err != nil {
					t.Fatal(err)
				}
				gotJSON, _ := json.Marshal(got)
				wantJSON, _ := json.Marshal(want)
				if string(gotJSON) != string(wantJSON) {
					t.Fatalf("got %s, want %s", gotJSON, wantJSON)
				}
				return
			}
			var body handlers.ThreatScenarioRisks
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if body.Feasibility == nil || body.Feasibility.Rating != db.AttackFeasibilityHIGH || body.Feasibility.AttackPathID != p2 {
				t.Fatalf("feasibility = %+v, want HIGH from %s", body.Feasibility, p2)
			}
			if body.MaxRiskScore == nil || *body.MaxRiskScore != 5 || len(body.RiskValues) != 2 || len(body.AttackPaths) != 3 {
				t.Fatalf("got %+v", body)
			}
		})
	}
}

func TestRiskValidationAndPatchPresence(t *testing.T) {
	s := &riskFake{allowed: true}
	a := newRiskAPI(t, s)
	values := riskPrefix + "/risk-values"
	decisions := riskPrefix + "/risk-treatment-decisions"
	for _, tc := range []struct{ method, path, body string }{
		{"POST", decisions, `{"treatment_option":"unknown"}`},
		{"POST", decisions, `{"treatment_option":"REDUCING","risk_value_id":"bad"}`},
		{"PATCH", decisions + "/" + riskID, `{"treatment_option":null}`},
		{"PATCH", decisions + "/" + riskID, `{"is_cybersecurity_claim":null}`},
		{"PATCH", decisions + "/" + riskID, `{"decision_rationale":12}`},
		{"GET", values + "?limit=0", ""}, {"GET", values + "?offset=-1", ""}, {"GET", values + "/bad", ""},
		{"GET", "/api/v1/threat-scenarios/bad/risk-values", ""}, {"GET", "/api/v1/threat-scenarios/bad/risks", ""},
	} {
		if w := a.call(tc.method, tc.path, tc.body); w.Code != 422 {
			t.Errorf("%s %s %s: %d %s", tc.method, tc.path, tc.body, w.Code, w.Body)
		}
	}
	if s.calls != 0 {
		t.Fatal("invalid request reached resource storage")
	}
	for _, body := range []string{`{}`, `{"risk_value_id":null,"decision_rationale":null,"is_cybersecurity_claim":false}`, `{"risk_value_id":"` + riskID + `","decision_rationale":"why"}`} {
		if w := a.call("PATCH", decisions+"/"+riskID, body); w.Code != 200 {
			t.Fatalf("patch: %d %s", w.Code, w.Body)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal([]byte(body), &fields); err != nil {
			t.Fatal(err)
		}
		_, riskSent := fields["risk_value_id"]
		_, rationaleSent := fields["decision_rationale"]
		if s.treatmentPatch.SetRiskValueID != riskSent || s.treatmentPatch.SetDecisionRationale != rationaleSent {
			t.Fatal("PATCH presence lost")
		}
		if body == `{}` && s.treatmentPatch.IsCybersecurityClaim != nil {
			t.Fatal("omitted boolean supplied")
		}
		if strings.Contains(body, `"is_cybersecurity_claim":false`) && (s.treatmentPatch.IsCybersecurityClaim == nil || *s.treatmentPatch.IsCybersecurityClaim) {
			t.Fatal("explicit false lost")
		}
	}
}
func TestRiskOpenAPI(t *testing.T) {
	spec := httpapi.OpenAPI()
	for _, slug := range []string{"risk-values", "risk-treatment-decisions"} {
		singular := strings.TrimSuffix(slug, "s")
		collection := spec.Paths["/api/v1/threat-scenarios/{threat_scenario_id}/"+slug]
		member := spec.Paths["/api/v1/threat-scenarios/{threat_scenario_id}/"+slug+"/{id}"]
		if collection == nil || member == nil {
			t.Fatal("missing risk route")
		}
		operations := map[string]*huma.Operation{"list-" + slug: collection.Get, "get-" + singular: member.Get}
		if slug == "risk-values" {
			if collection.Post != nil || member.Put != nil || member.Patch != nil || member.Delete != nil {
				t.Fatal("risk values are calculated, but the API can change them")
			}
			risks := spec.Paths["/api/v1/threat-scenarios/{threat_scenario_id}/risks"]
			if risks == nil {
				t.Fatal("missing risks route")
			}
			operations["get-threat-scenario-risks"] = risks.Get
		} else {
			operations["create-"+singular] = collection.Post
			operations["replace-"+singular] = member.Put
			operations["update-"+singular] = member.Patch
			operations["delete-"+singular] = member.Delete
		}
		for id, op := range operations {
			if op == nil || len(op.Security) != 1 || op.Security[0]["bearer"] == nil {
				t.Fatal("missing authenticated operation")
			}
			if op.OperationID != id {
				t.Errorf("operation ID = %q, want %q", op.OperationID, id)
			}
			permission := "edit"
			if op.Method == http.MethodGet {
				permission = "read"
			}
			if op.Extensions["x-taramisu-permission"] != permission || op.Responses["403"] == nil {
				t.Errorf("missing project permission or forbidden response for %s", id)
			}
		}
		if slug != "risk-values" && (collection.Post.Responses["201"] == nil || member.Delete.Responses["204"] == nil) {
			t.Fatal("incorrect CRUD success statuses")
		}
	}
}

func TestRiskProjectPermissions(t *testing.T) {
	for _, tc := range []struct {
		name      string
		allowed   bool
		role      db.ProjectRole
		lookupErr error
	}{
		{name: "non-member"},
		{name: "missing scenario", allowed: true, lookupErr: pgx.ErrNoRows},
		{name: "viewer", allowed: true, role: db.ProjectRoleVIEWER},
		{name: "editor", allowed: true, role: db.ProjectRoleEDITOR},
		{name: "owner", allowed: true, role: db.ProjectRoleOWNER},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &riskFake{allowed: tc.allowed, role: tc.role, lookupErr: tc.lookupErr}
			api := newRiskAPI(t, store)
			for _, operation := range riskOperations() {
				want := operation.status
				if !tc.allowed || tc.lookupErr != nil {
					want = 404
				} else if tc.role == db.ProjectRoleVIEWER && operation.method != "GET" {
					want = 403
				}
				before := store.calls
				response := api.call(operation.method, operation.path, operation.body)
				if response.Code != want {
					t.Errorf("%s %s: got %d, want %d: %s", operation.method, operation.path, response.Code, want, response.Body)
				}
				if want >= 400 && store.calls != before {
					t.Fatal("denied request reached resource storage")
				}
			}
		})
	}
}

func (s *riskFake) LockRiskInputsOfThreatScenario(context.Context, pgtype.UUID) error { return nil }

func (s *riskFake) ProjectIsArchived(context.Context, pgtype.UUID) (bool, error) { return false, nil }

func (f *riskFake) GetRiskTreatmentDecisionForUpdate(ctx context.Context, p db.GetRiskTreatmentDecisionForUpdateParams) (db.RiskTreatmentDecision, error) {
	return f.GetRiskTreatmentDecision(ctx, db.GetRiskTreatmentDecisionParams(p))
}

func (f *riskFake) GetRiskTreatmentDecisionForDelete(ctx context.Context, p db.GetRiskTreatmentDecisionForDeleteParams) (db.RiskTreatmentDecision, error) {
	return f.GetRiskTreatmentDecision(ctx, db.GetRiskTreatmentDecisionParams(p))
}
