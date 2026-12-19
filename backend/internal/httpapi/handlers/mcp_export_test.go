package handlers

// MCPReadOperationIDs returns the operation IDs of the read tools, for the test of the tool list.
func MCPReadOperationIDs() []string {
	ids := make([]string, 0, len(mcpReadTools))
	for _, t := range mcpReadTools {
		ids = append(ids, t.operationID)
	}
	return ids
}
