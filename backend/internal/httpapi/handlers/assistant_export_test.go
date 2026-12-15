package handlers

import (
	"testing"
	"time"
)

// SetQuestionTimeout shortens the time limit of a question for one test.
func SetQuestionTimeout(t *testing.T, d time.Duration) {
	t.Helper()
	old := questionTimeout
	questionTimeout = d
	t.Cleanup(func() { questionTimeout = old })
}

// SetHeartbeatInterval shortens the time between the comment lines of a stream for one test.
func SetHeartbeatInterval(t *testing.T, d time.Duration) {
	t.Helper()
	old := heartbeatInterval
	heartbeatInterval = d
	t.Cleanup(func() { heartbeatInterval = old })
}
