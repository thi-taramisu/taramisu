package handlers

import (
	"net/http"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// A route refusing a call with 4xx is the caller's mistake: the model gets the route's message and can correct the call.
// Only a 5xx is an internal error.
func TestMCPCallReturnsTheRoutesRefusal(t *testing.T) {
	for _, tc := range []struct {
		status int
		body   string
		want   string
	}{
		{http.StatusUnprocessableEntity, `{"detail":"validation failed","errors":[{"message":"is not a UUID","location":"path.project_id"}]}`, "status 422: validation failed; path.project_id: is not a UUID"},
		{http.StatusBadRequest, `{"detail":"bad request"}`, "status 400: bad request"},
		{http.StatusInternalServerError, `{"detail":"database down"}`, "internal server error"},
	} {
		routes := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(tc.status)
			_, _ = w.Write([]byte(tc.body))
		})
		req := &mcp.CallToolRequest{Params: &mcp.CallToolParamsRaw{Name: "get_project"}, Extra: &mcp.RequestExtra{Header: http.Header{}}}
		_, _, err := mcpCall(t.Context(), routes, req, http.MethodGet, "/api/v1/x", nil, nil)
		if err == nil || err.Error() != tc.want {
			t.Errorf("status %d: error = %v, want %q", tc.status, err, tc.want)
		}
	}
}

func TestNewMCPReadTool(t *testing.T) {
	maximum := 100.0
	uuidParam := func(name string) *huma.Param {
		return &huma.Param{Name: name, In: "path", Required: true, Schema: &huma.Schema{Type: "string", Format: "uuid"}}
	}
	spec := &huma.OpenAPI{Paths: map[string]*huma.PathItem{
		"/api/v1/item-definitions/{item_definition_id}/assets/{id}": {Get: &huma.Operation{
			OperationID: "get-asset", Summary: "Get an asset",
			Parameters: []*huma.Param{uuidParam("item_definition_id"), uuidParam("id")},
		}},
		"/api/v1/projects/{id}/cybersecurity-properties": {Get: &huma.Operation{
			OperationID: "list-properties", Summary: "List properties",
			Parameters: []*huma.Param{
				uuidParam("id"),
				{Name: "limit", In: "query", Schema: &huma.Schema{Type: "integer", Maximum: &maximum}},
				{Name: "offset", In: "query", Schema: &huma.Schema{Type: "integer"}},
				{Name: "type", In: "query", Description: "Only these types", Schema: &huma.Schema{Type: "array", Items: &huma.Schema{Type: "string"}}},
			},
		}},
		"/api/v1/projects": {Post: &huma.Operation{OperationID: "create-project"}},
	}}

	tool, route := newMCPReadTool(spec, "get_asset", "get-asset")
	schema := tool.InputSchema.(map[string]any)
	if got := schema["required"].([]string); strings.Join(got, ",") != "item_definition_id,asset_id" {
		t.Errorf("required = %v, want IDs named after their collections", got)
	}
	path, err := route.url(map[string]any{"item_definition_id": "11111111-1111-4111-8111-111111111111", "asset_id": "22222222-2222-4222-8222-222222222222"})
	if err != nil || path != "/api/v1/item-definitions/11111111-1111-4111-8111-111111111111/assets/22222222-2222-4222-8222-222222222222" {
		t.Errorf("url = %q, %v", path, err)
	}
	if _, err := route.url(map[string]any{"item_definition_id": "../projects", "asset_id": "x"}); err == nil {
		t.Error("url accepted an ID that is not a UUID")
	}
	if tool.Description != "Get an asset." || !tool.Annotations.ReadOnlyHint {
		t.Errorf("tool = %+v", tool)
	}

	// Paged lists ask for the largest page; limit is not an argument, the other query parameters are.
	tool, route = newMCPReadTool(spec, "list_properties", "list-properties")
	properties := tool.InputSchema.(map[string]any)["properties"].(map[string]any)
	if _, ok := properties["limit"]; ok || properties["offset"] == nil || properties["type"].(map[string]any)["description"] != "Only these types" {
		t.Errorf("properties = %v", properties)
	}
	if properties["project_id"].(map[string]any)["description"] != "ID (UUID) of the project" {
		t.Errorf("project_id = %v", properties["project_id"])
	}
	path, err = route.url(map[string]any{"project_id": "11111111-1111-4111-8111-111111111111", "offset": 100.0, "type": []any{"a", "b"}})
	if err != nil || path != "/api/v1/projects/11111111-1111-4111-8111-111111111111/cybersecurity-properties?limit=100&offset=100&type=a&type=b" {
		t.Errorf("url = %q, %v", path, err)
	}
	if !strings.HasSuffix(tool.Description, "Pass offset for the next records.") {
		t.Errorf("description = %q", tool.Description)
	}

	for _, operationID := range []string{"list-everything", "create-project"} {
		t.Run(operationID, func(t *testing.T) {
			defer func() {
				if r, _ := recover().(string); !strings.Contains(r, `no GET operation "`+operationID+`"`) {
					t.Errorf("panic = %q", r)
				}
			}()
			newMCPReadTool(spec, "tool", operationID)
		})
	}
}
