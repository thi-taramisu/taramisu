package handlers_test

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

// Fakes that embed several store interfaces get the handlers.RiskCalculator methods from more than one
// of them; these methods resolve the ambiguity. The fakes link nothing, so there is nothing to
// recalculate; the integration tests check the calculation (risk_calculation_integration_test.go). Each fake
// needs all methods of handlers.RiskCalculator; add a new one to every fake here.

func (healthQueries) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (healthQueries) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (healthQueries) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (healthQueries) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*riskFake) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*riskFake) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*riskFake) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*riskFake) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeAttackAccess) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*fakeAttackAccess) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*fakeAttackAccess) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeAttackAccess) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeDamage) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*fakeDamage) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*fakeDamage) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeDamage) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*itemStore) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*itemStore) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*itemStore) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*itemStore) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeProjects) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*fakeProjects) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*fakeProjects) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeProjects) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeAttackPaths) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*fakeAttackPaths) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*fakeAttackPaths) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeAttackPaths) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeRatings) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*fakeRatings) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*fakeRatings) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeRatings) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeLinks) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*fakeLinks) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*fakeLinks) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*fakeLinks) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (propertyQueries) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (propertyQueries) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (propertyQueries) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (propertyQueries) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*assetStore) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }

func (*assetStore) ThreatScenariosAffectedByRiskInputs(context.Context, db.ThreatScenariosAffectedByRiskInputsParams) ([]pgtype.UUID, error) {
	return nil, nil
}

func (*assetStore) RecalculateRisks(context.Context, []pgtype.UUID) ([]db.ReleasedDecision, error) {
	return nil, nil
}

func (*assetStore) ReleaseRiskValues(context.Context, db.ReleaseRiskValueReferencesParams) ([]db.ReleasedDecision, error) {
	return nil, nil
}

// threatStore only needs the lock: deleting a threat scenario takes it, but recalculates nothing.
func (*threatStore) LockRiskInputs(context.Context, pgtype.UUID) error { return nil }
