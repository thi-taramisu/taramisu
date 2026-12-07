package llm

import (
	"strings"
	"testing"
)

func TestNewTraceIDIsValidAndRandom(t *testing.T) {
	first, second := NewTraceID(), NewTraceID()
	if !IsTraceID(first) || !IsTraceID(second) {
		t.Errorf("NewTraceID() = %q and %q, want IDs that IsTraceID accepts", first, second)
	}
	if first == second {
		t.Errorf("NewTraceID() returned %q twice", first)
	}
}

func TestIsTraceIDRejectsOtherFormats(t *testing.T) {
	for _, id := range []string{"", "short", strings.Repeat("a", 33), "0123456789ABCDEF0123456789ABCDEF",
		"01234567-89ab-cdef-0123-456789abcdef"} {
		if IsTraceID(id) {
			t.Errorf("IsTraceID(%q) = true, want false", id)
		}
	}
}
