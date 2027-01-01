package db

import "github.com/danielgtaylor/huma/v2"

// ExcludedProperties are the C/I/A properties of an asset that were assessed as not relevant.
// A property that is neither declared nor listed here is unassessed.
type ExcludedProperties struct {
	Confidentiality *PropertyExclusion `json:"CONFIDENTIALITY,omitempty"`
	Integrity       *PropertyExclusion `json:"INTEGRITY,omitempty"`
	Availability    *PropertyExclusion `json:"AVAILABILITY,omitempty"`
}

// PropertyExclusion says why a property is not relevant. The reason may be empty in a draft.
type PropertyExclusion struct {
	Reason string `json:"reason,omitempty"`
}

// Schema is inline, without $ref, because the MCP tool schemas cannot resolve references.
func (ExcludedProperties) Schema(huma.Registry) *huma.Schema {
	exclusion := &huma.Schema{Type: huma.TypeObject, AdditionalProperties: false,
		Properties: map[string]*huma.Schema{"reason": {Type: huma.TypeString}}}
	schema := &huma.Schema{Type: huma.TypeObject, AdditionalProperties: false, Properties: map[string]*huma.Schema{
		"CONFIDENTIALITY": exclusion, "INTEGRITY": exclusion, "AVAILABILITY": exclusion}}
	schema.PrecomputeMessages()
	return schema
}
