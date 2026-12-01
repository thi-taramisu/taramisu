// Package llm talks to the LLM service (backend/cmd/llm) with the OpenAI chat completions format.
// The API only knows the Client interface, so tests use a fake and the model provider can change.
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// Message is one chat message. An assistant message either has Content or ToolCalls;
// a tool message answers the tool call with the same ToolCallID.
type Message struct {
	Role       string     `json:"role"`
	Content    string     `json:"content"`
	ToolCalls  []ToolCall `json:"tool_calls,omitempty"`
	ToolCallID string     `json:"tool_call_id,omitempty"`
}

// ToolCall is the model's request to run a tool. Arguments is a JSON object as a string.
type ToolCall struct {
	ID       string       `json:"id"`
	Type     string       `json:"type"`
	Function FunctionCall `json:"function"`
}

type FunctionCall struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

// Tool describes a function the model may call. Parameters is a JSON schema.
type Tool struct {
	Type     string   `json:"type"`
	Function Function `json:"function"`
}

type Function struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters"`
}

// Request is one chat completion request.
type Request struct {
	Model    string    `json:"model"`
	Messages []Message `json:"messages"`
	Tools    []Tool    `json:"tools,omitempty"`
}

// Client returns the model's next message for a conversation.
type Client interface {
	Complete(ctx context.Context, req Request) (Message, error)
}

// ErrRateLimited means the model API refused the request because a rate limit was reached.
var ErrRateLimited = errors.New("model rate limit reached")

// ErrUnavailable means the LLM service or the model API could not answer, for example without an API key.
var ErrUnavailable = errors.New("model unavailable")

// ErrRejected means the model API refused this request, for example because the conversation is too long
// for the model. Sending the same request again does not help.
var ErrRejected = errors.New("model rejected the request")

// ErrResponseTooLarge means the model's response is larger than maxResponseBytes.
var ErrResponseTooLarge = errors.New("model response too large")

// HTTPClient calls the LLM service over HTTP.
type HTTPClient struct {
	baseURL string
	http    *http.Client
}

// requestTimeout bounds one model call; the tool loop makes several.
const requestTimeout = 60 * time.Second

// maxResponseBytes bounds the size of a model response.
const maxResponseBytes = 1 << 20

// NewHTTPClient returns a client for the LLM service at baseURL, for example http://llm:8080.
func NewHTTPClient(baseURL string) *HTTPClient {
	return &HTTPClient{baseURL: strings.TrimRight(baseURL, "/"), http: &http.Client{Timeout: requestTimeout}}
}

func (c *HTTPClient) Complete(ctx context.Context, req Request) (Message, error) {
	body, err := json.Marshal(req)
	if err != nil {
		return Message{}, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		return Message{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := c.http.Do(httpReq)
	if err != nil {
		return Message{}, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	defer func() { _ = resp.Body.Close() }()

	// The body of an error may echo parts of the request, so only the status is reported.
	switch status := resp.StatusCode; {
	case status == http.StatusOK:
	case status == http.StatusTooManyRequests:
		return Message{}, ErrRateLimited
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		// The service's API key is wrong; no request can succeed until it is fixed.
		return Message{}, fmt.Errorf("%w: LLM service answered %d", ErrUnavailable, status)
	case status >= 400 && status < 500:
		return Message{}, fmt.Errorf("%w: LLM service answered %d", ErrRejected, status)
	default:
		return Message{}, fmt.Errorf("%w: LLM service answered %d", ErrUnavailable, status)
	}

	// One byte more than the limit shows whether the response was cut off.
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil {
		return Message{}, fmt.Errorf("%w: reading the response: %w", ErrUnavailable, err)
	}
	if len(raw) > maxResponseBytes {
		return Message{}, fmt.Errorf("%w: over %d bytes", ErrResponseTooLarge, maxResponseBytes)
	}

	var completion struct {
		Choices []struct {
			Message Message `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &completion); err != nil {
		return Message{}, fmt.Errorf("%w: invalid response: %w", ErrUnavailable, err)
	}
	if len(completion.Choices) == 0 {
		return Message{}, fmt.Errorf("%w: response has no choices", ErrUnavailable)
	}
	return completion.Choices[0].Message, nil
}
