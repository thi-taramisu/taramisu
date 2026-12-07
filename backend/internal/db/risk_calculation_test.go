package db

import (
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestRiskScoreFollowsTheRiskMatrix(t *testing.T) {
	// Rows are impacts, columns the attack feasibility from VERY_LOW to HIGH, as in
	// frontend/src/api/riskMatrix.ts.
	feasibilities := []AttackFeasibility{AttackFeasibilityVERYLOW, AttackFeasibilityLOW, AttackFeasibilityMEDIUM, AttackFeasibilityHIGH}
	for impact, want := range map[ImpactRatingValue][4]int32{
		ImpactRatingValueSEVERE:     {2, 3, 4, 5},
		ImpactRatingValueMAJOR:      {1, 2, 3, 4},
		ImpactRatingValueMODERATE:   {1, 2, 2, 3},
		ImpactRatingValueNEGLIGIBLE: {1, 1, 1, 1},
	} {
		for i, feasibility := range feasibilities {
			if got, ok := RiskScore(impact, feasibility); !ok || got != want[i] {
				t.Errorf("RiskScore(%s, %s) = %d, %v; want %d", impact, feasibility, got, ok, want[i])
			}
		}
	}
	for _, feasibility := range feasibilities {
		if score, ok := RiskScore(ImpactRatingValueOMITTED, feasibility); ok {
			t.Errorf("an omitted impact got risk value %d", score)
		}
	}
	if score, ok := RiskScore(ImpactRatingValueSEVERE, ""); ok {
		t.Errorf("an unknown feasibility got risk value %d", score)
	}
}

func TestDecisiveAttackPath(t *testing.T) {
	path := func(n byte, rating AttackFeasibility) ListThreatScenarioAttackPathRatingsRow {
		row := ListThreatScenarioAttackPathRatingsRow{AttackPathID: pgtype.UUID{Bytes: [16]byte{n}, Valid: true}, DisplayNumber: int32(n)}
		if rating != "" {
			row.FeasibilityRating = &rating
		}
		return row
	}
	for _, tc := range []struct {
		name  string
		paths []ListThreatScenarioAttackPathRatingsRow
		want  byte // 0: none
	}{
		{"no paths", nil, 0},
		{"only unrated paths", []ListThreatScenarioAttackPathRatingsRow{path(1, ""), path(2, "")}, 0},
		{"the most feasible wins", []ListThreatScenarioAttackPathRatingsRow{path(1, AttackFeasibilityLOW), path(2, ""), path(3, AttackFeasibilityHIGH), path(4, AttackFeasibilityMEDIUM)}, 3},
		{"the first wins a tie", []ListThreatScenarioAttackPathRatingsRow{path(1, AttackFeasibilityVERYLOW), path(2, AttackFeasibilityMEDIUM), path(3, AttackFeasibilityMEDIUM)}, 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := DecisiveAttackPath(tc.paths)
			if ok != (tc.want != 0) || (ok && got.AttackPathID.Bytes[0] != tc.want) {
				t.Fatalf("got path %d (%v), want %d", got.AttackPathID.Bytes[0], ok, tc.want)
			}
		})
	}
}
