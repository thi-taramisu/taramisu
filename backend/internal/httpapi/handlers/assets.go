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

type AssetStore interface {
	Auditor
	GetAssetForUpdate(context.Context, db.GetAssetForUpdateParams) (db.Asset, error)
	GetAssetForDelete(context.Context, db.GetAssetForDeleteParams) (db.Asset, error)
	CreateAsset(context.Context, db.CreateAssetParams) (db.Asset, error)
	GetAsset(context.Context, db.GetAssetParams) (db.Asset, error)
	ListAssets(context.Context, db.ListAssetsParams) ([]db.Asset, error)
	ReplaceAsset(context.Context, db.ReplaceAssetParams) (db.Asset, error)
	UpdateAsset(context.Context, db.UpdateAssetParams) (db.Asset, error)
	DeleteAsset(context.Context, db.DeleteAssetParams) (pgtype.UUID, error)
}

type Assets struct {
	queries AssetStore
	access  ProjectAccessStore
}

func NewAssets(queries AssetStore, access ProjectAccessStore) *Assets {
	return &Assets{queries: queries, access: access}
}

func (h *Assets) Register(api huma.API) {
	const collection = "/api/v1/item-definitions/{item_definition_id}/assets"
	const member = collection + "/{id}"
	op := func(id, method, path, summary string) huma.Operation {
		return huma.Operation{OperationID: id, Method: method, Path: path, Summary: summary,
			Tags: []string{"Assets"}, Security: []map[string][]string{{"bearer": {}}},
			Errors: []int{401, 404, 422, 500}}
	}
	read := InProject(h.access, ScopeItemDefinition, PermRead)
	edit := InProject(h.access, ScopeItemDefinition, PermEdit)
	Register(api, op("list-assets", http.MethodGet, collection, "List assets"), read, h.List)
	Register(api, op("get-asset", http.MethodGet, member, "Get an asset"), read, h.Get)
	create := op("create-asset", http.MethodPost, collection, "Create an asset")
	create.DefaultStatus = http.StatusCreated
	Register(api, create, edit, h.Create)
	Register(api, op("replace-asset", http.MethodPut, member, "Replace an asset"), edit, h.Replace)
	patch := op("update-asset", http.MethodPatch, member, "Partially update an asset")
	patch.Description = "Omitted fields remain unchanged. Set description or identification_source to null to clear them."
	Register(api, patch, edit, h.Update)
	del := op("delete-asset", http.MethodDelete, member, "Delete an asset")
	del.Description = "Also deletes the asset's cybersecurity properties and their scenario links."
	Register(api, del, edit, h.Delete)
}

type AssetBody struct {
	Name                 string                   `json:"name" minLength:"1" pattern:"\\S"`
	Description          *string                  `json:"description,omitempty" nullable:"true"`
	IdentificationSource *db.IdentificationSource `json:"identification_source,omitempty" nullable:"true" enum:"ITEM_DEF,IMPACT_RATING,THREAT_DERIVED,CATALOGUE"`
	ExcludedProperties   db.ExcludedProperties    `json:"excluded_properties,omitempty" nullable:"false" doc:"Properties assessed as not relevant; PUT without it clears them"`
}

type Asset struct {
	ID                   string                   `json:"id" format:"uuid"`
	DisplayID            string                   `json:"display_id" readOnly:"true" example:"AS-1" doc:"Readable ID, unique within the project and never reused; assigned on creation"`
	ItemDefinitionID     string                   `json:"item_definition_id" format:"uuid"`
	Name                 string                   `json:"name"`
	Description          *string                  `json:"description" nullable:"true"`
	IdentificationSource *db.IdentificationSource `json:"identification_source" nullable:"true" enum:"ITEM_DEF,IMPACT_RATING,THREAT_DERIVED,CATALOGUE"`
	Version              int32                    `json:"version" doc:"Raised by every change; send it as If-Match to change or delete the asset."`
	ExcludedProperties   db.ExcludedProperties    `json:"excluded_properties"`
}

type AssetOutput struct {
	ETag string `header:"ETag" doc:"Version of the record, to send as If-Match with the next change."`
	Body Asset
}
type CreateAssetOutput struct {
	ETag     string `header:"ETag" doc:"Version of the record, to send as If-Match with the next change."`
	Location string `header:"Location"`
	Body     Asset
}
type AssetParentPath struct {
	ItemDefinitionID assetUUID `path:"item_definition_id"`
}

type AssetIDInput struct {
	AssetParentPath
	ID assetUUID `path:"id"`
}
type CreateAssetInput struct {
	AssetParentPath
	Body AssetBody
}
type ReplaceAssetInput struct {
	IfMatch
	AssetIDInput
	Body AssetBody
}

type UpdateAssetInput struct {
	IfMatch
	AssetIDInput
	Body UpdateAssetInputBody
}
type UpdateAssetInputBody struct {
	Name                 Optional[string]                  `json:"name,omitempty" minLength:"1" pattern:"\\S" nullable:"false"`
	Description          Optional[string]                  `json:"description,omitempty"`
	IdentificationSource Optional[db.IdentificationSource] `json:"identification_source,omitempty" enum:"ITEM_DEF,IMPACT_RATING,THREAT_DERIVED,CATALOGUE"`
	ExcludedProperties   Optional[db.ExcludedProperties]   `json:"excluded_properties,omitempty" nullable:"false" doc:"Replaces all exclusions"`
}

// OpenAPI 3.1 requires null in both the type union and the enum.
func nullableIdentificationSourceSchema(s *huma.Schema) *huma.Schema {
	source := s.Properties["identification_source"]
	source.Enum = append(source.Enum, nil)
	source.PrecomputeMessages()
	return s
}
func (AssetBody) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullableIdentificationSourceSchema(s)
}
func (Asset) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullableIdentificationSourceSchema(s)
}
func (UpdateAssetInputBody) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	return nullableIdentificationSourceSchema(s)
}

type ListAssetsInput struct {
	AssetParentPath
	Limit  int32 `query:"limit" default:"50" minimum:"1" maximum:"100"`
	Offset int32 `query:"offset" default:"0" minimum:"0" maximum:"2147483647"`
}
type ListAssetsOutput struct{ Body []Asset }

// assetUUID parses path parameters before the handler can access the database.
type assetUUID pgtype.UUID

func (id *assetUUID) UnmarshalText(text []byte) error {
	return (*pgtype.UUID)(id).Scan(string(text))
}
func (assetUUID) Schema(huma.Registry) *huma.Schema {
	return &huma.Schema{Type: "string", Format: "uuid",
		Pattern: "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"}
}
func assetBody(a db.Asset) Asset {
	return Asset{Version: a.Version, ID: a.ID.String(), DisplayID: displayID(displayPrefixAsset, a.DisplayNumber),
		ItemDefinitionID: a.ItemDefinitionID.String(), Name: a.Name,
		Description: a.Description, IdentificationSource: a.IdentificationSource,
		ExcludedProperties: a.ExcludedProperties}
}
func assetError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return huma.Error404NotFound("asset not found")
	}
	return err // handlers.Register logs it with the request ID and answers with a plain 500
}
func (h *Assets) Create(ctx context.Context, in *CreateAssetInput) (*CreateAssetOutput, error) {
	var a db.Asset
	err := audit(ctx, h.queries, func(ctx context.Context) (db.Change, error) {
		var err error
		a, err = h.queries.CreateAsset(ctx, db.CreateAssetParams{ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID),
			Name: in.Body.Name, Description: in.Body.Description, IdentificationSource: in.Body.IdentificationSource, ExcludedProperties: in.Body.ExcludedProperties})
		if err != nil {
			return db.Change{}, err
		}
		return db.Created(db.TargetAsset, projectIDFromContext(ctx), a.ID, assetBody(a)), nil
	})
	if notFound := itemDeletedOnCreate(err); notFound != nil {
		return nil, notFound
	}
	if err != nil {
		return nil, assetError(err)
	}
	return &CreateAssetOutput{ETag: etag(a.Version), Location: "/api/v1/item-definitions/" + a.ItemDefinitionID.String() + "/assets/" + a.ID.String(), Body: assetBody(a)}, nil
}
func (h *Assets) Get(ctx context.Context, in *AssetIDInput) (*AssetOutput, error) {
	a, err := h.queries.GetAsset(ctx, db.GetAssetParams{ID: pgtype.UUID(in.ID), ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID)})
	if err != nil {
		return nil, assetError(err)
	}
	return &AssetOutput{ETag: etag(a.Version), Body: assetBody(a)}, nil
}
func (h *Assets) List(ctx context.Context, in *ListAssetsInput) (*ListAssetsOutput, error) {
	assets, err := h.queries.ListAssets(ctx, db.ListAssetsParams{ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID), PageLimit: in.Limit, PageOffset: in.Offset})
	if err != nil {
		return nil, assetError(err)
	}
	out := &ListAssetsOutput{Body: make([]Asset, 0, len(assets))}
	for _, a := range assets {
		out.Body = append(out.Body, assetBody(a))
	}
	return out, nil
}
func (h *Assets) Replace(ctx context.Context, in *ReplaceAssetInput) (*AssetOutput, error) {
	var a db.Asset
	err := audit(ctx, h.queries, func(ctx context.Context) (db.Change, error) {
		before, err := h.queries.GetAssetForUpdate(ctx, db.GetAssetForUpdateParams{ID: pgtype.UUID(in.ID), ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID)})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		a, err = h.queries.ReplaceAsset(ctx, db.ReplaceAssetParams{ID: pgtype.UUID(in.ID), ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID),
			Name: in.Body.Name, Description: in.Body.Description, IdentificationSource: in.Body.IdentificationSource, ExcludedProperties: in.Body.ExcludedProperties})
		if err != nil {
			return db.Change{}, err
		}
		var change db.Change
		change, a = updated(db.TargetAsset, projectIDFromContext(ctx), a.ID, before, a, assetBody)
		return change, nil
	})
	if err != nil {
		return nil, assetError(err)
	}
	return &AssetOutput{ETag: etag(a.Version), Body: assetBody(a)}, nil
}
func (h *Assets) Update(ctx context.Context, in *UpdateAssetInput) (*AssetOutput, error) {
	b := in.Body
	if b.Name.Set && b.Name.Value == nil {
		return nil, huma.Error422UnprocessableEntity("name cannot be null")
	}
	if b.ExcludedProperties.Set && b.ExcludedProperties.Value == nil {
		return nil, huma.Error422UnprocessableEntity("excluded_properties cannot be null")
	}
	var excluded db.ExcludedProperties
	if b.ExcludedProperties.Value != nil {
		excluded = *b.ExcludedProperties.Value
	}
	excludedJSON, err := json.Marshal(excluded)
	if err != nil {
		return nil, err
	}
	p := db.UpdateAssetParams{ID: pgtype.UUID(in.ID), Name: b.Name.Value, ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID),
		SetDescription: b.Description.Set, Description: b.Description.Value,
		SetIdentificationSource: b.IdentificationSource.Set, IdentificationSource: b.IdentificationSource.Value,
		SetExcludedProperties: b.ExcludedProperties.Set, ExcludedProperties: excludedJSON}
	var a db.Asset
	err = audit(ctx, h.queries, func(ctx context.Context) (db.Change, error) {
		before, err := h.queries.GetAssetForUpdate(ctx, db.GetAssetForUpdateParams{ID: pgtype.UUID(in.ID), ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID)})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		a, err = h.queries.UpdateAsset(ctx, p)
		if err != nil {
			return db.Change{}, err
		}
		var change db.Change
		change, a = updated(db.TargetAsset, projectIDFromContext(ctx), a.ID, before, a, assetBody)
		return change, nil
	})
	if err != nil {
		return nil, assetError(err)
	}
	return &AssetOutput{ETag: etag(a.Version), Body: assetBody(a)}, nil
}
func (h *Assets) Delete(ctx context.Context, in *DeleteAssetInput) (*struct{}, error) {
	err := audit(ctx, h.queries, func(ctx context.Context) (db.Change, error) {
		before, err := h.queries.GetAssetForDelete(ctx, db.GetAssetForDeleteParams{ID: pgtype.UUID(in.ID), ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID)})
		if err != nil {
			return db.Change{}, err
		}
		if err := in.check(before.Version); err != nil {
			return db.Change{}, err
		}
		if _, err := h.queries.DeleteAsset(ctx, db.DeleteAssetParams{ID: pgtype.UUID(in.ID), ItemDefinitionID: pgtype.UUID(in.ItemDefinitionID)}); err != nil {
			return db.Change{}, err
		}
		return db.Deleted(db.TargetAsset, projectIDFromContext(ctx), before.ID, assetBody(before)), nil
	})
	if err != nil {
		return nil, assetError(err)
	}
	return nil, nil
}

// DeleteAssetInput identifies the record to delete and the version the deletion is based on.
type DeleteAssetInput struct {
	AssetIDInput
	IfMatch
}
