package llm

import (
	"crypto/rand"
	"encoding/hex"
	"regexp"
)

// TraceHeader carries the trace ID from the API to the LLM service, which removes it before the request goes to
// the model API. The API creates the ID and the service checks it, so both sides use this file.
const TraceHeader = "X-Trace-Id"

// traceIDPattern is an OpenTelemetry trace ID: 32 lowercase hex characters.
var traceIDPattern = regexp.MustCompile(`^[0-9a-f]{32}$`)

// NewTraceID returns a random trace ID that groups the model calls of one question.
func NewTraceID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// IsTraceID reports whether id has the form of NewTraceID.
func IsTraceID(id string) bool { return traceIDPattern.MatchString(id) }
