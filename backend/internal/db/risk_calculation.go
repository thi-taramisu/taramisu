package db

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// ErrNotInTransaction is returned by the risk calculation outside a transaction: its lock would end with the
// statement, and the risk values would be stored apart from the change that caused them.
var ErrNotInTransaction = errors.New("db: risk calculation outside a transaction")

// riskMatrix maps an impact and an attack feasibility to a risk value from 1 (lowest) to 5 (highest),
// following the example risk matrix of ISO/SAE 21434:2021 15.8. The frontend shows the same matrix
// (frontend/src/api/riskMatrix.ts), and the migration that calculated the existing risk values once
// (db/migrations/20261130203005_calculate_existing_risks.sql) has it as SQL.
var riskMatrix = map[ImpactRatingValue]map[AttackFeasibility]int32{
	ImpactRatingValueSEVERE:     {AttackFeasibilityVERYLOW: 2, AttackFeasibilityLOW: 3, AttackFeasibilityMEDIUM: 4, AttackFeasibilityHIGH: 5},
	ImpactRatingValueMAJOR:      {AttackFeasibilityVERYLOW: 1, AttackFeasibilityLOW: 2, AttackFeasibilityMEDIUM: 3, AttackFeasibilityHIGH: 4},
	ImpactRatingValueMODERATE:   {AttackFeasibilityVERYLOW: 1, AttackFeasibilityLOW: 2, AttackFeasibilityMEDIUM: 2, AttackFeasibilityHIGH: 3},
	ImpactRatingValueNEGLIGIBLE: {AttackFeasibilityVERYLOW: 1, AttackFeasibilityLOW: 1, AttackFeasibilityMEDIUM: 1, AttackFeasibilityHIGH: 1},
}

// RiskScore returns the risk value of an impact and an attack feasibility. An omitted impact
// (PM-15-07) or an unknown value has none.
func RiskScore(impact ImpactRatingValue, feasibility AttackFeasibility) (int32, bool) {
	score, ok := riskMatrix[impact][feasibility]
	return score, ok
}

// feasibilityRank orders the attack feasibility ratings from the least to the most feasible. The enum
// in db/schema.sql is declared the other way round, so it is not compared directly.
var feasibilityRank = map[AttackFeasibility]int{
	AttackFeasibilityVERYLOW: 1, AttackFeasibilityLOW: 2, AttackFeasibilityMEDIUM: 3, AttackFeasibilityHIGH: 4,
}

// MoreFeasible tells whether attack feasibility a is higher than b.
func MoreFeasible(a, b AttackFeasibility) bool { return feasibilityRank[a] > feasibilityRank[b] }

// DecisiveAttackPath returns the attack path that decides the attack feasibility of its threat
// scenario: the most feasible rated one (ISO/SAE 21434 15.8.2 NOTE 2), or on equal feasibility the
// first in the given order. Partial early-stage paths count like the others. ok is false while none
// of them is rated.
func DecisiveAttackPath(paths []ListThreatScenarioAttackPathRatingsRow) (decisive ListThreatScenarioAttackPathRatingsRow, ok bool) {
	for _, path := range paths {
		if path.FeasibilityRating == nil {
			continue
		}
		if !ok || MoreFeasible(*path.FeasibilityRating, *decisive.FeasibilityRating) {
			decisive, ok = path, true
		}
	}
	return decisive, ok
}

// ReleasedDecision is a treatment decision whose risk value was removed: After is the decision as it
// is now, without the reference; Before is it as it was.
type ReleasedDecision struct{ Before, After RiskTreatmentDecision }

func releasedDecisions(rows []ReleaseRiskValueReferencesRow) []ReleasedDecision {
	out := make([]ReleasedDecision, 0, len(rows))
	for _, row := range rows {
		after := RiskTreatmentDecision{
			ID: row.ID, ThreatScenarioID: row.ThreatScenarioID, RiskValueID: row.RiskValueID, TreatmentOption: row.TreatmentOption,
			DecisionRationale: row.DecisionRationale, IsCybersecurityClaim: row.IsCybersecurityClaim, Version: row.Version,
		}
		before := after
		before.RiskValueID, before.Version = row.ReleasedRiskValueID, row.Version-1
		out = append(out, ReleasedDecision{Before: before, After: after})
	}
	return out
}

// LockRiskInputs serializes the changes of what the risk values of an item are calculated from, until
// the transaction of ctx ends (docs/internal/dev-workflow/risk-api.md#risk-calculation). Call it first in
// the function passed to Audit, before reading or writing anything.
func (s *Store) LockRiskInputs(ctx context.Context, itemDefinitionID pgtype.UUID) error {
	if !s.inTransaction(ctx) {
		return ErrNotInTransaction
	}
	return s.Queries.LockRiskInputs(ctx, itemDefinitionID)
}

// LockRiskInputsOfThreatScenario takes the lock of LockRiskInputs for the item of a threat scenario. The handlers
// of treatment decisions take it before they write a decision, so a decision cannot refer to a risk value that a
// concurrent recalculation is removing.
func (s *Store) LockRiskInputsOfThreatScenario(ctx context.Context, threatScenarioID pgtype.UUID) error {
	if !s.inTransaction(ctx) {
		return ErrNotInTransaction
	}
	return s.Queries.LockRiskInputsOfThreatScenario(ctx, threatScenarioID)
}

// ReleaseRiskValues clears the references of treatment decisions to the risk values that a deletion is
// about to remove (those of an impact rating or of a damage scenario), so the deletion changes no
// decision silently.
func (s *Store) ReleaseRiskValues(ctx context.Context, arg ReleaseRiskValueReferencesParams) ([]ReleasedDecision, error) {
	rows, err := s.ReleaseRiskValueReferences(ctx, arg)
	return releasedDecisions(rows), err
}

// RecalculateRisks determines the risk values of the threat scenarios again after a change of what
// they are calculated from, and stores them in the transaction of ctx: one per rated impact rating of a
// linked damage scenario, combined with the feasibility of the decisive linked attack path
// (ISO/SAE 21434 15.8.2 NOTE 1 and 2). A threat scenario without a rated attack path has no risk
// values. Risk values that no longer apply are removed; the others keep their ID, and their version
// unless the score changed. It returns the treatment decisions that lost their risk value.
//
// Call it in the function passed to Audit, after LockRiskInputs for the item of the threat scenarios and
// after the change. The risk values themselves are not recorded as audit events; the event of the change
// that caused them is, together with the released decisions (docs/internal/architecture/audit.md).
func (s *Store) RecalculateRisks(ctx context.Context, threatScenarioIDs []pgtype.UUID) ([]ReleasedDecision, error) {
	if !s.inTransaction(ctx) {
		return nil, ErrNotInTransaction
	}
	if len(threatScenarioIDs) == 0 {
		return nil, nil
	}
	paths, err := s.ListThreatScenarioAttackPathRatings(ctx, threatScenarioIDs)
	if err != nil {
		return nil, err
	}
	pathsOf := map[pgtype.UUID][]ListThreatScenarioAttackPathRatingsRow{}
	for _, path := range paths {
		pathsOf[path.ThreatScenarioID] = append(pathsOf[path.ThreatScenarioID], path)
	}
	impacts, err := s.ListThreatScenarioRatedImpacts(ctx, threatScenarioIDs)
	if err != nil {
		return nil, err
	}
	type key struct{ threat, impact pgtype.UUID }
	keep := map[key]bool{}
	var calculated UpsertCalculatedRiskValuesParams
	for _, impact := range impacts {
		decisive, rated := DecisiveAttackPath(pathsOf[impact.ThreatScenarioID])
		if !rated || impact.RatingValue == nil {
			continue
		}
		score, ok := RiskScore(*impact.RatingValue, *decisive.FeasibilityRating)
		if !ok {
			continue
		}
		keep[key{impact.ThreatScenarioID, impact.ImpactRatingID}] = true
		calculated.ThreatScenarioIds = append(calculated.ThreatScenarioIds, impact.ThreatScenarioID)
		calculated.ImpactRatingIds = append(calculated.ImpactRatingIds, impact.ImpactRatingID)
		calculated.RiskScores = append(calculated.RiskScores, score)
	}
	existing, err := s.ListRiskValuesOfThreatScenarios(ctx, threatScenarioIDs)
	if err != nil {
		return nil, err
	}
	var stale []pgtype.UUID
	for _, value := range existing {
		if !keep[key{value.ThreatScenarioID, value.ImpactRatingID}] {
			stale = append(stale, value.ID)
		}
	}
	var released []ReleasedDecision
	if len(stale) > 0 {
		if released, err = s.ReleaseRiskValues(ctx, ReleaseRiskValueReferencesParams{RiskValueIds: stale}); err != nil {
			return nil, err
		}
		if err := s.DeleteRiskValues(ctx, stale); err != nil {
			return nil, err
		}
	}
	if len(calculated.ThreatScenarioIds) > 0 {
		if err := s.UpsertCalculatedRiskValues(ctx, calculated); err != nil {
			return nil, err
		}
	}
	return released, nil
}

// ThreatScenarioRisks is what GET /threat-scenarios/{id}/risks shows: the linked attack paths with their
// feasibility, and the risk values.
type ThreatScenarioRisks struct {
	AttackPaths []ListThreatScenarioAttackPathRatingsRow
	RiskValues  []RiskValue
}

// GetThreatScenarioRisks reads the attack paths and the risk values of a threat scenario in one read-only
// snapshot, so the feasibility always matches the risk values.
func (s *Store) GetThreatScenarioRisks(ctx context.Context, threatScenarioID pgtype.UUID) (ThreatScenarioRisks, error) {
	tx, err := s.conn.Begin(ctx)
	if err != nil {
		return ThreatScenarioRisks{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// A Store built on a pgx.Tx (as in tests) is already inside a transaction, where the level can no longer be set.
	if _, inTx := s.conn.(pgx.Tx); !inTx {
		if _, err := tx.Exec(ctx, "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"); err != nil {
			return ThreatScenarioRisks{}, err
		}
	}
	q := s.WithTx(tx)
	paths, err := q.ListThreatScenarioAttackPathRatings(ctx, []pgtype.UUID{threatScenarioID})
	if err != nil {
		return ThreatScenarioRisks{}, err
	}
	values, err := q.ListRiskValuesOfThreatScenarios(ctx, []pgtype.UUID{threatScenarioID})
	return ThreatScenarioRisks{AttackPaths: paths, RiskValues: values}, err
}
