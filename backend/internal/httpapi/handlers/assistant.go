package handlers

// AI assistant prototype (#229). The API runs the tool loop: the model asks for a tool, the API runs it and sends
// the result back, until the model answers.
//
// A tool is a GET route of this API. The API sends the request to its own router with the caller's token, so a
// tool passes the same authentication and access check as a request from the browser and the assistant needs no
// database access of its own. The routes are fixed to the project from the URL and no tool takes parameters, so
// the model cannot reach other projects.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/llm"
	"github.com/thi-taramisu/taramisu/backend/internal/logging"
)

// maxToolRounds bounds the model calls per question, so a model that keeps asking for tools stops.
const maxToolRounds = 5

// maxToolItems bounds how many records a list tool sends to the model.
const maxToolItems = 100

// maxQuestionLength bounds a user message in characters. The schema allows more per message, because the
// conversation also carries the assistant's earlier answers, which can be longer than a question.
const maxQuestionLength = 4000

const assistantSystemPrompt = `You are the assistant of Taramisu, a tool for threat analysis and risk assessment (TARA)
according to ISO/SAE 21434. Answer questions about the current project. Use the tools to read project data and
never invent data that the tools did not return. You can only read; if the user asks you to change something,
explain how to do it in the tool. Never mention tool or function names; when asked what you can do, describe it in
plain words, for example that you can read the project's name and description and list its item definitions.
Answer in the language of the user's last message.`

type Assistant struct {
	access ProjectAccessStore
	routes http.Handler
	client llm.Client
	model  string
}

// NewAssistant returns the assistant handler. routes serves this API's routes; the tools read through it.
// Without a client, every question gets 503.
func NewAssistant(access ProjectAccessStore, routes http.Handler, client llm.Client, model string) *Assistant {
	return &Assistant{access: access, routes: routes, client: client, model: model}
}

type AssistantMessage struct {
	Role    string `json:"role" enum:"user,assistant"`
	Content string `json:"content" minLength:"1" maxLength:"100000" doc:"A user message has at most 4000 characters."`
}

type AssistantInput struct {
	ProjectPath
	// Authorization is the caller's bearer token, which the tools send along when they call this API's routes.
	// It is hidden because the operation's security scheme already documents it.
	Authorization string `header:"Authorization" hidden:"true"`
	Body          struct {
		// Messages is the conversation so far; the last one is the new question. Without nullable:"false" the
		// schema would accept null and skip minItems.
		Messages []AssistantMessage `json:"messages" minItems:"1" maxItems:"20" nullable:"false"`
	}
}

type AssistantOutput struct {
	Body struct {
		Answer string `json:"answer"`
		// ToolsUsed lists the tools the model called, so the user can see where the answer comes from.
		ToolsUsed []string `json:"tools_used"`
		// Usage sums the tokens of all model calls for this question, so the cost of a question is visible.
		Usage AssistantUsage `json:"usage"`
	}
}

// AssistantUsage counts tokens as reported by the model API; zero when it reports none.
type AssistantUsage struct {
	InputTokens  int `json:"input_tokens"`
	OutputTokens int `json:"output_tokens"`
}

func (h *Assistant) Register(api huma.API) {
	Register(api, huma.Operation{
		OperationID: "ask-assistant", Method: http.MethodPost, Path: "/api/v1/projects/{project_id}/assistant",
		Summary:     "Ask the AI assistant about a project (prototype)",
		Description: "Read-only. The assistant reads the project through tools and answers; nothing is stored.",
		Tags:        []string{"Assistant"}, Security: []map[string][]string{{"bearer": {}}},
		Errors: []int{401, 422, 429, 500, 502, 503},
	}, InProject(h.access, ScopeProject("project_id"), PermRead).AllowArchived(), h.Ask) // POST, but it only reads
	Register(api, huma.Operation{
		OperationID: "assistant-status", Method: http.MethodGet, Path: "/api/v1/assistant",
		Summary:     "Report whether the AI assistant is enabled",
		Description: "The frontend shows the assistant only when it is enabled (ASSISTANT_ENABLED and LLM_URL).",
		Tags:        []string{"Assistant"}, Security: []map[string][]string{{"bearer": {}}},
	}, WithoutProject(), h.Status)
}

type AssistantStatusOutput struct {
	Body struct {
		// Enabled is true when questions reach a model; false when the feature flag or the LLM service is off.
		Enabled bool `json:"enabled"`
	}
}

func (h *Assistant) Status(context.Context, *struct{}) (*AssistantStatusOutput, error) {
	out := &AssistantStatusOutput{}
	out.Body.Enabled = h.client != nil
	return out, nil
}

func (h *Assistant) Ask(ctx context.Context, in *AssistantInput) (*AssistantOutput, error) {
	if h.client == nil {
		return nil, huma.Error503ServiceUnavailable("assistant is not configured")
	}
	if last := in.Body.Messages[len(in.Body.Messages)-1]; last.Role != "user" {
		return nil, huma.Error422UnprocessableEntity("the last message must be from the user")
	}
	for _, m := range in.Body.Messages {
		if m.Role == "user" && utf8.RuneCountInString(m.Content) > maxQuestionLength {
			return nil, huma.Error422UnprocessableEntity(fmt.Sprintf("a user message has at most %d characters", maxQuestionLength))
		}
	}

	messages := []llm.Message{{Role: "system", Content: assistantSystemPrompt}}
	for _, m := range in.Body.Messages {
		messages = append(messages, llm.Message{Role: m.Role, Content: m.Content})
	}
	tools := h.tools(projectIDFromContext(ctx), in.Authorization)
	result, err := runToolLoop(ctx, h.client, h.model, messages, tools)
	if err != nil {
		return nil, assistantError(err)
	}
	out := &AssistantOutput{}
	out.Body.Answer, out.Body.ToolsUsed = result.answer, result.toolsUsed
	out.Body.Usage = AssistantUsage{InputTokens: result.usage.InputTokens, OutputTokens: result.usage.OutputTokens}
	return out, nil
}

// assistantTool is a read-only function the model may call. It has no parameters on purpose.
type assistantTool struct {
	description string
	run         func(context.Context) (any, error)
}

// tools returns the tools bound to the authorized project. Each one reads a route of this API as the caller.
func (h *Assistant) tools(projectID pgtype.UUID, authorization string) map[string]assistantTool {
	project := "/api/v1/projects/" + projectID.String()
	return map[string]assistantTool{
		"get_project": {
			description: "Returns the current TARA project: name, description and the user's role in it.",
			run:         h.route(authorization, project),
		},
		"list_item_definitions": {
			description: "Lists the item definitions of the current project (items and components with boundary, " +
				"functions, operational environment and lifecycle phase).",
			run: h.route(authorization, project+"/item-definitions?limit="+strconv.Itoa(maxToolItems)),
		},
	}
}

// route returns a tool that reads path with a GET request to this API's own router and passes the route's JSON
// on to the model. The request carries the caller's token, so the route authenticates and authorizes it like a
// request from outside.
func (h *Assistant) route(authorization, path string) func(context.Context) (any, error) {
	return func(ctx context.Context) (any, error) {
		return readRoute(ctx, h.routes, authorization, path)
	}
}

// readRoute reads path with a GET request to routes, this API's own router, as the caller with the given
// authorization header. The assistant's tools read through it.
func readRoute(ctx context.Context, routes http.Handler, authorization, path string) (json.RawMessage, error) {
	res, err := sendRoute(ctx, routes, authorization, http.MethodGet, path, nil, nil)
	if err != nil {
		return nil, err
	}
	switch res.status {
	case http.StatusOK:
		return json.RawMessage(res.body.Bytes()), nil
	case http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound:
		return nil, &routeDeniedError{status: res.status, detail: res.detail()}
	default:
		return nil, fmt.Errorf("GET %s: status %d: %s", path, res.status, res.detail())
	}
}

// sendRoute sends a request to routes, this API's own router, as the caller with the given authorization header.
// The assistant's and the MCP endpoint's tools send through it.
func sendRoute(ctx context.Context, routes http.Handler, authorization, method, path string, body []byte, header http.Header) (*routeResponse, error) {
	req, err := http.NewRequestWithContext(ctx, method, path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	for name, values := range header {
		req.Header[name] = values
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Authorization", authorization)
	// The route logs under the ID of the question, so its log lines can be traced back to it.
	req.Header.Set(logging.RequestIDHeader, logging.RequestID(ctx))
	res := &routeResponse{header: http.Header{}}
	routes.ServeHTTP(res, req)
	return res, nil
}

// routeResponse collects a route's response in memory.
type routeResponse struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (r *routeResponse) Header() http.Header { return r.header }

func (r *routeResponse) WriteHeader(status int) {
	if r.status == 0 {
		r.status = status
	}
}

func (r *routeResponse) Write(p []byte) (int, error) {
	r.WriteHeader(http.StatusOK)
	return r.body.Write(p)
}

// detail returns the message of an error response (RFC 9457 problem details).
func (r *routeResponse) detail() string {
	var problem struct {
		Detail string `json:"detail"`
	}
	if err := json.Unmarshal(r.body.Bytes(), &problem); err != nil || problem.Detail == "" {
		return http.StatusText(r.status)
	}
	return problem.Detail
}

// routeDeniedError is a route refusing a tool's request: the caller's token expired or they lost access to the
// project while the model was working. The caller gets the same response as for a direct request to the route.
type routeDeniedError struct {
	status int
	detail string
}

func (e *routeDeniedError) Error() string { return fmt.Sprintf("status %d: %s", e.status, e.detail) }

var errToolRoundsExceeded = errors.New("assistant did not answer within the tool round limit")

// toolLoopResult is the model's answer, the names of the tools it used and the tokens of all model calls.
type toolLoopResult struct {
	answer    string
	toolsUsed []string
	usage     llm.Usage
}

// runToolLoop asks the model until it answers without tool calls, running the requested tools in between.
func runToolLoop(ctx context.Context, client llm.Client, model string, messages []llm.Message, tools map[string]assistantTool) (toolLoopResult, error) {
	definitions := make([]llm.Tool, 0, len(tools))
	for name, tool := range tools {
		definitions = append(definitions, llm.Tool{Type: "function", Function: llm.Function{
			Name: name, Description: tool.description,
			Parameters: map[string]any{"type": "object", "properties": map[string]any{}},
		}})
	}

	result := toolLoopResult{toolsUsed: []string{}}
	traceID := llm.NewTraceID() // one trace for all model calls of this question
	for round := range maxToolRounds {
		completion, err := client.Complete(ctx, llm.Request{Model: model, Messages: messages, Tools: definitions, TraceID: traceID})
		if err != nil {
			return toolLoopResult{}, err
		}
		result.usage = result.usage.Add(completion.Usage)
		reply := completion.Message
		if len(reply.ToolCalls) == 0 {
			result.answer = reply.Content
			return result, nil
		}
		if round == maxToolRounds-1 {
			break // no model call is left to read the results, so the tools do not run
		}
		messages = append(messages, reply)
		for _, call := range reply.ToolCalls {
			output, err := runTool(ctx, tools, call)
			if err != nil {
				return toolLoopResult{}, err
			}
			// A tool the model made up was not run, so it is not listed as used.
			if _, known := tools[call.Function.Name]; known {
				result.toolsUsed = append(result.toolsUsed, call.Function.Name)
			}
			messages = append(messages, llm.Message{Role: "tool", ToolCallID: call.ID, Content: output})
		}
	}
	return toolLoopResult{}, errToolRoundsExceeded
}

// runTool runs one tool call and returns its result as JSON. An unknown tool is reported to the model,
// which can then answer without it; a failing tool is an error of the request.
func runTool(ctx context.Context, tools map[string]assistantTool, call llm.ToolCall) (string, error) {
	tool, ok := tools[call.Function.Name]
	if !ok {
		return fmt.Sprintf(`{"error":"unknown tool %q"}`, call.Function.Name), nil
	}
	result, err := tool.run(ctx)
	if err != nil {
		return "", fmt.Errorf("tool %s: %w", call.Function.Name, err)
	}
	encoded, err := json.Marshal(result)
	if err != nil {
		return "", fmt.Errorf("tool %s: %w", call.Function.Name, err)
	}
	return string(encoded), nil
}

func assistantError(err error) error {
	var denied *routeDeniedError
	switch {
	case errors.As(err, &denied):
		return huma.NewError(denied.status, denied.detail)
	case errors.Is(err, llm.ErrRateLimited):
		return huma.Error429TooManyRequests("the assistant is busy; try again in a few seconds")
	case errors.Is(err, llm.ErrUnavailable):
		slog.Warn("assistant model unavailable", "error", err)
		return huma.Error503ServiceUnavailable("the assistant is unavailable")
	case errors.Is(err, llm.ErrRejected):
		slog.Error("assistant model rejected the request", "error", err)
		return huma.Error502BadGateway("the assistant could not process the request")
	case errors.Is(err, llm.ErrResponseTooLarge):
		slog.Error("assistant model response too large", "error", err)
		return huma.Error502BadGateway("the assistant's answer was too large")
	case errors.Is(err, errToolRoundsExceeded):
		return huma.Error502BadGateway("the assistant did not finish its answer")
	default:
		slog.Error("assistant request failed", "error", err)
		return huma.Error500InternalServerError("internal server error")
	}
}
