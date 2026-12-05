package handlers

import (
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
)

func TestResolveMCPRoute(t *testing.T) {
	spec := &huma.OpenAPI{Paths: map[string]*huma.PathItem{
		"/api/v1/projects/{id}":                         {Get: &huma.Operation{OperationID: "get-tara-project"}},
		"/api/v1/projects/{project_id}/members/{id}":    {Get: &huma.Operation{OperationID: "get-member"}},
		"/api/v1/projects/{project_id}/members/{id}/do": {Post: &huma.Operation{OperationID: "change-member"}},
	}}

	if got := resolveMCPRoute(spec, "get-tara-project", "id").path("a b"); got != "/api/v1/projects/a%20b" {
		t.Errorf("path = %q", got)
	}
	if got := resolveMCPRoute(spec, "get-member", "project_id", "id").path("p1", "m1"); got != "/api/v1/projects/p1/members/m1" {
		t.Errorf("path = %q", got)
	}

	for _, tc := range []struct {
		name, operationID string
		params            []string
		want              string
	}{
		{"unknown operation", "list-everything", nil, `no GET operation "list-everything"`},
		{"not a GET", "change-member", []string{"project_id", "id"}, `no GET operation "change-member"`},
		{"missing parameter", "get-member", []string{"project_id"}, "has path parameters"},
		{"parameters out of order", "get-member", []string{"id", "project_id"}, "has path parameters"},
		{"extra parameter", "get-tara-project", []string{"id", "project_id"}, "has path parameters"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if r, _ := recover().(string); !strings.Contains(r, tc.want) {
					t.Errorf("panic = %q, want one with %q", r, tc.want)
				}
			}()
			resolveMCPRoute(spec, tc.operationID, tc.params...)
		})
	}
}
