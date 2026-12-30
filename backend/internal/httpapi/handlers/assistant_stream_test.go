package handlers_test

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
	"github.com/thi-taramisu/taramisu/backend/internal/llm"
)

// streamEvent is one server-sent event: its name and its data.
type streamEvent struct {
	name string
	data string
}

// readEvents splits a stream into its events; comment lines are left out.
func readEvents(t *testing.T, body io.Reader) []streamEvent {
	t.Helper()
	var events []streamEvent
	var current streamEvent
	scanner := bufio.NewScanner(body)
	for scanner.Scan() {
		line := scanner.Text()
		switch {
		case line == "":
			if current.name != "" {
				events = append(events, current)
			}
			current = streamEvent{}
		case strings.HasPrefix(line, "event: "):
			current.name = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			current.data = strings.TrimPrefix(line, "data: ")
		}
	}
	if err := scanner.Err(); err != nil {
		t.Fatalf("read the stream: %v", err)
	}
	return events
}

// askStreaming asks a question and asks for the stream of its steps.
func askStreaming(handler http.Handler, body string, token *string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, assistantPath, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Accept", "text/event-stream")
	r.Header.Set("Authorization", *token)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	return w
}

// With Accept: text/event-stream the panel sees each tool call start and end, in plain words and with the name of
// the record it reads, then the answer with the fields of the JSON response (#518).
func TestAssistantStreamsSteps(t *testing.T) {
	model := &fakeModel{
		replies: []llm.Message{
			toolCall("call_1", "list_item_definitions", projectArg(itemProjectID)),
			toolCall("call_2", "list_assets", `{"project_id":"`+itemProjectID+`","item_definition_id":"`+itemDefinitionID+`"}`),
			toolCall("call_3", "get_project", projectArg(gatewayProjectID)),
			{Role: "assistant", Content: "The Headlamp has one asset."},
		},
		usage: llm.Usage{InputTokens: 100, OutputTokens: 10},
	}
	handler, token, store := assistantAPI(t, model)
	store.noRoleIn = gatewayProjectID

	w := askStreaming(handler, askInProject(itemProjectID), token)

	if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "text/event-stream" {
		t.Fatalf("status = %d, content type = %q, body = %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
	if w.Header().Get("X-Accel-Buffering") != "no" {
		t.Errorf("X-Accel-Buffering = %q, want no, so NGINX passes every event on at once", w.Header().Get("X-Accel-Buffering"))
	}
	body := w.Body.String()
	events := readEvents(t, strings.NewReader(body))
	want := []streamEvent{
		// The open project names the record of the first step, the result of the first step that of the second.
		{"step_started", `{"step":1,"label":"item definitions","record":"Demo ECU"}`},
		{"step_finished", `{"step":1,"failed":false}`},
		{"step_started", `{"step":2,"label":"assets","record":"Headlamp"}`},
		{"step_finished", `{"step":2,"failed":false}`},
		// The caller cannot read this project, so its name is unknown and the step fails.
		{"step_started", `{"step":3,"label":"project details"}`},
		{"step_finished", `{"step":3,"failed":true}`},
	}
	if len(events) != len(want)+1 || !slices.Equal(events[:len(want)], want) {
		t.Fatalf("events = %v, want %v and the answer", events, want)
	}
	answer := events[len(want)]
	var out handlers.AssistantOutputBody
	if err := json.Unmarshal([]byte(answer.data), &out); answer.name != "answer" || err != nil {
		t.Fatalf("last event = %+v (error %v), want the answer", answer, err)
	}
	if out.Answer != "The Headlamp has one asset." || !slices.Equal(out.ToolsUsed, []string{"list_item_definitions", "list_assets"}) ||
		out.Usage != (handlers.AssistantUsage{InputTokens: 400, OutputTokens: 40}) {
		t.Errorf("answer = %+v, want the answer, the tools that read data and the tokens of the four model calls", out)
	}
	// The steps name no functions, arguments or results.
	end := strings.Index(body, "event: answer")
	if end < 0 {
		t.Fatalf("body = %s, want an answer event", body)
	}
	steps := body[:end]
	for _, hidden := range []string{"list_", "get_project", "project_id", itemProjectID, gatewayProjectID, "Camera image stream"} {
		if strings.Contains(steps, hidden) {
			t.Errorf("the steps contain %q:\n%s", hidden, steps)
		}
	}
}

// A tool the model made up gets the label the panel shows for unknown tools.
func TestAssistantStreamNamesUnknownToolAsProjectData(t *testing.T) {
	model := &fakeModel{replies: []llm.Message{toolCall("call_1", "delete_project", "{}"), {Role: "assistant", Content: "No."}}}
	handler, token, _ := assistantAPI(t, model)

	events := readEvents(t, askStreaming(handler, askQuestion, token).Body)

	if len(events) != 3 || events[0] != (streamEvent{"step_started", `{"step":1,"label":"project data"}`}) ||
		events[1] != (streamEvent{"step_finished", `{"step":1,"failed":true}`}) || events[2].name != "answer" {
		t.Errorf("events = %v", events)
	}
}

// modelFunc is a model whose answers a test writes as a function of the call's number, from 1.
type modelFunc func(ctx context.Context, call int) (llm.Completion, error)

type countingModel struct {
	mu     sync.Mutex
	calls  int
	answer modelFunc
}

func (m *countingModel) Complete(ctx context.Context, _ llm.Request) (llm.Completion, error) {
	m.mu.Lock()
	m.calls++
	call := m.calls
	m.mu.Unlock()
	return m.answer(ctx, call)
}

func (m *countingModel) callCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.calls
}

// An error after the first steps ends the stream with an error event: the status and detail the JSON response
// would have had.
func TestAssistantStreamReportsErrorMidStream(t *testing.T) {
	model := &countingModel{answer: func(_ context.Context, call int) (llm.Completion, error) {
		if call == 1 {
			return llm.Completion{Message: toolCall("call_1", "list_projects", "{}")}, nil
		}
		return llm.Completion{}, llm.ErrUnavailable
	}}
	handler, token, _ := assistantAPI(t, model)

	w := askStreaming(handler, askQuestion, token)

	events := readEvents(t, w.Body)
	if w.Code != http.StatusOK || len(events) != 3 || events[0].name != "step_started" || events[1].name != "step_finished" {
		t.Fatalf("status = %d, events = %v; want two steps and an error", w.Code, events)
	}
	var problem struct {
		Status int    `json:"status"`
		Detail string `json:"detail"`
	}
	if err := json.Unmarshal([]byte(events[2].data), &problem); events[2].name != "error" || err != nil ||
		problem.Status != http.StatusServiceUnavailable || problem.Detail != "the assistant is unavailable" {
		t.Errorf("last event = %+v, want the 503 of the JSON response", events[2])
	}
}

// A request the API refuses before the first model call gets the same error response as without a stream.
func TestAssistantStreamRefusesMalformedQuestionAsJSON(t *testing.T) {
	model := &fakeModel{replies: []llm.Message{{Role: "assistant", Content: "Hi"}}}
	handler, token, _ := assistantAPI(t, model)

	w := askStreaming(handler, `{"messages":[{"role":"assistant","content":"Hi"}]}`, token)

	if w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Header().Get("Content-Type"), "json") ||
		!strings.Contains(w.Body.String(), "the last message must be from the user") {
		t.Errorf("status = %d, content type = %q, body = %s; want the 422 as JSON", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
}

// Without the Accept header the answer stays the JSON response that the test set, MCP and other clients read.
func TestAssistantAnswersAsJSONWithoutStream(t *testing.T) {
	model := &fakeModel{replies: []llm.Message{toolCall("call_1", "list_projects", "{}"), {Role: "assistant", Content: "Two."}}}
	handler, token, _ := assistantAPI(t, model)

	w := request(handler, http.MethodPost, assistantPath, askQuestion, token)

	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); w.Code != http.StatusOK || err != nil ||
		!strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("status = %d, content type = %q, body = %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
	if out["answer"] != "Two." || out["tools_used"] == nil || out["usage"] == nil || strings.Contains(w.Body.String(), "step") {
		t.Errorf("body = %s, want answer, tools_used and usage only", w.Body)
	}
}

// While the model works, comment lines keep the connection open, so a proxy does not close a quiet stream.
func TestAssistantStreamKeepsConnectionOpen(t *testing.T) {
	handlers.SetHeartbeatInterval(t, 10*time.Millisecond)
	model := &countingModel{answer: func(context.Context, int) (llm.Completion, error) {
		time.Sleep(50 * time.Millisecond)
		return llm.Completion{Message: llm.Message{Role: "assistant", Content: "Done."}}, nil
	}}
	handler, token, _ := assistantAPI(t, model)

	w := askStreaming(handler, askQuestion, token)

	if body := w.Body.String(); !strings.Contains(body, "\n: the assistant is working\n") && !strings.HasPrefix(body, ": the assistant is working\n") {
		t.Errorf("body = %q, want comment lines before the answer", body)
	}
	if events := readEvents(t, w.Body); len(events) != 1 || events[0].name != "answer" {
		t.Errorf("events = %v, want the answer", events)
	}
}

// When the client goes away, for example because the user starts a new conversation, the model call that runs
// is cancelled and the question asks the model nothing more.
func TestAssistantStreamStopsWhenClientCancels(t *testing.T) {
	cancelled := make(chan struct{})
	model := &countingModel{answer: func(ctx context.Context, call int) (llm.Completion, error) {
		if call == 1 {
			return llm.Completion{Message: toolCall("call_1", "list_projects", "{}")}, nil
		}
		<-ctx.Done() // the second model call runs until the client goes away
		close(cancelled)
		return llm.Completion{}, ctx.Err()
	}}
	handler, token, _ := assistantAPI(t, model)
	server := httptest.NewServer(handler)
	defer server.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, server.URL+assistantPath, strings.NewReader(askQuestion))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("Authorization", *token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	// The first step arrives while the question is still running: the events are not buffered.
	lines := bufio.NewScanner(res.Body)
	for lines.Scan() && lines.Text() != `data: {"step":1,"failed":false}` {
	}
	cancel()

	select {
	case <-cancelled:
	case <-time.After(5 * time.Second):
		t.Fatal("the model call was not cancelled")
	}
	time.Sleep(20 * time.Millisecond) // a further model call would follow at once
	if calls := model.callCount(); calls != 2 {
		t.Errorf("model calls = %d, want 2: nothing after the cancel", calls)
	}
}
