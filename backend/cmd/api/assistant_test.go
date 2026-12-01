package main

import (
	"strings"
	"testing"

	"github.com/thi-taramisu/taramisu/backend/internal/config"
)

// The assistant gets a model client only when ASSISTANT_ENABLED is on and LLM_URL is set (#393).
func TestAssistantClient(t *testing.T) {
	for _, tt := range []struct {
		name       string
		cfg        config.Config
		wantClient bool
		wantReason string
	}{
		{name: "off by default", cfg: config.Config{LLMURL: "http://llm:8080"}, wantReason: "ASSISTANT_ENABLED"},
		{name: "on without LLM_URL", cfg: config.Config{AssistantEnabled: true}, wantReason: "LLM_URL"},
		{name: "on with LLM_URL", cfg: config.Config{AssistantEnabled: true, LLMURL: "http://llm:8080"}, wantClient: true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			client, reason := assistantClient(tt.cfg)
			if (client != nil) != tt.wantClient {
				t.Errorf("client = %v, want client: %v", client, tt.wantClient)
			}
			if tt.wantClient && reason != "" {
				t.Errorf("reason = %q, want none when the assistant is on", reason)
			}
			if !tt.wantClient && !strings.Contains(reason, tt.wantReason) {
				t.Errorf("reason = %q, want it to name %s", reason, tt.wantReason)
			}
		})
	}
}
