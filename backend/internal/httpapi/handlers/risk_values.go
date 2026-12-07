package handlers

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

// RiskValueStore reads the risk values that the backend calculates (db.Store.RecalculateRisks). The API
// does not change them.
type RiskValueStore interface {
	GetRiskValue(context.Context, db.GetRiskValueParams) (db.RiskValue, error)
	ListRiskValues(context.Context, db.ListRiskValuesParams) ([]db.RiskValue, error)
	GetThreatScenarioRisks(context.Context, pgtype.UUID) (db.ThreatScenarioRisks, error)
}
type RiskValues struct {
	store  RiskValueStore
	access ProjectAccessStore
}

func NewRiskValues(store RiskValueStore, access ProjectAccessStore) *RiskValues {
	return &RiskValues{store: store, access: access}
}

type RiskValue struct {
	ID                  string                     `json:"id" format:"uuid"`
	ThreatScenarioID    string                     `json:"threat_scenario_id" format:"uuid"`
	ImpactRatingID      string                     `json:"impact_rating_id" format:"uuid"`
	RiskScore           int32                      `json:"risk_score" minimum:"1" maximum:"5"`
	DeterminationMethod db.RiskDeterminationMethod `json:"determination_method" enum:"RISK_MATRIX,RISK_FORMULA"`
	Version             int32                      `json:"version" doc:"Raised when a recalculation changes the score."`
}
type RiskValueOutput struct {
	ETag string `header:"ETag" doc:"Version of the record."`
	Body RiskValue
}
type ListRiskValuesOutput struct{ Body []RiskValue }

// ThreatScenarioRisks is what the risk values of a threat scenario are calculated from, and the result.
type ThreatScenarioRisks struct {
	Feasibility  *ThreatScenarioFeasibility `json:"feasibility,omitempty" doc:"Aggregated attack feasibility: that of the most feasible rated linked attack path (ISO/SAE 21434 15.8.2 NOTE 2); missing while none is rated."`
	MaxRiskScore *int32                     `json:"max_risk_score,omitempty" minimum:"1" maximum:"5" doc:"Highest risk value of the threat scenario; missing while it has none."`
	AttackPaths  []RiskAttackPath           `json:"attack_paths" nullable:"false" doc:"Linked attack paths in display order."`
	RiskValues   []RiskValue                `json:"risk_values" nullable:"false" doc:"One per rated impact rating of a linked damage scenario once the feasibility is known."`
}
type ThreatScenarioFeasibility struct {
	Rating       db.AttackFeasibility `json:"rating" enum:"HIGH,MEDIUM,LOW,VERY_LOW"`
	AttackPathID string               `json:"attack_path_id" format:"uuid" doc:"The decisive attack path; on equal feasibility the first in display order."`
}
type RiskAttackPath struct {
	ID                  string                `json:"id" format:"uuid"`
	FeasibilityRating   *db.AttackFeasibility `json:"feasibility_rating" nullable:"true" enum:"HIGH,MEDIUM,LOW,VERY_LOW" doc:"Null while the attack path is not rated."`
	IsPartialEarlyStage bool                  `json:"is_partial_early_stage"`
}
type ThreatScenarioRisksOutput struct{ Body ThreatScenarioRisks }

func toRiskValue(row db.RiskValue) RiskValue {
	return RiskValue{Version: row.Version, ID: row.ID.String(), ThreatScenarioID: row.ThreatScenarioID.String(),
		ImpactRatingID: row.ImpactRatingID.String(), RiskScore: row.RiskScore, DeterminationMethod: row.DeterminationMethod}
}
func (h *RiskValues) Register(api huma.API) {
	const collection = riskScenarioPath + "/risk-values"
	const member = collection + "/{id}"
	read := InProject(h.access, ScopeThreatScenario, PermRead)
	calculated := "The backend calculates risk values when an impact rating, a feasibility rating, or a link of the threat scenario changes."
	list := riskOperation("list-risk-values", http.MethodGet, collection, "List risk values")
	list.Description = calculated
	Register(api, list, read, h.List)
	Register(api, riskOperation("get-risk-value", http.MethodGet, member, "Get risk value"), read, h.Get)
	risks := riskOperation("get-threat-scenario-risks", http.MethodGet, riskScenarioPath+"/risks", "Get the calculated risks of a threat scenario")
	risks.Description = calculated + " The response also has the aggregated attack feasibility and the highest risk value, which are calculated when read."
	Register(api, risks, read, h.Risks)
}
func (h *RiskValues) List(ctx context.Context, in *RiskListInput) (*ListRiskValuesOutput, error) {
	scenario := riskUUID(in.ThreatScenarioID)
	rows, err := h.store.ListRiskValues(ctx, db.ListRiskValuesParams{ThreatScenarioID: scenario, PageLimit: in.Limit, PageOffset: in.Offset})
	if err != nil {
		return nil, riskError(err)
	}
	out := &ListRiskValuesOutput{Body: make([]RiskValue, 0, len(rows))}
	for _, row := range rows {
		out.Body = append(out.Body, toRiskValue(row))
	}
	return out, nil
}
func (h *RiskValues) Get(ctx context.Context, in *RiskResourcePath) (*RiskValueOutput, error) {
	scenario := riskUUID(in.ThreatScenarioID)
	row, err := h.store.GetRiskValue(ctx, db.GetRiskValueParams{ThreatScenarioID: scenario, ID: riskUUID(in.ID)})
	if err != nil {
		return nil, riskError(err)
	}
	return &RiskValueOutput{ETag: etag(row.Version), Body: toRiskValue(row)}, nil
}

// Risks returns the risks of a threat scenario. The access check has already found the threat scenario.
func (h *RiskValues) Risks(ctx context.Context, in *RiskScenarioPath) (*ThreatScenarioRisksOutput, error) {
	scenario := riskUUID(in.ThreatScenarioID)
	risks, err := h.store.GetThreatScenarioRisks(ctx, scenario)
	if err != nil {
		return nil, riskError(err)
	}
	paths, values := risks.AttackPaths, risks.RiskValues
	out := ThreatScenarioRisks{AttackPaths: make([]RiskAttackPath, 0, len(paths)), RiskValues: make([]RiskValue, 0, len(values))}
	for _, path := range paths {
		out.AttackPaths = append(out.AttackPaths, RiskAttackPath{ID: path.AttackPathID.String(), FeasibilityRating: path.FeasibilityRating, IsPartialEarlyStage: path.IsPartialEarlyStage})
	}
	if decisive, ok := db.DecisiveAttackPath(paths); ok {
		out.Feasibility = &ThreatScenarioFeasibility{Rating: *decisive.FeasibilityRating, AttackPathID: decisive.AttackPathID.String()}
	}
	for _, value := range values {
		out.RiskValues = append(out.RiskValues, toRiskValue(value))
		if out.MaxRiskScore == nil || value.RiskScore > *out.MaxRiskScore {
			score := value.RiskScore
			out.MaxRiskScore = &score
		}
	}
	return &ThreatScenarioRisksOutput{Body: out}, nil
}
