package handlers

// MCP endpoint (#448). Like the assistant's tools, each tool calls a route as the caller.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const mcpInstructions = `Access to Taramisu, a tool for threat analysis and risk assessment (TARA) according to
ISO/SAE 21434. Start with list_projects or search to find IDs.`

const mcpWriteInstructions = ` Changing tools are experimental. A change of an existing record takes the version from
the record as last read; if someone changed it since, read it again.`

type mcpTool struct{ name, operationID string }

// mcpReadTools are the GET operations offered as tools. Not offered: the caller's identity, the assistant status,
// IAM groups, attachment downloads and the project title image (binary), and the project export (the whole project at once).
var mcpReadTools = []mcpTool{
	{"search", "search"},
	{"list_projects", "list-tara-projects"},
	{"get_project", "get-tara-project"},
	{"list_project_members", "list-project-members"},
	{"list_attachments", "list-attachments"},
	{"list_item_attachments", "list-item-attachments"},
	{"list_asset_attachments", "list-asset-attachments"},
	{"list_damage_scenario_attachments", "list-damage-scenario-attachments"},
	{"list_threat_scenario_attachments", "list-threat-scenario-attachments"},
	{"list_attack_path_attachments", "list-attack-path-attachments"},
	{"list_item_definitions", "list-item-definitions"},
	{"get_item_definition", "get-item-definition"},
	{"list_assets", "list-assets"},
	{"get_asset", "get-asset"},
	{"list_asset_cybersecurity_properties", "list-asset-cybersecurity-properties"},
	{"get_asset_cybersecurity_property", "get-asset-cybersecurity-property"},
	{"list_damage_scenarios", "list-damage-scenarios"},
	{"get_damage_scenario", "get-damage-scenario"},
	{"list_damage_scenario_asset_properties", "list-damage-scenario-asset-properties"},
	{"get_damage_scenario_asset_property", "get-damage-scenario-asset-property"},
	{"list_impact_ratings", "list-impact-ratings"},
	{"get_impact_rating", "get-impact-rating"},
	{"list_threat_scenarios", "list-threat-scenarios"},
	{"get_threat_scenario", "get-threat-scenario"},
	{"list_threat_scenario_asset_properties", "list-threat-scenario-asset-properties"},
	{"get_threat_scenario_asset_property", "get-threat-scenario-asset-property"},
	{"list_threat_damage_links", "list-threat-damage-links"},
	{"list_attack_paths", "list-attack-paths"},
	{"get_attack_path", "get-attack-path"},
	{"get_attack_feasibility_rating", "get-attack-feasibility-rating"},
	{"list_threat_attack_path_links", "list-threat-attack-path-links"},
	{"get_threat_scenario_risks", "get-threat-scenario-risks"},
	{"list_risk_values", "list-risk-values"},
	{"get_risk_value", "get-risk-value"},
	{"list_risk_treatment_decisions", "list-risk-treatment-decisions"},
	{"get_risk_treatment_decision", "get-risk-treatment-decision"},
}

// mcpWriteTools create and change analysis content (ADR 0007). Not offered: other PUT operations, which clear omitted
// fields, deleting, members, project operations, attachments, the project title image, and the assistant.
var mcpWriteTools = []mcpTool{
	{"create_item_definition", "create-item-definition"},
	{"update_item_definition", "update-item-definition"},
	{"create_asset", "create-asset"},
	{"update_asset", "update-asset"},
	{"create_asset_cybersecurity_property", "create-asset-cybersecurity-property"},
	{"update_asset_cybersecurity_property", "update-asset-cybersecurity-property"},
	{"create_damage_scenario", "create-damage-scenario"},
	{"update_damage_scenario", "update-damage-scenario"},
	{"create_damage_scenario_asset_property", "create-damage-scenario-asset-property"},
	{"update_damage_scenario_asset_property", "update-damage-scenario-asset-property"},
	{"create_impact_rating", "create-impact-rating"},
	{"update_impact_rating", "update-impact-rating"},
	{"create_threat_scenario", "create-threat-scenario"},
	{"update_threat_scenario", "update-threat-scenario"},
	{"create_threat_scenario_asset_property", "create-threat-scenario-asset-property"},
	{"update_threat_scenario_asset_property", "update-threat-scenario-asset-property"},
	{"create_threat_damage_link", "create-threat-damage-link"},
	{"create_attack_path", "create-attack-path"},
	{"update_attack_path", "update-attack-path"},
	{"set_attack_feasibility_rating", "replace-attack-feasibility-rating"},
	{"update_attack_feasibility_rating", "update-attack-feasibility-rating"},
	{"create_threat_attack_path_link", "create-threat-attack-path-link"},
	{"create_risk_treatment_decision", "create-risk-treatment-decision"},
	{"update_risk_treatment_decision", "update-risk-treatment-decision"},
}

// NewMCP returns the MCP endpoint, with the write tools if write is set. Stateless with plain JSON, so any
// replica can answer.
func NewMCP(routes http.Handler, spec *huma.OpenAPI, write bool) http.Handler {
	instructions, tools := mcpInstructions, mcpReadTools
	if write {
		instructions += mcpWriteInstructions
		tools = append(tools[:len(tools):len(tools)], mcpWriteTools...)
	}
	server := mcp.NewServer(&mcp.Implementation{Name: "taramisu", Title: "Taramisu", Version: "1.0.0"},
		&mcp.ServerOptions{Instructions: instructions})
	for _, t := range tools {
		tool, route := newMCPTool(spec, t.name, t.operationID)
		mcp.AddTool(server, tool, func(ctx context.Context, req *mcp.CallToolRequest, in map[string]any) (*mcp.CallToolResult, any, error) {
			path, body, header, err := route.request(in)
			if err != nil {
				return nil, nil, err
			}
			return mcpCall(ctx, routes, req, route.method, path, body, header)
		})
	}
	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server },
		&mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
}

// mcpCall returns the route's JSON. A refusal goes back to the model with the route's message; other errors stay
// internal.
func mcpCall(ctx context.Context, routes http.Handler, req *mcp.CallToolRequest, method, path string, body []byte, header http.Header) (*mcp.CallToolResult, any, error) {
	res, err := sendRoute(ctx, routes, req.Extra.Header.Get("Authorization"), method, path, body, header)
	if err == nil && res.status < http.StatusInternalServerError {
		if res.status >= http.StatusBadRequest {
			return nil, nil, mcpRefusal(res, header)
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: res.body.String()}}}, nil, nil
	}
	if err == nil {
		err = fmt.Errorf("%s %s: status %d: %s", method, path, res.status, res.detail())
	}
	slog.ErrorContext(ctx, "mcp tool failed", "tool", req.Params.Name, "error", err)
	return nil, nil, errors.New("internal server error")
}

// mcpRefusal is the route's message with the arguments an invalid request names. The messages of 412 and 428 tell
// HTTP clients which header to send; the model only has the version argument, so they speak of that instead.
func mcpRefusal(res *routeResponse, header http.Header) error {
	switch {
	case res.status == http.StatusPreconditionRequired:
		return errors.New("status 428: pass the version of the record; read it first to get it")
	case res.status == http.StatusPreconditionFailed && header.Get("If-Match") == "":
		return errors.New("status 412: the record exists already; read it and pass its version to change it")
	case res.status == http.StatusPreconditionFailed:
		return errors.New("status 412: the record changed or does not exist; read it again and pass its current " +
			"version, or call without version if the tool can create the record")
	}
	var problem struct {
		Errors []struct{ Message, Location string } `json:"errors"`
	}
	_ = json.Unmarshal(res.body.Bytes(), &problem)
	var message strings.Builder
	fmt.Fprintf(&message, "status %d: %s", res.status, res.detail())
	for _, e := range problem.Errors {
		fmt.Fprintf(&message, "; %s: %s", e.Location, e.Message)
	}
	return errors.New(message.String())
}

// mcpVersion says whether a tool takes the version of the record it changes.
type mcpVersion int

const (
	noVersion       mcpVersion = iota
	requiredVersion            // sent as If-Match
	optionalVersion            // sent as If-Match; without it, If-None-Match: * creates the record
)

// mcpRoute builds a tool's request to its operation.
type mcpRoute struct {
	method  string
	path    string
	ids     map[string]string // tool argument -> path parameter
	query   []string
	paged   bool
	limit   int      // largest page, if the operation names it
	body    []string // tool arguments sent as the JSON body
	version mcpVersion
}

// newMCPTool describes an operation as a tool. Path parameters become IDs named after their collection
// (assets/{id} -> asset_id), query parameters and body fields keep their schema, paged lists ask for the largest
// page, and If-Match becomes the version argument.
// It panics if the operation is missing, so a changed route stops the API at startup.
func newMCPTool(spec *huma.OpenAPI, name, operationID string) (*mcp.Tool, mcpRoute) {
	path, method, op := mcpOperation(spec, operationID)
	route := mcpRoute{method: method, path: path, ids: map[string]string{}}
	properties, required := map[string]any{}, []string{}
	for _, p := range op.Parameters {
		switch {
		case p.In == "path":
			arg, words := idArgument(path, p.Name)
			route.ids[arg] = p.Name
			properties[arg] = map[string]any{"type": "string", "description": "ID (UUID) of the " + words}
			required = append(required, arg)
		case p.In == "query" && p.Name == "limit":
			route.paged = true
			if p.Schema.Maximum != nil {
				route.limit = int(*p.Schema.Maximum)
			}
		case p.In == "query":
			route.query = append(route.query, p.Name)
			properties[p.Name] = schemaProperty(p.Schema, p.Description)
			if p.Required {
				required = append(required, p.Name)
			}
		case p.In == "header" && p.Name == "If-Match":
			route.version = max(route.version, requiredVersion)
		case p.In == "header" && p.Name == "If-None-Match":
			route.version = optionalVersion
		}
	}
	switch route.version {
	case requiredVersion:
		properties["version"] = map[string]any{"type": "integer", "description": "Version of the record as last read"}
		required = append(required, "version")
	case optionalVersion:
		properties["version"] = map[string]any{"type": "integer",
			"description": "Version of the record as last read; omit it to create the record"}
	}
	if op.RequestBody != nil {
		body := op.RequestBody.Content["application/json"].Schema
		if body.Ref != "" {
			body = spec.Components.Schemas.SchemaFromRef(body.Ref)
		}
		for field, schema := range body.Properties {
			if properties[field] != nil {
				panic(fmt.Sprintf("mcp: %s has the body field %q twice", operationID, field))
			}
			route.body = append(route.body, field)
			properties[field] = schemaProperty(schema, "")
		}
		required = append(required, body.Required...)
	}

	description := strings.TrimSuffix(op.Summary, ".") + "."
	if op.Description != "" {
		description += " " + op.Description
	}
	if route.paged {
		description += " Pass offset for the next records."
	}
	annotations := &mcp.ToolAnnotations{ReadOnlyHint: method == http.MethodGet}
	if method == http.MethodPost {
		annotations.DestructiveHint = new(bool)
	}
	return &mcp.Tool{
		Name: name, Description: description, Annotations: annotations,
		InputSchema: map[string]any{
			"type": "object", "properties": properties, "required": required, "additionalProperties": false,
		},
	}, route
}

// mcpOperation finds an operation by its ID. Tools neither delete nor upload, so only JSON operations qualify.
func mcpOperation(spec *huma.OpenAPI, operationID string) (path, method string, op *huma.Operation) {
	for path, item := range spec.Paths {
		for method, op := range map[string]*huma.Operation{
			http.MethodGet: item.Get, http.MethodPost: item.Post, http.MethodPut: item.Put, http.MethodPatch: item.Patch,
		} {
			if op == nil || op.OperationID != operationID {
				continue
			}
			if op.RequestBody != nil && op.RequestBody.Content["application/json"] == nil {
				break
			}
			return path, method, op
		}
	}
	panic(fmt.Sprintf("mcp: no JSON operation %q", operationID))
}

// idArgument names a path parameter after the collection before it, with the words for its description.
func idArgument(path, param string) (arg, words string) {
	before, _, _ := strings.Cut(path, "/{"+param+"}")
	collection := before[strings.LastIndex(before, "/")+1:]
	if singular, ok := strings.CutSuffix(collection, "ies"); ok {
		collection = singular + "y"
	} else {
		collection = strings.TrimSuffix(collection, "s")
	}
	return strings.ReplaceAll(collection, "-", "_") + "_id", strings.ReplaceAll(collection, "-", " ")
}

// schemaProperty is a parameter's or field's schema with its description.
func schemaProperty(schema *huma.Schema, description string) map[string]any {
	raw, err := json.Marshal(schema)
	if err != nil {
		panic(err)
	}
	var property map[string]any
	if err := json.Unmarshal(raw, &property); err != nil {
		panic(err)
	}
	if description != "" {
		property["description"] = description
	}
	return property
}

// request fills in the IDs, query parameters, version, and body of a validated tool call.
func (r mcpRoute) request(in map[string]any) (path string, body []byte, header http.Header, err error) {
	path = r.path
	for arg, param := range r.ids {
		id, err := uuid.Parse(fmt.Sprint(in[arg]))
		if err != nil {
			return "", nil, nil, fmt.Errorf("%s is not a UUID", arg)
		}
		path = strings.Replace(path, "{"+param+"}", id.String(), 1)
	}
	query := url.Values{}
	if r.limit > 0 {
		query.Set("limit", strconv.Itoa(r.limit))
	}
	for _, name := range r.query {
		for _, v := range queryValues(in[name]) {
			query.Add(name, v)
		}
	}
	if len(query) > 0 {
		path += "?" + query.Encode()
	}

	header = http.Header{}
	switch version, ok := in["version"].(float64); {
	case ok:
		// Always sent, also where the server does not require it (REQUIRE_IF_MATCH).
		header.Set("If-Match", strconv.Quote(strconv.FormatFloat(version, 'f', -1, 64)))
	case r.version == optionalVersion:
		header.Set("If-None-Match", "*")
	}
	if r.body != nil {
		fields := map[string]any{}
		for _, field := range r.body {
			if v, ok := in[field]; ok {
				fields[field] = v
			}
		}
		if body, err = json.Marshal(fields); err != nil {
			return "", nil, nil, err
		}
	}
	return path, body, header, nil
}

// queryValues turns a JSON argument into query values; an array gives one value per element.
func queryValues(v any) []string {
	switch v := v.(type) {
	case nil:
		return nil
	case []any:
		var values []string
		for _, e := range v {
			values = append(values, queryValues(e)...)
		}
		return values
	case float64:
		return []string{strconv.FormatFloat(v, 'f', -1, 64)}
	default:
		return []string{fmt.Sprint(v)}
	}
}
