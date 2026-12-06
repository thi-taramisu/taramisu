package handlers

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

type DamageScenarioStore interface {
	Auditor
	RiskCalculator
	GetDamageScenarioForUpdate(context.Context, db.GetDamageScenarioForUpdateParams) (db.DamageScenario, error)
	GetDamageScenarioForDelete(context.Context, db.GetDamageScenarioForDeleteParams) (db.DamageScenario, error)
	CreateDamageScenario(context.Context, db.CreateDamageScenarioParams) (db.DamageScenario, error)
	GetDamageScenario(context.Context, db.GetDamageScenarioParams) (db.DamageScenario, error)
	ListDamageScenarios(context.Context, db.ListDamageScenariosParams) ([]db.DamageScenario, error)
	ReplaceDamageScenario(context.Context, db.ReplaceDamageScenarioParams) (db.DamageScenario, error)
	UpdateDamageScenario(context.Context, db.UpdateDamageScenarioParams) (db.DamageScenario, error)
	DeleteDamageScenario(context.Context, db.DeleteDamageScenarioParams) (int64, error)
}

type DamageScenario struct {
	store  DamageScenarioStore
	access ProjectAccessStore
}

func NewDamageScenario(store DamageScenarioStore, access ProjectAccessStore) *DamageScenario {
	return &DamageScenario{store: store, access: access}
}

func (h *DamageScenario) Register(api huma.API) {
	const collection = "/api/v1/item-definitions/{item_definition_id}/damage-scenarios"
	const member = collection + "/{id}"
	api.OpenAPI().Tags = append(api.OpenAPI().Tags, &huma.Tag{
		Name: "Damage Scenario", Description: "Create, read, replace, update and delete damage scenarios of an item definition.",
	})
	op := func(id, method, path, summary string, status int) huma.Operation {
		return huma.Operation{OperationID: id, Method: method, Path: path, Summary: summary,
			Tags: []string{"Damage Scenario"}, Security: []map[string][]string{{"bearer": {}}},
			DefaultStatus: status, Errors: []int{http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity}}
	}
	read := InProject(h.access, ScopeItemDefinition, PermRead)
	edit := InProject(h.access, ScopeItemDefinition, PermEdit)
	Register(api, op("list-damage-scenarios", http.MethodGet, collection, "List damage scenarios of an item definition (paginated)", http.StatusOK), read, h.List)
	Register(api, op("create-damage-scenario", http.MethodPost, collection, "Create a damage scenario", http.StatusCreated), edit, h.Create)
	Register(api, op("get-damage-scenario", http.MethodGet, member, "Get a damage scenario", http.StatusOK), read, h.Get)
	Register(api, op("replace-damage-scenario", http.MethodPut, member, "Replace a damage scenario", http.StatusOK), edit, h.Replace)
	Register(api, op("update-damage-scenario", http.MethodPatch, member, "Partially update a damage scenario", http.StatusOK), edit, h.Update)
	Register(api, op("delete-damage-scenario", http.MethodDelete, member, "Delete a damage scenario with its impact ratings and links", http.StatusNoContent), edit, h.Delete)
}

type DamageScenarioBody struct {
	ID                           string  `json:"id" format:"uuid"`
	DisplayID                    string  `json:"display_id" readOnly:"true" example:"DS-1" doc:"Readable ID, unique within the project and never reused; assigned on creation"`
	ItemDefinitionID             string  `json:"item_definition_id" format:"uuid"`
	Title                        string  `json:"title"`
	FunctionalityAdverseRelation *string `json:"functionality_adverse_relation,omitempty"`
	RoadUserHarmDescription      *string `json:"road_user_harm_description,omitempty"`
	Version                      int32   `json:"version" doc:"Raised by every change; send it as If-Match to change or delete the damage scenario."`
}

type DamageScenarioOutput struct {
	ETag string `header:"ETag" doc:"Version of the record, to send as If-Match with the next change."`
	Body DamageScenarioBody
}

type CreateDamageScenarioOutput struct {
	ETag     string `header:"ETag" doc:"Version of the record, to send as If-Match with the next change."`
	Location string `header:"Location"`
	Body     DamageScenarioBody
}

type DamageScenarioListOutput struct {
	Body []DamageScenarioBody
}

type DamageScenarioParent struct {
	ItemDefinitionID string `path:"item_definition_id" format:"uuid"`
}

type ListDamageScenariosInput struct {
	DamageScenarioParent
	Limit  int32 `query:"limit" default:"50" minimum:"1" maximum:"100"`
	Offset int32 `query:"offset" default:"0" minimum:"0" maximum:"2147483647"`
}

type DamageScenarioIDInput struct {
	DamageScenarioParent
	ID string `path:"id" format:"uuid"`
}

type DamageScenarioFields struct {
	Title                        string  `json:"title" minLength:"1" pattern:"\\S"`
	FunctionalityAdverseRelation *string `json:"functionality_adverse_relation,omitempty"`
	RoadUserHarmDescription      *string `json:"road_user_harm_description,omitempty"`
}

type CreateDamageScenarioInput struct {
	DamageScenarioParent
	Body DamageScenarioFields
}

type ReplaceDamageScenarioInput struct {
	IfMatch
	DamageScenarioIDInput
	Body DamageScenarioFields
}

type UpdateDamageScenarioInput struct {
	IfMatch
	DamageScenarioIDInput
	Body struct {
		Title                        *string          `json:"title,omitempty" minLength:"1" pattern:"\\S"`
		FunctionalityAdverseRelation Optional[string] `json:"functionality_adverse_relation,omitempty"`
		RoadUserHarmDescription      Optional[string] `json:"road_user_harm_description,omitempty"`
	}
}

func (h *DamageScenario) Create(ctx context.Context, in *CreateDamageScenarioInput) (*CreateDamageScenarioOutput, error) {
	itemID, err := parseUUID(in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	var d db.DamageScenario
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		var err error
		d, err = h.store.CreateDamageScenario(ctx, db.CreateDamageScenarioParams{
			ItemDefinitionID:             itemID,
			Title:                        in.Body.Title,
			FunctionalityAdverseRelation: in.Body.FunctionalityAdverseRelation,
			RoadUserHarmDescription:      in.Body.RoadUserHarmDescription,
		})
		if err != nil {
			return db.Change{}, err
		}
		return db.Created(db.TargetDamageScenario, projectIDFromContext(ctx), d.ID, toDamageScenarioBody(d)), nil
	})
	if notFound := itemDeletedOnCreate(err); notFound != nil {
		return nil, notFound
	}
	if err != nil {
		return nil, err
	}
	return &CreateDamageScenarioOutput{
		ETag:     etag(d.Version),
		Location: "/api/v1/item-definitions/" + in.ItemDefinitionID + "/damage-scenarios/" + d.ID.String(),
		Body:     toDamageScenarioBody(d),
	}, nil
}

func (h *DamageScenario) List(ctx context.Context, in *ListDamageScenariosInput) (*DamageScenarioListOutput, error) {
	itemID, err := parseUUID(in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	scenarios, err := h.store.ListDamageScenarios(ctx, db.ListDamageScenariosParams{ItemDefinitionID: itemID, PageLimit: in.Limit, PageOffset: in.Offset})
	if err != nil {
		return nil, err
	}
	out := &DamageScenarioListOutput{Body: make([]DamageScenarioBody, 0, len(scenarios))}
	for _, d := range scenarios {
		out.Body = append(out.Body, toDamageScenarioBody(d))
	}
	return out, nil
}

func (h *DamageScenario) Get(ctx context.Context, in *DamageScenarioIDInput) (*DamageScenarioOutput, error) {
	id, itemID, err := parseDamageScenarioIDs(in)
	if err != nil {
		return nil, err
	}
	d, err := h.store.GetDamageScenario(ctx, db.GetDamageScenarioParams{ID: id, ItemDefinitionID: itemID})
	if err != nil {
		return nil, mapDamageScenarioError(err)
	}
	return toDamageScenarioOutput(d), nil
}

func (h *DamageScenario) Replace(ctx context.Context, in *ReplaceDamageScenarioInput) (*DamageScenarioOutput, error) {
	id, itemID, err := parseDamageScenarioIDs(&in.DamageScenarioIDInput)
	if err != nil {
		return nil, err
	}
	var d db.DamageScenario
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		before, err := h.store.GetDamageScenarioForUpdate(ctx, db.GetDamageScenarioForUpdateParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		d, err = h.store.ReplaceDamageScenario(ctx, db.ReplaceDamageScenarioParams{
			ID:                           id,
			ItemDefinitionID:             itemID,
			Title:                        in.Body.Title,
			FunctionalityAdverseRelation: in.Body.FunctionalityAdverseRelation,
			RoadUserHarmDescription:      in.Body.RoadUserHarmDescription,
		})
		if err != nil {
			return db.Change{}, err
		}
		var change db.Change
		change, d = updated(db.TargetDamageScenario, projectIDFromContext(ctx), d.ID, before, d, toDamageScenarioBody)
		return change, nil
	})
	if err != nil {
		return nil, mapDamageScenarioError(err)
	}
	return toDamageScenarioOutput(d), nil
}

func (h *DamageScenario) Update(ctx context.Context, in *UpdateDamageScenarioInput) (*DamageScenarioOutput, error) {
	id, itemID, err := parseDamageScenarioIDs(&in.DamageScenarioIDInput)
	if err != nil {
		return nil, err
	}
	var d db.DamageScenario
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		before, err := h.store.GetDamageScenarioForUpdate(ctx, db.GetDamageScenarioForUpdateParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		d, err = h.store.UpdateDamageScenario(ctx, db.UpdateDamageScenarioParams{
			ID:                              id,
			ItemDefinitionID:                itemID,
			Title:                           in.Body.Title,
			SetFunctionalityAdverseRelation: in.Body.FunctionalityAdverseRelation.Set,
			FunctionalityAdverseRelation:    in.Body.FunctionalityAdverseRelation.Value,
			SetRoadUserHarmDescription:      in.Body.RoadUserHarmDescription.Set,
			RoadUserHarmDescription:         in.Body.RoadUserHarmDescription.Value,
		})
		if err != nil {
			return db.Change{}, err
		}
		var change db.Change
		change, d = updated(db.TargetDamageScenario, projectIDFromContext(ctx), d.ID, before, d, toDamageScenarioBody)
		return change, nil
	})
	if err != nil {
		return nil, mapDamageScenarioError(err)
	}
	return toDamageScenarioOutput(d), nil
}

func (h *DamageScenario) Delete(ctx context.Context, in *DeleteDamageScenarioInput) (*struct{}, error) {
	id, itemID, err := parseDamageScenarioIDs(&in.DamageScenarioIDInput)
	if err != nil {
		return nil, err
	}
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		if err := h.store.LockRiskInputs(ctx, itemID); err != nil {
			return db.Change{}, err
		}
		before, err := h.store.GetDamageScenarioForDelete(ctx, db.GetDamageScenarioForDeleteParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		// Its impact ratings and their risk values are deleted with it; the other risk values do not depend on it.
		also, err := releaseRiskValues(ctx, h.store, db.ReleaseRiskValueReferencesParams{DamageScenarioID: id})
		if err != nil {
			return db.Change{}, err
		}
		n, err := h.store.DeleteDamageScenario(ctx, db.DeleteDamageScenarioParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if n == 0 {
			return db.Change{}, pgx.ErrNoRows
		}
		change := db.Deleted(db.TargetDamageScenario, projectIDFromContext(ctx), before.ID, toDamageScenarioBody(before))
		change.Also = also
		return change, nil
	})
	if err != nil {
		return nil, mapDamageScenarioError(err)
	}
	return nil, nil
}

func parseDamageScenarioIDs(in *DamageScenarioIDInput) (id, itemID pgtype.UUID, err error) {
	if id, err = parseUUID(in.ID); err != nil {
		return
	}
	itemID, err = parseUUID(in.ItemDefinitionID)
	return
}

func mapDamageScenarioError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return huma.Error404NotFound("damage scenario not found")
	}
	return err
}

func toDamageScenarioBody(d db.DamageScenario) DamageScenarioBody {
	return DamageScenarioBody{
		Version:                      d.Version,
		ID:                           d.ID.String(),
		DisplayID:                    displayID(displayPrefixDamageScenario, d.DisplayNumber),
		ItemDefinitionID:             d.ItemDefinitionID.String(),
		Title:                        d.Title,
		FunctionalityAdverseRelation: d.FunctionalityAdverseRelation,
		RoadUserHarmDescription:      d.RoadUserHarmDescription,
	}
}

func toDamageScenarioOutput(d db.DamageScenario) *DamageScenarioOutput {
	return &DamageScenarioOutput{ETag: etag(d.Version), Body: toDamageScenarioBody(d)}
}

// DeleteDamageScenarioInput identifies the record to delete and the version the deletion is based on.
type DeleteDamageScenarioInput struct {
	DamageScenarioIDInput
	IfMatch
}
