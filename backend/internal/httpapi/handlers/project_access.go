package handlers

// Project authorization. The rules are specified in docs/internal/architecture/iam/project-roles.md.
//
// Access is denied by default. Every operation under /api/ is registered with Register and
// declares either the permission it needs in a project or that it has no project:
//
//	Register(api, op, InProject(h.store, ScopeItemDefinition, PermEdit), h.Update)
//	Register(api, op, WithoutProject(), h.List)
//
// The check runs before the handler. CheckAccessDeclared makes the API refuse to start if an
// operation was registered without a declaration.

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"reflect"
	"sort"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/auth"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

// Permission names what a handler does, not who may do it.
type Permission int

const (
	// PermRead covers all GET requests, export, the member list, and leaving a project.
	PermRead Permission = iota
	// PermEdit covers creating, changing, and deleting analysis content.
	PermEdit
	// PermManage covers project settings, members, archive, and delete.
	PermManage
)

// String is the permission's name in the OpenAPI document (x-taramisu-permission).
func (p Permission) String() string {
	switch p {
	case PermRead:
		return "read"
	case PermEdit:
		return "edit"
	default:
		return "manage"
	}
}

// minimumRole is the only place that maps permissions to roles.
var minimumRole = map[Permission]db.ProjectRole{
	PermRead:   db.ProjectRoleVIEWER,
	PermEdit:   db.ProjectRoleEDITOR,
	PermManage: db.ProjectRoleOWNER,
}

// roleRank orders roles so that a higher role includes the permissions of the lower ones.
var roleRank = map[db.ProjectRole]int{
	db.ProjectRoleVIEWER: 1,
	db.ProjectRoleEDITOR: 2,
	db.ProjectRoleOWNER:  3,
}

// Allows reports whether role grants permission.
func Allows(role db.ProjectRole, permission Permission) bool {
	return roleRank[role] >= roleRank[minimumRole[permission]]
}

// ProjectAccessStore reads the caller's role and finds the project of a record. It is
// implemented by the sqlc-generated queries.
type ProjectAccessStore interface {
	ProjectIsArchived(context.Context, pgtype.UUID) (bool, error)
	GetProjectRole(context.Context, db.GetProjectRoleParams) (db.ProjectRole, error)
	ProjectIDForItemDefinition(context.Context, pgtype.UUID) (pgtype.UUID, error)
	ProjectIDForThreatScenario(context.Context, pgtype.UUID) (pgtype.UUID, error)
}

// Scope says which path parameter leads to the project.
type Scope struct {
	param  string
	lookup func(context.Context, ProjectAccessStore, pgtype.UUID) (pgtype.UUID, error)
}

// ScopeProject is for operations whose path parameter is the project ID itself, such as {id} below /projects.
func ScopeProject(param string) Scope { return Scope{param: param} }

var (
	// ScopeItemDefinition is for operations below /item-definitions/{item_definition_id}.
	ScopeItemDefinition = Scope{param: "item_definition_id", lookup: func(ctx context.Context, s ProjectAccessStore, id pgtype.UUID) (pgtype.UUID, error) {
		return s.ProjectIDForItemDefinition(ctx, id)
	}}
	// ScopeThreatScenario is for operations below /threat-scenarios/{threat_scenario_id}.
	ScopeThreatScenario = Scope{param: "threat_scenario_id", lookup: func(ctx context.Context, s ProjectAccessStore, id pgtype.UUID) (pgtype.UUID, error) {
		return s.ProjectIDForThreatScenario(ctx, id)
	}}
)

// Access is an operation's access declaration, created with InProject or WithoutProject.
type Access struct {
	store         ProjectAccessStore
	scope         Scope
	permission    Permission
	inProject     bool
	allowArchived bool
}

// AllowArchived explicitly permits a maintenance operation on archived projects, or an operation
// that is not a GET but only reads. Role checks still apply. Analysis writes must use the default
// InProject policy.
func (a Access) AllowArchived() Access {
	a.allowArchived = true
	return a
}

// InProject declares that the operation needs permission in the project that scope leads to.
func InProject(store ProjectAccessStore, scope Scope, permission Permission) Access {
	return Access{store: store, scope: scope, permission: permission, inProject: true}
}

// WithoutProject declares that the operation belongs to no project, for example the project list.
// Authentication still applies to every /api/ route. Register rejects it for paths that point into
// a project, so it cannot be used to skip the check.
func WithoutProject() Access { return Access{} }

// projectPathParams are path parameters that identify a project or a record inside one.
var projectPathParams = []string{"{project_id}", "{item_definition_id}", "{threat_scenario_id}"}

// pointsIntoProject reports whether path addresses a project or one of its records.
func pointsIntoProject(path string) bool {
	if strings.HasPrefix(path, "/api/v1/projects/{") {
		return true
	}
	for _, param := range projectPathParams {
		if strings.Contains(path, param) {
			return true
		}
	}
	return false
}

// accessMetadataKey marks registered operations in huma.Operation.Metadata.
const accessMetadataKey = "taramisu.access"

// Register registers op with its access declaration. For InProject, the caller's role is checked
// before the handler runs; the handler can read it with RoleFromContext.
func Register[I, O any](api huma.API, op huma.Operation, access Access, handler func(context.Context, *I) (*O, error)) {
	op = declareAccess(api, op, access)
	if hasIfMatch(reflect.TypeFor[I]()) {
		op.Errors = appendMissing(op.Errors, http.StatusPreconditionFailed, http.StatusPreconditionRequired)
		op.Middlewares = append(op.Middlewares, requirePrecondition(api, isUpsert(reflect.TypeFor[I]())))
	}
	huma.Register(api, op, func(ctx context.Context, in *I) (*O, error) {
		out, err := handler(ctx, in)
		return out, hideUnexpected(ctx, op.OperationID, err)
	})
	if hasIfMatch(reflect.TypeFor[I]()) {
		documentCurrentETag(api, op, isUpsert(reflect.TypeFor[I]()))
	}
}

// RegisterRaw registers a streaming handler with the same project access checks as typed handlers.
func RegisterRaw(api huma.API, op huma.Operation, access Access, handler func(huma.Context)) {
	op = declareAccess(api, op, access)
	api.OpenAPI().AddOperation(&op)
	api.Adapter().Handle(&op, api.Middlewares().Handler(op.Middlewares.Handler(handler)))
}

func declareAccess(api huma.API, op huma.Operation, access Access) huma.Operation {
	if op.Metadata == nil {
		op.Metadata = map[string]any{}
	}
	op.Metadata[accessMetadataKey] = access
	if !access.inProject && pointsIntoProject(op.Path) {
		panic(fmt.Sprintf("%s %s: points into a project; declare InProject instead of WithoutProject", op.Method, op.Path))
	}
	if access.inProject {
		if !strings.Contains(op.Path, "{"+access.scope.param+"}") {
			panic(fmt.Sprintf("%s %s: path has no {%s} parameter for its access scope", op.Method, op.Path, access.scope.param))
		}
		if op.Extensions == nil {
			op.Extensions = map[string]any{}
		}
		op.Extensions["x-taramisu-permission"] = access.permission.String()
		op.Extensions["x-taramisu-allow-archived"] = access.allowArchived
		op.Errors = appendMissing(op.Errors, http.StatusForbidden, http.StatusNotFound)
		if !access.allowArchived && isWrite(op.Method) {
			op.Errors = appendMissing(op.Errors, http.StatusConflict)
		}
		op.Middlewares = append(op.Middlewares, access.middleware(api))
	}
	return op
}

// hideUnexpected logs an error that the handler did not map to an HTTP status and replaces it with a
// plain 500. Huma would otherwise send the error text, such as a database message, to the client.
func hideUnexpected(ctx context.Context, operationID string, err error) error {
	var statusErr huma.StatusError
	if err == nil || errors.As(err, &statusErr) {
		return err
	}
	if ctx.Err() != nil {
		// The client went away or the server is shutting down; nobody reads the response.
		slog.InfoContext(ctx, "request cancelled", "operation", operationID, "error", err)
		return huma.Error500InternalServerError("internal server error")
	}
	slog.ErrorContext(ctx, "unexpected error", "operation", operationID, "error", err)
	return huma.Error500InternalServerError("internal server error")
}

func appendMissing(codes []int, add ...int) []int {
	for _, code := range add {
		found := false
		for _, c := range codes {
			found = found || c == code
		}
		if !found {
			codes = append(codes, code)
		}
	}
	return codes
}

// projectAccess is what the check stores in the request context.
type projectAccess struct {
	projectID pgtype.UUID
	role      db.ProjectRole
}

type projectAccessKey struct{}

func (a Access) middleware(api huma.API) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		access, err := a.check(ctx.Context(), ctx.Param(a.scope.param))
		if err != nil {
			logDenied(ctx.Context(), ctx.Operation().OperationID, err)
			writeAccessError(api, ctx, err)
			return
		}
		if !a.allowArchived && isWrite(ctx.Method()) {
			archived, err := a.store.ProjectIsArchived(ctx.Context(), access.projectID)
			if errors.Is(err, pgx.ErrNoRows) {
				err = huma.Error404NotFound("project not found")
			}
			if err == nil && archived {
				err = huma.Error409Conflict("project is archived; unarchive it before making changes")
			}
			if err != nil {
				writeAccessError(api, ctx, err)
				return
			}
		}
		next(huma.WithValue(ctx, projectAccessKey{}, access))
	}
}

func isWrite(method string) bool {
	return method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions
}

func (a Access) check(ctx context.Context, rawID string) (projectAccess, error) {
	id, err := parseUUID(rawID)
	if err != nil {
		return projectAccess{}, err
	}
	projectID := id
	if a.scope.lookup != nil {
		if projectID, err = projectOf(a.scope.lookup(ctx, a.store, id)); err != nil {
			return projectAccess{}, err
		}
	}
	role, err := requireProject(ctx, a.store, projectID, a.permission)
	if err != nil {
		return projectAccess{}, err
	}
	return projectAccess{projectID: projectID, role: role}, nil
}

func writeAccessError(api huma.API, ctx huma.Context, err error) {
	var statusErr huma.StatusError
	if errors.As(err, &statusErr) {
		_ = huma.WriteErr(api, ctx, statusErr.GetStatus(), statusErr.Error())
		return
	}
	if ctx.Context().Err() != nil {
		slog.InfoContext(ctx.Context(), "request cancelled", "operation", ctx.Operation().OperationID, "error", err)
	} else {
		slog.ErrorContext(ctx.Context(), "check project access", "error", err)
	}
	_ = huma.WriteErr(api, ctx, http.StatusInternalServerError, "internal server error")
}

// logDenied writes a security log entry when the access check refuses a request: 403 at warn level,
// 404 at info level, because a 404 also covers records that no longer exist (for example a reload after
// a deletion), which the API does not tell apart from a missing role.
func logDenied(ctx context.Context, operationID string, err error) {
	var statusErr huma.StatusError
	if !errors.As(err, &statusErr) {
		return
	}
	level := slog.LevelWarn
	switch statusErr.GetStatus() {
	case http.StatusForbidden:
	case http.StatusNotFound:
		level = slog.LevelInfo
	default:
		return
	}
	slog.Log(ctx, level, "access denied", "operation", operationID, "status", statusErr.GetStatus(), "actor", auth.UserFromContext(ctx).ID)
}

// RoleFromContext returns the caller's role in the operation's project, set by the access check.
func RoleFromContext(ctx context.Context) db.ProjectRole {
	access, _ := ctx.Value(projectAccessKey{}).(projectAccess)
	return access.role
}

// projectIDFromContext returns the project ID that the access check resolved.
func projectIDFromContext(ctx context.Context) pgtype.UUID {
	access, _ := ctx.Value(projectAccessKey{}).(projectAccess)
	return access.projectID
}

// CheckAccessDeclared returns an error naming every /api/ operation registered without Register.
func CheckAccessDeclared(spec *huma.OpenAPI) error {
	var missing []string
	for path, item := range spec.Paths {
		if !strings.HasPrefix(path, "/api/") {
			continue
		}
		for method, op := range map[string]*huma.Operation{
			http.MethodGet: item.Get, http.MethodPost: item.Post, http.MethodPut: item.Put,
			http.MethodPatch: item.Patch, http.MethodDelete: item.Delete, http.MethodHead: item.Head,
			http.MethodOptions: item.Options, http.MethodTrace: item.Trace,
		} {
			if op == nil {
				continue
			}
			if _, ok := op.Metadata[accessMetadataKey].(Access); !ok {
				missing = append(missing, method+" "+path)
			}
		}
	}
	if len(missing) == 0 {
		return nil
	}
	sort.Strings(missing)
	return fmt.Errorf("operations without an access declaration (use handlers.Register): %s", strings.Join(missing, ", "))
}

// callerID returns the authenticated user's internal iam_user.id from the request context.
// The authentication middleware has already verified the token; an unusable ID means no valid login.
func callerID(ctx context.Context) (pgtype.UUID, error) {
	var id pgtype.UUID
	if err := id.Scan(auth.UserFromContext(ctx).ID); err != nil || !id.Valid {
		return id, huma.Error401Unauthorized("authentication required")
	}
	return id, nil
}

// callerGroups returns the caller's assignable Authentik groups from the token claim
// taramisu_groups. It returns an empty list instead of nil, so the role queries always get an
// array rather than NULL.
func callerGroups(ctx context.Context) []string {
	if groups := auth.UserFromContext(ctx).Groups; groups != nil {
		return groups
	}
	return []string{}
}

// requireProject returns the caller's highest role in the project if it grants permission.
// Callers without any role get 404, so the response does not reveal whether the project exists.
// Members whose role is too low get 403.
func requireProject(ctx context.Context, store ProjectAccessStore, projectID pgtype.UUID, permission Permission) (db.ProjectRole, error) {
	userID, err := callerID(ctx)
	if err != nil {
		return "", err
	}
	role, err := store.GetProjectRole(ctx, db.GetProjectRoleParams{ProjectID: projectID, UserID: userID, GroupIds: callerGroups(ctx)})
	if errors.Is(err, pgx.ErrNoRows) {
		return "", huma.Error404NotFound("project not found")
	}
	if err != nil {
		return "", err
	}
	if !Allows(role, permission) {
		return role, huma.Error403Forbidden("your project role does not allow this action")
	}
	return role, nil
}

// projectOf wraps a parent lookup such as ProjectIDForItemDefinition. An unknown parent is
// reported as 404, like a project the caller cannot see:
//
//	projectID, err := projectOf(h.store.ProjectIDForItemDefinition(ctx, itemID))
func projectOf(projectID pgtype.UUID, err error) (pgtype.UUID, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return projectID, huma.Error404NotFound("project not found")
	}
	return projectID, err
}
