package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
)

// Without a token, the 401 leads the client to the metadata and from there to Authentik.
func TestMCPLoginDiscovery(t *testing.T) {
	manager, _ := authtest.NewManagerAndToken(t)
	handler := New(nil, manager)
	const origin = "https://taramisu.example"
	behindProxy := func(method, path, authorization string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, http.NoBody)
		r.Host = "taramisu.example"
		r.Header.Set("X-Forwarded-Proto", "https")
		if authorization != "" {
			r.Header.Set("Authorization", authorization)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	const params = `resource_metadata="` + origin + `/.well-known/oauth-protected-resource/api/v1/mcp", scope="openid profile email offline_access"`

	for _, tc := range []struct{ name, authorization, want string }{
		{"no token", "", "Bearer " + params},
		{"invalid token", "Bearer not-a-jwt", `Bearer error="invalid_token", ` + params},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := behindProxy(http.MethodPost, "/api/v1/mcp", tc.authorization)
			if w.Code != http.StatusUnauthorized || w.Header().Get("WWW-Authenticate") != tc.want {
				t.Errorf("status %d, WWW-Authenticate %q, want 401 with %q", w.Code, w.Header().Get("WWW-Authenticate"), tc.want)
			}
		})
	}
	// Other routes keep their plain challenge.
	if got := behindProxy(http.MethodGet, "/api/v1/me", "").Header().Get("WWW-Authenticate"); got != "Bearer" {
		t.Errorf("WWW-Authenticate of /api/v1/me = %q, want Bearer", got)
	}

	w := behindProxy(http.MethodGet, "/.well-known/oauth-protected-resource/api/v1/mcp", "")
	var metadata struct {
		Resource             string   `json:"resource"`
		AuthorizationServers []string `json:"authorization_servers"`
		ScopesSupported      []string `json:"scopes_supported"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &metadata); err != nil || w.Code != http.StatusOK {
		t.Fatalf("metadata: status %d, %s", w.Code, w.Body)
	}
	if metadata.Resource != origin+"/api/v1/mcp" || !slices.Equal(metadata.AuthorizationServers, []string{manager.Issuer()}) ||
		!slices.Contains(metadata.ScopesSupported, "offline_access") {
		t.Errorf("metadata = %+v, want the MCP endpoint's URL and the issuer %s", metadata, manager.Issuer())
	}
}
