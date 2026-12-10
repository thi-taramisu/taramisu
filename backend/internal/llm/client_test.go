package llm

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCompleteSendsRequestAndReturnsMessage(t *testing.T) {
	var got Request
	var path, traceID, rawBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, traceID = r.URL.Path, r.Header.Get("X-Trace-Id")
		body, _ := io.ReadAll(r.Body)
		rawBody = string(body)
		_ = json.Unmarshal(body, &got)
		_, _ = io.WriteString(w, `{"choices":[{"message":{"role":"assistant","content":"",
			"tool_calls":[{"id":"call_1","type":"function","function":{"name":"get_project","arguments":"{}"}}]}}],
			"usage":{"prompt_tokens":120,"completion_tokens":15,"total_tokens":135}}`)
	}))
	defer server.Close()

	completion, err := NewHTTPClient(server.URL+"/").Complete(context.Background(), Request{
		Model:    "m",
		Messages: []Message{{Role: "user", Content: "hi"}},
		Tools:    []Tool{{Type: "function", Function: Function{Name: "get_project", Parameters: map[string]any{"type": "object"}}}},
		TraceID:  "0123456789abcdef",
	})
	if err != nil {
		t.Fatalf("Complete() error = %v", err)
	}
	if path != "/v1/chat/completions" {
		t.Errorf("path = %q, want /v1/chat/completions", path)
	}
	if traceID != "0123456789abcdef" || strings.Contains(rawBody, "0123456789abcdef") {
		t.Errorf("trace ID header = %q, body = %s; want the ID as header only", traceID, rawBody)
	}
	if got.Model != "m" || len(got.Messages) != 1 || len(got.Tools) != 1 || got.Tools[0].Function.Name != "get_project" {
		t.Errorf("request = %+v, want model, message and tool passed on", got)
	}
	msg := completion.Message
	if len(msg.ToolCalls) != 1 || msg.ToolCalls[0].ID != "call_1" || msg.ToolCalls[0].Function.Name != "get_project" {
		t.Errorf("message = %+v, want the tool call", msg)
	}
	if want := (Usage{InputTokens: 120, OutputTokens: 15}); completion.Usage != want {
		t.Errorf("usage = %+v, want %+v", completion.Usage, want)
	}
}

func TestCompleteWithoutUsage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"choices":[{"message":{"role":"assistant","content":"Hi"}}]}`)
	}))
	defer server.Close()

	completion, err := NewHTTPClient(server.URL).Complete(context.Background(), Request{Model: "m"})
	if err != nil {
		t.Fatalf("Complete() error = %v", err)
	}
	if completion.Message.Content != "Hi" || completion.Usage != (Usage{}) {
		t.Errorf("completion = %+v, want the answer and zero usage", completion)
	}
}

// A 429 keeps the model API's Retry-After, in seconds or as a date, and still counts as ErrRateLimited.
func TestCompleteKeepsRetryAfter(t *testing.T) {
	now := time.Now()
	tests := []struct {
		name   string
		header string
		min    time.Duration
		max    time.Duration
	}{
		{"seconds", "293", 293 * time.Second, 293 * time.Second},
		{"date", now.Add(10 * time.Minute).UTC().Format(http.TimeFormat), 9 * time.Minute, 10 * time.Minute},
		{"missing", "", 0, 0},
		{"invalid", "soon", 0, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				if tt.header != "" {
					w.Header().Set("Retry-After", tt.header)
				}
				w.WriteHeader(http.StatusTooManyRequests)
			}))
			defer server.Close()

			_, err := NewHTTPClient(server.URL).Complete(context.Background(), Request{Model: "m"})

			var limited *RateLimitError
			if !errors.Is(err, ErrRateLimited) || !errors.As(err, &limited) {
				t.Fatalf("error = %v, want a RateLimitError", err)
			}
			if limited.RetryAfter < tt.min || limited.RetryAfter > tt.max {
				t.Errorf("RetryAfter = %v, want between %v and %v", limited.RetryAfter, tt.min, tt.max)
			}
		})
	}
}

func TestCompleteMapsErrors(t *testing.T) {
	tests := []struct {
		name   string
		status int
		body   string
		want   error
	}{
		{"rate limit", http.StatusTooManyRequests, ``, ErrRateLimited},
		{"service not configured", http.StatusServiceUnavailable, `assistant is not configured`, ErrUnavailable},
		{"model API down", http.StatusBadGateway, ``, ErrUnavailable},
		{"wrong API key", http.StatusUnauthorized, ``, ErrUnavailable},
		{"conversation too long for the model", http.StatusBadRequest, `context length exceeded`, ErrRejected},
		{"request too large for the service", http.StatusRequestEntityTooLarge, ``, ErrRejected},
		{"response over the limit", http.StatusOK,
			`{"choices":[{"message":{"role":"assistant","content":"` + strings.Repeat("x", maxResponseBytes) + `"}}]}`, ErrResponseTooLarge},
		{"invalid JSON", http.StatusOK, `not json`, ErrUnavailable},
		{"no choices", http.StatusOK, `{"choices":[]}`, ErrUnavailable},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tt.status)
				_, _ = io.WriteString(w, tt.body)
			}))
			defer server.Close()

			_, err := NewHTTPClient(server.URL).Complete(context.Background(), Request{Model: "m"})
			if !errors.Is(err, tt.want) {
				t.Errorf("error = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestCompleteUnreachableService(t *testing.T) {
	server := httptest.NewServer(http.NotFoundHandler())
	url := server.URL
	server.Close()

	if _, err := NewHTTPClient(url).Complete(context.Background(), Request{Model: "m"}); !errors.Is(err, ErrUnavailable) {
		t.Errorf("error = %v, want ErrUnavailable", err)
	}
}
