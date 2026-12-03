package handlers

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

// RiskCalculator keeps the risk values of threat scenarios up to date (db.Store). The handlers of what risk
// values are calculated from use it in the function passed to audit: impact ratings, feasibility ratings,
// attack paths, damage scenarios, and the links of threat scenarios to damage scenarios and attack paths.
// They call LockRiskInputs first, then change, then recalculate, and record the treatment decisions that
// lost their risk value as further events of their change (db.Change.Also).
type RiskCalculator interface {
	LockRiskInputs(context.Context, pgtype.UUID) error
	ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error)
	RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error)
	ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error)
}

// recalculateRisksOf recalculates the threat scenarios linked to the damage scenario or attack path in
// inputs and returns the events of the decisions that lost their risk value.
func recalculateRisksOf(ctx context.Context, c RiskCalculator, inputs db.ThreatScenariosAffectedByRiskInputsParams) ([]db.Change, error) {
	threats, err := c.ThreatScenariosAffectedByRiskInputs(ctx, inputs)
	if err != nil {
		return nil, err
	}
	return recalculateRisks(ctx, c, threats...)
}

// recalculateRisks recalculates the threat scenarios and returns the events of the decisions that lost
// their risk value.
func recalculateRisks(ctx context.Context, c RiskCalculator, threats ...pgtype.UUID) ([]db.Change, error) {
	released, err := c.RecalculateRisks(ctx, threats)
	return decisionChanges(ctx, released), err
}

// releaseRiskValues clears the references to the risk values that a deletion is about to remove and
// returns the events of the decisions that lost them.
func releaseRiskValues(ctx context.Context, c RiskCalculator, of db.ReleaseRiskValueReferencesParams) ([]db.Change, error) {
	released, err := c.ReleaseRiskValues(ctx, of)
	return decisionChanges(ctx, released), err
}

func decisionChanges(ctx context.Context, released []db.ReleasedDecision) []db.Change {
	changes := make([]db.Change, 0, len(released))
	for _, decision := range released {
		changes = append(changes, db.Updated(db.TargetRiskTreatmentDecision, projectIDFromContext(ctx), decision.After.ID,
			toRiskTreatmentDecision(decision.Before), toRiskTreatmentDecision(decision.After)))
	}
	return changes
}
