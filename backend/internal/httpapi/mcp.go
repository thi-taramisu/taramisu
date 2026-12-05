package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/thi-taramisu/taramisu/backend/internal/auth"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

// MCP login (#448): the 401 names the metadata (RFC 9728), the metadata names Authentik.
const (
	mcpPath         = "/api/v1/mcp"
	mcpMetadataPath = "/.well-known/oauth-protected-resource" + mcpPath
	// Same scopes as the frontend; profile carries the groups.
	mcpScopes = "openid profile email offline_access"
)

// registerMCP runs after all operations are registered, since the tools look up their routes.
func registerMCP(mux *chi.Mux, api huma.API, manager *auth.Manager, write bool) {
	mux.Handle(mcpPath, handlers.NewMCP(selfRouted(mux), api.OpenAPI(), write))
	mux.Get(mcpMetadataPath, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"resource":                 publicOrigin(r) + mcpPath,
			"authorization_servers":    []string{manager.Issuer()},
			"scopes_supported":         strings.Fields(mcpScopes),
			"bearer_methods_supported": []string{"header"},
			"resource_name":            "Taramisu",
		})
	})
}

// mcpChallenge adds the metadata URL and scopes to the endpoint's 401 challenge.
func mcpChallenge(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == mcpPath {
			params := fmt.Sprintf(`resource_metadata="%s", scope="%s"`, publicOrigin(r)+mcpMetadataPath, mcpScopes)
			w = &challengeWriter{ResponseWriter: w, params: params}
		}
		next.ServeHTTP(w, r)
	})
}

type challengeWriter struct {
	http.ResponseWriter
	params string
}

func (c *challengeWriter) WriteHeader(status int) {
	if challenge := c.Header().Get("WWW-Authenticate"); status == http.StatusUnauthorized && challenge != "" {
		if challenge == "Bearer" {
			c.Header().Set("WWW-Authenticate", "Bearer "+c.params)
		} else {
			c.Header().Set("WWW-Authenticate", challenge+", "+c.params)
		}
	}
	c.ResponseWriter.WriteHeader(status)
}

func (c *challengeWriter) Unwrap() http.ResponseWriter { return c.ResponseWriter }

// publicOrigin is the origin the client used, also behind the proxy.
func publicOrigin(r *http.Request) string {
	scheme := "http"
	if proto := r.Header.Get("X-Forwarded-Proto"); proto == "https" || proto == "http" {
		scheme = proto
	} else if r.TLS != nil {
		scheme = "https"
	}
	return scheme + "://" + r.Host
}
