package httpapi

import (
	"context"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/thi-taramisu/taramisu/backend/internal/auth"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
	"github.com/thi-taramisu/taramisu/backend/internal/llm"
	"github.com/thi-taramisu/taramisu/backend/internal/logging"
)

type Queries interface {
	handlers.StatusReader
	handlers.ProjectAccessStore
	handlers.TaraProjectStore
	handlers.AttackPathStore
	handlers.AttackFeasibilityRatingStore
	handlers.ThreatAttackPathLinkStore
	handlers.DamageScenarioStore
	handlers.ThreatScenarioStore
	handlers.ImpactRatingStore
	handlers.ThreatDamageLinkStore
	handlers.ProjectMemberStore
	handlers.ItemDefinitionStore
	handlers.AssetStore
	handlers.AssetCybersecurityPropertyStore
	handlers.DamagePropertyLinkStore
	handlers.ThreatPropertyLinkStore
	handlers.RiskValueStore
	handlers.RiskTreatmentDecisionStore
	handlers.SearchStore
}

// Option configures optional dependencies of the API.
type Option func(*options)

type options struct {
	directory      handlers.Directory
	attachments    *Attachments
	requireIfMatch bool
	llm            llm.Client
	llmModel       string
	mcpWrite       bool
}

// WithDirectory enables Authentik user and group lookups for project members.
func WithDirectory(directory handlers.Directory) Option {
	return func(o *options) { o.directory = directory }
}

// WithAttachments enables attachment storage.
func WithAttachments(files *Attachments) Option {
	return func(o *options) { o.attachments = files }
}

// WithRequiredIfMatch rejects a PUT, PATCH, or DELETE on a versioned record without If-Match with
// 428 Precondition Required (REQUIRE_IF_MATCH).
func WithRequiredIfMatch() Option {
	return func(o *options) { o.requireIfMatch = true }
}

// WithMCPWrite offers the experimental MCP tools that change project data (MCP_WRITE_ENABLED).
func WithMCPWrite() Option {
	return func(o *options) { o.mcpWrite = true }
}

// WithAssistant enables the AI assistant with the given model client and model name.
func WithAssistant(client llm.Client, model string) Option {
	return func(o *options) { o.llm, o.llmModel = client, model }
}

func New(queries Queries, manager *auth.Manager, opts ...Option) http.Handler {
	mux, _ := newAPI(queries, manager, opts...)
	return mux
}

func OpenAPI() *huma.OpenAPI {
	_, api := newAPI(nil, nil)
	return api.OpenAPI()
}

// selfRouted serves requests that a handler sends to the API itself, such as the assistant's tool reads. Their
// context comes from the request being handled, which chi has already routed. A routing context of their own
// makes chi route them by their method and path instead of continuing with the outer request.
func selfRouted(mux *chi.Mux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := context.WithValue(r.Context(), chi.RouteCtxKey, chi.NewRouteContext())
		mux.ServeHTTP(w, r.WithContext(ctx))
	})
}

func newAPI(queries Queries, manager *auth.Manager, opts ...Option) (*chi.Mux, huma.API) {
	var o options
	for _, opt := range opts {
		opt(&o)
	}
	h := handlers.NewHealth(queries)
	mux := chi.NewRouter()
	mux.Use(logging.Middleware)
	mux.Use(mcpChallenge)
	if o.requireIfMatch {
		mux.Use(handlers.RequireIfMatch)
	}
	mux.Use(func(next http.Handler) http.Handler {
		protected := manager.Require(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/api/") {
				protected.ServeHTTP(w, r)
				return
			}
			next.ServeHTTP(w, r)
		})
	})
	cfg := huma.DefaultConfig("Taramisu API", "1.0.0")
	cfg.DocsRenderer = huma.DocsRendererSwaggerUI
	cfg.CreateHooks = nil
	cfg.Components.SecuritySchemes = map[string]*huma.SecurityScheme{
		"bearer": {
			Type:         "http",
			Scheme:       "bearer",
			BearerFormat: "JWT",
		},
	}
	api := humachi.New(mux, cfg)

	huma.Get(api, "/health/live", h.Live)
	huma.Get(api, "/health/ready", h.Ready)
	handlers.NewTaraProject(queries, queries).Register(api)
	handlers.NewProjectExport(queries, queries).Register(api)
	handlers.NewProjectImport(queries).Register(api)
	handlers.NewItemDefinitions(queries, queries).Register(api)
	handlers.NewAssets(queries, queries).Register(api)
	handlers.NewAssetCybersecurityProperties(queries, queries).Register(api)
	handlers.NewDamageScenarioAssetProperties(queries, queries).Register(api)
	handlers.NewThreatScenarioAssetProperties(queries, queries).Register(api)
	handlers.NewRiskValues(queries, queries).Register(api)
	handlers.NewRiskTreatmentDecisions(queries, queries).Register(api)
	handlers.NewProjectMembers(queries, queries, o.directory).Register(api)
	handlers.NewAttackPath(queries, queries).Register(api)
	handlers.NewAttackFeasibilityRating(queries, queries).Register(api)
	handlers.NewThreatAttackPathLink(queries, queries).Register(api)
	handlers.NewDamageScenario(queries, queries).Register(api)
	handlers.NewThreatScenario(queries, queries).Register(api)
	handlers.NewImpactRating(queries, queries).Register(api)
	handlers.NewThreatDamageLink(queries, queries).Register(api)
	handlers.NewSearch(queries).Register(api)
	handlers.NewAssistant(selfRouted(mux), o.llm, o.llmModel).Register(api)
	handlers.Register(api, huma.Operation{
		OperationID: "current-user",
		Method:      http.MethodGet,
		Path:        "/api/v1/me",
		Summary:     "Get the current user",
		Security:    []map[string][]string{{"bearer": {}}},
	}, handlers.WithoutProject(), func(ctx context.Context, _ *struct{}) (*struct{ Body auth.User }, error) {
		return &struct{ Body auth.User }{Body: auth.UserFromContext(ctx)}, nil
	})
	registerAttachments(api, o.attachments, queries)
	registerProjectTitleImage(api, o.attachments, queries)
	registerMCP(mux, api, manager, o.mcpWrite)
	// Fail closed: an /api/ operation without an access declaration must not be served.
	if err := handlers.CheckAccessDeclared(api.OpenAPI()); err != nil {
		panic(err)
	}
	return mux, api
}
