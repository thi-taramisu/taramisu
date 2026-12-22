package handlers_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

// mcpStore adds the project list and the page offset to the assistant's fake.
type mcpStore struct {
	*assistantStore
	listUser   pgtype.UUID
	listOffset int32
}

func (s *mcpStore) ListItemDefinitions(ctx context.Context, p db.ListItemDefinitionsParams) ([]db.ItemDefinition, error) {
	s.listOffset = p.PageOffset
	return s.assistantStore.ListItemDefinitions(ctx, p)
}

func (s *mcpStore) ListTaraProjects(_ context.Context, p db.ListTaraProjectsParams) ([]db.ListTaraProjectsRow, error) {
	s.listUser = p.UserID
	return []db.ListTaraProjectsRow{{ID: s.row.TaraProjectID, Name: "Demo ECU", Role: db.ProjectRoleVIEWER}}, nil
}

// bearer sends the token with every request.
type bearer string

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", string(b))
	return http.DefaultTransport.RoundTrip(r)
}

// mcpAPI returns the API, a token and the store for a user with the given role.
func mcpAPI(t *testing.T, role db.ProjectRole, opts ...httpapi.Option) (http.Handler, string, *mcpStore) {
	t.Helper()
	store := &mcpStore{assistantStore: &assistantStore{itemStore: newItemStore()}}
	store.role = role
	fixture := authtest.NewFixture(t, store)
	return httpapi.New(store, fixture.Manager, opts...), "Bearer " + fixture.Token(t, nil), store
}

// mcpSession connects an MCP client as a user with the given role.
func mcpSession(t *testing.T, role db.ProjectRole, opts ...httpapi.Option) (*mcp.ClientSession, *mcpStore) {
	t.Helper()
	api, token, store := mcpAPI(t, role, opts...)
	server := httptest.NewServer(api)
	t.Cleanup(server.Close)

	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0.0"}, nil)
	transport := &mcp.StreamableClientTransport{
		Endpoint: server.URL + "/api/v1/mcp", HTTPClient: &http.Client{Transport: bearer(token)}, MaxRetries: -1,
	}
	session, err := client.Connect(t.Context(), transport, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = session.Close() })
	return session, store
}

func toolText(t *testing.T, result *mcp.CallToolResult) string {
	t.Helper()
	if len(result.Content) != 1 {
		t.Fatalf("content = %+v, want one text", result.Content)
	}
	text, ok := result.Content[0].(*mcp.TextContent)
	if !ok {
		t.Fatalf("content = %T, want text", result.Content[0])
	}
	return text.Text
}

// mcpNotOffered are the GET operations without a tool (see mcpReadTools).
var mcpNotOffered = []string{
	"current-user", "assistant-status", "list-assignable-groups", "download-attachment", "download-item-attachment",
	"download-asset-attachment", "download-damage-scenario-attachment", "download-threat-scenario-attachment",
	"download-attack-path-attachment", "get-project-title-image", "export-tara-project",
}

// Every GET operation under /api/ is a read-only tool, unless it is listed as not offered.
func TestMCPOffersEveryReadOperation(t *testing.T) {
	session, _ := mcpSession(t, db.ProjectRoleVIEWER)
	list, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range list.Tools {
		if tool.Annotations == nil || !tool.Annotations.ReadOnlyHint || tool.Description == "" {
			t.Errorf("tool %s is not read-only or has no description", tool.Name)
		}
	}
	var reads []string
	for path, item := range httpapi.OpenAPI().Paths {
		if item.Get != nil && strings.HasPrefix(path, "/api/") && !slices.Contains(mcpNotOffered, item.Get.OperationID) {
			reads = append(reads, item.Get.OperationID)
		}
	}
	offered := handlers.MCPReadOperationIDs()
	slices.Sort(offered)
	slices.Sort(reads)
	if !slices.Equal(offered, reads) {
		t.Errorf("read tools offer operations %v, the API has %v; add a tool or list the operation as not offered", offered, reads)
	}
	if len(list.Tools) != len(offered) {
		t.Errorf("%d tools listed for %d read tools", len(list.Tools), len(offered))
	}
}

// mcpWriteNotOffered are the write operations without a tool besides DELETE (see mcpWriteTools).
var mcpWriteNotOffered = []string{
	"replace-item-definition", "replace-asset", "replace-asset-cybersecurity-property", "replace-damage-scenario",
	"replace-damage-scenario-asset-property", "replace-impact-rating", "replace-threat-scenario",
	"replace-threat-scenario-asset-property", "replace-attack-path", "replace-risk-treatment-decision",
	"create-tara-project", "import-tara-project", "replace-tara-project", "update-tara-project", "archive-tara-project",
	"unarchive-tara-project", "add-tara-project-favorite", "add-project-member", "update-project-member", "upload-attachment", "upload-item-attachment",
	"upload-asset-attachment", "upload-damage-scenario-attachment", "upload-threat-scenario-attachment",
	"upload-attack-path-attachment", "replace-project-title-image", "ask-assistant",
}

// With MCP_WRITE_ENABLED, every POST, PUT, and PATCH under /api/ is a tool too, unless it is listed as not offered.
func TestMCPOffersWriteOperationsOnlyWhenEnabled(t *testing.T) {
	session, _ := mcpSession(t, db.ProjectRoleEDITOR, httpapi.WithMCPWrite())
	list, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var reads, writes []string
	for path, item := range httpapi.OpenAPI().Paths {
		if !strings.HasPrefix(path, "/api/") {
			continue
		}
		if item.Get != nil && !slices.Contains(mcpNotOffered, item.Get.OperationID) {
			reads = append(reads, item.Get.OperationID)
		}
		for _, op := range []*huma.Operation{item.Post, item.Put, item.Patch} {
			if op != nil && !slices.Contains(mcpWriteNotOffered, op.OperationID) {
				writes = append(writes, op.OperationID)
			}
		}
	}
	var writeTools int
	for _, tool := range list.Tools {
		if tool.Annotations.ReadOnlyHint {
			continue
		}
		writeTools++
		creates := strings.HasPrefix(tool.Name, "create_")
		if creates != (tool.Annotations.DestructiveHint != nil && !*tool.Annotations.DestructiveHint) {
			t.Errorf("tool %s: destructive hint = %v; only creating tools are not destructive", tool.Name, tool.Annotations.DestructiveHint)
		}
	}
	if writeTools != len(writes) || len(list.Tools) != len(reads)+len(writes) {
		t.Errorf("%d write tools for %d write operations %v; add a tool or list the operation as not offered", writeTools, len(writes), writes)
	}
}

func TestMCPToolsReadTheRoutesAsTheCaller(t *testing.T) {
	session, store := mcpSession(t, db.ProjectRoleVIEWER)

	projects, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: "list_projects"})
	if err != nil {
		t.Fatal(err)
	}
	if projects.IsError || !strings.Contains(toolText(t, projects), `"id":"`+itemProjectID+`"`) {
		t.Errorf("list_projects = %+v", projects.Content)
	}
	if store.listUser.String() != itemUserID {
		t.Errorf("projects listed for user %s, want the caller %s", store.listUser.String(), itemUserID)
	}

	project, err := session.CallTool(t.Context(), &mcp.CallToolParams{
		Name: "get_project", Arguments: map[string]any{"project_id": itemProjectID},
	})
	if err != nil {
		t.Fatal(err)
	}
	// The route's access check ran with the caller's token.
	if text := toolText(t, project); project.IsError || !strings.Contains(text, `"Demo ECU"`) || !strings.Contains(text, `"role":"VIEWER"`) {
		t.Errorf("get_project = %s", text)
	}
	if store.roleChecks != 1 {
		t.Errorf("access checks = %d, want 1", store.roleChecks)
	}

	// Lists ask for the largest page and pass the offset on.
	items, err := session.CallTool(t.Context(), &mcp.CallToolParams{
		Name: "list_item_definitions", Arguments: map[string]any{"project_id": itemProjectID, "offset": 100},
	})
	if err != nil {
		t.Fatal(err)
	}
	if text := toolText(t, items); items.IsError || !strings.Contains(text, `"Headlamp"`) {
		t.Errorf("list_item_definitions = %s", text)
	}
	if store.listLimit != 100 || store.listOffset != 100 {
		t.Errorf("limit, offset = %d, %d, want 100, 100", store.listLimit, store.listOffset)
	}
}

func TestMCPToolErrors(t *testing.T) {
	// Without a role, the route's 404 becomes a tool error.
	session, store := mcpSession(t, "")
	for _, tc := range []struct{ name, projectID, want string }{
		{"refused project", itemProjectID, "status 404"},
		{"not a UUID", "Demo ECU", "project_id is not a UUID"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			result, err := session.CallTool(t.Context(), &mcp.CallToolParams{
				Name: "get_project", Arguments: map[string]any{"project_id": tc.projectID},
			})
			if err != nil {
				t.Fatal(err)
			}
			if text := toolText(t, result); !result.IsError || !strings.Contains(text, tc.want) {
				t.Errorf("result = %q (error %v), want a tool error with %q", text, result.IsError, tc.want)
			}
		})
	}
	if len(store.projectReads) != 0 {
		t.Errorf("project reads = %v, want none", store.projectReads)
	}
}

func TestMCPWriteToolsChangeAsTheCaller(t *testing.T) {
	session, store := mcpSession(t, db.ProjectRoleEDITOR, httpapi.WithMCPWrite())
	call := func(name string, args map[string]any) (string, bool) {
		t.Helper()
		result, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: name, Arguments: args})
		if err != nil {
			t.Fatal(err)
		}
		return toolText(t, result), result.IsError
	}

	text, isError := call("create_item_definition", map[string]any{"project_id": itemProjectID, "name": "Wiper ECU", "scope_type": "ITEM"})
	if isError || !strings.Contains(text, `"Wiper ECU"`) {
		t.Errorf("create_item_definition = %s", text)
	}
	// The audit history records the caller as the actor, as for a change in the app.
	if len(store.audit.changes) != 1 || store.audit.changes[0].Event != "item_definition.created" || store.audit.actors[0].UserID.String() != itemUserID {
		t.Errorf("audit = %+v, %+v", store.audit.actors, store.audit.changes)
	}
	// Only the given fields change; null clears one.
	text, isError = call("update_item_definition", map[string]any{
		"project_id": itemProjectID, "item_definition_id": itemDefinitionID, "version": 0, "name": "Headlamp v2", "boundary": nil,
	})
	if isError || store.patch.Name == nil || *store.patch.Name != "Headlamp v2" || !store.patch.SetBoundary || store.patch.ScopeType != nil {
		t.Errorf("update_item_definition = %s, patch = %+v", text, store.patch)
	}
	if text, isError = call("update_item_definition", map[string]any{
		"project_id": itemProjectID, "item_definition_id": itemDefinitionID, "version": 5, "name": "Stale",
	}); !isError || !strings.Contains(text, "status 412") {
		t.Errorf("stale version = %s, want a 412 tool error", text)
	}
	if text, isError = call("update_item_definition", map[string]any{
		"project_id": itemProjectID, "item_definition_id": itemDefinitionID, "name": "No version",
	}); !isError || !strings.Contains(text, "version") {
		t.Errorf("without version = %s, want a tool error naming it", text)
	}
	if len(store.audit.changes) != 1 {
		t.Errorf("audit events = %d, want none for the refused changes", len(store.audit.changes))
	}
}

func TestMCPWriteToolsKeepTheRoleCheck(t *testing.T) {
	session, store := mcpSession(t, db.ProjectRoleVIEWER, httpapi.WithMCPWrite())
	result, err := session.CallTool(t.Context(), &mcp.CallToolParams{
		Name: "create_item_definition", Arguments: map[string]any{"project_id": itemProjectID, "name": "Wiper ECU", "scope_type": "ITEM"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if text := toolText(t, result); !result.IsError || !strings.Contains(text, "status 403") {
		t.Errorf("viewer create = %s, want a 403 tool error", text)
	}
	if len(store.audit.changes) != 0 {
		t.Errorf("audit events = %d, want none", len(store.audit.changes))
	}
}

func TestMCPRequiresBearerToken(t *testing.T) {
	api, _, _ := mcpAPI(t, db.ProjectRoleVIEWER)
	w := request(api, http.MethodPost, "/api/v1/mcp", `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, nil)
	if w.Code != http.StatusUnauthorized {
		t.Errorf("status = %d, want 401", w.Code)
	}
}
