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

// The model cannot send headers, only the version argument; the messages of 412 and 428 must not ask for headers.
func TestMCPCallRephrasesVersionRefusals(t *testing.T) {
	for _, tc := range []struct {
		name    string
		status  int
		detail  string
		ifMatch string
		want    string
	}{
		{"no rating yet", http.StatusPreconditionFailed, "the record does not exist; send If-None-Match: * to create it", `"3"`, "call without version"},
		{"changed meanwhile", http.StatusPreconditionFailed, "the record was changed in the meantime; reload it and apply the change again", `"3"`, "pass its current version"},
		{"exists already", http.StatusPreconditionFailed, "the record exists already; reload it and send its ETag as If-Match to replace it", "", "pass its version to change it"},
		{"version missing", http.StatusPreconditionRequired, "send the version the change is based on as If-Match; read the record to get its ETag", "", "pass the version"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			routes := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/problem+json")
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(`{"detail":"` + tc.detail + `"}`))
			})
			header := http.Header{}
			if tc.ifMatch != "" {
				header.Set("If-Match", tc.ifMatch)
			} else {
				header.Set("If-None-Match", "*")
			}
			req := &mcp.CallToolRequest{Params: &mcp.CallToolParamsRaw{Name: "set_attack_feasibility_rating"}, Extra: &mcp.RequestExtra{Header: http.Header{}}}
			_, _, err := mcpCall(t.Context(), routes, req, http.MethodPut, "/api/v1/x", []byte(`{}`), header)
			if err == nil || !strings.Contains(err.Error(), tc.want) || strings.Contains(err.Error(), "If-") || strings.Contains(err.Error(), "ETag") {
				t.Errorf("error = %v, want %q and no header names", err, tc.want)
			}
		})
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
		"/api/v1/projects/{id}/attachments": {Post: &huma.Operation{
			OperationID: "upload-attachment",
			RequestBody: &huma.RequestBody{Content: map[string]*huma.MediaType{"multipart/form-data": {}}},
		}},
	}}

	tool, route := newMCPTool(spec, "get_asset", "get-asset")
	schema := tool.InputSchema.(map[string]any)
	if got := schema["required"].([]string); strings.Join(got, ",") != "item_definition_id,asset_id" {
		t.Errorf("required = %v, want IDs named after their collections", got)
	}
	path, body, header, err := route.request(map[string]any{"item_definition_id": "11111111-1111-4111-8111-111111111111", "asset_id": "22222222-2222-4222-8222-222222222222"})
	if err != nil || path != "/api/v1/item-definitions/11111111-1111-4111-8111-111111111111/assets/22222222-2222-4222-8222-222222222222" {
		t.Errorf("path = %q, %v", path, err)
	}
	if route.method != http.MethodGet || body != nil || len(header) != 0 {
		t.Errorf("method, body, header = %s, %s, %v; want a plain GET", route.method, body, header)
	}
	if _, _, _, err := route.request(map[string]any{"item_definition_id": "../projects", "asset_id": "x"}); err == nil {
		t.Error("request accepted an ID that is not a UUID")
	}
	if tool.Description != "Get an asset." || !tool.Annotations.ReadOnlyHint {
		t.Errorf("tool = %+v", tool)
	}

	// Paged lists ask for the largest page; limit is not an argument, the other query parameters are.
	tool, route = newMCPTool(spec, "list_properties", "list-properties")
	properties := tool.InputSchema.(map[string]any)["properties"].(map[string]any)
	if _, ok := properties["limit"]; ok || properties["offset"] == nil || properties["type"].(map[string]any)["description"] != "Only these types" {
		t.Errorf("properties = %v", properties)
	}
	if properties["project_id"].(map[string]any)["description"] != "ID (UUID) of the project" {
		t.Errorf("project_id = %v", properties["project_id"])
	}
	path, _, _, err = route.request(map[string]any{"project_id": "11111111-1111-4111-8111-111111111111", "offset": 100.0, "type": []any{"a", "b"}})
	if err != nil || path != "/api/v1/projects/11111111-1111-4111-8111-111111111111/cybersecurity-properties?limit=100&offset=100&type=a&type=b" {
		t.Errorf("path = %q, %v", path, err)
	}
	if !strings.HasSuffix(tool.Description, "Pass offset for the next records.") {
		t.Errorf("description = %q", tool.Description)
	}

	for _, operationID := range []string{"list-everything", "upload-attachment"} {
		t.Run(operationID, func(t *testing.T) {
			defer func() {
				if r, _ := recover().(string); !strings.Contains(r, `no JSON operation "`+operationID+`"`) {
					t.Errorf("panic = %q", r)
				}
			}()
			newMCPTool(spec, "tool", operationID)
		})
	}
}

func TestNewMCPWriteTool(t *testing.T) {
	uuidParam := func(name string) *huma.Param {
		return &huma.Param{Name: name, In: "path", Required: true, Schema: &huma.Schema{Type: "string", Format: "uuid"}}
	}
	ifMatch := &huma.Param{Name: "If-Match", In: "header", Schema: &huma.Schema{Type: "string"}}
	ifNoneMatch := &huma.Param{Name: "If-None-Match", In: "header", Schema: &huma.Schema{Type: "string"}}
	registry := huma.NewMapRegistry("#/components/schemas/", huma.DefaultSchemaNamer)
	registry.Map()["AssetBody"] = &huma.Schema{Type: "object", Required: []string{"name"}, Properties: map[string]*huma.Schema{
		"name":        {Type: "string"},
		"description": {Type: "string", Nullable: true},
	}}
	registry.Map()["UpdateAssetBody"] = &huma.Schema{Type: "object", Properties: registry.Map()["AssetBody"].Properties}
	registry.Map()["RatingBody"] = &huma.Schema{Type: "object", Properties: map[string]*huma.Schema{"rationale": {Type: "string"}}}
	registry.Map()["ClashBody"] = &huma.Schema{Type: "object", Properties: map[string]*huma.Schema{"version": {Type: "string"}}}
	jsonBody := func(name string) *huma.RequestBody {
		return &huma.RequestBody{Content: map[string]*huma.MediaType{"application/json": {Schema: &huma.Schema{Ref: "#/components/schemas/" + name}}}}
	}
	spec := &huma.OpenAPI{Components: &huma.Components{Schemas: registry}, Paths: map[string]*huma.PathItem{
		"/api/v1/item-definitions/{item_definition_id}/assets": {Post: &huma.Operation{
			OperationID: "create-asset", Summary: "Create an asset",
			Parameters: []*huma.Param{uuidParam("item_definition_id")}, RequestBody: jsonBody("AssetBody"),
		}},
		"/api/v1/item-definitions/{item_definition_id}/assets/{id}": {Patch: &huma.Operation{
			OperationID: "update-asset", Summary: "Update an asset",
			Parameters: []*huma.Param{ifMatch, uuidParam("item_definition_id"), uuidParam("id")}, RequestBody: jsonBody("UpdateAssetBody"),
		}},
		"/api/v1/attack-paths/{attack_path_id}/rating": {Put: &huma.Operation{
			OperationID: "replace-rating", Summary: "Create or replace the rating",
			Parameters: []*huma.Param{uuidParam("attack_path_id"), ifMatch, ifNoneMatch}, RequestBody: jsonBody("RatingBody"),
		}},
		"/api/v1/clashes/{id}": {Patch: &huma.Operation{
			OperationID: "update-clash", Parameters: []*huma.Param{ifMatch, uuidParam("id")}, RequestBody: jsonBody("ClashBody"),
		}},
	}}
	const itemID, assetID = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"

	// A create sends the body fields and no version; it changes nothing that exists.
	tool, route := newMCPTool(spec, "create_asset", "create-asset")
	if got := strings.Join(tool.InputSchema.(map[string]any)["required"].([]string), ","); got != "item_definition_id,name" {
		t.Errorf("required = %s", got)
	}
	if tool.Annotations.ReadOnlyHint || tool.Annotations.DestructiveHint == nil || *tool.Annotations.DestructiveHint {
		t.Errorf("annotations = %+v, want a write that is not destructive", tool.Annotations)
	}
	path, body, header, err := route.request(map[string]any{"item_definition_id": itemID, "name": "CAN message"})
	if err != nil || route.method != http.MethodPost || path != "/api/v1/item-definitions/"+itemID+"/assets" ||
		string(body) != `{"name":"CAN message"}` || len(header) != 0 {
		t.Errorf("request = %s %s %s %v, %v", route.method, path, body, header, err)
	}

	// A change needs the version and sends only the given fields; null clears one.
	tool, route = newMCPTool(spec, "update_asset", "update-asset")
	if got := strings.Join(tool.InputSchema.(map[string]any)["required"].([]string), ","); got != "item_definition_id,asset_id,version" {
		t.Errorf("required = %s", got)
	}
	if tool.Annotations.ReadOnlyHint || tool.Annotations.DestructiveHint != nil {
		t.Errorf("annotations = %+v, want a write that may be destructive", tool.Annotations)
	}
	path, body, header, err = route.request(map[string]any{"item_definition_id": itemID, "asset_id": assetID, "version": 3.0, "description": nil})
	if err != nil || route.method != http.MethodPatch || path != "/api/v1/item-definitions/"+itemID+"/assets/"+assetID ||
		string(body) != `{"description":null}` || header.Get("If-Match") != `"3"` {
		t.Errorf("request = %s %s %s %v, %v", route.method, path, body, header, err)
	}

	// An upsert takes the version only to replace; without it, it creates the record or fails.
	tool, route = newMCPTool(spec, "set_rating", "replace-rating")
	if got := tool.InputSchema.(map[string]any)["required"].([]string); len(got) != 1 {
		t.Errorf("required = %v, want only the attack path", got)
	}
	_, _, header, _ = route.request(map[string]any{"attack_path_id": assetID})
	if header.Get("If-None-Match") != "*" || header.Get("If-Match") != "" {
		t.Errorf("header = %v, want If-None-Match: *", header)
	}
	_, _, header, _ = route.request(map[string]any{"attack_path_id": assetID, "version": 2.0})
	if header.Get("If-Match") != `"2"` || header.Get("If-None-Match") != "" {
		t.Errorf("header = %v, want If-Match", header)
	}

	defer func() {
		if r, _ := recover().(string); !strings.Contains(r, `update-clash has the body field "version" twice`) {
			t.Errorf("panic = %q", r)
		}
	}()
	newMCPTool(spec, "update_clash", "update-clash")
}

func TestMCPRefusal(t *testing.T) {
	res := &routeResponse{status: http.StatusUnprocessableEntity}
	res.body.WriteString(`{"detail":"validation failed","errors":[{"message":"expected length >= 1","location":"body.name"}]}`)
	if got := mcpRefusal(res, nil).Error(); got != "status 422: validation failed; body.name: expected length >= 1" {
		t.Errorf("refusal = %q", got)
	}
}

func TestMCPToolsAreUnique(t *testing.T) {
	names, operations := map[string]bool{}, map[string]bool{}
	for _, tool := range append(mcpReadTools[:len(mcpReadTools):len(mcpReadTools)], mcpWriteTools...) {
		if names[tool.name] || operations[tool.operationID] {
			t.Errorf("%s (%s) is listed twice", tool.name, tool.operationID)
		}
		names[tool.name], operations[tool.operationID] = true, true
	}
}
