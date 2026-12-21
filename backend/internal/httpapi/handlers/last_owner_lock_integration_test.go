package handlers_test

import (
	"context"
	"crypto/rand"
	"errors"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

// TestLastOwnerLockPostgres checks that two Owners cannot downgrade each other at the same time.
// It needs committed rows, because the two changes run on separate connections.
func TestLastOwnerLockPostgres(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run against a migrated PostgreSQL database")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close) // registered first, so it runs after the cleanups below that use the pool
	store := db.NewStore(pool)

	userID := func() pgtype.UUID {
		t.Helper()
		subject := "lock-test-" + rand.Text()
		raw, err := store.UpsertIAMUser(ctx, subject)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _, _ = pool.Exec(ctx, "DELETE FROM iam_user WHERE external_iam_sub = $1", subject) })
		var id pgtype.UUID
		if err := id.Scan(raw); err != nil {
			t.Fatal(err)
		}
		return id
	}
	alice, bob := userID(), userID()
	project, err := store.CreateTaraProject(ctx, db.CreateTaraProjectParams{Name: "Lock test", OwnerID: alice})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, "DELETE FROM item_definition WHERE tara_project_id = $1", project.ID)
		_, _ = pool.Exec(ctx, "DELETE FROM tara_project WHERE id = $1", project.ID)
		_, _ = pool.Exec(ctx, "DELETE FROM audit_event WHERE tara_project_id = $1", project.ID)
	})
	actor := db.Actor{UserID: alice}
	bobOwner, err := store.CreateUserMember(ctx, db.CreateUserMemberParams{ProjectID: project.ID, UserID: bob, Role: db.ProjectRoleOWNER})
	if err != nil {
		t.Fatal(err)
	}
	members, err := store.ListProjectMembers(ctx, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	var aliceOwner pgtype.UUID
	for _, m := range members {
		if m.UserID == alice {
			aliceOwner = m.ID
		}
	}

	// First change: alice steps down, but her transaction is still open and holds the lock.
	first, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = first.Rollback(ctx) }()
	if _, err := db.NewStore(first).UpdateProjectMemberRole(ctx, actor, db.UpdateProjectMemberRoleParams{
		ProjectID: project.ID, ID: aliceOwner, Role: db.ProjectRoleVIEWER,
	}, nil); err != nil {
		t.Fatalf("first downgrade: %v", err)
	}

	// The lock serializes membership changes only: content of the project can still be written.
	contentCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if _, err := db.New(pool).CreateItemDefinition(contentCtx, db.CreateItemDefinitionParams{ProjectID: project.ID, Name: "Item", ScopeType: db.ScopeTypeITEM}); err != nil {
		t.Fatalf("content write while a membership change holds the lock: %v", err)
	}

	// Second change at the same moment: bob steps down too. It must wait for the first one.
	second := make(chan error, 1)
	go func() {
		_, err := store.UpdateProjectMemberRole(ctx, actor, db.UpdateProjectMemberRoleParams{
			ProjectID: project.ID, ID: bobOwner, Role: db.ProjectRoleVIEWER,
		}, nil)
		second <- err
	}()
	select {
	case err := <-second:
		t.Fatalf("second downgrade did not wait for the first one: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	if err := first.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	// After the first change, bob is the last user Owner, so the guarded update matches no row.
	if err := <-second; !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("second downgrade: %v, want pgx.ErrNoRows (last Owner)", err)
	}
	role, err := store.GetProjectRole(ctx, db.GetProjectRoleParams{ProjectID: project.ID, UserID: bob, GroupIds: []string{}})
	if err != nil || role != db.ProjectRoleOWNER {
		t.Fatalf("bob's role = %q, %v; want OWNER", role, err)
	}

	// The same lock protects removal.
	if _, err := store.DeleteProjectMember(ctx, actor, db.DeleteProjectMemberParams{ProjectID: project.ID, ID: bobOwner}, nil); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("remove last Owner: %v, want pgx.ErrNoRows", err)
	}
}

// TestAccountSyncOwnerLockPostgres checks that removing a deleted account waits for a membership
// change in a project where the account is an Owner. Otherwise the remaining Owner could step down
// at the same moment, each change seeing the other Owner, and the project would end up without an
// Owner and without the warning. It needs committed rows, because the two run on separate connections.
func TestAccountSyncOwnerLockPostgres(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run against a migrated PostgreSQL database")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close) // registered first, so it runs after the cleanups below that use the pool
	store := db.NewStore(pool)
	started := time.Now()
	// The sync below notes every account it does not get as missing, also those of other tests.
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, "UPDATE iam_user SET missing_since = NULL WHERE missing_since >= $1", started)
	})

	user := func() (pgtype.UUID, string) {
		t.Helper()
		subject := "sync-lock-test-" + rand.Text()
		raw, err := store.UpsertIAMUser(ctx, subject)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _, _ = pool.Exec(ctx, "DELETE FROM iam_user WHERE external_iam_sub = $1", subject) })
		return mustUUID(raw), subject
	}
	alice, _ := user()
	bob, bobSubject := user()
	project, err := store.CreateTaraProject(ctx, db.CreateTaraProjectParams{Name: "Sync lock test", OwnerID: alice})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, "DELETE FROM tara_project WHERE id = $1", project.ID)
		_, _ = pool.Exec(ctx, "DELETE FROM audit_event WHERE tara_project_id = $1", project.ID)
	})
	if _, err := store.CreateUserMember(ctx, db.CreateUserMemberParams{ProjectID: project.ID, UserID: bob, Role: db.ProjectRoleOWNER}); err != nil {
		t.Fatal(err)
	}
	members, err := store.ListProjectMembers(ctx, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	var aliceOwner pgtype.UUID
	for _, m := range members {
		if m.UserID == alice {
			aliceOwner = m.ID
		}
	}
	// bob's account was deleted in Authentik and noted as missing long ago; only he is that old.
	if _, err := pool.Exec(ctx, "UPDATE iam_user SET missing_since = '2000-01-01' WHERE id = $1", bob); err != nil {
		t.Fatal(err)
	}
	cutoff := pgtype.Timestamptz{Time: time.Date(2000, 1, 2, 0, 0, 0, 0, time.UTC), Valid: true}
	rows, err := pool.Query(ctx, "SELECT external_iam_sub FROM iam_user WHERE external_iam_sub <> $1", bobSubject)
	if err != nil {
		t.Fatal(err)
	}
	present, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}

	// alice steps down, since bob is still an Owner; her transaction is still open.
	first, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = first.Rollback(ctx) }()
	if _, err := db.NewStore(first).UpdateProjectMemberRole(ctx, db.Actor{UserID: alice}, db.UpdateProjectMemberRoleParams{
		ProjectID: project.ID, ID: aliceOwner, Role: db.ProjectRoleVIEWER,
	}, nil); err != nil {
		t.Fatalf("alice steps down: %v", err)
	}

	// The sync removes bob at the same moment. It must wait for alice's change.
	synced := make(chan db.AccountSync, 1)
	failed := make(chan error, 1)
	go func() {
		result, err := store.SyncAccounts(ctx, present, nil, cutoff) // no group list: groups stay unchanged
		if err != nil {
			failed <- err
			return
		}
		synced <- result
	}()
	select {
	case err := <-failed:
		t.Fatalf("sync: %v", err)
	case <-synced:
		t.Fatal("the sync did not wait for the membership change")
	case <-time.After(300 * time.Millisecond):
	}
	if err := first.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	// After alice's change, bob was the only user Owner, so the sync reports the project.
	select {
	case err := <-failed:
		t.Fatalf("sync: %v", err)
	case result := <-synced:
		if !reflect.DeepEqual(result.Deleted, []pgtype.UUID{bob}) || !reflect.DeepEqual(result.Ownerless, []pgtype.UUID{project.ID}) {
			t.Fatalf("sync = %+v, want bob deleted and the project reported without an Owner", result)
		}
	}
}
