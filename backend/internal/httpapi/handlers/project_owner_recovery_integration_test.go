package handlers_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

// TestAssignProjectOwnerPostgres follows a project whose only Owner can no longer act, for example
// because their account was deleted in Authentik: an operator makes a member Owner, who can then
// manage the project again, or makes someone Owner who has not used Taramisu yet.
func TestAssignProjectOwnerPostgres(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run against a migrated PostgreSQL database")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := tx.Rollback(ctx); err != nil && !errors.Is(err, pgx.ErrTxClosed) {
			t.Error(err)
		}
	}()
	store := db.NewStore(tx)
	fixture := authtest.NewFixture(t, store)
	handler := httpapi.New(store, fixture.Manager)
	call := func(token, method, path, body string, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		if rr.Code != want {
			t.Fatalf("%s %s: status = %d, want %d: %s", method, path, rr.Code, want, rr.Body.String())
		}
		return rr.Body.Bytes()
	}

	// The Owner creates the project and adds an Editor. Then the Owner's account is deleted: the
	// Owner never signs in again, and the Editor cannot manage the project.
	owner := "Bearer " + fixture.Token(t, nil)
	editor := "Bearer " + fixture.Token(t, map[string]any{"sub": "recovery-editor"})
	var project handlers.TaraProjectBody
	if err := json.Unmarshal(call(owner, http.MethodPost, "/api/v1/projects", `{"name":"Orphaned"}`, http.StatusCreated), &project); err != nil {
		t.Fatal(err)
	}
	projectID := mustUUID(project.ID)
	path := "/api/v1/projects/" + project.ID
	ownerID, err := store.UpsertIAMUser(ctx, authtest.Subject)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.AddProjectMember(ctx, db.Actor{UserID: mustUUID(ownerID)}, db.AddProjectMemberParams{ProjectID: projectID, UserSubject: "recovery-editor", Role: db.ProjectRoleEDITOR}); err != nil {
		t.Fatal(err)
	}
	var members []handlers.ProjectMember
	if err := json.Unmarshal(call(editor, http.MethodGet, path+"/members", "", http.StatusOK), &members); err != nil {
		t.Fatal(err)
	}
	var ownerMember, editorMember handlers.ProjectMember
	for _, m := range members {
		if m.Role == db.ProjectRoleOWNER {
			ownerMember = m
		} else {
			editorMember = m
		}
	}
	editorID := *editorMember.UserID
	call(editor, http.MethodDelete, path+"/members/"+ownerMember.ID, "", http.StatusForbidden)
	before := len(auditEvents(t, ctx, tx, project.ID))

	// The operator makes the Editor Owner. The Editor is the actor; the event names the operator, and
	// its log line keeps to IDs and roles.
	var changed bool
	logLines := captureLog(t, "audit", func() {
		changed, err = store.AssignProjectOwner(ctx, projectID, "recovery-editor", "jane.doe")
	})
	if err != nil || !changed {
		t.Fatalf("assign Owner to the Editor: changed = %v, %v", changed, err)
	}
	if len(logLines) != 1 || logLines[0]["actor"] != editorID || logLines[0]["before_role"] != "EDITOR" ||
		logLines[0]["after_role"] != "OWNER" || logLines[0]["operator"] != nil {
		t.Fatalf("audit log lines = %v, want one role change from EDITOR to OWNER by the Editor, without the operator", logLines)
	}
	events := auditEvents(t, ctx, tx, project.ID)
	want := storedEvent{editorID, db.EventMemberRoleChanged, db.TargetProjectMember, editorMember.ID,
		map[string]any{"role": "EDITOR", "user_id": editorID},
		map[string]any{"role": "OWNER", "user_id": editorID, "operator": "jane.doe"}, "<NULL>"}
	if len(events) != before+1 || !reflect.DeepEqual(events[before], want) {
		t.Fatalf("audit history after the assignment = %+v, want one more event %+v", events[before:], want)
	}

	// The new Owner manages the project again and removes the deleted account's assignment.
	call(editor, http.MethodDelete, path+"/members/"+ownerMember.ID, "", http.StatusNoContent)
	call(editor, http.MethodPatch, path, `{"name":"Recovered"}`, http.StatusOK)

	// Assigning the same Owner again changes nothing and records nothing.
	before = len(auditEvents(t, ctx, tx, project.ID))
	if changed, err := store.AssignProjectOwner(ctx, projectID, "recovery-editor", "jane.doe"); err != nil || changed {
		t.Fatalf("assign Owner again: changed = %v, %v; want no change", changed, err)
	}
	if got := len(auditEvents(t, ctx, tx, project.ID)); got != before {
		t.Fatalf("assigning an Owner again recorded %d events", got-before)
	}

	// Someone who has not used Taramisu yet becomes Owner and sees the project on first sign-in.
	if changed, err := store.AssignProjectOwner(ctx, projectID, "recovery-newcomer", "jane.doe"); err != nil || !changed {
		t.Fatalf("assign Owner to a new user: changed = %v, %v", changed, err)
	}
	newcomer := "Bearer " + fixture.Token(t, map[string]any{"sub": "recovery-newcomer"})
	var seen handlers.TaraProjectBody
	if err := json.Unmarshal(call(newcomer, http.MethodGet, path, "", http.StatusOK), &seen); err != nil {
		t.Fatal(err)
	}
	if seen.Role != db.ProjectRoleOWNER {
		t.Fatalf("new user's role = %q, want OWNER", seen.Role)
	}
	events = auditEvents(t, ctx, tx, project.ID)
	added := events[len(events)-1]
	newcomerID, err := store.UpsertIAMUser(ctx, "recovery-newcomer")
	if err != nil {
		t.Fatal(err)
	}
	wantAdded := map[string]any{"role": "OWNER", "user_id": newcomerID, "operator": "jane.doe"}
	if added.Event != db.EventMemberAdded || added.Actor != newcomerID || added.Before != nil || !reflect.DeepEqual(added.After, wantAdded) {
		t.Fatalf("event for the new user = %+v, want %s by %s with %v", added, db.EventMemberAdded, newcomerID, wantAdded)
	}

	// Someone with access only through a group gets an Owner role of their own, since group Owners
	// do not count; this also works in an archived project, where Owners still manage members.
	call(editor, http.MethodPost, path+"/archive", "", http.StatusOK)
	if _, err := store.AddProjectMember(ctx, db.Actor{UserID: mustUUID(editorID)}, db.AddProjectMemberParams{ProjectID: projectID, GroupExternalID: teamGroupID, Role: db.ProjectRoleEDITOR}); err != nil {
		t.Fatal(err)
	}
	inTeam := "Bearer " + fixture.Token(t, map[string]any{"sub": "recovery-team-member", "taramisu_groups": []string{teamGroupID}})
	call(inTeam, http.MethodGet, path, "", http.StatusOK)
	if changed, err := store.AssignProjectOwner(ctx, projectID, "recovery-team-member", "jane.doe"); err != nil || !changed {
		t.Fatalf("assign Owner to a group member in an archived project: changed = %v, %v", changed, err)
	}
	teamMemberID, err := store.UpsertIAMUser(ctx, "recovery-team-member")
	if err != nil {
		t.Fatal(err)
	}
	events = auditEvents(t, ctx, tx, project.ID)
	wantTeam := map[string]any{"role": "OWNER", "user_id": teamMemberID, "operator": "jane.doe"}
	if last := events[len(events)-1]; last.Event != db.EventMemberAdded || last.Actor != teamMemberID || !reflect.DeepEqual(last.After, wantTeam) {
		t.Fatalf("event for the group member = %+v, want %s by %s with %v", last, db.EventMemberAdded, teamMemberID, wantTeam)
	}
	var asTeamMember handlers.TaraProjectBody
	if err := json.Unmarshal(call(inTeam, http.MethodGet, path, "", http.StatusOK), &asTeamMember); err != nil {
		t.Fatal(err)
	}
	if asTeamMember.Role != db.ProjectRoleOWNER {
		t.Fatalf("group member's role = %q, want OWNER", asTeamMember.Role)
	}

	// A deleted project must be restored first; an unknown project is not found either. Neither
	// records an event.
	call(editor, http.MethodDelete, path, "", http.StatusNoContent)
	before = len(auditEvents(t, ctx, tx, project.ID))
	if _, err := store.AssignProjectOwner(ctx, projectID, "recovery-newcomer", "jane.doe"); !errors.Is(err, db.ErrProjectNotFound) {
		t.Fatalf("assign Owner in a deleted project: %v, want ErrProjectNotFound", err)
	}
	if _, err := store.AssignProjectOwner(ctx, mustUUID("00000000-0000-4000-8000-000000000473"), "recovery-newcomer", "jane.doe"); !errors.Is(err, db.ErrProjectNotFound) {
		t.Fatalf("assign Owner in an unknown project: %v, want ErrProjectNotFound", err)
	}
	if got := len(auditEvents(t, ctx, tx, project.ID)); got != before {
		t.Fatalf("rejected assignments recorded %d events", got-before)
	}
}
