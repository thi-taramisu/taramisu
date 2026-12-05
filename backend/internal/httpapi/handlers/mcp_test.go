package handlers_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
)

// mcpStore adds the project list to the assistant's fake.
type mcpStore struct {
	*assistantStore
	listUser pgtype.UUID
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
func mcpAPI(t *testing.T, role db.ProjectRole) (http.Handler, string, *mcpStore) {
	t.Helper()
	store := &mcpStore{assistantStore: &assistantStore{itemStore: newItemStore()}}
	store.role = role
	fixture := authtest.NewFixture(t, store)
	return httpapi.New(store, fixture.Manager), "Bearer " + fixture.Token(t, nil), store
}

// mcpSession connects an MCP client as a user with the given role.
func mcpSession(t *testing.T, role db.ProjectRole) (*mcp.ClientSession, *mcpStore) {
	t.Helper()
	api, token, store := mcpAPI(t, role)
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

func TestMCPListsReadOnlyProjectTools(t *testing.T) {
	session, _ := mcpSession(t, db.ProjectRoleVIEWER)

	list, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	names := make([]string, 0, len(list.Tools))
	for _, tool := range list.Tools {
		names = append(names, tool.Name)
		if tool.Annotations == nil || !tool.Annotations.ReadOnlyHint {
			t.Errorf("tool %s is not marked read-only", tool.Name)
		}
	}
	slices.Sort(names)
	if strings.Join(names, ",") != "get_project,list_projects" {
		t.Errorf("tools = %v", names)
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
}

func TestMCPToolErrors(t *testing.T) {
	// Without a role, the route's 404 becomes a tool error.
	session, store := mcpSession(t, "")
	for _, tc := range []struct{ name, projectID, want string }{
		{"refused project", itemProjectID, "status 404"},
		{"not a UUID", "Demo ECU", "get the ID from list_projects"},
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
	if len(store.projectRequests) != 0 {
		t.Errorf("project reads = %v, want none", store.projectRequests)
	}
}

func TestMCPRequiresBearerToken(t *testing.T) {
	api, _, _ := mcpAPI(t, db.ProjectRoleVIEWER)
	w := request(api, http.MethodPost, "/api/v1/mcp", `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, nil)
	if w.Code != http.StatusUnauthorized {
		t.Errorf("status = %d, want 401", w.Code)
	}
}
