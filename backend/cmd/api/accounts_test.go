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
	subjects []string
	err      error
}

func (f *fakeAccountDirectory) ListUserSubjects(context.Context) ([]string, error) {
	return f.subjects, f.err
}

type fakeAccountSyncer struct {
	called  bool
	present []string
	cutoff  time.Time
	result  db.AccountSync
	err     error
}

func (f *fakeAccountSyncer) SyncAccounts(_ context.Context, present []string, cutoff pgtype.Timestamptz) (db.AccountSync, error) {
	f.called, f.present, f.cutoff = true, present, cutoff.Time
	return f.result, f.err
}

func TestSyncAccountsPassesTheListAndConfirmationDelay(t *testing.T) {
	directory := &fakeAccountDirectory{subjects: []string{"alice", "bob"}}
	ownerless := pgtype.UUID{Bytes: [16]byte{0x47, 0x50}, Valid: true}
	store := &fakeAccountSyncer{result: db.AccountSync{Locked: true, Deleted: []pgtype.UUID{{Bytes: [16]byte{0x47, 0x51}, Valid: true}}, Ownerless: []pgtype.UUID{ownerless}}}
	start := time.Now()
	logLines := captureLogLines(t, func() {
		if err := syncAccounts(directory, store, 30*time.Minute)(t.Context()); err != nil {
			t.Fatal(err)
		}
	})
	if !reflect.DeepEqual(store.present, directory.subjects) {
		t.Errorf("present = %v, want %v", store.present, directory.subjects)
	}
	if want := start.Add(-30 * time.Minute); store.cutoff.Before(want.Add(-time.Second)) || store.cutoff.After(want.Add(time.Second)) {
		t.Errorf("cutoff = %v, want about %v", store.cutoff, want)
	}
	if !strings.Contains(logLines, "deleted accounts removed") || !strings.Contains(logLines, ownerless.String()) {
		t.Errorf("log = %s, want the removed accounts and the project without Owner", logLines)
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
