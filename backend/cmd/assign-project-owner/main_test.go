package main

import (
	"context"
	"errors"
	"flag"
	"io"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/auth"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

const (
	projectID = "11111111-1111-4111-8111-111111111111"
	email     = "new.owner@example.com"
	subject   = "hashed-subject-of-the-new-owner"
	operator  = "jane.doe"
)

func TestRunRejectsBadInputBeforeConnecting(t *testing.T) {
	valid := []string{"-project", projectID, "-email", email, "-operator", operator}
	full := environment{databaseURL: "postgres://x", authentikURL: "http://authentik", authentikToken: "token"}
	for _, tc := range []struct {
		name    string
		args    []string
		env     environment
		wantErr error  // nil: any other error, whose text must contain want
		want    string // in the error text, or on stderr for wrong arguments
	}{
		{"no project", []string{"-email", email, "-operator", operator}, full, errUsage, "-project must be"},
		{"bad project", []string{"-project", "nope", "-email", email, "-operator", operator}, full, errUsage, "-project must be"},
		{"no email", []string{"-project", projectID, "-operator", operator}, full, errUsage, "-email must be"},
		{"bad email", []string{"-project", projectID, "-email", "new.owner", "-operator", operator}, full, errUsage, "-email must be"},
		{"email with name", []string{"-project", projectID, "-email", "New Owner <" + email + ">", "-operator", operator}, full, errUsage, "-email must be"},
		{"no operator", []string{"-project", projectID, "-email", email}, full, errUsage, "-operator must be"},
		{"bad operator", []string{"-project", projectID, "-email", email, "-operator", "jane doe"}, full, errUsage, "-operator must be"},
		{"extra argument", append(valid, "now"), full, errUsage, "unexpected argument"},
		{"unknown flag", []string{"-force"}, full, errUsage, "not defined"},
		{"help", []string{"-h"}, full, flag.ErrHelp, "Usage of assign-project-owner"},
		{"no database", valid, environment{authentikURL: full.authentikURL, authentikToken: full.authentikToken}, nil, "DATABASE_URL is required"},
		{"no Authentik URL", valid, environment{databaseURL: full.databaseURL, authentikToken: full.authentikToken}, nil, "AUTHENTIK_API_URL"},
		{"no Authentik token", valid, environment{databaseURL: full.databaseURL, authentikURL: full.authentikURL}, nil, "AUTHENTIK_API_TOKEN is required"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var stderr strings.Builder
			err := run(t.Context(), tc.args, tc.env, io.Discard, &stderr)
			said := stderr.String()
			if tc.wantErr == nil && err != nil {
				said = err.Error()
			}
			if err == nil || (tc.wantErr != nil && !errors.Is(err, tc.wantErr)) || !strings.Contains(said, tc.want) {
				t.Fatalf("error = %v, stderr = %q; want error %v and the text %q", err, stderr.String(), tc.wantErr, tc.want)
			}
		})
	}
}

type fakeDirectory struct {
	asked string
	err   error
}

func (f *fakeDirectory) FindActiveUserByEmail(_ context.Context, email string) (auth.UserMetadata, error) {
	f.asked = email
	if f.err != nil {
		return auth.UserMetadata{}, f.err
	}
	return auth.UserMetadata{Subject: subject, Email: email}, nil
}

type fakeStore struct {
	called   bool
	project  pgtype.UUID
	subject  string
	operator string
	changed  bool
	err      error
}

func (f *fakeStore) AssignProjectOwner(_ context.Context, projectID pgtype.UUID, userSubject, operator string) (bool, error) {
	f.called, f.project, f.subject, f.operator = true, projectID, userSubject, operator
	return f.changed, f.err
}

func TestAssignReportsTheOutcome(t *testing.T) {
	args, err := parseArgs([]string{"-project", projectID, "-email", email, "-operator", operator}, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name         string
		directoryErr error
		changed      bool
		storeErr     error
		wantErr      string
		wantOut      string
	}{
		{"made Owner", nil, true, nil, "", email + " is now an Owner of project " + projectID + "\n"},
		{"already Owner", nil, false, nil, "", email + " already is an Owner of project " + projectID + "\n"},
		{"no active account", auth.ErrPrincipalNotFound, false, nil, "no active Authentik account with the email address " + email, ""},
		{"shared email", auth.ErrAmbiguousEmail, false, nil, "several active Authentik accounts share", ""},
		{"Authentik down", errors.New("connection refused"), false, nil, "find the Authentik account: connection refused", ""},
		{"deleted project", nil, false, db.ErrProjectNotFound, "does not exist or is marked as deleted", ""},
		{"database error", nil, false, errors.New("database down"), "database down", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			directory := &fakeDirectory{err: tc.directoryErr}
			store := &fakeStore{changed: tc.changed, err: tc.storeErr}
			var out strings.Builder
			err := assign(t.Context(), directory, store, args, &out)
			if (err == nil) != (tc.wantErr == "") || (err != nil && !strings.Contains(err.Error(), tc.wantErr)) {
				t.Fatalf("error = %v, want %q", err, tc.wantErr)
			}
			if out.String() != tc.wantOut {
				t.Errorf("output = %q, want %q", out.String(), tc.wantOut)
			}
			if directory.asked != email {
				t.Errorf("looked up %q, want %q", directory.asked, email)
			}
			// Without an active account, the project is left alone.
			if store.called != (tc.directoryErr == nil) {
				t.Fatalf("store called = %v with directory error %v", store.called, tc.directoryErr)
			}
			if store.called && (store.project.String() != projectID || store.subject != subject || store.operator != operator) {
				t.Errorf("assigned project %s to %q by %q, want %s to %q by %q", store.project, store.subject, store.operator, projectID, subject, operator)
			}
		})
	}
}
