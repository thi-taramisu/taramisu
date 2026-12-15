package handlers

import (
	"context"
	"errors"
	"net/http"
	"reflect"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

// TaraProjectStore is implemented by db.Store. Changes run inside Audit.
type TaraProjectStore interface {
	Auditor
	ArchiveTaraProject(context.Context, pgtype.UUID) (db.TaraProject, error)
	UnarchiveTaraProject(context.Context, pgtype.UUID) (db.TaraProject, error)
	CreateTaraProject(context.Context, db.CreateTaraProjectParams) (db.CreateTaraProjectRow, error)
	GetTaraProject(context.Context, pgtype.UUID) (db.TaraProject, error)
	GetTaraProjectForUpdate(context.Context, pgtype.UUID) (db.TaraProject, error)
	ListTaraProjects(context.Context, db.ListTaraProjectsParams) ([]db.ListTaraProjectsRow, error)
	ReplaceTaraProject(context.Context, db.ReplaceTaraProjectParams) (db.TaraProject, error)
	UpdateTaraProject(context.Context, db.UpdateTaraProjectParams) (db.TaraProject, error)
	// DeleteTaraProject marks the project as deleted and records the audit event (see db.Store).
	DeleteTaraProject(context.Context, db.Actor, pgtype.UUID, db.VersionCheck) error
	ExportProject(context.Context, pgtype.UUID) (db.ProjectExport, error)
	ProjectImportStore
	AddProjectFavorite(context.Context, db.AddProjectFavoriteParams) error
	RemoveProjectFavorite(context.Context, db.RemoveProjectFavoriteParams) error
	IsProjectFavorite(context.Context, db.IsProjectFavoriteParams) (bool, error)
}

type TaraProject struct {
	store  TaraProjectStore
	access ProjectAccessStore
}

func NewTaraProject(store TaraProjectStore, access ProjectAccessStore) *TaraProject {
	return &TaraProject{store: store, access: access}
}

func (h *TaraProject) Register(api huma.API) {
	const collection = "/api/v1/projects"
	const member = collection + "/{id}"
	const favorite = member + "/favorite"
	api.OpenAPI().Tags = append(api.OpenAPI().Tags, &huma.Tag{
		Name: "Tara Project", Description: "Create, read, replace, update and delete TARA projects.",
	})
	op := func(id, method, path, summary string) huma.Operation {
		return huma.Operation{OperationID: id, Method: method, Path: path, Summary: summary,
			Tags: []string{"Tara Project"}, Security: []map[string][]string{{"bearer": {}}}}
	}
	project := func(permission Permission) Access { return InProject(h.access, ScopeProject("id"), permission) }
	Register(api, op("list-tara-projects", http.MethodGet, collection, "List TARA projects"), WithoutProject(), h.List)
	create := op("create-tara-project", http.MethodPost, collection, "Create a TARA project")
	create.DefaultStatus = http.StatusCreated
	Register(api, create, WithoutProject(), h.Create)
	Register(api, op("get-tara-project", http.MethodGet, member, "Get a TARA project"), project(PermRead), h.Get)
	Register(api, op("replace-tara-project", http.MethodPut, member, "Replace a TARA project"), project(PermManage), h.Replace)
	Register(api, op("update-tara-project", http.MethodPatch, member, "Partially update a TARA project"), project(PermManage), h.Update)
	Register(api, op("archive-tara-project", http.MethodPost, member+"/archive", "Archive a TARA project (idempotent)"), project(PermManage).AllowArchived(), h.Archive)
	Register(api, op("unarchive-tara-project", http.MethodPost, member+"/unarchive", "Unarchive an archived TARA project (idempotent)"), project(PermManage).AllowArchived(), h.Unarchive)
	del := op("delete-tara-project", http.MethodDelete, member, "Delete a TARA project")
	del.DefaultStatus = http.StatusNoContent
	del.Description = "Owner only. The project disappears for all members at once, with all its content, and is deleted permanently after a grace period (30 days by default). Until then, an operator can restore it."
	Register(api, del, project(PermManage).AllowArchived(), h.Delete)
	// Favourites are personal, so every role may set them (PermRead).
	addFavorite := op("add-tara-project-favorite", http.MethodPut, favorite, "Mark a TARA project as a favourite of the caller")
	addFavorite.DefaultStatus = http.StatusNoContent
	Register(api, addFavorite, project(PermRead), h.AddFavorite)
	removeFavorite := op("remove-tara-project-favorite", http.MethodDelete, favorite, "Remove a TARA project from the caller's favourites")
	removeFavorite.DefaultStatus = http.StatusNoContent
	Register(api, removeFavorite, project(PermRead), h.RemoveFavorite)
}

// ProjectSummary counts each entity once regardless of how many links or ratings it has.
type ProjectSummary struct {
	Items              int64  `json:"items"`
	Assets             int64  `json:"assets"`
	Damages            int64  `json:"damages"`
	Threats            int64  `json:"threats"`
	ItemsWithAssets    int64  `json:"items_with_assets"`
	AssetsWithDamage   int64  `json:"assets_with_damage"`
	DamagesWithThreats int64  `json:"damages_with_threats"`
	ThreatsWithPaths   int64  `json:"threats_with_paths"`
	Unrated            int64  `json:"unrated" doc:"Threat scenarios without a calculated risk value."`
	MaxRisk            *int32 `json:"max_risk" doc:"Highest calculated risk score in the project, or null when no score exists."`
}

type TaraProjectBody struct {
	TitleImageURL       *string         `json:"title_image_url,omitempty" doc:"Authenticated download endpoint for the project title image"`
	UpdatedAt           *time.Time      `json:"updated_at,omitempty" doc:"Latest recorded project activity, returned by the project list."`
	Summary             *ProjectSummary `json:"summary,omitempty" doc:"Coverage and risk totals returned by the project list."`
	ArchivedAt          *time.Time      `json:"archived_at" doc:"Archive timestamp; null for an active project"`
	DefaultRatingMethod *string         `json:"default_rating_method" enum:"ATTACK_POTENTIAL,CVSS,ATTACK_VECTOR" doc:"Default for new attack paths; null falls back to ATTACK_POTENTIAL"`
	ID                  string          `json:"id" format:"uuid"`
	Name                string          `json:"name"`
	Description         *string         `json:"description,omitempty"`
	CreatedAt           time.Time       `json:"created_at"`
	// Role is the caller's highest role in the project.
	Role db.ProjectRole `json:"role" enum:"VIEWER,EDITOR,OWNER"`
	// IsFavorite tells whether the caller marked the project as a favourite.
	IsFavorite bool  `json:"is_favorite"`
	Version    int32 `json:"version" doc:"Raised by every change of the settings; send it as If-Match to change or delete the project."`
}

type TaraProjectOutput struct {
	ETag string `header:"ETag"`
	Body TaraProjectBody
}

type TaraProjectListOutput struct {
	Body []TaraProjectBody
}

type ListTaraProjectsInput struct {
	Archived OptionalBoolQuery `query:"archived" doc:"true: archived only; false: active only; omitted: both"`
	Favorite bool              `query:"favorite" doc:"Return only the caller's favourite projects."`
}

// OptionalBoolQuery distinguishes an omitted query flag from explicit false.
type OptionalBoolQuery struct {
	Value bool
	Set   bool
}

func (o OptionalBoolQuery) Schema(r huma.Registry) *huma.Schema {
	return r.Schema(reflect.TypeFor[bool](), true, "")
}
func (o *OptionalBoolQuery) Receiver() reflect.Value    { return reflect.ValueOf(&o.Value).Elem() }
func (o *OptionalBoolQuery) OnParamSet(set bool, _ any) { o.Set = set }

type TaraProjectIDInput struct {
	ID string `path:"id" format:"uuid"`
}

type CreateTaraProjectInput struct {
	Body struct {
		DefaultRatingMethod *string `json:"default_rating_method,omitempty" enum:"ATTACK_POTENTIAL,CVSS,ATTACK_VECTOR"`
		Name                string  `json:"name" minLength:"1" pattern:"\\S"`
		Description         *string `json:"description,omitempty"`
	}
}

type ReplaceTaraProjectInput struct {
	ID string `path:"id" format:"uuid"`
	IfMatch
	Body struct {
		DefaultRatingMethod *string `json:"default_rating_method,omitempty" enum:"ATTACK_POTENTIAL,CVSS,ATTACK_VECTOR"`
		Name                string  `json:"name" minLength:"1" pattern:"\\S"`
		Description         *string `json:"description,omitempty"`
	}
}

type UpdateTaraProjectInput struct {
	ID string `path:"id" format:"uuid"`
	IfMatch
	Body struct {
		DefaultRatingMethod Optional[string] `json:"default_rating_method,omitempty" enum:"ATTACK_POTENTIAL,CVSS,ATTACK_VECTOR"`
		Name                *string          `json:"name,omitempty" minLength:"1" pattern:"\\S"`
		Description         Optional[string] `json:"description,omitempty"`
	}
}

// Create stores the project and makes the caller its first Owner. Every active user may create projects.
func (h *TaraProject) Create(ctx context.Context, in *CreateTaraProjectInput) (*TaraProjectOutput, error) {
	actor, err := auditActor(ctx)
	if err != nil {
		return nil, err
	}
	ownerID := actor.UserID
	var p db.CreateTaraProjectRow
	// Calls Audit directly instead of audit(...), because the actor is also the first Owner.
	err = h.store.Audit(ctx, actor, func(ctx context.Context) (db.Change, error) {
		var err error
		p, err = h.store.CreateTaraProject(ctx, db.CreateTaraProjectParams{
			DefaultRatingMethod: in.Body.DefaultRatingMethod,
			Name:                in.Body.Name,
			Description:         in.Body.Description,
			OwnerID:             ownerID,
		})
		if err != nil {
			return db.Change{}, err
		}
		return db.Created(db.TargetProject, p.ID, p.ID, projectSettings{Name: p.Name, DefaultRatingMethod: p.DefaultRatingMethod, FirstOwner: ownerID}), nil
	})
	if err != nil {
		return nil, err
	}
	return toTaraProjectOutput(db.TaraProject{ID: p.ID, Name: p.Name, Description: p.Description, CreatedAt: p.CreatedAt, Version: p.Version}, db.ProjectRoleOWNER, false), nil
}

// List returns only projects the caller has a role in.
func (h *TaraProject) List(ctx context.Context, in *ListTaraProjectsInput) (*TaraProjectListOutput, error) {
	userID, err := callerID(ctx)
	if err != nil {
		return nil, err
	}
	var archived *bool
	if in.Archived.Set {
		archived = &in.Archived.Value
	}
	projects, err := h.store.ListTaraProjects(ctx, db.ListTaraProjectsParams{
		UserID: userID, GroupIds: callerGroups(ctx), Archived: archived, OnlyFavorites: in.Favorite,
	})
	if err != nil {
		return nil, err
	}
	out := &TaraProjectListOutput{Body: make([]TaraProjectBody, 0, len(projects))}
	for _, p := range projects {
		body := toTaraProjectBody(db.TaraProject{
			ID: p.ID, Name: p.Name, Description: p.Description, CreatedAt: p.CreatedAt, DefaultRatingMethod: p.DefaultRatingMethod, ArchivedAt: p.ArchivedAt, TitleImageID: p.TitleImageID, Version: p.Version,
		}, p.Role, p.IsFavorite)
		body.UpdatedAt = &p.UpdatedAt.Time
		body.Summary = &ProjectSummary{
			Items: p.Items, Assets: p.Assets, Damages: p.Damages, Threats: p.Threats,
			ItemsWithAssets: p.ItemsWithAssets, AssetsWithDamage: p.AssetsWithDamage,
			DamagesWithThreats: p.DamagesWithThreats, ThreatsWithPaths: p.ThreatsWithPaths, Unrated: p.Unrated,
		}
		if p.HighestRisk > 0 {
			body.Summary.MaxRisk = &p.HighestRisk
		}
		out.Body = append(out.Body, body)
	}
	return out, nil
}

func (h *TaraProject) Get(ctx context.Context, _ *TaraProjectIDInput) (*TaraProjectOutput, error) {
	p, err := h.store.GetTaraProject(ctx, projectIDFromContext(ctx))
	if err != nil {
		return nil, mapTaraProjectError(err)
	}
	return h.output(ctx, p)
}

func (h *TaraProject) Replace(ctx context.Context, in *ReplaceTaraProjectInput) (*TaraProjectOutput, error) {
	return h.changeSettings(ctx, in.IfMatch, func(ctx context.Context, id pgtype.UUID) (db.TaraProject, error) {
		return h.store.ReplaceTaraProject(ctx, db.ReplaceTaraProjectParams{ID: id, DefaultRatingMethod: in.Body.DefaultRatingMethod, Name: in.Body.Name, Description: in.Body.Description})
	})
}

func (h *TaraProject) Update(ctx context.Context, in *UpdateTaraProjectInput) (*TaraProjectOutput, error) {
	return h.changeSettings(ctx, in.IfMatch, func(ctx context.Context, id pgtype.UUID) (db.TaraProject, error) {
		return h.store.UpdateTaraProject(ctx, db.UpdateTaraProjectParams{
			ID:                     id,
			Name:                   in.Body.Name,
			SetDefaultRatingMethod: in.Body.DefaultRatingMethod.Set,
			DefaultRatingMethod:    in.Body.DefaultRatingMethod.Value,
			SetDescription:         in.Body.Description.Set,
			Description:            in.Body.Description.Value,
		})
	})
}

// changeSettings runs update if the project's version matches the precondition, and records
// project.updated, unless nothing changed.
func (h *TaraProject) changeSettings(ctx context.Context, precondition IfMatch, update func(context.Context, pgtype.UUID) (db.TaraProject, error)) (*TaraProjectOutput, error) {
	id := projectIDFromContext(ctx)
	var p db.TaraProject
	err := audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		before, err := h.store.GetTaraProjectForUpdate(ctx, id)
		if err != nil {
			return db.Change{}, err
		}
		if err := precondition.check(before.Version); err != nil {
			return db.Change{}, err
		}
		if p, err = update(ctx, id); err != nil {
			return db.Change{}, err
		}
		after := projectSettings{Name: p.Name, DefaultRatingMethod: p.DefaultRatingMethod, DescriptionChanged: !sameText(before.Description, p.Description)}
		updated := db.Updated(db.TargetProject, id, id, projectSettings{Name: before.Name, DefaultRatingMethod: before.DefaultRatingMethod}, after)
		if updated.Event == "" {
			p = before // Audit rolls the no-op back, so the version stays
		}
		return updated, nil
	})
	if err != nil {
		return nil, mapTaraProjectError(err)
	}
	return h.output(ctx, p)
}

type DeleteTaraProjectInput struct {
	ID string `path:"id" format:"uuid"`
	IfMatch
}

func (h *TaraProject) Delete(ctx context.Context, in *DeleteTaraProjectInput) (*struct{}, error) {
	id := projectIDFromContext(ctx)
	actor, err := auditActor(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.store.DeleteTaraProject(ctx, actor, id, in.check); err != nil {
		return nil, mapTaraProjectError(err)
	}
	return nil, nil
}

// AddFavorite marks the project as a favourite of the caller. Repeating it changes nothing.
func (h *TaraProject) AddFavorite(ctx context.Context, _ *TaraProjectIDInput) (*struct{}, error) {
	userID, err := callerID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.store.AddProjectFavorite(ctx, db.AddProjectFavoriteParams{UserID: userID, ProjectID: projectIDFromContext(ctx)})
}

// RemoveFavorite removes the project from the caller's favourites. Repeating it changes nothing.
func (h *TaraProject) RemoveFavorite(ctx context.Context, _ *TaraProjectIDInput) (*struct{}, error) {
	userID, err := callerID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.store.RemoveProjectFavorite(ctx, db.RemoveProjectFavoriteParams{UserID: userID, ProjectID: projectIDFromContext(ctx)})
}

// output adds the caller's role and favourite flag to a single project.
func (h *TaraProject) output(ctx context.Context, p db.TaraProject) (*TaraProjectOutput, error) {
	userID, err := callerID(ctx)
	if err != nil {
		return nil, err
	}
	favorite, err := h.store.IsProjectFavorite(ctx, db.IsProjectFavoriteParams{UserID: userID, ProjectID: p.ID})
	if err != nil {
		return nil, err
	}
	return toTaraProjectOutput(p, RoleFromContext(ctx), favorite), nil
}

func parseUUID(s string) (pgtype.UUID, error) {
	var id pgtype.UUID
	if err := id.Scan(s); err != nil {
		return id, huma.Error422UnprocessableEntity("invalid id")
	}
	return id, nil
}

func mapTaraProjectError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, db.ErrProjectNotFound) {
		return huma.Error404NotFound("project not found")
	}
	return err
}

func toTaraProjectBody(p db.TaraProject, role db.ProjectRole, favorite bool) TaraProjectBody {
	var archivedAt *time.Time
	if p.ArchivedAt.Valid {
		archivedAt = &p.ArchivedAt.Time
	}
	var imageURL *string
	if p.TitleImageID.Valid {
		url := "/api/v1/projects/" + p.ID.String() + "/title-image"
		imageURL = &url
	}
	return TaraProjectBody{
		TitleImageURL:       imageURL,
		ArchivedAt:          archivedAt,
		DefaultRatingMethod: p.DefaultRatingMethod,
		ID:                  p.ID.String(),
		Name:                p.Name,
		Description:         p.Description,
		CreatedAt:           p.CreatedAt.Time,
		Role:                role,
		IsFavorite:          favorite,
		Version:             p.Version,
	}
}

func (h *TaraProject) Archive(ctx context.Context, _ *TaraProjectIDInput) (*TaraProjectOutput, error) {
	return h.changeArchiveState(ctx, "project.archived", h.store.ArchiveTaraProject)
}

func (h *TaraProject) Unarchive(ctx context.Context, _ *TaraProjectIDInput) (*TaraProjectOutput, error) {
	return h.changeArchiveState(ctx, "project.unarchived", h.store.UnarchiveTaraProject)
}

func (h *TaraProject) changeArchiveState(ctx context.Context, event string, update func(context.Context, pgtype.UUID) (db.TaraProject, error)) (*TaraProjectOutput, error) {
	id := projectIDFromContext(ctx)
	var p db.TaraProject
	err := audit(ctx, h.store, func(ctx context.Context) (db.Change, error) {
		before, err := h.store.GetTaraProjectForUpdate(ctx, id)
		if err != nil {
			return db.Change{}, err
		}
		if p, err = update(ctx, id); err != nil {
			return db.Change{}, err
		}
		if before.ArchivedAt.Valid == p.ArchivedAt.Valid {
			p = before // Audit rolls the no-op back, so the version stays
			return db.Change{}, nil
		}
		return db.Change{
			Event: event, ProjectID: id, TargetType: db.TargetProject, TargetID: id,
			Before: map[string]bool{"archived": before.ArchivedAt.Valid},
			After:  map[string]bool{"archived": p.ArchivedAt.Valid},
		}, nil
	})
	if err != nil {
		return nil, mapTaraProjectError(err)
	}
	return h.output(ctx, p)
}

func toTaraProjectOutput(p db.TaraProject, role db.ProjectRole, favorite bool) *TaraProjectOutput {
	return &TaraProjectOutput{ETag: etag(p.Version), Body: toTaraProjectBody(p, role, favorite)}
}

// sameText reports whether two optional texts are equal; nil equals only nil.
func sameText(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}
