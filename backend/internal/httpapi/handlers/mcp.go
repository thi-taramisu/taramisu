package handlers

// MCP endpoint (#448). Like the assistant's tools, each tool reads a GET route as the caller.

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const mcpInstructions = `Read-only access to Taramisu, a tool for threat analysis and risk assessment (TARA) according
to ISO/SAE 21434. Start with list_projects to find the ID of a project.`

type mcpProjectInput struct {
	ProjectID string `json:"project_id" jsonschema:"ID (UUID) of the project, from list_projects"`
}

// NewMCP returns the MCP endpoint. Stateless with plain JSON, so any replica can answer.
func NewMCP(routes http.Handler, spec *huma.OpenAPI) http.Handler {
	listProjects := resolveMCPRoute(spec, "list-tara-projects")
	getProject := resolveMCPRoute(spec, "get-tara-project", "id")
	server := mcp.NewServer(&mcp.Implementation{Name: "taramisu", Title: "Taramisu", Version: "1.0.0"},
		&mcp.ServerOptions{Instructions: mcpInstructions})

	mcp.AddTool(server, &mcp.Tool{
		Name: "list_projects",
		Description: "Lists the TARA projects the user has a role in, newest first: ID, name, description, " +
			"archive timestamp (null for an active project) and the user's role (VIEWER, EDITOR or OWNER).",
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
	}, func(ctx context.Context, req *mcp.CallToolRequest, _ struct{}) (*mcp.CallToolResult, any, error) {
		return mcpRead(ctx, routes, req, listProjects.path())
	})

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_project",
		Description: "Returns one active TARA project: name, description, default rating method and the user's role.",
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
	}, func(ctx context.Context, req *mcp.CallToolRequest, in mcpProjectInput) (*mcp.CallToolResult, any, error) {
		id, err := uuid.Parse(in.ProjectID)
		if err != nil {
			return nil, nil, errors.New("project_id is not a UUID; get the ID from list_projects")
		}
		return mcpRead(ctx, routes, req, getProject.path(id.String()))
	})

	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server },
		&mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
}

// mcpRead returns the route's JSON. A refusal keeps the route's message; other errors stay internal.
func mcpRead(ctx context.Context, routes http.Handler, req *mcp.CallToolRequest, path string) (*mcp.CallToolResult, any, error) {
	body, err := readRoute(ctx, routes, req.Extra.Header.Get("Authorization"), path)
	var denied *routeDeniedError
	switch {
	case errors.As(err, &denied):
		return nil, nil, denied
	case err != nil:
		slog.ErrorContext(ctx, "mcp tool failed", "tool", req.Params.Name, "error", err)
		return nil, nil, errors.New("internal server error")
	}
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(body)}}}, nil, nil
}

// mcpRoute is a GET operation's path with its parameters in path order.
type mcpRoute struct {
	template string
	params   []string
}

var pathParam = regexp.MustCompile(`\{([^}]+)\}`)

// resolveMCPRoute panics if the GET operation or its parameters changed, so the API fails at startup.
func resolveMCPRoute(spec *huma.OpenAPI, operationID string, params ...string) mcpRoute {
	for template, item := range spec.Paths {
		if item.Get == nil || item.Get.OperationID != operationID {
			continue
		}
		matches := pathParam.FindAllStringSubmatch(template, -1)
		found := make([]string, 0, len(matches))
		for _, m := range matches {
			found = append(found, m[1])
		}
		if !slices.Equal(found, params) {
			panic(fmt.Sprintf("mcp: operation %q has path parameters %v, want %v", operationID, found, params))
		}
		return mcpRoute{template: template, params: params}
	}
	panic(fmt.Sprintf("mcp: no GET operation %q", operationID))
}

// path fills in the path parameters in order.
func (r mcpRoute) path(values ...string) string {
	if len(values) != len(r.params) {
		panic(fmt.Sprintf("mcp: %s takes %d values, got %d", r.template, len(r.params), len(values)))
	}
	pairs := make([]string, 0, 2*len(values))
	for i, value := range values {
		pairs = append(pairs, "{"+r.params[i]+"}", url.PathEscape(value))
	}
	return strings.NewReplacer(pairs...).Replace(r.template)
}
