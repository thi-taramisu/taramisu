package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

type AttackPathStore interface {
	Auditor
	RiskCalculator
	GetAttackPathForUpdate(context.Context, db.GetAttackPathForUpdateParams) (db.AttackPath, error)
	GetAttackPathForDelete(context.Context, db.GetAttackPathForDeleteParams) (db.AttackPath, error)
	CreateAttackPath(context.Context, db.CreateAttackPathParams) (db.AttackPath, error)
	GetAttackPath(context.Context, db.GetAttackPathParams) (db.AttackPath, error)
	ListAttackPaths(context.Context, db.ListAttackPathsParams) ([]db.AttackPath, error)
	ReplaceAttackPath(context.Context, db.ReplaceAttackPathParams) (db.AttackPath, error)
	UpdateAttackPath(context.Context, db.UpdateAttackPathParams) (db.AttackPath, error)
	DeleteAttackPath(context.Context, db.DeleteAttackPathParams) (int64, error)
}

type AttackPath struct {
	store  AttackPathStore
	access ProjectAccessStore
}

func NewAttackPath(store AttackPathStore, access ProjectAccessStore) *AttackPath {
	return &AttackPath{store: store, access: access}
}

func (h *AttackPath) Register(api huma.API) {
	const collection = itemPath + "/attack-paths"
	const member = collection + "/{id}"
	api.OpenAPI().Tags = append(api.OpenAPI().Tags, &huma.Tag{
		Name: "Attack Path", Description: "Create, read, replace, update and delete attack paths, their feasibility ratings and threat links.",
	})
	op := func(id, method, path, summary string, status int) huma.Operation {
		return huma.Operation{OperationID: id, Method: method, Path: path, Summary: summary,
			Tags: []string{"Attack Path"}, Security: []map[string][]string{{"bearer": {}}},
			DefaultStatus: status, Errors: []int{http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity}}
	}
	read := InProject(h.access, ScopeItemDefinition, PermRead)
	edit := InProject(h.access, ScopeItemDefinition, PermEdit)
	Register(api, op("list-attack-paths", http.MethodGet, collection, "List attack paths of an item (paginated)", http.StatusOK), read, h.List)
	Register(api, op("create-attack-path", http.MethodPost, collection, "Create an attack path", http.StatusCreated), edit, h.Create)
	Register(api, op("get-attack-path", http.MethodGet, member, "Get an attack path", http.StatusOK), read, h.Get)
	Register(api, op("replace-attack-path", http.MethodPut, member, "Replace an attack path", http.StatusOK), edit, h.Replace)
	patch := op("update-attack-path", http.MethodPatch, member, "Partially update an attack path", http.StatusOK)
	patch.Description = "Omitted fields remain unchanged. analysis_approach and attack_steps_and_weaknesses can be cleared with null."
	Register(api, patch, edit, h.Update)
	Register(api, op("delete-attack-path", http.MethodDelete, member, "Delete an attack path", http.StatusNoContent), edit, h.Delete)
}

const itemPath = "/api/v1/item-definitions/{item_definition_id}"

type AttackPathBody struct {
	InitialRatingMethod      string               `json:"initial_rating_method" enum:"ATTACK_POTENTIAL,CVSS,ATTACK_VECTOR" doc:"Creation-time method used when rating PUT omits rating_method; unaffected by later project default changes"`
	ID                       string               `json:"id" format:"uuid"`
	DisplayID                string               `json:"display_id" readOnly:"true" example:"AP-1" doc:"Readable ID, unique within the project and never reused; assigned on creation"`
	ItemDefinitionID         string               `json:"item_definition_id" format:"uuid"`
	Title                    string               `json:"title"`
	AnalysisApproach         *db.AnalysisApproach `json:"analysis_approach,omitempty" enum:"TOP_DOWN,BOTTOM_UP"`
	IsPartialEarlyStage      bool                 `json:"is_partial_early_stage"`
	AttackStepsAndWeaknesses json.RawMessage      `json:"attack_steps_and_weaknesses,omitempty"`
	Version                  int32                `json:"version" doc:"Raised by every change; send it as If-Match to change or delete the attack path."`
}

type AttackPathOutput struct {
	ETag string `header:"ETag" doc:"Version of the record, to send as If-Match with the next change."`
	Body AttackPathBody
}

type CreateAttackPathOutput struct {
	ETag     string `header:"ETag" doc:"Version of the record, to send as If-Match with the next change."`
	Location string `header:"Location"`
	Body     AttackPathBody
}

type AttackPathListOutput struct {
	Body []AttackPathBody
}

type AttackPathParentPath struct {
	ItemDefinitionID string `path:"item_definition_id" format:"uuid"`
}

type ListAttackPathsInput struct {
	AttackPathParentPath
	Limit  int32 `query:"limit" default:"50" minimum:"1" maximum:"100"`
	Offset int32 `query:"offset" default:"0" minimum:"0" maximum:"2147483647"`
}

type AttackPathIDInput struct {
	AttackPathParentPath
	ID string `path:"id" format:"uuid"`
}

type AttackPathInputBody struct {
	Title                    string               `json:"title" minLength:"1"`
	AnalysisApproach         *db.AnalysisApproach `json:"analysis_approach,omitempty" enum:"TOP_DOWN,BOTTOM_UP"`
	IsPartialEarlyStage      *bool                `json:"is_partial_early_stage,omitempty"`
	AttackStepsAndWeaknesses json.RawMessage      `json:"attack_steps_and_weaknesses,omitempty"`
}

type CreateAttackPathInput struct {
	AttackPathParentPath
	Body struct {
		AttackPathInputBody
		InitialRatingMethod *string `json:"initial_rating_method,omitempty" enum:"ATTACK_POTENTIAL,CVSS,ATTACK_VECTOR" doc:"Overrides the project default for this new path"`
	}
}

type ReplaceAttackPathInput struct {
	IfMatch
	AttackPathIDInput
	Body AttackPathInputBody
}

// OptionalJSON is Optional for arbitrary JSON. The schema stays "any" because it already allows null.
type OptionalJSON struct {
	Optional[json.RawMessage]
}

func (OptionalJSON) Schema(huma.Registry) *huma.Schema { return &huma.Schema{} }

type UpdateAttackPathInput struct {
	IfMatch
	AttackPathIDInput
	Body struct {
		Title                    *string                       `json:"title,omitempty" minLength:"1"`
		AnalysisApproach         Optional[db.AnalysisApproach] `json:"analysis_approach,omitempty" enum:"TOP_DOWN,BOTTOM_UP"`
		IsPartialEarlyStage      *bool                         `json:"is_partial_early_stage,omitempty"`
		AttackStepsAndWeaknesses OptionalJSON                  `json:"attack_steps_and_weaknesses,omitempty"`
	}
}

func (h *AttackPath) Create(ctx context.Context, in *CreateAttackPathInput) (*CreateAttackPathOutput, error) {
	itemID, err := parseUUID(in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	params := attackPathParams(itemID, in.Body.AttackPathInputBody)
	params.InitialRatingMethod = in.Body.InitialRatingMethod
	var p db.AttackPath
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		var err error
		p, err = h.store.CreateAttackPath(ctx, params)
		if err != nil {
			return db.Change{}, err
		}
		return db.Created(db.TargetAttackPath, projectIDFromContext(ctx), p.ID, toAttackPathBody(p)), nil
	})
	if notFound := itemDeletedOnCreate(err); notFound != nil {
		return nil, notFound
	}
	if err != nil {
		return nil, mapAttackPathError(err)
	}
	return &CreateAttackPathOutput{
		ETag:     etag(p.Version),
		Location: "/api/v1/item-definitions/" + in.ItemDefinitionID + "/attack-paths/" + p.ID.String(),
		Body:     toAttackPathBody(p),
	}, nil
}

func (h *AttackPath) List(ctx context.Context, in *ListAttackPathsInput) (*AttackPathListOutput, error) {
	itemID, err := parseUUID(in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	paths, err := h.store.ListAttackPaths(ctx, db.ListAttackPathsParams{ItemDefinitionID: itemID, PageLimit: in.Limit, PageOffset: in.Offset})
	if err != nil {
		return nil, err
	}
	out := &AttackPathListOutput{Body: make([]AttackPathBody, 0, len(paths))}
	for _, p := range paths {
		out.Body = append(out.Body, toAttackPathBody(p))
	}
	return out, nil
}

func (h *AttackPath) Get(ctx context.Context, in *AttackPathIDInput) (*AttackPathOutput, error) {
	id, itemID, err := attackPathIDs(in.ID, in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	p, err := h.store.GetAttackPath(ctx, db.GetAttackPathParams{ID: id, ItemDefinitionID: itemID})
	if err != nil {
		return nil, mapAttackPathError(err)
	}
	return toAttackPathOutput(p), nil
}

func (h *AttackPath) Replace(ctx context.Context, in *ReplaceAttackPathInput) (*AttackPathOutput, error) {
	id, itemID, err := attackPathIDs(in.ID, in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	created := attackPathParams(itemID, in.Body)
	var p db.AttackPath
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		before, err := h.store.GetAttackPathForUpdate(ctx, db.GetAttackPathForUpdateParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		p, err = h.store.ReplaceAttackPath(ctx, db.ReplaceAttackPathParams{
			ID:                       id,
			ItemDefinitionID:         itemID,
			Title:                    created.Title,
			AnalysisApproach:         created.AnalysisApproach,
			IsPartialEarlyStage:      created.IsPartialEarlyStage,
			AttackStepsAndWeaknesses: created.AttackStepsAndWeaknesses,
		})
		if err != nil {
			return db.Change{}, err
		}
		var change db.Change
		change, p = updated(db.TargetAttackPath, projectIDFromContext(ctx), p.ID, before, p, toAttackPathBody)
		return change, nil
	})
	if err != nil {
		return nil, mapAttackPathError(err)
	}
	return toAttackPathOutput(p), nil
}

func (h *AttackPath) Update(ctx context.Context, in *UpdateAttackPathInput) (*AttackPathOutput, error) {
	id, itemID, err := attackPathIDs(in.ID, in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	params := db.UpdateAttackPathParams{ID: id, ItemDefinitionID: itemID, Title: in.Body.Title}
	params.SetAnalysisApproach = in.Body.AnalysisApproach.Set
	params.AnalysisApproach = in.Body.AnalysisApproach.Value
	params.IsPartialEarlyStage = in.Body.IsPartialEarlyStage
	params.SetAttackStepsAndWeaknesses = in.Body.AttackStepsAndWeaknesses.Set
	if v := in.Body.AttackStepsAndWeaknesses.Value; v != nil {
		params.AttackStepsAndWeaknesses = *v
	}
	var p db.AttackPath
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		before, err := h.store.GetAttackPathForUpdate(ctx, db.GetAttackPathForUpdateParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		p, err = h.store.UpdateAttackPath(ctx, params)
		if err != nil {
			return db.Change{}, err
		}
		var change db.Change
		change, p = updated(db.TargetAttackPath, projectIDFromContext(ctx), p.ID, before, p, toAttackPathBody)
		return change, nil
	})
	if err != nil {
		return nil, mapAttackPathError(err)
	}
	return toAttackPathOutput(p), nil
}

func (h *AttackPath) Delete(ctx context.Context, in *DeleteAttackPathInput) (*struct{}, error) {
	id, itemID, err := attackPathIDs(in.ID, in.ItemDefinitionID)
	if err != nil {
		return nil, err
	}
	err = audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		if err := h.store.LockRiskInputs(ctx, itemID); err != nil {
			return db.Change{}, err
		}
		before, err := h.store.GetAttackPathForDelete(ctx, db.GetAttackPathForDeleteParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		// The deletion removes the path's links and rating, so its threat scenarios are found before.
		threats, err := h.store.ThreatScenariosAffectedByRiskInputs(ctx, db.ThreatScenariosAffectedByRiskInputsParams{AttackPathID: id})
		if err != nil {
			return db.Change{}, err
		}
		n, err := h.store.DeleteAttackPath(ctx, db.DeleteAttackPathParams{ID: id, ItemDefinitionID: itemID})
		if err != nil {
			return db.Change{}, err
		}
		if n == 0 {
			return db.Change{}, pgx.ErrNoRows
		}
		also, err := recalculateRisks(ctx, h.store, threats...)
		if err != nil {
			return db.Change{}, err
		}
		change := db.Deleted(db.TargetAttackPath, projectIDFromContext(ctx), before.ID, toAttackPathBody(before))
		change.Also = also
		return change, nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, huma.Error404NotFound("attack path not found")
	}
	if err != nil {
		return nil, err
	}
	return nil, nil
}

func attackPathIDs(pathID, itemIDStr string) (id, itemID pgtype.UUID, err error) {
	if id, err = parseUUID(pathID); err != nil {
		return
	}
	itemID, err = parseUUID(itemIDStr)
	return
}

func attackPathParams(itemID pgtype.UUID, body AttackPathInputBody) db.CreateAttackPathParams {
	params := db.CreateAttackPathParams{
		ItemDefinitionID:         itemID,
		Title:                    body.Title,
		IsPartialEarlyStage:      body.IsPartialEarlyStage == nil || *body.IsPartialEarlyStage,
		AttackStepsAndWeaknesses: body.AttackStepsAndWeaknesses,
	}
	params.AnalysisApproach = body.AnalysisApproach
	return params
}

func mapAttackPathError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return huma.Error404NotFound("attack path not found")
	}
	return err
}

func toAttackPathBody(p db.AttackPath) AttackPathBody {
	out := AttackPathBody{
		Version:             p.Version,
		InitialRatingMethod: p.InitialRatingMethod,
		ID:                  p.ID.String(),
		DisplayID:           displayID(displayPrefixAttackPath, p.DisplayNumber),
		ItemDefinitionID:    p.ItemDefinitionID.String(),
		Title:               p.Title,
		IsPartialEarlyStage: p.IsPartialEarlyStage,
	}
	out.AnalysisApproach = p.AnalysisApproach
	if len(p.AttackStepsAndWeaknesses) > 0 {
		out.AttackStepsAndWeaknesses = json.RawMessage(p.AttackStepsAndWeaknesses)
	}
	return out
}

func toAttackPathOutput(p db.AttackPath) *AttackPathOutput {
	return &AttackPathOutput{ETag: etag(p.Version), Body: toAttackPathBody(p)}
}

// DeleteAttackPathInput identifies the record to delete and the version the deletion is based on.
type DeleteAttackPathInput struct {
	AttackPathIDInput
	IfMatch
}
