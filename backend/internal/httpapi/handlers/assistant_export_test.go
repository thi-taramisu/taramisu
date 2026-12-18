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
