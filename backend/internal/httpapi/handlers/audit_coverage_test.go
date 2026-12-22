package handlers_test

import (
	"net/http"
	"sort"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
)

// auditedOperations record their changes in the audit history (docs/internal/architecture/audit.md).
var auditedOperations = []string{
	"create-tara-project", "import-tara-project", "replace-tara-project", "update-tara-project", "delete-tara-project",
	"archive-tara-project", "unarchive-tara-project",
	"add-project-member", "update-project-member", "remove-project-member",
	"create-item-definition", "replace-item-definition", "update-item-definition", "delete-item-definition",
	"create-asset", "replace-asset", "update-asset", "delete-asset",
	"create-asset-cybersecurity-property", "replace-asset-cybersecurity-property", "update-asset-cybersecurity-property", "delete-asset-cybersecurity-property",
	"create-damage-scenario-asset-property", "replace-damage-scenario-asset-property", "update-damage-scenario-asset-property", "delete-damage-scenario-asset-property",
	"create-threat-scenario-asset-property", "replace-threat-scenario-asset-property", "update-threat-scenario-asset-property", "delete-threat-scenario-asset-property",
	"create-damage-scenario", "replace-damage-scenario", "update-damage-scenario", "delete-damage-scenario",
	"create-threat-scenario", "replace-threat-scenario", "update-threat-scenario", "delete-threat-scenario",
	"create-impact-rating", "replace-impact-rating", "update-impact-rating", "delete-impact-rating",
	"create-attack-path", "replace-attack-path", "update-attack-path", "delete-attack-path",
	"replace-attack-feasibility-rating", "update-attack-feasibility-rating", "delete-attack-feasibility-rating",
	"create-threat-damage-link", "delete-threat-damage-link",
	"create-threat-attack-path-link", "delete-threat-attack-path-link",
	"create-risk-treatment-decision", "replace-risk-treatment-decision", "update-risk-treatment-decision", "delete-risk-treatment-decision",
}

// notAuditedYet change analysis content without an audit event. Move an operation to
// auditedOperations when its changes are recorded; new operations must go into one of the lists.
var notAuditedYet = []string{
	"upload-attachment", "delete-attachment", "upload-item-attachment", "delete-item-attachment",
	"upload-asset-attachment", "delete-asset-attachment", "upload-damage-scenario-attachment", "delete-damage-scenario-attachment",
	"upload-threat-scenario-attachment", "delete-threat-scenario-attachment", "upload-attack-path-attachment", "delete-attack-path-attachment",
	"replace-project-title-image", "delete-project-title-image",
}

// neverAudited are mutating operations that are intentionally not recorded: personal preferences,
// not project data. Unlike notAuditedYet, they stay here.
var neverAudited = []string{"add-tara-project-favorite", "remove-tara-project-favorite"}

// readOnlyOperations use POST but change nothing, so they have no audit events. The assistant takes the
// conversation in the request body and only reads the caller's projects.
var readOnlyOperations = []string{"ask-assistant"}

// TestEveryChangeIsDeclaredForAudit makes adding a mutating operation a conscious decision about its
// audit events, like the access declaration in handlers.Register.
func TestEveryChangeIsDeclaredForAudit(t *testing.T) {
	declared := map[string]string{}
	for _, list := range []struct {
		name string
		ids  []string
	}{{"auditedOperations", auditedOperations}, {"notAuditedYet", notAuditedYet}, {"neverAudited", neverAudited}, {"readOnlyOperations", readOnlyOperations}} {
		for _, id := range list.ids {
			if other, ok := declared[id]; ok {
				t.Errorf("%s is listed in %s and %s", id, other, list.name)
			}
			declared[id] = list.name
		}
	}
	var undeclared []string
	for path, item := range httpapi.OpenAPI().Paths {
		if !strings.HasPrefix(path, "/api/") {
			continue
		}
		for method, op := range map[string]*huma.Operation{
			http.MethodPost: item.Post, http.MethodPut: item.Put, http.MethodPatch: item.Patch, http.MethodDelete: item.Delete,
		} {
			if op == nil {
				continue
			}
			if _, ok := declared[op.OperationID]; !ok {
				undeclared = append(undeclared, method+" "+path+" ("+op.OperationID+")")
			}
			delete(declared, op.OperationID)
		}
	}
	sort.Strings(undeclared)
	for _, op := range undeclared {
		t.Errorf("%s is in none of auditedOperations, notAuditedYet, neverAudited and readOnlyOperations", op)
	}
	for id := range declared {
		t.Errorf("%s is listed but no such mutating operation exists", id)
	}
}
