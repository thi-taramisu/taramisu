package handlers_test

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

// TestRiskInputsAreSerializedPostgres checks that every change of what risk values are calculated from, and
// every write of a treatment decision, waits for the item's risk lock (db.Store.LockRiskInputs). Without it, a
// link created at the same time as a rating could be missed by both recalculations, and a decision written
// while a recalculation removes its risk value would lose the reference silently. It runs on the pool, as the requests run in their own transactions.
func TestRiskInputsAreSerializedPostgres(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run against a migrated PostgreSQL database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close) // registered first, so it runs after the cleanup below that uses the pool
	store := db.NewStore(pool)
	fixture := authtest.NewFixture(t, store)
	handler := httpapi.New(store, fixture.Manager)
	subject := "risk-lock-" + rand.Text()
	token := "Bearer " + fixture.Token(t, map[string]any{"sub": subject})
	var projectID string
	t.Cleanup(func() {
		bg := context.Background()
		_, _ = pool.Exec(bg, `DELETE FROM item_definition WHERE tara_project_id = $1`, projectID)
		_, _ = pool.Exec(bg, `DELETE FROM tara_project WHERE id = $1`, projectID)
		_, _ = pool.Exec(bg, `DELETE FROM audit_event WHERE tara_project_id = $1`, projectID)
		_, _ = pool.Exec(bg, `DELETE FROM iam_user WHERE external_iam_sub = $1`, subject)
	})
	send := func(method, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body)).WithContext(ctx)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		return rr
	}
	created := send("POST", "/api/v1/projects", `{"name":"risk lock"}`)
	var project handlers.TaraProjectBody
	if created.Code != 201 || json.Unmarshal(created.Body.Bytes(), &project) != nil {
		t.Fatalf("create project: %d %s", created.Code, created.Body)
	}
	projectID = project.ID
	item := seedItem(t, ctx, pool, projectID, "Item")
	threat := seedThreatScenario(t, ctx, pool, item, "Threat")
	damage := seedDamageScenario(t, ctx, pool, item, "Damage")
	doomedDamage := seedDamageScenario(t, ctx, pool, item, "Deleted damage")
	path := seedAttackPath(t, ctx, pool, item, "Path")
	doomedPath := seedAttackPath(t, ctx, pool, item, "Deleted path")
	var rating string
	if err := pool.QueryRow(ctx, `INSERT INTO impact_rating (damage_scenario_id, impact_category, rating_value) VALUES ($1, 'SAFETY', 'SEVERE') RETURNING id::text`, damage).Scan(&rating); err != nil {
		t.Fatal(err)
	}
	other := seedThreatScenario(t, ctx, pool, item, "Linked threat")
	doomedThreat := seedThreatScenario(t, ctx, pool, item, "Deleted threat")
	var damageLink, pathLink string
	if err := pool.QueryRow(ctx, `INSERT INTO threat_damage_link (threat_scenario_id, damage_scenario_id) VALUES ($1, $2) RETURNING id::text`, other, damage).Scan(&damageLink); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO threat_attack_path_link (threat_scenario_id, attack_path_id) VALUES ($1, $2) RETURNING id::text`, other, path).Scan(&pathLink); err != nil {
		t.Fatal(err)
	}
	var decision string
	if err := pool.QueryRow(ctx, `INSERT INTO risk_treatment_decision (threat_scenario_id, treatment_option) VALUES ($1, 'REDUCING') RETURNING id::text`, threat).Scan(&decision); err != nil {
		t.Fatal(err)
	}
	// The deleted threat scenario has a link and a decision, so its deletion cascades like a real one.
	if _, err := pool.Exec(ctx, `INSERT INTO threat_damage_link (threat_scenario_id, damage_scenario_id) VALUES ($1, $2)`, doomedThreat, damage); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO risk_treatment_decision (threat_scenario_id, treatment_option) VALUES ($1, 'AVOIDING')`, doomedThreat); err != nil {
		t.Fatal(err)
	}
	decisions := "/api/v1/threat-scenarios/" + threat + "/risk-treatment-decisions"
	itemPath := "/api/v1/item-definitions/" + item
	ratings := itemPath + "/damage-scenarios/" + damage + "/impact-ratings"

	for _, op := range []struct {
		name, method, path, body string
		status                   int
	}{
		{"create impact rating", "POST", ratings, `{"impact_category":"FINANCIAL","rating_value":"MAJOR"}`, 201},
		{"replace impact rating", "PUT", ratings + "/" + rating, `{"impact_category":"SAFETY","rating_value":"MAJOR"}`, 200},
		{"patch impact rating", "PATCH", ratings + "/" + rating, `{"rating_value":"SEVERE"}`, 200},
		{"rate attack path", "PUT", itemPath + "/attack-paths/" + path + "/feasibility-rating", `{"rating_method":"ATTACK_VECTOR","attack_vector":"LOCAL"}`, 200},
		{"patch feasibility rating", "PATCH", itemPath + "/attack-paths/" + path + "/feasibility-rating", `{"attack_vector":"NETWORK"}`, 200},
		{"link damage scenario", "POST", itemPath + "/threat-damage-links", fmt.Sprintf(`{"threat_scenario_id":%q,"damage_scenario_id":%q}`, threat, damage), 201},
		{"link attack path", "POST", itemPath + "/threat-attack-path-links", fmt.Sprintf(`{"threat_scenario_id":%q,"attack_path_id":%q}`, threat, path), 201},
		{"unlink damage scenario", "DELETE", itemPath + "/threat-damage-links/" + damageLink, "", 204},
		{"unlink attack path", "DELETE", itemPath + "/threat-attack-path-links/" + pathLink, "", 204},
		{"delete damage scenario", "DELETE", itemPath + "/damage-scenarios/" + doomedDamage, "", 204},
		{"delete attack path", "DELETE", itemPath + "/attack-paths/" + doomedPath, "", 204},
		{"delete feasibility rating", "DELETE", itemPath + "/attack-paths/" + path + "/feasibility-rating", "", 204},
		{"delete impact rating", "DELETE", ratings + "/" + rating, "", 204},
		// A decision may refer to a risk value, which a recalculation might be removing at the same time.
		{"create treatment decision", "POST", decisions, `{"treatment_option":"AVOIDING"}`, 201},
		{"replace treatment decision", "PUT", decisions + "/" + decision, `{"treatment_option":"AVOIDING"}`, 200},
		{"patch treatment decision", "PATCH", decisions + "/" + decision, `{"decision_rationale":"Checked"}`, 200},
		// The cascades of these two would lock the same rows as a recalculation in the opposite order.
		{"delete threat scenario", "DELETE", itemPath + "/threat-scenarios/" + doomedThreat, "", 204},
		// Last: it deletes everything.
		{"delete item", "DELETE", "/api/v1/projects/" + projectID + "/item-definitions/" + item, "", 204},
	} {
		t.Run(op.name, func(t *testing.T) {
			holder, err := pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = holder.Rollback(ctx) }()
			if err := db.New(holder).LockRiskInputs(ctx, riskTestUUID(item)); err != nil {
				t.Fatal(err)
			}
			done := make(chan *httptest.ResponseRecorder, 1)
			go func() { done <- send(op.method, op.path, op.body) }()
			select {
			case rr := <-done:
				t.Fatalf("finished while the item's risk lock was held: %d %s", rr.Code, rr.Body)
			case <-time.After(300 * time.Millisecond):
			}
			if err := holder.Rollback(ctx); err != nil {
				t.Fatal(err)
			}
			select {
			case rr := <-done:
				if rr.Code != op.status {
					t.Fatalf("status = %d, want %d: %s", rr.Code, op.status, rr.Body)
				}
			case <-time.After(10 * time.Second):
				t.Fatal("did not finish after the lock was released")
			}
		})
	}
}
