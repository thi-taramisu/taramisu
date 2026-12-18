package db

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"reflect"

	"github.com/jackc/pgx/v5/pgtype"
)

// Audit history events. The catalog, including events still to be added, is in
// docs/internal/architecture/audit.md. Record changes use "<target type>.created", ".updated" and
// ".deleted" (see Created, Updated and Deleted).
const (
	EventMemberAdded       = "member.added"
	EventMemberRoleChanged = "member.role_changed"
	EventMemberRemoved     = "member.removed"
	EventProjectDeleted    = TargetProject + ".deleted"
	EventProjectRestored   = TargetProject + ".restored"
	EventProjectImported   = TargetProject + ".imported"
)

// Target types of audit events.
const (
	TargetProject                     = "project"
	TargetProjectMember               = "project_member"
	TargetItemDefinition              = "item_definition"
	TargetAsset                       = "asset"
	TargetAssetCybersecurityProperty  = "asset_cybersecurity_property"
	TargetDamageScenarioAssetProperty = "damage_scenario_asset_property"
	TargetThreatScenarioAssetProperty = "threat_scenario_asset_property"

	TargetDamageScenario = "damage_scenario"
	TargetThreatScenario = "threat_scenario"
	TargetImpactRating   = "impact_rating"

	TargetAttackPath              = "attack_path"
	TargetAttackFeasibilityRating = "attack_feasibility_rating"
	TargetThreatDamageLink        = "threat_damage_link"
	TargetThreatAttackPathLink    = "threat_attack_path_link"

	TargetRiskValue             = "risk_value" // only in events from before #360: risk values are calculated now
	TargetRiskTreatmentDecision = "risk_treatment_decision"
)

// Actor is who makes a change. Every audit event records it.
type Actor struct {
	UserID    pgtype.UUID // iam_user.id
	RequestID string      // links the event to the request's log lines; may be empty
}

// Change is one event of the audit history, as returned by the function passed to Store.Audit.
// Before and After are stored as JSON; nil stores NULL. A zero Change (no Event) means that the
// change was a no-op and nothing is recorded.
type Change struct {
	Event      string
	ProjectID  pgtype.UUID
	TargetType string
	TargetID   pgtype.UUID
	Before     any
	After      any
	// Also lists the changes of other records that the change caused, such as treatment decisions
	// that lost their risk value in the recalculation after a rating change. Audit records them after
	// the change itself, with the same actor; it records none of them for a zero Change.
	Also []Change
}

// Created describes a new record; after is the record as the API returns it.
func Created(targetType string, projectID, id pgtype.UUID, after any) Change {
	return Change{Event: targetType + ".created", ProjectID: projectID, TargetType: targetType, TargetID: id, After: after}
}

// Updated describes a changed record, or returns a zero Change if before and after are stored as the
// same JSON apart from their version. Audit rolls a zero Change back, so a handler that returns the
// record must then return before, not after: after carries a version that was never committed.
func Updated(targetType string, projectID, id pgtype.UUID, before, after any) Change {
	if sameExceptVersion(before, after) {
		return Change{}
	}
	return Change{Event: targetType + ".updated", ProjectID: projectID, TargetType: targetType, TargetID: id, Before: before, After: after}
}

// sameExceptVersion tells whether two records are equal apart from their record version, the int32
// field named Version. Every update raises it, also one that changes nothing else, and that alone is
// not a change to record. Other fields, even if their JSON name is "version", are compared.
func sameExceptVersion(before, after any) bool {
	b, errBefore := json.Marshal(withoutVersion(before))
	a, errAfter := json.Marshal(withoutVersion(after))
	return errBefore == nil && errAfter == nil && bytes.Equal(b, a)
}

// withoutVersion returns a copy of a struct (or of the struct a pointer points to) with its Version
// field set to zero; other values are returned as they are.
func withoutVersion(record any) any {
	v := reflect.ValueOf(record)
	if v.Kind() == reflect.Pointer && !v.IsNil() {
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return record
	}
	field, ok := v.Type().FieldByName("Version")
	if !ok || field.Type.Kind() != reflect.Int32 || len(field.Index) != 1 {
		return record
	}
	copied := reflect.New(v.Type()).Elem()
	copied.Set(v)
	copied.Field(field.Index[0]).SetInt(0)
	return copied.Interface()
}

// Deleted describes a deleted record; before is the record as the API returned it.
func Deleted(targetType string, projectID, id pgtype.UUID, before any) Change {
	return Change{Event: targetType + ".deleted", ProjectID: projectID, TargetType: targetType, TargetID: id, Before: before}
}

// MemberState is a role assignment as recorded in member events. Exactly one of UserID (iam_user.id)
// and GroupID (iam_group.id) is set.
type MemberState struct {
	Role    ProjectRole `json:"role"`
	UserID  pgtype.UUID `json:"user_id,omitzero"`
	GroupID pgtype.UUID `json:"group_id,omitzero"`
}

// AssignmentState is a role assignment with its ID, as listed in project events.
type AssignmentState struct {
	ID pgtype.UUID `json:"id"`
	MemberState
}

// DeletedProjectState is what project.deleted keeps of a project when its deletion is requested:
// its name, so that operators can tell which project it was, and who had access. The description is
// free text and is not kept.
type DeletedProjectState struct {
	Name    string            `json:"name"`
	Members []AssignmentState `json:"members"`
}

// RestoredProjectState is what project.restored keeps of a project: its name, like project.deleted,
// and the operator who ran the restore. The actor is the user the operator names, so without the
// operator the history would not show who actually restored the project.
type RestoredProjectState struct {
	Name     string `json:"name"`
	Operator string `json:"operator"`
}

// OperatorMemberState is a role assignment that an operator changed outside the application
// (Store.AssignProjectOwner). Like RestoredProjectState, it names the operator, because the actor is
// the user who got the role.
type OperatorMemberState struct {
	MemberState
	Operator string `json:"operator"`
}

func insertEvent(ctx context.Context, q *Queries, actor Actor, c Change) error {
	before, err := encodeState(c.Before)
	if err != nil {
		return err
	}
	after, err := encodeState(c.After)
	if err != nil {
		return err
	}
	var requestID *string
	if actor.RequestID != "" {
		requestID = &actor.RequestID
	}
	return q.InsertAuditEvent(ctx, InsertAuditEventParams{
		ProjectID:   c.ProjectID,
		ActorUserID: actor.UserID,
		Event:       c.Event,
		TargetType:  c.TargetType,
		TargetID:    c.TargetID,
		Before:      before,
		After:       after,
		RequestID:   requestID,
	})
}

func encodeState(state any) ([]byte, error) {
	if state == nil {
		return nil, nil
	}
	encoded, err := json.Marshal(state)
	if err != nil {
		return nil, fmt.Errorf("encode audit state: %w", err)
	}
	return encoded, nil
}

// logEvent writes a stored event as an "audit" log line, as an operations signal; the database is
// the record. Logs are read by a wider group than the database and kept under other rules, so the
// line carries IDs and roles only, never project data such as names.
func logEvent(ctx context.Context, actor Actor, c Change) {
	attrs := []any{
		"event", c.Event,
		"actor", actor.UserID.String(),
		"project", c.ProjectID.String(),
		"target_type", c.TargetType,
		"target", c.TargetID.String(),
	}
	if before, ok := c.Before.(MemberState); ok {
		attrs = append(attrs, "before_role", before.Role)
	}
	switch after := c.After.(type) {
	case MemberState:
		attrs = append(attrs, "after_role", after.Role)
	case OperatorMemberState:
		// The operator's name is stored with the event only, like for a restore.
		attrs = append(attrs, "after_role", after.Role)
	}
	slog.InfoContext(ctx, "audit", attrs...)
}
