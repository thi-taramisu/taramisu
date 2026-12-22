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
	// DeletedGroups are the groups deleted because they were deleted in Authentik.
	DeletedGroups []pgtype.UUID
	// GroupsSkipped is true if there was no group list; groups were left unchanged.
	GroupsSkipped bool
	// MarkedGroups and ClearedGroups count the groups newly found missing, and found again.
	MarkedGroups, ClearedGroups int64
}

// SyncAccounts removes the users and groups that were deleted in Authentik
// (docs/internal/architecture/iam/project-roles.md#deleted-accounts). present holds the token
// subjects of every Authentik account, active or not, and presentGroups the IDs of every Authentik
// group; nil if no group list could be read. A user or group missing from its list is marked first
// and deleted only if it was marked before cutoff and is still missing, so a gap in a single list
// deletes nothing. Deleting a user also deletes their role assignments and favourites; their files
// stay with the project. Before deleting users, it locks the projects in which they are Owners, as
// membership changes do, so that a change of another Owner cannot leave such a project without an
// Owner unreported. Deleting a group also deletes its role assignments. This records no audit
// event, like the other changes the system makes on its own. If another replica is syncing, it
// returns without waiting.
func (s *Store) SyncAccounts(ctx context.Context, present, presentGroups []string, cutoff pgtype.Timestamptz) (AccountSync, error) {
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
	if err := syncGroups(ctx, q, presentGroups, cutoff, &result); err != nil {
		return result, err
	}
	return result, tx.Commit(ctx)
}

// syncGroups does for groups what SyncAccounts does for users. The check of the user list already
// ruled out a wrong Authentik instance. Without a group list (none could be read, or it is empty,
// which a working Authentik never returns, as it always has its own groups) groups are left
// unchanged; the users are synced anyway. A list that holds none of the groups Taramisu knows is
// accepted: all groups ever assigned may have been deleted.
func syncGroups(ctx context.Context, q *Queries, present []string, cutoff pgtype.Timestamptz, result *AccountSync) error {
	if len(present) == 0 {
		result.GroupsSkipped = true
		return nil
	}
	var err error
	if result.DeletedGroups, err = q.ListDeletedIAMGroups(ctx, ListDeletedIAMGroupsParams{Cutoff: cutoff, Present: present}); err != nil {
		return err
	}
	if len(result.DeletedGroups) > 0 {
		if _, err := q.DeleteIAMGroups(ctx, result.DeletedGroups); err != nil {
			return err
		}
	}
	if result.MarkedGroups, err = q.MarkMissingIAMGroups(ctx, present); err != nil {
		return err
	}
	result.ClearedGroups, err = q.ClearPresentIAMGroups(ctx, present)
	return err
}
