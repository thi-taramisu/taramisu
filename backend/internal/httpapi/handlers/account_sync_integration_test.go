package handlers_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi"
)

// TestAccountSyncPostgres follows an account that an administrator deletes in Authentik: the sync
// first only notes that it is missing, deletes it at a later run together with its roles and
// favourites, keeps its files in the project, and reports a project left without an Owner. Accounts
// that Authentik still lists, deactivated or not, are kept, also after a gap in a single list.
func TestAccountSyncPostgres(t *testing.T) {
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
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	// Tests of other packages create users and groups at the same time. Hold them off until this
	// test rolls back, so that the lists below contain everything the sync sees.
	exec(`LOCK TABLE iam_user, iam_group IN SHARE MODE`)
	user := func(subject string) pgtype.UUID {
		t.Helper()
		id, err := store.UpsertIAMUser(ctx, subject)
		if err != nil {
			t.Fatal(err)
		}
		return mustUUID(id)
	}
	alice, bob, carol := user("sync-alice"), user("sync-bob"), user("sync-carol")
	project := func(name string, owner pgtype.UUID) pgtype.UUID {
		t.Helper()
		p, err := store.CreateTaraProject(ctx, db.CreateTaraProjectParams{Name: name, OwnerID: owner})
		if err != nil {
			t.Fatal(err)
		}
		return p.ID
	}
	// alice owns the shared project, where bob is an Editor; bob alone owns his own project.
	shared, bobs := project("Shared", alice), project("Bob's", bob)
	exec(`INSERT INTO project_role_assignment (tara_project_id, user_id, project_role) VALUES ($1, $2, 'EDITOR'), ($1, $3, 'VIEWER')`, shared, bob, carol)
	exec(`INSERT INTO project_favorite (user_id, tara_project_id) VALUES ($1, $2)`, bob, shared)
	exec(`INSERT INTO attachment (project_id, file_name, content_type, size_bytes, sha256, s3_object_key, uploaded_by)
		VALUES ($1, 'bob.txt', 'text/plain', 3, repeat('a', 64), gen_random_uuid(), $2)`, shared, bob)

	// Every other user in the database stays listed, so that only these three take part.
	rows, err := tx.Query(ctx, `SELECT external_iam_sub FROM iam_user WHERE external_iam_sub NOT LIKE 'sync-%'`)
	if err != nil {
		t.Fatal(err)
	}
	others, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	listed := func(subjects ...string) []string { return append(subjects, others...) }
	groups := allGroups(ctx, t, tx)
	// now() is the start of the test transaction, so a cutoff before it confirms nothing and a cutoff
	// after it confirms every mark.
	early := pgtype.Timestamptz{Time: time.Now().Add(-time.Hour), Valid: true}
	later := pgtype.Timestamptz{Time: time.Now().Add(time.Hour), Valid: true}
	sync := func(present []string, cutoff pgtype.Timestamptz) db.AccountSync {
		t.Helper()
		result, err := store.SyncAccounts(ctx, present, groups, cutoff)
		if err != nil || !result.Locked {
			t.Fatalf("sync = %+v, %v", result, err)
		}
		return result
	}
	exists := func(id pgtype.UUID) bool {
		t.Helper()
		var found bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM iam_user WHERE id = $1)`, id).Scan(&found); err != nil {
			t.Fatal(err)
		}
		return found
	}
	count := func(sql string, args ...any) int {
		t.Helper()
		var n int
		if err := tx.QueryRow(ctx, sql, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	// A list that shares no user with the database is refused and changes nothing.
	if _, err := store.SyncAccounts(ctx, []string{"someone-else"}, groups, later); !errors.Is(err, db.ErrNoKnownAccounts) {
		t.Fatalf("sync with a foreign list: %v, want ErrNoKnownAccounts", err)
	}

	call := func(subject, method, path, body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+fixture.Token(t, map[string]any{"sub": subject}))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		return rr
	}
	// bob uses Taramisu before his account is deleted.
	if rr := call("sync-bob", http.MethodGet, "/api/v1/projects", ""); rr.Code != http.StatusOK {
		t.Fatalf("bob lists projects = %d %s", rr.Code, rr.Body.String())
	}

	// bob is deleted in Authentik; carol is only deactivated, so Authentik still lists her. The first
	// run only notes bob as missing.
	if got := sync(listed("sync-alice", "sync-carol"), early); len(got.Deleted) != 0 || got.Marked != 1 {
		t.Fatalf("first run = %+v, want bob marked and nobody deleted", got)
	}
	if !exists(bob) || count(`SELECT count(*) FROM project_role_assignment WHERE user_id = $1`, bob) != 2 {
		t.Fatal("the first run removed bob")
	}

	// A later run still misses bob and deletes him with his roles and favourite; his file stays in
	// the project without an uploader, and his own project has no Owner left.
	got := sync(listed("sync-alice", "sync-carol"), later)
	if !reflect.DeepEqual(got.Deleted, []pgtype.UUID{bob}) || !reflect.DeepEqual(got.Ownerless, []pgtype.UUID{bobs}) {
		t.Fatalf("second run = %+v, want bob deleted and his project %s without Owner", got, bobs)
	}
	if exists(bob) || count(`SELECT count(*) FROM project_role_assignment WHERE user_id = $1`, bob) != 0 ||
		count(`SELECT count(*) FROM project_favorite WHERE user_id = $1`, bob) != 0 {
		t.Fatal("bob, his roles, or his favourite remain")
	}
	if n := count(`SELECT count(*) FROM attachment WHERE project_id = $1 AND file_name = 'bob.txt' AND uploaded_by IS NULL`, shared); n != 1 {
		t.Fatalf("bob's file without uploader: %d rows, want 1", n)
	}
	if !exists(alice) || !exists(carol) {
		t.Fatal("a listed account was deleted")
	}

	// The shared project's members no longer include bob, and its Owner can still manage it.
	owner := "Bearer " + fixture.Token(t, map[string]any{"sub": "sync-alice"})
	req := httptest.NewRequest(http.MethodGet, "/api/v1/projects/"+shared.String()+"/members", http.NoBody)
	req.Header.Set("Authorization", owner)
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK || strings.Contains(rr.Body.String(), bob.String()) || !strings.Contains(rr.Body.String(), carol.String()) {
		t.Fatalf("members = %d %s, want carol and not bob", rr.Code, rr.Body.String())
	}

	// If bob's account still existed after all, for example after a gap in two lists, he can sign in
	// again and write as a new user, also right after his old user was deleted.
	if rr := call("sync-bob", http.MethodPost, "/api/v1/projects", `{"name":"Bob again"}`); rr.Code != http.StatusCreated {
		t.Fatalf("bob creates a project after his user was deleted = %d %s", rr.Code, rr.Body.String())
	}
	if n := count(`SELECT count(*) FROM iam_user WHERE external_iam_sub = 'sync-bob' AND id <> $1`, bob); n != 1 {
		t.Fatalf("bob's new users: %d, want 1", n)
	}

	// A gap in one list only marks carol; she is listed again before the next run and stays.
	sync(listed("sync-alice", "sync-bob"), early)
	if got := sync(listed("sync-alice", "sync-bob", "sync-carol"), later); len(got.Deleted) != 0 || got.Cleared != 1 {
		t.Fatalf("run after the gap = %+v, want carol's mark cleared and nobody deleted", got)
	}
	sync(listed("sync-alice", "sync-bob", "sync-carol"), later)
	if !exists(carol) {
		t.Fatal("carol was deleted after a gap in a single list")
	}
}

// TestGroupSyncPostgres follows a group that an administrator deletes in Authentik: the sync first
// only notes that it is missing, then deletes it with its role assignments. Groups that Authentik
// still lists are kept, also after a gap in a single list. Without a group list, groups are left
// unchanged while deleted accounts are still removed, and a list without any of the known groups
// is accepted.
func TestGroupSyncPostgres(t *testing.T) {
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
	// As in TestAccountSyncPostgres, hold off users and groups that other tests create meanwhile.
	if _, err := tx.Exec(ctx, `LOCK TABLE iam_user, iam_group IN SHARE MODE`); err != nil {
		t.Fatal(err)
	}
	owner, err := store.UpsertIAMUser(ctx, "group-sync-owner")
	if err != nil {
		t.Fatal(err)
	}
	project, err := store.CreateTaraProject(ctx, db.CreateTaraProjectParams{Name: "Groups", OwnerID: mustUUID(owner)})
	if err != nil {
		t.Fatal(err)
	}
	group := func(external string, role string) pgtype.UUID {
		t.Helper()
		id, err := store.UpsertIAMGroup(ctx, external)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO project_role_assignment (tara_project_id, group_id, project_role) VALUES ($1, $2, $3)`,
			project.ID, id, role); err != nil {
			t.Fatal(err)
		}
		return id
	}
	// The team is deleted in Authentik; the reviewers miss from one list only, and the designers are
	// always listed. All have a role in the project, the team even as Owner, which does not count for
	// the project's Owner.
	team, reviewers := group("group-sync-team", "OWNER"), group("group-sync-reviewers", "VIEWER")
	designers := group("group-sync-designers", "EDITOR")
	leaver, err := store.UpsertIAMUser(ctx, "group-sync-leaver")
	if err != nil {
		t.Fatal(err)
	}

	// Every other user and group in the database stays listed, so that only these take part.
	rows, err := tx.Query(ctx, `SELECT external_iam_sub FROM iam_user`)
	if err != nil {
		t.Fatal(err)
	}
	everyone, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	// The leaver's account was deleted in Authentik; every other user stays listed.
	var users []string
	for _, u := range everyone {
		if u != "group-sync-leaver" {
			users = append(users, u)
		}
	}
	others := allGroups(ctx, t, tx)
	var listed []string
	for _, g := range others {
		if !strings.HasPrefix(g, "group-sync-") {
			listed = append(listed, g)
		}
	}
	withGroups := func(groups ...string) []string { return append(append(groups, "group-sync-designers"), listed...) }
	early := pgtype.Timestamptz{Time: time.Now().Add(-time.Hour), Valid: true}
	later := pgtype.Timestamptz{Time: time.Now().Add(time.Hour), Valid: true}
	sync := func(groups []string, cutoff pgtype.Timestamptz) db.AccountSync {
		t.Helper()
		result, err := store.SyncAccounts(ctx, users, groups, cutoff)
		if err != nil || !result.Locked {
			t.Fatalf("sync = %+v, %v", result, err)
		}
		return result
	}
	assignments := func(id pgtype.UUID) int {
		t.Helper()
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_role_assignment WHERE group_id = $1`, id).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	// Without a group list groups are left unchanged, but the leaver, missing since an earlier run, is
	// still deleted.
	if got := sync(withGroups("group-sync-team", "group-sync-reviewers"), early); got.Marked != 1 || got.MarkedGroups != 0 {
		t.Fatalf("run before = %+v, want only the leaver marked", got)
	}
	if got := sync(nil, later); !got.GroupsSkipped || got.MarkedGroups != 0 || len(got.DeletedGroups) != 0 || len(got.Deleted) != 1 {
		t.Fatalf("sync without a group list = %+v, want groups skipped and the leaver deleted", got)
	}
	if found := countRows(ctx, t, tx, `SELECT count(*) FROM iam_user WHERE id = $1`, mustUUID(leaver)); found != 0 {
		t.Fatal("the leaver was not deleted without a group list")
	}
	// An empty group list, as Authentik would return it, is no list either.
	if got := sync([]string{}, later); !got.GroupsSkipped || got.MarkedGroups != 0 {
		t.Fatalf("sync with an empty group list = %+v, want groups skipped", got)
	}

	// The first run only notes the team as missing.
	if got := sync(withGroups("group-sync-reviewers"), early); len(got.DeletedGroups) != 0 || got.MarkedGroups != 1 {
		t.Fatalf("first run = %+v, want the team marked and nothing deleted", got)
	}
	if assignments(team) != 1 {
		t.Fatal("the first run removed the team's role")
	}

	// A later run still misses the team and deletes it with its role; the project keeps its Owner.
	got := sync(withGroups("group-sync-reviewers"), later)
	if !reflect.DeepEqual(got.DeletedGroups, []pgtype.UUID{team}) || len(got.Ownerless) != 0 {
		t.Fatalf("second run = %+v, want the team deleted and no project without Owner", got)
	}
	if assignments(team) != 0 || assignments(reviewers) != 1 {
		t.Fatal("the team's role remains, or the reviewers lost theirs")
	}

	// A gap in one list only marks the reviewers; they are listed again before the next run and stay.
	sync(withGroups(), early)
	if got := sync(withGroups("group-sync-reviewers"), later); len(got.DeletedGroups) != 0 || got.ClearedGroups != 1 {
		t.Fatalf("run after the gap = %+v, want the reviewers' mark cleared and nothing deleted", got)
	}
	if assignments(reviewers) != 1 {
		t.Fatal("the reviewers were removed after a gap in a single list")
	}

	// A list with none of the known groups is accepted: all assigned groups may have been deleted.
	if got := sync([]string{"authentik-admins"}, early); got.GroupsSkipped || got.MarkedGroups < 2 {
		t.Fatalf("sync with only unknown groups = %+v, want the known groups marked", got)
	}
	if got := sync([]string{"authentik-admins"}, later); !slices.Contains(got.DeletedGroups, reviewers) || !slices.Contains(got.DeletedGroups, designers) {
		t.Fatalf("next run = %+v, want the reviewers and designers deleted", got)
	}
}

func countRows(ctx context.Context, t *testing.T, tx pgx.Tx, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := tx.QueryRow(ctx, sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// allGroups returns the Authentik IDs of every group in the database.
func allGroups(ctx context.Context, t *testing.T, tx pgx.Tx) []string {
	t.Helper()
	rows, err := tx.Query(ctx, `SELECT external_iam_group_id FROM iam_group`)
	if err != nil {
		t.Fatal(err)
	}
	groups, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return groups
}
