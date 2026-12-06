package db

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TestCalculateExistingRisksMatchesRecalculation checks that the migration that calculated the existing risk
// values once gives the same risk values as RecalculateRisks, for every impact and feasibility, and that both
// remove stale risk values and release the decisions that referred to them. The tables are shadowed by
// temporary copies, so the migration only sees the test data and does not lock rows of other tests.
func TestCalculateExistingRisksMatchesRecalculation(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	migration, err := os.ReadFile("../../db/migrations/20261130203005_calculate_existing_risks.sql")
	if err != nil {
		t.Fatal(err)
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
	// pg_temp comes first in the search path, so these copies hide the real tables in this transaction.
	for _, table := range []string{"attack_path", "attack_feasibility_rating", "threat_attack_path_link", "threat_damage_link",
		"impact_rating", "risk_value", "risk_treatment_decision"} {
		exec(fmt.Sprintf("CREATE TEMPORARY TABLE %s (LIKE public.%s INCLUDING ALL) ON COMMIT DROP", table, table))
	}

	// One threat scenario per feasibility of its decisive path (and one without a rated path), each linked to a
	// damage scenario with every impact value. A second, less feasible path and an unrated one must not count.
	impacts := []string{"SEVERE", "MAJOR", "MODERATE", "NEGLIGIBLE", "OMITTED", ""}
	newID := func() (id pgtype.UUID) {
		t.Helper()
		if err := tx.QueryRow(ctx, "SELECT gen_random_uuid()").Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	path := func(number int, rating string) pgtype.UUID {
		id := newID()
		exec("INSERT INTO attack_path (id, item_definition_id, tara_project_id, display_number, title) VALUES ($1, $2, $2, $3, 'p')", id, newID(), number)
		if rating != "" {
			exec("INSERT INTO attack_feasibility_rating (attack_path_id, feasibility_rating, rating_method, attack_vector) VALUES ($1, $2, 'ATTACK_VECTOR', 'LOCAL')", id, rating)
		} else {
			exec("INSERT INTO attack_feasibility_rating (attack_path_id) VALUES ($1)", id)
		}
		return id
	}
	number := 0
	for _, feasibility := range []string{"HIGH", "MEDIUM", "LOW", "VERY_LOW", ""} {
		threat, damage := newID(), newID()
		exec("INSERT INTO threat_damage_link (threat_scenario_id, damage_scenario_id) VALUES ($1, $2)", threat, damage)
		for _, rating := range []string{feasibility, "VERY_LOW", ""} {
			number++
			if rating == "VERY_LOW" && feasibility == "" {
				continue // keep this threat scenario without a rated path
			}
			exec("INSERT INTO threat_attack_path_link (threat_scenario_id, attack_path_id) VALUES ($1, $2)", threat, path(number, rating))
		}
		for i, impact := range impacts {
			category := []string{"SAFETY", "FINANCIAL", "OPERATIONAL", "PRIVACY", "SAFETY", "FINANCIAL"}[i]
			if i >= 4 {
				damage = newID() // the category is unique per damage scenario
				exec("INSERT INTO threat_damage_link (threat_scenario_id, damage_scenario_id) VALUES ($1, $2)", threat, damage)
			}
			var value any
			if impact != "" {
				value = impact
			}
			exec("INSERT INTO impact_rating (damage_scenario_id, impact_category, rating_value, is_omitted_by_pm_15_07) VALUES ($1, $2, $3, $4)",
				damage, category, value, impact == "OMITTED")
		}
	}

	// Typed-in risk values: a wrong score, one for an omitted impact, and one of an unlinked damage scenario,
	// each referred to by a decision.
	unlinked := newID()
	seedTypedIn := func() {
		t.Helper()
		exec("DELETE FROM risk_treatment_decision")
		exec("DELETE FROM risk_value")
		exec(`INSERT INTO risk_value (threat_scenario_id, impact_rating_id, risk_score, determination_method)
			SELECT l.threat_scenario_id, i.id, 1, 'RISK_FORMULA' FROM threat_damage_link l JOIN impact_rating i ON i.damage_scenario_id = l.damage_scenario_id
			WHERE i.rating_value IN ('SEVERE', 'OMITTED')`)
		exec(`INSERT INTO risk_value (threat_scenario_id, impact_rating_id, risk_score, determination_method)
			SELECT $1, i.id, 2, 'RISK_MATRIX' FROM impact_rating i WHERE i.rating_value = 'MAJOR' LIMIT 1`, unlinked)
		exec(`INSERT INTO risk_treatment_decision (threat_scenario_id, risk_value_id, treatment_option)
			SELECT threat_scenario_id, id, 'REDUCING' FROM risk_value`)
	}
	type state struct {
		values    []string // threat/impact rating/score/method
		decisions []string // decision/risk value or none/version
	}
	read := func() state {
		t.Helper()
		var s state
		rows, err := tx.Query(ctx, `SELECT v.threat_scenario_id::text || '/' || v.impact_rating_id::text || '/' || v.risk_score || '/' || v.determination_method
			FROM risk_value v ORDER BY 1`)
		if err != nil {
			t.Fatal(err)
		}
		if s.values, err = pgx.CollectRows(rows, pgx.RowTo[string]); err != nil {
			t.Fatal(err)
		}
		// Decisions are compared by the impact rating of their risk value, as the IDs of new risk values differ.
		rows, err = tx.Query(ctx, `SELECT d.threat_scenario_id::text || '/' || coalesce(v.impact_rating_id::text, 'none') || '/' || d.version
			FROM risk_treatment_decision d LEFT JOIN risk_value v ON v.id = d.risk_value_id ORDER BY 1`)
		if err != nil {
			t.Fatal(err)
		}
		if s.decisions, err = pgx.CollectRows(rows, pgx.RowTo[string]); err != nil {
			t.Fatal(err)
		}
		return s
	}

	seedTypedIn()
	exec(string(migration))
	migrated := read()

	seedTypedIn()
	store := NewStore(tx)
	var all []pgtype.UUID
	rows, err := tx.Query(ctx, "SELECT DISTINCT threat_scenario_id FROM risk_value UNION SELECT threat_scenario_id FROM threat_damage_link")
	if err != nil {
		t.Fatal(err)
	}
	if all, err = pgx.CollectRows(rows, pgx.RowTo[pgtype.UUID]); err != nil {
		t.Fatal(err)
	}
	released, err := store.RecalculateRisks(ctx, all)
	if err != nil {
		t.Fatal(err)
	}
	recalculated := read()

	// 4 rated feasibilities × 4 rated impacts; the threat without a rated path and the omitted, unrated and
	// unlinked ones have none.
	if len(migrated.values) != 16 {
		t.Fatalf("migration calculated %d risk values, want 16: %v", len(migrated.values), migrated.values)
	}
	if !slices.Equal(migrated.values, recalculated.values) {
		t.Fatalf("migration and RecalculateRisks differ:\nmigration    %v\nrecalculated %v", migrated.values, recalculated.values)
	}
	if !slices.Equal(migrated.decisions, recalculated.decisions) {
		t.Fatalf("decisions differ:\nmigration    %v\nrecalculated %v", migrated.decisions, recalculated.decisions)
	}
	// Of the five typed-in SEVERE values, four are corrected and keep their decision; the one of the threat
	// without a rated path, the five omitted ones and the unlinked one are removed: seven decisions lose theirs.
	if len(released) != 7 {
		t.Fatalf("RecalculateRisks released %d decisions, want 7", len(released))
	}
	for _, d := range released {
		if d.After.RiskValueID.Valid || !d.Before.RiskValueID.Valid || d.After.Version != d.Before.Version+1 {
			t.Fatalf("released decision: before %+v, after %+v", d.Before, d.After)
		}
	}
}

// RecalculateRisks and LockRiskInputs refuse to run outside a transaction: the lock would end with the
// statement, and the risk values would be stored without the change that caused them.
func TestRiskCalculationNeedsATransaction(t *testing.T) {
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
	store := NewStore(pool)
	var id pgtype.UUID
	if err := id.Scan("10000000-0000-4000-8000-0000000000ff"); err != nil {
		t.Fatal(err)
	}
	if err := store.LockRiskInputs(ctx, id); !errors.Is(err, ErrNotInTransaction) {
		t.Fatalf("LockRiskInputs outside a transaction: %v", err)
	}
	if _, err := store.RecalculateRisks(ctx, []pgtype.UUID{id}); !errors.Is(err, ErrNotInTransaction) {
		t.Fatalf("RecalculateRisks outside a transaction: %v", err)
	}
	err = store.Audit(ctx, Actor{}, func(ctx context.Context) (Change, error) {
		if err := store.LockRiskInputs(ctx, id); err != nil {
			return Change{}, err
		}
		_, err := store.RecalculateRisks(ctx, []pgtype.UUID{id})
		return Change{}, err
	})
	if err != nil {
		t.Fatalf("inside Audit: %v", err)
	}
}
