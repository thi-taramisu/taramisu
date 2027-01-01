package db

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgtype"
)

// ErrNoKnownAccounts is returned when Authentik's user list contains none of the users Taramisu
// knows. Such a list more likely comes from a wrong Authentik instance than from deleted accounts,
// so the sync changes nothing.
var ErrNoKnownAccounts = errors.New("authentik lists none of the known users")

// AccountSync is the outcome of one run of SyncAccounts.
type AccountSync struct {
	// Locked is false if another replica was syncing; nothing was changed then.
	Locked bool
	// Deleted are the users deleted because their account was deleted in Authentik.
	Deleted []pgtype.UUID
	// Ownerless are the projects that have no user Owner any more after the deletion.
	Ownerless []pgtype.UUID
	// Marked and Cleared count the users newly found missing, and found again.
	Marked, Cleared int64
}

// SyncAccounts removes the users whose Authentik account was deleted
// (docs/internal/architecture/iam/project-roles.md#deleted-accounts). present holds the token
// subjects of every Authentik account, active or not. A user missing from it is marked first and
// deleted only if it was marked before cutoff and is still missing, so a gap in a single list
// deletes nobody. Deleting a user also deletes their role assignments and favourites; their files
// stay with the project. Before deleting, it locks the projects in which the users are Owners, as
// membership changes do, so that a change of another Owner cannot leave such a project without an
// Owner unreported. This records no audit event, like the other changes the system makes on its
// own. If another replica is syncing, it returns without waiting.
func (s *Store) SyncAccounts(ctx context.Context, present []string, cutoff pgtype.Timestamptz) (AccountSync, error) {
	var result AccountSync
	tx, err := s.conn.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := s.WithTx(tx)
	if result.Locked, err = q.TryAccountSyncLock(ctx); err != nil || !result.Locked {
		return result, err
	}
	count, err := q.CountPresentIAMUsers(ctx, present)
	if err != nil {
		return result, err
	}
	if count.Total > 0 && count.Present == 0 {
		return result, ErrNoKnownAccounts
	}
	if result.Deleted, err = q.ListDeletedIAMUsers(ctx, ListDeletedIAMUsersParams{Cutoff: cutoff, Present: present}); err != nil {
		return result, err
	}
	if len(result.Deleted) > 0 {
		owned, err := q.LockProjectsOwnedByUsers(ctx, result.Deleted)
		if err != nil {
			return result, err
		}
		if _, err := q.DeleteIAMUsers(ctx, result.Deleted); err != nil {
			return result, err
		}
		if result.Ownerless, err = q.ListProjectsWithoutUserOwner(ctx, owned); err != nil {
			return result, err
		}
	}
	if result.Marked, err = q.MarkMissingIAMUsers(ctx, present); err != nil {
		return result, err
	}
	if result.Cleared, err = q.ClearPresentIAMUsers(ctx, present); err != nil {
		return result, err
	}
	return result, tx.Commit(ctx)
}
