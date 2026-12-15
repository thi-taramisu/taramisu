package main

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
)

// The account sync runs at start and then every accountSyncInterval. A user or group missing from
// Authentik is deleted at the first run at least accountSyncConfirmAfter after it was first found
// missing, so with hourly runs at the second run
// (docs/internal/architecture/iam/project-roles.md#deleted-accounts).
const (
	accountSyncInterval     = time.Hour
	accountSyncRetry        = 15 * time.Minute
	accountSyncConfirmAfter = 30 * time.Minute
)

type accountDirectory interface {
	ListUserSubjects(context.Context) ([]string, error)
	ListGroupIDs(context.Context) ([]string, error)
}

type accountSyncer interface {
	SyncAccounts(ctx context.Context, users, groups []string, cutoff pgtype.Timestamptz) (db.AccountSync, error)
}

// syncAccounts returns the cleanup that deletes the users and groups that were deleted in Authentik.
// It logs their internal IDs, and warns about projects that have no user Owner left, which an operator
// can give a new Owner (deploy/README.md#giving-a-project-a-new-owner).
func syncAccounts(directory accountDirectory, store accountSyncer, confirmAfter time.Duration) func(context.Context) error {
	return func(ctx context.Context) error {
		subjects, err := directory.ListUserSubjects(ctx)
		if err != nil {
			return err
		}
		if len(subjects) == 0 {
			return errors.New("authentik lists no users; nothing was changed")
		}
		// Without a group list the users are still synced; deleted accounts matter more than stale
		// group assignments.
		groups, groupsErr := directory.ListGroupIDs(ctx)
		if groupsErr != nil {
			groups = nil
		}
		result, err := store.SyncAccounts(ctx, subjects, groups, cutoff(confirmAfter))
		if err != nil {
			return err
		}
		if len(result.Deleted) > 0 {
			slog.InfoContext(ctx, "deleted accounts removed", "count", len(result.Deleted), "users", ids(result.Deleted))
		}
		if len(result.Ownerless) > 0 {
			slog.WarnContext(ctx, "projects without an Owner after removing deleted accounts", "projects", ids(result.Ownerless))
		}
		if result.Marked > 0 {
			slog.InfoContext(ctx, "accounts missing in Authentik, removed at a later run if still missing", "count", result.Marked)
		}
		if len(result.DeletedGroups) > 0 {
			slog.InfoContext(ctx, "deleted groups removed", "count", len(result.DeletedGroups), "groups", ids(result.DeletedGroups))
		}
		if result.MarkedGroups > 0 {
			slog.InfoContext(ctx, "groups missing in Authentik, removed at a later run if still missing", "count", result.MarkedGroups)
		}
		if groupsErr != nil {
			slog.WarnContext(ctx, "authentik groups could not be read; groups were left unchanged", "error", groupsErr)
		} else if result.GroupsSkipped {
			slog.WarnContext(ctx, "authentik lists no groups; groups were left unchanged")
		}
		return nil
	}
}

func ids(values []pgtype.UUID) []string {
	out := make([]string, len(values))
	for i, v := range values {
		out[i] = v.String()
	}
	return out
}
