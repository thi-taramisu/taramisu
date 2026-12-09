package handlers

// MCP endpoint (#448). Like the assistant's tools, each tool reads a GET route as the caller.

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

const mcpInstructions = `Read-only access to Taramisu, a tool for threat analysis and risk assessment (TARA) according
to ISO/SAE 21434. Start with list_projects or search to find IDs.`

// mcpReadTools are the GET operations offered as tools. Not offered: the caller's identity, the assistant status,
// IAM groups, attachment downloads (binary), and the project export (the whole project at once).
var mcpReadTools = []struct{ name, operationID string }{
	{"search", "search"},
	{"list_projects", "list-tara-projects"},
	{"get_project", "get-tara-project"},
	{"list_project_members", "list-project-members"},
	{"list_attachments", "list-attachments"},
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

// NewMCP returns the MCP endpoint. Stateless with plain JSON, so any replica can answer.
func NewMCP(routes http.Handler, spec *huma.OpenAPI) http.Handler {
	server := mcp.NewServer(&mcp.Implementation{Name: "taramisu", Title: "Taramisu", Version: "1.0.0"},
		&mcp.ServerOptions{Instructions: mcpInstructions})
	for _, t := range mcpReadTools {
		tool, route := newMCPReadTool(spec, t.name, t.operationID)
		mcp.AddTool(server, tool, func(ctx context.Context, req *mcp.CallToolRequest, in map[string]any) (*mcp.CallToolResult, any, error) {
			path, err := route.url(in)
			if err != nil {
				return nil, nil, err
			}
			return mcpCall(ctx, routes, req, http.MethodGet, path, nil, nil)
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
			return nil, nil, mcpRefusal(res)
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: res.body.String()}}}, nil, nil
	}
	if err == nil {
		err = fmt.Errorf("%s %s: status %d: %s", method, path, res.status, res.detail())
	}
	slog.ErrorContext(ctx, "mcp tool failed", "tool", req.Params.Name, "error", err)
	return nil, nil, errors.New("internal server error")
}

// mcpRefusal is the route's message with the arguments an invalid request names.
func mcpRefusal(res *routeResponse) error {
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

// mcpRoute builds a tool's request to its GET operation.
type mcpRoute struct {
	path  string
	ids   map[string]string // tool argument -> path parameter
	query []string
	paged bool
	limit int // largest page, if the operation names it
}

// newMCPReadTool describes a GET operation as a tool. Path parameters become IDs named after their collection
// (assets/{id} -> asset_id), query parameters keep their schema, and paged lists ask for the largest page.
// It panics if the operation is missing, so a changed route stops the API at startup.
func newMCPReadTool(spec *huma.OpenAPI, name, operationID string) (*mcp.Tool, mcpRoute) {
	for path, item := range spec.Paths {
		op := item.Get
		if op == nil || op.OperationID != operationID {
			continue
		}
		route := mcpRoute{path: path, ids: map[string]string{}}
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
				properties[p.Name] = queryProperty(p)
				if p.Required {
					required = append(required, p.Name)
				}
			}
		}
		description := strings.TrimSuffix(op.Summary, ".") + "."
		if op.Description != "" {
			description += " " + op.Description
		}
		if route.paged {
			description += " Pass offset for the next records."
		}
		return &mcp.Tool{
			Name: name, Description: description, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
			InputSchema: map[string]any{
				"type": "object", "properties": properties, "required": required, "additionalProperties": false,
			},
		}, route
	}
	panic(fmt.Sprintf("mcp: no GET operation %q", operationID))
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

// queryProperty is the query parameter's schema with its description.
func queryProperty(p *huma.Param) map[string]any {
	raw, err := json.Marshal(p.Schema)
	if err != nil {
		panic(err)
	}
	var property map[string]any
	if err := json.Unmarshal(raw, &property); err != nil {
		panic(err)
	}
	if p.Description != "" {
		property["description"] = p.Description
	}
	return property
}

// url fills in the IDs and query parameters of a validated tool call.
func (r mcpRoute) url(in map[string]any) (string, error) {
	path := r.path
	for arg, param := range r.ids {
		id, err := uuid.Parse(fmt.Sprint(in[arg]))
		if err != nil {
			return "", fmt.Errorf("%s is not a UUID", arg)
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
	return path, nil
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
