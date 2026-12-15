package main

import (
	"context"
	"errors"
	"log/slog"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

type fakeAccountDirectory struct {
	subjects  []string
	groups    []string
	err       error
	groupsErr error
}

func (f *fakeAccountDirectory) ListUserSubjects(context.Context) ([]string, error) {
	return f.subjects, f.err
}

func (f *fakeAccountDirectory) ListGroupIDs(context.Context) ([]string, error) {
	return f.groups, f.groupsErr
}

type fakeAccountSyncer struct {
	called  bool
	present []string
	groups  []string
	cutoff  time.Time
	result  db.AccountSync
	err     error
}

func (f *fakeAccountSyncer) SyncAccounts(_ context.Context, present, groups []string, cutoff pgtype.Timestamptz) (db.AccountSync, error) {
	f.called, f.present, f.groups, f.cutoff = true, present, groups, cutoff.Time
	return f.result, f.err
}

func TestSyncAccountsPassesTheListAndConfirmationDelay(t *testing.T) {
	directory := &fakeAccountDirectory{subjects: []string{"alice", "bob"}, groups: []string{"team"}}
	ownerless := pgtype.UUID{Bytes: [16]byte{0x47, 0x50}, Valid: true}
	group := pgtype.UUID{Bytes: [16]byte{0x55, 0x10}, Valid: true}
	store := &fakeAccountSyncer{result: db.AccountSync{Locked: true, Deleted: []pgtype.UUID{{Bytes: [16]byte{0x47, 0x51}, Valid: true}},
		Ownerless: []pgtype.UUID{ownerless}, DeletedGroups: []pgtype.UUID{group}}}
	start := time.Now()
	logLines := captureLogLines(t, func() {
		if err := syncAccounts(directory, store, 30*time.Minute)(t.Context()); err != nil {
			t.Fatal(err)
		}
	})
	if !reflect.DeepEqual(store.present, directory.subjects) || !reflect.DeepEqual(store.groups, directory.groups) {
		t.Errorf("present = %v and %v, want %v and %v", store.present, store.groups, directory.subjects, directory.groups)
	}
	if want := start.Add(-30 * time.Minute); store.cutoff.Before(want.Add(-time.Second)) || store.cutoff.After(want.Add(time.Second)) {
		t.Errorf("cutoff = %v, want about %v", store.cutoff, want)
	}
	if !strings.Contains(logLines, "deleted accounts removed") || !strings.Contains(logLines, ownerless.String()) ||
		!strings.Contains(logLines, "deleted groups removed") || !strings.Contains(logLines, group.String()) {
		t.Errorf("log = %s, want the removed accounts and groups and the project without Owner", logLines)
	}
}

func TestSyncAccountsChangesNothingWithoutAList(t *testing.T) {
	for _, tc := range []struct {
		name      string
		directory *fakeAccountDirectory
	}{
		{"Authentik unavailable", &fakeAccountDirectory{err: errors.New("connection refused")}},
		{"empty list", &fakeAccountDirectory{subjects: []string{}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &fakeAccountSyncer{}
			if err := syncAccounts(tc.directory, store, time.Minute)(t.Context()); err == nil {
				t.Fatal("error = nil, want one, so the loop retries")
			}
			if store.called {
				t.Fatal("the store was called without a complete list")
			}
		})
	}
	store := &fakeAccountSyncer{err: db.ErrNoKnownAccounts}
	if err := syncAccounts(&fakeAccountDirectory{subjects: []string{"stranger"}}, store, time.Minute)(t.Context()); !errors.Is(err, db.ErrNoKnownAccounts) {
		t.Fatalf("error = %v, want the store's error", err)
	}
}

// Without a group list the deleted accounts are still removed; groups are left alone, and the
// operator is warned.
func TestSyncAccountsWithoutGroupList(t *testing.T) {
	for _, tc := range []struct {
		name      string
		directory *fakeAccountDirectory
		warning   string
	}{
		{"groups unreadable", &fakeAccountDirectory{subjects: []string{"alice"}, groups: []string{"stale"}, groupsErr: errors.New("unexpected Authentik status 403")},
			"authentik groups could not be read"},
		{"no groups", &fakeAccountDirectory{subjects: []string{"alice"}, groups: []string{}}, "authentik lists no groups"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &fakeAccountSyncer{result: db.AccountSync{Locked: true, GroupsSkipped: true}}
			logLines := captureLogLines(t, func() {
				if err := syncAccounts(tc.directory, store, time.Minute)(t.Context()); err != nil {
					t.Fatal(err)
				}
			})
			if !store.called || !reflect.DeepEqual(store.present, tc.directory.subjects) || len(store.groups) != 0 {
				t.Fatalf("store called = %v with users %v and groups %v, want the users and no groups", store.called, store.present, store.groups)
			}
			if !strings.Contains(logLines, tc.warning) || !strings.Contains(logLines, "groups were left unchanged") {
				t.Errorf("log = %s, want %q", logLines, tc.warning)
			}
		})
	}
}

// captureLogLines returns what fn logs through the default logger.
func captureLogLines(t *testing.T, fn func()) string {
	t.Helper()
	var buf strings.Builder
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&buf, nil)))
	defer slog.SetDefault(previous)
	fn()
	return buf.String()
}
